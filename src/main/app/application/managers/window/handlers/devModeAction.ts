import path from "path";
import { app, screen, shell, type BrowserWindow } from "electron";
import { summarizeGameProcessMemory } from "@shared/types/gameProcessMemory";
import { AppHost, AppProtocol, UserDataNamespace } from "@shared/types/constants";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import { openScreenshotsFolder, writeScreenshotFile } from "@shared/utils/screenshotFile";
import { captureStageThumbnail, normalizeStageCaptureRequest } from "@shared/utils/stageCapture";
import { devModeProjectDirectoryName } from "./devModeSaveAction";
import {
    fitInside,
    fittingWindowScales,
    roomForStage,
    type WindowBox,
} from "@shared/utils/windowGeometry";
import { weatherBakeKey } from "@shared/weather/bakeKey";
import { WeatherBakeOwner } from "../../weather/WeatherBakeManager";
import { devModeScreenEffectQuality, screenEffectBakeThreads } from "../../weather/screenEffectQuality";
import { IPCMessageType } from "@shared/types/ipc";
import { AssetUrlDirectory, IPCEventType, IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";
import { WindowAppType } from "@shared/types/window";
import { requireWindowProject } from "../../../utils/windowProject";
import { requireWindowProjectStore, type ProjectStoreRef } from "../../../utils/windowProjectStore";

export class DevModeLaunchHandler extends IPCHandler<IPCEventType.devModeLaunch> {
    readonly name = IPCEventType.devModeLaunch;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath, entry, agent, agentClient, agentHidden }: IPCEvents[IPCEventType.devModeLaunch]["data"],
    ): Promise<RequestStatus<{ status: IPCEvents[IPCEventType.devModeLaunch]["response"]["status"] }>> {
        return this.tryUse(async () => {
            // The window's project, not the payload's. Dev Mode compiles and runs the named
            // project's own code - its puppet runtimes, its `scripts/`, its plugins - and the
            // window it opens holds a recursive grant over that tree, so which project it is may
            // not be the caller's choice. A build, a preview and a test run all ask this already;
            // this was the fourth way to start a project and the only one that did not.
            //
            // It also fixes the trust gate behind it, which reads the path it is handed: named
            // somebody else's project that happens to be trusted, that gate said yes about a
            // project this window was never opened on.
            const status = await window.getApp().getDevModeManager()
                .launch(requireWindowProject(window, projectPath), entry, {
                    agent: agent === true,
                    ...(agent === true && typeof agentClient === "string" && agentClient.trim() ? { client: agentClient.trim().slice(0, 80) } : {}),
                    ...(agent === true && agentHidden === true ? { hidden: true } : {}),
                });
            return { status };
        });
    }
}

/**
 * The author takes over the Dev Mode session an agent holds, from the Dev Mode window's notice. The
 * window's project, not the payload's, for the reason {@link DevModeLaunchHandler} gives.
 */
export class DevModeAgentTakeOverHandler extends IPCHandler<IPCEventType.devModeAgentTakeOver> {
    readonly name = IPCEventType.devModeAgentTakeOver;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeAgentTakeOver]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.devModeAgentTakeOver]["response"]>> {
        return this.tryUse(async () => ({
            takenOver: window.getApp().getDevModeManager().takeOverFromAgent(requireWindowProject(window, projectPath)),
        }));
    }
}

/** The author hands a session they took over back to the agent, from the Dev Mode window. */
export class DevModeAgentHandBackHandler extends IPCHandler<IPCEventType.devModeAgentHandBack> {
    readonly name = IPCEventType.devModeAgentHandBack;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeAgentHandBack]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.devModeAgentHandBack]["response"]>> {
        return this.tryUse(async () => ({
            handedBack: window.getApp().getDevModeManager().handBackToAgent(requireWindowProject(window, projectPath)),
        }));
    }
}

/** The author resumed the agent from the workspace's status bar: the window stops offering the hand-back. */
export class DevModeAgentTakeoverEndHandler extends IPCHandler<IPCEventType.devModeAgentTakeoverEnd> {
    readonly name = IPCEventType.devModeAgentTakeoverEnd;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeAgentTakeoverEnd]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.devModeAgentTakeoverEnd]["response"]>> {
        return this.tryUse(async () => {
            window.getApp().getDevModeManager().endTakeover(requireWindowProject(window, projectPath));
            return { ended: true };
        });
    }
}

/**
 * Show the project's Dev Mode window, for the author to look at a session an agent holds (its window
 * may be off screen). The window's project, not the payload's, for the reason {@link DevModeLaunchHandler}
 * gives.
 */
export class DevModeRevealHandler extends IPCHandler<IPCEventType.devModeReveal> {
    readonly name = IPCEventType.devModeReveal;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeReveal]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.devModeReveal]["response"]>> {
        return this.tryUse(async () => ({
            revealed: window.getApp().getDevModeManager().reveal(requireWindowProject(window, projectPath)),
        }));
    }
}

/**
 * An agent's play-test action, from the project's workspace: capture or advance its running game.
 * The window's project, not the payload's, for the reason {@link DevModeLaunchHandler} gives.
 */
export class DevModeAgentControlHandler extends IPCHandler<IPCEventType.devModeAgentControl> {
    readonly name = IPCEventType.devModeAgentControl;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath, action }: IPCEvents[IPCEventType.devModeAgentControl]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.devModeAgentControl]["response"]>> {
        return this.tryUse(async () => window.getApp().getDevModeManager()
            .agentControl(requireWindowProject(window, projectPath), action));
    }
}

export class DevModeStopHandler extends IPCHandler<IPCEventType.devModeStop> {
    readonly name = IPCEventType.devModeStop;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath, agent }: IPCEvents[IPCEventType.devModeStop]["data"],
    ): Promise<RequestStatus<{ status: IPCEvents[IPCEventType.devModeStop]["response"]["status"] }>> {
        // The window's project, not the payload's. Both windows that stop a session - the workspace
        // and the Dev Mode window itself - are opened on the project they are stopping, so the
        // payload never had a choice to make; without this, ending somebody else's test run was one
        // message away.
        return this.tryUse(async () => ({
            status: await window.getApp().getDevModeManager()
                .stop(requireWindowProject(window, projectPath), ...(agent === true ? [{ agent: true }] : [])),
        }));
    }
}

/**
 * Fullscreen acts on the Dev Mode window itself, so the calling window is the
 * target. The packaged runtime has its own equivalent over the runtime preload.
 */
export class DevModeFullscreenGetHandler extends IPCHandler<IPCEventType.devModeFullscreenGet> {
    readonly name = IPCEventType.devModeFullscreenGet;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow): RequestStatus<{ isFullscreen: boolean }> {
        return this.success({ isFullscreen: window.isFullScreen() });
    }
}

export class DevModeFullscreenSetHandler extends IPCHandler<IPCEventType.devModeFullscreenSet> {
    readonly name = IPCEventType.devModeFullscreenSet;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        { fullscreen }: IPCEvents[IPCEventType.devModeFullscreenSet]["data"],
    ): RequestStatus<void> {
        if (fullscreen) {
            window.enterFullScreen();
        } else {
            window.exitFullScreen();
        }
        return this.success();
    }
}

/**
 * Whether the Dev Mode window has the author's attention.
 *
 * Asked here rather than in the page, and the difference is the point: `document.hasFocus()` says
 * no while Studio's own developer tools hold the keyboard, and an author testing a blur handler
 * with the console open would be testing it against a window they never left. The packaged game
 * asks its own main process the same question.
 */
export class DevModeWindowFocusGetHandler extends IPCHandler<IPCEventType.devModeWindowFocusGet> {
    readonly name = IPCEventType.devModeWindowFocusGet;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow): RequestStatus<{ isFocused: boolean }> {
        return this.success({ isFocused: window.win.isFocused() });
    }
}

/**
 * What the Dev Mode window's own renderer holds in memory, for `app.game.process.memory()`.
 *
 * Narrowed to the calling window's process, where the packaged game counts every process it has:
 * the processes around this window are Studio's, shared with everything else Studio has open, and
 * a reading that included them would be a reading of Studio. The window has to be a Dev Mode one -
 * no other window runs a game - so a caller that is not is told no rather than handed its own size.
 */
export class DevModeProcessMemoryHandler extends IPCHandler<IPCEventType.devModeProcessMemory> {
    readonly name = IPCEventType.devModeProcessMemory;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow): RequestStatus<IPCEvents[IPCEventType.devModeProcessMemory]["response"]> {
        if (window.getWindowType() !== WindowAppType.DevMode || window.win.isDestroyed()) {
            return this.failed("Process memory is only reported to a Dev Mode window.");
        }
        const pid = window.win.webContents.getOSProcessId();
        return this.success({
            reading: summarizeGameProcessMemory(app.getAppMetrics(), { currentPid: pid, onlyPid: pid }),
        });
    }
}

/**
 * Where a Dev Mode window's screenshots go: the author's Dev Mode data, one folder per project.
 *
 * Not inside the project, for the reason the Dev Mode saves are not: this is the author's own
 * testing output rather than content, and a project directory that grew a PNG every time a
 * screenshot button was pressed is a project directory nobody could commit. Named by the same
 * per-project function the saves use, so "reset this project's player data" reaches all of it.
 */
function screenshotsDirectory(window: AppWindow, projectRef: ProjectStoreRef): string {
    return path.join(
        window.app.storageManager.getNamespacePath(UserDataNamespace.DevModeScreenshots),
        devModeProjectDirectoryName(projectRef),
    );
}

/**
 * The `Save Screenshot` node, against the Dev Mode window's own web contents.
 *
 * Written through the same helper the packaged game writes through, so an author who takes a
 * screenshot here gets the same file, named the same way, in a folder laid out the same way as the
 * one a player would get. What differs is the directory, and only the directory.
 *
 * Which project's folder is the window's own, found by the main process along with the identifier
 * the folder is named by - see `requireWindowProjectStore` for why the caller names neither.
 */
export class DevModeScreenshotSaveHandler extends IPCHandler<IPCEventType.devModeScreenshotSave> {
    readonly name = IPCEventType.devModeScreenshotSave;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectRef }: IPCEvents[IPCEventType.devModeScreenshotSave]["data"],
    ): Promise<RequestStatus<BlueprintScreenshotResult>> {
        return this.tryUse(async () => writeScreenshotFile({
            directory: screenshotsDirectory(window, await requireWindowProjectStore(window, projectRef)),
            capture: async () => (await window.win.webContents.capturePage()).toPNG(),
        }));
    }
}

/**
 * A save's picture of the Dev Mode window's stage, read back from the compositor - the way the
 * packaged game's main process answers the same request, through the same helper, so an auto-save
 * costs an author's window what it costs a player's.
 *
 * The rectangle comes from the page and is read defensively; it can only ever name part of the
 * window that asked, which is the window this reads back.
 */
export class DevModeStageCaptureHandler extends IPCHandler<IPCEventType.devModeStageCapture> {
    readonly name = IPCEventType.devModeStageCapture;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModeStageCapture]["data"],
    ): Promise<RequestStatus<{ picture: string | null }>> {
        return this.tryUse(async () => {
            const request = normalizeStageCaptureRequest(data);
            if (!request || window.isClosed()) {
                return { picture: null };
            }
            return { picture: await captureStageThumbnail(window.win.webContents, request) };
        });
    }
}

export class DevModeScreenshotOpenFolderHandler
    extends IPCHandler<IPCEventType.devModeScreenshotOpenFolder> {
    readonly name = IPCEventType.devModeScreenshotOpenFolder;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectRef }: IPCEvents[IPCEventType.devModeScreenshotOpenFolder]["data"],
    ): Promise<RequestStatus<BlueprintOpenScreenshotsResult>> {
        return this.tryUse(async () => openScreenshotsFolder({
            directory: screenshotsDirectory(window, await requireWindowProjectStore(window, projectRef)),
            openPath: directory => shell.openPath(directory),
        }));
    }
}

/**
 * How much bigger this window is than the page inside it: the platform's own frame.
 *
 * Measured rather than assumed, for the reason the shipped shell measures it: it is not small, it
 * differs by platform, theme and display scaling, and a constant here would make a window that
 * exactly filled the desktop one title bar too tall.
 */
function windowFrame(win: BrowserWindow): { width: number; height: number } {
    const [outerWidth, outerHeight] = win.getSize();
    const [contentWidth, contentHeight] = win.getContentSize();
    return {
        width: Math.max(0, outerWidth - contentWidth),
        height: Math.max(0, outerHeight - contentHeight),
    };
}

/**
 * What a stage of this size would cost the display, once both frames are counted.
 *
 * Two of them here where a packaged game has one: the platform's around the window, and Studio's
 * around the stage - the top bar, the debug drawer, whatever else this window draws. A game asks
 * about the stage, so both have to come off the display before deciding what fits.
 */
function stageRoom(win: BrowserWindow, chrome: { width: number; height: number }): WindowBox {
    const workArea = screen.getDisplayMatching(win.getBounds()).workArea;
    const frame = windowFrame(win);
    return roomForStage(workArea, {
        width: frame.width + Math.max(0, chrome.width),
        height: frame.height + Math.max(0, chrome.height),
    });
}

/**
 * The stage sizes worth offering, measured against the display this window is on.
 *
 * The same question a packaged game's shell answers, answered with the same function: which
 * multiples of the design size the screen has room for. An author reading the size row of their own
 * configuration screen in Dev Mode reads the list a player would get on this machine.
 */
export class DevModeWindowScaleOptionsHandler extends IPCHandler<IPCEventType.devModeWindowScaleOptions> {
    readonly name = IPCEventType.devModeWindowScaleOptions;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        { design, chrome }: IPCEvents[IPCEventType.devModeWindowScaleOptions]["data"],
    ): RequestStatus<{ scales: number[] }> {
        if (window.getWindowType() !== WindowAppType.DevMode) {
            return this.failed("The Dev Mode window can only be sized by itself");
        }
        return this.success({ scales: fittingWindowScales(design, stageRoom(window.win, chrome)) });
    }
}

/**
 * Put the stage at a size in pixels, by sizing the window around it.
 *
 * Full screen and maximised are left first, and the window is re-centred only when the new size
 * would hang off the display: both are what the shipped shell does, and for the same reasons - a
 * window sized underneath either would spring back the moment the player left it, and a position
 * the author chose is worth keeping while it is still reachable.
 */
export class DevModeWindowSetStageSizeHandler extends IPCHandler<IPCEventType.devModeWindowSetStageSize> {
    readonly name = IPCEventType.devModeWindowSetStageSize;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        { width, height, chrome }: IPCEvents[IPCEventType.devModeWindowSetStageSize]["data"],
    ): RequestStatus<void> {
        if (window.getWindowType() !== WindowAppType.DevMode) {
            return this.failed("The Dev Mode window can only be sized by itself");
        }
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
            return this.failed("A stage size has to be two positive numbers");
        }
        const win = window.win;
        if (win.isDestroyed()) {
            return this.success();
        }
        if (win.isFullScreen()) {
            win.setFullScreen(false);
        }
        if (win.isMaximized()) {
            win.unmaximize();
        }
        const stage = fitInside({ width, height }, stageRoom(win, chrome));
        win.setContentSize(
            stage.width + Math.max(0, Math.round(chrome.width)),
            stage.height + Math.max(0, Math.round(chrome.height)),
        );
        const workArea = screen.getDisplayMatching(win.getBounds()).workArea;
        const bounds = win.getBounds();
        const fits = bounds.x >= workArea.x
            && bounds.y >= workArea.y
            && bounds.x + bounds.width <= workArea.x + workArea.width
            && bounds.y + bounds.height <= workArea.y + workArea.height;
        if (!fits) {
            win.center();
        }
        return this.success();
    }
}

export class DevModeReloadHandler extends IPCHandler<IPCEventType.devModeReload> {
    readonly name = IPCEventType.devModeReload;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeReload]["data"],
    ): Promise<RequestStatus<{ status: IPCEvents[IPCEventType.devModeReload]["response"]["status"] }>> {
        return this.tryUse(async () => {
            // The window's project, not the payload's. A reload recompiles the project and swaps
            // what the running session is executing, which is a launch by another name.
            const status = await window.getApp().getDevModeManager()
                .reload(requireWindowProject(window, projectPath));
            return { status };
        });
    }
}

export class DevModeGetStatusHandler extends IPCHandler<IPCEventType.devModeGetStatus> {
    readonly name = IPCEventType.devModeGetStatus;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        { projectPath }: IPCEvents[IPCEventType.devModeGetStatus]["data"],
    ): RequestStatus<IPCEvents[IPCEventType.devModeGetStatus]["response"]> {
        // The window's project, not the payload's. The status of another author's session is not
        // much on its own, but this is the one channel that answers "is that project running", and
        // it is polled - which is how a session is watched rather than merely glimpsed.
        try {
            const manager = window.getApp().getDevModeManager();
            const project = requireWindowProject(window, projectPath);
            return this.success({ status: manager.getStatus(project), agentHeld: manager.isAgentHeld(project) });
        } catch (error) {
            return this.failed(error);
        }
    }
}

export class DevModeResolveAssetUrlHandler extends IPCHandler<IPCEventType.devModeResolveAssetUrl> {
    readonly name = IPCEventType.devModeResolveAssetUrl;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow<WindowAppType.DevMode>,
        { assetId, assetType }: IPCEvents[IPCEventType.devModeResolveAssetUrl]["data"],
    ): Promise<RequestStatus<{ url: string }>> {
        return resolveDevModeAssetUrl(window, assetId, assetType);
    }
}

export class DevModeResolveImageAssetUrlHandler extends IPCHandler<IPCEventType.devModeResolveImageAssetUrl> {
    readonly name = IPCEventType.devModeResolveImageAssetUrl;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow<WindowAppType.DevMode>,
        { assetId }: IPCEvents[IPCEventType.devModeResolveImageAssetUrl]["data"],
    ): Promise<RequestStatus<{ url: string }>> {
        return resolveDevModeAssetUrl(window, assetId, "image");
    }
}

/**
 * Every asset the workspace can resolve, promoted for this Dev Mode window in one pass.
 *
 * The single-asset handler above is three IPC hops, and a story compile needs one per asset the
 * script references - awaited one at a time, because the compiler resolves as it walks. On a medium
 * project that was a thousand round trips and most of the time a launch took. The grants are the
 * same grants the single-asset handler would have promoted one at a time, for the assets in the
 * project's library and no other file: a preview holds no grant over the project directory.
 */
/**
 * How many asset grants are promoted at once.
 *
 * Each one is a `stat` and nothing else, so the useful width is whatever the filesystem will
 * answer in parallel rather than anything about CPU. Thirty-two matches the width the workspace
 * side and the read-grant batch beneath it already work at.
 */
const GRANT_PROMOTION_CONCURRENCY = 32;

export class DevModeResolveAllAssetUrlsHandler extends IPCHandler<IPCEventType.devModeResolveAllAssetUrls> {
    readonly name = IPCEventType.devModeResolveAllAssetUrls;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow<WindowAppType.DevMode>,
    ): Promise<RequestStatus<AssetUrlDirectory>> {
        const workspaceWindow = findWorkspaceWindowFor(window);
        if (!workspaceWindow) {
            return { success: false, error: "Workspace window not available" };
        }
        try {
            const resolved = await workspaceWindow.invokeIpcRequest(IPCEventType.workspaceResolveAllAssetUrls, {});
            if (!resolved.success) {
                return { success: false, error: resolved.error ?? "Failed to resolve assets" };
            }
            const entries = Object.entries(resolved.data.urls);
            const urls: Record<string, string> = {};
            // A pool rather than a loop. Each promotion stats the file it grants - the token is
            // derived from path, size and mtime so that a URL written into a save still opens
            // after a restart - and awaiting a project's worth of those one at a time is the
            // shape that made the resolve underneath this the longest step of a Dev Mode boot.
            // Measured at about 90ms for 954 assets here, which is what it should be.
            let index = 0;
            await Promise.all(Array.from({ length: Math.min(GRANT_PROMOTION_CONCURRENCY, entries.length) }, async () => {
                while (index < entries.length) {
                    const [assetId, url] = entries[index]!;
                    index += 1;
                    urls[assetId] = await promoteDevModeAssetGrant(window, url);
                }
            }));
            // The types travel untouched: promotion changes what a URL grants, not what the asset is.
            return {
                success: true,
                data: resolved.data.types ? { urls, types: resolved.data.types } : { urls },
            };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }
}

/**
 * The workspace window showing the same project as `window`, which is where an asset id is resolved.
 *
 * Delegates rather than walking the window list itself. `App.findWorkspaceForProject` is the lookup
 * the one-project-one-window rule is built on and it folds two spellings of a path the way the rest
 * of the app does; a comparison written here would be a second opinion about what "the same project"
 * is, and a second opinion eventually disagrees. This used to compare the two props with `===`,
 * which is the strictest disagreement available: a workspace remembered under a differently-cased
 * path would simply not be found, and every asset in the preview would fail to resolve with
 * "Workspace window not available".
 */
function findWorkspaceWindowFor(
    window: AppWindow<WindowAppType.DevMode>,
): AppWindow<WindowAppType.Workspace> | undefined {
    return window.getApp().findWorkspaceForProject(window.getProps().projectPath);
}

async function resolveDevModeAssetUrl(
    window: AppWindow<WindowAppType.DevMode>,
    assetId: string,
    assetType?: string,
): Promise<RequestStatus<{ url: string }>> {
        const workspaceWindow = findWorkspaceWindowFor(window);

        if (!workspaceWindow) {
            return { success: false, error: "Workspace window not available" };
        }

        try {
            const workspaceResult = await workspaceWindow.invokeIpcRequest(
                IPCEventType.workspaceResolveAssetUrl,
                { assetId, assetType },
            );
            if (!workspaceResult.success) {
                return { success: false, error: workspaceResult.error ?? "Failed to resolve asset" };
            }
            return { success: true, data: { url: await promoteDevModeAssetGrant(window, workspaceResult.data.url) } };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
}

/**
 * Turn the workspace's one-shot `app://fs/{hash}` grant into the URL Dev Mode actually serves.
 *
 * Two things happen, and the second is the reason this returns a URL rather than mutating in place.
 *
 * 1. The grant becomes session-lived and owned by the Dev Mode window. The game engine re-fetches
 *    the same URL whenever its per-scene cache evicts an entry, so a one-shot grant 404s on scene
 *    revisit. It is revoked when the window closes (Dev Mode stop/relaunch always closes it).
 *
 * 2. The token is re-derived from the file it points at, so the SAME asset yields the SAME URL in
 *    every run. This is what makes a save loadable. The engine writes resolved URLs into the
 *    SavedGame (`Image.state.currentSrc`) and `deserialize` puts them back over the fresh compile's
 *    - with a random per-read token, every stage image in a save written before the last restart
 *    404s and the stage comes up empty. See {@link StorageManager.stabilizeSessionRead}.
 *
 * Falls back to the original URL whenever the grant cannot be stabilized (a remote/opaque URL, an
 * unreadable target): repeatable reads still work, only the cross-restart property is lost.
 */
async function promoteDevModeAssetGrant(window: AppWindow<WindowAppType.DevMode>, url: string): Promise<string> {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return url; // Remote/opaque URLs are not hash grants
    }
    if (parsed.protocol !== `${AppProtocol}:` || parsed.hostname !== AppHost.Fs) {
        return url;
    }
    // Only the first segment is the grant - a model bundle resolves to
    // `app://fs/{hash}/{entry}`, whose trailing path is a file *inside* the grant.
    const pathname = parsed.pathname.replace(/^\/+/, "");
    const separator = pathname.indexOf("/");
    const hash = separator === -1 ? pathname : pathname.slice(0, separator);
    if (!hash) {
        return url;
    }
    const webContentsId = window.getWebContents().id;
    const stable = await window.app.storageManager.stabilizeSessionRead(hash, webContentsId);
    if (!stable) {
        window.app.storageManager.promoteToSessionRead(hash, webContentsId);
        return url;
    }
    // The remainder is a path *inside* a directory grant and belongs to the bundle, not the token,
    // so it is carried across verbatim - this is the sibling arithmetic a model's manifest relies on.
    const remainder = separator === -1 ? "" : pathname.slice(separator);
    return `${AppProtocol}://${AppHost.Fs}/${stable}${remainder}`;
}

/**
 * The clip a weather seed describes, produced on demand and granted to this window.
 *
 * Two things happen here that could not happen anywhere else. The bake needs main - it spawns an
 * encoder - and the grant needs this window, because `app://fs` tokens are capabilities held by a
 * webContents rather than addresses anyone can use.
 *
 * The token is STABILIZED rather than freshly allocated, for the same reason every other Dev Mode
 * asset is: the engine writes resolved URLs into a save, and a one-shot token in a save is a stage
 * that comes back empty. A clip's token is derived from the file, so the same weather yields the
 * same URL in every run.
 */
export class DevModeResolveWeatherClipHandler extends IPCHandler<IPCEventType.devModeResolveWeatherClip> {
    readonly name = IPCEventType.devModeResolveWeatherClip;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow<WindowAppType.DevMode>,
        { spec, attempt }: IPCEvents[IPCEventType.devModeResolveWeatherClip]["data"],
    ): Promise<RequestStatus<{ url: string }>> {
        const projectPath = window.getProps().projectPath;
        if (!projectPath) {
            return { success: false, error: "No project is open" };
        }
        const manager = window.getApp().getWeatherBakeManager();
        // Claimed for this compile. Every row of one compile arrives here separately and under the
        // same attempt, so they never retire each other; a reload changes the attempt, and whatever
        // the compile before it was still waiting for is dropped on the spot. That is the difference
        // between an author who typed `120` waiting for one bake and waiting for three.
        const outcome = await manager.ensure({
            projectRoot: projectPath,
            specs: [spec],
            priority: "blocking",
            // The same reader the pre-baker uses. If these two ever disagreed the pre-bake would be a
            // different task from the one Dev Mode waits on, and the speculative work - which is the
            // whole point of pre-baking - would be silently thrown away every time.
            quality: devModeScreenEffectQuality(window.getApp()),
            threads: screenEffectBakeThreads(window.getApp()),
            claim: { owner: WeatherBakeOwner.devMode(projectPath), attempt },
        });
        const key = weatherBakeKey(spec);
        const clipPath = outcome.paths.get(key);
        if (!clipPath) {
            // The failure is the encoder's or the tool's, and it is already in the log; what travels
            // back is the one sentence a compile diagnostic can carry.
            return { success: false, error: outcome.failures.get(key) ?? "The weather could not be produced" };
        }
        const hash = window.app.storageManager.allocateHash(clipPath, true, "read", window.getWebContents().id);
        // A freshly allocated grant is `allocated`, and the protocol handler serves only `ready` -
        // every other allocator marks it after checking the file, and skipping it here yields a URL
        // that looks correct everywhere (the element carries it, the log shows the request arriving)
        // and answers 403 forever. The bake just wrote this file, so the existence check is done.
        window.app.storageManager.updateStatus(hash, "ready");
        const granted = await promoteDevModeAssetGrant(window, `${AppProtocol}://${AppHost.Fs}/${hash}`);
        return { success: true, data: { url: granted } };
    }
}

/**
 * The workspace window a preview is asking Studio to act in.
 *
 * The four handlers below are one shape - a Dev Mode window asking the workspace that has the same
 * project open to reveal something - so the three questions they share are asked here rather than
 * four times over: is the caller a preview at all, is the project it names its own, and is that
 * project open in a workspace.
 *
 * The middle one is {@link requireWindowProject}, which is the check the rest of the main process
 * asks. This file used to answer it with a `path.normalize` comparison of its own - a private copy
 * of the app's identity rule that does not fold case, so on Windows `D:\Game` and `d:\game` were
 * two projects here and one project everywhere else. It never misbehaved, because the payload is
 * the window's own props echoed back and the two sides were therefore the same string; that is luck
 * rather than a property, and the failure it was risking is the worse of the two available. A guard
 * that refuses the author's own project is worse than the hole it closes.
 *
 * The lookup is delegated for the same reason, and answers `undefined` rather than throwing: "no
 * workspace is open on this project" is an ordinary situation, and the four below do not all give
 * it the same answer.
 *
 * Throws rather than returning a refusal so the code {@link requireWindowProject} raises travels
 * with it - each caller catches and hands it to `failed`, which reads `error.code`. The catching
 * cannot be left to the registry: it discards what a message handler returns and does not catch
 * what one throws.
 */
function requireWorkspaceForPreview(
    window: AppWindow,
    named: string,
): AppWindow<WindowAppType.Workspace> | undefined {
    if (window.getWindowType() !== WindowAppType.DevMode) {
        throw new Error("Invalid window");
    }
    return window.getApp().findWorkspaceForProject(requireWindowProject(window, named));
}

export class DevModeOpenBlueprintInWorkspaceHandler extends IPCHandler<IPCEventType.devModeOpenBlueprintInWorkspace> {
    readonly name = IPCEventType.devModeOpenBlueprintInWorkspace;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModeOpenBlueprintInWorkspace]["data"],
    ): Promise<RequestStatus<void>> {
        let workspaceWindow: AppWindow<WindowAppType.Workspace> | undefined;
        try {
            workspaceWindow = requireWorkspaceForPreview(window, data.projectPath);
        } catch (error) {
            return this.failed(error);
        }
        if (data.ownerKind !== "surfaceMain" && data.ownerKind !== "widgetMain" && data.ownerKind !== "widgetValue") {
            return this.failed("Unsupported owner");
        }
        if (!workspaceWindow) {
            return this.failed("No workspace for project");
        }

        const { projectPath: _p, ...nav } = data;
        workspaceWindow.sendIpcEvent(IPCEventType.workspaceBlueprintNavigateFromPreview, nav);
        workspaceWindow.getBrowserWindow().show();
        workspaceWindow.getBrowserWindow().focus();

        return this.success();
    }
}

export class DevModeForwardBlueprintDebugEventHandler extends IPCHandler<IPCEventType.devModeForwardBlueprintDebugEvent> {
    readonly name = IPCEventType.devModeForwardBlueprintDebugEvent;
    readonly type = IPCMessageType.message;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModeForwardBlueprintDebugEvent]["data"],
    ): RequestStatus<never> {
        let workspaceWindow: AppWindow<WindowAppType.Workspace> | undefined;
        try {
            workspaceWindow = requireWorkspaceForPreview(window, data.projectPath);
        } catch (error) {
            return this.failed(error);
        }
        if (!workspaceWindow) {
            return this.success(void 0 as never);
        }

        workspaceWindow.sendIpcEvent(IPCEventType.workspaceBlueprintDebugEvent, data.event);
        return this.success(void 0 as never);
    }
}

export class DevModeForwardStoryRowHandler extends IPCHandler<IPCEventType.devModeForwardStoryRow> {
    readonly name = IPCEventType.devModeForwardStoryRow;
    readonly type = IPCMessageType.message;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModeForwardStoryRow]["data"],
    ): RequestStatus<never> {
        let workspaceWindow: AppWindow<WindowAppType.Workspace> | undefined;
        try {
            workspaceWindow = requireWorkspaceForPreview(window, data.projectPath);
        } catch (error) {
            return this.failed(error);
        }
        if (!workspaceWindow) {
            return this.success(void 0 as never);
        }

        // Deliberately no show()/focus(): the play head follows execution in place, it does not
        // yank the workspace forward.
        workspaceWindow.sendIpcEvent(IPCEventType.workspaceStoryRowHighlight, {
            storyId: data.storyId,
            sceneId: data.sceneId,
            blockId: data.blockId,
        });
        return this.success(void 0 as never);
    }
}

/**
 * "Open this row in Studio", from the Dev Mode error banner.
 *
 * The sibling of {@link DevModeForwardStoryRowHandler} that is allowed to be rude: it opens the
 * scene editor and pulls the workspace forward, because unlike the play head it only ever runs
 * because the author clicked something asking for exactly that. A request rather than a message so
 * the banner can say "no workspace open for this project" instead of appearing to do nothing.
 */
export class DevModeOpenStoryRowInWorkspaceHandler extends IPCHandler<IPCEventType.devModeOpenStoryRowInWorkspace> {
    readonly name = IPCEventType.devModeOpenStoryRowInWorkspace;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModeOpenStoryRowInWorkspace]["data"],
    ): Promise<RequestStatus<void>> {
        let workspaceWindow: AppWindow<WindowAppType.Workspace> | undefined;
        try {
            workspaceWindow = requireWorkspaceForPreview(window, data.projectPath);
        } catch (error) {
            return this.failed(error);
        }
        if (!workspaceWindow) {
            return this.failed("No workspace for project");
        }

        workspaceWindow.sendIpcEvent(IPCEventType.workspaceStoryRowOpen, {
            storyId: data.storyId,
            sceneId: data.sceneId,
            blockId: data.blockId,
        });
        workspaceWindow.getBrowserWindow().show();
        workspaceWindow.getBrowserWindow().focus();

        return this.success();
    }
}

/**
 * "Send feedback on this moment", from Dev Mode: a picture of this window, handed to the workspace.
 *
 * The playtest window does not speak to a Team server, and is not given a way to: the workspace of
 * the same project is what holds the project's standing with its server, so the picture goes there
 * and the workspace asks the author what to say and sends it. Rude like opening a row - it brings
 * the workspace forward - because it only runs when the author pressed for it.
 *
 * A JPEG no wider than 1920 pixels, so a picture of a 4K window fits under the size a server keeps
 * beside a comment with room to spare.
 */
export class DevModePlaytestFeedbackHandler extends IPCHandler<IPCEventType.devModePlaytestFeedback> {
    readonly name = IPCEventType.devModePlaytestFeedback;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.devModePlaytestFeedback]["data"],
    ): Promise<RequestStatus<void>> {
        let workspaceWindow: AppWindow<WindowAppType.Workspace> | undefined;
        try {
            workspaceWindow = requireWorkspaceForPreview(window, data.projectPath);
        } catch (error) {
            return this.failed(error);
        }
        if (!workspaceWindow) {
            return this.failed("No workspace for project");
        }
        return this.tryUse(async () => {
            let picture = await window.win.webContents.capturePage();
            const { width } = picture.getSize();
            if (width > 1920) {
                picture = picture.resize({ width: 1920, quality: "good" });
            }
            const dataUrl = `data:image/jpeg;base64,${picture.toJPEG(85).toString("base64")}`;
            const row = data.row && typeof data.row.storyId === "string" && typeof data.row.sceneId === "string"
                && typeof data.row.blockId === "string"
                ? { storyId: data.row.storyId, sceneId: data.row.sceneId, blockId: data.row.blockId }
                : null;
            workspaceWindow!.sendIpcEvent(IPCEventType.workspacePlaytestFeedback, { dataUrl, row });
            workspaceWindow!.getBrowserWindow().show();
            workspaceWindow!.getBrowserWindow().focus();
        });
    }
}
