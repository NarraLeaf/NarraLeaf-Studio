import { observeRuntimeMutation, runtimeSaveNotices } from "../runtimeSaveFailures";
import { createPlayerSaves } from "./playerSaves";
import {
    GAME_RUNTIME_BRIDGE_KEY,
    type GameRuntimePackV1,
    type GameRuntimePreloadBridge,
    type GameRuntimeSaveHeader,
    type GameRuntimeSaveRecord,
} from "@shared/types/gameRuntime";
import {
    PLAYER_HOST_GLOBAL,
    PLAYER_HOST_METHOD,
    type PlayerHostBridge,
    type PlayerHostResponse,
    type PlayerLaunchOptions,
    type PlayerSaveHeader,
    type PlayerSaveRecord,
    type PlayerScreenshotResult,
} from "@shared/types/playerHost";
import {
    resolveCoreExternalLink,
    resolvePluginExternalLinkAmong,
} from "@shared/types/blueprint/externalLink";
import { executeBlueprintNetworkFetch } from "@shared/utils/blueprintNetworkFetch";
import { SCREENSHOT_UNSUPPORTED_MESSAGE, type BlueprintScreenshotResult } from "@shared/types/blueprint/screenshot";
import { packNetworkAllowlist } from "@shared/types/networkAllowlist";
import { installBrowserGestureGuards } from "../web/browserGestures";
import { installHistoryGuard } from "../web/historyGuard";
import { createWindowFocusTracker } from "../web/windowFocus";
import type {
    GameProgressExportResult,
    GameProgressImportResult,
} from "@shared/types/gameProgress";

/**
 * Player runtime shell. Loaded before renderer.js instead of web.js, it installs the same
 * `window.__NLS_GAME_RUNTIME__` contract the desktop and web shells install, but backs saves,
 * persistence and window control with the Player host instead of IndexedDB and the browser.
 *
 * The host injects `window.__NL_PLAYER_HOST__` before this file runs. Everything here is ordinary
 * page code: assets are relative fetches from the package, and `player.js` is identical on all four
 * platforms - only the host changes.
 */

let loadedPack: GameRuntimePackV1 | null = null;
let packPromise: Promise<GameRuntimePackV1> | null = null;

const host = (window as unknown as Record<string, unknown>)[PLAYER_HOST_GLOBAL] as
    | PlayerHostBridge
    | undefined;
const hostCapabilities = new Set(host?.capabilities ?? []);

async function hostRequest<T>(method: string, params?: unknown): Promise<PlayerHostResponse<T>> {
    if (!host) {
        return {
            ok: false,
            error: { code: "unsupported", message: "This page was not opened by NarraLeaf Player" },
        };
    }
    return host.request<T>(method, params);
}

async function requireHost<T>(method: string, params?: unknown): Promise<T> {
    const response = await hostRequest<T>(method, params);
    if (!response.ok) {
        throw new Error(`Player host refused ${method}: ${response.error.message}`);
    }
    return response.result;
}

function readLaunchOptions(): PlayerLaunchOptions | undefined {
    return host?.launchOptions;
}

const launchOptions = readLaunchOptions();

const saves = createPlayerSaves(hostRequest, (level, message) => bridge.log(level, message), (entry, check) => {
    const kind = entry.method === "saves.write" ? "save" : "set";
    const store = runtimeSaveNotices(bridge);
    // A write can time out before pack loading starts. Preserve its live late-reply handler.
    const key = kind === "save" ? `slot:${entry.target.trim()}` : `state:${entry.target}`;
    if (store.snapshot().some(item => item.key === key && item.review)) return;
    const notice = store.begin(kind, entry.target);
    notice.feedback.offer(check);
    notice.finish(true);
});

function readPack(): Promise<GameRuntimePackV1> {
    packPromise ??= (async () => {
        const response = await fetch("./pack.json", { cache: "no-cache" });
        if (!response.ok) {
            throw new Error(`Failed to load pack.json (HTTP ${response.status})`);
        }
        const pack = await response.json() as GameRuntimePackV1;
        // Only mutations need to wait for receipt support and target recovery.
        void saves.initialize();
        loadedPack = pack;
        return pack;
    })();
    return packPromise;
}

function assetVersion(): string {
    const bundleId = String(loadedPack?.bundle?.bundleId ?? "").trim();
    return bundleId || loadedPack?.generatedAt || "0";
}

function encodeRelativePath(relativePath: string): string {
    return relativePath.split("/").map(segment => encodeURIComponent(segment)).join("/");
}

function assetUrl(assetId: string): string {
    const id = String(assetId ?? "");
    if (id.endsWith("/")) {
        const bundle = loadedPack?.assets.items[id.slice(0, -1)];
        if (bundle) {
            return `./${encodeRelativePath(bundle.relativePath)}?v=${encodeURIComponent(assetVersion())}`;
        }
    }
    const entry = loadedPack?.assets.items[id];
    if (!entry) {
        console.warn(`[GameRuntime] No manifest entry for asset "${id}"`);
        return `./assets/${encodeURIComponent(id)}?v=${encodeURIComponent(assetVersion())}`;
    }
    return `./${encodeRelativePath(entry.relativePath)}?v=${encodeURIComponent(assetVersion())}`;
}

function pluginEntryUrl(entryRelativePath: string): string {
    return `./${encodeRelativePath(entryRelativePath)}?v=${encodeURIComponent(assetVersion())}`;
}

const consoleSinks = {
    info: console.info.bind(console),
    warning: console.warn.bind(console),
    error: console.error.bind(console),
} as const;

const windowFocus = createWindowFocusTracker({
    read: () => document.visibilityState !== "hidden" && document.hasFocus(),
    subscribe: listener => {
        document.addEventListener("visibilitychange", listener);
        window.addEventListener("focus", listener);
        window.addEventListener("blur", listener);
        return () => {
            document.removeEventListener("visibilitychange", listener);
            window.removeEventListener("focus", listener);
            window.removeEventListener("blur", listener);
        };
    },
});

function toSaveHeader(header: PlayerSaveHeader): GameRuntimeSaveHeader {
    return header;
}

function toSaveRecord(record: PlayerSaveRecord | null): GameRuntimeSaveRecord | null {
    return record as GameRuntimeSaveRecord | null;
}

const bridge: GameRuntimePreloadBridge = {
    readPack,
    assetUrl,
    pluginEntryUrl,
    ...(launchOptions ? { launchOptions } : {}),
    log: (level, message) => {
        (consoleSinks[level] ?? consoleSinks.info)(`[GameRuntime] ${message}`);
        void hostRequest(PLAYER_HOST_METHOD.logWrite, { level, message }).catch(() => undefined);
    },
    close: async () => {
        const response = await hostRequest(PLAYER_HOST_METHOD.appClose);
        if (!response.ok) {
            window.close();
        }
    },
    restart: async () => {
        const response = await hostRequest(PLAYER_HOST_METHOD.appRestart);
        if (!response.ok) {
            window.location.reload();
        }
    },
    setDisplayAwake: () => undefined,
    getWindowScale: async () => {
        const response = await hostRequest<number>(PLAYER_HOST_METHOD.windowGetScale);
        return response.ok ? response.result : 1;
    },
    setWindowScale: async scale => {
        await hostRequest(PLAYER_HOST_METHOD.windowSetScale, { scale });
    },
    getWindowScaleOptions: async () => [],
    getWindowSize: async () => ({ width: window.innerWidth, height: window.innerHeight }),
    setWindowSize: async () => undefined,
    getFullscreen: async () => {
        const response = await hostRequest<boolean>(PLAYER_HOST_METHOD.windowGetFullscreen);
        return response.ok ? response.result : document.fullscreenElement != null;
    },
    setFullscreen: async (fullscreen: boolean) => {
        const response = await hostRequest(PLAYER_HOST_METHOD.windowSetFullscreen, { fullscreen });
        if (!response.ok) {
            console.warn("[GameRuntime] Fullscreen change unsupported", response.error.message);
        }
    },
    onFullscreenChanged: listener => {
        const handler = () => listener(document.fullscreenElement != null);
        document.addEventListener("fullscreenchange", handler);
        return () => document.removeEventListener("fullscreenchange", handler);
    },
    isWindowFocused: async () => windowFocus.isFocused(),
    onWindowFocusChanged: listener => windowFocus.onChange(listener),
    saveScreenshot: async (): Promise<BlueprintScreenshotResult> => {
        const response = await hostRequest<PlayerScreenshotResult>(PLAYER_HOST_METHOD.screenshotSave);
        if (response.ok) {
            const result = response.result;
            // The Host API can say "unsupported"; the runtime's own result type cannot, and its
            // callers already have a branch for a failed attempt.
            if (result.outcome === "saved" || result.outcome === "failed") {
                return { outcome: result.outcome, path: result.path, error: result.error };
            }
            return { outcome: "failed", path: null, error: result.error };
        }
        return {
            outcome: "failed",
            path: null,
            error: response.error.message || SCREENSHOT_UNSUPPORTED_MESSAGE,
        };
    },
    openScreenshotsFolder: async () => ({
        outcome: "failed",
        path: null,
        error: SCREENSHOT_UNSUPPORTED_MESSAGE,
    }),
    onCloseRequested: () => () => undefined,
    capabilities: {
        closeRequested: false,
        windowScale: hostCapabilities.has("window.scale"),
        screenshot: hostCapabilities.has("screenshot.save"),
    },
    claimSession: async () => "granted",
    storageDurability: async () => "durable",
    save: {
        write: (id, savedGame, capture, metadata, compatibility, playtimeSeconds) =>
            observeRuntimeMutation("save", id, feedback => saves.write({
                id,
                savedGame,
                ...(capture !== undefined ? { capture } : {}),
                ...(metadata !== undefined ? { metadata } : {}),
                ...(compatibility !== undefined ? { compatibility } : {}),
                ...(playtimeSeconds !== undefined ? { playtimeSeconds } : {}),
            }, feedback).then(() => undefined), bridge),
        read: async id => toSaveRecord(
            await requireHost<PlayerSaveRecord | null>(PLAYER_HOST_METHOD.savesRead, { id }),
        ),
        listIds: async () => (await requireHost<PlayerSaveHeader[]>(PLAYER_HOST_METHOD.savesList))
            .map(header => header.id),
        listHeaders: async () => (await requireHost<PlayerSaveHeader[]>(PLAYER_HOST_METHOD.savesList))
            .map(toSaveHeader),
        readPreview: async id => requireHost<string | null>(PLAYER_HOST_METHOD.savesReadPreview, { id }),
        delete: id => observeRuntimeMutation("delete", id, feedback => saves.delete(id, feedback), bridge),
    },
    persistence: {
        getAll: async () => requireHost(PLAYER_HOST_METHOD.persistenceGetAll),
        getValue: async key => requireHost(PLAYER_HOST_METHOD.persistenceGetValue, { key }),
        setValue: (key, value) => observeRuntimeMutation("set", key, feedback => saves.setValue(key, value, feedback), bridge),
        removeValue: key => observeRuntimeMutation("remove", key, feedback => saves.removeValue(key, feedback), bridge),
    },
    network: {
        fetch: async request => {
            const pack = await readPack();
            return executeBlueprintNetworkFetch(request, {
                allowHttp: true,
                allowlist: packNetworkAllowlist(pack),
                redirects: "delegate",
            });
        },
    },
    pointer: {
        move: async () => ({
            outcome: "unsupported",
            error: "NarraLeaf Player cannot move the system cursor.",
        }),
    },
    externalLink: {
        open: async request => {
            const decision = resolveCoreExternalLink(request);
            if (!decision.allowed) {
                console.warn(`[GameRuntime] Open Link refused: ${decision.result.error}`);
                return decision.result;
            }
            // `noopener` makes `window.open` return null even when the page opened, so its return
            // value says nothing about the outcome. The host answers the request by handing the
            // address to the system browser and denying the Electron window, which leaves this
            // call with no way to observe a failure: the address having passed the resolver and
            // reached the host is the whole of what can be confirmed here.
            window.open(decision.url, "_blank", "noopener,noreferrer");
            return { outcome: "opened", error: null };
        },
        openForPlugin: async (pluginId, request) => {
            const pack = await readPack();
            const decision = resolvePluginExternalLinkAmong(pack.plugins, pluginId, request);
            if (!decision.allowed) {
                console.warn(`[GameRuntime] Plugin Open Link refused: ${decision.result.error}`);
                return decision.result;
            }
            window.open(decision.url, "_blank", "noopener,noreferrer");
            return { outcome: "opened", error: null };
        },
    },
    progress: {
        write: async request => {
            const response = await hostRequest<GameProgressExportResult>(
                PLAYER_HOST_METHOD.progressWrite,
                request,
            );
            return response.ok
                ? response.result
                : { outcome: "failed", error: response.error.message };
        },
        read: async () => {
            const response = await hostRequest<GameProgressImportResult>(
                PLAYER_HOST_METHOD.progressRead,
            );
            return response.ok
                ? response.result
                : { outcome: "failed", document: null, error: response.error.message };
        },
    },
};

window[GAME_RUNTIME_BRIDGE_KEY] = bridge;

installHistoryGuard({
    readState: () => window.history.state,
    pushState: state => window.history.pushState(state, ""),
    onPopState: listener => window.addEventListener("popstate", listener),
    log: message => {
        console.info(`[GameRuntime] ${message}`);
    },
});

const prevent = (event: DragEvent) => {
    event.preventDefault();
};
window.addEventListener("dragover", prevent);
window.addEventListener("drop", prevent);

// Player windows are full-screen shells on phones and desktop, so a pinch has no browser chrome to
// undo it with; the long-press menu would also sit over a running game.
installBrowserGestureGuards(window, { blockPinch: true });
