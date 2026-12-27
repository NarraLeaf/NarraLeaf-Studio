import { refuseDistrustedOperation } from "../../utils/projectTrustGate";
import { refuseProjectHeldElsewhere } from "../../utils/projectSessionGate";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import { unpatchedFsPromises } from "../../../../utils/unpatchedFs";
import path from "path";
import { spawn, type ChildProcess } from "child_process";
import chokidar, { type FSWatcher } from "chokidar";
import { type UtilityProcess } from "electron";
import { WebSocket } from "ws";
import { App } from "@/app/app";
import type { DevModeConsoleLogPayload } from "@shared/types/devMode";
import {
    currentGameBuildPlatform,
    normalizeGameBuildArch,
} from "@shared/types/gameBuild";
import type { GameRuntimeLaunchEntry, PreviewStatus } from "@shared/types/gameRuntime";
import { ATOMIC_WRITE_TEMP_PATTERN } from "@shared/utils/fs";
import { buildDependencyPlatformKey } from "../build/preflight";
import { readProjectConfigFromDir } from "../../utils/projectConfigFile";
import { emitWorkspaceConsoleLog } from "../../utils/workspaceConsole";
import { refusesOperations } from "@shared/types/workspaceFreeze";
import { getWorkspaceFreeze, workspaceFrozenMessage } from "../../utils/workspaceFreeze";
import { type GameRuntimeArtifactCompileResult } from "./compiler/gameRuntimeArtifactCompiler";
import { compileGameRuntimeArtifactInWorker } from "./compiler/compileGameRuntimeArtifactInWorker";
import { listScriptCompileFailures } from "../devMode/pipeline/scriptCompiler";
import { resolveRunDlc } from "../../utils/runDlc";
import { resolveRunVariant } from "../../utils/runVariant";
import { resolveRunSealing, runSealingLogLine } from "../../utils/runSealing";
import { rememberWatchedFile, watchedFileChanged } from "../../utils/watchedFileIdentity";
import { watchSubtree, type SubtreeWatcher } from "../../utils/subtreeWatcher";
import { selectProjectRuntimePlugins, type RuntimePluginPackSelection } from "./selectRuntimePlugins";
import { currentDownloadRewrites } from "../downloadRewrites";
import { previewRunnerEnv } from "../../utils/previewRunnerSandbox";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { watchRuntimeIdle, type SystemIdleSeconds } from "../../utils/runtimeIdleWatch";

type PreviewSession = {
    id: string;
    projectPath: string;
    entry: GameRuntimeLaunchEntry;
    status: PreviewStatus;
    controlPort: number;
    controlToken: string;
    process: ChildProcess | null;
    watcher: FSWatcher | null;
    /** The asset library's own watch; see {@link watchSubtree}. Null when chokidar covers it. */
    assetWatcher: SubtreeWatcher | null;
    /**
     * `mtimeMs:size` per watched file, as of the last event this project's watch accepted. Carried
     * across relaunches rather than rebuilt with the session - see {@link PreviewManager.launchNow}.
     */
    fileIdentities: Map<string, string>;
    reloadTimer: ReturnType<typeof setTimeout> | null;
    artifact: GameRuntimeArtifactCompileResult | null;
};

/**
 * One queued or running call to {@link PreviewManager.launch}, and the two handles a stop needs to
 * unwind it: the flag every step checks, and the compile worker to kill.
 *
 * Separate from {@link PreviewSession} because a stop has to be able to cancel a launch that has no
 * session yet - the port allocation and the teardown of the previous session both happen before one
 * exists, and a stop that arrived in that window used to be lost.
 */
type PreviewLaunchAttempt = {
    cancelled: boolean;
    compileWorker: UtilityProcess | null;
    /**
     * Lets go of the weather bake this compile is sitting in, if it is.
     *
     * Separate from the worker above because it covers the window before that worker exists: the
     * clips are produced first, and a cancel arriving then used to reach nothing at all.
     */
    abandonWeatherBake: (() => void) | null;
    session: PreviewSession | null;
};

const SHUTDOWN_TIMEOUT_MS = 5000;
/** How long to wait before re-dialling a control socket that is not listening yet. */
const SHUTDOWN_RETRY_DELAY_MS = 150;
/** Interactive previews each own a full Electron runtime; keep only a small pool alive. */
export const MAX_CONCURRENT_PREVIEWS = 2;

/** Outcome of a single dial to a preview runtime's control socket. Never rejects. */
type ShutdownAttempt =
    | { outcome: "done" }
    /** Nothing answered. Normal in the seconds after a launch - worth retrying. */
    | { outcome: "unreachable"; error: Error }
    /** The runtime answered and said no. Retrying would only repeat it. */
    | { outcome: "refused"; error: Error };

type PreviewRunnerResolverApp = Pick<App, "isPackaged" | "resolveResource">;

export function formatPreviewProcessOutput(chunk: Buffer): string | null {
    const text = chunk.toString("utf-8").replace(/\r\n?/g, "\n");
    if (text.trim().length === 0) {
        return null;
    }
    return text.replace(/^\n+|\n+$/g, "");
}

/**
 * The `<platform>-<arch>` key a preview's sidecars are taken from: this host's,
 * because the preview runner is this host's own Electron. A production build
 * picks the key from the target being packaged instead.
 */
export function hostSidecarPlatformKey(): string {
    const platform = currentGameBuildPlatform();
    return buildDependencyPlatformKey(platform, normalizeGameBuildArch(platform, process.arch));
}

export function resolvePreviewRunnerBinaryForApp(
    app: PreviewRunnerResolverApp,
    currentExecutable = process.execPath,
): string {
    if (!app.isPackaged()) {
        if (typeof currentExecutable !== "string" || currentExecutable.length === 0) {
            throw new Error("Current Electron executable path is not available");
        }
        return currentExecutable;
    }
    const runnerDist = app.resolveResource(path.join("preview-runner", "dist"));
    const binary = process.platform === "darwin"
        ? path.join(runnerDist, "Electron.app", "Contents", "MacOS", "Electron")
        : process.platform === "win32"
          ? path.join(runnerDist, "electron.exe")
          : path.join(runnerDist, "electron");
    if (!fs.existsSync(binary)) {
        throw new Error(`Embedded preview runner not found: ${binary}`);
    }
    return binary;
}

export class PreviewManager {
    private readonly sessions = new Map<string, PreviewSession>();
    private readonly operations = new Map<string, Promise<PreviewStatus>>();
    /**
     * Launches queued or in flight, per project. `stop` cancels every one of them - see the note
     * there for why it cannot wait its turn in {@link operations} to do it.
     */
    private readonly launchAttempts = new Map<string, Set<PreviewLaunchAttempt>>();

    constructor(
        private readonly app: App,
        options: { getSystemIdleSeconds?: SystemIdleSeconds } = {},
    ) {
        watchRuntimeIdle({
            isActive: () => [...this.sessions.values()].some(session =>
                session.status !== "idle" && session.status !== "error" && session.status !== "stopping"),
            onIdle: () => {
                void this.stopAll();
            },
            getSystemIdleSeconds: options.getSystemIdleSeconds,
        });
    }

    public getStatus(projectPath?: string): PreviewStatus {
        if (projectPath) {
            return this.sessions.get(this.projectKey(projectPath))?.status ?? "idle";
        }
        return [...this.sessions.values()].find(session => session.status !== "idle")?.status ?? "idle";
    }

    /**
     * Start (or restart) the preview runtime for a project.
     *
     * Refuses while the workspace is frozen. `RunControl` already disables Preview there, but a
     * launch is IPC straight into this method - a keybinding, a plugin, a stale renderer or a second
     * window can still ask, and this is the only place that can say no.
     * Dev Mode stays allowed, which is the decision in §1, and nothing here touches it.
     *
     * The guard sits on this entry rather than inside `launchNow` so it also covers the one launch
     * nobody clicks: {@link scheduleRelaunch}, the file-watcher's debounced relaunch. Refusing there
     * leaves the already-running preview alone rather than tearing it down - the previous session is
     * only stopped once `launchNow` starts.
     *
     * Rejects rather than answering "idle": a caller that is not the UI has to be told why, and the
     * console line below is what the author reads (a failed launch IPC reaches the renderer as a
     * status change with the message dropped).
     */
    public launch(projectPath: string, entry: GameRuntimeLaunchEntry): Promise<PreviewStatus> {
        const distrusted = refuseDistrustedOperation(this.app, projectPath, "preview");
        if (distrusted) {
            return Promise.reject(new Error(distrusted));
        }
        // Another Studio has this project, and this one's workspace for it is on the error screen.
        // A preview would still compile and run - from disk, into `.nlstudio/preview`, which is the
        // other Studio's to write. See `projectSessionGate`.
        const heldElsewhere = refuseProjectHeldElsewhere(this.app, projectPath, "preview");
        if (heldElsewhere) {
            return Promise.reject(new Error(heldElsewhere));
        }
        const frozen = getWorkspaceFreeze(projectPath);
        if (frozen !== null && refusesOperations(frozen)) {
            const message = workspaceFrozenMessage(frozen, "preview");
            emitWorkspaceConsoleLog(this.app, projectPath, { level: "error", source: "Preview", message });
            return Promise.reject(new Error(message));
        }
        const key = this.projectKey(projectPath);
        if (this.activePreviewProjects(key) >= MAX_CONCURRENT_PREVIEWS) {
            const message = `At most ${MAX_CONCURRENT_PREVIEWS} preview runtimes can run at once. Stop another preview first.`;
            emitWorkspaceConsoleLog(this.app, projectPath, { level: "error", source: "Preview", message });
            return Promise.reject(new Error(message));
        }
        const attempt: PreviewLaunchAttempt = { cancelled: false, compileWorker: null, abandonWeatherBake: null, session: null };
        const attempts = this.launchAttempts.get(key) ?? new Set<PreviewLaunchAttempt>();
        attempts.add(attempt);
        this.launchAttempts.set(key, attempts);

        const running = this.enqueue(key, () => this.launchNow(projectPath, entry, attempt));
        const forget = () => {
            attempts.delete(attempt);
            if (attempts.size === 0 && this.launchAttempts.get(key) === attempts) {
                this.launchAttempts.delete(key);
            }
        };
        running.then(forget, forget);
        return running;
    }

    /**
     * Stop the preview, whatever stage it is at - including one that is still compiling.
     *
     * The cancel happens here, synchronously, rather than inside the queued operation below. A launch
     * holds the per-project queue for the whole artifact compile, which is ~20s on a project with
     * asset protection on, and a stop that only did its work when its turn came did nothing at all
     * while the author watched, then landed *after* the runtime had been spawned and killed the
     * window seconds after it appeared. Cancelling up front is what makes Stop mean something during
     * a compile - and what stops a launch the author already abandoned from opening a window at all.
     *
     * The queued half still runs, and is what tears down a preview that did reach `running`.
     */
    public stop(projectPath: string): Promise<PreviewStatus> {
        const key = this.projectKey(projectPath);
        this.cancelLaunches(key);
        return this.enqueue(key, async () => {
            const session = this.sessions.get(key);
            if (!session) {
                return "idle";
            }
            await this.stopSession(session);
            return "idle";
        });
    }

    /**
     * Tell every queued or in-flight launch for this project to give up, and kill the compile that
     * one of them is probably sitting in. Killing the worker is what makes the cancel immediate:
     * `compileGameRuntimeArtifactInWorker` turns its exit into a rejection, so the launch unwinds
     * within milliseconds instead of at the end of the compile.
     */
    /**
     * Stop every preview, whichever project it belongs to. Used on the way out of the app.
     *
     * This one matters more than its Dev Mode twin: a preview is a **separate process**, not a
     * window Electron takes down with the app. On Windows the job object happens to reap it; on
     * macOS and Linux it is reparented and outlives Studio entirely.
     */
    public async stopAll(): Promise<void> {
        const projects = new Set([...this.sessions.keys(), ...this.launchAttempts.keys()]);
        await Promise.allSettled([...projects].map(projectPath => this.stop(projectPath)));
    }

    /**
     * Clear a project's Preview player data: the save slots and the persistence file the preview
     * runtime keeps beside the compiled app, at `<project>/.nlstudio/preview/userData`.
     *
     * Only those two, not the whole userData directory: the rest of it is the runtime's Chromium
     * profile, which is a cache the next launch rebuilds and never the thing an author's game poisons.
     *
     * Refuses while a preview for this project is running or launching. That runtime is a separate
     * process still writing to these files; deleting them under it would race a write and leave the
     * store in whatever state the race landed on. The caller stops the preview first.
     */
    public async resetPlayerData(projectPath: string): Promise<void> {
        const key = this.projectKey(projectPath);
        const status = this.getStatus(projectPath);
        const launching = (this.launchAttempts.get(key)?.size ?? 0) > 0;
        // Refuse only while a preview is genuinely live - the same states `isPreviewRuntimeActive`
        // greys the button under. A session left in "error" after a failed launch has no process
        // writing these files, and blocking on it would strand the author the reset exists to help.
        if (launching || (status !== "idle" && status !== "error")) {
            throw new Error("Stop the preview before resetting its player data");
        }
        const userDataDir = path.join(path.resolve(projectPath), ".nlstudio", "preview", "userData");
        // Inside the author's project, so unpatched like every other path there (see unpatchedFs.ts).
        await unpatchedFsPromises.rm(path.join(userDataDir, "saves"), { recursive: true, force: true });
        await unpatchedFsPromises.rm(path.join(userDataDir, "persistence.json"), { force: true });
    }

    private cancelLaunches(key: string): void {
        for (const attempt of this.launchAttempts.get(key) ?? []) {
            attempt.cancelled = true;
            // So the toolbar reads "stopping" for the moment it takes to unwind, rather than
            // sitting on "compiling" for a compile that is already being abandoned.
            if (attempt.session) {
                attempt.session.status = "stopping";
            }
            // Before the worker: a launch cancelled while its clips are being made has no worker
            // to kill yet, and the bake is the long half.
            attempt.abandonWeatherBake?.();
            attempt.abandonWeatherBake = null;
            attempt.compileWorker?.kill();
            attempt.compileWorker = null;
        }
    }

    /**
     * Bail out of a launch the author has stopped. What catches this reads `attempt.cancelled`
     * rather than the error, because the compile worker's own rejection arrives as a plain Error
     * and has to unwind down exactly the same path.
     */
    private ensureNotCancelled(attempt: PreviewLaunchAttempt): void {
        if (attempt.cancelled) {
            throw new Error("Preview launch cancelled");
        }
    }

    /**
     * Count other projects occupying a runtime slot. Pending attempts count synchronously, before
     * their session exists, so three launches in one tick cannot all pass the limit.
     */
    private activePreviewProjects(excludeKey: string): number {
        const active = new Set<string>();
        for (const [key, session] of this.sessions) {
            if (key !== excludeKey && session.status !== "idle" && session.status !== "error") {
                active.add(key);
            }
        }
        for (const [key, attempts] of this.launchAttempts) {
            if (key !== excludeKey && attempts.size > 0) {
                active.add(key);
            }
        }
        return active.size;
    }

    private async launchNow(
        projectPath: string,
        entry: GameRuntimeLaunchEntry,
        attempt: PreviewLaunchAttempt,
    ): Promise<PreviewStatus> {
        const normalizedProjectPath = path.resolve(projectPath);
        const key = this.projectKey(normalizedProjectPath);
        const previous = this.sessions.get(key);
        if (previous) {
            await this.stopSession(previous);
        }
        // A stop that arrived while the previous session was still being torn down was asking for
        // this launch not to happen either. Nothing exists yet, so there is nothing to unwind.
        if (attempt.cancelled) {
            return "idle";
        }

        const session: PreviewSession = {
            id: crypto.randomUUID(),
            projectPath: normalizedProjectPath,
            entry,
            status: "preparing",
            controlPort: await allocateLocalPort(),
            controlToken: crypto.randomBytes(32).toString("hex"),
            process: null,
            watcher: null,
            assetWatcher: null,
            // Handed on from the session this launch replaces, because a relaunch is exactly when
            // this matters: compiling copies every asset the preview ships, which moves their access
            // times, and a watch that had learnt nothing yet would take each of those events as an
            // edit and relaunch again.
            fileIdentities: previous?.fileIdentities ?? new Map(),
            reloadTimer: null,
            artifact: null,
        };
        attempt.session = session;
        this.sessions.set(key, session);

        try {
            // The port allocation above was awaited, so a stop could have landed against a session
            // that was not yet reachable from `sessions`. It is now.
            this.ensureNotCancelled(attempt);
            this.emitVerbose(session, `launch requested: ${this.describeEntry(entry)}`);
            session.status = "compiling";
            this.emitVerbose(session, "artifact compile started");
            const pluginSelection = await this.selectRuntimePlugins(normalizedProjectPath);
            if (pluginSelection.errors.length > 0) {
                throw new Error(`Plugin validation failed:\n${pluginSelection.errors.join("\n")}`);
            }
            if (pluginSelection.fallbackAll && pluginSelection.selected.length > 0) {
                this.emitVerbose(session, "project has no plugin dependency table; packaging every enabled runtime plugin");
            }
            // One line per reason, never one line for both. "Unused by this project" is true of a
            // plugin the dependency table does not name and false of one it names and could not
            // resolve - and the second is a problem the author has to fix, reported here as though
            // it were a choice they had made.
            const notDeclared = pluginSelection.excluded.filter(entry => entry.reason === "notDeclared");
            const unusable = pluginSelection.excluded.filter(entry => entry.reason === "unusable");
            if (notDeclared.length > 0) {
                this.emitVerbose(session, `runtime plugins not packaged (not a dependency of this project): ${notDeclared.map(entry => entry.pluginId).join(", ")}`);
            }
            if (unusable.length > 0) {
                this.emitVerbose(session, `runtime plugins not packaged (a dependency of this project that cannot be loaded): ${unusable.map(entry => entry.pluginId).join(", ")}`);
            }
            if (pluginSelection.selected.length > 0) {
                this.emitVerbose(session, `packaging runtime plugin(s): ${pluginSelection.selected.map(source => source.manifest.id).join(", ")}`);
            }
            const sealing = await resolveRunSealing({
                projectPath: normalizedProjectPath,
                choice: { by: "preview-setting", settings: this.app.getGlobalState() },
            });
            const sealingLine = runSealingLogLine(sealing);
            if (sealingLine) {
                this.emitVerbose(session, sealingLine);
            }
            this.ensureNotCancelled(attempt);
            const runVariant = await resolveRunVariant(this.app.getGlobalState(), normalizedProjectPath);
            const runDlc = await resolveRunDlc(this.app.getGlobalState(), normalizedProjectPath);
            // Compiled in a forked utility process, not on the main thread:
            // sealing a protected pack drives the native codec through many
            // seconds of synchronous CPU that would otherwise freeze Studio.
            const artifact = await compileGameRuntimeArtifactInWorker(this.app, {
                projectPath: normalizedProjectPath,
                entry,
                runtimeDistDir: this.getRuntimeDistDir(),
                runtimeVersion: this.readRuntimeVersion(),
                outputRoot: path.join(normalizedProjectPath, ".nlstudio", "preview"),
                preview: {
                    controlPort: session.controlPort,
                    controlToken: session.controlToken,
                },
                runtimePlugins: pluginSelection.selected,
                mode: "preview",
                // What edition this run is. Read from the machine's own setting rather than taken
                // from the launch request: nothing about a run needs the renderer's word for it, and
                // the three launch surfaces keep the shapes they had. `packaging` stays off - this
                // folds the variant without planning what a package would leave out.
                ...(runVariant ? { appTag: { id: runVariant.id, name: runVariant.name } } : {}),
                // Which DLC this run has installed, from the same machine setting the variant comes
                // from. Empty until the author ticks one, so a preview is the base game by default.
                includedDlc: runDlc,
                protectAssets: sealing.kind === "sealed",
                // A preview runs on this machine, so it ships this machine's
                // sidecars. Without this the preview would be the one shell that
                // silently lacks them, and testing a sidecar would mean a full
                // production build every time - which is exactly the loop a
                // preview exists to avoid.
                platformKeys: [hostSidecarPlatformKey()],
                // `dep:` sidecar includes resolve through the build dependency
                // cache, so the compile needs its root even in preview.
                hostCacheRoot: this.app.getCacheRootDir(),
                downloadRewrites: currentDownloadRewrites(),
            }, {
                // Tracked so `cancelLaunches` can kill the compile mid-flight; without this a stop
                // could only ever be honoured once the compile had run to completion.
                onStart: worker => { attempt.compileWorker = worker; },
                onWeatherBake: abandon => { attempt.abandonWeatherBake = abandon; },
                cancelled: () => attempt.cancelled,
            });
            attempt.compileWorker = null;
            this.ensureNotCancelled(attempt);
            session.artifact = artifact;
            this.emitVerbose(
                session,
                `artifact compile finished: ${path.relative(normalizedProjectPath, artifact.appDir)} (${artifact.copiedAssetCount} asset(s))`,
            );
            // A preview runs with a script that did not compile, the way Dev Mode does - it is where
            // the author fixes one - but not in silence: the packaged runtime has no issue list, so
            // without this line the layer would simply do nothing on screen.
            for (const message of listScriptCompileFailures(artifact.pack?.bundle?.ui?.scripts)) {
                this.emitWorkspaceConsoleLog(session, { level: "error", source: "Preview", message });
            }

            session.status = "launching";
            // The last point at which a cancel is free. Everything from the spawn below to
            // `return session.status` is synchronous, so nothing can land in between; a stop that
            // arrives after this one goes through the queued teardown instead.
            this.ensureNotCancelled(attempt);
            const electronBinary = this.resolvePreviewRunnerBinary();
            session.process = spawn(electronBinary, [artifact.appDir], {
                cwd: artifact.appDir,
                stdio: ["ignore", "pipe", "pipe"],
                env: previewRunnerEnv(electronBinary, {
                    ...process.env,
                    NARRALEAF_STUDIO_PREVIEW: "1",
                }),
            });
            this.attachProcessLogging(session);
            const child = session.process;
            child.once("exit", (code, signal) => {
                this.emitVerbose(session, `runtime exited: code=${code ?? "null"} signal=${signal ?? "null"}`);
                this.disposeWatcher(session);
                this.clearReloadTimer(session);
                session.process = null;
                if (this.sessions.get(key) === session) {
                    this.sessions.delete(key);
                }
            });
            session.status = "running";
            this.watchProjectFiles(session);
            this.emitWorkspaceConsoleLog(session, {
                level: "success",
                source: "Preview",
                message: "Preview runtime launched",
            });
            return session.status;
        } catch (error) {
            // A cancel is the author getting what they asked for, not a failure: leave no session
            // behind (so the queued stop finds nothing to tear down) and report plain "idle", so
            // the toolbar goes back to Run rather than showing an error the author caused.
            if (attempt.cancelled) {
                this.discardSession(key, session);
                this.emitWorkspaceConsoleLog(session, {
                    level: "warning",
                    source: "Preview",
                    message: "launch cancelled",
                });
                return "idle";
            }
            const message = error instanceof Error ? error.message : String(error);
            session.status = "error";
            this.app.logger.error("[Preview] launch failed", error);
            this.emitWorkspaceConsoleLog(session, {
                level: "error",
                source: "Preview",
                message: `launch failed: ${message}`,
            });
            return "error";
        }
    }

    /** Drop a session that never reached a running runtime. Nothing to shut down, only to forget. */
    private discardSession(key: string, session: PreviewSession): void {
        this.disposeWatcher(session);
        this.clearReloadTimer(session);
        session.status = "idle";
        if (this.sessions.get(key) === session) {
            this.sessions.delete(key);
        }
    }

    /**
     * Resolve which plugin runtime entries ship with this project's pack: the
     * project dependency table drives selection; static blueprint-node
     * validation turns a would-be silent runtime failure into a launch error.
     */
    private async selectRuntimePlugins(projectPath: string): Promise<RuntimePluginPackSelection> {
        const projectConfig = await readProjectConfigFromDir(projectPath).catch(() => null);
        const installed = (await this.app.pluginManager.listPlugins()).map(plugin => ({
            id: plugin.pluginId,
            version: plugin.manifest.version,
            enabled: plugin.enabled,
        }));
        return selectProjectRuntimePlugins({
            dependencies: projectConfig?.dependencies,
            available: await this.app.pluginManager.listRuntimePluginPackSources(),
            installed,
        });
    }

    private async stopSession(session: PreviewSession): Promise<void> {
        session.status = "stopping";
        this.emitVerbose(session, "stop requested");
        this.disposeWatcher(session);
        this.clearReloadTimer(session);

        const child = session.process;
        if (child && isChildRunning(child)) {
            await this.requestRuntimeShutdown(session).catch(error => {
                this.emitWorkspaceConsoleLog(session, {
                    level: "warning",
                    source: "Preview",
                    message: `graceful shutdown failed: ${error instanceof Error ? error.message : String(error)}`,
                });
            });
            const exited = await waitForChildExit(child, SHUTDOWN_TIMEOUT_MS);
            if (!exited && isChildRunning(child)) {
                this.emitWorkspaceConsoleLog(session, {
                    level: "warning",
                    source: "Preview",
                    message: "runtime did not exit in time; killing process",
                });
                child.kill("SIGTERM");
                await waitForChildExit(child, 1000);
                if (isChildRunning(child)) {
                    child.kill("SIGKILL");
                }
            }
        }
        session.process = null;

        if (this.sessions.get(this.projectKey(session.projectPath)) === session) {
            this.sessions.delete(this.projectKey(session.projectPath));
        }
    }

    /**
     * Ask the runtime to quit itself over its control socket, retrying until it is listening.
     *
     * The retry is the point. The control server only starts once the runtime has read its pack, so
     * a stop issued in the first seconds after a launch always arrives before anything is listening
     * - and a single dial that gave up on that refusal reported "graceful shutdown failed", then sat
     * out the whole {@link SHUTDOWN_TIMEOUT_MS} before SIGTERM. Stopping a preview you just started
     * therefore always took five seconds and always ended in a kill.
     *
     * Bounded by the same deadline, and abandoned the moment the child exits on its own.
     */
    private async requestRuntimeShutdown(session: PreviewSession): Promise<void> {
        const deadline = Date.now() + SHUTDOWN_TIMEOUT_MS;
        for (;;) {
            const child = session.process;
            if (!child || !isChildRunning(child)) {
                return;
            }
            const attempt = await sendShutdownCommand(session.controlPort, session.controlToken, deadline);
            if (attempt.outcome === "done") {
                return;
            }
            // A runtime that answered and refused will refuse again; only silence is worth retrying.
            if (attempt.outcome === "refused" || Date.now() + SHUTDOWN_RETRY_DELAY_MS >= deadline) {
                throw attempt.error;
            }
            await delay(SHUTDOWN_RETRY_DELAY_MS);
        }
    }

    private watchProjectFiles(session: PreviewSession): void {
        if (session.watcher) {
            return;
        }
        const projectPath = session.projectPath;
        const uidocPath = path.join(projectPath, "editor", "ui", "uidoc.json");
        const uigraphsPath = path.join(projectPath, "editor", "ui", "uigraphs.json");
        const storyRoot = path.join(projectPath, "editor", "story");
        const characterStorePath = path.join(projectPath, "editor", "services", "character.json");
        const assetsRoot = path.join(projectPath, "assets");
        const blueprintMetaPath = path.join(assetsRoot, "assets.metadata.blueprint.json");
        const assetsContentRoot = path.join(assetsRoot, "content");
        // One handle for the whole asset tree instead of chokidar's one per file and per directory
        // in it - `watchSubtree` has the measurement. `assetsRoot` covers `assets/content` and the
        // metadata shards beside it, which is why both drop out of the list below together.
        session.assetWatcher = watchSubtree(assetsRoot, session.fileIdentities, file => {
            this.scheduleRelaunch(session, "change", file);
        });
        const documentPaths = [
            uidocPath,
            uigraphsPath,
            storyRoot,
            characterStorePath,
        ];
        if (!session.assetWatcher) {
            // No recursive watch to be had here. Back to what this always did.
            documentPaths.push(blueprintMetaPath, assetsContentRoot, assetsRoot);
        }
        session.watcher = chokidar.watch(
            documentPaths,
            // See DevModeManager: the atomic writer's scratch siblings are not project changes.
            // `alwaysStat` so `watchedFileChanged` has a modification time and a size to compare;
            // without it every reported change would have to be taken at face value, and the compile
            // this watch belongs to reads every asset in the project.
            { ignoreInitial: true, ignored: ATOMIC_WRITE_TEMP_PATTERN, alwaysStat: true },
        );
        session.watcher.on("add", (file, stats) => {
            rememberWatchedFile(session.fileIdentities, file, stats);
            this.scheduleRelaunch(session, "add", file);
        });
        session.watcher.on("change", (file, stats) => {
            if (!watchedFileChanged(session.fileIdentities, file, stats)) {
                return;
            }
            this.scheduleRelaunch(session, "change", file);
        });
        session.watcher.on("unlink", file => {
            session.fileIdentities.delete(file);
            this.scheduleRelaunch(session, "unlink", file);
        });
    }

    private scheduleRelaunch(session: PreviewSession, event: string, file: string): void {
        this.clearReloadTimer(session);
        this.emitVerbose(session, `project file ${event}; scheduling relaunch: ${path.relative(session.projectPath, file)}`);
        session.reloadTimer = setTimeout(() => {
            session.reloadTimer = null;
            void this.launch(session.projectPath, session.entry).catch(error => {
                this.app.logger.error("[Preview] relaunch failed", error);
            });
        }, 300);
    }

    private attachProcessLogging(session: PreviewSession): void {
        const child = session.process;
        if (!child) {
            return;
        }
        child.stdout?.on("data", chunk => {
            this.emitProcessOutput(session, "info", chunk);
        });
        child.stderr?.on("data", chunk => {
            this.emitProcessOutput(session, "warning", chunk);
        });
        child.on("error", error => {
            this.emitWorkspaceConsoleLog(session, {
                level: "error",
                source: "Preview",
                message: error.message,
            });
        });
    }

    private emitProcessOutput(session: PreviewSession, level: DevModeConsoleLogPayload["level"], chunk: Buffer): void {
        const message = formatPreviewProcessOutput(chunk);
        if (!message) {
            return;
        }
        this.emitWorkspaceConsoleLog(session, {
            level,
            source: "Preview Runtime",
            message,
        });
    }

    private disposeWatcher(session: PreviewSession): void {
        if (session.assetWatcher) {
            session.assetWatcher.close();
            session.assetWatcher = null;
        }
        if (!session.watcher) {
            return;
        }
        void session.watcher.close();
        session.watcher = null;
    }

    private clearReloadTimer(session: PreviewSession): void {
        if (!session.reloadTimer) {
            return;
        }
        clearTimeout(session.reloadTimer);
        session.reloadTimer = null;
    }

    private enqueue(projectPath: string, operation: () => Promise<PreviewStatus>): Promise<PreviewStatus> {
        const key = this.projectKey(projectPath);
        const previous = this.operations.get(key) ?? Promise.resolve("idle" as PreviewStatus);
        const next = previous
            .catch(() => "error" as PreviewStatus)
            .then(operation);
        const tracked = next.finally(() => {
            if (this.operations.get(key) === tracked) {
                this.operations.delete(key);
            }
        });
        this.operations.set(key, tracked);
        return next;
    }

    private getRuntimeDistDir(): string {
        return path.join(this.app.getDistDir(), "runtime");
    }

    private readRuntimeVersion(): string {
        try {
            return this.app.getAppInfo().version;
        } catch {
            return "0.0.0";
        }
    }

    private resolvePreviewRunnerBinary(): string {
        return resolvePreviewRunnerBinaryForApp(this.app);
    }

    private emitVerbose(session: PreviewSession, message: string): void {
        this.emitWorkspaceConsoleLog(session, {
            level: "verbose",
            source: "Preview",
            message,
        });
    }

    private emitWorkspaceConsoleLog(session: PreviewSession, payload: DevModeConsoleLogPayload): void {
        emitWorkspaceConsoleLog(this.app, session.projectPath, payload);
    }

    private describeEntry(entry: GameRuntimeLaunchEntry): string {
        if (entry.kind === "surface") {
            return `surface ${entry.surfaceId ?? "(entry page)"}`;
        }
        return `story ${entry.storyId}:${entry.sceneId}`;
    }

    /**
     * The key a project's session is filed under.
     *
     * `normalizeProjectPath` rather than `path.resolve` alone, so this agrees with the window layer
     * about what "the same project" is - on Windows that is a case fold as well as a separator one.
     */
    private projectKey(projectPath: string): string {
        return normalizeProjectPath(path.resolve(projectPath));
    }
}

function allocateLocalPort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            if (!address || typeof address === "string") {
                server.close();
                reject(new Error("Failed to allocate local preview port"));
                return;
            }
            const port = address.port;
            server.close(error => {
                if (error) {
                    reject(error);
                } else {
                    resolve(port);
                }
            });
        });
    });
}

/**
 * One dial to a preview runtime's control socket. Resolves with what happened rather than
 * rejecting, so the caller can tell "nobody is listening yet" from "it said no".
 */
function sendShutdownCommand(port: number, token: string, deadline: number): Promise<ShutdownAttempt> {
    return new Promise(resolve => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        let settled = false;
        const settle = (attempt: ShutdownAttempt) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timeout);
            ws.close();
            resolve(attempt);
        };
        const timeout = setTimeout(
            () => settle({ outcome: "unreachable", error: new Error("shutdown websocket timed out") }),
            Math.max(0, deadline - Date.now()),
        );
        ws.on("open", () => {
            ws.send(JSON.stringify({ type: "shutdown", token }));
        });
        ws.on("message", raw => {
            let payload: { ok?: unknown; error?: unknown };
            try {
                payload = JSON.parse(raw.toString()) as { ok?: unknown; error?: unknown };
            } catch {
                settle({ outcome: "refused", error: new Error("invalid shutdown response") });
                return;
            }
            settle(payload.ok === true
                ? { outcome: "done" }
                : { outcome: "refused", error: new Error(typeof payload.error === "string" ? payload.error : "shutdown rejected") });
        });
        // Connection refused while the runtime is still booting lands here, and is the reason the
        // caller retries rather than treating the first error as the answer.
        ws.on("error", error => settle({ outcome: "unreachable", error }));
    });
}

function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function isChildRunning(child: ChildProcess): boolean {
    return child.exitCode === null && child.signalCode === null;
}

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
    if (!isChildRunning(child)) {
        return Promise.resolve(true);
    }
    return new Promise(resolve => {
        const timeout = setTimeout(() => {
            cleanup();
            resolve(false);
        }, timeoutMs);
        const onExit = () => {
            cleanup();
            resolve(true);
        };
        const cleanup = () => {
            clearTimeout(timeout);
            child.off("exit", onExit);
        };
        child.once("exit", onExit);
    });
}
