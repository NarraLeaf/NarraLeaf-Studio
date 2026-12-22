/**
 * Running a plugin's Studio entry in a frame of its own, from the workspace page's side.
 *
 * The page creates the frame, hands it one end of a message channel, and asks it to load the
 * plugin's entry. From then on the plugin's code runs there: in another origin, usually another
 * process, with no access to this page's DOM, React tree or globals, and with nothing to talk to
 * but the channel - whose other end is the table in `host.ts`.
 *
 * The frame is not shown. It is kept out of layout and out of the accessibility tree, and it is
 * never moved in the DOM: moving a frame reloads its document, which would silently restart the
 * plugin with its channel gone.
 */

import type { PluginApp } from "@/plugin";
import { createRealmEndpoint, type RealmPort } from "./endpoint";
import { createPluginRealmHost, type PluginRealmHost, type PluginRealmHostTabs } from "./host";
import { REALM_HANDSHAKE, REALM_LOAD, REALM_UNLOAD, type RealmHandshake } from "./protocol";

/** How long a plugin's entry may take to import and finish `setup` before the load is given up. */
const LOAD_TIMEOUT_MS = 30_000;
/** How long a plugin's cleanup may take before its frame is removed regardless. */
const UNLOAD_TIMEOUT_MS = 5_000;

const CONTAINER_ID = "nls-plugin-frames";

export type FramedPlugin = {
    host: PluginRealmHost;
    /** Run the plugin's cleanup, take back what it registered, and remove its frame. */
    dispose(): Promise<void>;
};

export type FramedPluginOptions = {
    /** The plugin's real app, which stays in this page. */
    app: PluginApp;
    /** The frame document Studio serves for this plugin. */
    frameUrl: string;
    /** The plugin's entry, imported inside the frame. */
    entryUrl: string;
    testProtocolVersion: number;
    log?: (level: "info" | "warning" | "error", message: string) => void;
    /** The workspace's editor tabs, so those the plugin draws in close with it wherever they are. */
    tabs?: PluginRealmHostTabs;
    document?: Document;
};

function frameContainer(doc: Document): HTMLElement {
    const existing = doc.getElementById(CONTAINER_ID);
    if (existing) {
        return existing;
    }
    const container = doc.createElement("div");
    container.id = CONTAINER_ID;
    container.setAttribute("aria-hidden", "true");
    // Zero-sized and hidden: these frames run a plugin's logic and draw nothing.
    container.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
    doc.body.appendChild(container);
    return container;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(message)), ms);
        promise.then(
            value => {
                clearTimeout(timer);
                resolve(value);
            },
            error => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

export async function loadFramedPlugin(options: FramedPluginOptions): Promise<FramedPlugin> {
    const doc = options.document ?? document;
    const pluginId = options.app.plugin.id;
    const target = new URL(options.frameUrl);
    const frameOrigin = `${target.protocol}//${target.host}`;

    const frame = doc.createElement("iframe");
    // `allow-same-origin` keeps the frame on the origin Studio serves it from, which is the
    // plugin's own and nobody else's; without it the origin is opaque, every plugin shares one
    // process, and the frame has no storage. It does not make the frame same-origin with this page.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "width:0;height:0;border:0";

    const channel = new MessageChannel();
    const endpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
        label: `plugin ${pluginId}`,
        onError: (what, error) => options.log?.("warning", `[plugin:${pluginId}] ${what}: ${error.message}`),
    });
    const host = createPluginRealmHost(options.app, endpoint, {
        testProtocolVersion: options.testProtocolVersion,
        // Beside the frame document, on the same host. The main process serves both and nothing
        // else there (`pluginFrame.ts`).
        viewUrl: new URL("view.html", target).href,
        log: options.log,
        tabs: options.tabs,
    });

    const teardown = (): void => {
        host.dispose();
        endpoint.close("the plugin was unloaded");
        channel.port2.close();
        frame.remove();
    };

    try {
        await withTimeout(
            new Promise<void>((resolve, reject) => {
                frame.addEventListener("load", () => resolve(), { once: true });
                frame.addEventListener("error", () => reject(new Error("The plugin's frame could not be loaded")), { once: true });
                frame.src = options.frameUrl;
                frameContainer(doc).appendChild(frame);
            }),
            LOAD_TIMEOUT_MS,
            "The plugin's frame did not load in time",
        );
        const frameWindow = frame.contentWindow;
        if (!frameWindow) {
            throw new Error("The plugin's frame has no window");
        }
        // Addressed to the plugin's own origin, so the port can only land in the document Studio
        // served there - never in something the frame was navigated to instead.
        const handshake: RealmHandshake = { type: REALM_HANDSHAKE };
        frameWindow.postMessage(handshake, frameOrigin, [channel.port2]);
        await withTimeout(
            endpoint.call(REALM_LOAD, options.entryUrl),
            LOAD_TIMEOUT_MS,
            "The plugin did not finish loading in time",
        );
    } catch (error) {
        teardown();
        throw error;
    }

    let disposed = false;
    return {
        host,
        dispose: async () => {
            if (disposed) {
                return;
            }
            disposed = true;
            try {
                await withTimeout(endpoint.call(REALM_UNLOAD), UNLOAD_TIMEOUT_MS, "The plugin's cleanup did not finish in time");
            } catch (error) {
                options.log?.("warning", `[plugin:${pluginId}] cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            teardown();
        },
    };
}
