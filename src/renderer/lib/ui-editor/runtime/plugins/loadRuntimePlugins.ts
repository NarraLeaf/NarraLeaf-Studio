/**
 * Loader for plugin runtime entries, shared by every game execution
 * environment (Dev Mode window, standalone Preview/Production runtime).
 *
 * The loader exposes the `narraleaf-studio/runtime` module implementation on a
 * frozen global; the per-environment protocol handler serves an ESM shim that
 * re-exports from that global. Importing the module outside a game runtime
 * therefore fails with a clear error. React externals are exposed on the same
 * global so plugin widget renderers resolve the host's React instance.
 */

import { registerPluginUIStructs } from "@shared/types/ui-editor/builtinStructs";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import type { RuntimePluginDescriptor } from "@shared/types/plugins";
import type { PluginRuntimeCapability } from "@shared/types/pluginPermissions";
import { behaviorNodeRegistry } from "../../behavior-graph/BehaviorNodeRegistry";
import { registerStoryCompilePass } from "../game/storyCompilePass";
import { registerInlineTextEffectRenderer } from "./inlineTextEffectRenderers";
import {
    getStoryPluginActionOwner,
    registerStoryPluginAction,
    type RuntimeStoryActionDef,
} from "../game/storyPluginActions";
import type {
    ElementRendererDefinition,
    ElementRendererProps,
    ElementRendererRegistry,
} from "../ElementRendererRegistry";
import {
    defineRuntimePlugin,
    isRuntimePluginDefinition,
    type RuntimeBlueprintNodeDef,
    type RuntimeInlineTextEffectDef,
    type RuntimePluginApp,
    type RuntimePluginGame,
    type RuntimePluginLogLevel,
    type RuntimePluginSidecarHandle,
    type RuntimeWidgetRendererDef,
    type RuntimeWidgetRendererProps,
} from "./runtimePluginApi";
import type { RuntimePluginHost } from "./runtimePluginHost";
import { WidgetRenderBoundary } from "../WidgetRenderBoundary";
import { narrowWidgetEventDispatchForPlugin } from "../widgetEventDispatch";
import {
    notifyContributedWidgetsChanged,
    registerContributedWidgetSource,
    type ContributedWidgetDeclaration,
} from "@shared/types/ui-editor/contributedWidgets";
import { sanitizeContributedWidgetLogicApi, type WidgetLogicApi } from "@shared/types/ui-editor/widgetLogic";
import { uiTextSitesFromPluginDeclaration, type UITextSite } from "@shared/types/ui-editor/textSource";
import { qualifyGameMenuWords } from "@shared/types/gameMenu";
import { useLocalizedWidgetSites } from "../localization/GameLocalizationContext";
import { scriptEventsOfContributedLogicApi } from "@/lib/ui-editor/blueprint-runtime/script/scriptEventDispatch";

export const RUNTIME_PLUGIN_MODULE_GLOBAL = "__NLS_RUNTIME_PLUGIN_MODULE__";

/**
 * What became of one plugin's runtime entry.
 *
 * `pluginName` rides along on both branches because the only host that can say a failure out loud
 * is the one that has an issue list, and by then the descriptor it came from is gone. The manifest
 * name is what an author called the plugin in the store and in the dependency table, so it is what
 * a report has to name; the id stands in for a manifest that carries no name.
 */
export type RuntimePluginLoadResult =
    | { pluginId: string; pluginName: string; ok: true }
    | { pluginId: string; pluginName: string; ok: false; error: string };

export type RuntimePluginLoaderOptions = {
    log: (level: RuntimePluginLogLevel, message: string) => void;
    /**
     * Host element renderer registry. When provided, every widget renderer
     * collected so far (including ones from cache-hit plugins loaded for an
     * earlier registry) is applied to it after loading completes.
     */
    elementRenderers?: ElementRendererRegistry;
    /**
     * Capability backends this environment can serve. Anything absent here is
     * absent from `app.game` too, no matter what the manifest declared — a
     * shell that cannot spawn processes must not hand out a sidecar API that
     * fails at the first call.
     */
    host?: RuntimePluginHost;
};

type RuntimePluginModule = {
    default?: unknown;
    plugin?: unknown;
};

type RuntimePluginModuleGlobal = {
    defineRuntimePlugin: typeof defineRuntimePlugin;
    externals: {
        react: typeof React;
        reactDom: typeof ReactDOM;
        jsxRuntime: typeof ReactJsxRuntime;
        jsxDevRuntime: typeof ReactJsxDevRuntime;
    };
};

/** Owner plugin id per registered node type; guards cross-plugin collisions. */
const runtimeNodeOwners = new Map<string, string>();

/**
 * Widget renderers collected from plugin setup, keyed by widget type. What is stored is
 * the host-facing binding built by {@link bindWidgetRenderer}, never the plugin's own
 * function: the narrowing has to be in place before anything can reach the registry.
 */
const runtimeWidgetRenderers = new Map<string, {
    ownerPluginId: string;
    renderer: ElementRendererDefinition;
    /** What the def declared, already held to the plugin's own heads. */
    logicApi: WidgetLogicApi | undefined;
    /** The props the plugin's manifest declares as words (`contributes.widgetText`). */
    textSites: readonly UITextSite[];
}>();

function declarationOf(
    type: string,
    entry: { ownerPluginId: string; logicApi: WidgetLogicApi | undefined; textSites: readonly UITextSite[] },
): ContributedWidgetDeclaration {
    return {
        type,
        ownerPluginId: entry.ownerPluginId,
        logicApi: entry.logicApi,
        ...(entry.textSites.length > 0 ? { textSites: entry.textSites } : {}),
    };
}

/**
 * The widgets runtime entries registered, behind the shared capability lookups.
 *
 * The game's half of what the workspace does from its widget module registry: the dispatcher, the
 * element wrapper and the Init lifecycle read a widget's events through `getWidgetLogicApi`, and a
 * game has no widget module to read a plugin's from - only the def its runtime entry registered.
 * Which props are words comes from the manifest, the one declaration the studio entry reads too.
 * Children are not answered here: the game draws whatever children an element has, and the
 * question of where an author may put one is the editor's.
 */
registerContributedWidgetSource({
    get: type => {
        const entry = runtimeWidgetRenderers.get(type);
        return entry ? declarationOf(type, entry) : undefined;
    },
    list: () => Array.from(runtimeWidgetRenderers, ([type, entry]) => declarationOf(type, entry)),
});

/**
 * Load-once cache keyed by plugin id + version + entry URL. Game environments
 * never unload plugins, and React StrictMode double-invokes effects, so the
 * loader must be idempotent per page.
 */
const loadCache = new Map<string, Promise<RuntimePluginLoadResult>>();

export function exposeRuntimePluginModule(): void {
    const global = globalThis as typeof globalThis & {
        [RUNTIME_PLUGIN_MODULE_GLOBAL]?: RuntimePluginModuleGlobal;
    };
    if (global[RUNTIME_PLUGIN_MODULE_GLOBAL]) {
        return;
    }
    // Frozen and non-writable so no plugin can replace or poison the module
    // that later-loading plugins import (mirrors exposePluginModule). ESM
    // namespace objects (React etc.) are spec-immutable already.
    const moduleValue: RuntimePluginModuleGlobal = Object.freeze({
        defineRuntimePlugin,
        externals: Object.freeze({
            react: React,
            reactDom: ReactDOM,
            jsxRuntime: ReactJsxRuntime,
            jsxDevRuntime: ReactJsxDevRuntime,
        }),
    });
    Object.defineProperty(global, RUNTIME_PLUGIN_MODULE_GLOBAL, {
        value: moduleValue,
        writable: false,
        configurable: false,
        enumerable: false,
    });
}

export async function loadRuntimePlugins(
    descriptors: RuntimePluginDescriptor[],
    options: RuntimePluginLoaderOptions,
): Promise<RuntimePluginLoadResult[]> {
    exposeRuntimePluginModule();
    reserveDeclaredSaveIds(descriptors, options.host);
    const results = await Promise.all(descriptors.map(descriptor => {
        const cacheKey = `${descriptor.plugin.id}@${descriptor.manifest.version}:${descriptor.entryUrl}`;
        let pending = loadCache.get(cacheKey);
        if (!pending) {
            pending = loadRuntimePlugin(descriptor, options);
            loadCache.set(cacheKey, pending);
        }
        return pending;
    }));
    if (options.elementRenderers) {
        applyRuntimeWidgetRenderers(options.elementRenderers);
    }
    return results;
}

/**
 * Hand the host every save id the plugins' manifests keep for themselves.
 *
 * Read off the descriptors, before any entry runs, rather than recorded as each plugin sets up: the
 * slot on disk is the plugin's whether or not its code loaded this time, and a plugin whose entry
 * threw must not have its quick save turn up on the player's save screen as a slot nobody made.
 */
function reserveDeclaredSaveIds(descriptors: readonly RuntimePluginDescriptor[], host: RuntimePluginHost | undefined): void {
    const reservations = host?.saveReservations;
    if (!reservations) {
        return;
    }
    for (const descriptor of descriptors) {
        // `?? []` because a descriptor built from a pack is parsed JSON, and a pack written before
        // this key existed has none.
        reservations.reserve(descriptor.manifest.contributes.reservedSaveIds ?? []);
    }
}

/**
 * Register every collected plugin widget renderer into the host registry.
 * Idempotent; never overrides a type the host (built-in) already provides.
 */
function applyRuntimeWidgetRenderers(registry: ElementRendererRegistry): void {
    for (const { renderer } of runtimeWidgetRenderers.values()) {
        const existing = registry.get(renderer.type);
        if (existing && existing.render !== renderer.render) {
            // Built-in renderers win; plugin types are prefix-namespaced so this
            // only happens on a stale registry re-application. The comparison holds
            // because the binding is built once, at registration.
            continue;
        }
        registry.register(renderer);
    }
}

/**
 * Bind one plugin widget renderer to the host's element renderer contract.
 *
 * The host props are narrowed on the way in, for the reason a node's execution context
 * is: passing them through would hand the plugin `hostAdapter`, and with it every host
 * API, none of which its manifest declared or the user approved. A widget legitimately
 * needs more than a node does - the element, the document around it, its children, the
 * row it is drawn in - and it needs one thing off the adapter, which is the ability to
 * raise its own event slots. That much is rebuilt here, bound to this element; see
 * {@link RuntimeWidgetRendererProps}.
 */
function bindWidgetRenderer(
    type: string,
    render: RuntimeWidgetRendererDef["render"],
    game: RuntimePluginGame,
    textSites: readonly UITextSite[] = [],
): ElementRendererDefinition {
    return {
        type,
        // Behind a boundary, and behind a component of its own so the boundary is above the throw:
        // a plugin's render runs inside the game's surface tree, and without one a widget that
        // throws unmounts the page it is on. See `WidgetRenderBoundary`.
        render: (props: ElementRendererProps) => React.createElement(
            WidgetRenderBoundary,
            { type },
            React.createElement(PluginWidgetRenderer, { render, props, game, textSites }),
        ),
    };
}

/**
 * Draws one plugin widget in a game. The props its manifest declares as words are handed over already
 * in the player's language (`useLocalizedWidgetSites`), and redrawn when the player changes it.
 */
function PluginWidgetRenderer({
    render,
    props,
    game,
    textSites,
}: {
    render: RuntimeWidgetRendererDef["render"];
    props: ElementRendererProps;
    game: RuntimePluginGame;
    textSites: readonly UITextSite[];
}): React.ReactElement | null {
    const element = useLocalizedWidgetSites(props.element, textSites);
    return render(narrowWidgetRendererProps(element === props.element ? props : { ...props, element }, game));
}

function narrowWidgetRendererProps(
    props: ElementRendererProps,
    game: RuntimePluginGame,
): RuntimeWidgetRendererProps {
    return {
        element: props.element,
        surface: props.surface,
        document: props.document,
        children: props.children,
        instanceKey: props.instanceKey,
        listItemScope: props.listItemScope ?? null,
        renderChildren: props.renderChildren,
        runtimeData: props.runtimeData,
        // The element tree's binding, narrowed: this element in the row and the placement it is
        // drawn in. Rebuilt here from the host's runtime it carried the row but not the placement,
        // and an event from a plugin widget inside a card never found the card's graph.
        dispatchEvent: narrowWidgetEventDispatchForPlugin(props.dispatchEvent),
        game,
    };
}

async function loadRuntimePlugin(
    descriptor: RuntimePluginDescriptor,
    options: RuntimePluginLoaderOptions,
): Promise<RuntimePluginLoadResult> {
    const pluginId = descriptor.plugin.id;
    const pluginName = descriptor.manifest.name || pluginId;
    // The row shapes are the manifest's, not the entry's: a list given one draws from it whether or
    // not the entry below loads, the way it draws from the engine's own shapes.
    registerPluginUIStructs(pluginId, descriptor.manifest.contributes?.structs);
    try {
        const mod = await import(descriptor.entryUrl) as RuntimePluginModule;
        const definition = mod.default ?? mod.plugin;
        if (!isRuntimePluginDefinition(definition)) {
            throw new Error("Runtime plugin entry must default-export defineRuntimePlugin({ setup })");
        }
        await definition.setup(createRuntimePluginApp(descriptor, options));
        options.log("info", `[plugin:${pluginId}] runtime entry loaded`);
        return { pluginId, pluginName, ok: true };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        options.log("error", `[plugin:${pluginId}] runtime entry failed: ${message}`);
        return { pluginId, pluginName, ok: false, error: message };
    }
}

function createRuntimePluginApp(
    descriptor: RuntimePluginDescriptor,
    options: RuntimePluginLoaderOptions,
): RuntimePluginApp {
    const pluginId = descriptor.plugin.id;
    const registerNode = (def: RuntimeBlueprintNodeDef): void => {
        const type = typeof def?.type === "string" ? def.type.trim() : "";
        if (!type || typeof def.execute !== "function") {
            throw new Error("Runtime blueprint node requires a type and an execute function");
        }
        if (!type.startsWith(`${pluginId}.`)) {
            throw new Error(`Blueprint node type must be prefixed with plugin id: ${pluginId}`);
        }
        if (!descriptor.manifest.contributes.blueprintNodes.includes(type)) {
            throw new Error(
                `Blueprint node type is not declared in manifest contributes.blueprintNodes: ${type}. ` +
                "Declare it so Studio can statically validate projects that use it.",
            );
        }
        const existingOwner = runtimeNodeOwners.get(type);
        if (behaviorNodeRegistry.get(type) && existingOwner !== pluginId) {
            throw new Error(`Blueprint node type already registered by another owner: ${type}`);
        }
        behaviorNodeRegistry.register({
            type,
            displayName: def.displayName ?? type,
            // The host context is narrowed on the way in. Passing it through
            // would hand the plugin `hostAdapter`, and with it every host API,
            // none of which its manifest declared or the user approved.
            execute: hostCtx => def.execute({
                params: hostCtx.params,
                resolveInput: hostCtx.resolveInput,
                eventName: hostCtx.eventName,
                eventPayload: hostCtx.eventPayload,
                signal: hostCtx.signal,
                game,
            }),
        }, { quietOverwrite: existingOwner === pluginId });
        runtimeNodeOwners.set(type, pluginId);
    };

    const registerWidget = (def: RuntimeWidgetRendererDef): void => {
        const type = typeof def?.type === "string" ? def.type.trim() : "";
        if (!type || typeof def.render !== "function") {
            throw new Error("Runtime widget renderer requires a type and a render function");
        }
        if (!type.startsWith(`${pluginId}.`)) {
            throw new Error(`Widget type must be prefixed with plugin id: ${pluginId}`);
        }
        if (!descriptor.manifest.contributes.widgets.includes(type)) {
            throw new Error(
                `Widget type is not declared in manifest contributes.widgets: ${type}. ` +
                "Declare it so Studio can statically validate projects that use it.",
            );
        }
        const existing = runtimeWidgetRenderers.get(type);
        if (existing && existing.ownerPluginId !== pluginId) {
            throw new Error(`Widget type already registered by another owner: ${type}`);
        }
        const sanitized = sanitizeContributedWidgetLogicApi(pluginId, def.logicApi);
        for (const problem of sanitized.problems) {
            log(
                "warning",
                `widget ${type}, event "${problem.eventId}": ${problem.message}. A widget event names the head `
                    + "nodes that start on it in `headNodeTypes`: a built-in widget event head, or a node type "
                    + "this plugin registers.",
            );
        }
        for (const problem of scriptEventsOfContributedLogicApi(sanitized.logicApi).problems) {
            log("warning", `widget ${type}, event "${problem.eventId}": ${problem.message}.`);
        }
        // From the manifest, which the packed descriptor carries, rather than from the def: the studio
        // entry's widget is edited by the same declaration, so the two cannot disagree. A manifest
        // packed by an older Studio has none, and the widget is drawn with its props as they are.
        const textSites = uiTextSitesFromPluginDeclaration(type, descriptor.manifest.contributes.widgetText?.[type]);
        runtimeWidgetRenderers.set(type, {
            ownerPluginId: pluginId,
            renderer: bindWidgetRenderer(type, def.render, game, textSites),
            logicApi: sanitized.logicApi,
            textSites,
        });
        notifyContributedWidgetsChanged();
    };

    const registerInlineTextEffect = (def: RuntimeInlineTextEffectDef): void => {
        const id = typeof def?.id === "string" ? def.id.trim() : "";
        if (!id || typeof def.render !== "function") {
            throw new Error("Runtime inline text effect requires an id and a render function");
        }
        if (!id.startsWith(`${pluginId}.`)) {
            throw new Error(`Inline text effect id must be prefixed with plugin id: ${pluginId}`);
        }
        // `?? []` because a descriptor built from a pack is parsed JSON, and a pack written before
        // this key existed has none.
        if (!(descriptor.manifest.contributes.inlineTextEffects ?? []).includes(id)) {
            throw new Error(
                `Inline text effect is not declared in manifest contributes.inlineTextEffects: ${id}. ` +
                "Declare it so Studio can ship the plugin with projects that use it.",
            );
        }
        // Throws when another plugin already drew this id, as the widget registration does.
        registerInlineTextEffectRenderer(pluginId, { ...def, id });
    };

    const registerStoryAction = (def: RuntimeStoryActionDef): void => {
        const id = typeof def?.id === "string" ? def.id.trim() : "";
        if (!id || typeof def.run !== "function") {
            throw new Error("Runtime story action requires an id and a run function");
        }
        // The same ownership rule as everything else a plugin contributes, and the studio entry's
        // `story.actions.register` enforces it on the other half of the pair. It also keeps one
        // plugin from answering rows another plugin's action wrote.
        if (!id.startsWith(`${pluginId}.`)) {
            throw new Error(`Story action id must be prefixed with plugin id: ${pluginId}`);
        }
        const existingOwner = getStoryPluginActionOwner(id);
        if (existingOwner && existingOwner !== pluginId) {
            throw new Error(`Story action already registered by another owner: ${id}`);
        }
        registerStoryPluginAction({ id, run: ctx => def.run(ctx) }, pluginId, game);
    };

    const readData = <T,>(namespace: string): T | null => {
        const key = typeof namespace === "string" ? namespace.trim() : "";
        if (!key) {
            return null;
        }
        // Mirror the registration guards: reading an undeclared namespace is an
        // authoring mistake, but unlike registration it must not kill the game -
        // surface it as a warning and degrade to "no data".
        if (!descriptor.manifest.contributes.runtimeData.includes(key)) {
            options.log(
                "warning",
                `[plugin:${pluginId}] storage namespace is not declared in manifest contributes.runtimeData: ${key}. ` +
                "Declare it so Studio publishes it with the game.",
            );
            return null;
        }
        const value = descriptor.data?.[key];
        return value === undefined ? null : (value as T);
    };

    const readConfig = (key: string): string | null => {
        const name = typeof key === "string" ? key.trim() : "";
        if (!name) {
            return null;
        }
        const declared = descriptor.manifest.contributes.buildConfig.find(field => field.key === name);
        if (!declared) {
            // Same treatment as an undeclared storage namespace: an authoring mistake worth saying
            // out loud, but a game must not die because a plugin asked for the wrong key.
            options.log(
                "warning",
                `[plugin:${pluginId}] build config field is not declared in manifest contributes.buildConfig: ${name}. `
                + "Declare it so the build can ask the author for a value.",
            );
            return null;
        }
        if (declared.type === "secret") {
            // The record below cannot hold one - the build never puts a secret in it - so this only
            // explains the null. What the project stores for a secret is a handle, and the value it
            // names never leaves the machine that typed it.
            options.log(
                "warning",
                `[plugin:${pluginId}] build config field "${name}" is a secret; its value stays on the `
                + "machine that entered it and is not in this build.",
            );
            return null;
        }
        // The plugin's own entry, and only ever that: `buildConfig` is per pack entry, so there is
        // no key here that could name another plugin's value.
        return descriptor.buildConfig?.[name] ?? null;
    };

    const log = (level: RuntimePluginLogLevel, message: string): void =>
        options.log(level, `[plugin:${pluginId}] ${message}`);

    const game: RuntimePluginGame = {
        blueprintNodes: {
            register: registerNode,
            registerMany: defs => {
                for (const def of defs) {
                    registerNode(def);
                }
            },
        },
        widgets: {
            register: registerWidget,
            registerMany: defs => {
                for (const def of defs) {
                    registerWidget(def);
                }
            },
        },
        inlineTextEffects: {
            register: registerInlineTextEffect,
            registerMany: defs => {
                for (const def of defs) {
                    registerInlineTextEffect(def);
                }
            },
        },
        storyActions: {
            register: registerStoryAction,
            registerMany: defs => {
                for (const def of defs) {
                    registerStoryAction(def);
                }
            },
        },
        data: { readJson: readData },
        config: { get: readConfig },
        log,
        ...buildCapabilityDomains(descriptor, options.host ?? {}, pluginId, log),
    };

    return {
        plugin: descriptor.plugin,
        manifest: descriptor.manifest,
        game,
    };
}

/**
 * Whether an unprefixed persistence key belongs to this plugin's own id
 * namespace.
 *
 * The `.` matters: a bare `startsWith(pluginId)` would let `acme.gallery` read
 * `acme.gallery-evil.secret`, which is a different plugin.
 */
function ownsLegacyKey(pluginId: string, key: string): boolean {
    return key === pluginId || key.startsWith(`${pluginId}.`);
}

/**
 * Assemble the capability-gated half of `app.game`.
 *
 * A domain appears only when the manifest declared it *and* this environment can
 * back it. Both halves matter: the first is the user's approval, the second is
 * physical reality (a browser has no child process). Anything missing is left
 * off the object entirely rather than stubbed with a thrower, so `if
 * (app.game.store)` is the honest test and a plugin written against a desktop
 * shell degrades on the web instead of crashing.
 */
function buildCapabilityDomains(
    descriptor: RuntimePluginDescriptor,
    host: RuntimePluginHost,
    pluginId: string,
    log: (level: RuntimePluginLogLevel, message: string) => void,
): Partial<RuntimePluginGame> {
    const declared = new Set<PluginRuntimeCapability>(descriptor.manifest.contributes.runtimeCapabilities);
    const domains: Partial<RuntimePluginGame> = {};

    /** Declared but unbacked is worth saying out loud — it is why nothing happens. */
    const unavailable = (capability: string): void => log(
        "warning",
        `capability "${capability}" is declared but not available in this environment; `
        + "the matching app.game namespace is absent",
    );

    if (declared.has("store")) {
        const backend = host.store;
        if (!backend) {
            unavailable("store");
        } else {
            // Keys are namespaced here rather than in every backend, so the
            // desktop file store and the web IndexedDB store stay dumb.
            //
            // The separator is `-`, not `:`, and not `.`:
            //  - `:` is rejected outright by the persistence key validator
            //    (`^[a-zA-Z0-9]+([._-][a-zA-Z0-9]+)*$`), so every get/set threw
            //    and no plugin using `store` could persist anything at runtime.
            //    The editor hid it: `store` is absent there, and readers already
            //    degrade to "nothing stored".
            //  - `.` would validate, but a plugin id is itself dotted, so the
            //    prefix `narraleaf.gallery.` is a prefix of the legacy key
            //    `narraleaf.gallery.unlocked` too — `keys()` below would strip it
            //    and hand back the wrong name.
            const prefix = `${pluginId}-`;
            domains.store = {
                get: async <T,>(key: string) => {
                    const value = await backend.get(prefix + key);
                    if (value !== undefined && value !== null) {
                        return value as T;
                    }
                    // Before plugin storage existed, plugins wrote straight into
                    // the game's persistence under their own dotted key. Shipped
                    // games have players with data there — a gallery's unlocked
                    // artwork, for one — so a miss falls back to the unprefixed
                    // key. This widens nothing: the guard below only admits keys
                    // inside the plugin's own id namespace, which is exactly what
                    // the prefix already fences off.
                    if (!ownsLegacyKey(pluginId, key)) {
                        return null;
                    }
                    return (await backend.get(key) ?? null) as T | null;
                },
                set: (key, value) => backend.set(prefix + key, value),
                remove: async key => {
                    await backend.remove(prefix + key);
                    if (ownsLegacyKey(pluginId, key)) {
                        await backend.remove(key);
                    }
                },
                keys: async () => {
                    const stored = await backend.keys();
                    const own = stored
                        .filter(key => key.startsWith(prefix))
                        .map(key => key.slice(prefix.length));
                    const legacy = stored.filter(key => ownsLegacyKey(pluginId, key));
                    return [...new Set([...own, ...legacy])];
                },
            };
        }
    }

    if (declared.has("events")) {
        const backend = host.events;
        if (!backend) {
            unavailable("events");
        } else {
            domains.events = {
                on: (event, listener) => backend.on(event, listener),
                available: event => backend.supports(event),
            };
        }
    }

    if (declared.has("state.read")) {
        const backend = host.state;
        if (!backend) {
            unavailable("state.read");
        } else {
            domains.state = {
                get: <T,>(scope: Parameters<typeof backend.get>[0], key: string) =>
                    (backend.get(scope, key) ?? null) as T | null,
                onChange: listener => backend.onChange(listener),
                // Absent without `state.write`: reading a playthrough and
                // rewriting it are separate approvals.
                ...(declared.has("state.write")
                    ? { set: (scope, key, value) => backend.set(scope, key, value) }
                    : {}),
            };
        }
    }

    if (declared.has("saves.read")) {
        const backend = host.saves;
        if (!backend) {
            unavailable("saves.read");
        } else {
            const write = backend.write;
            const load = backend.load;
            domains.saves = {
                listIds: () => backend.listIds(),
                readMetadata: id => backend.readMetadata(id),
                // Both halves must line up: the capability approved *and* the
                // environment able to serve it.
                ...(declared.has("saves.write") && write ? { write: (id, metadata) => write(id, metadata) } : {}),
                ...(declared.has("saves.write") && load ? { load: (id: string) => load(id) } : {}),
            };
            if (declared.has("saves.write") && !(write && load)) {
                unavailable("saves.write");
            }
        }
    }

    if (declared.has("ui.overlay")) {
        const backend = host.overlay;
        if (!backend) {
            unavailable("ui.overlay");
        } else {
            domains.ui = { overlay: { mount: render => backend.mount(pluginId, render) } };
        }
    }

    if (declared.has("assets")) {
        const backend = host.assets;
        if (!backend) {
            unavailable("assets");
        } else {
            domains.assets = { url: assetId => backend.url(assetId) };
        }
    }

    if (declared.has("locale")) {
        const backend = host.locale;
        if (!backend) {
            unavailable("locale");
        } else {
            domains.locale = {
                get current() {
                    return backend.current();
                },
                onChange: listener => backend.onChange(listener),
                text: key => backend.text(key),
                // The plugin's own id, never one it names: it reads back only the words it offered.
                words: (id, text) => backend.words(pluginId, id, text),
            };
        }
    }

    if (declared.has("diagnostics")) {
        const backend = host.diagnostics;
        if (!backend) {
            unavailable("diagnostics");
        } else {
            // No `unavailable` for "the game has not started yet": every reader here answers null
            // until a session exists, which is a state a plugin polling for numbers meets on every
            // launch and must handle anyway. Withholding the member instead would make a normal
            // moment indistinguishable from a shell that cannot report at all.
            domains.diagnostics = { imageCache: () => backend.imageCache() };
        }
    }

    if (declared.has("process.memory")) {
        const backend = host.process;
        if (!backend) {
            // The web export: one tab of somebody else's browser, with no processes of its own.
            unavailable("process.memory");
        } else {
            domains.process = { memory: () => backend.memory() };
        }
    }

    if (declared.has("menu")) {
        const backend = host.menu;
        if (!backend) {
            // Not every shell has a bar, and this is the one place that difference is reported.
            // Absent rather than throwing: a plugin whose menu is its whole point still has to load
            // on the web export, where it simply has nowhere to put one.
            unavailable("menu");
        } else {
            // A label's own words are named by the plugin's id for them; qualified here with this
            // plugin, so the bar reads back only words this plugin offered.
            domains.menu = { set: spec => backend.set(qualifyGameMenuWords(spec, pluginId)) };
        }
    }

    if (declared.has("story.compile")) {
        // No host backend to check, unlike every domain above: the pass registry is a module
        // singleton in this same bundle (a game environment loads its plugins once and never
        // unloads them), and the compiler reads it directly. So the capability is the only gate,
        // and there is no environment in which it is declared but unavailable.
        domains.story = {
            registerCompilePass: pass => {
                const passId = typeof pass?.id === "string" ? pass.id.trim() : "";
                if (!passId) {
                    throw new Error("Story compile pass requires an id");
                }
                if (passId !== pluginId && !passId.startsWith(`${pluginId}.`)) {
                    // The same ownership rule every contributed identifier follows. It matters more
                    // here than elsewhere: pass ids are the registry's idempotency key, so an
                    // unprefixed one lets a plugin silently suppress another plugin's pass by
                    // registering first under the same name.
                    throw new Error(`Story compile pass id must be prefixed with the plugin id: ${passId}`);
                }
                if (typeof pass.scene !== "function") {
                    throw new Error(`Story compile pass requires a scene(ctx) function: ${passId}`);
                }
                registerStoryCompilePass({ id: passId, scene: ctx => pass.scene(ctx) }, pluginId);
            },
        };
    }

    // No capability string for external links either, and for the same reason as sidecars:
    // declaring the patterns in `contributes.externalLinks` is the request, and the install prompt
    // names them one by one.
    //
    // Nothing is decided here. The patterns are not even read: the process that opens the address
    // reads them out of the pack the player installed, because a check the renderer made would be a
    // check an author's own plugin code sits next to. What this does is hand over the plugin's id,
    // which is what lets the far side ask about the right plugin's declaration.
    //
    // `?? []` because a descriptor built from a pack is parsed JSON, and a pack produced before
    // this field existed simply has no key there. A missing declaration is "declares nothing",
    // which is the same answer as an empty one - and a throw here would take the whole plugin down
    // with it, on every game shipped before this feature.
    if ((descriptor.manifest.contributes.externalLinks ?? []).length > 0) {
        const backend = host.navigation;
        if (!backend) {
            unavailable("externalLinks");
        } else {
            domains.navigation = {
                openExternal: request => backend.openExternal(pluginId, request),
            };
        }
    }

    // No capability string for sidecars: declaring one in `contributes.sidecars`
    // is the request, and the install prompt names it by id and platform.
    const sidecarIds = descriptor.manifest.contributes.sidecars.map(sidecar => sidecar.id);
    if (sidecarIds.length > 0) {
        const backend = host.sidecar;
        if (!backend) {
            log("info", "sidecars are not available in this environment (web and mobile shells have no child processes)");
        } else {
            domains.sidecar = {
                available: sidecarId => sidecarIds.includes(sidecarId) && backend.available(pluginId, sidecarId),
                status: sidecarId => {
                    if (!sidecarIds.includes(sidecarId)) {
                        return { available: false, reason: "sidecar is not declared in the plugin manifest" };
                    }
                    return backend.status(pluginId, sidecarId);
                },
                start: async (sidecarId: string): Promise<RuntimePluginSidecarHandle> => {
                    if (!sidecarIds.includes(sidecarId)) {
                        throw new Error(
                            `Sidecar is not declared in manifest contributes.sidecars: ${sidecarId}`,
                        );
                    }
                    await backend.start(pluginId, sidecarId);
                    return {
                        request: <T,>(method: string, params?: unknown) =>
                            backend.request(pluginId, sidecarId, method, params) as Promise<T>,
                        notify: (method, params) => backend.notify(pluginId, sidecarId, method, params),
                        onEvent: listener => backend.onEvent(pluginId, sidecarId, listener),
                        onExit: listener => backend.onExit(pluginId, sidecarId, listener),
                        stop: () => backend.stop(pluginId, sidecarId),
                    };
                },
            };
        }
    }

    return domains;
}
