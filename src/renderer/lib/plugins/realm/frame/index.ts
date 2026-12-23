/**
 * The script a plugin frame runs. It is the whole of Studio's code inside the frame.
 *
 * It waits for the one message that carries the channel, builds the plugin's `app` over it, puts
 * the module `narraleaf-studio/plugin` resolves to in place, and then does what Studio asks: load
 * the plugin's entry, unload it, or render one of its components into a view (`views.tsx`).
 * Everything the plugin does afterwards goes through `app`.
 *
 * Built into a file of its own (project/build/pluginFrame.js), which refuses any import that
 * reaches outside this folder beyond a short list of Studio's plain components: what is bundled
 * here is readable by every plugin.
 */

import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "../endpoint";
import { REALM_CLIPBOARD_WRITE, REALM_HANDSHAKE, REALM_HELLO, REALM_LOAD, REALM_SETUP, REALM_UNLOAD, type RealmConstants } from "../protocol";
import { createRealmPluginApp } from "../realmApp";
import { WIRE_FROM_STUDIO_MAX_VALUES } from "../wire";
import { setKitWords } from "./kitWords";
import { frameUi } from "./ui";
import { createRealmViews } from "./views";

const DEFINITION_MARKER = "__nlsPluginDefinition";

type FramePluginDefinition = {
    setup(app: unknown): unknown;
};

function definePlugin<T extends FramePluginDefinition>(definition: T): T {
    if (!definition || typeof definition.setup !== "function") {
        throw new Error("Plugin definition requires a setup(app) function");
    }
    return Object.freeze({ ...definition, [DEFINITION_MARKER]: true });
}

function isPluginDefinition(value: unknown): value is FramePluginDefinition {
    return typeof value === "object"
        && value !== null
        && (value as Record<string, unknown>)[DEFINITION_MARKER] === true
        && typeof (value as FramePluginDefinition).setup === "function";
}

/** What `narraleaf-studio/plugin` and the React modules resolve to; see the shims Studio serves. */
function exposePluginModule(constants: RealmConstants): void {
    Object.defineProperty(globalThis, "__NLS_PLUGIN_MODULE__", {
        value: Object.freeze({
            definePlugin,
            ui: frameUi,
            AssetType: Object.freeze({ ...constants.AssetType }),
            AssetSource: Object.freeze({ ...constants.AssetSource }),
            PanelPosition: Object.freeze({ ...constants.PanelPosition }),
            externals: Object.freeze({
                react: React,
                reactDom: ReactDOM,
                reactDomClient: ReactDOMClient,
                jsxRuntime: ReactJsxRuntime,
                jsxDevRuntime: ReactJsxDevRuntime,
            }),
        }),
        writable: false,
        configurable: false,
        enumerable: false,
    });
}

/**
 * `navigator.clipboard.writeText`, as it works for a plugin in Studio's page.
 *
 * The browser lets a page write to the clipboard just after its user pressed something in it. A
 * plugin's code runs in this frame, which shows nothing and is never pressed - the press was in
 * one of its views, or on a button of Studio's - so the browser refuses the frame. Studio knows
 * when the author acted on something of this plugin's, and writes the text for it then. Reading
 * the clipboard is not lent: nothing a plugin was given says what is on it.
 */
function lendClipboard(endpoint: RealmEndpoint): void {
    const clipboard = (globalThis as { Clipboard?: { prototype: object } }).Clipboard?.prototype;
    if (!clipboard) {
        return;
    }
    Object.defineProperty(clipboard, "writeText", {
        configurable: true,
        writable: true,
        value: (text: string): Promise<void> => endpoint.call(REALM_CLIPBOARD_WRITE, String(text)).then(() => undefined),
    });
}

function serve(endpoint: RealmEndpoint): void {
    lendClipboard(endpoint);
    // Exposed before the app exists, and waiting on it inside: Studio may ask for the load in the
    // same breath as it hands over the channel.
    const ready = createRealmPluginApp(endpoint, {
        views: createRealmViews(endpoint),
        onKitWords: setKitWords,
    }).then(realm => {
        exposePluginModule(realm.init.constants);
        return realm;
    });
    ready.catch(error => {
        console.error("[plugin frame] could not start:", error);
    });

    let cleanup: unknown;
    let loaded = false;
    let definition: FramePluginDefinition | undefined;
    endpoint.expose({
        [REALM_HELLO]: () => true,
        [REALM_LOAD]: async (entryUrl: string) => {
            if (loaded) {
                throw new Error("This frame has already loaded its plugin");
            }
            loaded = true;
            await ready;
            const mod = await import(entryUrl) as { default?: unknown; plugin?: unknown };
            const exported = mod.default ?? mod.plugin;
            if (!isPluginDefinition(exported)) {
                throw new Error("Plugin entry must default-export definePlugin({ setup })");
            }
            definition = exported;
        },
        [REALM_SETUP]: async () => {
            const run = definition;
            if (!run) {
                throw new Error("This frame has no plugin waiting to be set up");
            }
            definition = undefined;
            const { app, settled } = await ready;
            cleanup = await run.setup(app);
            // A registration is a message; Studio's refusal of one arrives here rather than as a
            // throw inside `setup`.
            await settled();
        },
        [REALM_UNLOAD]: async () => {
            if (typeof cleanup === "function") {
                const run = cleanup as () => unknown;
                cleanup = undefined;
                await run();
            }
        },
    });
}

function start(): void {
    const onMessage = (event: MessageEvent): void => {
        // Only the page that embeds this frame may hand it a channel, and only once.
        if (event.source !== window.parent
            || (event.data as { type?: unknown } | null)?.type !== REALM_HANDSHAKE
            || event.ports.length !== 1) {
            return;
        }
        window.removeEventListener("message", onMessage);
        const port = event.ports[0];
        const endpoint = createRealmEndpoint(port as unknown as RealmPort, {
            label: "plugin frame",
            maxIncomingValues: WIRE_FROM_STUDIO_MAX_VALUES,
            onError: (what, error) => console.error(`[plugin frame] ${what}:`, error),
        });
        serve(endpoint);
    };
    window.addEventListener("message", onMessage);
}

start();
