import fs from "fs";
import { dialog, type WebFrameMain } from "electron";
import { AppEventToken } from "@shared/types/app";
import type { CommandLineRunEvent } from "@shared/types/commandLineRun";
import { Namespace } from "@shared/types/ipc";
import { IPCEventType } from "@shared/types/ipcEvents";
import { App } from "@/app/app";
import { WindowEventManager } from "./windowEvents";
import { WindowInstanceConfig, WindowInstance } from "./windowInstance";
import { WindowIPC } from "./windowIPC";
import { WindowProxy } from "./windowProxy";
import { WindowUserHandlers } from "./windowUserHandlers";
import { WindowProps, WindowAppType, WindowVisibilityStatus, WindowCloseResults, WindowControlPolicy, ChildWindowLifetime } from "@shared/types/window";
import { getWindowBackgroundColor } from "@/app/application/theme";
import { applyTrafficLightPositionForZoom, applyZoomFactorToWebContents, windowTypeUsesZoom } from "@/app/application/zoom";
import { ZOOM_PERCENT_DEFAULT, nextZoomPercent, normalizeZoomPercent, trafficLightPositionForZoom } from "@shared/constants/zoom";
import { decideWindowNavigation } from "./navigationGuard";
import { installScriptedFileDialogBridge } from "./fileDialog";
import { decideDetachedWindowOpen } from "./detachedWindowGuard";
import { describeWindowSubject } from "./windowCrash";
import { refuseUnattendedPrompt } from "./unattendedPrompt";
import { endCommandLineRunOnFailure, getCommandLineRunEnd } from "@/app/application/commandLineRunEnd";
import { isCrashLooping, recordCrash } from "@shared/utils/crashLoop";
import { getMainTranslator } from "@/app/application/i18n";

/**
 * Floor for a detached editor window. Small enough to park beside the workspace on one screen,
 * large enough that the editor inside it still has a canvas next to its side panels.
 */
const DETACHED_WINDOW_MIN_WIDTH = 640;
const DETACHED_WINDOW_MIN_HEIGHT = 420;

export interface WindowConfig<T extends WindowAppType> {
    windowType: T;
    isolated: boolean;
    autoFocus: boolean;
    preload: string | null;
    options?: Electron.BrowserWindowConstructorOptions;
    windowControlPolicy?: WindowControlPolicy;
    /**
     * Whether this window may interrupt with a native dialog when its page crashes or stops
     * answering. Defaults to true, which is every window somebody is looking at.
     *
     * False for a window opened to do a job with nobody at the screen. Both prompts are modal and
     * wait forever, so on a build agent one of them is not a question - it is the run hanging, with
     * a dialog on a screen no one will ever see. A crash destroys the window instead, which the
     * thing that opened it notices; a hang is left alone, because a long build genuinely does stop
     * answering and killing it would be worse than waiting.
     */
    failurePrompts?: boolean;
    /**
     * Whether this window was opened to do a job with nobody at the screen - `--build`, `--test`,
     * `--lint`. Defaults to false.
     *
     * The same fact `failurePrompts: false` answers for the crash and hang prompts, stated for
     * everything else that would ask somebody something: a file picker, a plugin's permission
     * prompt. Each of those waits for an answer, and in this window nobody will ever give one, so
     * {@link AppWindow.refuseUnattendedPrompt} ends the run instead of letting it wait.
     */
    unattended?: boolean;
}

export class AppWindow<T extends WindowAppType = any> extends WindowProxy {
    public static readonly DefaultConfig: WindowConfig<WindowAppType.Raw> = {
        windowType: WindowAppType.Raw,
        isolated: true,
        autoFocus: true,
        preload: null,
    }

    private props: WindowProps[T];
    /**
     * Windows opened from this one, and what each of them is to it. See {@link ChildWindowLifetime}
     * - the lifetime is the whole reason this is a map rather than the set it used to be.
     */
    private children: Map<AppWindow, ChildWindowLifetime> = new Map();
    private tokens: Map<AppWindow, AppEventToken> = new Map();
    private parent?: AppWindow;
    private closeResult?: WindowCloseResults[T];
    private closeResultResolver?: (result: WindowCloseResults[T]) => void;
    private config: WindowConfig<T>;
    private closeGuard?: (window: AppWindow<T>) => boolean;
    private closeGuardBypassed: boolean = false;
    /**
     * Popups this window detached part of itself into (see `detachedWindowGuard`), by their key.
     *
     * They are Chromium-owned child windows, not `AppWindow`s, so nothing else in the app iterates
     * over them - this map is what carries window-wide settings (zoom, traffic lights) across, and
     * what `controlDetachedWindow` resolves against, which is also the reason it is scoped to one
     * opener: a window can only drive the popups it opened. Chromium closes them with their opener,
     * hence no teardown here beyond forgetting the entry.
     */
    private detachedWindows: Map<string, Electron.BrowserWindow> = new Map();

    /** When this window's page process died, newest last. Only the last minute is kept. */
    private crashHistory: number[] = [];
    /** True while a hang question is on screen, so `unresponsive` cannot stack a second one. */
    private hangPromptOpen: boolean = false;
    /** True between asking for a reload and the page process it replaces going away. */
    private expectedProcessSwap: boolean = false;

    constructor(app: App, config: WindowConfig<T>, props: WindowProps[T]) {
        const windowConfig: WindowConfig<T> = {
            ...AppWindow.DefaultConfig,
            ...config,
            options: {
                // Paint-behind color for every Studio window, resolved from the
                // current theme at creation time (kept live afterwards by the
                // nativeTheme listener in baseApp).
                backgroundColor: getWindowBackgroundColor(),
                ...config.options,
            },
        } as WindowConfig<T>;

        const instance = new WindowInstance(windowConfig);
        const ipc = new WindowIPC(Namespace.NarraLeafStudio);
        const events = new WindowEventManager();
        const userHandlers = new WindowUserHandlers(app.logger);

        super(app, instance, ipc, events, userHandlers);
        this.props = props;
        this.config = windowConfig;

        this.initialize(app);
    }

    // Window Event Handling
    public onClose(fn: () => void) {
        return this.getEvents().onClose(fn);
    }

    public onEvent<Request, Response>(event: string, fn: (payload: Request) => Promise<Response> | Response) {
        return this.getEvents().onEvent(event, fn);
    }

    // Web Content State Operations
    public isFullScreen(): boolean {
        return this.getBrowserWindow().isFullScreen();
    }

    public enterFullScreen(): void {
        this.getBrowserWindow().setFullScreen(true);
    }

    public exitFullScreen(): void {
        this.getBrowserWindow().setFullScreen(false);
    }

    public reload(): void {
        this.getBrowserWindow().reload();
    }

    // Developer Tools
    public toggleDevTools(): void {
        const webContents = this.getWebContents();
        if (webContents.isDevToolsOpened()) {
            webContents.closeDevTools();
        } else {
            webContents.openDevTools();
        }
    }

    // Window State Operations
    public setIcon(icon: string): void {
        if (process.platform === "darwin") {
            return;
        }

        if (!fs.existsSync(icon)) {
            this.app.logger.warn(`[Window] Icon file not found: ${icon}`);
            return;
        }

        this.getBrowserWindow().setIcon(icon);
    }

    public async show(): Promise<void> {
        return this.getBrowserWindow().show();
    }

    public async loadURL(url: string): Promise<void> {
        return this.getBrowserWindow().loadURL(url);
    }

    public async loadFile(file: string): Promise<void> {
        return this.getBrowserWindow().loadFile(file);
    }

    public setTitle(title: string): void {
        this.getBrowserWindow().setTitle(title);
    }

    public getTitle(): string {
        return this.getBrowserWindow().getTitle();
    }

    public close(): void {
        this.getBrowserWindow().close();
    }

    /**
     * Intercept close requests for this window, whichever way they arrive: the native
     * traffic lights/close box, the renderer's title bar controls, or close() from main.
     *
     * Returning true swallows the close; the guard then owns the window's lifetime and must
     * call forceClose() once it is done. Returning false lets the close proceed. The guard is
     * skipped while the app is quitting, so it can never cancel a quit.
     */
    public setCloseGuard(guard: (window: AppWindow<T>) => boolean): void {
        this.closeGuard = guard;
    }

    /**
     * Close the window, ignoring any close guard. Safe to call after async work: the window may
     * already be gone by then (app quit, crash), in which case this does nothing.
     */
    public forceClose(): void {
        if (this.isClosed()) {
            return;
        }
        this.closeGuardBypassed = true;
        this.close();
    }

    public closeWith(result: WindowCloseResults[T]): void {
        this.closeResult = result;
        this.close();
    }

    public setCloseResultResolver(resolver: (result: WindowCloseResults[T]) => void): void {
        this.closeResultResolver = resolver;
    }

    public getCloseResult(): WindowCloseResults[T] | undefined {
        return this.closeResult;
    }

    public isClosed(): boolean {
        return this.getBrowserWindow().isDestroyed();
    }

    public getWindowType(): WindowAppType {
        return this.getConfig().windowType;
    }

    public onKeyUp(key: KeyboardEvent["key"], fn: (event: Electron.Event, input: Electron.Input) => void): AppEventToken {
        const handler = (event: Electron.Event, input: Electron.Input) => {
            if (input.type === "keyUp" && input.key === key) {
                fn(event, input);
            }
        };

        this.getWebContents().on("before-input-event", handler);
        return {
            cancel: () => {
                this.getWebContents().removeListener("before-input-event", handler);
            }
        };
    }

    public getProps(): WindowProps[T] {
        return this.props;
    }

    /**
     * Change what this window was opened with, for the next load of it.
     *
     * Only meaningful immediately before {@link reload}: props are read once, by the renderer that
     * is starting up, so writing them without reloading changes nothing anybody will look at. The
     * one caller is the recovery-mode switch, which is a reload by definition - it exists to throw
     * away a renderer whose in-memory state cannot be trusted and come back with a different
     * startup path.
     */
    public setProps(props: WindowProps[T]): void {
        this.props = props;
    }

    public minimize(): void {
        this.getBrowserWindow().minimize();
    }

    public maximize(): void {
        this.getBrowserWindow().maximize();
    }

    public unmaximize(): void {
        this.getBrowserWindow().unmaximize();
    }

    public focus(): void {
        this.getBrowserWindow().focus();
    }

    public getControl(): WindowVisibilityStatus {
        if (this.getBrowserWindow().isMinimized()) {
            return "minimized";
        } else if (this.getBrowserWindow().isMaximized()) {
            return "maximized";
        } else {
            return "normal";
        }
    }

    public announceReady(): void {
        this.getEvents().emit("ready", this);
    }

    public onReady(fn: () => void): AppEventToken {
        return this.getEvents().onReady(fn);
    }

    /**
     * Workspace load outcome, reported by the renderer once its project preflight settles
     * (see `workspace.reportLoadResult`). Replace-style launches wait on this instead of
     * `onReady`: a window can be "ready" showing the not-a-project error screen, and closing
     * the opener then would trade a working workspace for a dead end.
     */
    private loadResult: boolean | null = null;
    private loadResultCallbacks: Array<(ok: boolean) => void> = [];

    /**
     * The most recent report, rather than the latched first one.
     *
     * The two differ because the error screen offers a retry, which re-runs the whole startup in
     * this same window: a workspace that failed once and then opened reports `false` and later
     * `true`, and only the first of those is the answer a replace-style launch was waiting for.
     * Anything asking "is there a workspace in this window right now" wants the last.
     */
    private workspaceIsUp = false;
    private teamManaged = false;

    public reportLoadResult(ok: boolean): void {
        this.workspaceIsUp = ok;
        if (this.loadResult !== null) {
            return; // First report wins; the preflight settles exactly once.
        }
        this.loadResult = ok;
        const callbacks = this.loadResultCallbacks;
        this.loadResultCallbacks = [];
        for (const callback of callbacks) {
            callback(ok);
        }
    }

    /**
     * Whether this window currently holds a workspace that came up.
     *
     * False for all three ways it can be otherwise: a startup still running, a startup blocked
     * (see `shouldCheckpointOnClose`), and a preflight that failed. True again after a retry that
     * succeeded, which is what makes this different from {@link onLoadResult}'s latched answer.
     */
    public hasLoadedWorkspace(): boolean {
        return this.workspaceIsUp;
    }

    /**
     * Whether this workspace's project is a team project whose history is its server's saved
     * versions. Learnt from the workspace's answer to each pending-save flush, which every close
     * path asks before it decides on a checkpoint (`shouldCheckpointOnClose`).
     */
    public isTeamManaged(): boolean {
        return this.teamManaged;
    }

    public setTeamManaged(managed: boolean): void {
        this.teamManaged = managed;
    }

    /**
     * Invoke `fn` with the load outcome - immediately if already reported. Cancelling the token
     * drops a callback still waiting, for a caller that stopped caring (it timed out, say).
     */
    public onLoadResult(fn: (ok: boolean) => void): AppEventToken {
        if (this.loadResult !== null) {
            fn(this.loadResult);
            return { cancel: () => undefined };
        }
        this.loadResultCallbacks.push(fn);
        return {
            cancel: () => {
                this.loadResultCallbacks = this.loadResultCallbacks.filter(callback => callback !== fn);
            },
        };
    }

    /**
     * Subscribers to this window's command-line run, if it was opened to do one.
     *
     * A plain list rather than the window's event manager, because a command-line run is not a
     * window event: exactly one run owns this window, the run subscribes before the page loads, and
     * nothing else in Studio has any business hearing about it.
     */
    private commandLineRunListeners: Array<(event: CommandLineRunEvent) => void> = [];

    /**
     * Whether this window has nobody at the screen. See {@link WindowConfig.unattended}.
     *
     * Also true for every window of a process that is a command-line run, whatever it was built
     * with: that process has nobody at any of its screens, and a window that forgot to say so -
     * the launcher a run opens its project from, anything a later change adds - must not be the one
     * that puts a prompt up.
     */
    public isUnattended(): boolean {
        return this.config.unattended === true || getCommandLineRunEnd() !== null;
    }

    /**
     * End the command-line run this window belongs to, on `message`, as an `environment` refusal:
     * exit 4, the message on the run's log and in its report.
     *
     * Through the window's own run when it is running one - the workspace a run opened, which is
     * where the run is listening - and through the process's ending otherwise: the launcher a run
     * opens its project from is part of the run too, and has nobody listening to it.
     */
    public endUnattendedRun(message: string): void {
        if (this.commandLineRunListeners.length > 0) {
            this.reportCommandLineRunEvent({ kind: "finished", ok: false, refusal: "environment", error: message });
            return;
        }
        endCommandLineRunOnFailure(message);
    }

    /**
     * Refuse to ask anybody anything from a window nobody is looking at, and end its run for it.
     *
     * Called by everything that would otherwise put a question in front of a person and wait: the
     * file pickers (`fileDialog.ts`) and the plugin permission prompt. Does nothing in an ordinary
     * window; throws in an unattended one. See `unattendedPrompt.ts` for why the run ends too.
     *
     * `what` is the sentence's subject - who asked, and for what - so the operator reading the log
     * learns which plugin or which step to look at.
     */
    public refuseUnattendedPrompt(what: string): void {
        refuseUnattendedPrompt(this, what, message => this.getApp().logger.warn(`[Window] ${message}`));
    }

    /**
     * What the page said about its run before the run was listening.
     *
     * The run subscribes once the window's page has loaded, and the page starts its own work as it
     * loads - so a page that fails at once (a project it cannot read) can say why a moment before
     * anybody hears it. Kept and handed over on subscription, rather than lost and replaced by the
     * run's own "could not open this project" and nothing more.
     */
    private pendingCommandLineRunEvents: CommandLineRunEvent[] = [];

    /** The renderer's half of a headless run; see `WorkspaceCommandLineRunHandler`. */
    public reportCommandLineRunEvent(event: CommandLineRunEvent): void {
        if (this.commandLineRunListeners.length === 0) {
            // Kept only for a window that was opened to do a run, which is the only one anybody will
            // subscribe to - and only so many, since what matters is the first few things it said.
            const opensRun = Boolean((this.props as { commandLineRun?: unknown } | undefined)?.commandLineRun);
            if (opensRun && this.pendingCommandLineRunEvents.length < 100) {
                this.pendingCommandLineRunEvents.push(event);
            }
            return;
        }
        for (const listener of [...this.commandLineRunListeners]) {
            listener(event);
        }
    }

    public onCommandLineRunEvent(fn: (event: CommandLineRunEvent) => void): AppEventToken {
        this.commandLineRunListeners.push(fn);
        const pending = this.pendingCommandLineRunEvents;
        this.pendingCommandLineRunEvents = [];
        for (const event of pending) {
            fn(event);
        }
        return {
            cancel: () => {
                this.commandLineRunListeners = this.commandLineRunListeners.filter(listener => listener !== fn);
            },
        };
    }

    public showWhenReady(): AppEventToken {
        return this.getEvents().onReady(() => {
            this.show();
        });
    }

    /**
     * Record that `child` was opened from this window.
     *
     * `lifetime` decides what happens to it when this window goes away, and defaults to
     * `"dependent"` because that is what the prompts - which were the only callers when this was
     * written - need. Anything the author is filling in rather than answering must say
     * `"independent"`, or it is destroyed by a window closing for reasons of its own.
     */
    public addChild(child: AppWindow, lifetime: ChildWindowLifetime = "dependent"): void {
        if (this.children.has(child)) {
            return;
        }
        this.children.set(child, lifetime);
        child.parent = this;

        const token = child.getEvents().onEvent("closed", () => {
            this.removeChild(child);
        });
        this.tokens.set(child, token);
    }

    public removeChild(child: AppWindow): void {
        this.children.delete(child);
        child.parent = undefined;

        const token = this.tokens.get(child);
        if (token) {
            token.cancel();
            this.tokens.delete(child);
        }
    }
    
    public getConfig(): WindowConfig<T> {
        return this.config;
    }

    private initialize(_app: App): void {
        this.app.windowManager.registerWindow(this);

        this.prepareEvents();
    }

    /**
     * Drive one of this window's detached popups, and report where it ended up.
     *
     * Keyed rather than implicit because the renderer drawing that popup's buttons is THIS
     * window's - see `appDetachedWindowControl`. Returns null for a key this window did not open,
     * which is both the "window already gone" case and the refusal of a key belonging to someone
     * else.
     */
    public controlDetachedWindow(
        key: string,
        control: "status" | "minimize" | "toggleMaximize" | "close",
    ): WindowVisibilityStatus | null {
        const detached = this.detachedWindows.get(key);
        if (!detached || detached.isDestroyed()) {
            return null;
        }

        switch (control) {
            case "minimize":
                detached.minimize();
                break;
            case "toggleMaximize":
                if (detached.isMaximized()) {
                    detached.unmaximize();
                } else {
                    detached.maximize();
                }
                break;
            case "close":
                detached.close();
                // Reporting the state of a window that is on its way out would be a lie either
                // way; the renderer only uses this to draw a button it is about to unmount.
                return "normal";
            case "status":
                break;
        }

        return detachedWindowStatus(detached);
    }

    /** Re-read `ui.zoomPercent` and apply it. No-op for windows that don't zoom. */
    public applyStoredZoom(): void {
        if (!windowTypeUsesZoom(this.getWindowType())) {
            return;
        }
        const percent = this.getApp().globalState.get("ui.zoomPercent");
        try {
            applyZoomFactorToWebContents(this.getWebContents(), percent);
            // A detached editor is the same interface at a different zoom otherwise: zoom is a
            // per-webContents property and the popup has its own, which no broadcast reaches.
            for (const detached of this.detachedWindows.values()) {
                if (detached.isDestroyed()) {
                    continue;
                }
                applyZoomFactorToWebContents(detached.webContents, percent);
                // Frameless like its opener, and wearing the editor's own title row: the OS-drawn
                // buttons have to be re-centred in a bar that just changed height.
                applyTrafficLightPositionForZoom(detached, WindowControlPolicy.Standard, percent);
            }
            // The traffic lights are drawn by macOS and ignore the zoom, so the CSS
            // titlebar would otherwise grow or shrink out from under them.
            if (this.getConfig().options?.frame === false) {
                applyTrafficLightPositionForZoom(
                    this.getBrowserWindow(),
                    this.getConfig().windowControlPolicy ?? WindowControlPolicy.Standard,
                    percent,
                );
            }
        } catch (error) {
            this.getApp().logger.debug(`[Zoom] Failed to apply zoom to ${this.getWindowType()}: ${String(error)}`);
        }
    }

    /**
     * Keep the window on the stored zoom, and let Cmd/Ctrl +/-/0 change it.
     *
     * The shortcuts write the setting rather than touching this webContents, so
     * one keystroke re-zooms every open window through the same broadcast the
     * Settings window uses. They are wired here (not in the macOS menu) because
     * `buildMenuTemplate` returns an empty menu off darwin, which would leave
     * Windows and Linux without any way to zoom.
     */
    private prepareZoom(webContents: Electron.WebContents): void {
        if (!windowTypeUsesZoom(this.getWindowType())) {
            return;
        }

        // Electron drops the zoom factor on every navigation, so re-apply on load
        // rather than once at construction.
        webContents.on("did-finish-load", () => this.applyStoredZoom());

        webContents.on("before-input-event", (event, input) => {
            if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) {
                return;
            }

            const current = this.getApp().globalState.get("ui.zoomPercent");
            let next: number | null = null;
            // "=" and "+" share a key; the numpad reports "Add"/"Subtract".
            if (input.key === "=" || input.key === "+" || input.key === "Add") {
                next = nextZoomPercent(current, 1);
            } else if (input.key === "-" || input.key === "_" || input.key === "Subtract") {
                next = nextZoomPercent(current, -1);
            } else if (input.key === "0") {
                next = ZOOM_PERCENT_DEFAULT;
            }

            if (next === null) {
                return;
            }

            event.preventDefault();
            if (next === normalizeZoomPercent(current)) {
                return;
            }
            this.getApp().setGlobalStateAndBroadcast("ui.zoomPercent", next);
        });
    }

    /**
     * Cut every independent child loose, so this window closing does not take it with it.
     *
     * Both halves matter and they are separate mechanisms. `setParentWindow(null)` is Chromium's:
     * a window constructed with `parent` is destroyed with its parent no matter what Studio thinks,
     * and this is the only way to say otherwise. Dropping it from `children` is Studio's, and it is
     * what keeps the `closed` handler below from destroying it a moment later.
     *
     * Must run while this window still exists, hence the call from `close` - by `closed` Chromium
     * has already taken its children down. Repeated from `closed` anyway, for the windows that were
     * `destroy()`ed and so never emitted `close` at all.
     */
    private releaseIndependentChildren(): void {
        for (const [child, lifetime] of [...this.children]) {
            if (lifetime !== "independent") {
                continue;
            }
            try {
                if (!child.isClosed()) {
                    child.getBrowserWindow().setParentWindow(null);
                }
            } catch (error) {
                this.getApp().logger.warn(`[Window] Could not detach a child window: ${String(error)}`);
            }
            this.removeChild(child);
        }
    }

    /**
     * Hand the close result to whoever is waiting for it, once.
     *
     * Called from `closed` as well as from `close` because a window can end without ever emitting
     * `close` - `destroy()` skips straight to `closed`, which is how a wizard taken down with its
     * parent used to leave the IPC request that opened it pending for the rest of the session.
     */
    private resolveCloseResult(): void {
        if (!this.closeResultResolver) {
            return;
        }
        const resolve = this.closeResultResolver;
        this.closeResultResolver = undefined;
        // `closeResult` is undefined when the window ended without reporting one, which every
        // caller already reads as "cancelled".
        resolve(this.closeResult ?? null as WindowCloseResults[T]);
    }

    private prepareEvents(): void {
        const win = this.getInstance().getBrowserWindow();
        const webContents = win.webContents;

        this.prepareZoom(webContents);

        // The title main gives the window (in the interface language, see `App.windowTitle`) is the
        // one it keeps. Left to the default, Chromium replaced it with the page's build-time
        // `<title>` the moment the page loaded - "NarraLeaf - launcher" in the Dock and the Window
        // menu, whatever language Studio was set to. Popups opened from this window are separate
        // windows with their own default, so a detached editor still takes its document's title.
        win.on("page-title-updated", event => event.preventDefault());

        // The title bar reserves space for the macOS traffic lights, which the OS hides in
        // fullscreen - so the renderer has to know when that happens to reclaim the gap. Pushed
        // rather than polled because Electron's matchMedia change events are unreliable.
        const forwardFullscreen = (isFullscreen: boolean) => () => {
            if (!this.isClosed() && !this.isDestroyed()) {
                this.sendIpcEvent(IPCEventType.appWindowFullscreenChanged, { isFullscreen });
            }
        };
        win.on("enter-full-screen", forwardFullscreen(true));
        win.on("leave-full-screen", forwardFullscreen(false));

        win.on("close", (event) => {
            if (this.closeGuard && !this.closeGuardBypassed && !this.getApp().isQuitting()) {
                if (this.closeGuard(this)) {
                    event.preventDefault();
                    return;
                }
            }

            // While both windows still exist, which is the only moment `setParentWindow` can be
            // called: past this the children Chromium owns are already gone. See
            // `releaseIndependentChildren`.
            this.releaseIndependentChildren();

            this.getEvents().emit("close", this);
            this.resolveCloseResult();

            // Off every list now, but still reachable for the few channels that land a page's last
            // writes: its `beforeunload` and `unload` handlers have not run yet. `closed` below
            // forgets it for good.
            this.getApp().windowManager.unregisterClosingWindow(this);
        });

        win.on("closed", () => {
            // A window that was `destroy()`ed rather than closed never ran the handler above, nor
            // did one whose page called `window.close()`, so both of these have to be repeated
            // here. Both are idempotent. `emitClosed` repeats the `close` event for the same reason.
            this.releaseIndependentChildren();
            this.resolveCloseResult();

            this.children.forEach((lifetime, child) => {
                if (lifetime === "dependent") {
                    child.getBrowserWindow().destroy();
                }
            });

            this.getEvents().emitClosed(this);
            this.getApp().windowManager.emitWindowClosed(this);
            this.getApp().windowManager.unregisterWindow(this);
        });

        webContents.on("will-frame-navigate", (event) => {
            const decision = decideWindowNavigation({
                url: event.url,
                currentUrl: webContents.getURL() || undefined,
                isMainFrame: event.isMainFrame,
                windowType: this.getWindowType(),
                appEntryPath: this.getApp().getAppEntry(this.getWindowType()),
                pluginFrame: { initiatedByMainFrame: isSameFrame(event.initiator, webContents.mainFrame) },
            });
            if (decision.allowed) {
                return;
            }

            event.preventDefault();
            this.getApp().logger.warn(`[Window] Blocked navigation for ${this.getWindowType()}: ${event.url} (${decision.reason})`);
        });

        webContents.setWindowOpenHandler((details) => {
            const decision = decideDetachedWindowOpen({
                url: details.url,
                frameName: details.frameName,
                windowType: this.getWindowType(),
            });
            if (!decision.allowed) {
                this.getApp().logger.warn(
                    `[Window] Blocked new window for ${this.getWindowType()}: ${details.url} (${decision.reason})`,
                );
                return { action: "deny" };
            }

            return {
                action: "allow",
                // Frameless, like every other Studio window: the detached editor's own title row
                // is the title bar (it carries `titlebar-drag`, reserves the traffic lights their
                // space, and draws the buttons where the OS draws none). The buttons it draws
                // cannot use the ordinary window-control IPC - a popup sends IPC through its
                // opener, so "close this window" would close the workspace - hence
                // `appDetachedWindowControl`, which names the window it means.
                overrideBrowserWindowOptions: {
                    frame: false,
                    ...(process.platform === "darwin"
                        ? {
                            titleBarStyle: "hidden" as const,
                            trafficLightPosition: trafficLightPositionForZoom(
                                this.getApp().globalState.get("ui.zoomPercent"),
                            ),
                        }
                        : {}),
                    backgroundColor: getWindowBackgroundColor(),
                    minWidth: DETACHED_WINDOW_MIN_WIDTH,
                    minHeight: DETACHED_WINDOW_MIN_HEIGHT,
                },
                // Left at the default (false): the popup is a view onto the opener's React tree,
                // so outliving the opener would leave a window whose contents can never update.
                outlivesOpener: false,
            };
        });

        webContents.on("did-create-window", (child, details) => {
            const decision = decideDetachedWindowOpen({
                url: details.url,
                frameName: details.frameName,
                windowType: this.getWindowType(),
            });
            if (!decision.allowed) {
                // Unreachable through the handler above, which is the only way a window gets made;
                // an unkeyed child would be one nothing can address, so refuse rather than keep it.
                this.getApp().logger.error(`[Window] Detached window arrived unkeyed: ${details.frameName}`);
                child.destroy();
                return;
            }

            this.getApp().logger.info(`[Window] Detached window opened from ${this.getWindowType()}: ${details.frameName}`);
            // Held as its own reference: `closed` fires after the BrowserWindow is destroyed, and
            // reading `child.webContents` from there throws "Object has been destroyed" - out of a
            // native event handler, which takes the whole main process down with it.
            const contents = child.webContents;
            this.detachedWindows.set(decision.key, child);
            child.on("closed", () => {
                if (this.detachedWindows.get(decision.key) === child) {
                    this.detachedWindows.delete(decision.key);
                }
            });

            // Same restrictions the parent lives under. A blank popup has no URL to navigate from,
            // but it does have a renderer that could be talked into acquiring one.
            //
            // Not the ones a workspace window is given for its plugins' frames, though (`confine`,
            // `guardPluginFrames`, `holdBackWebRtc`, `watchFrameInput`, and the focus rule its
            // preferences carry): no plugin's view can be drawn in this window, which is refused
            // in the page (`FramedPluginView`). The two go together - see
            // `detachedWindowGates.test.ts` before changing either.
            contents.setWindowOpenHandler(() => ({ action: "deny" }));
            contents.on("will-navigate", (event) => event.preventDefault());
            contents.on("will-attach-webview", (event) => event.preventDefault());

            this.applyStoredZoom();
        });

        webContents.on("will-attach-webview", (event, _webPreferences, params) => {
            event.preventDefault();
            this.getApp().logger.warn(`[Window] Blocked webview attachment for ${this.getWindowType()}: ${params.src ?? ""}`);
        });

        // A hung window and a busy one look identical from the outside; the log is the only place
        // the difference is recorded, and "it froze for 40 seconds and came back" is exactly the
        // report that is impossible to act on without a timestamp.
        win.on("unresponsive", () => {
            this.getApp().logger.warn(`[Window] The ${this.getWindowType()} window stopped responding`);
            void this.offerReloadForHang();
        });
        win.on("responsive", () => {
            this.getApp().logger.info(`[Window] The ${this.getWindowType()} window is responding again`);
            this.hangPromptOpen = false;
        });

        webContents.on("render-process-gone", (_event, details) => {
            if (!details.reason || details.reason === "clean-exit") {
                return;
            }
            // The window is about to be destroyed with no dialog and no trace. Say so somewhere
            // that outlives it - the emitted event below has no subscribers.
            this.getApp().logger.error(
                `[Crash] The ${this.getWindowType()} window's renderer exited: ${details.reason} `
                + `(exit code ${details.exitCode})`,
            );
            this.getEvents().emit("render-process-gone", this, details.reason, `Exit Code: ${details.exitCode}`);

            // A reload this process asked for discards the old page process, which arrives here
            // looking exactly like a crash. Asking about it would mean a dialog every time someone
            // answered the last one with "reload".
            if (this.expectedProcessSwap) {
                this.expectedProcessSwap = false;
                return;
            }
            void this.offerReloadForCrash(details.reason, details.exitCode);
        });

        webContents.on("did-finish-load", () => {
            this.expectedProcessSwap = false;
            // Experimental `scripted-file-dialog` only; a no-op in every other launch.
            installScriptedFileDialogBridge(this);
        });

        this.autoFocus();
    }

    /**
     * The page process died on its own: out of memory, a GPU fault, a kill from the system.
     *
     * This used to destroy the window on the spot. From the author's side that is a window that
     * vanishes: no message, nothing to click, and the project apparently closed itself. A reload
     * rebuilds the page from disk and is usually enough, so it is offered - except in a crash
     * loop, where a fourth reload only buys a fourth dialog.
     *
     * Not during a quit. Windows die as part of shutting down, and a modal question at that point
     * would hold the quit open on an answer nobody is there to give.
     */
    private async offerReloadForCrash(reason: string, exitCode: number): Promise<void> {
        const win = this.getBrowserWindow();
        if (this.isUnattended()) {
            // Nobody to ask, and nobody who will ever reload it. Said with the reason while the run
            // can still carry it - once the window is gone, all anybody would learn is that it went.
            this.endUnattendedRun(
                `The ${this.getWindowType()} window's page stopped (${reason}, exit code ${exitCode})`
                + " before the run reported a result.",
            );
            win.destroy();
            return;
        }
        if (this.getApp().isQuitting() || this.getConfig().failurePrompts === false) {
            win.destroy();
            return;
        }

        this.crashHistory = recordCrash(this.crashHistory, Date.now());
        const looping = isCrashLooping(this.crashHistory);
        const { t } = getMainTranslator(this.getApp());
        const subject = describeWindowSubject((this.getProps() as { projectPath?: string } | undefined)?.projectPath);
        const buttons = looping
            ? [t("crash.rendererGone.close")]
            : [t("crash.rendererGone.reload"), t("crash.rendererGone.close")];

        let choice = buttons.length - 1;
        try {
            const answer = await dialog.showMessageBox(win, {
                type: "error",
                title: t("crash.rendererGone.title"),
                message: subject
                    ? t("crash.rendererGone.messageProject", { project: subject })
                    : t("crash.rendererGone.message"),
                detail: looping
                    ? t("crash.rendererGone.detailRepeated", { reason })
                    : t("crash.rendererGone.detail", { reason }),
                buttons,
                defaultId: 0,
                cancelId: buttons.length - 1,
                noLink: true,
            });
            choice = answer.response;
        } catch (error) {
            // A dialog that cannot be shown must not leave a dead window on screen forever.
            this.getApp().logger.warn("[Crash] Could not ask about reloading the window:", error);
        }

        if (win.isDestroyed()) {
            return;
        }
        if (!looping && choice === 0) {
            this.getApp().logger.info(`[Crash] Reloading the ${this.getWindowType()} window after a renderer exit`);
            this.expectedProcessSwap = true;
            this.reload();
            return;
        }
        win.destroy();
    }

    /**
     * The window is still there but has not answered for some time.
     *
     * One question per hang: `unresponsive` fires again while the answer is still on screen, and a
     * stack of identical dialogs in front of a frozen window is worse than the freeze. The flag is
     * cleared by `responsive`, so a window that recovers and hangs again is asked about again.
     */
    private async offerReloadForHang(): Promise<void> {
        const win = this.getBrowserWindow();
        // Not in a window nobody is looking at. A long build genuinely stops answering, and killing it
        // would be worse than waiting; a run that is truly stuck is ended by its own deadline.
        if (this.hangPromptOpen || this.getApp().isQuitting() || this.getConfig().failurePrompts === false
            || this.isUnattended()) {
            return;
        }
        this.hangPromptOpen = true;

        try {
            const { t } = getMainTranslator(this.getApp());
            const subject = describeWindowSubject((this.getProps() as { projectPath?: string } | undefined)?.projectPath);
            const answer = await dialog.showMessageBox(win, {
                type: "warning",
                title: t("crash.unresponsive.title"),
                message: subject
                    ? t("crash.unresponsive.messageProject", { project: subject })
                    : t("crash.unresponsive.message"),
                detail: t("crash.unresponsive.detail"),
                buttons: [t("crash.unresponsive.wait"), t("crash.unresponsive.reload")],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            if (answer.response === 1 && !win.isDestroyed()) {
                this.getApp().logger.info(`[Crash] Reloading the ${this.getWindowType()} window after a hang`);
                // Navigation is decided in this process, not in the page, so it lands even though
                // the page is not answering. Chromium discards the hung process on the way, which
                // arrives here as a renderer that disappeared - hence the flag.
                this.expectedProcessSwap = true;
                this.reload();
            }
        } catch (error) {
            this.getApp().logger.warn("[Crash] Could not ask about reloading the hung window:", error);
        } finally {
            this.hangPromptOpen = false;
        }
    }

    private autoFocus(): void {
        if (this.getConfig().autoFocus) {
            this.getBrowserWindow().focus();
        }
    }

    // Getters
    public get win() {
        return this.getInstance().getBrowserWindow();
    }

    public get app(): App {
        return this.getApp();
    }
}

function detachedWindowStatus(window: Electron.BrowserWindow): WindowVisibilityStatus {
    if (window.isMinimized()) {
        return "minimized";
    }
    return window.isMaximized() ? "maximized" : "normal";
}

/**
 * Whether two frame handles name the same frame. Compared by what identifies a frame rather than
 * by object, so the answer does not depend on Electron handing back the same wrapper twice.
 */
function isSameFrame(a: WebFrameMain | null | undefined, b: WebFrameMain | null | undefined): boolean {
    return Boolean(a && b && a.processId === b.processId && a.routingId === b.routingId);
}
