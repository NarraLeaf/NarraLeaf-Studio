/**
 * The script a plugin frame runs. It is the whole of Studio's code inside the frame.
 *
 * It waits for the one message that carries the channel, builds the plugin's `app` over it, puts
 * the module `narraleaf-studio/plugin` resolves to in place, and then does what Studio asks: load
 * the plugin's entry, or unload it. Everything the plugin does afterwards goes through `app`.
 *
 * Built into a file of its own (project/build/pluginFrame.js), which refuses any import that
 * reaches outside this folder: what is bundled here is readable by every plugin.
 */

import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "../endpoint";
import { REALM_HANDSHAKE, REALM_LOAD, REALM_REFUSALS, REALM_UNLOAD, type RealmConstants } from "../protocol";
import { createRealmPluginApp } from "../realmApp";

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

/**
 * `ui` as a frame has it for now: every component is Studio's own, drawn in Studio's page, and
 * none of them exists here. Reading one says so, instead of handing back `undefined` for React to
 * fail on later with a message about element types.
 */
const unavailableUi = new Proxy(Object.freeze({}), {
    get: (_target, key) => {
        if (typeof key === "symbol") {
            return undefined;
        }
        throw new Error(`${REALM_REFUSALS.ui} (ui.${key})`);
    },
});

/** What `narraleaf-studio/plugin` and the React modules resolve to; see the shims Studio serves. */
function exposePluginModule(constants: RealmConstants): void {
    Object.defineProperty(globalThis, "__NLS_PLUGIN_MODULE__", {
        value: Object.freeze({
            definePlugin,
            ui: unavailableUi,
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

function serve(endpoint: RealmEndpoint): void {
    // Exposed before the app exists, and waiting on it inside: Studio may ask for the load in the
    // same breath as it hands over the channel.
    const ready = createRealmPluginApp(endpoint).then(realm => {
        exposePluginModule(realm.init.constants);
        return realm;
    });
    ready.catch(error => {
        console.error("[plugin frame] could not start:", error);
    });

    let cleanup: unknown;
    let loaded = false;
    endpoint.expose({
        [REALM_LOAD]: async (entryUrl: string) => {
            if (loaded) {
                throw new Error("This frame has already loaded its plugin");
            }
            loaded = true;
            const { app, settled } = await ready;
            const mod = await import(entryUrl) as { default?: unknown; plugin?: unknown };
            const definition = mod.default ?? mod.plugin;
            if (!isPluginDefinition(definition)) {
                throw new Error("Plugin entry must default-export definePlugin({ setup })");
            }
            cleanup = await definition.setup(app);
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
            onError: (what, error) => console.error(`[plugin frame] ${what}:`, error),
        });
        serve(endpoint);
    };
    window.addEventListener("message", onMessage);
}

start();
