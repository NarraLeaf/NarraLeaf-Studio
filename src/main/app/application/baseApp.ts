// Electron
import { app, dialog, nativeTheme } from "electron/main";
import { crashReporter, session as electronSession } from "electron";

// Utils
import fs from "fs";
import { Platform, PlatformInfo } from "@shared/types/os";
import { Logger } from "@shared/utils/logger";
import EventEmitter from "events";

// Managers
import { AppEventToken, AppInfo } from "@shared/types/app";
import { IPCEventType } from "@shared/types/ipcEvents";
import { getLocaleRegistryVersion, setLocaleContributions } from "@shared/i18n";
import { GlobalStateKeys, GlobalStateValue } from "@shared/types/state/globalState";
import { WindowAppType } from "@shared/types/window";
import { safeExecuteFn } from "@shared/utils/os";
import { StringKeyOf } from "@shared/utils/types";
import path from "path";
import { MenuManager } from "./managers/menuManager";
import { TrayManager } from "./managers/trayManager";
import { WINDOW_ICON_KEY, WindowIconEntry, resolveWindowIcon } from "@shared/constants/windowIcon";
import { ONBOARDING_STATE_KEY, needsOnboarding } from "@shared/constants/onboarding";
import { TUTORIAL_SESSION_KEY } from "@shared/constants/tutorial";
import { LAUNCHER_HOME_SIZE, applyLauncherWindowSize } from "./launcherWindow";
import { FirstRunSetupGate } from "./firstRunSetupGate";
import type { AppWindow } from "./managers/window/appWindow";
import { windowsToldOfState } from "./utils/windowStateReach";
import { ProtocolManager } from "./managers/protocolManager";
import { StorageManager } from "./managers/storageManager";
import { WindowManager } from "./managers/windowManager";
import { GlobalStateManager } from "./managers/storage/globalState";
import { DOWNLOAD_REWRITES_KEY, setDownloadRewriteSource } from "./managers/downloadRewrites";
import { setUseSystemProxySource } from "./managers/downloadProxy";
import { USE_SYSTEM_PROXY_KEY } from "@shared/types/downloadSource";
import { storeSourceMigration } from "@shared/constants/storeSource";
import { sweepPsdTempDirectories } from "./managers/storage/cacheInventory";
import {
    describeCacheRoot,
    migrateLegacyCacheRoot,
    resolveCacheRoot,
    type CacheRootResolution,
} from "./managers/storage/cacheRoot";
import { PluginPermissionManager } from "./managers/pluginPermissionManager";
import { ProjectTrustManager } from "./managers/projectTrustManager";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { PluginManager } from "./managers/pluginManager";
import { PluginIconCache } from "./managers/pluginIconCache";
import { UITemplatePosterCache } from "./managers/uiTemplatePosterCache";
import {
    isMainDevMode,
    parseMainCommandLine,
    type AgentCommandLineOptions,
    type BuildCommandLineOptions,
    type CheckCommandLineOptions,
    type ExperimentalCommandLineOptions,
} from "./commandLine";
import {
    EXPERIMENTAL_FLAG,
    EXPERIMENTAL_OFF,
    experimentalCondition,
    hasExperimentalCondition,
    type ExperimentalConditionId,
    type ExperimentalState,
} from "@shared/types/experimental";
import { applyThemeMode, getWindowBackgroundColor } from "./theme";
import { createCrashSequence, type CrashSaveOutcome, type CrashSequence } from "./crashSequence";
import { studioRelaunchOptions } from "./relaunch";
import { describeFatalErrorForCommandLine, endCommandLineRunOnFailure } from "./commandLineRunEnd";
import { decideStartupExtras, type StartupExtras } from "./startupExtras";
import { markSessionRunning } from "./sessionMarker";
import { StudioDebugServer } from "./managers/debug/studioDebugServer";
import { installFileLogSink } from "./logging/fileLogSink";
import { getMainTranslator } from "./i18n";
import { disableChromiumSpellchecker, disableChromiumSpellcheckerForAllSessions } from "./chromiumSpellcheck";
import { guardSessionPermissions } from "./managers/window/sessionPermissions";
import { APP_DISPLAY_NAME } from "@shared/constants/app";

export interface AppDependencies {
    protocolManager: ProtocolManager;
    windowManager: WindowManager;
    storageManager: StorageManager;
}
export interface BaseAppConfig { }

export type AppEvents = {
    "ready": [];
    "ready-failed": [error: Error];
};

/** What a dev-server reload broadcast asks for. Mirrors dev-electron.js. */
type DevReloadTarget = "all" | "workspace" | "builtin-plugins";

export class BaseApp {
    public static Events = {
        Ready: "ready",
        ReadyFailed: "ready-failed"
    } as const;

    public readonly electronApp: Electron.App;
    public readonly platform: PlatformInfo;
    public readonly events: EventEmitter<AppEvents>;
    public readonly config: BaseAppConfig;
    public readonly logger: Logger;

    public readonly protocolManager: ProtocolManager;
    public readonly windowManager: WindowManager;
    public readonly menuManager: MenuManager;
    public readonly storageManager: StorageManager;
    public readonly globalState: GlobalStateManager;
    public readonly pluginPermissionManager: PluginPermissionManager;
    /**
     * Which projects arrived from elsewhere and are therefore not allowed to cause effects.
     *
     * Held here rather than on a window because the answer must not depend on which renderer is
     * asking - the untrusted code runs in one.
     */
    public readonly projectTrustManager: ProjectTrustManager;
    public readonly pluginManager: PluginManager;
    public readonly pluginIconCache: PluginIconCache;
    public readonly uiTemplatePosterCache: UITemplatePosterCache;
    /**
     * The status-bar item, once `App` has built it. Null on macOS, which deliberately has none,
     * and null until the app is ready.
     *
     * Assigned by the subclass rather than constructed here because its menu drives the launcher
     * and the Settings window, neither of which this class knows about. What this class does own
     * is the language, so it is the one that has to ask for a rebuild.
     */
    public trayManager: TrayManager | null = null;

    private initialized: boolean = false;
    private readyError: Error | null = null;
    private quitting: boolean = false;
    protected appInfo: AppInfo | null = null;
    private readonly commandLine = parseMainCommandLine(process.argv);
    /**
     * The launcher windows main opened in first-run setup. Marked by `App.launchLauncher`, cleared by
     * the marker (see {@link runGlobalStateSideEffects}); read through {@link isFirstRunSetupWindow}.
     */
    protected readonly firstRunSetupGate = new FirstRunSetupGate();
    /**
     * The fatal error being handled, if one is. Non-null is the whole of the re-entrancy guard in
     * {@link crash}: the failure that got here is usually still happening, and the handling is now
     * asynchronous, so more of them arrive while the first is still writing the windows out.
     */
    private crashSequence: CrashSequence | null = null;
    private debugServer: StudioDebugServer | null = null;
    /**
     * Cleared by the first workspace window that asks for the experimental notice, so the warning
     * appears once per launch rather than once per window. It lives here rather than in the
     * renderer because a workspace window reloads on every rebuild in development, and a per-window
     * latch would put the dialog back on screen each time.
     */
    private experimentalNoticePending = true;
    /** Projects `trust-all-projects` has let run, so each is named in the log once rather than per gate. */
    private readonly experimentallyTrustedProjects = new Set<string>();
    /** Memoized by {@link resolveCacheRootOnce}; see it for why it must not be recomputed. */
    private cacheRootResolution: CacheRootResolution | null = null;

    constructor(config: BaseAppConfig) {
        this.config = config;
        this.electronApp = app;
        this.electronApp.on("before-quit", () => {
            this.quitting = true;
        });
        // Take the icon down ourselves rather than leaving it to the shell. Windows only reaps a
        // notification icon whose owner is gone when something makes it check - usually a mouse
        // moving over it - so an icon that is not deleted stays on screen, and clicking it does
        // nothing. `will-quit` rather than `before-quit`: the latter fires on quits that are still
        // cancellable (an update still downloading asks, and `cancelQuit()` puts the session back),
        // and a Studio that stayed open with no window and no icon has no handle left at all.
        this.electronApp.on("will-quit", () => {
            this.trayManager?.destroy();
            this.trayManager = null;
        });
        // Studio outlives its windows: closing the last one leaves it in the status bar (Windows,
        // Linux) or the Dock (macOS), which is what makes "finish this update in the background"
        // possible at all. Electron's built-in behaviour is the opposite - with no listener at
        // all it quits the app on non-darwin platforms - so this empty listener is the whole
        // mechanism, not a placeholder. What actually brings a surface back is
        // `App.handleLastWindowClosed`.
        this.electronApp.on("window-all-closed", () => {
            this.logger.info("[App] Last window closed; staying resident.");
        });
        this.electronApp.setName(APP_DISPLAY_NAME);
        this.electronApp.setAboutPanelOptions({
            applicationName: APP_DISPLAY_NAME,
        });
        this.platform = Platform.getInfo(process, this.electronApp.isPackaged);
        this.logger = new Logger("MainProcess");
        this.events = new EventEmitter();

        this.configureCdp();
        this.configureHeadlessBuild();
        this.setupUserDataDir();
        this.setupLogging();
        this.reportExperimentalMode();
        this.reportAgentLaunchFlags();

        this.globalState = new GlobalStateManager(this.getUserDataDir());
        // Before any window exists, so nothing has read a retired value and there is nothing to
        // broadcast to. Silent on a profile that never carried them.
        const sweptKeys = this.globalState.sweepRetiredKeys();
        if (sweptKeys.length > 0) {
            this.logger.info(`[App] Removed ${sweptKeys.length} retired setting(s): ${sweptKeys.join(", ")}`);
        }
        // A live tutorial belongs to the run that started it. Clearing it before any window opens
        // means a crash mid-tour never resumes uninvited on the next launch; Help can start it again.
        this.globalState.delete(TUTORIAL_SESSION_KEY);
        // A profile from before the store source choice: the retired "China mirror" address goes,
        // and a typed registry address becomes the `custom` choice. A no-op once the choice exists.
        const storeMigration = storeSourceMigration(this.globalState.raw());
        for (const key of storeMigration.remove) {
            this.globalState.delete(key as GlobalStateKeys);
        }
        for (const [key, value] of Object.entries(storeMigration.set)) {
            this.globalState.set(key as GlobalStateKeys, value as GlobalStateValue<GlobalStateKeys>);
        }
        if (storeMigration.remove.length > 0 || Object.keys(storeMigration.set).length > 0) {
            this.logger.info(`[App] Store source: removed ${storeMigration.remove.join(", ") || "nothing"}, set ${JSON.stringify(storeMigration.set)}`);
        }
        // Read through on every download rather than snapshotted: a mirror typed in the Settings
        // window has to apply to the next fetch, not the next launch.
        setDownloadRewriteSource(() => this.globalState.get(DOWNLOAD_REWRITES_KEY));
        setUseSystemProxySource(() => this.globalState.get(USE_SYSTEM_PROXY_KEY));
        // Before anything that caches, so the log says where this machine decided to put it and
        // the answer is fixed for the rest of the session.
        this.logger.info(`[Cache] ${describeCacheRoot(this.resolveCacheRootOnce())}`);
        this.pluginPermissionManager = new PluginPermissionManager(this.getUserDataDir());
        this.projectTrustManager = new ProjectTrustManager(this.getUserDataDir(), {
            trustUnvouched: projectPath => this.trustUnvouchedProject(projectPath),
        });
        this.pluginManager = new PluginManager(this.getUserDataDir(), this.pluginPermissionManager, {
            builtInPluginsDir: this.getBuiltInPluginsDir(),
        });
        this.pluginIconCache = new PluginIconCache(this.getUserDataDir());
        this.uiTemplatePosterCache = new UITemplatePosterCache(this.getCacheRootDir());

        this.protocolManager = new ProtocolManager(this);
        this.windowManager = new WindowManager(this);
        this.menuManager = new MenuManager(this);
        this.storageManager = new StorageManager(this);

        this.setupCrashObservability();

        // Every PSD import used to leave a directory of full-canvas PNGs in the system temp folder
        // forever. The handler now clears its own as it goes; this collects what earlier versions
        // left, and anything a killed session abandoned. Best-effort by design - a temp directory
        // that will not delete is not a reason to fail startup.
        void sweepPsdTempDirectories()
            .then(removed => {
                if (removed > 0) {
                    this.logger.info(`[App] Removed ${removed} leftover PSD import folder(s)`);
                }
            })
            .catch(() => undefined);

        // Studio used to cache under `<userData>/cache`, which on Windows and on a default macOS
        // filesystem is Chromium's own `Cache` directory under a second spelling. Move what is
        // still there to the root above; see `migrateLegacyCacheRoot` for why some of it is
        // discarded rather than moved.
        void migrateLegacyCacheRoot(
            this.getUserDataDir(),
            this.getCacheRootDir(),
            message => this.logger.info(`[Cache] ${message}`),
        )
            .then(handled => {
                if (handled > 0) {
                    this.logger.info(`[Cache] Migrated ${handled} cache(s) from the previous location`);
                }
            })
            .catch(() => undefined);

        void this.prepare().catch((error) => this.failBootstrap(error));
    }

    /**
     * Persist a global-state value, fan it out to every open window that is told this
     * key (`windowStateReach.ts`), and run the main-process side effects the key carries.
     *
     * The one write path for global state: the Settings window arrives here over
     * IPC, and the zoom shortcuts call it directly. Keeping it in one place is
     * what lets a keystroke in one window re-zoom all of them.
     */
    public setGlobalStateAndBroadcast<K extends GlobalStateKeys>(key: K, value: GlobalStateValue<K>): void {
        this.globalState.set(key, value);

        for (const window of windowsToldOfState(this.windowManager.getWindows(), key)) {
            try {
                window.sendIpcEvent(IPCEventType.appGlobalStateChanged, { key, value });
            } catch (error) {
                this.logger.debug(`Failed to broadcast global state change to a window: ${String(error)}`);
            }
        }

        this.runGlobalStateSideEffects(key, value);
    }

    /**
     * Remove a stored value and tell every window it is gone.
     *
     * The broadcast carries `undefined`, which every renderer-side reader already has to handle:
     * it is what `getGlobalState` returns for a key that was never written. That is the whole
     * point of deleting rather than writing a default - `ui.background*` and
     * `editor.slashAtAlias` only reach their real fallback when nothing is stored.
     *
     * The per-key side effects run afterwards exactly as they do for a write, so resetting the
     * theme or the zoom applies rather than waiting for a restart.
     */
    public deleteGlobalStateAndBroadcast<K extends GlobalStateKeys>(key: K): void {
        this.globalState.delete(key);

        for (const window of windowsToldOfState(this.windowManager.getWindows(), key)) {
            try {
                window.sendIpcEvent(IPCEventType.appGlobalStateChanged, { key, value: undefined });
            } catch (error) {
                this.logger.debug(`Failed to broadcast global state delete to a window: ${String(error)}`);
            }
        }

        this.runGlobalStateSideEffects(key, this.globalState.get(key));
    }

    /**
     * What the main process itself has to do when a key changes, for the keys it owns.
     *
     * Extracted so a delete runs them with the resolved default in hand; before there was a
     * delete channel, a write was the only way a value could ever change.
     */
    private runGlobalStateSideEffects<K extends GlobalStateKeys>(key: K, value: GlobalStateValue<K>): void {
        // The language also drives the native application menu, which is owned by
        // the main process and must be rebuilt here.
        if (key === "app.language") {
            this.menuManager.updateMenu();
            // Same reasoning as the native menu, and the same blind spot: the tray menu is built
            // in the main process from a translator snapshot, so nothing about the renderer-side
            // language broadcast reaches it.
            this.trayManager?.rebuildMenu();
        }

        // The "Open Recent" submenu is built from this list, so a change here - most
        // visibly the launcher removing a project - has to rebuild the native menu, or it
        // keeps offering a project the user just deleted. Renderer surfaces refresh from the
        // broadcast above; the native menu is main-process-owned and does not see it.
        if (key === "app.recentProjects") {
            this.menuManager.updateMenu();
        }

        // The theme is owned by the main process: nativeTheme drives
        // prefers-color-scheme in every renderer (which flips the CSS tokens) plus
        // native chrome. Window background colors follow via the nativeTheme
        // "updated" listener in prepare().
        if (key === "ui.themeMode") {
            applyThemeMode(value);
        }

        // Zoom is a per-webContents property, so unlike the theme it has to be
        // pushed to each window rather than resolved from one switch.
        if (key === "ui.zoomPercent") {
            for (const window of this.windowManager.getWindows()) {
                if (!window.isClosed()) {
                    window.applyStoredZoom();
                }
            }
        }

        // Like the zoom above and unlike the theme: there is no single switch to flip. Each window
        // carries its own icon, the tray carries another and the Dock a third, so the new mark has
        // to be pushed to all of them.
        if (key === WINDOW_ICON_KEY) {
            this.refreshWindowIcons();
        }

        // Setup is over - the marker is written by finishing it and by skipping it, and by nothing
        // else - so the launcher hands back the extra room it was opened with and becomes the home
        // screen it is about to show. Hooked to the marker rather than to a channel of its own
        // because the marker IS the end of the flow; a second signal could only ever disagree with
        // it. Idempotent, so a profile that writes it again costs nothing.
        if (key === ONBOARDING_STATE_KEY) {
            // The agent handlers that let setup through stop doing so here, with the same signal.
            this.firstRunSetupGate.noteMarker(value);
            // The home menu's New/Open/Tutorial items are disabled while a setup window is open;
            // once setup is answered the launcher is home and they become available.
            this.menuManager.updateMenu();
        }
        if (key === ONBOARDING_STATE_KEY && !needsOnboarding(value)) {
            for (const window of this.windowManager.getWindows()) {
                if (window.isClosed() || window.getWindowType() !== WindowAppType.Launcher) {
                    continue;
                }
                applyLauncherWindowSize(window.getBrowserWindow(), LAUNCHER_HOME_SIZE);
            }
        }
    }

    /**
     * Aggregate every enabled plugin's Studio language-pack contributions, push
     * them into this process's locale registry (so the native menu localizes),
     * rebuild the native menu, and notify every window to re-fetch + re-localize.
     * Call at startup and whenever the enabled plugin set changes
     * (install/enable/disable/uninstall).
     */
    public async refreshPluginLocales(): Promise<void> {
        try {
            const contributions = await this.pluginManager.listLocaleContributions();
            setLocaleContributions(contributions, {
                onWarn: (message) => this.logger.warn(message),
            });
        } catch (error) {
            this.logger.warn(`Failed to aggregate plugin locale contributions: ${String(error)}`);
        }

        this.menuManager.updateMenu();

        const version = getLocaleRegistryVersion();
        for (const window of this.windowManager.getWindows()) {
            if (window.isClosed()) {
                continue;
            }
            try {
                window.sendIpcEvent(IPCEventType.pluginLocalesChanged, { version });
            } catch (error) {
                this.logger.debug(`Failed to broadcast plugin locale change to a window: ${String(error)}`);
            }
        }
    }

    public onReady(fn: (...args: AppEvents["ready"]) => void): AppEventToken {
        const handler = () => {
            safeExecuteFn(fn);
        };
        this.events.on<"ready">(BaseApp.Events.Ready, handler);

        return {
            cancel: () => {
                this.events.off(BaseApp.Events.Ready, handler);
            }
        };
    }

    /**
     * Wait until the app is ready
     * 
     * @example
     * ```ts
     * app.whenReady().then(() => {
     *     console.log("App is ready");
     * });
     * ```
     */
    public whenReady(): Promise<void> {
        if (this.initialized) {
            return Promise.resolve();
        }
        if (this.readyError) {
            return Promise.reject(this.readyError);
        }
        return new Promise((resolve, reject) => {
            const onReady = () => {
                this.events.off(BaseApp.Events.ReadyFailed, onFailed);
                resolve();
            };
            const onFailed = (error: Error) => {
                this.events.off(BaseApp.Events.Ready, onReady);
                reject(error);
            };
            this.events.once(BaseApp.Events.Ready, onReady);
            this.events.once(BaseApp.Events.ReadyFailed, onFailed);
        });
    }

    /**
     * Alias for whenReady
     */
    public untilReady(): Promise<void> {
        return this.whenReady();
    }

    /**
     * Return the application path.
     * 
     * This will return the project path in development and the path of the `app.asar` file in production.
     */
    public getAppPath(): string {
        // This will return "NarraLeaf-Studio\build\win-unpacked\resources\app.asar" in production
        // The asar archive includes package.json and "dist" directory
        // and "NarraLeaf-Studio\dist\main" in development
        const appDir = this.electronApp.getAppPath();

        return this.electronApp.isPackaged ? appDir : path.resolve(appDir, '../..');
    }

    public getResourcesDir(): string {
        const appDir = this.getAppPath();
        return this.electronApp.isPackaged ? path.resolve(appDir, "..", "resources") : path.resolve(appDir, "resources");
    }

    public resolveResource(p: string): string {
        return path.resolve(this.getResourcesDir(), p);
    }

    /**
     * The file the current icon preference resolves to, or null where there is nothing to set.
     *
     * macOS returns null because it has no per-window icon at all - `BrowserWindow.setIcon` does
     * not exist there, and the Dock tile is application-wide (`getDockIconPath`).
     */
    public getWindowIconPath(): string | null {
        if (process.platform === "darwin") {
            return null;
        }

        // Windows prefers the .ico, whose several sizes let the taskbar pick one rather than
        // downsample a single bitmap; everything else prefers the PNG. Each entry offers both, and
        // the default mark is appended behind the chosen one - so an icon whose files never made
        // it into the build leaves Studio wearing its own default rather than Electron's.
        const order = (entry: WindowIconEntry): string[] =>
            process.platform === "win32" ? [entry.ico, entry.png] : [entry.png, entry.ico];
        const chosen = resolveWindowIcon(this.globalState.get(WINDOW_ICON_KEY));
        const candidates = [...new Set([...order(chosen), ...order(resolveWindowIcon(null))])];

        return this.resolveExistingResource(...candidates);
    }

    /**
     * Put the current icon on one window. Every window creation site calls this, because the icon
     * is a property of the window rather than of the application on the platforms that have one.
     */
    public applyWindowIcon(window: AppWindow): void {
        const iconPath = this.getWindowIconPath();
        if (!iconPath) {
            return;
        }

        window.setIcon(iconPath);
    }

    /**
     * Re-apply the icon everywhere it is already showing.
     *
     * The open windows are the obvious half. The tray is the half that gets forgotten: it is built
     * once at startup and holds its own copy of the image, so a window-only refresh leaves Studio
     * wearing two different marks at once. The Dock is the macOS half, and the only one there.
     */
    public refreshWindowIcons(): void {
        for (const window of this.windowManager.getWindows()) {
            if (!window.isClosed()) {
                this.applyWindowIcon(window);
            }
        }

        this.trayManager?.refreshIcon();
        this.configurePlatformAppIcon();
    }

    /**
     * The Dock tile the current icon preference resolves to, or null off macOS.
     *
     * The Apple-grid PNG rather than the .icns Studio is installed with: `app.dock.setIcon` takes one
     * bitmap and draws it as given, with no mask and no inset, so the image has to carry the grid
     * itself. It lasts while Studio runs - Finder, Launchpad and a Dock tile of a Studio that is not
     * running show the installed icon, which no running app can change without breaking its own
     * signature. The default is appended behind the chosen one for the reason `getWindowIconPath`
     * gives.
     */
    public getDockIconPath(): string | null {
        if (process.platform !== "darwin") {
            return null;
        }

        const chosen = resolveWindowIcon(this.globalState.get(WINDOW_ICON_KEY));
        return this.resolveExistingResource(...new Set([chosen.png, resolveWindowIcon(null).png]));
    }

    /**
     * The icon a packaged game wears when its project sets none: NarraLeaf's
     * own mark, not Electron's default and not the mobile shell's placeholder.
     * A game that ships looking like the framework it was built with is a
     * worse answer than one that looks like the engine it runs on.
     *
     * `opaque` selects the pre-flattened variant, committed alongside because
     * iOS and apple-touch icons must carry no alpha channel and the build
     * deliberately does no compositing of its own.
     */
    public getDefaultGameIconPath(opaque = false): string | null {
        return opaque
            ? this.resolveExistingResource("app-icon-opaque.png", "app-icon.png")
            : this.resolveExistingResource("app-icon.png", "studio-icon/leaf.ico");
    }

    public getDistDir(): string {
        return path.resolve(this.getAppPath(), "dist");
    }

    public getBuiltInPluginsDir(): string {
        return path.resolve(this.getDistDir(), "builtin-plugins");
    }

    public getPublicDir(): string {
        return path.resolve(this.getAppPath(), this.isPackaged() ? "public" : "src/renderer/public");
    }

    public isPackaged(): boolean {
        return this.electronApp.isPackaged;
    }

    public getUserDataDir(): string {
        return app.getPath("userData");
    }

    /**
     * The one directory holding everything Studio can re-fetch - beside the executable where the
     * platform allows it, under userData otherwise. See `cacheRoot.ts`.
     *
     * Resolved once and remembered: the resolution writes a probe file, and a root that changed
     * halfway through a session would leave a build reading one cache and writing another.
     */
    public getCacheRootDir(): string {
        return this.resolveCacheRootOnce().root;
    }

    private resolveCacheRootOnce(): CacheRootResolution {
        this.cacheRootResolution ??= resolveCacheRoot({
            packaged: this.isPackaged(),
            userDataDir: this.getUserDataDir(),
        });
        return this.cacheRootResolution;
    }

    /**
     * The loopback ports Studio itself is serving on at this moment: the dev debug server, and the
     * Chromium remote-debugging port when Studio was started with one. Request proxies that run in
     * main for a renderer refuse these (`utils/ownLoopbackGuard`), because a main-process request
     * carries no origin for those servers to turn away. Read on every call rather than cached: a
     * server that stopped or moved is not one to protect, and one that started is.
     */
    public ownLoopbackPorts(): number[] {
        const ports: number[] = [];
        const debugPort = this.debugServer?.listeningPort ?? null;
        if (debugPort !== null) {
            ports.push(debugPort);
        }
        const remoteDebugging = Number(this.electronApp?.commandLine?.getSwitchValue("remote-debugging-port") ?? "");
        if (Number.isInteger(remoteDebugging) && remoteDebugging > 0) {
            ports.push(remoteDebugging);
        }
        return ports;
    }

    public getPreloadScript(): string {
        return path.resolve(this.getDistDir(), "main", "preload.js");
    }

    public getDevTempDir(): string {
        return path.join(this.getAppPath(), ".dev", "temp");
    }

    public quit(): void {
        this.electronApp.quit();
    }

    /**
     * Claim this profile for this process, or report that another Studio already owns it.
     *
     * Matters now that Studio outlives its windows: without it, launching from the Start menu
     * while a windowless instance sits in the tray would start a *second* Studio - two tray
     * items, two update checks, and two processes writing the same `globalState.json`.
     *
     * Must be called after {@link setupUserDataDir}: Electron keys the lock on the userData
     * directory, and both development and `--build-user-data-dir` redirect that path. The latter is
     * what lets a command-line build run on a machine whose owner has Studio open - see
     * {@link setupUserDataDir}, and `index.ts` for what a build does when it loses the lock anyway.
     *
     * Development is exempt. `dev-electron.js` restarts this process on every rebuild, and a new
     * instance starting before the old one has finished exiting would lose the lock and quit -
     * a dev loop that dies at random, in exchange for behaviour that only an installed app has
     * any use for.
     */
    public acquireSingleInstanceLock(): boolean {
        if (!this.electronApp.isPackaged) {
            return true;
        }
        return this.electronApp.requestSingleInstanceLock();
    }

    /**
     * True once the whole app is on its way out (Quit menu item, Cmd+Q, session logout).
     * Window close guards must stand aside in that case, or they would cancel the quit.
     */
    public isQuitting(): boolean {
        return this.quitting;
    }

    /**
     * Take back the "we are quitting" flag after a `before-quit` listener cancelled the quit.
     *
     * The flag is set by this class's own `before-quit` listener, which has already run by the
     * time anyone downstream calls `event.preventDefault()`. Leaving it set would be silent and
     * lasting: `isQuitting()` is what every window close guard checks in order to stand aside, so
     * an app that stayed open after a cancelled quit would never again ask to save anything.
     */
    public cancelQuit(): void {
        this.quitting = false;
    }

    /**
     * End the process, having said so and offered to come back.
     *
     * The exit is not negotiable - this is called for failures that leave the process unable to be
     * trusted with the next write. What is negotiable is what happens next, and "start it again"
     * is what almost everyone wants: before this, a fatal error was an error box quoting a stack
     * trace and then an application that was simply gone, with every window it had open.
     *
     * Everything here is written so that failing to ask still exits. The prompt reads global state
     * for the language and talks to the window server, both of which can be exactly what has just
     * broken, so a failure anywhere in it falls through to the same exit.
     *
     * What happens *before* the prompt is the windows writing out whatever they had not written
     * yet; see `crashSequence`. That makes the exit asynchronous, which is why this returns as soon
     * as the sequence has been handed the failure rather than when the process ends.
     */
    public crash(error: string | Error): void {
        // Latched before anything that can fail, the logger included. Whatever throws below comes
        // back through the process-level `uncaughtException` handler and into this method again,
        // and a second sequence would restart the wait the first one is already serving out.
        // `console.error` rather than the logger: the logger writes to a file sink, and a sink that
        // has just thrown would send this straight back here.
        if (this.crashSequence) {
            console.error("A further fatal error while the first one was being handled:", error);
            return;
        }

        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        // A command-line run has nobody to ask about restarting, and the question is a synchronous
        // message box - which would stop the very thread every one of the run's deadlines runs on,
        // leaving a job waiting on a dialog nobody will see. The run ends instead, as `studio-failed`
        // with the failure on its log; its own ending writes the open workspaces out, as the
        // sequence below would have. The ending is idempotent, so it is its own re-entrancy guard.
        if (endCommandLineRunOnFailure(describeFatalErrorForCommandLine(message, this.logsDirForCrash()))) {
            this.logger.error("[App] Fatal error, ending the command-line run:", message);
            return;
        }
        this.crashSequence = createCrashSequence({
            pendingSaveFlushes: () => this.collectPendingSaveFlushes(),
            askToRestart: (outcome) => {
                if (!this.electronApp.isReady()) {
                    // No window server, so no dialog to put up - and no window that could have been
                    // holding an unwritten edit either.
                    console.error(message);
                    return false;
                }
                return this.askToRestartAfterCrash(message, outcome);
            },
            relaunch: () => this.electronApp.relaunch(studioRelaunchOptions()),
            exit: () => this.electronApp.exit(1),
            warn: (text, warnError) => {
                if (warnError === undefined) {
                    this.logger.warn(`[App] ${text}`);
                } else {
                    this.logger.warn(`[App] ${text}`, warnError);
                }
            },
        });
        this.logger.error("[App] Fatal error, terminating:", message);
        this.crashSequence.begin();
    }

    /**
     * The pending writes a crash still has a chance of settling, one thunk per window that owes any.
     *
     * Empty here: this class knows the windows but not what is inside them. `App` overrides it with
     * the open workspaces, which are the only windows holding work that has not reached the disk.
     */
    protected collectPendingSaveFlushes(): readonly (() => Promise<unknown>)[] {
        return [];
    }

    /**
     * Where the log a fatal error is written to lives, for the sentence that points at it. Best
     * effort: the profile may be exactly what failed.
     */
    private logsDirForCrash(): string | null {
        try {
            return path.join(this.getUserDataDir(), "logs");
        } catch {
            return null;
        }
    }

    /**
     * The native prompt behind {@link crash}. Returns whether to come back up.
     *
     * Synchronous, because by this point the process is on its way out and there is nothing left to
     * await in. Only the first line of the failure is shown: the rest is a stack trace, which
     * belongs in the log this names rather than wrapped across a message box.
     *
     * The line about unwritten changes reuses the crash screen's own wording rather than restating
     * it: an author who sees both must not be told two different things about whether their last
     * edits survived.
     */
    private askToRestartAfterCrash(message: string, outcome: CrashSaveOutcome): boolean {
        // Through the guarded lookup: the failure being reported may be the profile itself, and a
        // throw here would replace the prompt with a second, unexplained crash.
        const logsDir = this.logsDirForCrash();
        const headline = message.split("\n", 1)[0] ?? message;
        let title = `${APP_DISPLAY_NAME}: Fatal Error`;
        let body = headline;
        let saveLine = outcome === "saved"
            ? "Unsaved changes were written to disk."
            : "Unsaved changes could not be written to disk.";
        let detail = logsDir ? `The report is in ${logsDir}.` : "";
        let buttons = ["Restart", "Quit"];
        try {
            const { t } = getMainTranslator(this);
            title = t("crash.fatal.title");
            body = `${t("crash.fatal.message")}\n\n${headline}`;
            saveLine = outcome === "saved" ? t("crash.screen.saved") : t("crash.screen.saveFailed");
            detail = logsDir ? t("crash.fatal.detail", { path: logsDir }) : "";
            buttons = [t("crash.fatal.restart"), t("crash.fatal.quit")];
        } catch (translationError) {
            this.logger.warn("[App] Could not translate the fatal error prompt:", translationError);
        }
        if (outcome !== "none") {
            detail = detail ? `${saveLine}\n\n${detail}` : saveLine;
        }

        const choice = dialog.showMessageBoxSync({
            type: "error",
            title,
            message: body,
            detail,
            buttons,
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        return choice === 0;
    }

    public isDevMode(): boolean {
        return isMainDevMode(this.commandLine, this.electronApp.isPackaged);
    }

    /**
     * What experimental mode is doing this run.
     *
     * Unpackaged launches only, and deliberately not tied to `--dev`: the mode exists to exercise
     * the product from a checkout, and one of its conditions changes what a *shipped* game build
     * comes out as. A packaged Studio refuses it outright, which is what keeps a build made on an
     * author's machine from ever being one of those.
     */
    public getExperimentalState(): ExperimentalState {
        if (this.electronApp.isPackaged || !this.commandLine.experimental.requested) {
            return EXPERIMENTAL_OFF;
        }
        return {
            enabled: true,
            conditions: [...this.commandLine.experimental.conditions],
            unknownConditionFlags: [...this.commandLine.experimental.unknownConditionFlags],
        };
    }

    /** Whether one experimental condition is active this run. */
    public hasExperimentalCondition(id: ExperimentalConditionId): boolean {
        return hasExperimentalCondition(this.getExperimentalState(), id);
    }

    /**
     * Whether the caller is the one that has to show the experimental warning. True at most once
     * per launch; every later caller is told no.
     */
    public claimExperimentalNotice(): boolean {
        if (!this.getExperimentalState().enabled || !this.experimentalNoticePending) {
            return false;
        }
        this.experimentalNoticePending = false;
        return true;
    }

    /**
     * The experimental `trust-all-projects` condition: let a project the ledger does not trust run
     * anyway, for a test instance nobody is at the screen of to answer the trust question.
     *
     * Asked only after the ledger has said no, so a project the author vouched for is trusted on its
     * own merits and never named here. Every project this does let through is named in the log the
     * first time - that line is the record of what the run would have been refused without the
     * flag. The ledger itself is never written: turning the condition off puts every project it
     * covered back exactly where it was, waiting for the author.
     */
    private trustUnvouchedProject(projectPath: string): boolean {
        if (!this.hasExperimentalCondition("trust-all-projects")) {
            return false;
        }
        const key = normalizeProjectPath(projectPath);
        if (!this.experimentallyTrustedProjects.has(key)) {
            this.experimentallyTrustedProjects.add(key);
            this.logger.warn(
                `[Experimental] trust-all-projects treated ${projectPath} as trusted. The author never `
                + "vouched for it; Studio as shipped does not run it.",
            );
        }
        return true;
    }

    /**
     * Whether `window` is the launcher main opened to show first-run setup, and setup is not over.
     * Setup's agent access screen is let through a few agent handlers on this answer alone; nothing
     * a renderer writes can make it true. See {@link FirstRunSetupGate}.
     */
    public isFirstRunSetupWindow(window: AppWindow): boolean {
        return this.firstRunSetupGate.passes(window);
    }

    /**
     * Whether this launch asked for first-run setup regardless of what the profile has been
     * through - `--onboarding`, which only development honors.
     *
     * The dev gate lives here rather than at the call site so there is one place that decides it:
     * a second reader that forgot the gate would let a packaged build be talked into the setup
     * flow by an argument on a shortcut.
     */
    public wantsOnboardingRerun(): boolean {
        return this.isDevMode() && this.commandLine.onboarding;
    }

    /**
     * Whether this launch asked *not* to be shown first-run setup - `--skip-onboarding`, or
     * `--project`, which says where the session is going and therefore is not going to sit on the
     * home screen answering questions.
     *
     * Same dev gate and same single-reader rule as {@link wantsOnboardingRerun}; `--onboarding`
     * beats both, which is settled in `App.shouldRunOnboarding` rather than here.
     */
    public wantsOnboardingSkipped(): boolean {
        if (!this.isDevMode()) {
            return false;
        }
        return this.commandLine.skipOnboarding || this.commandLine.project.selector !== null;
    }

    /**
     * The project this launch asked to open, exactly as it was written on the command line - a
     * path, or a name to look for in the recent list. Null when nothing was asked for, which is
     * also what a packaged build always sees.
     */
    public getStartupProjectSelector(): string | null {
        return this.isDevMode() ? this.commandLine.project.selector : null;
    }

    /**
     * Agent access as this development launch set it, or null outside development, where the
     * profile's settings decide. `--agent` serves the endpoint and `--agent-port` says where; with
     * neither it stays off, whatever the profile remembers.
     *
     * Development instances - a worktree, a second checkout - run beside an installed Studio that
     * holds the default port. A profile that remembered "on" would try to bind on every start; the
     * flags make each launch say whether it wants an endpoint and on which port.
     */
    public getAgentLaunchAccess(): Pick<AgentCommandLineOptions, "enabled" | "port"> | null {
        if (!this.isDevMode()) {
            return null;
        }
        const agent = this.commandLine.agent;
        return { enabled: agent.enabled && agent.error === null, port: agent.port };
    }

    /** What was wrong with `--project`, for the one place that reports it. Dev-gated as above. */
    public getStartupProjectError(): string | null {
        return this.isDevMode() ? this.commandLine.project.error : null;
    }

    /**
     * Bare paths this launch was given, in the order they appeared.
     *
     * Not dev-gated: this is how a packaged Studio is reached by a file association, which is the
     * one thing `--project` explicitly is not for. What any of them mean is decided against the
     * disk by `resolveLaunchOpenRequest`, which recognises only a project config, a project folder
     * and a package - so everything argv happens to carry is ignored rather than trusted.
     */
    public getLaunchOpenPaths(): readonly string[] {
        return this.commandLine.openPaths;
    }

    /**
     * Whether this launch asked to start on the home screen rather than back in the last project -
     * `--launcher`.
     *
     * Not dev-gated, unlike everything else on this list. See {@link MainCommandLineOptions.launcher}:
     * it is the way out of a project that will not open, and a packaged build is where that is
     * least recoverable.
     */
    public wantsLauncherOnStartup(): boolean {
        return this.commandLine.launcher;
    }

    /**
     * What `--build` asked for, or null when this launch asked for no build.
     *
     * Not dev-gated, unlike `--project` beside it, and the reasoning is in
     * {@link MainCommandLineOptions.build}: a build agent runs an installed Studio, and this flag
     * opens no interface for a stray argument to redirect.
     *
     * Answers the options whenever `--build` appeared *at all*, including when what followed it was
     * wrong. A launch that meant to build and mistyped a flag has to end as a bad invocation, not
     * on the home screen with nobody there to read it.
     */
    public getCommandLineBuild(): BuildCommandLineOptions | null {
        return this.commandLine.build.requested ? this.commandLine.build : null;
    }

    /**
     * What `--test` or `--lint` asked for, or null when this launch asked for neither.
     *
     * The same rules {@link getCommandLineBuild} is written under, for the same reasons: not
     * dev-gated, and answered whenever one of the two flags appeared at all, so a launch that meant
     * to check something and mistyped a flag ends as a bad invocation rather than on the home
     * screen with nobody there to read it.
     */
    public getCommandLineCheck(): CheckCommandLineOptions | null {
        return this.commandLine.check.requested ? this.commandLine.check : null;
    }

    /**
     * Whether this launch is a command-line run - `--build`, `--test` or `--lint`.
     *
     * The one question everything Studio starts *for the person in front of it* has to ask before
     * it starts: a run is a tool, and a tool does the job it was given, says what happened and
     * leaves nothing behind. No status-bar item flashing up on an operator's screen for the seconds
     * it lasts, no request the line never asked for, nothing written into a profile that was only
     * lent to it.
     *
     * Deliberately the same `requested` the parser answers `--build`/`--test`/`--lint` with, so this
     * can never disagree with `commandLineRunEnd.ts` about what kind of launch this is - including on
     * a line that named a run and then got something else wrong. It is the run's own knowledge of
     * being unattended rather than a second flag saying so, for the reason `AppWindow.isUnattended`
     * reads the same thing: a second way to say it is a second way to get it wrong.
     */
    public isCommandLineRun(): boolean {
        return this.commandLine.build.requested || this.commandLine.check.requested;
    }

    /**
     * What this launch starts at boot besides the thing it was launched to do - the status-bar
     * item, the update check, the crash handler, the session marker, the development conveniences.
     *
     * Answered from {@link decideStartupExtras}, which is where the list and the reasoning live.
     * Computed on each call rather than held, because the two facts it reads are fixed for the
     * life of the process and this is asked six times in all.
     */
    public getStartupExtras(): StartupExtras {
        return decideStartupExtras({ commandLineRun: this.isCommandLineRun(), devMode: this.isDevMode() });
    }

    /**
     * What the command line asked experimental mode for, before anything decided whether it could
     * be honoured.
     *
     * {@link getExperimentalState} is the honoured answer and is what every other reader wants; the
     * two differ exactly where a launch asked for something it did not get. `--build` is the one
     * caller that has to see the difference, because it is the one with nobody to read the warning
     * the log leaves about it.
     */
    public getRequestedExperimental(): ExperimentalCommandLineOptions {
        return this.commandLine.experimental;
    }

    public getAppEntry(type: WindowAppType): string {
        return path.resolve(this.getDistDir(), "windows", type, "index.html");
    }

    public getAppInfo(): AppInfo {
        if (!this.appInfo) {
            throw new Error("App info is not available");
        }
        return this.appInfo;
    }

    public getGlobalState(): GlobalStateManager {
        if (!this.globalState) {
            throw new Error("Global state is not available");
        }
        return this.globalState;
    }

    /**
     * Setup development userData path if running in development mode
     * This must be called before creating managers that depend on userData path
     */
    /**
     * Start writing the main-process log to disk, and point Electron's own `logs` path at the same
     * directory.
     *
     * The `setPath` matters more than it looks on macOS: the default is
     * `~/Library/Logs/<app name>`, which is the *same* directory for the dev build and the packaged
     * one, so two Studios would interleave their lines into one file. Everything else already lives
     * under the (dev-specific) userData dir; the logs now do too.
     */
    private setupLogging(): void {
        const logsDir = path.join(this.getUserDataDir(), "logs");
        installFileLogSink(logsDir);
        try {
            this.electronApp.setPath("logs", logsDir);
        } catch (error) {
            this.logger.warn("[Logging] Could not redirect Electron's log path:", error);
        }
        // Collect native crash dumps next to the log. Never uploaded - this is for the user handing
        // us a folder, not telemetry. Not started by a command-line run; see `startupExtras.ts`.
        if (this.getStartupExtras().nativeCrashDumps) {
            crashReporter.start({ uploadToServer: false });
        }
    }

    /**
     * Notice the ways this app can die that are not exceptions.
     *
     * A GPU, utility or renderer process dying left no trace at all before this; a hung window
     * looked identical to a slow one. All of it now reaches the log - which, since
     * {@link setupLogging}, outlives the process that wrote it. (The renderer and hang cases are
     * reported by `AppWindow`, which is where those events arrive.)
     */
    private setupCrashObservability(): void {
        this.electronApp.on("child-process-gone", (_event, details) => {
            if (details.reason === "clean-exit") {
                return;
            }
            this.logger.error(
                `[Crash] Child process "${details.type}"${details.name ? ` (${details.name})` : ""} exited: `
                + `${details.reason} (exit code ${details.exitCode})`,
            );
        });
        this.markSessionRunning();
    }

    /**
     * Leave a file behind for as long as this session is running, so the next launch can tell a
     * session that died apart from one that quit. The whole of it, including why a command-line
     * run leaves none, is in `sessionMarker.ts`.
     */
    private markSessionRunning(): void {
        markSessionRunning(
            { userDataDir: this.getUserDataDir(), wanted: this.getStartupExtras().sessionMarker },
            {
                exists: file => fs.existsSync(file),
                write: (file, text) => {
                    fs.mkdirSync(path.dirname(file), { recursive: true });
                    fs.writeFileSync(file, text, "utf-8");
                },
                remove: file => fs.rmSync(file, { force: true }),
                warn: (message, error) => {
                    if (error === undefined) {
                        this.logger.warn(message);
                    } else {
                        this.logger.warn(message, error);
                    }
                },
                onWillQuit: handler => {
                    this.electronApp.on("will-quit", handler);
                },
                now: () => new Date(),
            },
        );
    }

    /**
     * Point this process at the profile directory it will use, before anything reads one.
     *
     * Three cases, in order. A `--build` launch that named a profile gets it; a development launch
     * gets its own, so a checkout never writes into an installed Studio's; everything else keeps
     * the platform's default.
     *
     * ## Why a build may name one
     *
     * Electron keys the single-instance lock on this directory, so a second Studio on the same
     * profile is refused and exits - which is right for a launch that wants a window and useless
     * for one that wants an exit code. On a machine that is both a build agent and somebody's
     * computer, that made a command-line build impossible while its owner had Studio open. A
     * profile of its own gives the build its own lock.
     *
     * **A different profile is a different everything.** The signing vault lives under it, and so
     * do the machine's build settings; a scratch profile has neither, which is what `--build-signing`
     * and `--build-setting` are for. Whether the *download* caches come with it depends on the
     * install: `resolveCacheRoot` puts them beside the executable only where the platform allows
     * that, so a scratch profile costs an Electron download on macOS and costs nothing on an
     * ordinary Windows install.
     *
     * Build-only, for the reason `--project` is development-only: in a packaged build argv is where
     * shortcuts and file associations arrive, and answering one of those by silently pointing
     * Studio at an empty profile would look exactly like every project the author had being gone.
     * The parser refuses the flag outright when no build was asked for.
     */
    private setupUserDataDir(): void {
        // Whichever headless entry point asked for one. They cannot both be on the same line - the
        // parser refuses that - so there is exactly one answer here, and the flag families are kept
        // apart only so each reads as a flag of the job it belongs to.
        const build = this.commandLine.build;
        const check = this.commandLine.check;
        const requested = build.requested && build.userDataDir
            ? build.userDataDir
            : check.requested && check.userDataDir
                ? check.userDataDir
                : null;
        if (requested) {
            const userDataPath = path.resolve(process.cwd(), requested);
            // Created here rather than left to Electron: the log sink, the global state and the
            // vault all open files under it within the next few statements. A folder that cannot be
            // made is the operator's to fix, so the failure names the folder and the flag that
            // named it rather than leaving them to work it out from an `mkdir` error.
            try {
                fs.mkdirSync(userDataPath, { recursive: true });
            } catch (error) {
                const flag = build.requested && build.userDataDir
                    ? "--build-user-data-dir"
                    : `--${check.kind ?? "lint"}-user-data-dir`;
                throw new Error(
                    `the profile folder ${userDataPath} (${flag}) could not be created: `
                    + (error instanceof Error ? error.message : String(error)),
                );
            }
            this.electronApp.setPath("userData", userDataPath);
            this.logger.info(`[App] Command-line profile: ${userDataPath}`);
            return;
        }
        if (!this.electronApp.isPackaged) {
            const userDataPath = path.join(this.getDevTempDir(), "userData-dev");
            this.electronApp.setPath("userData", userDataPath);
            this.logger.info(`[App] Setting up dev userData path: ${userDataPath}`);
        }
    }

    /**
     * Take the GPU out of a headless command-line run.
     *
     * A `--build`, `--test` or `--lint` run draws nothing anybody will see: its one window is
     * created hidden and the process exits when the run ends. What it does do is run wherever the job runs, and a
     * machine reached over SSH has no window server for a GPU process to attach to - on macOS that
     * is `GPU process isn't usable. Goodbye.` and a launch that never reaches `ready`.
     *
     * Software rendering costs a hidden window nothing worth measuring, so this is unconditional
     * for a build rather than a flag somebody has to know to pass. Every other launch keeps the
     * GPU: they have a person in front of them.
     *
     * Must happen before `ready`, which is why it is in the constructor beside `configureCdp`.
     */
    private configureHeadlessBuild(): void {
        if (!this.isCommandLineRun()) {
            return;
        }
        this.electronApp.disableHardwareAcceleration();
    }

    /**
     * State what this launch unlocked, in the log the session leaves behind.
     *
     * Every branch says something, including the ones that changed nothing: a condition flag that
     * was ignored - because the mode was never opened, or because the name is not one - otherwise
     * looks exactly like a condition that is on and does not work.
     */
    private reportExperimentalMode(): void {
        const experimental = this.commandLine.experimental;
        if (!experimental.requested) {
            if (experimental.conditions.length > 0 || experimental.unknownConditionFlags.length > 0) {
                this.logger.warn(
                    `[Experimental] Condition flags were given without ${EXPERIMENTAL_FLAG}; none of them apply.`,
                );
            }
            return;
        }

        if (this.electronApp.isPackaged) {
            this.logger.warn(
                `[Experimental] Ignoring ${EXPERIMENTAL_FLAG}: it is available to a development launch only.`,
            );
            return;
        }

        this.logger.warn("[Experimental] Experimental mode is on. This launch is not a product build.");
        for (const flag of experimental.unknownConditionFlags) {
            this.logger.warn(`[Experimental] ${flag} names no condition and does nothing.`);
        }
        if (experimental.conditions.length === 0) {
            this.logger.warn("[Experimental] No test condition is active.");
            return;
        }
        for (const id of experimental.conditions) {
            this.logger.warn(`[Experimental] ${id}: ${experimentalCondition(id).summary}`);
        }
    }

    private reportAgentLaunchFlags(): void {
        const agent = this.commandLine.agent;
        if (!this.isDevMode()) {
            if (agent.enabled || agent.error) {
                this.logger.warn("[Agent] Ignoring --agent and --agent-port: they are only read in development mode.");
            }
            return;
        }
        if (agent.error) {
            this.logger.warn(`[Agent] ${agent.error}. Agent access stays off.`);
        } else {
            this.logger.info(agent.enabled
                ? `[Agent] Development launch: agent access on, port ${agent.port} (--agent).`
                : "[Agent] Development launch: agent access off; pass --agent or --agent-port=<port> to serve it.");
        }
    }

    private configureCdp(): void {
        const cdp = this.commandLine.cdp;
        if (!cdp.enabled) {
            return;
        }

        if (!this.isDevMode()) {
            this.logger.warn("[CDP] Ignoring --cdp because it is only available in development mode.");
            return;
        }

        if (cdp.error) {
            this.logger.warn(`[CDP] ${cdp.error}. CDP was not enabled.`);
            return;
        }

        this.electronApp.commandLine.appendSwitch("remote-debugging-port", String(cdp.port));
        this.logger.info(`[CDP] Enabled on port ${cdp.port}.`);
    }

    private async prepare(): Promise<void> {
        if (this.initialized) {
            return;
        }

        if (!this.electronApp && !app) {
            throw new Error("Electron App is not available");
        }

        // Initialize managers
        this.windowManager.initialize();
        this.protocolManager.initialize();
        this.menuManager.initialize();
        this.storageManager.initialize();
        this.pluginPermissionManager.initialize();
        // The recent list is what the migration vouches for when the ledger turns fail-closed.
        void this.projectTrustManager.initialize(() => this.globalState.recentlyOpened.list());
        this.pluginManager.initialize();
        // Feed plugin language packs into the locale registry and rebuild the
        // native menu once they resolve (best-effort; never blocks startup).
        void this.refreshPluginLocales();

        if (this.isDevMode()) {
            this.logger.info("App is running in development mode");
        }
        // Both are conveniences for somebody sitting in front of a checkout, and a command-line run
        // from a checkout is still a tool; see `startupExtras.ts`.
        if (this.getStartupExtras().developmentReloadSocket) {
            void this.setupDevReloadSocket();
        }
        if (this.getStartupExtras().developmentDebugServer) {
            this.startDebugServer();
        }

        // Chromium's built-in spellchecker would fetch its dictionaries from Google on Windows and
        // Linux; Studio checks spelling itself. Installed before ready so the default session is
        // covered as it is created, and applied to it again below in case it already existed.
        disableChromiumSpellcheckerForAllSessions(this.electronApp);
        await this.electronApp.whenReady();
        disableChromiumSpellchecker(electronSession.defaultSession);
        // Before any window: a plugin's frame is granted no browser permission, from its first
        // request on. See `sessionPermissions.ts`.
        guardSessionPermissions(electronSession.defaultSession);

        // Resolve the persisted theme before any window exists, so the first
        // window already paints (backgroundColor + prefers-color-scheme) in
        // the right theme. Keep open windows' paint-behind color in sync when
        // the effective theme changes later (setting switched, or the OS
        // flips while in "auto").
        applyThemeMode(this.globalState.get("ui.themeMode"));
        nativeTheme.on("updated", () => {
            const backgroundColor = getWindowBackgroundColor();
            for (const window of this.windowManager.getWindows()) {
                if (window.isClosed()) {
                    continue;
                }
                try {
                    window.win.setBackgroundColor(backgroundColor);
                } catch (error) {
                    this.logger.debug(`[Theme] Failed to update a window background: ${String(error)}`);
                }
            }
        });

        // Retrieve app info
        this.appInfo = await this.constructAppInfo();
        this.configurePlatformAppIcon();

        this.initialized = true;
        this.logger.info("App initialization completed");

        this.emit(BaseApp.Events.Ready);
    }

    private failBootstrap(error: unknown): void {
        const normalized = error instanceof Error ? error : new Error(String(error));
        this.readyError = normalized;
        this.emit(BaseApp.Events.ReadyFailed, normalized);
        this.crash(normalized);
    }

    /**
     * Connect to the development reload server. Failures are never fatal:
     * a missing dev server only disables auto-reload.
     *
     * The port comes from --dev-reload-port, which dev-electron.js passes from its
     * own DEV_RELOAD_PORT. Hardcoding 5588 here did two bad things to a worktree
     * session on NLS_DEV_RELOAD_PORT: its own reload never arrived, and — with the
     * main checkout also running — it latched onto *that* session's socket and
     * reloaded its windows on the other tree's rebuilds.
     */
    private async setupDevReloadSocket(): Promise<void> {
        const { port, error } = this.commandLine.devReload;
        if (error) {
            this.logger.warn(`[Dev] ${error}. Falling back to port ${port}.`);
        }

        try {
            const { WebSocket } = await import("ws");
            const ws = new WebSocket(`ws://localhost:${port}`);
            ws.onerror = (event) => {
                this.logger.warn(`[Dev] Reload server on port ${port} not reachable; auto-reload disabled.`, event.message);
            };
            ws.onmessage = (event) => {
                void this.handleDevReload(this.parseDevReloadTarget(event.data));
            };
        } catch (error) {
            this.logger.warn("[Dev] Failed to set up reload socket:", error);
        }
    }

    /**
     * Start the dev-only debug HTTP server (127.0.0.1). It exposes the app's
     * Console service and every window's DevTools console feed so tooling can
     * pull Studio's logs without a hand-rolled CDP session. Never fatal: a
     * failure here only disables the convenience surface.
     */
    private startDebugServer(): void {
        try {
            this.debugServer = new StudioDebugServer(this);
            this.debugServer.start();
            this.electronApp.on("before-quit", () => this.debugServer?.stop());
        } catch (error) {
            this.logger.warn("[Debug] Failed to start debug server:", error);
        }
    }

    /**
     * Apply one dev reload broadcast.
     *
     * `builtin-plugins` is the rebuild of `dist/builtin-plugins`. Reloading the
     * windows alone would show the same code again: the packages the renderer
     * loads are the copies the main process synced into userData at start-up, so
     * the sync has to run again *before* the reload, or a dev edit to a built-in
     * plugin would only appear after restarting Studio.
     */
    private async handleDevReload(target: DevReloadTarget): Promise<void> {
        if (target === "builtin-plugins") {
            try {
                await this.pluginManager.refreshBuiltInPlugins();
            } catch (error) {
                this.logger.warn("[Dev] Failed to re-sync built-in plugins:", error);
            }
        }

        const workspaceOnly = target !== "all";
        this.windowManager.getWindows().forEach((w) => {
            if (w.isClosed()) {
                return;
            }
            if (workspaceOnly && w.getWindowType() !== WindowAppType.Workspace) {
                return;
            }
            // Avoid interrupting an in-flight navigation which causes ERR_ABORTED
            try {
                const wc = w.getWebContents();
                if (!wc.isLoadingMainFrame()) {
                    w.reload();
                }
            } catch (_e) {
                // Window might be destroyed; ignore
            }
        });
    }

    private parseDevReloadTarget(data: unknown): DevReloadTarget {
        const text = typeof data === "string"
            ? data
            : Buffer.isBuffer(data)
              ? data.toString("utf-8")
              : "";
        if (!text || text === "reload") {
            return "all";
        }

        try {
            const parsed = JSON.parse(text) as { target?: unknown };
            return parsed.target === "workspace" || parsed.target === "builtin-plugins"
                ? parsed.target
                : "all";
        } catch {
            return "all";
        }
    }

    private async constructAppInfo(): Promise<AppInfo> {
        // Studio's own package.json, which a packaged build keeps inside app.asar - so it is read with
        // the patched `fs`, the one module that reaches inside the archive. `Fs` deliberately does not
        // (see unpatchedFs.ts), and reading this through it stops a packaged Studio before any window.
        let pkg: { version: string };
        try {
            pkg = JSON.parse(await fs.promises.readFile(path.resolve(this.getAppPath(), "package.json"), "utf-8"));
        } catch (error) {
            throw new Error(`Failed to load app info: ${error instanceof Error ? error.message : String(error)}`);
        }

        return {
            version: pkg.version,
            experimental: this.getExperimentalState(),
        };
    }

    private configurePlatformAppIcon(): void {
        const dockIconPath = this.getDockIconPath();
        if (!dockIconPath) {
            return;
        }

        this.electronApp.dock?.setIcon(dockIconPath);
    }

    private resolveExistingResource(...filenames: string[]): string | null {
        for (const filename of filenames) {
            const resourcePath = this.resolveResource(filename);
            if (fs.existsSync(resourcePath)) {
                return resourcePath;
            }
        }

        this.logger.warn(`[App] No matching icon resource found for: ${filenames.join(", ")}`);
        return null;
    }

    private emit<K extends StringKeyOf<AppEvents>>(event: K, ...args: AppEvents[K]): void {
        this.events.emit(event, ...args as any);
    }
}
