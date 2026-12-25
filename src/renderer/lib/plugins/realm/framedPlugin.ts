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
import { createPluginRealmHost, type PluginRealmHost, type PluginRealmHostTabs, type PluginRealmPanels } from "./host";
import { createPacedLog } from "./pace";
import { REALM_HANDSHAKE, REALM_HELLO, REALM_LOAD, REALM_SETUP, REALM_UNLOAD, type RealmHandshake } from "./protocol";
import { CODE_FRAMES_ATTRIBUTE, frameFocusIsHeld, returnFocusFromUnseenFrames } from "./frameFocus";
import { translate } from "@/lib/i18n";

/** How long the plugin's frame, and then its entry, may take to load before the load is given up. */
const LOAD_TIMEOUT_MS = 30_000;
/** How long the script in a frame that has loaded may take to answer. It has nothing to wait for. */
const HELLO_TIMEOUT_MS = 10_000;
/**
 * How long a load waits for the plugin's `setup` before it goes on without it.
 *
 * Not a limit on `setup`, which has none: it may be waiting for the author - for an answer to a
 * permission prompt, for a file to be picked - and that is not a plugin that failed. It is only
 * that everything else that starts and stops plugins in this window waits its turn behind a load.
 */
const SETUP_WAIT_MS = 10_000;
/** How long a plugin's cleanup may take before its frame is removed regardless. */
const UNLOAD_TIMEOUT_MS = 5_000;

const CONTAINER_ID = "nls-plugin-frames";

export type FramedPlugin = {
    host: PluginRealmHost;
    /**
     * Set when the plugin's `setup` was still running as the load went on without it. Resolves when
     * it finishes and rejects when it fails, which is then the caller's to act on.
     */
    starting?: Promise<void>;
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
    panels?: PluginRealmPanels;
    /** The workspace's editor tabs, so those the plugin draws in close with it wherever they are. */
    tabs?: PluginRealmHostTabs;
    /**
     * Call `changed` whenever the project's assets change, until the function it answers with is
     * called. Followed from before the plugin's code runs, so a change made while its `setup` is
     * waiting for something is not missed.
     */
    followAssets?: (changed: () => void) => () => void;
    document?: Document;
};

function frameContainer(doc: Document): HTMLElement {
    const existing = doc.getElementById(CONTAINER_ID);
    if (existing) {
        return existing;
    }
    const container = doc.createElement("div");
    container.id = CONTAINER_ID;
    container.setAttribute(CODE_FRAMES_ATTRIBUTE, "");
    container.setAttribute("aria-hidden", "true");
    // These frames run a plugin's logic and show nothing. Not `visibility: hidden` or a box of no
    // size, though: a browser draws no frame of a document it can tell nobody sees, and with that
    // goes every `requestAnimationFrame` the plugin's components ask for, whose `window` is this one
    // wherever they are drawn. So it is one pixel, clear, behind everything - and inert, so
    // that neither the pointer nor the Tab key can bring focus into it. Neither stops the frame's
    // own script from taking focus; what does is in `frameFocus.ts`.
    container.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1";
    container.setAttribute("inert", "");
    doc.body.appendChild(container);
    returnFocusFromUnseenFrames(doc);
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

/** Whether `promise` resolved within `ms`. Rejects as it does; past `ms` its rejection is left to who holds it. */
async function settledWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            promise.then(() => true),
            new Promise<boolean>(resolve => {
                timer = setTimeout(() => resolve(false), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/** Documents already found to run without the rule in `frameFocus.ts`: said once for each. */
const unheld = new WeakSet<Document>();

export async function loadFramedPlugin(options: FramedPluginOptions): Promise<FramedPlugin> {
    const doc = options.document ?? document;
    const pluginId = options.app.plugin.id;
    const target = new URL(options.frameUrl);
    const frameOrigin = `${target.protocol}//${target.host}`;
    if ("featurePolicy" in doc && !frameFocusIsHeld(doc, frameOrigin) && !unheld.has(doc)) {
        unheld.add(doc);
        // Not a reason to refuse plugins: it is how every Studio before this rule ran. But it is a
        // rule that stopped holding without a line of this repository changing, so it is said.
        console.error("[plugins] This window does not keep a plugin's frame from moving the keyboard's focus to itself; see frameFocus.ts.");
    }

    const frame = doc.createElement("iframe");
    // `allow-same-origin` keeps the frame on the origin Studio serves it from, which is the
    // plugin's own and nobody else's; without it the origin is opaque, every plugin shares one
    // process, and the frame has no storage. It does not make the frame same-origin with this page.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:absolute;left:0;top:0;width:1px;height:1px;border:0";

    // Everything written to the console on this plugin's account goes through here: a plugin that
    // is turned away for every message it sends would otherwise write a line for each. See `pace.ts`.
    const paced = options.log
        ? createPacedLog(options.log, count =>
            `[plugin:${pluginId}] ${count} more ${count === 1 ? "line was" : "lines were"} left out: a plugin writes a few lines to the console at a time`)
        : null;
    const log = paced?.log;

    const channel = new MessageChannel();
    const endpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
        label: `plugin ${pluginId}`,
        onError: (what, error) => log?.("warning", `[plugin:${pluginId}] ${what}: ${error.message}`),
    });
    const host = createPluginRealmHost(options.app, endpoint, {
        testProtocolVersion: options.testProtocolVersion,
        // Beside the frame document, on the same host. The main process serves both and nothing
        // else there (`pluginFrame.ts`).
        viewUrl: new URL("view.html", target).href,
        log,
        panels: options.panels,
        tabs: options.tabs,
    });

    const stopFollowingAssets = options.followAssets?.(() => host.assetsChanged());

    const teardown = (): void => {
        stopFollowingAssets?.();
        host.dispose();
        endpoint.close("the plugin was unloaded");
        channel.port2.close();
        frame.remove();
        paced?.dispose();
    };

    let starting: Promise<void> | undefined;
    try {
        await withTimeout(
            new Promise<void>((resolve, reject) => {
                frame.addEventListener("load", () => resolve(), { once: true });
                frame.addEventListener("error", () => reject(new Error(translate("plugins.workspace.error.frameNotLoaded"))), { once: true });
                frame.src = options.frameUrl;
                frameContainer(doc).appendChild(frame);
            }),
            LOAD_TIMEOUT_MS,
            translate("plugins.workspace.error.frameNotLoaded"),
        );
        const frameWindow = frame.contentWindow;
        if (!frameWindow) {
            throw new Error(translate("plugins.workspace.error.frameNotLoaded"));
        }
        // Addressed to the plugin's own origin, so the port can only land in the document Studio
        // served there - never in something the frame was navigated to instead.
        const handshake: RealmHandshake = { type: REALM_HANDSHAKE };
        frameWindow.postMessage(handshake, frameOrigin, [channel.port2]);
        // The document loads whether or not the script in it did. One that is missing would
        // otherwise look like a plugin that takes for ever.
        await withTimeout(endpoint.call(REALM_HELLO), HELLO_TIMEOUT_MS, translate("plugins.workspace.error.frameNotStarted"));
        await withTimeout(
            endpoint.call(REALM_LOAD, options.entryUrl),
            LOAD_TIMEOUT_MS,
            translate("plugins.workspace.error.entryNotLoaded"),
        );
        const setup = endpoint.call(REALM_SETUP).then(() => undefined);
        if (!await settledWithin(setup, SETUP_WAIT_MS)) {
            starting = setup;
            log?.("info", `[plugin:${pluginId}] setup is still running`);
        }
    } catch (error) {
        teardown();
        throw error;
    }

    let disposed = false;
    return {
        host,
        ...(starting ? { starting } : {}),
        dispose: async () => {
            if (disposed) {
                return;
            }
            disposed = true;
            try {
                await withTimeout(endpoint.call(REALM_UNLOAD), UNLOAD_TIMEOUT_MS, "The plugin's cleanup did not finish in time");
            } catch (error) {
                log?.("warning", `[plugin:${pluginId}] cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            teardown();
        },
    };
}
