import { BrowserWindow, WebPreferences } from "electron";
import { WindowControlPolicy } from "@shared/types/window";

const MACOS_TRAFFIC_LIGHT_POSITION: Electron.Point = { x: 14, y: 12 };

export interface WindowInstanceConfig {
    isolated: boolean;
    preload: string | null;
    options?: Electron.BrowserWindowConstructorOptions;
    windowControlPolicy?: WindowControlPolicy;
}

/**
 * How every Studio window's page is run.
 *
 * Three of these are what Electron does when nothing is said, and are said anyway. A window may
 * hold frames that are not Studio's - a plugin's - and what keeps the preload's bridge, and Node
 * with it, out of those frames is exactly these three: no preload in a frame inside the page, no
 * Node in the page, the renderer sandboxed. A default is a thing an upgrade can change without a
 * line of this repository changing with it.
 */
export function windowWebPreferences(config: Pick<WindowInstanceConfig, "isolated" | "preload">): WebPreferences {
    return {
        contextIsolation: config.isolated,
        preload: config.preload ?? undefined,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        // Studio checks spelling itself; Chromium's checker stays off (see chromiumSpellcheck.ts).
        spellcheck: false,
    };
}

export class WindowInstance {
    private browserWindow: BrowserWindow;

    constructor(config: WindowInstanceConfig) {
        const options = this.getWindowOptions(config);
        this.browserWindow = new BrowserWindow({
            ...options,
            // After the window's own options, and over anything they say about the page: how a
            // page is run is decided here and nowhere else.
            webPreferences: { ...options?.webPreferences, ...windowWebPreferences(config) },
        });
        this.applyNativeWindowControls(config, options);
    }

    public getBrowserWindow(): BrowserWindow {
        return this.browserWindow;
    }

    public getWebContents(): Electron.WebContents {
        if (this.browserWindow.isDestroyed()) {
            throw new Error("Browser window is destroyed. Tried to get web contents.");
        }
        return this.browserWindow.webContents;
    }

    private getWindowOptions(config: WindowInstanceConfig): Electron.BrowserWindowConstructorOptions | undefined {
        const options = config.options;
        if (process.platform !== "darwin" || options?.frame !== false || this.getWindowControlPolicy(config) === WindowControlPolicy.None) {
            return options;
        }

        return {
            ...options,
            titleBarStyle: options.titleBarStyle ?? "hidden",
            trafficLightPosition: options.trafficLightPosition ?? MACOS_TRAFFIC_LIGHT_POSITION,
        };
    }

    private applyNativeWindowControls(
        config: WindowInstanceConfig,
        options?: Electron.BrowserWindowConstructorOptions,
    ): void {
        if (process.platform !== "darwin" || options?.frame !== false) {
            return;
        }

        const visible = this.getWindowControlPolicy(config) !== WindowControlPolicy.None;
        this.browserWindow.setWindowButtonVisibility(visible);
        if (visible) {
            this.browserWindow.setWindowButtonPosition(options.trafficLightPosition ?? MACOS_TRAFFIC_LIGHT_POSITION);
        }
    }

    private getWindowControlPolicy(config: WindowInstanceConfig): WindowControlPolicy {
        return config.windowControlPolicy ?? WindowControlPolicy.Standard;
    }
}
