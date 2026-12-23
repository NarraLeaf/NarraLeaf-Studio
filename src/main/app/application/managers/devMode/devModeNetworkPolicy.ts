import { session as electronSession, type Session, type WebFrameMain } from "electron";
import { unpatchedFsPromises as fs } from "../../../../utils/unpatchedFs";
import path from "path";
import { decodeProjectConfig, findProjectConfigFileName, type ProjectConfigData } from "@shared/utils/nlproj";
import {
    NETWORK_POLICY_ALLOWLIST,
    NETWORK_POLICY_ANY,
    isNetworkAddressAllowed,
    networkAllowlistCspSources,
    normalizeNetworkAllowlistEntries,
    type NetworkAllowlist,
} from "@shared/types/networkAllowlist";
import { AppHost, AppProtocol } from "@shared/types/constants";
import { decidePluginFrameRequest, isPluginFrameHost } from "../protocol/pluginFrame";
import { isLocalPathOpenToPreview, localFilePathOf, type PreviewLocalFiles } from "./previewLocalFiles";

/**
 * Remote URL schemes a preview game must never reach when HTTP is disallowed.
 * With these blocked and only `app://` (plus the window's own `file://` shell,
 * `data:`, `blob:`) permitted, the renderer is effectively confined to the app
 * protocol for anything network-facing.
 */
const BLOCKED_REMOTE_URL_PATTERNS = [
    "http://*/*",
    "https://*/*",
    "ws://*/*",
    "wss://*/*",
    "ftp://*/*",
];

/**
 * Local-only Content-Security-Policy for the Dev Mode document. Mirrors the
 * reference `narraleaf` renderer CSP but adds an explicit `connect-src` (so
 * `fetch`/XHR/WebSocket cannot fall back to a remote origin) and covers the
 * `file://` shell + `app://` assets this window actually uses. `'unsafe-inline'`
 * is required for the inline `<script type="importmap">` and inline styles;
 * `'unsafe-eval'` for the game runtime.
 */
const LOCAL_ONLY_CSP = [
    "default-src 'self' app: file: data: blob:",
    "script-src 'self' app: file: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
    "style-src 'self' app: file: 'unsafe-inline'",
    "img-src 'self' app: file: data: blob:",
    "font-src 'self' app: file: data:",
    "media-src 'self' app: file: data: blob:",
    "connect-src 'self' app: file: data: blob:",
    "worker-src 'self' app: blob:",
    "frame-src 'self' app:",
    "object-src 'none'",
    "base-uri 'self' app: file:",
    "form-action 'none'",
].join("; ");

/**
 * Local files. Only a preview's requests are ever refused on it (see `PreviewLocalFiles`); it is
 * in the listener's filter for the reason `app://` is, and costs the other windows nothing: a
 * Studio page asks for one local file, itself.
 */
const LOCAL_FILE_URL_PATTERN = "file:///*";

/**
 * Studio's own protocol. Only requests a plugin frame makes are ever refused on it (see
 * `guardPluginFrames`); it is in the listener's filter because that is the one place Electron
 * lets a request be refused by who is asking rather than by what is asked for.
 */
const APP_URL_PATTERN = `${AppProtocol}://*/*`;

/**
 * How many frames up from a requesting frame the walk to the window's page may take. Not a depth
 * anything is expected to reach - only what keeps the walk finite - and a request from deeper
 * than this is refused rather than waved through: the frames above it were never looked at.
 */
const MAX_FRAME_DEPTH = 1024;

/** The plugin a frame host belongs to, when it is one whose frame is live. */
export type PluginFrameResolver = (hostname: string) => string | null;

export type PreviewNetworkPolicy = {
    allowHttp: boolean;
    /**
     * The project's allowlist, when it states one. Applies on top of {@link allowHttp}: HTTP off
     * still means nothing remote at all, and HTTP on with a list means only what is on it.
     */
    allowlist?: NetworkAllowlist;
    /**
     * The local files this preview loads by `file:` address. Stated, every other local file is
     * refused it, whatever the project's network settings are: they are about the network, and
     * this is the author's disk.
     */
    localFiles?: PreviewLocalFiles;
};

/**
 * Enforces the project's network settings for Dev Mode preview windows: "app
 * protocol only" when HTTP is off, and "only the listed hosts" when it is on
 * with an allowlist.
 *
 * Enforcement is attached to the shared default session (the only session the
 * `app://` protocol handler is bound to) but is scoped by `webContents` id, so
 * the Workspace / Launcher / Settings windows that share that session are never
 * affected. When a preview reaches the whole network, its window is registered
 * with nothing to enforce and both layers pass through.
 */
class DevModeNetworkPolicyManager {
    private readonly installedSessions = new WeakSet<Session>();
    /** Sessions whose request listener also sees `app://`; see {@link guardPluginFrames}. */
    private readonly appAwareSessions = new WeakSet<Session>();
    private readonly policies = new Map<number, PreviewNetworkPolicy>();
    private readonly confined = new Set<number>();
    private readonly pluginFrameHosts = new Map<number, PluginFrameResolver>();

    /**
     * Register (or refresh) the policy for a Dev Mode window and ensure the
     * session-level hooks are installed. Must be called BEFORE the window loads
     * its document so the very first request is already governed.
     */
    public apply(webContentsId: number, policy: PreviewNetworkPolicy): void {
        this.policies.set(webContentsId, policy);
        this.install(electronSession.defaultSession);
    }

    /** Stop governing a Dev Mode window (call on window close). */
    public release(webContentsId: number): void {
        this.policies.delete(webContentsId);
    }

    /**
     * Cut a window off from the network for as long as it is open.
     *
     * Every workspace window gets this, whatever its project's trust: Studio's renderer never
     * fetches anything remote itself - the main process does, and checks what comes back - and a
     * workspace page also runs plugin code, which shares its realm. A request leaving the page is
     * therefore never Studio's, and the one thing it could be is a plugin carrying the project
     * somewhere.
     *
     * Lives on this manager rather than in a hook of its own, and that is a correctness point
     * rather than tidiness: Electron keeps **one** `onBeforeRequest` listener per session, so a
     * second registration would silently replace the Dev Mode policy above and quietly widen the
     * thing it exists to narrow. Everything that wants to cancel a request on this session has to
     * come through here.
     *
     * Whole-window rather than per-request-kind: such a window must not reach the network at all,
     * and the two are asked as one question by {@link isBlocked}.
     */
    public confine(webContentsId: number): void {
        this.confined.add(webContentsId);
        this.install(electronSession.defaultSession);
    }

    /** The window is gone. */
    public releaseConfined(webContentsId: number): void {
        this.confined.delete(webContentsId);
    }

    /**
     * Hold every plugin frame in a window to the handful of `app://` addresses it is made of.
     *
     * A plugin frame is a different origin from the workspace page, which keeps it out of the
     * page - but `app://` is a privileged scheme, and a frame on it can import, fetch and embed
     * any other `app://` host regardless of CORS: Studio's own bundles, the project's files. The
     * frame's Content-Security-Policy refuses those; this refuses them again from the main
     * process, by which frame is asking, so that neither is the only thing in the way.
     *
     * On this manager for the reason `confine` is: one `onBeforeRequest` listener per session.
     */
    public guardPluginFrames(webContentsId: number, resolve: PluginFrameResolver): void {
        this.pluginFrameHosts.set(webContentsId, resolve);
        this.install(electronSession.defaultSession);
        // Only now does the listener need to see Studio's own protocol. Until a window hosts
        // plugin frames it is registered for remote addresses and local files alone, so every
        // asset an editor or a preview loads - all of them over `app://` - stays off this path.
        this.listenForRequests(electronSession.defaultSession, true);
    }

    /** The window is gone. */
    public releasePluginFrames(webContentsId: number): void {
        this.pluginFrameHosts.delete(webContentsId);
    }

    /**
     * Whether a request comes from a plugin frame that may not make it.
     *
     * The asking frame is found by walking up from the one that made the request: a blank child
     * frame a plugin creates has its parent's origin, and is the plugin for every purpose here.
     * The window's own page is never a plugin frame, whatever it loads.
     *
     * A request that names no frame cannot be placed at all. In a window that holds plugin
     * frames it is answered as the least of them would be: the page navigating itself is the
     * page's, and past that only what every plugin frame may have is let through. Nothing the
     * page asks for arrives that way - its documents, scripts, images and its workers' requests
     * all name a frame - so what this refuses is a request whose frame went away before it could
     * be asked about.
     */
    private isRefusedForPluginFrame(
        webContentsId: number | undefined,
        frame: WebFrameMain | null | undefined,
        url: string,
        resourceType: string | undefined,
    ): boolean {
        if (webContentsId === undefined) {
            return false;
        }
        const resolve = this.pluginFrameHosts.get(webContentsId);
        if (!resolve) {
            return false;
        }
        if (!frame) {
            return resourceType !== "mainFrame" && !isOpenToEveryPluginFrame(url);
        }
        let current: WebFrameMain | null = frame;
        // All the way up, every time. A frame a plugin nests inside its own has no origin of its
        // own to be known by, so who is asking is only settled by an ancestor - and stopping
        // short of the page, at any depth, would answer "nobody" for a frame that is a plugin's.
        for (let depth = 0; current; depth += 1) {
            if (!current.parent) {
                // The top frame: Studio's page.
                return false;
            }
            if (depth >= MAX_FRAME_DEPTH) {
                return true;
            }
            const host = frameOriginHost(current);
            if (host && isPluginFrameHost(host)) {
                const pluginId = resolve(host);
                // A frame on a plugin host that names no live plugin is refused everything.
                return pluginId === null || !decidePluginFrameRequest({ pluginId, url });
            }
            current = current.parent;
        }
        return false;
    }

    /**
     * Whether a request for a local file is one its window may not make.
     *
     * Only a preview that states its local files is ever refused one; every other window, and a
     * request that names no window, is answered as it always was.
     *
     * Asked twice: of the address as it is spelled, and then of where that path really is, so a
     * link planted inside the scripts folder does not make the rest of the disk part of it. A
     * path that cannot be resolved - nothing is there, or it lies inside Studio's own archive -
     * is judged on its spelling alone, and loads nothing it should not: there is nothing there.
     */
    private async isLocalFileRefused(scope: PreviewLocalFiles, url: string): Promise<boolean> {
        const target = localFilePathOf(url);
        if (target === null || !isLocalPathOpenToPreview(target, scope)) {
            return true;
        }
        const real = (value: string) => fs.realpath(value).catch(() => value);
        const [realTarget, files, directories] = await Promise.all([
            real(target),
            Promise.all(scope.files.map(real)),
            Promise.all(scope.directories.map(real)),
        ]);
        return !isLocalPathOpenToPreview(realTarget, { files, directories });
    }

    /** A preview confined to the app protocol: no remote request of any kind leaves it. */
    private isBlocked(webContentsId: number | undefined): boolean {
        if (webContentsId === undefined) {
            return false;
        }
        if (this.confined.has(webContentsId)) {
            return true;
        }
        const policy = this.policies.get(webContentsId);
        return policy !== undefined && !policy.allowHttp;
    }

    /**
     * Whether one request from a preview must be refused by its allowlist.
     *
     * Only reached for a window that allows HTTP - {@link isBlocked} has already answered for the
     * others - so what is left is the list, or with none, the refusal of the local network that
     * "any address" still carries.
     */
    private isRefused(webContentsId: number | undefined, url: string): boolean {
        if (webContentsId === undefined) {
            return false;
        }
        const policy = this.policies.get(webContentsId);
        if (!policy) {
            return false;
        }
        return !isNetworkAddressAllowed(url, policy.allowlist);
    }

    private install(session: Session): void {
        if (this.installedSessions.has(session)) {
            return;
        }
        this.installedSessions.add(session);
        this.listenForRequests(session, false);

        // Layer 2 - CSP. Constrains the Dev Mode document to the app protocol.
        // Defense in depth over Layer 1, and it surfaces a clear "refused by
        // Content-Security-Policy" error in the game console.
        session.webRequest.onHeadersReceived((details, callback) => {
            if (details.resourceType !== "mainFrame") {
                callback({});
                return;
            }
            if (this.isBlocked(details.webContentsId)) {
                callback({ responseHeaders: this.withCsp(details.responseHeaders, LOCAL_ONLY_CSP) });
                return;
            }
            const listed = this.listedCsp(details.webContentsId);
            if (listed) {
                callback({ responseHeaders: this.withCsp(details.responseHeaders, listed) });
                return;
            }
            callback({});
        });
    }

    /**
     * Layer 1 - main-process request block. Cancels any remote request that originates from a
     * locked-down webContents, in any form (fetch / XHR / WebSocket / <img> / <script> / <link> /
     * media / ...), and - once a window hosts plugin frames - whatever a plugin frame may not ask
     * for on Studio's own protocol.
     *
     * Registering again replaces the listener, which is how the filter is widened: there is one
     * listener per session, and this is the only place that sets it.
     */
    private listenForRequests(session: Session, includeAppProtocol: boolean): void {
        if (includeAppProtocol) {
            if (this.appAwareSessions.has(session)) {
                return;
            }
            this.appAwareSessions.add(session);
        }
        const seesApp = this.appAwareSessions.has(session);
        session.webRequest.onBeforeRequest(
            { urls: [...BLOCKED_REMOTE_URL_PATTERNS, LOCAL_FILE_URL_PATTERN, ...(seesApp ? [APP_URL_PATTERN] : [])] },
            (details, callback) => {
                if (details.url.startsWith("file:")) {
                    // The author's disk, not the network: nothing below applies to it, and only
                    // a preview is ever refused any of it.
                    const scope = details.webContentsId === undefined
                        ? undefined
                        : this.policies.get(details.webContentsId)?.localFiles;
                    if (!scope) {
                        callback({});
                        return;
                    }
                    void this.isLocalFileRefused(scope, details.url).then(
                        refused => callback({ cancel: refused }),
                        () => callback({ cancel: true }),
                    );
                    return;
                }
                // Asked first, and for remote addresses too: a plugin frame is refused them by
                // this before the window's own policy is consulted, so what a frame may reach
                // never depends on how the window around it is configured.
                if (this.pluginFrameHosts.size > 0
                    && this.isRefusedForPluginFrame(details.webContentsId, details.frame, details.url, details.resourceType)) {
                    callback({ cancel: true });
                    return;
                }
                if (details.url.startsWith(`${AppProtocol}:`)) {
                    // Studio's own protocol is not the network; nothing below applies to it.
                    callback({});
                    return;
                }
                if (this.isBlocked(details.webContentsId)) {
                    callback({ cancel: true });
                    return;
                }
                callback({ cancel: this.isRefused(details.webContentsId, details.url) });
            },
        );
    }

    /**
     * The local-only policy widened by exactly the origins on this preview's list, or null when it
     * has none. The same document the packaged game gets from `buildRuntimeCsp`, expressed against
     * `app:`/`file:` because that is the shell a preview runs in.
     */
    private listedCsp(webContentsId: number | undefined): string | null {
        const policy = webContentsId === undefined ? undefined : this.policies.get(webContentsId);
        const sources = networkAllowlistCspSources(policy?.allowlist);
        if (sources === null) {
            return null;
        }
        const remote = sources.length > 0 ? " " + sources.join(" ") : "";
        return LOCAL_ONLY_CSP
            .split("; ")
            // Only the directives that can name a remote source are widened. `script-src` is
            // deliberately not one of them: a listed host may send this game data, which is a
            // different thing from sending it code.
            .map(directive => (/^(default-src|img-src|media-src|font-src|connect-src) /.test(directive)
                ? directive + remote
                : directive))
            .join("; ");
    }

    private withCsp(
        responseHeaders: Record<string, string[]> | undefined,
        csp: string,
    ): Record<string, string[]> {
        const headers: Record<string, string[]> = {};
        if (responseHeaders) {
            for (const [key, value] of Object.entries(responseHeaders)) {
                // Drop any existing CSP (case-insensitive) so ours is authoritative.
                if (key.toLowerCase() === "content-security-policy") {
                    continue;
                }
                headers[key] = value;
            }
        }
        headers["Content-Security-Policy"] = [csp];
        return headers;
    }
}

/** Whether an address is one any plugin frame may ask for, whichever plugin it is. */
function isOpenToEveryPluginFrame(address: string): boolean {
    try {
        const url = new URL(address);
        return url.protocol === `${AppProtocol}:` && url.hostname === AppHost.PluginApi;
    } catch {
        return false;
    }
}

/** The host of a frame's origin, or null when it has none to speak of (opaque, destroyed). */
function frameOriginHost(frame: WebFrameMain): string | null {
    try {
        return new URL(frame.origin).hostname || null;
    } catch {
        return null;
    }
}

export const devModeNetworkPolicy = new DevModeNetworkPolicyManager();

/**
 * Read the project's network settings from its `.nlproj` (secure defaults: HTTP
 * off, and the wide policy if it is on). Intentionally mirrors
 * `normalizeNetworkConfiguration` in the renderer's project configuration -
 * replicated here so the main process has no dependency on renderer modules.
 *
 * Any read/decode failure resolves to the secure end of both: a project whose
 * settings could not be read is not one this can vouch for.
 */
export async function readProjectNetworkSettings(
    projectPath: string,
): Promise<{ allowHttp: boolean; allowlist: NetworkAllowlist }> {
    try {
        const config = await readProjectConfigData(projectPath);
        const network = (config?.app as {
            network?: { allowHttp?: unknown; policy?: unknown; allowlist?: unknown };
        } | undefined)?.network;
        return {
            allowHttp: network?.allowHttp === true,
            allowlist: {
                policy: network?.policy === NETWORK_POLICY_ALLOWLIST ? NETWORK_POLICY_ALLOWLIST : NETWORK_POLICY_ANY,
                entries: normalizeNetworkAllowlistEntries(network?.allowlist),
                // Dev Mode runs the project's own plugins, whose declarations are read where
                // they are enforced; nothing on this path resolves them, so a plugin's hosts are
                // narrowed here exactly as a build would narrow them without that plugin.
                plugins: [],
            },
        };
    } catch {
        return {
            allowHttp: false,
            allowlist: { policy: NETWORK_POLICY_ALLOWLIST, entries: [], plugins: [] },
        };
    }
}

async function readProjectConfigData(projectPath: string): Promise<ProjectConfigData | null> {
    const entries = await fs.readdir(projectPath, { withFileTypes: true });
    const configFileName = findProjectConfigFileName(entries.map(entry => ({
        name: path.parse(entry.name).name,
        ext: path.extname(entry.name) || null,
        type: entry.isFile() ? "file" : entry.isDirectory() ? "directory" : "other",
    })));
    if (!configFileName) {
        return null;
    }
    const configPath = path.join(projectPath, configFileName);
    if (configFileName.endsWith(".nlproj")) {
        return decodeProjectConfig(await fs.readFile(configPath));
    }
    return JSON.parse(await fs.readFile(configPath, "utf-8")) as ProjectConfigData;
}
