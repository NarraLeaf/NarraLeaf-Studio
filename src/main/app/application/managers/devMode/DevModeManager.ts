import { refuseDistrustedOperation } from "../../utils/projectTrustGate";
import { refuseProjectHeldElsewhere } from "../../utils/projectSessionGate";
import { SCRIPTS_DIR, SCRIPTS_GENERATED_DIR, SCRIPTS_MODULES_DIR } from "@shared/project/scriptsDirectory";
import path from "path";
import crypto from "crypto";
import chokidar, { FSWatcher } from "chokidar";
import { App } from "@/app/app";
import { AppWindow } from "../window/appWindow";
import { IPCEventType } from "@shared/types/ipcEvents";
import { BRAND_DOCUMENT_PATH } from "@shared/documents/specs";
import { ATOMIC_WRITE_TEMP_PATTERN } from "@shared/utils/fs";
import { DevModeBundle, DevModeConsoleLogPayload, DevModeEntry, DevModeStatus } from "@shared/types/devMode";
import { DEV_MODE_AGENT_HIDDEN_IDLE_MS, DEV_MODE_AGENT_IDLE_MS, DevModeAgentErrorCode, type DevModeAgentAction, type DevModeAgentResult } from "@shared/types/devMode";
import { DevModeAgentError, driveDevModeWindow } from "./devModeAgentDrive";
import type { RevisionId } from "@shared/types/vcs";
import { WindowAppType } from "@shared/types/window";
import { devModeDiskBundleSource } from "./pipeline/bundleAssembler";
import type { DevModeBundleSource } from "./pipeline/types";
import { resolveRunDlc } from "../../utils/runDlc";
import { resolveRunVariant } from "../../utils/runVariant";
import { readRunLocaleChoice, resolveRunLocale } from "../../utils/runLocale";
import { rememberWatchedFile, watchedFileChanged } from "../../utils/watchedFileIdentity";
import { watchSubtree, type SubtreeWatcher } from "../../utils/subtreeWatcher";
import { resolveDevModeLaunchSource } from "./revisionLaunchSource";
import { removeRevisionSnapshots } from "../vcs/revisionSnapshot";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { isProjectAssetPath } from "@shared/devMode/assetRevision";
import type { LocaleCode } from "@shared/i18n";
import { getMainLocale, getMainTranslator } from "../../i18n";

type DevModeSession = {
    id: string;
    projectPath: string;
    /**
     * The directory the compile path reads, which is NOT always the project.
     *
     * While the workspace is showing a past revision, this is a snapshot of that revision and the
     * author's own files are left alone. Everything that identifies the
     * session - the key in `sessions`, which workspace window gets its console output, which project's
     * freeze is consulted - stays `projectPath`; only reads move.
     */
    sourcePath: string;
    /** Set when {@link sourcePath} is a snapshot. Also what stops the file watcher being installed. */
    sourceRevision?: RevisionId;
    entry: DevModeEntry;
    /**
     * When the author asked for this run, wall-clock milliseconds - the zero the window's
     * performance timeline is placed against (see `gameLaunchTiming`). Taken as the request arrives,
     * before it waits behind anything else this project had queued, because that wait is part of
     * what the author sat through.
     */
    requestedAt: number;
    status: DevModeStatus;
    window: AppWindow<WindowAppType.DevMode> | null;
    windowReady: boolean;
    /**
     * Whether the page in the window has been sent a bundle or an error. A page that comes up while
     * this is set is a reload of one that had, and what was sent went with the old page; see
     * {@link DevModeManager.refillReloadedPage}.
     */
    pageServed: boolean;
    revision: number;
    watcher: FSWatcher | null;
    /** The asset library's own watch; see {@link watchSubtree}. Null when chokidar covers it. */
    assetWatcher: SubtreeWatcher | null;
    /**
     * `mtimeMs:size` per watched file, as of the last event this session accepted. See
     * {@link DevModeManager.fileContentChanged}.
     */
    fileIdentities: Map<string, string>;
    /**
     * How many times a file under the project's `assets/` directory has changed since this session
     * started.
     *
     * Travels on the bundle so the Dev Mode window can tell a reload that touched assets from one
     * that only touched documents. Resolving the whole asset library to URLs is the most expensive
     * step of a reload, and its answers stay valid for exactly as long as no asset file moves - a
     * grant token is derived from the file's path, size and modification time. See
     * {@link DevModeBundle.assetRevision}.
     */
    assetRevision: number;
    pendingBundle: DevModeBundle | null;
    pendingError: string | null;
    /**
     * A story this session has been asked to start in the window it already has, waiting for the
     * window to be ready. Sent before the bundle it belongs to, so the window is holding the
     * instruction by the time the recompiled documents arrive.
     */
    pendingStartStory: { token: number; storyId: string; sceneId: string; startBlockId?: string; snapshotId?: string } | null;
    /** The last in-place start, kept after it is sent: what a reloaded page has to be told again. */
    lastStartStory: DevModeSession["pendingStartStory"];
    /** Rises with each in-place launch, so the window can tell one request from the next. */
    startToken: number;
    reloadTimer: ReturnType<typeof setTimeout> | null;
    /**
     * Set while an agent holds this session: it was launched by `playtest_start` and the author has
     * not launched over it since. See {@link DevModeManager.setAgentHold}.
     */
    agentHold: { idleTimer: ReturnType<typeof setTimeout>; client?: string } | null;
    /**
     * Set once the author has taken the session over from an agent and until they hand it back or
     * resume the agent another way. The window offers the hand-back while it is set.
     */
    takenOver: { client?: string } | null;
};

export type DevModeLaunchOptions = {
    /** Launched by an agent's play-test; see `agent` on `IPCEventType.devModeLaunch`. */
    agent?: boolean;
    /** That agent's client name, for the notice the window shows. */
    client?: string;
    /** Open that agent's window off screen; see `agentHidden` on `IPCEventType.devModeLaunch`. */
    hidden?: boolean;
};

/** What an agent asks for that would move the author's own game: every act, and settling a line, which may click. */
function actsOnGame(action: DevModeAgentAction): boolean {
    return action.kind === "advance" || action.kind === "pointer" || action.kind === "key"
        || (action.kind === "state" && action.settle === true);
}

function authorsSessionError(): DevModeAgentError {
    return new DevModeAgentError("The author is playing the game in Dev Mode themselves.", DevModeAgentErrorCode.authorSession);
}

export class DevModeManager {
    /**
     * Upper bound on how long the main process holds the Dev Mode window's close open while the
     * renderer's blueprints decide whether to intercept it. A synchronous decision returns in
     * milliseconds; the timeout only bounds a hung/crashed renderer, after which the window closes
     * (the documented default is that the window closes unless a blueprint cancels it).
     */
    private static readonly CloseDecisionTimeoutMs = 60 * 1000;

    /**
     * Upper bound on how long a Dev Mode window that has been told to close is given to actually go
     * away before it is destroyed outright.
     *
     * Closing is not the instant operation it looks like: Chromium dispatches `beforeunload` and
     * `unload` into the page and waits for the answer, and the page is a running game - the busiest
     * renderer Studio has. A page that never answers would otherwise leave a window hidden but
     * never destroyed, which is a leak nobody can see.
     */
    private static readonly CloseTeardownDeadlineMs = 3000;

    /**
     * Live sessions, one per project.
     *
     * Keyed rather than a single field because two projects can be open at once, and each owns its
     * own Dev Mode: launching one must not tear down the other's window, and a workspace asking for
     * status must be told about its own project rather than whichever session happens to exist.
     * Same shape as PreviewManager and GameBuildManager, which are keyed the same way.
     */
    private readonly sessions = new Map<string, DevModeSession>();
    /** Serializes launch/stop/reload per project, so a quick stop-then-start cannot interleave. */
    private readonly operations = new Map<string, Promise<DevModeStatus>>();
    /** Per-project stop generation invalidates launches queued before that stop. */
    private readonly stopGenerations = new Map<string, number>();
    /** In-flight snapshot removal per project. See {@link discardSnapshot} for why it must be shared. */
    private readonly snapshotDiscards = new Map<string, Promise<void>>();
    private readonly bundleSource: DevModeBundleSource;

    constructor(private readonly app: App, bundleSource?: DevModeBundleSource) {
        this.bundleSource = bundleSource ?? devModeDiskBundleSource;
    }

    /**
     * Dev Mode status for a project. Without a path this reports whether *any* project is running,
     * which only the app-wide surfaces (quit checks) should ask for - a workspace always passes its
     * own path, or it would show a neighbouring project's state as its own.
     */
    /** Whether an agent holds this project's session; see {@link setAgentHold}. */
    public isAgentHeld(projectPath: string): boolean {
        return this.sessions.get(this.projectKey(projectPath))?.agentHold != null;
    }

    /**
     * The author takes over the session an agent holds, from the notice in the Dev Mode window.
     *
     * The session becomes the author's: the window takes their input again, closes when they close it,
     * and has no idle limit. The workspace is told, and pauses the agent until the author resumes it,
     * so the agent's next act is refused with the reason instead of fighting the author for the game.
     * False when no agent held it (a second click, or the idle stop got there first).
     */
    public takeOverFromAgent(projectPath: string): boolean {
        const session = this.sessions.get(this.projectKey(projectPath));
        if (!session?.agentHold) {
            return false;
        }
        // Before the hold goes, so the one message the window gets says both.
        session.takenOver = session.agentHold.client ? { client: session.agentHold.client } : {};
        this.setAgentHold(session, false);
        this.emitWorkspaceConsoleLog(session, {
            level: "info",
            source: "Dev Mode",
            message: "taken over by the author; the agent is paused until they resume it.",
        });
        this.findWorkspaceWindow(session.projectPath)?.sendIpcEvent(IPCEventType.devModeAgentTakenOver, {
            projectPath: session.projectPath,
        });
        const window = session.window;
        if (window && !window.isClosed()) {
            void window.show();
            window.win.focus();
        }
        return true;
    }

    /**
     * The author hands a session they took over back to the agent, from the Dev Mode window. The agent
     * holds it again (read-only for the author, the idle limit running) and the workspace resumes the
     * agent. The window stays where it is. False when nothing was taken over.
     */
    public handBackToAgent(projectPath: string): boolean {
        const session = this.sessions.get(this.projectKey(projectPath));
        const takenOver = session?.takenOver;
        if (!session || !takenOver) {
            return false;
        }
        this.setAgentHold(session, true, takenOver.client);
        this.emitWorkspaceConsoleLog(session, {
            level: "info",
            source: "Dev Mode",
            message: "handed back to the agent by the author; the agent may go on.",
        });
        this.findWorkspaceWindow(session.projectPath)?.sendIpcEvent(IPCEventType.devModeAgentHandedBack, {
            projectPath: session.projectPath,
        });
        return true;
    }

    /**
     * The author resumed the agent some other way (the status bar's switch): the session stays theirs,
     * and the window stops offering the hand-back.
     */
    public endTakeover(projectPath: string): void {
        const session = this.sessions.get(this.projectKey(projectPath));
        if (!session?.takenOver) {
            return;
        }
        session.takenOver = null;
        this.sendAgentHold(session);
    }

    /**
     * Show this project's Dev Mode window and bring it forward. The author's way to watch a session an
     * agent holds after they closed its window; it stays held, so the page still takes no input.
     */
    public reveal(projectPath: string): boolean {
        const window = this.sessions.get(this.projectKey(projectPath))?.window;
        if (!window || window.isClosed()) {
            return false;
        }
        void window.show();
        window.win.focus();
        return true;
    }

    public getStatus(projectPath?: string): DevModeStatus {
        if (projectPath) {
            return this.sessions.get(this.projectKey(projectPath))?.status ?? "idle";
        }
        return [...this.sessions.values()].find(session => session.status !== "idle")?.status ?? "idle";
    }

    /**
     * An agent's play-test action on the project's running game: read it, capture it, or advance it.
     *
     * Answered by the Dev Mode window through the game's own test controls. A capture the game cannot
     * make - nothing has been entered yet, a page such as the title is showing - falls back to the
     * window's pixels. Every wait is bounded and every refusal carries a `code`
     * (`DevModeAgentErrorCode`); see `devModeAgentDrive`.
     */
    public async agentControl(projectPath: string, action: DevModeAgentAction): Promise<DevModeAgentResult> {
        const session = this.sessions.get(this.projectKey(projectPath));
        const window = session?.window;
        if (!session || !window || window.isClosed()) {
            throw new DevModeAgentError("Dev Mode is not running for this project.", DevModeAgentErrorCode.notRunning);
        }
        if (!session.agentHold && actsOnGame(action)) {
            throw authorsSessionError();
        }
        // Every call counts as activity, a refused one included: an agent polling a window that is
        // still loading is not idle.
        this.touchAgentHold(session);
        if (!session.windowReady) {
            throw new DevModeAgentError("The Dev Mode window is still loading.", DevModeAgentErrorCode.starting);
        }
        return driveDevModeWindow({
            ask: (driven, timeoutMs) => window.invokeIpcRequest(IPCEventType.devModeAgentDrive, { action: driven }, { timeoutMs }),
            // The rect arrives in the page's CSS pixels; `capturePage` takes the window's DIPs, which
            // differ by the page zoom (Studio's interface zoom applies to the Dev Mode window too).
            capturePage: async rect => {
                const contents = window.win.webContents;
                const zoom = contents.getZoomFactor() || 1;
                const area = rect
                    ? {
                        x: Math.max(0, Math.floor(rect.x * zoom)),
                        y: Math.max(0, Math.floor(rect.y * zoom)),
                        width: Math.max(1, Math.round(rect.width * zoom)),
                        height: Math.max(1, Math.round(rect.height * zoom)),
                    }
                    : undefined;
                try {
                    return (await (area ? contents.capturePage(area) : contents.capturePage())).toDataURL();
                } finally {
                    // The page put its agent notice away for this picture (`prepareWindowCapture`);
                    // telling it again who holds the session is what brings the notice back.
                    if (session.agentHold) {
                        this.sendAgentHold(session);
                    }
                }
            },
            // For the rest of this window's life once an agent has driven it, as a test-driven
            // standalone run is (`backgroundThrottling` in the runtime's main): between two calls the
            // game should go on typing and fading as it would in front of a player, not freeze
            // because the author's editor is in front of it. Without it, the capture of a covered
            // window never answered at all (see `keepPainting`). Electron's switch also keeps the
            // page from being hidden, which is what keeps its frames coming.
            keepPainting: () => {
                const contents = window.win.webContents;
                if (contents.getBackgroundThrottling()) {
                    contents.setBackgroundThrottling(false);
                }
            },
            isClosed: () => window.isClosed(),
        }, action);
    }

    public launch(projectPath: string, entry: DevModeEntry, options: DevModeLaunchOptions = {}): Promise<DevModeStatus> {
        // Before anything is built. A Dev Mode window resolves every asset through this project's
        // workspace, and a workspace turned away by another Studio never started - so the window
        // it would open is black, and says nothing about why.
        const refusal = refuseDistrustedOperation(this.app, projectPath, "Dev Mode")
            ?? refuseProjectHeldElsewhere(this.app, projectPath, "Dev Mode");
        if (refusal) {
            return Promise.reject(new Error(refusal));
        }
        const requestedAt = Date.now();
        const agent = options.agent === true ? { client: options.client, hidden: options.hidden === true } : null;
        const key = this.projectKey(projectPath);
        const generation = this.stopGenerations.get(key) ?? 0;
        return this.enqueue(projectPath, () => {
            if ((this.stopGenerations.get(key) ?? 0) !== generation) {
                return Promise.resolve("idle");
            }
            return this.launchNow(projectPath, entry, requestedAt, agent);
        });
    }

    /** With `agent`, only a session an agent holds is stopped; the author's own is refused. */
    public stop(projectPath: string, options: { agent?: boolean } = {}): Promise<DevModeStatus> {
        const key = this.projectKey(projectPath);
        if (!options.agent) {
            // An agent's stop does not call off a launch waiting its turn: that one is the author's.
            this.stopGenerations.set(key, (this.stopGenerations.get(key) ?? 0) + 1);
        }
        return this.enqueue(projectPath, async () => {
            if (options.agent && this.isAuthorPlaying(projectPath)) {
                throw authorsSessionError();
            }
            const session = this.sessions.get(key);
            if (!session) {
                return "idle";
            }
            this.emitVerbose(session, "stop requested");
            await this.terminateSession(session);
            return "idle";
        });
    }

    /**
     * End every session, whichever project it belongs to. Used on the way out of the app.
     *
     * Never throws: a session that cannot be torn down is not a reason to refuse to quit, and the
     * window it owns is closing anyway.
     */
    public async stopAll(): Promise<void> {
        const projects = new Set([...this.sessions.keys(), ...this.operations.keys()]);
        await Promise.allSettled([...projects].map(projectPath => this.stop(projectPath)));
    }

    /**
     * Recompile what this session is already running.
     *
     * Deliberately does NOT re-resolve where it compiles from: a session launched against a past
     * revision keeps that revision until it is stopped. Re-resolving would mean a reload silently
     * switching between the revision and the working tree depending on what the workspace happened to
     * be showing at the moment a file changed.
     */
    public reload(projectPath: string): Promise<DevModeStatus> {
        return this.enqueue(projectPath, async () => {
            const session = this.sessions.get(this.projectKey(projectPath));
            if (!session) {
                return "idle";
            }
            // A session that outlived its workspace's claim - the workspace reloaded onto the
            // error screen while this window stayed up. The compile would resolve its assets through
            // a workspace that is not running any more, and put up a stage with none of them; the
            // window says why instead, and keeps what it was showing.
            const heldElsewhere = refuseProjectHeldElsewhere(this.app, projectPath, "Dev Mode");
            if (heldElsewhere) {
                session.status = "error";
                this.queueSessionError(session, heldElsewhere);
                return "error";
            }
            try {
                this.emitVerbose(session, "reload requested");
                await this.compileAndSendBundle(session, "reloading");
                return session.status;
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                this.app.logger.error("[DevMode] reload failed", err);
                session.status = "error";
                this.emitWorkspaceConsoleLog(session, {
                    level: "error",
                    source: "Dev Mode",
                    message: `reload failed: ${message}`,
                });
                this.queueSessionError(session, message);
                return "error";
            }
        });
    }

    /**
     * Whether the author has a Dev Mode window of their own open: nothing an agent may take, restart
     * or close. One an agent holds is not theirs, and a session whose window is gone is nobody's.
     */
    private isAuthorPlaying(projectPath: string): boolean {
        const session = this.sessions.get(this.projectKey(projectPath));
        return Boolean(session && !session.agentHold && session.window && !session.window.isClosed());
    }

    private async launchNow(
        projectPath: string,
        entry: DevModeEntry,
        requestedAt: number,
        agent: { client?: string; hidden: boolean } | null,
    ): Promise<DevModeStatus> {
        if (agent && this.isAuthorPlaying(projectPath)) {
            throw authorsSessionError();
        }
        const key = this.projectKey(projectPath);
        // Only this project's session is replaced; other projects keep running.
        const previous = this.sessions.get(key);
        if (previous && entry.kind === "story" && previous.window && !previous.window.isClosed()) {
            // Before the window is focused: an agent's launch leaves a window the author put away
            // where it is, and the author's launch takes the session back and shows it.
            this.setAgentHold(previous, agent !== null, agent?.client);
            return this.relaunchInPlace(previous, entry);
        }
        if (previous) {
            await this.terminateSession(previous);
        }

        const session = this.createSession(projectPath, entry, requestedAt);
        this.sessions.set(key, session);
        this.setAgentHold(session, agent !== null, agent?.client);

        try {
            this.emitVerbose(session, `launch requested: ${this.describeEntry(entry)}`);
            // Before the window, so a revision that cannot be read refuses the launch instead of
            // opening a Dev Mode window that then has nothing to show.
            await this.resolveLaunchSource(session);
            await this.startOrFocusWindow(session, agent?.hidden === true);
            await this.compileAndSendBundle(session, "starting");
            this.watchProjectFiles(session);
            return session.status;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this.app.logger.error("[DevMode] launch failed", err);
            session.status = "error";
            this.emitWorkspaceConsoleLog(session, {
                level: "error",
                source: "Dev Mode",
                message: `launch failed: ${message}`,
            });
            this.queueSessionError(session, message);
            return "error";
        }
    }

    /**
     * Start a story in the Dev Mode window this project already has, instead of building another one.
     *
     * A story row's play control is pressed dozens of times in an editing session, and every press
     * used to close the window and open a replacement: a window teardown, a renderer boot and a full
     * compile before anything appeared. Nothing about that was necessary - the window is the same
     * window, showing the same project, and the app inside it can start a different story on request.
     *
     * The bundle is still rebuilt. The launch flushes the author's unsaved documents on its way here,
     * so what the window is holding is one edit out of date by definition; sending the instruction and
     * leaving the documents behind would play the row as it was before they pressed play. The
     * instruction goes out first so the window has it when the bundle lands, and the app treats that
     * revision as spoken for rather than resuming the play head on top of it.
     */
    private async relaunchInPlace(
        session: DevModeSession,
        entry: Extract<DevModeEntry, { kind: "story" }>,
    ): Promise<DevModeStatus> {
        try {
            this.emitVerbose(session, `launch requested in place: ${this.describeEntry(entry)}`);
            session.entry = entry;
            // The flush that preceded this launch may have already scheduled a reload of the very
            // documents this compile is about to read. Dropping it here is what keeps one press from
            // costing two compiles.
            this.clearReloadTimer(session);
            // Re-resolved like any other launch: the workspace may have moved onto a revision - or off
            // one - since this session started, and a launch is the explicit act that follows it.
            await this.resolveLaunchSource(session);
            if (session.sourceRevision) {
                // Nothing to watch on a snapshot; see `watchProjectFiles`.
                this.disposeWatcher(session);
            }
            session.startToken += 1;
            session.pendingStartStory = {
                token: session.startToken,
                storyId: entry.storyId,
                sceneId: entry.sceneId,
                ...(entry.blockId ? { startBlockId: entry.blockId } : {}),
                ...(entry.snapshotId ? { snapshotId: entry.snapshotId } : {}),
            };
            session.lastStartStory = session.pendingStartStory;
            await this.startOrFocusWindow(session);
            await this.compileAndSendBundle(session, "starting");
            if (!session.sourceRevision) {
                this.watchProjectFiles(session);
            }
            return session.status;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this.app.logger.error("[DevMode] in-place launch failed", err);
            session.pendingStartStory = null;
            session.status = "error";
            this.emitWorkspaceConsoleLog(session, {
                level: "error",
                source: "Dev Mode",
                message: `launch failed: ${message}`,
            });
            this.queueSessionError(session, message);
            return "error";
        }
    }

    /**
     * Point this session at what the author is looking at: the working tree, or a snapshot of the
     * revision the workspace is showing.
     *
     * Progress goes to the workspace console, which is where every other stage of a launch already
     * reports - materialising a revision on a project with a remote can fetch fragments over the
     * network (docs/version-control.md §6), and a launch that looks hung with nothing to read is worse
     * than a slow one that says what it is doing.
     */
    private async resolveLaunchSource(session: DevModeSession): Promise<void> {
        const source = await resolveDevModeLaunchSource({
            projectPath: session.projectPath,
            materialize: revision => this.app.getVcsManager().materializeRevisionSnapshot(
                session.projectPath,
                revision,
                {
                    onProgress: message => this.emitWorkspaceConsoleLog(session, {
                        level: "info",
                        source: "Dev Mode",
                        message,
                    }),
                },
            ),
        });
        session.sourcePath = source.directory;
        session.sourceRevision = source.revision;
        if (!source.revision) {
            // A snapshot left by an earlier revision launch (or by a crash) has no owner once this
            // session runs the working tree, and nothing else would ever remove it.
            await removeRevisionSnapshots(session.projectPath);
            return;
        }
        this.emitWorkspaceConsoleLog(session, {
            level: "info",
            source: "Dev Mode",
            message: `running version ${source.revision.slice(0, 12)}, not your current files, because that is`
                + " what the workspace is showing. Asset files still come from your project.",
        });
    }

    private createSession(projectPath: string, entry: DevModeEntry, requestedAt: number): DevModeSession {
        return {
            id: crypto.randomUUID(),
            projectPath,
            // Replaced by `resolveLaunchSource` when a revision is on screen. Defaulted rather than
            // left undefined so a session is never in a state where "what do I compile" has no answer.
            sourcePath: projectPath,
            entry,
            requestedAt,
            status: "starting",
            window: null,
            windowReady: false,
            pageServed: false,
            revision: 0,
            watcher: null,
            assetWatcher: null,
            fileIdentities: new Map(),
            assetRevision: 0,
            pendingBundle: null,
            pendingError: null,
            pendingStartStory: null,
            lastStartStory: null,
            startToken: 0,
            reloadTimer: null,
            agentHold: null,
            takenOver: null,
        };
    }

    /**
     * Hand the session to an agent, or back to the author.
     *
     * While an agent holds it, the window comes up without taking the author's focus; its page turns
     * away the author's own pointer and keys, so a stray click cannot move the game out from under the
     * agent's play-test; closing it hides it, until the author asks to see it again ({@link reveal}),
     * instead of ending the session; and the session is stopped after {@link DEV_MODE_AGENT_IDLE_MS}
     * without a play-test call. The author's own launch takes the session back. The workspace asks
     * before the author stops or relaunches a held session.
     */
    private setAgentHold(session: DevModeSession, held: boolean, client?: string): void {
        const was = session.agentHold !== null;
        const clientChanged = held && session.agentHold?.client !== client;
        if (session.agentHold) {
            clearTimeout(session.agentHold.idleTimer);
            session.agentHold = null;
        }
        if (held) {
            session.takenOver = null;
            session.agentHold = { idleTimer: this.armAgentIdleTimer(session), ...(client ? { client } : {}) };
            // A window the author had open goes on rendering when they cover it; see `keepPainting`.
            const window = session.window;
            if (window && !window.isClosed() && window.win.webContents.getBackgroundThrottling()) {
                window.win.webContents.setBackgroundThrottling(false);
            }
        }
        if (was !== held) {
            this.emitVerbose(session, held ? "held by an agent" : "released by the agent");
        }
        if (was !== held || clientChanged) {
            this.sendAgentHold(session);
        }
    }

    private touchAgentHold(session: DevModeSession): void {
        if (!session.agentHold) {
            return;
        }
        clearTimeout(session.agentHold.idleTimer);
        session.agentHold.idleTimer = this.armAgentIdleTimer(session);
    }

    /** Re-arm a held session's idle stop after the author has dismissed its hidden window. */
    private rearmAgentIdleTimer(session: DevModeSession, delayMs: number): void {
        if (!session.agentHold) {
            return;
        }
        clearTimeout(session.agentHold.idleTimer);
        session.agentHold.idleTimer = this.armAgentIdleTimer(session, delayMs);
    }

    private armAgentIdleTimer(
        session: DevModeSession,
        delayMs: number = DEV_MODE_AGENT_IDLE_MS,
    ): ReturnType<typeof setTimeout> {
        const timer = setTimeout(() => {
            if (!session.agentHold || this.sessions.get(this.projectKey(session.projectPath)) !== session) {
                return;
            }
            const span = delayMs >= 60_000
                ? `${Math.round(delayMs / 60_000)} minutes`
                : `${Math.round(delayMs / 1000)} seconds`;
            this.emitWorkspaceConsoleLog(session, {
                level: "info",
                source: "Dev Mode",
                message: `closed: the agent that started it made no play-test call for ${span}.`,
            });
            void this.stop(session.projectPath).catch(error => {
                this.app.logger.warn("[DevMode] stopping an idle agent session failed", error);
            });
        }, delayMs);
        // A pending idle stop is no reason to keep a quitting app alive.
        timer.unref?.();
        return timer;
    }

    private sendAgentHold(session: DevModeSession): void {
        const window = session.window;
        if (window && !window.isClosed() && session.windowReady) {
            const hold = session.agentHold;
            const takenOver = session.takenOver;
            window.sendIpcEvent(IPCEventType.devModeAgentHoldChanged, hold
                ? { held: true, ...(hold.client ? { client: hold.client } : {}) }
                : takenOver
                    ? { held: false, takenOver: true, ...(takenOver.client ? { client: takenOver.client } : {}) }
                    : { held: false });
        }
    }

    private async startOrFocusWindow(session: DevModeSession, hidden = false): Promise<void> {
        if (session.window && !session.window.isClosed()) {
            if (session.agentHold) {
                // Left where it is: put away if the author closed it, on screen if they did not.
                return;
            }
            this.emitVerbose(session, "focusing existing Dev Mode window");
            session.window.show();
            session.window.win.focus();
            return;
        }

        this.emitVerbose(session, "creating Dev Mode window");
        // The window keeps the PROJECT path even when the bundle came from a snapshot, and both halves
        // of that are deliberate. It is how the window finds its workspace - which is who resolves its
        // asset URLs, and where its console output goes - and `launchDevMode` reads the network policy
        // (`allowHttp`) from the config on disk, which must be the author's current one: a past revision
        // does not get to widen what the runtime is allowed to reach.
        const window = await this.app.launchDevMode({
            projectPath: session.projectPath,
            entry: session.entry,
            // The window is made right after this, so the moment is taken here: the props are the
            // one thing the page can read about its own launch.
            launch: {
                origin: "devMode",
                zero: session.requestedAt,
                milestones: [{ name: "windowCreated", at: Math.max(session.requestedAt, Date.now()) }],
            },
        }, {}, { appear: !session.agentHold ? "front" : hidden ? "hidden" : "behind" });
        session.window = window;
        session.windowReady = false;
        session.pageServed = false;
        window.onClose(() => {
            // Also the workspace's cue to read the status again: it polls a running session only every
            // few seconds and relies on a console line to notice a change sooner. Sent before the
            // session is forgotten, while the lookup can still find the workspace it reports into.
            this.emitVerbose(session, "Dev Mode window closed");
            if (session.agentHold) {
                clearTimeout(session.agentHold.idleTimer);
                session.agentHold = null;
            }
            this.disposeWatcher(session);
            this.clearReloadTimer(session);
            this.forgetSession(session);
            // The window can close without anyone having asked (the native close box), so this path has
            // to discard too - and nothing here can await it. `discardSnapshot` shares one removal per
            // project, so a `stop()` arriving around the same time awaits THIS work rather than starting
            // a second remove of the same tree.
            void this.discardSnapshot(session).catch(error => {
                this.app.logger.warn("[DevMode] snapshot cleanup failed after the window closed", error);
            });
        });
        window.onReady(() => {
            session.windowReady = true;
            this.emitVerbose(session, "Dev Mode window ready");
            if (session.agentHold || session.takenOver) {
                this.sendAgentHold(session);
            }
            if (session.pageServed) {
                this.refillReloadedPage(session);
                return;
            }
            this.tryFlushPendingToDevWindow(session);
        });
        // Feeds the `On Fullscreen Changed` blueprint head, so it also fires for
        // fullscreen toggled outside the game (macOS green button, OS shortcuts).
        const forwardFullscreen = (isFullscreen: boolean) => () => {
            if (!window.isClosed() && !window.isDestroyed()) {
                window.sendIpcEvent(IPCEventType.devModeFullscreenChanged, { isFullscreen });
            }
        };
        window.win.on("enter-full-screen", forwardFullscreen(true));
        window.win.on("leave-full-screen", forwardFullscreen(false));
        // The same, for the window gaining and losing the author's attention: it feeds the
        // `On Window Focus Changed` head and the "mute when unfocused" preference. From the window
        // rather than from the page, so what a Dev Mode session hears is what the packaged game
        // hears - Studio's own developer tools taking the keyboard is not the author going away.
        const forwardWindowFocus = (isFocused: boolean) => () => {
            if (!window.isClosed() && !window.isDestroyed()) {
                window.sendIpcEvent(IPCEventType.devModeWindowFocusChanged, { isFocused });
            }
        };
        window.win.on("focus", forwardWindowFocus(true));
        window.win.on("blur", forwardWindowFocus(false));

        // Give the game's blueprints a chance to intercept a user-initiated window close (native
        // close box, OS shortcut) via the `On Window Close Requested` head. Swallow the close, ask
        // the renderer, and re-issue it through forceClose() when nothing cancelled it. Programmatic
        // teardown (Quit Application node, workspace stop button, relaunch) uses forceClose() and so
        // bypasses this entirely - that path must never fire the blueprint close event.
        let closeRequestPending = false;
        window.setCloseGuard(() => {
            if (session.agentHold) {
                // The author looked at the agent's play-test and closed it: put it away, and leave
                // the game running for the agent. Not a close the game's blueprints get a say in.
                this.emitVerbose(session, "window hidden: an agent holds this session");
                const win = window.win;
                if (process.platform === "darwin" && win.isFullScreen()) {
                    // Ordered out of its own Space, a fullscreen window leaves a black Space behind.
                    win.once("leave-full-screen", () => {
                        if (!win.isDestroyed()) {
                            win.hide();
                        }
                    });
                    win.setFullScreen(false);
                } else {
                    win.hide();
                }
                // The agent still holds the session, but the author has explicitly put its
                // window away: let the renderer go after a short grace period instead of
                // keeping a hidden game alive for the full five-minute idle window. A
                // play-test call re-arms the normal timer through `touchAgentHold`.
                this.rearmAgentIdleTimer(session, DEV_MODE_AGENT_HIDDEN_IDLE_MS);
                return true;
            }
            if (closeRequestPending) {
                // A second close while the last decision is still settling: surface the window
                // rather than stacking requests.
                window.focus();
                return true;
            }
            closeRequestPending = true;
            void this.handleWindowCloseRequest(session, window)
                .catch(err => this.app.logger.error("[DevMode] window close request failed", err))
                .finally(() => {
                    closeRequestPending = false;
                });
            return true;
        });
    }

    /**
     * Give a page that reloaded what the page before it had been given.
     *
     * The crash screen's "Reload window" loads the page again inside the same window, and so does a
     * page that reloads itself. The new page starts with nothing: everything the session had to say
     * was sent to the old one. Recompiled rather than sent again, because the crash screen says the
     * window is rebuilt from the files on disk. The last in-place start goes with it, so the page
     * opens on the row the author last pressed play on and not on what the window was first opened
     * for.
     */
    private refillReloadedPage(session: DevModeSession): void {
        session.pageServed = false;
        session.pendingStartStory ??= session.lastStartStory;
        this.emitVerbose(session, "the Dev Mode page reloaded; sending it the project again");
        void this.reload(session.projectPath).catch(error => {
            this.app.logger.error("[DevMode] refilling a reloaded page failed", error);
        });
    }

    /**
     * Ask the Dev Mode renderer whether the window may close and act on the answer. Anything other
     * than an explicit "cancel" closes the window: a close that fails open is far better than one
     * that traps the user, and quitting the app works regardless (the close guard stands aside once
     * the app is quitting).
     */
    private async handleWindowCloseRequest(
        session: DevModeSession,
        window: AppWindow<WindowAppType.DevMode>,
    ): Promise<void> {
        const allow = await this.requestBlueprintCloseDecision(window);
        if (!allow) {
            this.emitVerbose(session, "window close cancelled by blueprint");
            return;
        }
        if (window.isClosed() || this.app.isQuitting()) {
            return;
        }
        this.retireWindow(window);
    }

    /**
     * Close the Dev Mode window, and take it off screen before the close has finished.
     *
     * The hide is the point. Closing still has to run the page's `beforeunload` and `unload`
     * handlers and tear the page process down, and until that finishes the window is on screen and
     * answering nothing - which on macOS is a spinning cursor over a window that will not go away.
     * Ordered out first, the same teardown happens with nothing to look at.
     *
     * A fullscreen window on macOS is left where it is: hiding it orders it out of a Space the
     * system then has to collapse on its own, which looks worse than the wait it saves.
     */
    private retireWindow(window: AppWindow<WindowAppType.DevMode>): void {
        if (window.isClosed()) {
            return;
        }
        const win = window.win;
        if (win.isVisible() && !(process.platform === "darwin" && win.isFullScreen())) {
            win.hide();
        }
        window.forceClose();
        // Unreferenced so a quit that is otherwise finished is not held open by this timer.
        setTimeout(() => {
            if (!win.isDestroyed()) {
                this.app.logger.warn("[DevMode] the window did not finish closing in time; destroying it");
                win.destroy();
            }
        }, DevModeManager.CloseTeardownDeadlineMs).unref();
    }

    private async requestBlueprintCloseDecision(window: AppWindow<WindowAppType.DevMode>): Promise<boolean> {
        try {
            const result = await window.invokeIpcRequest(
                IPCEventType.devModeWindowCloseRequested,
                {},
                { timeoutMs: DevModeManager.CloseDecisionTimeoutMs },
            );
            if (!result.success) {
                this.app.logger.warn(`[DevMode] close decision failed, closing the window: ${result.error}`);
                return true;
            }
            return result.data.allow;
        } catch (error) {
            this.app.logger.warn(`[DevMode] no answer to the close decision, closing the window: ${String(error)}`);
            return true;
        }
    }

    private async compileAndSendBundle(session: DevModeSession, status: DevModeStatus): Promise<void> {
        this.emitVerbose(session, `bundle pipeline requested: ${status}`);
        // A launch reports its compile as `compiling`. A reload keeps `reloading` until the new bundle
        // is sent: the game is already up, and the workspace's run cell says that it is being
        // refreshed rather than started again.
        session.status = status === "starting" ? "compiling" : status;
        this.emitVerbose(session, `status set to ${session.status}`);

        try {
            // `sourcePath`, not `projectPath`, for the stages below: the bundle is path-driven end to
            // end, so running a past revision is a matter of which directory it reads - see
            // `revisionLaunchSource.ts`.
            session.revision += 1;
            let started = Date.now();
            this.emitVerbose(session, `bundle assembly started: revision ${session.revision}`);
            const runVariant = await resolveRunVariant(this.app.getGlobalState(), session.projectPath);
            const runDlc = await resolveRunDlc(this.app.getGlobalState(), session.projectPath);
            const locale = this.interfaceLocale();
            const bundle = await this.bundleSource.load({
                projectPath: session.sourcePath,
                bundleId: session.id,
                revision: session.revision,
                assetRevision: session.assetRevision,
                // Read per rebuild rather than captured on the session: an author switching edition
                // expects the next reload to be the other one, not to have to stop and start.
                // `packaging` stays off, so this folds the variant and plans no scene drop.
                ...(runVariant ? { appTag: { id: runVariant.id, name: runVariant.name } } : {}),
                // Read per rebuild like the variant, and for the same reason: an author switching a
                // DLC on expects the next reload to have it. Always stated, empty included - a Dev
                // Mode run is the game a player bought until the author says which extras to add.
                includedDlc: runDlc,
                // The interface's language: a notice this assembly prints - an asset set it cannot
                // resolve, a project file a newer Studio wrote - is the sentence a build would refuse
                // with, and reads the way the rest of the window does.
                ...(locale ? { locale } : {}),
                onNotice: message => this.emitWorkspaceConsoleLog(session, {
                    level: "info",
                    source: "Dev Mode",
                    message,
                }),
            });
            this.emitVerbose(session, `bundle assembly finished in ${Date.now() - started} ms`);
            // Read per rebuild like the variant: choosing a language in the run menu reloads the
            // session, and the reload has to be the one that carries it. Checked against the
            // languages this very bundle carries, so a language removed since it was chosen is
            // caught by the same assembly that would otherwise have shipped the code to the game.
            const runLocale = resolveRunLocale(
                readRunLocaleChoice(this.app.getGlobalState(), session.projectPath),
                bundle.localization,
            );
            if (runLocale.kind === "missing") {
                const message = getMainTranslator(this.app).t("actions.run.languageMissingRun", { code: runLocale.code });
                session.status = "error";
                this.emitWorkspaceConsoleLog(session, { level: "error", source: "Dev Mode", message });
                this.queueSessionError(session, message);
                return;
            }
            if (runLocale.kind === "pinned") {
                bundle.runLocale = runLocale.code;
            }
            this.sendBundle(session, bundle);
            session.status = "running";
            this.emitVerbose(session, "status set to running");
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            session.status = "error";
            this.app.logger.error("[DevMode] bundle assembly failed", err);
            this.emitWorkspaceConsoleLog(session, {
                level: "error",
                source: "Dev Mode",
                message: `Dev Mode bundle failed:\n${message}`,
            });
            this.queueSessionError(session, message);
        }
    }

    /**
     * The language the interface is shown in, or none when it cannot be read - an app a unit test
     * stands up has no stored language and no Electron to ask. None leaves the assembly's sentences
     * in the fallback language, which is what every Dev Mode run printed before it passed one.
     */
    private interfaceLocale(): LocaleCode | undefined {
        try {
            return getMainLocale(this.app);
        } catch {
            return undefined;
        }
    }

    private queueSessionError(session: DevModeSession, message: string): void {
        session.pendingBundle = null;
        session.pendingError = message;
        this.tryFlushPendingToDevWindow(session);
    }

    private sendBundle(session: DevModeSession, bundle: DevModeBundle): void {
        session.pendingError = null;
        session.pendingBundle = bundle;
        this.emitVerbose(session, `bundle queued for Dev Mode window: revision ${bundle.revision}`);
        this.tryFlushPendingToDevWindow(session);
    }

    private tryFlushPendingToDevWindow(session: DevModeSession): void {
        const window = session.window;
        if (!window || window.isClosed() || !session.windowReady) {
            return;
        }
        if (session.pendingError) {
            window.sendIpcEvent(IPCEventType.devModeControlError, { message: session.pendingError });
            this.emitVerbose(session, "sent error payload to Dev Mode window");
            session.pendingError = null;
            session.pageServed = true;
        }
        // Before the bundle, always: the window has to be holding the instruction by the time the
        // revision it belongs to arrives, or it would treat that revision as an ordinary reload and
        // resume the play head instead of starting where the author pointed.
        if (session.pendingStartStory) {
            window.sendIpcEvent(IPCEventType.devModeControlStartStory, session.pendingStartStory);
            this.emitVerbose(session, `sent in-place start request to Dev Mode window: token ${session.pendingStartStory.token}`);
            session.pendingStartStory = null;
        }
        if (session.pendingBundle) {
            const revision = session.pendingBundle.revision;
            window.sendIpcEvent(IPCEventType.devModePayloadUpdate, { bundle: session.pendingBundle });
            window.sendIpcEvent(IPCEventType.devModeControlReload, { revision: session.pendingBundle.revision });
            this.emitVerbose(session, `sent bundle payload to Dev Mode window: revision ${revision}`);
            session.pendingBundle = null;
            session.pageServed = true;
        }
    }

    private watchProjectFiles(session: DevModeSession): void {
        if (session.watcher) {
            return;
        }
        if (session.sourceRevision) {
            // Nothing to watch. The snapshot cannot change, and watching the WORKING TREE instead
            // would reload a running revision every time the author saved something that has nothing
            // to do with it - and reload it back to the same bytes, so the only visible effect would be
            // the game restarting for no reason.
            this.emitVerbose(session, "not watching project files: this session runs a past revision");
            return;
        }
        const uidocPath = path.join(session.projectPath, "editor", "ui", "uidoc.json");
        const uigraphsPath = path.join(session.projectPath, "editor", "ui", "uigraphs.json");
        const storyRoot = path.join(session.projectPath, "editor", "story");
        const localizationRoot = path.join(session.projectPath, "editor", "localization");
        const characterStorePath = path.join(session.projectPath, "editor", "services", "character.json");
        // The brand palette is baked into the bundle exactly like the documents above it, so it
        // belongs on this list for exactly their reason: what the running preview shows is the
        // palette the last compile read, and a colour the author changes is not that palette until
        // another compile happens. Left off, the preview keeps its start-up colours for the rest of
        // the session with nothing reporting why - which reads as "the brand feature does not work"
        // rather than as a missing watch, and is the hardest form of this bug to find afterwards.
        const brandPath = path.join(session.projectPath, BRAND_DOCUMENT_PATH);
        const assetsRoot = path.join(session.projectPath, "assets");
        const blueprintMetaPath = path.join(assetsRoot, "assets.metadata.blueprint.json");
        const assetsContentRoot = path.join(assetsRoot, "content");
        // The author's scripts. Watched like every other document the bundle bakes in: a script
        // saved in another editor is a change to what the running game does, and the reload that
        // follows is the only thing that makes editing outside Studio feel like editing inside it.
        const scriptsRoot = path.join(session.projectPath, SCRIPTS_DIR);
        this.emitVerbose(session, "watching project files for Dev Mode reload");
        // The asset library is watched apart from the documents, and by one handle rather than by
        // one per file in it: see `watchSubtree` for the three seconds of blocked event loop that
        // buys back. Nothing downstream loses anything by it - an asset that moved bumps the
        // session's asset revision and schedules a reload, whichever of the two it was.
        session.assetWatcher = watchSubtree(assetsContentRoot, session.fileIdentities, file => {
            this.noteAssetChange(session, assetsRoot, file);
            this.scheduleReload(session, "change", file);
        });
        const documentPaths = [uidocPath, uigraphsPath, storyRoot, localizationRoot, characterStorePath, brandPath, blueprintMetaPath, scriptsRoot];
        if (!session.assetWatcher) {
            // No recursive watch to be had here. Back to what this always did.
            documentPaths.push(assetsContentRoot);
        }
        session.watcher = chokidar.watch(
            documentPaths,
            // Atomic writes put a scratch sibling in the tree for a few milliseconds before renaming
            // it into place. Reporting it would schedule a reload against a file that is already
            // gone, on top of the reload the rename itself triggers.
            // `alwaysStat` so `fileContentChanged` has a modification time and a size to compare;
            // without it every reported change would have to be taken at face value.
            {
                ignoreInitial: true,
                // The dependency tree under `scripts/` is the reason this is a list rather than one
                // pattern: an `npm install` there is tens of thousands of files, and watching them
                // would cost a reload on every one and enough handles to stall the session. What a
                // script imports from it is already inside the bundle esbuild produced.
                ignored: [ATOMIC_WRITE_TEMP_PATTERN, `**/${SCRIPTS_MODULES_DIR}/**`, `**/${SCRIPTS_GENERATED_DIR}/**`],
                alwaysStat: true,
            },
        );
        session.watcher.on("add", (file, stats) => {
            rememberWatchedFile(session.fileIdentities, file, stats);
            this.noteAssetChange(session, assetsRoot, file);
            this.scheduleReload(session, "add", file);
        });
        session.watcher.on("change", (file, stats) => {
            if (!watchedFileChanged(session.fileIdentities, file, stats)) {
                return;
            }
            this.noteAssetChange(session, assetsRoot, file);
            this.scheduleReload(session, "change", file);
        });
        session.watcher.on("unlink", file => {
            session.fileIdentities.delete(file);
            this.noteAssetChange(session, assetsRoot, file);
            this.scheduleReload(session, "unlink", file);
        });
    }

    /**
     * Record that this reload is about an asset, not only about documents.
     *
     * Counted rather than flagged so the window compares one number: a bundle whose count matches the
     * one it prewarmed under is a bundle whose assets have not moved. See
     * `@shared/devMode/assetRevision` for what "moved" means and why nothing else matters.
     */
    private noteAssetChange(session: DevModeSession, assetsRoot: string, file: string): void {
        if (!isProjectAssetPath(assetsRoot, file)) {
            return;
        }
        session.assetRevision += 1;
    }

    private scheduleReload(session: DevModeSession, event: string, file: string): void {
        this.clearReloadTimer(session);
        this.emitVerbose(session, `project file ${event}; scheduling reload: ${path.relative(session.projectPath, file)}`);
        session.reloadTimer = setTimeout(() => {
            session.reloadTimer = null;
            void this.reload(session.projectPath).catch(err => {
                this.app.logger.error("[DevMode] reload failed", err);
            });
        }, 200);
    }

    private clearReloadTimer(session: DevModeSession): void {
        if (!session.reloadTimer) {
            return;
        }
        clearTimeout(session.reloadTimer);
        session.reloadTimer = null;
    }

    private async terminateSession(session: DevModeSession): Promise<void> {
        if (session.agentHold) {
            clearTimeout(session.agentHold.idleTimer);
            session.agentHold = null;
        }
        session.status = "stopping";
        this.emitVerbose(session, "terminating Dev Mode session");
        this.disposeWatcher(session);
        this.clearReloadTimer(session);
        if (session.window && !session.window.isClosed()) {
            // forceClose bypasses the blueprint close guard: a programmatic stop (Quit Application
            // node, workspace stop button, relaunch) is not the user closing the window, so it must
            // not fire the On Window Close Requested event.
            this.retireWindow(session.window);
        }
        this.forgetSession(session);
        await this.discardSnapshot(session);
    }

    /**
     * Delete the snapshot this session was running, once nothing is running it.
     *
     * Guarded against the relaunch race rather than unconditional: a replacement session is installed
     * before the outgoing window's `close` event arrives, and the snapshot directory is per project, so
     * an unguarded removal here would delete the directory the NEW session is compiling from and turn a
     * relaunch into a file-not-found.
     *
     * **Single-flight per project, and that is a correctness fix rather than an optimisation.** Stopping
     * a session closes its window, and the window's own `close` handler discards too, so two removals of
     * one tree used to be started at once - MEASURED: two concurrent recursive removes of the same tree
     * fail on Windows 20 times out of 20, one of them with EPERM. The loser returned early having done
     * nothing, so `stop()` resolved while the tree was still going away: a caller that awaited the
     * discard had no guarantee, and a genuine failure was invisible because it was swallowed. Sharing
     * one promise means whoever awaits it awaits the work.
     */
    private async discardSnapshot(session: DevModeSession): Promise<void> {
        if (!session.sourceRevision) {
            return;
        }
        const key = this.projectKey(session.projectPath);
        const current = this.sessions.get(key);
        if (current && current !== session) {
            return;
        }
        const inFlight = this.snapshotDiscards.get(key);
        if (inFlight) {
            await inFlight;
            return;
        }
        const discard = removeRevisionSnapshots(session.projectPath)
            .then(removed => {
                if (!removed) {
                    // Not fatal - the next launch clears the root and refuses if it cannot - but it is
                    // disk sitting in the author's project, so it does not go unsaid.
                    this.app.logger.warn(
                        "[DevMode] could not remove the revision snapshot; it will be cleared on the next launch",
                        session.projectPath,
                    );
                }
            })
            .finally(() => {
                if (this.snapshotDiscards.get(key) === discard) {
                    this.snapshotDiscards.delete(key);
                }
            });
        this.snapshotDiscards.set(key, discard);
        await discard;
    }

    /**
     * Drop a session from the table, but only if it is still the current one for its project - a
     * relaunch installs its replacement before the outgoing window's close event arrives, and that
     * late event must not evict the new session.
     */
    private forgetSession(session: DevModeSession): void {
        const key = this.projectKey(session.projectPath);
        if (this.sessions.get(key) === session) {
            this.sessions.delete(key);
        }
    }

    private enqueue(projectPath: string, operation: () => Promise<DevModeStatus>): Promise<DevModeStatus> {
        const key = this.projectKey(projectPath);
        const previous = this.operations.get(key) ?? Promise.resolve("idle" as DevModeStatus);
        const next = previous
            .catch(() => "error" as DevModeStatus)
            .then(operation);
        const tracked = next.finally(() => {
            if (this.operations.get(key) === tracked) {
                this.operations.delete(key);
                this.stopGenerations.delete(key);
            }
        });
        // A refused operation is the caller's to hear, through `next`; this copy only keeps the order.
        tracked.catch(() => undefined);
        this.operations.set(key, tracked);
        return next;
    }

    /**
     * The key a project's session is filed under.
     *
     * `normalizeProjectPath` rather than `path.resolve` alone, so this agrees with the window layer
     * about what "the same project" is - on Windows that is a case fold as well as a separator one,
     * and a session keyed by one spelling could not be found by the other. See the note on
     * `normalizeProjectPath`; every project-path comparison in Studio goes through it.
     */
    private projectKey(projectPath: string): string {
        return normalizeProjectPath(path.resolve(projectPath));
    }

    private disposeWatcher(session: DevModeSession): void {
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

    private emitVerbose(session: DevModeSession, message: string): void {
        this.emitWorkspaceConsoleLog(session, {
            level: "verbose",
            source: "Dev Mode",
            message,
        });
    }

    private emitWorkspaceConsoleLog(session: DevModeSession, payload: DevModeConsoleLogPayload): void {
        const workspaceWindow = this.findWorkspaceWindow(session.projectPath);
        if (!workspaceWindow) {
            return;
        }
        workspaceWindow.sendIpcEvent(IPCEventType.workspaceDevModeConsoleLog, {
            timestamp: Date.now(),
            ...payload,
        });
    }

    /**
     * The workspace window this session reports into.
     *
     * Path identity through `normalizeProjectPath`, like everything else that compares project
     * paths. It used to be `path.normalize`, which agrees about separators and not about case - so a
     * project reached under a differently-cased path had a live session whose console output went
     * nowhere at all, which reads as "Dev Mode prints nothing" rather than as a lookup miss.
     */
    private findWorkspaceWindow(projectPath: string): AppWindow<WindowAppType.Workspace> | undefined {
        return this.app.findWorkspaceForProject(projectPath);
    }

    private describeEntry(entry: DevModeEntry): string {
        if (entry.kind === "surface") {
            return `surface ${entry.surfaceId ?? "(entry page)"}`;
        }
        if (entry.kind === "story") {
            return `story ${entry.storyId}/${entry.sceneId}${entry.blockId ? `@${entry.blockId}` : ""}`;
        }
        return `extension ${entry.extensionId}`;
    }
}
