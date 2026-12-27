import {
    GAME_RUNTIME_BRIDGE_KEY,
    WEB_SHELL_MOBILE_VARIANT,
    WEB_SHELL_VARIANT_META,
    type GameRuntimePackV1,
    type GameRuntimePreloadBridge,
    type GameSessionClaim,
    type GameStorageDurability,
} from "@shared/types/gameRuntime";
import {
    resolveCoreExternalLink,
    resolvePluginExternalLinkAmong,
} from "@shared/types/blueprint/externalLink";
import { executeBlueprintNetworkFetch } from "@shared/utils/blueprintNetworkFetch";
import { SCREENSHOT_UNSUPPORTED_MESSAGE } from "@shared/types/blueprint/screenshot";
import { createWindowFocusTracker } from "./windowFocus";
import { packNetworkAllowlist } from "@shared/types/networkAllowlist";
import { installBrowserGestureGuards } from "./browserGestures";
import { installScreenWakeLock } from "./screenWakeLock";
import { WebGameStorage } from "./webStorage";
import { webProgressBridge } from "./webProgress";
import { installHistoryGuard } from "./historyGuard";
import { claimGameSession } from "./sessionLock";
import { requestStorageDurability } from "./storageDurability";

/**
 * Web runtime shell. Loaded by the exported index.html BEFORE renderer.js, it
 * installs a browser-native implementation of the runtime bridge on
 * `window.__NLS_GAME_RUNTIME__` - the renderer bundle is byte-identical to the
 * desktop one and only talks to this contract. Everything the desktop shell
 * does in its Electron main process maps onto web platform features here:
 * pack.json and assets are plain relative fetches served by whatever static
 * host the export was uploaded to, and saves/persistence live in IndexedDB.
 */

let loadedPack: GameRuntimePackV1 | null = null;
let packPromise: Promise<GameRuntimePackV1> | null = null;
let storagePromise: Promise<WebGameStorage> | null = null;

/**
 * Asked as this script loads, so the grant is in hand before the game has anything to save, and
 * held as a promise so every reader gets the one answer rather than a second request.
 */
const storageDurabilityPromise: Promise<GameStorageDurability> = requestStorageDurability({
    persisted: navigator.storage?.persisted ? () => navigator.storage.persisted() : null,
    persist: navigator.storage?.persist ? () => navigator.storage.persist() : null,
});

/**
 * Asked at the same moment and for the same reason: the renderer has to know before it boots a
 * game, because booting one is what would write over the other tab's playthrough. The lock is named
 * after the store it protects, so two games on one host claim separately.
 */
const sessionClaimPromise: Promise<GameSessionClaim> = readPack()
    .then(pack => claimGameSession({
        locks: navigator.locks ?? null,
        name: `narraleaf-game-session:${storeIdentity(pack)}`,
        // Long enough for a page being replaced by its own reload to finish going away, short
        // enough that a player who really does have two tabs open is told promptly.
        waitMs: 1500,
        timeoutSignal: ms => AbortSignal.timeout(ms),
    }))
    .catch(() => "granted" as const);

function readPack(): Promise<GameRuntimePackV1> {
    packPromise ??= (async () => {
        const response = await fetch("./pack.json", { cache: "no-cache" });
        if (!response.ok) {
            throw new Error(`Failed to load pack.json (HTTP ${response.status})`);
        }
        const pack = await response.json() as GameRuntimePackV1;
        loadedPack = pack;
        return pack;
    })();
    return packPromise;
}

/**
 * Same lifetime rule as the desktop shell's resolveAssetVersion: asset ids are
 * stable across recompiles, so cache entries are keyed per pack via the
 * bundle id. Before the pack is loaded there is nothing to version against -
 * callers below only run after readPack() resolves.
 */
function assetVersion(): string {
    const bundleId = String(loadedPack?.bundle?.bundleId ?? "").trim();
    return bundleId || loadedPack?.generatedAt || "0";
}

function encodeRelativePath(relativePath: string): string {
    return relativePath.split("/").map(segment => encodeURIComponent(segment)).join("/");
}

function assetUrl(assetId: string): string {
    const id = String(assetId ?? "");
    /*
     * A model bundle mounts from `{id}/` on the desktop shell, where the main process reads the
     * entry path out of the payload and serves it. A static host cannot do that - there is no
     * process to ask, and `{id}/` is a directory rather than a file - so the web shell expands the
     * mount to the entry file itself, which its manifest still carries.
     *
     * Nothing is given away by that: a web export is unprotected by construction. Its files sit on
     * the host under these very names, so the entry path is readable with a directory listing
     * whatever this function returns.
     */
    if (id.endsWith("/")) {
        const bundle = loadedPack?.assets.items[id.slice(0, -1)];
        if (bundle) {
            return `./${encodeRelativePath(bundle.relativePath)}?v=${encodeURIComponent(assetVersion())}`;
        }
    }
    const entry = loadedPack?.assets.items[id];
    if (!entry) {
        // readPack() resolves before the renderer asks for any asset, so this
        // only fires for ids missing from the manifest; the fetch then 404s
        // and surfaces through the renderer's own asset failure handling.
        console.warn(`[GameRuntime] No manifest entry for asset "${id}"`);
        return `./assets/${encodeURIComponent(id)}?v=${encodeURIComponent(assetVersion())}`;
    }
    return `./${encodeRelativePath(entry.relativePath)}?v=${encodeURIComponent(assetVersion())}`;
}

function pluginEntryUrl(entryRelativePath: string): string {
    // The "./" prefix is load-bearing: plugin entries reach the browser
    // through dynamic import(), where a bare "plugins/…" specifier is treated
    // as an unresolvable module name rather than a relative URL.
    return `./${encodeRelativePath(entryRelativePath)}?v=${encodeURIComponent(assetVersion())}`;
}

/**
 * What this game's stored data is filed under.
 *
 * IndexedDB database names are arbitrary strings; keying by project identity isolates games that
 * share an origin (e.g. one itch.io or GitHub Pages account hosting several exports). The session
 * lock is named from the same answer, because what it protects is this store.
 */
function storeIdentity(pack: GameRuntimePackV1): string {
    return pack.project.identifier?.trim() || pack.project.name?.trim() || "game";
}

function getStorage(): Promise<WebGameStorage> {
    storagePromise ??= readPack().then(pack => new WebGameStorage(`narraleaf-game:${storeIdentity(pack)}`));
    return storagePromise;
}

const consoleSinks = {
    info: console.info.bind(console),
    warning: console.warn.bind(console),
    error: console.error.bind(console),
} as const;

// Auto mode plays for an hour without a single input, and nothing this page draws resets the
// system's idle timer, so the screen is held awake while the story moves on its own. The desktop
// shell does the same with a platform display block.
const screenWakeLock = installScreenWakeLock({
    request: navigator.wakeLock ? () => navigator.wakeLock.request("screen") : null,
    isVisible: () => document.visibilityState === "visible",
    onVisibilityChange: listener => document.addEventListener("visibilitychange", listener),
    warn: message => {
        console.warn(message);
    },
});

// A page is the window here, so "is the player looking at us" is three browser signals for two
// facts. See `windowFocus` for how they collapse into one change.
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

/**
 * Hands an allowed address to the browser.
 *
 * `noopener` makes `window.open` return null even when the tab opened, so its return value says
 * nothing about the outcome; a popup blocker refusing a call that did not come from a click looks
 * the same from here. The address having passed the resolver and been handed to the browser is the
 * whole of what a page can confirm - the Player shell reports the same thing for the same reason.
 */
function openAllowedLink(url: string): { outcome: "opened"; error: null } {
    window.open(url, "_blank", "noopener,noreferrer");
    return { outcome: "opened", error: null };
}

const bridge: GameRuntimePreloadBridge = {
    readPack,
    assetUrl,
    pluginEntryUrl,
    log: (level, message) => {
        (consoleSinks[level] ?? consoleSinks.info)(`[GameRuntime] ${message}`);
    },
    close: async () => {
        // A browser only honors close() for windows a script opened; when it
        // refuses there is nothing else a static page may do, so Quit
        // Application degrades to a no-op with a hint in the console.
        window.close();
        console.info("[GameRuntime] Quit requested; close the tab to exit the game.");
    },
    restart: async () => {
        // The whole point of a restart is that nothing survives it, and a reload is exactly that
        // for a page: scripts, module state and every decoded asset go, while the stores this
        // shell keeps its saves and persistence in (see `webStorage`) are the browser's and stay.
        window.location.reload();
    },
    setDisplayAwake: awake => {
        screenWakeLock.setRequested(awake);
    },
    // A page is the window, and no script may resize the one the browser gave it: `resizeTo` is
    // ignored for anything the player opened themselves. Reported through `capabilities` below, so
    // a configuration screen builds its size row from an empty list here rather than showing the
    // player a row that does nothing.
    getWindowScale: async () => 1,
    setWindowScale: async () => undefined,
    getWindowScaleOptions: async () => [],
    getWindowSize: async () => ({ width: window.innerWidth, height: window.innerHeight }),
    setWindowSize: async () => undefined,
    getFullscreen: async () => document.fullscreenElement != null,
    setFullscreen: async (fullscreen: boolean) => {
        // Browsers gate requestFullscreen behind a user gesture; a rejected
        // call (e.g. from an autorun blueprint) is a warning, not a crash.
        try {
            if (fullscreen) {
                if (!document.fullscreenElement) {
                    await document.documentElement.requestFullscreen();
                }
            } else if (document.fullscreenElement) {
                await document.exitFullscreen();
            }
        } catch (error) {
            console.warn("[GameRuntime] Fullscreen change rejected by the browser", error);
        }
    },
    onFullscreenChanged: listener => {
        const handler = () => listener(document.fullscreenElement != null);
        document.addEventListener("fullscreenchange", handler);
        return () => document.removeEventListener("fullscreenchange", handler);
    },
    // The page is the window here, so "is the player looking at us" is two questions the browser
    // answers separately: a hidden tab, and a visible one the player has clicked away from. Both
    // count as away - a game muted on blur should be quiet in a background tab as well as behind
    // another application - and `visibilitychange` is the only one of the two a mobile browser
    // reliably fires when the player switches apps.
    isWindowFocused: async () => windowFocus.isFocused(),
    onWindowFocusChanged: listener => windowFocus.onChange(listener),
    // A page cannot picture the window it is inside, and a file it produced would be a download the
    // player has to accept and then find. Reported rather than faked: `capabilities.screenshot` is
    // false below, so a game can leave the button out, and the node's own `Failed` branch runs for
    // one that does not.
    saveScreenshot: async () => ({
        outcome: "failed" as const,
        path: null,
        error: SCREENSHOT_UNSUPPORTED_MESSAGE,
    }),
    openScreenshotsFolder: async () => ({
        outcome: "failed" as const,
        path: null,
        error: SCREENSHOT_UNSUPPORTED_MESSAGE,
    }),
    // The browser owns tab/window closing and won't let a page reliably intercept it (beforeunload
    // is synchronous and heavily restricted), so there is no host-driven close request on the web:
    // registering a handler is a no-op and the blueprint close event simply never fires here.
    onCloseRequested: () => () => undefined,
    // Says out loud what the no-op above implies, so callers gate on it instead of registering a
    // handler that can never run (runtime plugins surface it as events.available("closeRequested")).
    capabilities: { closeRequested: false, windowScale: false, screenshot: false },
    // Two tabs of one export share one IndexedDB. See `sessionLock`.
    claimSession: () => sessionClaimPromise,
    // What the browser said when this page asked to keep the player's data. See `storageDurability`.
    storageDurability: () => storageDurabilityPromise,
    // Nothing here states a crash policy or a log path. This page is a static file nobody
    // navigates to with a query, so the crash screen keeps its default until `readPack` resolves,
    // and there is no log file to send anyone to - this shell prints to the browser console.
    save: {
        write: async (id, savedGame, capture, metadata, compatibility, playtimeSeconds) =>
            (await getStorage()).writeSave(id, savedGame, capture, metadata, compatibility, playtimeSeconds),
        read: async id => (await getStorage()).readSave(id),
        listIds: async () => (await getStorage()).listSaveIds(),
        listHeaders: async () => (await getStorage()).listSaveHeaders(),
        readPreview: async id => (await getStorage()).readSavePreview(id),
        delete: async id => (await getStorage()).deleteSave(id),
    },
    persistence: {
        getAll: async () => (await getStorage()).getAllPersistence(),
        getValue: async key => (await getStorage()).getPersistenceValue(key),
        setValue: async (key, value) => (await getStorage()).setPersistenceValue(key, value),
        removeValue: async key => (await getStorage()).removePersistenceValue(key),
    },
    /**
     * The Fetch node, on a page.
     *
     * Present rather than stubbed, unlike `sidecar` below: a browser can make an HTTP request, so
     * refusing would deny something this shell can genuinely do.
     *
     * Two differences from the desktop shells are inherent to being a page, not gaps to be closed
     * later, and both are documented for authors:
     *
     *  - **CORS applies.** The request carries this page's origin, so an endpoint that sends no
     *    `Access-Control-Allow-Origin` fails here and succeeds on desktop. Reported as a
     *    `networkError`, which is what it is.
     *  - **The project's Allow HTTP setting does not.** A game served over HTTP(S) is already on
     *    the network by construction, and the two layers that enforce the setting - a `webRequest`
     *    hook and an injected CSP - belong to a desktop shell. The build gate still refuses to
     *    produce a web build from a project that has network nodes with the setting off, so reaching
     *    this code in that state is not possible through a build.
     *
     * **The allowlist does apply.** Unlike the setting above it is not a question about whether the
     * network exists but about which hosts this build was published to reach, and that answer is the
     * same wherever the build runs. It is carried in the pack and checked here, with the page's own
     * `connect-src` behind it as the layer that also covers script this function never sees.
     *
     * `redirects: "delegate"` because a page cannot do otherwise: a browser answers a manually
     * followed redirect with an opaque response whose `Location` cannot be read. The browser applies
     * `connect-src` to every hop, which is what stands in for the check the desktop shell makes.
     */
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
    /**
     * Moving the player's cursor, which a page cannot do.
     *
     * Declining rather than approximating. A browser has no way to position the system pointer, and
     * the nearest thing a page could do - draw its own cursor and hide the real one - is a different
     * feature that would silently replace the one the author asked for. The build console warns
     * about this when a project holding these nodes is exported for the web, so it is known before
     * a player finds it.
     */
    pointer: {
        move: async () => ({
            outcome: "unsupported",
            error: "A web build cannot move the system cursor.",
        }),
    },
    /**
     * The Open Link node, on a page.
     *
     * The check is made here because here is where the act happens: a static site has no process
     * behind it, so "the same process that would perform it" is this one. It reads the same pack
     * field the desktop shell reads and refuses the same addresses - which is why the field is not
     * part of `pack.network`, a block a web export never carries.
     *
     * What the browser does with an allowed address is not observable from here: `noopener` makes
     * `window.open` return null even when the tab opened, and a popup blocker refusing a call that
     * did not come from a click looks the same. The address having passed the resolver and been
     * handed to the browser is therefore the whole of what this shell can report - the same answer
     * the Player shell gives, for the same reason.
     */
    externalLink: {
        open: async request => {
            const decision = resolveCoreExternalLink(request);
            if (!decision.allowed) {
                console.warn(`[GameRuntime] Open Link refused: ${decision.result.error}`);
                return decision.result;
            }
            return openAllowedLink(decision.url);
        },
        /**
         * A plugin's request, decided against that plugin's own declared patterns.
         *
         * Read out of the same pack, from the manifest that shipped inside it, and checked here for
         * the reason above: a static site has no process behind it, so the page is the process that
         * performs the act. A plugin id naming nothing in the pack declares nothing, which is what
         * an unknown id resolves to.
         *
         * `window.open` on the web only ever hands the address to the browser, so a scheme the
         * browser has no handler for simply does nothing visible - the same outcome a desktop
         * player gets from a `steam:` link with Steam uninstalled, reported the same way.
         */
        openForPlugin: async (pluginId, request) => {
            const pack = await readPack();
            const decision = resolvePluginExternalLinkAmong(pack.plugins, pluginId, request);
            if (!decision.allowed) {
                console.warn(`[GameRuntime] Plugin Open Link refused: ${decision.result.error}`);
                return decision.result;
            }
            return openAllowedLink(decision.url);
        },
    },
    /**
     * The Export/Import Progress nodes, on a page.
     *
     * Present and refusing, unlike `sidecar` below, which is absent. The difference is what an
     * author can do about it: a plugin that finds no sidecar degrades on its own, whereas a graph
     * that lost this node would ship a button doing nothing at all. Here the node still runs and
     * still leaves by `Failed` with a reason. See `webProgress.ts`.
     */
    progress: webProgressBridge,
    // `sidecar` is deliberately absent, not stubbed. A browser has no child
    // processes and never will, so there is no honest no-op: a stub would let a
    // plugin call start() and wait forever for a handshake nothing can answer.
    // Leaving the field off is what removes `app.game.sidecar` on the web export
    // (the runtime plugin host passes no sidecar backend without it), which is
    // the same shape a plugin already handles for a sidecar its platform lacks.
};

window[GAME_RUNTIME_BRIDGE_KEY] = bridge;

/*
 * The player's Back, which on a page leaves the game and takes every line since the last save with
 * it - a browser's back button, a swipe from the edge of a phone screen, a mouse's fourth button.
 * See `historyGuard`, and the note there about which host this reaches.
 */
installHistoryGuard({
    readState: () => window.history.state,
    pushState: state => window.history.pushState(state, ""),
    onPopState: listener => window.addEventListener("popstate", listener),
    log: message => {
        console.info(`[GameRuntime] ${message}`);
    },
});

// Same policy as the desktop preload: a stray file drop must not navigate the
// page away from the running game.
const prevent = (event: DragEvent) => {
    event.preventDefault();
};
window.addEventListener("dragover", prevent);
window.addEventListener("drop", prevent);

/*
 * Which shell is serving this document.
 *
 * The entry document stamps the meta only for the phone shells (`buildWebIndexHtml`); the renderer
 * bundle reads the very same one for the stage crop (`isMobileShellDocument`). Read here rather
 * than imported from there because that module belongs to the renderer, which is built for the
 * desktop shell too and must not depend on this host.
 */
const isMobileShell = document
    .querySelector(`meta[name="${WEB_SHELL_VARIANT_META}"]`)
    ?.getAttribute("content") === WEB_SHELL_MOBILE_VARIANT;

// Same idea, for the gestures a browser owns rather than the drops: a long press that puts
// "Reload" over a running game, and - in the shells only, where there is no chrome to undo it
// with - a pinch that leaves the stage zoomed. The other half of that policy is CSS in the entry
// document; see `browserGestures.ts`.
installBrowserGestureGuards(window, { blockPinch: isMobileShell });
