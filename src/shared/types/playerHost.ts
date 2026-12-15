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
    data?: unknown;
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

export type PlayerSaveOperation = {
    operationId: string;
    phase: "INTENT" | "WRITING" | "VERIFIED" | "PREPARED" | "UNKNOWN" | "SWITCHED" | "SYNCED"
        | "CHECKED" | "COMPLETE" | "RETAINED" | "ABORTED";
    current: "matches" | "absent" | "changed" | "unknown";
    refusal?: string;
};

/** Admission and finality only. First-write evidence stays in PlayerSaveOperation. */
export type PlayerSaveWriteStatus = {
    operationId: string;
    state: "unseen" | "pending" | "ended" | "closed";
};

/** A successful close must account for the ID, even when the write is still pending. */
export type PlayerKnownWriteStatus = {
    operationId: string;
    state: Exclude<PlayerSaveWriteStatus["state"], "unseen">;
};

/** An unacknowledged write in the calling game's installation. */
export type PlayerPendingWrite = PlayerKnownWriteStatus & {
    kind: "slot" | "persistence";
    /** Normalized slot ID or exact persistence key. */
    target: string;
};

export type PlayerSaveWriteInput = {
    operationId?: string;
    id: string;
    savedGame: unknown;
    capture?: string;
    metadata?: unknown;
    compatibility?: SaveCompatibilityStamp;
    playtimeSeconds?: number;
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
    savesGetOperation: "saves.getOperation",
    savesGetWriteStatus: "saves.getWriteStatus",
    savesCloseOperation: "saves.closeOperation",
    savesListPendingWrites: "saves.listPendingWrites",
    savesAcknowledgeWrite: "saves.acknowledgeWrite",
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

/** The methods used by the mirrored Player save client. */
export type PlayerHostMethodMap = {
    "saves.read": { params: { id: string }; result: PlayerSaveRecord | null };
    "saves.getOperation": { params: { operationId: string }; result: PlayerSaveOperation | null };
    "saves.getWriteStatus": { params: { operationId: string }; result: PlayerSaveWriteStatus };
    "saves.closeOperation": { params: { operationId: string }; result: PlayerKnownWriteStatus };
    "saves.listPendingWrites": { params: Record<string, never>; result: PlayerPendingWrite[] };
    "saves.acknowledgeWrite": { params: { operationId: string }; result: null };
    "saves.write": { params: PlayerSaveWriteInput; result: { written: true } };
    "persistence.getValue": { params: { key: string }; result: unknown };
    "persistence.setValue": { params: { key: string; value: unknown; operationId?: string }; result: null };
};

export type PlayerHostMethod = keyof PlayerHostMethodMap;
export type PlayerHostParams<M extends PlayerHostMethod> = PlayerHostMethodMap[M]["params"];
export type PlayerHostResult<M extends PlayerHostMethod> = PlayerHostMethodMap[M]["result"];
