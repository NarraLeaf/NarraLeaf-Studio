import path from "path";
import { utilityProcess, type UtilityProcess } from "electron";
import type { App } from "@/app/app";
import type {
    CompileWorkerOutboundMessage,
    ShippedContentAuditReport,
} from "@/buildWorker/compileWorkerProtocol";
import type { StudioTaskProgress } from "@shared/types/studioTask";
import { FALLBACK_FONT_PATH } from "@shared/types/typography";
import { DownloadTaskBridge } from "../../tasks/downloadTasks";
import { bakeWeatherClipsForPack } from "../../weather/weatherClipsForPack";
import { screenEffectBakeThreads } from "../../weather/screenEffectQuality";
import type {
    GameRuntimeArtifactCompileInput,
    GameRuntimeArtifactCompileResult,
} from "./gameRuntimeArtifactCompiler";

type CompileWorkerHostApp = Pick<
    App,
    "getDistDir" | "resolveResource" | "getDefaultGameIconPath" | "getWeatherBakeManager" | "globalState" | "getTaskScheduler"
>;

export type CompileWorkerHooks = {
    /**
     * Invoked once the worker is forked, with its handle, so the caller can
     * store it and kill an in-flight compile on cancel/stop. The worker is torn
     * down automatically once the compile settles.
     */
    onStart?: (worker: UtilityProcess) => void;
    /**
     * Invoked before the weather bake begins, with a function that abandons it.
     *
     * The sibling of {@link onStart}, for the window {@link onStart} cannot cover. The clips are
     * produced before the compile worker exists, so a caller whose only cancel is `worker.kill()`
     * has nothing to kill for the length of a bake - which is how an author came to watch a build
     * report itself cancelled while an encoder carried on to the end.
     */
    onWeatherBake?: (abandon: () => void) => void;
    /**
     * Lets the caller mark an early worker exit as an intentional cancel rather
     * than a crash, so the surfaced error matches the caller's cancel wording
     * (mirrors the packaging worker in GameBuildManager).
     */
    cancelled?: () => boolean;
    /**
     * Receives the shipped-content audit when the worker ran one, which it does only for an edition
     * that removes content.
     *
     * A hook rather than a second return value because only the build cares: the audit is a build
     * gate, and a preview or a test run has nothing to refuse.
     */
    onAudit?: (report: ShippedContentAuditReport) => void;
    /**
     * How far through a countable step of the compile the worker is, and `null` when it is in a
     * stretch that has none - which is most of one.
     *
     * Forwarded rather than interpreted: what a step counts and whether it counts at all is decided
     * where the loop is, and the compile reports it through the process-wide sink in
     * `buildWorker/stepProgress`. A caller that does not pass this hears nothing, which is every
     * preview and every test run: they have nowhere to put a number.
     *
     * It is called with `null` when the compile settles, whatever it settles as. A worker killed
     * mid-step sends no closing count, and a count left standing would describe a pass that ended
     * minutes ago.
     */
    onProgress?: (progress: StudioTaskProgress | null) => void;
};

/**
 * Run compileGameRuntimeArtifact in a forked Electron utility process instead of
 * on the main process. The compile seals the pack through the native codec -
 * seconds of synchronous CPU for a protected project - which would otherwise
 * freeze the Studio window; the worker keeps the main thread responsive.
 * `input` crosses as plain data, and whether the payload is sealed is a switch
 * on it: the codec package makes what it seals with inside the worker.
 */
export async function compileGameRuntimeArtifactInWorker(
    app: CompileWorkerHostApp,
    input: GameRuntimeArtifactCompileInput,
    hooks?: CompileWorkerHooks,
): Promise<GameRuntimeArtifactCompileResult> {
    const workerPath = path.join(app.getDistDir(), "main", "compileWorker.js");
    // Filled in here rather than at each call site: the worker cannot resolve
    // Electron's resource paths itself, and every artifact a project without
    // its own icon produces should wear NarraLeaf's mark.
    const defaultIconPath = app.getDefaultGameIconPath();
    const opaqueIconPath = app.getDefaultGameIconPath(true);
    // Also filled in here, and for a stronger reason than convenience: producing a weather clip
    // spawns an encoder, which is the main process's to do, while the pack is written in the worker.
    // Every artifact goes through this function - preview, test run and build alike - so doing it
    // here is what keeps a previewed scene and a shipped one showing the same weather.
    const weatherClips = input.weatherClips
        ?? await bakeWeatherClipsForPack(app.getWeatherBakeManager(), input.projectPath, {
            threads: screenEffectBakeThreads(app),
            onStart: hooks?.onWeatherBake,
        });
    // Asked again on the way out of the bake, and not as a formality: a cancel that arrived while
    // the clips were being made has already abandoned them, and forking a compile worker for a
    // caller that has given up is a minute of a machine spent on an answer nobody will read.
    if (hooks?.cancelled?.()) {
        throw new Error("cancelled");
    }
    const withDefaults: GameRuntimeArtifactCompileInput = {
        ...input,
        fallbackFontPath: app.resolveResource(FALLBACK_FONT_PATH),
        ...(weatherClips.length > 0 ? { weatherClips } : {}),
        ...(input.defaultIcon || !defaultIconPath
            ? {}
            : {
                defaultIcon: {
                    path: defaultIconPath,
                    ...(opaqueIconPath ? { opaquePath: opaqueIconPath } : {}),
                },
            }),
    };
    return new Promise<GameRuntimeArtifactCompileResult>((resolve, reject) => {
        const worker = utilityProcess.fork(workerPath, [], {
            serviceName: "narraleaf-artifact-compile",
            stdio: "pipe",
            env: process.env,
        });
        hooks?.onStart?.(worker);
        // Whatever this compile has to fetch, on the status bar while it does. Owned here rather
        // than by the four callers because none of them knows a download is possible: it happens
        // several layers inside the compile, only for a project whose plugins declare binaries, and
        // only on the first build of a machine.
        const downloads = new DownloadTaskBridge(app.getTaskScheduler(), `compile:${worker.pid ?? process.pid}`);
        let settled = false;
        const settle = (fn: () => void) => {
            if (settled) {
                return;
            }
            settled = true;
            // A killed worker sends no closing event for a transfer it was in the middle of, so the
            // end of the compile closes whatever is still open. The same is true of a step count.
            downloads.endAll();
            hooks?.onProgress?.(null);
            fn();
        };
        // The compile emits no protocol logs, but plugin-data resolution can
        // console.warn; surface it rather than dropping the diagnostic trail.
        worker.stdout?.on("data", chunk => process.stdout.write(chunk));
        worker.stderr?.on("data", chunk => process.stderr.write(chunk));
        worker.on("message", (message: CompileWorkerOutboundMessage) => {
            if (message.type === "download") {
                downloads.accept(message.event);
                return;
            }
            if (message.type === "progress") {
                hooks?.onProgress?.(message.progress);
                return;
            }
            if (message.type === "done") {
                worker.kill();
                if (message.audit) {
                    hooks?.onAudit?.(message.audit);
                }
                settle(() => resolve(message.result));
                return;
            }
            worker.kill();
            settle(() => reject(new Error(message.message)));
        });
        worker.on("exit", code => {
            settle(() => reject(new Error(
                hooks?.cancelled?.()
                    ? "Build cancelled"
                    : `Artifact compile worker exited unexpectedly (code ${code})`,
            )));
        });
        worker.once("spawn", () => {
            worker.postMessage({ type: "compile", input: withDefaults });
        });
    });
}
