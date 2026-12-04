import type { SaveCompatibilityStamp } from "./saveCompatibility";

/**
 * The Host API a Player host injects into a game WebView.
 *
 * Mirrors `@narraleaf/player-protocol` 0.1 while that package is unpublished. Keep the two in step:
 * the protocol package is the contract; this file is what Studio's runtime build can import today.
 */

export const PLAYER_HOST_GLOBAL = "__NL_PLAYER_HOST__" as const;
export const PLAYER_HOST_API_VERSION = 1 as const;

export type PlayerHostErrorCode =
    | "unsupported"
    | "invalid_argument"
    | "not_found"
    | "conflict"
    | "denied"
    | "io_error"
    | "internal";

export type PlayerHostError = {
    code: PlayerHostErrorCode;
    message: string;
};

export type PlayerHostResponse<T> =
    | { ok: true; result: T }
    | { ok: false; error: PlayerHostError };

export type PlayerLaunchMode = "start" | "quickStart" | "continue";

export type PlayerLaunchOptions = {
    mode: PlayerLaunchMode;
    saveId?: string;
};

export type PlayerSaveHeader = {
    id: string;
    createdAt: string;
    updatedAt: string;
    compatibility?: SaveCompatibilityStamp;
    playtimeSeconds?: number;
    line?: string;
    speaker?: string;
};

export type PlayerSaveRecord = {
    version: 1;
    metadata: {
        id: string;
        type: "save";
        createdAt: string;
        updatedAt: string;
        capture?: string;
        compatibility?: SaveCompatibilityStamp;
        playtimeSeconds?: number;
        user?: unknown;
    };
    savedGame: unknown;
};

export type PlayerScreenshotResult = {
    outcome: "saved" | "failed" | "unsupported";
    path: string | null;
    error: string | null;
};

export interface PlayerHostBridge {
    readonly protocol: number;
    readonly capabilities: readonly string[];
    /** Present from the first frame; a host that needs a response to compute it must inject one. */
    readonly launchOptions?: PlayerLaunchOptions;
    request<T = unknown>(method: string, params?: unknown): Promise<PlayerHostResponse<T>>;
}

export const PLAYER_HOST_METHOD = {
    launchOptions: "launch.options",
    savesList: "saves.list",
    savesRead: "saves.read",
    savesWrite: "saves.write",
    savesDelete: "saves.delete",
    savesReadPreview: "saves.readPreview",
    persistenceGetAll: "persistence.getAll",
    persistenceGetValue: "persistence.getValue",
    persistenceSetValue: "persistence.setValue",
    persistenceRemoveValue: "persistence.removeValue",
    progressRead: "progress.read",
    progressWrite: "progress.write",
    windowGetFullscreen: "window.getFullscreen",
    windowSetFullscreen: "window.setFullscreen",
    windowGetScale: "window.getScale",
    windowSetScale: "window.setScale",
    appClose: "app.close",
    appRestart: "app.restart",
    logWrite: "log.write",
    screenshotSave: "screenshot.save",
} as const;
