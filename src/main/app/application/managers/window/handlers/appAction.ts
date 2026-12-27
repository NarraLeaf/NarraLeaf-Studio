import { IPCMessageType } from "@shared/types/ipc";
import { IPCEventType, IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { dialogTranslator, showOpenDialog, showSaveDialog } from "../fileDialog";
import { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";
import type { LibraryExchangeKind } from "@shared/story/libraryExchange";
import { Platform } from "@shared/types/os";
import { WindowAppType, WindowControlAbility } from "@shared/types/window";
import { app as electronApp, shell } from "electron";
import { unpatchedFsPromises as fs } from "../../../../../utils/unpatchedFs";
import os from "os";
import path from "path";
import {
    composeDiagnosticsBundle,
    readMainLogTail,
    sanitizeBundleFileName,
    type DiagnosticsEnvironment,
} from "../../../logging/diagnosticsBundle";
import type { MissingRecentProject, RecentProjectIcon, RecentProjectMissingReason } from "@shared/types/state/appStateTypes";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { readProjectLogo } from "../../projectLogo";
import { backgroundCacheDirectory, cacheBackgroundImage, pruneBackgroundCache } from "../../storage/backgroundCache";
import { clearCacheBuckets, measureCacheInventory, type CacheLocations } from "../../storage/cacheInventory";
import { isMainOnlyStateKey, isMainOwnedStateKey, isProtectedStateKey } from "@shared/constants/settingsScopes";
import { ONBOARDING_STATE_KEY, onboardingMarkerMovesBack } from "@shared/constants/onboarding";
import { TUTORIAL_STATE_KEY, tutorialMarkerMovesBack } from "@shared/constants/tutorial";
import { getMainLocale } from "../../../i18n";
import { collectLogArchiveFiles, encodeLogArchive } from "../../../logging/logArchive";
import { windowProjectPath } from "../../../utils/windowProject";
import { stateValueAsWritten, windowReadsStateKey, windowWritesStateKey } from "../../../utils/windowStateReach";
import { findRecentProjectMissingReason, requireIdleRecentProject } from "../recentProjectGuard";
import { THIRD_PARTY_NOTICES_FILENAME } from "../../build/thirdPartyNotices";
import { studioFetch } from "../../downloadProxy";

export class AppPlatformInfoHandler extends IPCHandler<IPCEventType.getPlatform> {
    readonly name = IPCEventType.getPlatform;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success(Platform.getInfo(process, window.app.isPackaged()));
    }
}

export class AppPropsHandler extends IPCHandler<IPCEventType.appWindowProps> {
    readonly name = IPCEventType.appWindowProps;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success(window.getProps());
    }
}

export class AppInfoHandler extends IPCHandler<IPCEventType.appInfo> {
    readonly name = IPCEventType.appInfo;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success(window.app.getAppInfo());
    }
}

/**
 * Hand the experimental warning to the first workspace window that asks for it.
 *
 * Workspace only: the warning names what the mode does to a project, and the launcher and the
 * settings window are neither the place for it nor the surface an author is looking at when they
 * start working.
 */
export class AppClaimExperimentalNoticeHandler extends IPCHandler<IPCEventType.appClaimExperimentalNotice> {
    readonly name = IPCEventType.appClaimExperimentalNotice;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        if (window.getWindowType() !== WindowAppType.Workspace) {
            return this.success({ show: false });
        }
        return this.success({ show: window.app.claimExperimentalNotice() });
    }
}

/**
 * A renderer reporting that it cannot go on - its own crash screen failed to render, or the app
 * component threw before there was anything on screen at all.
 *
 * **One window's failure ends that window, not the session.** This used to call `crash()`, which
 * is a hard `exit(1)`: every other open project went away without its pending saves being written,
 * because a plugin threw while a *different* window was starting up. The windows that are working
 * have nothing to do with the one that is not, and the author is usually looking at one of them.
 *
 * The exception is the failure with nothing behind it. When this is the only window, closing it
 * would leave a Studio with no surface and no explanation, so the old behaviour stands: `crash()`
 * says what happened in a native box and offers to relaunch. That is also the case where nothing
 * is lost by ending the process, since there is no other work open.
 *
 * Either way the reason is written to `main.log` first, which is the copy that outlives the window.
 */
export class AppTerminateHandler extends IPCHandler<IPCEventType.appTerminate> {
    readonly name = IPCEventType.appTerminate;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appTerminate]["data"]) {
        if (!data.err) {
            // A preview's page runs the game, and what ends there is the preview. Studio's own
            // code in that window never asks without an error, so the only caller this answers
            // is one that should not be able to close every project the author has open.
            if (window.getWindowType() === WindowAppType.DevMode) {
                window.forceClose();
                return this.success(void 0 as never);
            }
            window.app.quit();
            return this.success(void 0 as never);
        }

        const timestamp = new Date().toISOString();
        window.app.logger.error(`A ${window.getWindowType()} window reported a fatal error at ${timestamp}: ${data.err}`);

        // A window nobody is looking at: its run ends on the failure it reported, rather than on the
        // window going away or on the restart prompt below - the one says nothing about why, and the
        // other waits for somebody who is not there.
        if (window.isUnattended()) {
            window.endUnattendedRun(`The ${window.getWindowType()} window stopped on an error: ${firstLine(data.err)}`);
            window.forceClose();
            return this.success(void 0 as never);
        }

        const others = window.app.windowManager.getWindows()
            .filter(candidate => candidate !== window && !candidate.isClosed());
        if (others.length === 0) {
            window.app.crash(data.err);
            return this.success(void 0 as never);
        }

        window.app.logger.warn(
            `[App] Closing the failed ${window.getWindowType()} window; ${others.length} other window(s) stay open.`,
        );
        // forceClose, because the guard on a workspace would ask the renderer to confirm and flush -
        // and this renderer is the one that just said it cannot run.
        window.forceClose();
        return this.success(void 0 as never);
    }
}

/**
 * Put a renderer failure somewhere that outlives the window that saw it.
 *
 * The renderer's own record of what it printed is a ring buffer in the page, so a crash followed by
 * a reload - which is now the ordinary answer to a crash - takes the evidence with it. `main.log` is
 * the only sink that survives both the reload and the process, and it is the file the support
 * bundle reads.
 *
 * Reporting only: nothing here decides what the window does next. Errors that *should* end the
 * process still come through {@link AppTerminateHandler}.
 */
export class AppReportRendererErrorHandler extends IPCHandler<IPCEventType.appReportRendererError> {
    readonly name = IPCEventType.appReportRendererError;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appReportRendererError]["data"]) {
        const where = data.label ? `${data.source}: ${data.label}` : data.source;
        const lines = [
            `[Renderer] ${window.getWindowType()} error (${where}): ${data.message}`,
        ];
        if (data.stack) {
            lines.push(data.stack);
        }
        if (data.componentStack) {
            lines.push(`Component stack:${data.componentStack}`);
        }
        window.app.logger.error(lines.join("\n"));

        // "boundary" is the one report that replaces the whole window with the crash screen, which
        // waits for somebody to press Reload. In a window nobody is looking at that is a run waiting
        // out its silence deadline, so the run ends here with what the screen would have said.
        if (data.source === "boundary" && window.isUnattended()) {
            window.endUnattendedRun(
                `The ${window.getWindowType()} window stopped on an error and put up its crash screen: ${firstLine(data.message)}`,
            );
        }
        return this.success(void 0 as never);
    }
}

/**
 * The first line of a failure a renderer reported; the rest is a stack, which the log keeps.
 *
 * A page that failed to start reports its error as the error's name on one line and its message on
 * the next (`renderApp`), and "TypeError" alone tells an operator nothing - so a bare name keeps the
 * line after it.
 */
function firstLine(text: string): string {
    const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
    if (lines.length > 1 && /^[A-Za-z]*Error$/.test(lines[0])) {
        return `${lines[0]}: ${lines[1]}`;
    }
    return lines[0] ?? text;
}

export class AppWindowControlHandler extends IPCHandler<IPCEventType.appWindowControl> {
    readonly name = IPCEventType.appWindowControl;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appWindowControl]["data"]) {
        switch (data.control) {
            case "minimize":
                window.minimize();
                break;
            case "maximize":
                window.maximize();
                break;
            case "unmaximize":
                window.unmaximize();
                break;
            case "close":
                window.close();
                break;
            default:
                return this.failed(`Invalid control: ${data.control}`);
        }
        return this.success(void 0);
    }
}

export class AppDetachedWindowControlHandler extends IPCHandler<IPCEventType.appDetachedWindowControl> {
    readonly name = IPCEventType.appDetachedWindowControl;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appDetachedWindowControl]["data"]) {
        const status = window.controlDetachedWindow(data.key, data.control);
        if (!status) {
            // The window is gone, or was never this one's to drive. Either way the renderer's
            // buttons are pointing at nothing, and saying so is better than a silent no-op.
            return this.failed(`No detached window "${data.key}" belongs to this window`);
        }
        return this.success({ status });
    }
}

export class AppWindowEditCommandHandler extends IPCHandler<IPCEventType.appWindowEditCommand> {
    readonly name = IPCEventType.appWindowEditCommand;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appWindowEditCommand]["data"]) {
        const webContents = window.getWebContents();
        switch (data.command) {
            case "copy":
                webContents.copy();
                break;
            case "cut":
                webContents.cut();
                break;
            case "paste":
                webContents.paste();
                break;
            case "delete":
                webContents.delete();
                break;
            default:
                // A message channel has no reply to fail with, so say so in the log rather than
                // dropping it silently.
                window.app.logger.warn(`[Window] Ignoring unknown edit command: ${String(data.command)}`);
                break;
        }
        return this.success(void 0 as never);
    }
}

export class AppWindowCloseHandler extends IPCHandler<IPCEventType.appWindowClose> {
    readonly name = IPCEventType.appWindowClose;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow) {
        window.close();
        return this.success(void 0 as never);
    }
}

export class AppWindowCloseWithHandler extends IPCHandler<IPCEventType.appWindowCloseWith> {
    readonly name = IPCEventType.appWindowCloseWith;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appWindowCloseWith]["data"]) {
        window.closeWith(data.result);
        return this.success(void 0 as never);
    }
}

export class AppWindowGetControlHandler extends IPCHandler<IPCEventType.appWindowGetControl> {
    readonly name = IPCEventType.appWindowGetControl;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success({ status: window.getControl() });
    }
}

/** The link that opened the home screen, handed over once. */
export class AppTakeDeepLinkHandler extends IPCHandler<IPCEventType.appTakeDeepLink> {
    readonly name = IPCEventType.appTakeDeepLink;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success({ link: window.app.takePendingDeepLink() });
    }
}

export class AppWindowGetFullscreenHandler extends IPCHandler<IPCEventType.appWindowGetFullscreen> {
    readonly name = IPCEventType.appWindowGetFullscreen;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        return this.success({ isFullscreen: window.isFullScreen() });
    }
}

export class AppWindowReadyHandler extends IPCHandler<IPCEventType.appWindowReady> {
    readonly name = IPCEventType.appWindowReady;
    readonly type = IPCMessageType.message;

    public handle(window: AppWindow) {
        window.announceReady();

        window.app.logger.debug(`Window ready`);

        return this.success(void 0 as never);
    }
}

export class AppGlobalStateGetHandler extends IPCHandler<IPCEventType.appGlobalStateGet> {
    readonly name = IPCEventType.appGlobalStateGet;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appGlobalStateGet]["data"]) {
        // A key whose value stays in this process reads as unset rather than as a refusal: the
        // renderer has no use for it either way, and "unset" is the answer every reader already
        // handles.
        if (isMainOnlyStateKey(data.key)) {
            return this.success({ value: undefined as never });
        }
        // The same answer for a setting this kind of window is not told: a preview's page runs
        // the game, and reads the handful of settings its frame is drawn from.
        if (!windowReadsStateKey(window, data.key)) {
            return this.success({ value: undefined as never });
        }
        return this.success({ value: window.app.globalState.get(data.key) });
    }
}

export class AppGlobalStateSetHandler extends IPCHandler<IPCEventType.appGlobalStateSet> {
    readonly name = IPCEventType.appGlobalStateSet;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appGlobalStateSet]["data"]) {
        // Refused by name, before anything is written: these decide whose credential a request
        // carries and where it goes, and the only writer that may decide that is this process.
        // See `MAIN_OWNED_STATE_KEYS`.
        if (isMainOwnedStateKey(data.key)) {
            window.app.logger.warn(`[State] Refused a renderer write to ${data.key}, which only the main process writes`);
            return this.failed(new Error(`${data.key} is written by Studio itself and cannot be set from a window`));
        }
        // A preview keeps its project's breakpoints here and sets nothing else.
        if (!windowWritesStateKey(window, data.key)) {
            return this.failed(new Error(`A ${window.getWindowType()} window does not set this`));
        }
        // A window may record that first-run setup is over, never that it is not.
        if (data.key === ONBOARDING_STATE_KEY && onboardingMarkerMovesBack(window.app.globalState.get(ONBOARDING_STATE_KEY), data.value)) {
            window.app.logger.warn(`[State] Refused a renderer write that moves ${data.key} back`);
            return this.failed(new Error(`${data.key} can only move forward`));
        }
        if (data.key === TUTORIAL_STATE_KEY && tutorialMarkerMovesBack(window.app.globalState.get(TUTORIAL_STATE_KEY), data.value)) {
            window.app.logger.warn(`[State] Refused a renderer write that moves ${data.key} back`);
            return this.failed(new Error(`${data.key} can only move forward`));
        }
        // Persists, fans the change out to every open window so live views (e.g. the
        // i18n locale) stay in sync without a reload, and runs the per-key
        // main-process side effects.
        window.app.setGlobalStateAndBroadcast(data.key, stateValueAsWritten(window, data.value) as typeof data.value);

        return this.success(void 0);
    }
}

export class AppGlobalStateGetAllHandler extends IPCHandler<IPCEventType.appGlobalStateGetAll> {
    readonly name = IPCEventType.appGlobalStateGetAll;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow) {
        const settings = { ...window.app.globalState.raw() };
        for (const key of Object.keys(settings)) {
            if (isMainOnlyStateKey(key)) delete settings[key];
        }
        return this.success({ settings });
    }
}

/**
 * Add a project to the history.
 *
 * The next list is computed here in the main process rather than sent up by the renderer: with
 * several windows open, a renderer writing back an array it read earlier would erase every change
 * made in between. Broadcasting (and the native "Open Recent" rebuild it triggers) comes free with
 * setGlobalStateAndBroadcast, so every other window's list updates too.
 */
export class AppAddRecentProjectHandler extends IPCHandler<IPCEventType.appAddRecentProject> {
    readonly name = IPCEventType.appAddRecentProject;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appAddRecentProject]["data"]) {
        const next = window.app.globalState.recentlyOpened.withProject({
            name: data.name,
            path: data.path,
            openedAt: Date.now(),
            securityScopedBookmark: window.app.storageManager.getSecurityScopedBookmarkForPath(data.path),
        });
        window.app.setGlobalStateAndBroadcast("app.recentProjects", next);
        return this.success(void 0);
    }
}

/**
 * Report which remembered projects are no longer on disk.
 *
 * Read-only on purpose: nothing is dropped from the history here. Forgetting a project is the
 * user's call - a folder can be missing because an external drive is unplugged or a checkout is on
 * another branch, and silently pruning the list would lose the path they need to get back to it.
 * The renderer prompts with this and calls Remove for whatever the user agrees to.
 */
export class AppCheckRecentProjectsHandler extends IPCHandler<IPCEventType.appCheckRecentProjects> {
    readonly name = IPCEventType.appCheckRecentProjects;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<{ missing: MissingRecentProject[] }>> {
        const projects = window.app.globalState.recentlyOpened.list();
        const checked = await Promise.all(projects.map(async project => ({
            project,
            reason: await findRecentProjectMissingReason(project.path),
        })));

        return this.success({
            missing: checked
                .filter((entry): entry is typeof entry & { reason: RecentProjectMissingReason } => entry.reason !== null)
                .map(({ project, reason }) => ({ name: project.name, path: project.path, reason })),
        });
    }
}

/**
 * Every remembered project's own app icon, for the ones that have one.
 *
 * Read from the projects rather than from the history: what a project uses as its logo is the
 * project's own content and changes without the history being touched, so a copy kept in the list
 * would go stale and cost a broadcast to every window each time it was refreshed. One failure
 * costs its own row - `readProjectLogo` answers null for anything it cannot read, and a row with
 * no icon draws the name monogram it always did.
 */
export class AppRecentProjectIconsHandler extends IPCHandler<IPCEventType.appRecentProjectIcons> {
    readonly name = IPCEventType.appRecentProjectIcons;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<{ icons: RecentProjectIcon[] }>> {
        const projects = window.app.globalState.recentlyOpened.list();
        const resolved = await Promise.all(projects.map(async project => ({
            path: project.path,
            icon: await readProjectLogo(project.path),
        })));

        return this.success({
            icons: resolved.filter((entry): entry is RecentProjectIcon => entry.icon !== null),
        });
    }
}

/** Remove one project from the history. Atomic for the same reason as its Add counterpart. */
export class AppRemoveRecentProjectHandler extends IPCHandler<IPCEventType.appRemoveRecentProject> {
    readonly name = IPCEventType.appRemoveRecentProject;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, data: IPCEvents[IPCEventType.appRemoveRecentProject]["data"]) {
        const next = window.app.globalState.recentlyOpened.without(data.path);
        window.app.setGlobalStateAndBroadcast("app.recentProjects", next);
        return this.success(void 0);
    }
}

/**
 * Show one remembered project's folder in the OS file manager.
 *
 * The path is checked against the history before anything is opened. Its workspace counterpart
 * (`WorkspaceOpenProjectFolderHandler`) can read the folder off the window's own props and so never
 * has to trust the message at all; the launcher has no project of its own, so the guard is the
 * history itself - a renderer that has been talked into asking cannot point this at a home
 * directory, only at a folder the user already opened as a project.
 *
 * Comparison goes through `normalizeProjectPath` for the reason every other project-path comparison
 * does: the same folder reaches us spelled several ways, and a plain string match would refuse the
 * entry the user just clicked.
 */
export class AppRevealRecentProjectHandler extends IPCHandler<IPCEventType.appRevealRecentProject> {
    readonly name = IPCEventType.appRevealRecentProject;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.appRevealRecentProject]["data"],
    ): Promise<RequestStatus<void>> {
        const wanted = normalizeProjectPath(data.path);
        const known = window.app.globalState.recentlyOpened.list()
            .find(project => normalizeProjectPath(project.path) === wanted);
        if (!wanted || !known) {
            return this.failed(new Error("Refusing to reveal a folder that is not a remembered project."));
        }

        // openPath answers with a message rather than throwing, and an empty string means it worked.
        const failure = await shell.openPath(path.resolve(known.path));
        if (failure) {
            return this.failed(new Error(failure));
        }
        return this.success(void 0);
    }
}

/**
 * Move one remembered project's folder to the system trash, and drop it from the history.
 *
 * Held to a launcher row that no window has open (`requireIdleRecentProject`). The trash rather
 * than a delete: the author can take it back out from the file manager, which is the difference
 * between a wrong click and lost work.
 */
export class AppTrashRecentProjectHandler extends IPCHandler<IPCEventType.appTrashRecentProject> {
    readonly name = IPCEventType.appTrashRecentProject;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.appTrashRecentProject]["data"],
    ): Promise<RequestStatus<void>> {
        return this.tryUse(async () => {
            const known = requireIdleRecentProject(window, data.path);
            await shell.trashItem(path.resolve(known));
            window.app.setGlobalStateAndBroadcast("app.recentProjects", window.app.globalState.recentlyOpened.without(known));
            window.app.logger.info("[Projects] Moved to the trash", known);
        });
    }
}

/**
 * Picks a background image via the native dialog and caches it under userData/backgrounds. Only
 * the cache file name travels back - renderers never hand us arbitrary paths to copy from later.
 */
export class AppPickBackgroundImageHandler extends IPCHandler<IPCEventType.appPickBackgroundImage> {
    readonly name = IPCEventType.appPickBackgroundImage;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<{ file: string | null }>> {
        const { t } = dialogTranslator(window);
        const result = await showOpenDialog(window, {
            title: t("dialogs.file.title.chooseBackgroundImage"),
            properties: ["openFile"],
            filters: [{ name: t("dialogs.file.filter.images"), extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
        });
        const source = result.filePaths[0];
        if (result.canceled || !source) {
            return this.success({ file: null });
        }
        const directory = backgroundCacheDirectory(electronApp.getPath("userData"));
        const fileName = await cacheBackgroundImage(
            directory,
            await fs.readFile(source),
            path.extname(source).toLowerCase() || ".png",
        );
        // A cache that failed to shrink is not worth failing the pick over.
        await pruneBackgroundCache(directory, fileName).catch(error => {
            window.app.logger.warn(`[Background] Failed to prune the background cache: ${String(error)}`);
        });
        return this.success({ file: fileName });
    }
}

/**
 * Reads a cached background image (basename-only lookup inside userData/backgrounds - path
 * separators are rejected so this can never be steered at arbitrary files).
 */
export class AppReadBackgroundImageHandler extends IPCHandler<IPCEventType.appReadBackgroundImage> {
    readonly name = IPCEventType.appReadBackgroundImage;
    readonly type = IPCMessageType.request;

    public async handle(_window: AppWindow, { file }: IPCEvents[IPCEventType.appReadBackgroundImage]["data"]): Promise<RequestStatus<{ data: Uint8Array | null }>> {
        if (!file || file !== path.basename(file)) {
            return this.failed(new Error("Invalid background image name"));
        }
        try {
            const data = await fs.readFile(path.join(backgroundCacheDirectory(electronApp.getPath("userData")), file));
            return this.success({ data: new Uint8Array(data) });
        } catch {
            return this.success({ data: null });
        }
    }
}

/**
 * Opens a URL in the system browser. Restricted to http(s): a renderer must never be able to
 * hand arbitrary schemes (file:, app protocols) to the OS.
 */
export class AppOpenExternalHandler extends IPCHandler<IPCEventType.appOpenExternal> {
    readonly name = IPCEventType.appOpenExternal;
    readonly type = IPCMessageType.request;

    public async handle(_window: AppWindow, { url }: IPCEvents[IPCEventType.appOpenExternal]["data"]): Promise<RequestStatus<void>> {
        if (!/^https?:\/\//i.test(url)) {
            return this.failed(new Error(`Refusing to open non-http(s) URL: ${url}`));
        }
        await shell.openExternal(url);
        return this.success(void 0);
    }
}

export class AppSystemPathHandler extends IPCHandler<IPCEventType.appSystemPath> {
    readonly name = IPCEventType.appSystemPath;
    readonly type = IPCMessageType.request;

    public handle(
        _window: AppWindow,
        data: IPCEvents[IPCEventType.appSystemPath]["data"],
    ): RequestStatus<{ path: string }> {
        return this.success({ path: electronApp.getPath(data.name) });
    }
}

/** What was running and where its files are: the header both kinds of export open with. */
function describeDiagnosticsEnvironment(window: AppWindow, logsDir: string): DiagnosticsEnvironment {
    return {
        appVersion: window.app.getAppInfo().version,
        electronVersion: process.versions.electron ?? "unknown",
        chromeVersion: process.versions.chrome ?? "unknown",
        nodeVersion: process.versions.node ?? "unknown",
        platform: process.platform,
        osRelease: os.release(),
        arch: process.arch,
        packaged: window.app.isPackaged(),
        // The locale in force, not the raw key: with none stored the key is absent, and a
        // report that said "unknown" about a Studio the author is plainly reading in
        // Chinese would answer the wrong question.
        locale: getMainLocale(window.app),
        userDataDir: window.app.getUserDataDir(),
        logsDir,
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Write a support bundle to a file the user picks.
 *
 * Deliberately reachable from any window, including one whose workspace never finished starting:
 * that window has no services, so it cannot route this through the workspace surface, and it is
 * exactly the window whose user most needs a log to hand over. Nothing here touches the project,
 * so there is no grant to check - the only path involved is the one the save dialog returned.
 */
export class AppExportDiagnosticsHandler extends IPCHandler<IPCEventType.appExportDiagnostics> {
    readonly name = IPCEventType.appExportDiagnostics;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { defaultFileName, report }: IPCEvents[IPCEventType.appExportDiagnostics]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appExportDiagnostics]["response"]>> {
        try {
            const logsDir = electronApp.getPath("logs");
            const environment = describeDiagnosticsEnvironment(window, logsDir);
            const content = composeDiagnosticsBundle(environment, report, await readMainLogTail(logsDir));

            const { t } = dialogTranslator(window);
            const selection = await showSaveDialog(window, {
                title: t("dialogs.file.title.exportLogs"),
                defaultPath: sanitizeBundleFileName(defaultFileName, "narraleaf-studio-diagnostics.log"),
                filters: [
                    { name: t("dialogs.file.filter.log"), extensions: ["log"] },
                    { name: t("dialogs.file.filter.text"), extensions: ["txt"] },
                ],
            });
            if (selection.canceled || !selection.filePath) {
                return this.success({ canceled: true });
            }

            await fs.writeFile(selection.filePath, content, { encoding: "utf8" });
            return this.success({
                canceled: false,
                filePath: selection.filePath,
                byteLength: Buffer.byteLength(content, "utf8"),
            });
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Write every log Studio has to a zip the user picks a place for.
 *
 * The save dialog comes first and the files are read after it closes, so the archive holds what was
 * logged up to the moment the author confirmed, the dialog's own lines included. Like the bundle
 * above it is reachable from any window; a window with a project open also contributes that
 * project's run logs, and it is the window's own project, never one the payload names.
 */
export class AppExportLogArchiveHandler extends IPCHandler<IPCEventType.appExportLogArchive> {
    readonly name = IPCEventType.appExportLogArchive;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { defaultFileName, files }: IPCEvents[IPCEventType.appExportLogArchive]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appExportLogArchive]["response"]>> {
        try {
            const { t } = dialogTranslator(window);
            const selection = await showSaveDialog(window, {
                title: t("dialogs.file.title.exportLogs"),
                defaultPath: sanitizeBundleFileName(defaultFileName, "narraleaf-studio-logs.zip", [".zip"]),
                filters: [{ name: t("dialogs.file.filter.zip"), extensions: ["zip"] }],
            });
            if (selection.canceled || !selection.filePath) {
                return this.success({ canceled: true });
            }

            const logsDir = electronApp.getPath("logs");
            const now = new Date();
            const archived = await collectLogArchiveFiles({
                logsDir,
                projectPath: windowProjectPath(window),
                environment: describeDiagnosticsEnvironment(window, logsDir),
                rendererFiles: Array.isArray(files) ? files : [],
            });
            const archive = await encodeLogArchive(archived, now);
            await fs.writeFile(selection.filePath, archive);
            return this.success({
                canceled: false,
                filePath: selection.filePath,
                byteLength: archive.byteLength,
                fileCount: archived.length,
            });
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Show Studio's own log folder in the OS file manager.
 *
 * The counterpart to the export above, and the one an author reaches for first: a support bundle is
 * for handing over, this is for looking. It takes no path - `<userData>/logs` is Studio storage no
 * renderer is granted, and main naming the folder itself is what keeps the call from being a way to
 * open an arbitrary directory.
 *
 * On the base surface, like the export, so the window whose workspace failed to start can still use
 * it. Reachable from any window: it opens the same folder whichever one asks.
 */
export class AppOpenLogsFolderHandler extends IPCHandler<IPCEventType.appOpenLogsFolder> {
    readonly name = IPCEventType.appOpenLogsFolder;
    readonly type = IPCMessageType.request;

    public async handle(): Promise<RequestStatus<void>> {
        try {
            const logsDir = electronApp.getPath("logs");
            // The folder is created lazily by the log sink, so a Studio that has not written a line
            // yet has nothing to open. Make it rather than report a failure the author cannot act on.
            await fs.mkdir(logsDir, { recursive: true });
            // openPath answers with a message rather than throwing, and an empty string means it worked.
            const failure = await shell.openPath(logsDir);
            if (failure) {
                return this.failed(new Error(failure));
            }
            return this.success(void 0);
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Open Studio's own third-party notice in the system's text editor.
 *
 * The file lists the npm packages inlined into Studio's bundles with their licence texts; the build
 * scripts write it to `dist/`, and a packaged Studio carries it in its resources folder
 * (electron-builder.yml), because an editor outside Electron cannot open a file inside the asar.
 * Like the logs folder it takes no path, so it opens that one file and nothing else.
 */
export class AppOpenThirdPartyNoticesHandler extends IPCHandler<IPCEventType.appOpenThirdPartyNotices> {
    readonly name = IPCEventType.appOpenThirdPartyNotices;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<void>> {
        try {
            const file = window.app.isPackaged()
                ? path.join(process.resourcesPath, THIRD_PARTY_NOTICES_FILENAME)
                : path.join(window.app.getDistDir(), THIRD_PARTY_NOTICES_FILENAME);
            await fs.access(file);
            // openPath answers with a message rather than throwing, and an empty string means it worked.
            const failure = await shell.openPath(file);
            if (failure) {
                return this.failed(new Error(failure));
            }
            return this.success(void 0);
        } catch (error) {
            return this.failed(error);
        }
    }
}

/** The two notices at the repository root the About page opens: `PRIVACY.md` and `LICENSING.md`. */
export type BundledNotice = "PRIVACY" | "LICENSING";

/**
 * A bundled notice's file, by interface language. The repository root holds the Markdown sources
 * (GitHub renders them); a packaged Studio carries them in its resources folder renamed to `.txt`
 * (electron-builder.yml), because Windows has no default application for `.md` and `openPath` would
 * fail there. Languages without a translation read the English one.
 */
export function bundledNoticeFile(notice: BundledNotice, locale: string, packaged: boolean): string {
    const suffix = locale.toLowerCase().startsWith("zh") ? ".zh-CN" : "";
    return `${notice}${suffix}${packaged ? ".txt" : ".md"}`;
}

/** Open one bundled notice in the system's text editor. Main names the file; nothing is taken from the caller. */
async function openBundledNotice(window: AppWindow, notice: BundledNotice): Promise<void> {
    const packaged = window.app.isPackaged();
    const name = bundledNoticeFile(notice, getMainLocale(window.app), packaged);
    const file = packaged
        ? path.join(process.resourcesPath, name)
        : path.join(window.app.getAppPath(), name);
    await fs.access(file);
    // openPath answers with a message rather than throwing, and an empty string means it worked.
    const failure = await shell.openPath(file);
    if (failure) {
        throw new Error(failure);
    }
}

/**
 * Open Studio's privacy notice in the system's text editor, in the interface language. Shaped
 * after the third-party notice above: it takes no path and opens one of two files main names.
 */
export class AppOpenPrivacyNoticeHandler extends IPCHandler<IPCEventType.appOpenPrivacyNotice> {
    readonly name = IPCEventType.appOpenPrivacyNotice;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<void>> {
        try {
            await openBundledNotice(window, "PRIVACY");
            return this.success(void 0);
        } catch (error) {
            return this.failed(error);
        }
    }
}

/** Open Studio's licensing notice (what a game made with Studio may do), like the privacy notice. */
export class AppOpenLicensingNoticeHandler extends IPCHandler<IPCEventType.appOpenLicensingNotice> {
    readonly name = IPCEventType.appOpenLicensingNotice;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow): Promise<RequestStatus<void>> {
        try {
            await openBundledNotice(window, "LICENSING");
            return this.success(void 0);
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Reachability of one mirror address, for the Network settings panel.
 *
 * A HEAD, with the same 5 s budget `probePluginBuildDependency` uses, and the same reading of the
 * result: any HTTP response proves the host is there. A CDN answering 403 or 405 to a HEAD says
 * nothing about whether the bytes exist, so the status is handed back rather than judged - the
 * panel says "answered with 403", which is a thing an author can act on, instead of "unreachable",
 * which would be a lie.
 *
 * Refuses anything that is not https, matching what a rewrite is allowed to produce: a Test button
 * that succeeds against `http://` for a rule the resolver will refuse is worse than no button.
 */
export class AppProbeDownloadSourceHandler extends IPCHandler<IPCEventType.appProbeDownloadSource> {
    readonly name = IPCEventType.appProbeDownloadSource;
    readonly type = IPCMessageType.request;

    /** Long enough for a slow mirror, short enough that the panel is not left hanging. */
    private static readonly TIMEOUT_MS = 5000;

    public async handle(
        _window: AppWindow,
        { url }: IPCEvents[IPCEventType.appProbeDownloadSource]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appProbeDownloadSource]["response"]>> {
        let parsed: URL;
        try {
            parsed = new URL(url.trim());
        } catch {
            return this.success({ reachable: false, error: "not a valid URL" });
        }
        if (parsed.protocol !== "https:") {
            return this.success({ reachable: false, error: "not https" });
        }
        try {
            const response = await studioFetch(parsed.toString(), {
                method: "HEAD",
                redirect: "follow",
                signal: AbortSignal.timeout(AppProbeDownloadSourceHandler.TIMEOUT_MS),
            });
            return this.success({ reachable: true, status: response.status });
        } catch (error) {
            return this.success({
                reachable: false,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}

/** The two directories the inventory spans; see `cacheRoot.ts` for why they are not one. */
function cacheLocations(app: AppWindow["app"]): CacheLocations {
    return { userDataDir: app.getUserDataDir(), cacheRoot: app.getCacheRootDir() };
}

export class AppCacheInventoryHandler extends IPCHandler<IPCEventType.appCacheInventory> {
    readonly name = IPCEventType.appCacheInventory;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow) {
        try {
            return this.success(await measureCacheInventory(cacheLocations(window.app)));
        } catch (error) {
            return this.failed(error);
        }
    }
}

export class AppCacheClearHandler extends IPCHandler<IPCEventType.appCacheClear> {
    readonly name = IPCEventType.appCacheClear;
    readonly type = IPCMessageType.request;

    public async handle(window: AppWindow, { ids }: IPCEvents[IPCEventType.appCacheClear]["data"]) {
        try {
            return this.success(await clearCacheBuckets(cacheLocations(window.app), ids));
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Remove stored settings, so the next read resolves the default.
 *
 * The protected list is enforced *here* rather than trusted from the renderer: the same store
 * holds the project history and the per-project statistics, and "reset my preferences" must not
 * be one bad key list away from erasing either. A refused key is reported, not silently skipped -
 * a caller that asked for something impossible should find out.
 */
export class AppGlobalStateDeleteHandler extends IPCHandler<IPCEventType.appGlobalStateDelete> {
    readonly name = IPCEventType.appGlobalStateDelete;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow, { keys }: IPCEvents[IPCEventType.appGlobalStateDelete]["data"]) {
        const deleted: string[] = [];
        const refused: string[] = [];
        for (const key of keys) {
            // Deleting the setup marker would replay first-run setup; see the set handler.
            if (isProtectedStateKey(key) || isMainOwnedStateKey(key) || key === ONBOARDING_STATE_KEY || key === TUTORIAL_STATE_KEY) {
                refused.push(key);
                continue;
            }
            if (!window.app.globalState.has(key)) {
                // Nothing stored: already at its default, so the caller's intent is satisfied and
                // there is no change worth broadcasting.
                continue;
            }
            window.app.deleteGlobalStateAndBroadcast(key);
            deleted.push(key);
        }
        return this.success({ deleted, refused });
    }
}

/**
 * Write a settings document to a file the user picks.
 *
 * Shaped exactly like {@link AppExportDiagnosticsHandler}, and for the same reason: the only path
 * involved is the one the save dialog returned, so there is no grant to check.
 */
export class AppExportSettingsHandler extends IPCHandler<IPCEventType.appExportSettings> {
    readonly name = IPCEventType.appExportSettings;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { defaultFileName, content }: IPCEvents[IPCEventType.appExportSettings]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appExportSettings]["response"]>> {
        try {
            const { t } = dialogTranslator(window);
            const selection = await showSaveDialog(window, {
                title: t("dialogs.file.title.exportSettings"),
                defaultPath: sanitizeBundleFileName(defaultFileName, "narraleaf-studio-settings.json", [".json"]),
                filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (selection.canceled || !selection.filePath) {
                return this.success({ canceled: true });
            }
            await fs.writeFile(selection.filePath, content, { encoding: "utf8" });
            return this.success({ canceled: false, filePath: selection.filePath });
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Read a settings document the user picks.
 *
 * Only reads and hands back the text: parsing and validating belong with the settings registry,
 * which lives in the renderer and is the only thing that knows what a key means. Capped because
 * a settings document is a few kilobytes and this must not become a way to pull an arbitrary
 * file into the renderer whole.
 */
export class AppImportSettingsHandler extends IPCHandler<IPCEventType.appImportSettings> {
    readonly name = IPCEventType.appImportSettings;
    readonly type = IPCMessageType.request;

    /** Generous next to a real document (~10 KB), small enough to refuse a mistake. */
    private static readonly MAX_BYTES = 4 * 1024 * 1024;

    public async handle(
        window: AppWindow,
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appImportSettings]["response"]>> {
        try {
            const { t } = dialogTranslator(window);
            const selection = await showOpenDialog(window, {
                title: t("dialogs.file.title.importSettings"),
                properties: ["openFile"],
                filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (selection.canceled || selection.filePaths.length === 0) {
                return this.success({ canceled: true });
            }
            const filePath = selection.filePaths[0];
            const stat = await fs.stat(filePath);
            if (stat.size > AppImportSettingsHandler.MAX_BYTES) {
                return this.failed(new Error("That file is too large to be a settings document"));
            }
            return this.success({
                canceled: false,
                filePath,
                content: await fs.readFile(filePath, "utf8"),
            });
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * What each exportable library is called in the native dialog's title.
 *
 * English literals, like every other dialog title in this process: the main process has no
 * translator, and the two titles are the whole of what the kind decides here.
 */
const LIBRARY_DIALOG_TITLE: Record<LibraryExchangeKind, { export: string; import: string; fallbackName: string }> = {
    "transform-preset": {
        export: "Export Transform Presets",
        import: "Import Transform Presets",
        fallbackName: "transform-presets.json",
    },
    "story-motion": {
        export: "Export Story Motions",
        import: "Import Story Motions",
        fallbackName: "story-motions.json",
    },
    "story-command": {
        export: "Export Story Commands",
        import: "Import Story Commands",
        fallbackName: "story-commands.json",
    },
};

/**
 * Write an exported library to a file the user picks.
 *
 * Shaped exactly like {@link AppExportSettingsHandler}, and for the same reason: the renderer has
 * already composed the document, and the only path involved is the one the save dialog returned, so
 * there is no grant to check.
 */
export class AppExportLibraryItemsHandler extends IPCHandler<IPCEventType.appExportLibraryItems> {
    readonly name = IPCEventType.appExportLibraryItems;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { kind, defaultFileName, content }: IPCEvents[IPCEventType.appExportLibraryItems]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appExportLibraryItems]["response"]>> {
        try {
            const titles = LIBRARY_DIALOG_TITLE[kind];
            if (!titles) {
                return this.failed(new Error(`Unknown library kind: ${kind}`));
            }
            const selection = await showSaveDialog(window, {
                title: titles.export,
                defaultPath: sanitizeBundleFileName(defaultFileName, titles.fallbackName, [".json"]),
                filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (selection.canceled || !selection.filePath) {
                return this.success({ canceled: true });
            }
            await fs.writeFile(selection.filePath, content, { encoding: "utf8" });
            return this.success({ canceled: false, filePath: selection.filePath });
        } catch (error) {
            return this.failed(error);
        }
    }
}

/**
 * Read an exported library the user picks.
 *
 * Only reads and hands back the text: what an item means belongs with the service that owns the
 * library, and both of those live in the renderer. Capped for the reason
 * {@link AppImportSettingsHandler} is - this must not become a way to pull an arbitrary file into
 * the renderer whole.
 */
export class AppImportLibraryItemsHandler extends IPCHandler<IPCEventType.appImportLibraryItems> {
    readonly name = IPCEventType.appImportLibraryItems;
    readonly type = IPCMessageType.request;

    /** Generous next to a real export (a motion with a long timeline is tens of kilobytes). */
    private static readonly MAX_BYTES = 4 * 1024 * 1024;

    public async handle(
        window: AppWindow,
        { kind }: IPCEvents[IPCEventType.appImportLibraryItems]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.appImportLibraryItems]["response"]>> {
        try {
            const titles = LIBRARY_DIALOG_TITLE[kind];
            if (!titles) {
                return this.failed(new Error(`Unknown library kind: ${kind}`));
            }
            const selection = await showOpenDialog(window, {
                title: titles.import,
                properties: ["openFile"],
                filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (selection.canceled || selection.filePaths.length === 0) {
                return this.success({ canceled: true });
            }
            const filePath = selection.filePaths[0];
            const stat = await fs.stat(filePath);
            if (stat.size > AppImportLibraryItemsHandler.MAX_BYTES) {
                return this.failed(new Error("That file is too large to be an exported library"));
            }
            return this.success({
                canceled: false,
                filePath,
                content: await fs.readFile(filePath, "utf8"),
            });
        } catch (error) {
            return this.failed(error);
        }
    }
}

export class AppWindowControlAbilityHandler extends IPCHandler<IPCEventType.appWindowControlAbility> {
    readonly name = IPCEventType.appWindowControlAbility;
    readonly type = IPCMessageType.request;

    public handle(window: AppWindow): RequestStatus<WindowControlAbility> {
        const browserWindow = window.getBrowserWindow();
        const controlAbility: WindowControlAbility = {
            minimizable: browserWindow.isMinimizable(),
            maximizable: browserWindow.isMaximizable(),
            closable: browserWindow.isClosable(),
            resizable: browserWindow.isResizable(),
            movable: browserWindow.isMovable(),
            fullscreenable: browserWindow.isFullScreenable(),
        };
        return this.success(controlAbility);
    }
}
