import { createHash } from "crypto";
// The patched module, for the two files of Studio's own this reads: see the comment where it reads.
import studioArchiveFs from "fs/promises";
import { AppHost, AppProtocol } from "@shared/types/constants";
import type { ProtocolHandler, ProtocolResponse, ProtocolScheme } from "./types";

/**
 * The frame a third-party plugin's Studio entry runs in.
 *
 * Each plugin gets an origin of its own, `app://pf-<hash of its id>`, and a document on it that
 * loads Studio's frame script and nothing else. Being a different origin from the workspace page
 * (and from every other plugin) is what takes the page's DOM, its React tree and its globals out
 * of the plugin's reach. An origin of its own - rather than the opaque one a bare `sandbox` gives -
 * is deliberate: measured on Electron 38, opaque frames all share one renderer process and have
 * no storage, while each `app://` host gets a process to itself.
 *
 * A different origin is not enough on its own. `app://` is a privileged scheme, and a frame on it
 * can `import()`, `fetch` and `<img>` any other `app://` host whatever CORS headers are or are not
 * sent - Studio's own bundles under `app://windows/` and project files under `app://fs/` included.
 * Two things close that, and both are needed:
 *
 *  - the document's {@link pluginFrameCsp Content-Security-Policy}, which names the only three
 *    places its scripts may come from and allows no connection at all;
 *  - {@link decidePluginFrameRequest}, asked in the main process for every `app://` request a
 *    plugin frame makes, which refuses whatever the first would have - so a mistake in one is not
 *    by itself a hole.
 *
 * The host is a hash rather than the id itself so that it is a single label: Chromium groups
 * processes by site, and two ids ending in the same label would otherwise be one site.
 */
export const PLUGIN_FRAME_HOST_PREFIX = "pf-";
export const PLUGIN_FRAME_DOCUMENT_PATH = "/frame.html";
export const PLUGIN_FRAME_SCRIPT_PATH = "/frame.js";
/**
 * A frame a plugin draws in: a panel, an editor tab, a preview. It is on the plugin's origin like
 * the frame its code runs in, which is what lets that code render into it - and it carries no
 * script of its own. See {@link PLUGIN_VIEW_DOCUMENT}.
 */
export const PLUGIN_VIEW_DOCUMENT_PATH = "/view.html";
export const PLUGIN_VIEW_STYLE_PATH = "/view.css";

/** The documents a plugin host serves; the only two a frame on it may be navigated to. */
const PLUGIN_FRAME_DOCUMENT_PATHS: readonly string[] = [PLUGIN_FRAME_DOCUMENT_PATH, PLUGIN_VIEW_DOCUMENT_PATH];
/** Everything a plugin host serves. */
const PLUGIN_FRAME_PATHS: readonly string[] = [
    ...PLUGIN_FRAME_DOCUMENT_PATHS,
    PLUGIN_FRAME_SCRIPT_PATH,
    PLUGIN_VIEW_STYLE_PATH,
];

/** Whether a path on a plugin host is one of its documents. */
export function isPluginFrameDocumentPath(pathname: string): boolean {
    return PLUGIN_FRAME_DOCUMENT_PATHS.includes(pathname);
}

export function pluginFrameHost(pluginId: string): string {
    return PLUGIN_FRAME_HOST_PREFIX + createHash("sha256").update(pluginId).digest("hex").slice(0, 32);
}

export function isPluginFrameHost(hostname: string): boolean {
    return hostname.startsWith(PLUGIN_FRAME_HOST_PREFIX);
}

export function pluginFrameUrl(pluginId: string): string {
    return `${AppProtocol}://${pluginFrameHost(pluginId)}${PLUGIN_FRAME_DOCUMENT_PATH}`;
}

/** Where a plugin's own declared entries are served from: the only plugin files its frame may load. */
function pluginEntryBase(pluginId: string): string {
    return `${AppProtocol}://${AppHost.Plugins}/${encodeURIComponent(pluginId)}/`;
}

/**
 * The policy a plugin frame's document is served with.
 *
 * Scripts: the frame script (`'self'`), the modules behind the plugin API import map, and the
 * plugin's own entries - by path, so not another plugin's. No inline script, no `eval`. No
 * connection, no worker, no nested frame, no form: everything a plugin wants from outside its
 * frame it asks Studio for over the message channel, where it is checked against what the plugin
 * was granted.
 */
export function pluginFrameCsp(pluginId: string): string {
    return [
        "default-src 'none'",
        `script-src 'self' ${AppProtocol}://${AppHost.PluginApi} ${pluginEntryBase(pluginId)}`,
        "connect-src 'none'",
        "img-src data: blob:",
        "media-src data: blob:",
        "font-src data:",
        "style-src 'unsafe-inline'",
        "frame-src 'none'",
        "child-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ].join("; ");
}

/**
 * The frame's document. The import map is the one the workspace page carries, so a plugin's
 * `import ... from "narraleaf-studio/plugin"` and its React imports resolve the same way; what
 * they resolve *to* is the frame's own copy, set up by the frame script before the entry loads.
 *
 * An import map has to be inline, which a policy without `'unsafe-inline'` refuses - hence the
 * hash, computed from the exact text served.
 */
const PLUGIN_FRAME_IMPORT_MAP = JSON.stringify({
    imports: {
        "narraleaf-studio/plugin": `${AppProtocol}://${AppHost.PluginApi}/plugin.js`,
        "react": `${AppProtocol}://${AppHost.PluginApi}/react.js`,
        "react-dom": `${AppProtocol}://${AppHost.PluginApi}/react-dom.js`,
        "react-dom/client": `${AppProtocol}://${AppHost.PluginApi}/react-dom-client.js`,
        "react/jsx-runtime": `${AppProtocol}://${AppHost.PluginApi}/react-jsx-runtime.js`,
        "react/jsx-dev-runtime": `${AppProtocol}://${AppHost.PluginApi}/react-jsx-dev-runtime.js`,
    },
});

const PLUGIN_FRAME_IMPORT_MAP_HASH = `'sha256-${createHash("sha256").update(PLUGIN_FRAME_IMPORT_MAP).digest("base64")}'`;

export const PLUGIN_FRAME_DOCUMENT = [
    "<!DOCTYPE html>",
    "<html><head><meta charset=\"UTF-8\">",
    `<script type="importmap">${PLUGIN_FRAME_IMPORT_MAP}</script>`,
    `<script type="module" src="${PLUGIN_FRAME_SCRIPT_PATH}"></script>`,
    "</head><body></body></html>",
].join("");

/**
 * The document of a frame a plugin draws in.
 *
 * It has a root to render into, Studio's stylesheet so that what is drawn looks like the rest of
 * the window, and nothing that runs: the plugin's components execute in the frame its entry was
 * loaded in, and reach this document from there, as same-origin code may. So the policy below
 * allows no script at all - there is none to allow, and a plugin gains nothing by adding one,
 * since it already runs with every right this document has.
 */
export const PLUGIN_VIEW_DOCUMENT = [
    "<!DOCTYPE html>",
    // The class Studio's own root carries, so the first paint is already in the window's theme.
    "<html class=\"nl-studio\"><head><meta charset=\"UTF-8\">",
    `<link rel="stylesheet" href="${PLUGIN_VIEW_STYLE_PATH}">`,
    "<style>html,body,#root{height:100%;margin:0}html,body{background:transparent}body{overflow:auto}</style>",
    "</head><body><div id=\"root\"></div></body></html>",
].join("");

/** The policy a view document is served with: styles and inline pictures, and nothing else. */
export function pluginViewCsp(): string {
    return [
        "default-src 'none'",
        "script-src 'none'",
        "style-src 'self' 'unsafe-inline'",
        "img-src data: blob:",
        "media-src data: blob:",
        "font-src data:",
        "connect-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ].join("; ");
}

/** {@link pluginFrameCsp} with the one inline block the document has allowed by its hash. */
export function pluginFrameDocumentCsp(pluginId: string): string {
    return pluginFrameCsp(pluginId).replace("script-src 'self'", `script-src 'self' ${PLUGIN_FRAME_IMPORT_MAP_HASH}`);
}

export type PluginFrameRequest = {
    /** The plugin whose frame is asking. */
    pluginId: string;
    /** What it is asking for. */
    url: string;
};

/**
 * Whether a plugin frame may make this request. Asked for every URL a frame requests, not only
 * `app://` ones, so the answer for anything else is no.
 */
export function decidePluginFrameRequest(request: PluginFrameRequest): boolean {
    let url: URL;
    try {
        url = new URL(request.url);
    } catch {
        return false;
    }
    if (url.protocol !== `${AppProtocol}:`) {
        return false;
    }
    if (url.hostname === pluginFrameHost(request.pluginId)) {
        return PLUGIN_FRAME_PATHS.includes(url.pathname);
    }
    if (url.hostname === AppHost.PluginApi) {
        return true;
    }
    if (url.hostname === AppHost.Plugins) {
        // The first path segment names the plugin. Compared decoded, so `%2e` cannot spell another
        // plugin's id past this and resolve to it in the handler.
        const first = url.pathname.split("/").filter(Boolean)[0];
        try {
            return first !== undefined && decodeURIComponent(first) === request.pluginId;
        } catch {
            return false;
        }
    }
    return false;
}

export type PluginFrameSource = {
    /** The plugin a frame host belongs to, if it is one that runs in a frame right now. */
    resolvePluginFrame(hostname: string): Promise<string | null>;
};

/**
 * Serves the files a plugin's frames are made of. The script and the stylesheet are Studio's, read
 * from the build; nothing under this host comes from the plugin's package.
 */
export class PluginFrameHandler implements ProtocolHandler {
    constructor(
        public readonly scheme: string,
        public readonly privileges: ProtocolScheme["privileges"],
        private readonly plugins: PluginFrameSource,
        private readonly frameScriptPath: () => string,
        /** Studio's own stylesheet, which a view document links so plugin views match the window. */
        private readonly viewStylePath: () => string,
    ) {}

    canHandle(url: URL): boolean {
        return url.protocol === `${this.scheme}:` && isPluginFrameHost(url.hostname);
    }

    async handle(request: Request): Promise<ProtocolResponse> {
        const url = new URL(request.url);
        const pluginId = await this.plugins.resolvePluginFrame(url.hostname);
        if (!pluginId) {
            return notFound();
        }
        const headers = {
            "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
            "X-Content-Type-Options": "nosniff",
        };
        if (url.pathname === PLUGIN_FRAME_DOCUMENT_PATH) {
            return {
                statusCode: 200,
                headers: {
                    ...headers,
                    "Content-Type": "text/html; charset=utf-8",
                    "Content-Security-Policy": pluginFrameDocumentCsp(pluginId),
                },
                data: PLUGIN_FRAME_DOCUMENT,
            };
        }
        if (url.pathname === PLUGIN_VIEW_DOCUMENT_PATH) {
            return {
                statusCode: 200,
                headers: {
                    ...headers,
                    "Content-Type": "text/html; charset=utf-8",
                    "Content-Security-Policy": pluginViewCsp(),
                },
                data: PLUGIN_VIEW_DOCUMENT,
            };
        }
        // Both files below are read through Electron's patched `fs`, not the main process's usual
        // unpatched one: they are Studio's own, built into `dist`, which is inside app.asar in a
        // packaged Studio, and only the patched module can read inside the archive.
        if (url.pathname === PLUGIN_VIEW_STYLE_PATH) {
            return {
                statusCode: 200,
                headers: { ...headers, "Content-Type": "text/css; charset=utf-8" },
                data: await studioArchiveFs.readFile(this.viewStylePath()),
            };
        }
        if (url.pathname === PLUGIN_FRAME_SCRIPT_PATH) {
            return {
                statusCode: 200,
                headers: { ...headers, "Content-Type": "text/javascript; charset=utf-8" },
                data: await studioArchiveFs.readFile(this.frameScriptPath()),
            };
        }
        return notFound();
    }
}

function notFound(): ProtocolResponse {
    return {
        statusCode: 404,
        headers: { "Content-Type": "text/plain" },
        data: "Not found",
    };
}
