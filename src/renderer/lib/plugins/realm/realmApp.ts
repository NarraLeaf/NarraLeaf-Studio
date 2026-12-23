/**
 * The plugin's end of a plugin realm: the `app` a plugin's `setup` is handed when it runs in a
 * frame of its own.
 *
 * It has the shape of the `PluginApp` Studio builds in its own page, and none of its substance:
 * every member either reads the mirror Studio keeps up to date here, or sends a message to the
 * table in `host.ts`. A plugin written against `narraleaf-studio/plugin` keeps calling the same
 * members and getting the same answers; what it can no longer do is hand Studio something to run
 * inside Studio's page.
 *
 * This file is bundled into the frame. It may import types from anywhere and code from nowhere
 * outside this folder - anything else it pulled in would be Studio's own page code, running where
 * a plugin can reach it.
 */

import type {
    Asset,
    AssetType,
    PluginApp,
    PluginBlueprintNodeDef,
    PluginCleanup,
    PluginFreezeReason,
    PluginInlineTextEffectDef,
    PluginMessageBundle,
    PluginReference,
    PluginTranslator,
    PluginWordsSource,
    BlueprintInspectorParamSelectOption,
} from "@/plugin";
import type { EditorTabDefinition, PanelDefinition } from "@/apps/workspace/registry/types";
import type { PluginActionDefinition, PluginActionGroup, PluginActionMenuItem, PluginKeybinding } from "../pluginWhen";
import { assertWhenKey, assertWhenValue, parseWhen } from "./when";
import type { TestDefinition } from "@/lib/testing/types";
import type { StoryPluginActionRegistration } from "@/lib/workspace/services/services";
import type {
    PluginTextEditorActionDef,
    PluginTextEditorPreviewDef,
} from "@/lib/workspace/services/ui/textEditorContributions";
import type { RuntimePluginGame, RuntimePluginLogLevel } from "@/lib/ui-editor/runtime/plugins/runtimePluginApi";
import type { RealmEndpoint } from "./endpoint";
import {
    PRIVILEGED_SUBSCRIPTIONS,
    REALM_REFUSALS,
    type RealmComponentRef,
    type RealmIcon,
    type RealmInit,
    type RealmMirror,
    type RealmNodeExecution,
    type RealmRegistration,
    type RealmTextEditorActionCall,
    type RealmStoryBlockRequest,
} from "./protocol";

export type RealmPluginApp = {
    app: PluginApp;
    /** What Studio sent with the app; see {@link RealmInit}. */
    init: RealmInit;
    /**
     * Resolves once Studio has accepted everything the plugin registered so far, and rejects with
     * the first refusal. A registration is a message, so an undeclared id or a duplicate cannot
     * throw inside `setup` the way it does in Studio's own page; the loader awaits this after
     * `setup` returns, which is where such a failure is reported from. A refusal after that has no
     * loader to report it, and is written to Studio's log with what was refused.
     */
    settled(): Promise<void>;
};

/**
 * What keeps the plugin's components and draws its icons; see `frame/views.tsx`. Handed in rather
 * than imported so that this file stays free of React and of the DOM.
 */
export type RealmViewRegistry = {
    /** The number a definition carries in place of the component. The same one for the same component. */
    component(component: unknown): RealmComponentRef;
    /** An icon as markup, or nothing when what the plugin gave does not draw one. */
    icon(node: unknown): RealmIcon | undefined;
};

export type RealmPluginAppOptions = {
    views?: RealmViewRegistry;
    /** Called with the words Studio's bundled components say, at the start and when they change. */
    onKitWords?: (words: Record<string, string>) => void;
};

const INTERPOLATION = /\{(\w+)\}/g;

function interpolate(template: string, params?: Record<string, string | number>): string {
    if (!params) {
        return template;
    }
    return template.replace(INTERPOLATION, (match, name: string) => (name in params ? String(params[name]) : match));
}

/** A locale `Intl` accepts. A plugin-provided language code need not be one. */
function intlLocale(locale: string): string {
    try {
        return Intl.getCanonicalLocales(locale)[0] ?? "en";
    } catch {
        return "en";
    }
}

function refuse(message: string): never {
    throw new Error(message);
}

export async function createRealmPluginApp(
    endpoint: RealmEndpoint,
    options: RealmPluginAppOptions = {},
): Promise<RealmPluginApp> {
    const views: RealmViewRegistry = options.views ?? {
        component: () => refuse("This plugin frame has nowhere to draw a component"),
        icon: () => undefined,
    };
    let mirror: RealmMirror;
    const localeListeners = new Set<(locale: string) => void>();
    const freezeListeners = new Set<(frozen: boolean, reason: PluginFreezeReason | null) => void>();
    const activeReferenceListeners = new Set<(reference: PluginReference | null) => void>();
    /** Re-run when the editor language changes: registrations whose words were read off getters. */
    const relocalize = new Set<() => void>();

    endpoint.expose({
        "mirror.update": (changed: Partial<RealmMirror>) => {
            if (!mirror) {
                return;
            }
            const localeBefore = mirror.locale;
            const frozenBefore = mirror.frozen;
            const reasonBefore = mirror.freezeReason;
            mirror = { ...mirror, ...changed };
            if (changed.kitWords) {
                options.onKitWords?.(mirror.kitWords);
            }
            if (mirror.frozen !== frozenBefore || mirror.freezeReason !== reasonBefore) {
                for (const listener of [...freezeListeners]) {
                    listener(mirror.frozen, mirror.freezeReason);
                }
            }
            if (mirror.locale !== localeBefore) {
                for (const rerun of [...relocalize]) {
                    rerun();
                }
                for (const listener of [...localeListeners]) {
                    listener(mirror.locale);
                }
            }
            if (Object.hasOwn(changed, "activeReference")) {
                for (const listener of [...activeReferenceListeners]) {
                    listener(mirror.activeReference);
                }
            }
        },
    });

    const init = await endpoint.call<RealmInit>("init");
    mirror = init.mirror;
    options.onKitWords?.(mirror.kitWords);
    const pluginId = init.plugin.id;

    const warned = new Set<string>();
    const warnOnce = (key: string, message: string): void => {
        if (warned.has(key)) {
            return;
        }
        warned.add(key);
        console.warn(`[plugin:${pluginId}] ${message}`);
    };

    const log = (level: RuntimePluginLogLevel, message: string): void => endpoint.send("log", level, message);

    /** Registrations Studio has not accepted yet, and the ones refused before `settled` reported them. */
    const unsettled = new Set<Promise<unknown>>();
    let loaded = false;
    /**
     * The take-backs still waiting to learn which registration they are about; settles when all of
     * them have gone out. Null when there are none, which is nearly always.
     *
     * Studio takes a registration back by the id it was made with. A plugin that refreshes a label
     * says `stop(); stop = register({ id, ... })` with the same id, so the take-back has to reach
     * Studio before the registration that follows it - or it takes the new one away.
     */
    let takingBack: Promise<unknown> | null = null;
    /** Send something after every take-back the plugin asked for before it: at once, unless one waits. */
    const inOrder = <T,>(send: () => Promise<T>): Promise<T> => (takingBack ? takingBack.then(send) : send());

    /** What a refused registration was, for a message: the member it was made with and the ids it gave. */
    const describeCall = (method: string, args: readonly unknown[]): string => {
        const definitions = Array.isArray(args[0]) ? args[0] as unknown[] : [args[0]];
        const names = definitions.flatMap(definition => {
            if (typeof definition === "string") {
                return [definition];
            }
            const { id, type, name } = (typeof definition === "object" && definition !== null ? definition : {}) as Record<string, unknown>;
            const named = id ?? type ?? name;
            return typeof named === "string" ? [named] : [];
        });
        const member = method.startsWith("privileged.") ? `app.${method}` : `app.services.${method}`;
        const shown = names.slice(0, 5).map(name => JSON.stringify(name));
        return `${member}(${[...shown, ...(names.length > 5 ? ["…"] : [])].join(", ")})`;
    };
    /** Ask Studio to register or open something. */
    const ask = <T,>(method: string, ...args: unknown[]): Promise<T> => {
        const answer = inOrder(() => endpoint.call<T>(method, ...args));
        unsettled.add(answer);
        answer.then(
            () => unsettled.delete(answer),
            error => {
                // Before the plugin has loaded the loader reports it, through `settled`. After, the
                // call has long returned and nobody is waiting: said here, or it is said nowhere.
                if (loaded) {
                    unsettled.delete(answer);
                    log("error", `${describeCall(method, args)} was refused: ${error instanceof Error ? error.message : String(error)}`);
                }
            },
        );
        return answer;
    };
    const disposer = (token: Promise<RealmRegistration>): PluginCleanup => {
        let accepted: RealmRegistration | undefined;
        let done = false;
        token.then(value => {
            accepted = value;
        }, () => undefined);
        return () => {
            if (done) {
                return;
            }
            done = true;
            if (accepted !== undefined) {
                endpoint.send("dispose", accepted);
                return;
            }
            // Studio has not said yet which registration this is. What the plugin registers next
            // waits for that answer, so the order it wrote is the order Studio sees.
            const all = Promise.all([
                takingBack,
                token.then(value => endpoint.send("dispose", value), () => undefined),
            ]);
            takingBack = all;
            void all.then(() => {
                if (takingBack === all) {
                    takingBack = null;
                }
            });
        };
    };
    /** Register something with Studio and answer, at once, with the function that takes it back. */
    const register = (method: string, ...args: unknown[]): PluginCleanup =>
        disposer(ask<RealmRegistration>(method, ...args));

    // --- shaping definitions for the crossing ------------------------------------------------

    /**
     * `when` crosses as the text it was written as, and is read here first: a mistake in it is
     * then thrown from the plugin's own call, where its author will look, rather than reported
     * from Studio's side after the registration has already answered.
     *
     * A function cannot cross in any useful way - Studio asks `when` synchronously, while it
     * draws - and offering the contribution always instead would show an action in exactly the
     * places its author said it does not belong. So it is refused.
     */
    const expression = (when: unknown, whose: string): { when?: string } => {
        if (when === undefined) {
            return {};
        }
        if (typeof when !== "string") {
            throw new TypeError(
                `${whose} \`when\` is an expression in a plugin that runs in a frame of its own - "focus.area == 'editor'" - not a function. `
                + "Keep what it depends on in a context key: app.services.ui.context.set(key, value).",
            );
        }
        parseWhen(when);
        return { when };
    };
    const plainAction = (action: PluginActionDefinition): Record<string, unknown> => {
        const { icon, when, onClick, ...rest } = action;
        return { ...rest, ...expression(when, "An action's"), icon: views.icon(icon), onClick: () => onClick(detachedWorkspace as never) };
    };
    const plainMenuItem = (item: PluginActionMenuItem): Record<string, unknown> => {
        if ("separator" in item && item.separator === true) {
            return { ...item };
        }
        if ("items" in item && Array.isArray(item.items)) {
            const { icon, items, ...rest } = item;
            return { ...rest, icon: views.icon(icon), items: items.map(plainMenuItem) };
        }
        return plainAction(item as PluginActionDefinition);
    };
    const plainGroup = (group: PluginActionGroup): Record<string, unknown> => {
        const { icon, actions, items, ...rest } = group;
        return {
            ...rest,
            icon: views.icon(icon),
            ...(actions ? { actions: actions.map(item => plainMenuItem(item as PluginActionMenuItem)) } : {}),
            ...(items ? { items: items.map(plainMenuItem) } : {}),
        };
    };
    const plainKeybinding = (keybinding: PluginKeybinding): Record<string, unknown> => {
        const { when, handler, ...rest } = keybinding;
        return { ...rest, ...expression(when, "A keybinding's"), handler: () => handler({} as never) };
    };
    const plainTest = (definition: TestDefinition): Record<string, unknown> => {
        const { checkAvailability, parameters, ...rest } = definition;
        if (checkAvailability) {
            warnOnce("test.checkAvailability", "A test's checkAvailability is not asked of a plugin that runs in a frame of its own.");
        }
        return {
            ...rest,
            parameters: parameters?.map(parameter => {
                if (parameter.kind !== "select") {
                    return parameter;
                }
                warnOnce("test.options", "A select parameter's options are not asked of a plugin that runs in a frame of its own; the test is offered with none.");
                const { options: _options, ...plain } = parameter;
                return plain;
            }),
        };
    };
    /**
     * A panel, a tab and a preview keep their component here; what crosses is its number, and the
     * view Studio opens for it names that number back. See `frame/views.tsx`.
     */
    const plainPanel = (panel: PanelDefinition): Record<string, unknown> => {
        const { icon, component, railAction, ...rest } = panel;
        return {
            ...rest,
            icon: views.icon(icon),
            ...(component ? { component: views.component(component) } : {}),
            ...(railAction ? { railAction: () => railAction(detachedWorkspace as never) } : {}),
        };
    };
    const plainTab = (tab: EditorTabDefinition): Record<string, unknown> => {
        const { icon, component, ...rest } = tab;
        return { ...rest, icon: views.icon(icon), component: views.component(component) };
    };
    const plainPreview = (def: PluginTextEditorPreviewDef): Record<string, unknown> => {
        const { icon, component, ...rest } = def;
        return { ...rest, icon: views.icon(icon), component: views.component(component) };
    };
    const plainTextEditorAction = (def: PluginTextEditorActionDef): Record<string, unknown> => {
        const { icon, run, ...rest } = def;
        return {
            ...rest,
            icon: views.icon(icon),
            run: async (call: RealmTextEditorActionCall): Promise<string | undefined> => {
                let text = call.text;
                let changed = false;
                await run({
                    assetId: call.assetId,
                    fileName: call.fileName,
                    encoding: call.encoding as never,
                    getText: () => text,
                    setText: next => {
                        text = next;
                        changed = true;
                    },
                });
                return changed ? text : undefined;
            },
        };
    };

    /** What an action's `onClick` is handed in place of the workspace, which lives in Studio's page. */
    const detachedWorkspace = Object.freeze({
        getContext: () => refuse(
            `Plugin "${pluginId}" runs in a frame of its own and is not handed the workspace. `
            + "Use app.services.*, or app.privileged.* for permission-checked file access.",
        ),
    });

    /**
     * The `game` a node's execute sees while it runs in the editor: the same empty environment
     * Studio's own page gives a plugin node there, built here because it is made of functions.
     */
    const gameOnly = (namespace: string) => (): never => refuse(
        `[plugin:${pluginId}] app.game.${namespace} is only available in a game runtime entry.`,
    );
    const editorGame: RuntimePluginGame = {
        blueprintNodes: { register: gameOnly("blueprintNodes"), registerMany: gameOnly("blueprintNodes") },
        widgets: { register: gameOnly("widgets"), registerMany: gameOnly("widgets") },
        inlineTextEffects: { register: gameOnly("inlineTextEffects"), registerMany: gameOnly("inlineTextEffects") },
        storyActions: { register: gameOnly("storyActions"), registerMany: gameOnly("storyActions") },
        data: {
            readJson: () => {
                log("warning", "app.game.data is not readable in the editor; read the authored copy through app.services.storage.");
                return null;
            },
        },
        config: {
            get: () => {
                log("warning", "app.game.config is only readable in a build.");
                return null;
            },
        },
        log,
    };
    const plainNode = (def: PluginBlueprintNodeDef): Record<string, unknown> => ({
        ...def,
        execute: (call: RealmNodeExecution) => def.execute({
            params: call.params,
            resolveInput: pinId => call.inputs[pinId],
            eventName: call.eventName,
            eventPayload: call.eventPayload,
            signal: call.signal,
            game: editorGame,
        }),
    });

    /**
     * A story action. Its two functions are the plugin's code, which Studio calls across the
     * channel: for a row's block, with the ids Studio made for it, and for what a row reads as.
     */
    const plainStoryAction = (registration: StoryPluginActionRegistration): Record<string, unknown> => {
        const { createBlock, describe, ...rest } = registration ?? ({} as StoryPluginActionRegistration);
        if (typeof createBlock !== "function") {
            throw new Error(`Plugin action must supply createBlock: ${String(rest.id ?? "")}`);
        }
        return {
            ...rest,
            createBlock: (request: RealmStoryBlockRequest) => {
                const ids = [...request.ids];
                return createBlock({
                    // Studio's ids first. A block that wants more than were sent gets ones made
                    // here, which are as unlikely to be taken.
                    generateId: () => ids.shift() ?? crypto.randomUUID(),
                    ...(request.initialText !== undefined ? { initialText: request.initialText } : {}),
                });
            },
            ...(typeof describe === "function"
                ? { describe: (params: Record<string, unknown>) => describe(params) ?? null }
                : {}),
        };
    };

    // --- values Studio would ask for synchronously, pushed instead ---------------------------

    const selectSources = new Set<{ provider: () => BlueprintInspectorParamSelectOption[]; token: Promise<RealmRegistration> }>();

    // --- privileged ---------------------------------------------------------------------------

    const subscriptions = new Set(PRIVILEGED_SUBSCRIPTIONS);
    const privileged: Record<string, unknown> = {};
    for (const path of init.privilegedMethods) {
        const parts = path.split(".");
        let node = privileged;
        for (const part of parts.slice(0, -1)) {
            node = (node[part] ??= {}) as Record<string, unknown>;
        }
        const method = `privileged.${path}`;
        node[parts[parts.length - 1]] = subscriptions.has(path)
            ? (handler: unknown) => {
                const cancel = disposer(ask<RealmRegistration>(method, handler));
                return { cancel: () => void cancel() };
            }
            : (...args: unknown[]) => endpoint.call(method, ...args);
    }

    // --- the app ------------------------------------------------------------------------------

    const translator = (bundle: PluginMessageBundle): PluginTranslator => {
        const fallback = bundle.fallbackLocale ?? Object.keys(bundle.messages)[0] ?? "";
        return {
            get locale() {
                return mirror.locale;
            },
            t: (key, params) => interpolate(
                bundle.messages[mirror.locale]?.[key] ?? bundle.messages[fallback]?.[key] ?? key,
                params,
            ),
        };
    };

    const registerInlineTextEffects = (method: string, payload: () => PluginInlineTextEffectDef | PluginInlineTextEffectDef[]): PluginCleanup => {
        // Labels are often getters over the plugin's translator. They cross as the words they
        // answer with now, so the registration is made again whenever the editor language changes.
        let current = register(method, payload());
        const rerun = (): void => {
            void current();
            current = register(method, payload());
        };
        relocalize.add(rerun);
        return () => {
            relocalize.delete(rerun);
            void current();
        };
    };

    /**
     * Panels, whose titles are often getters too. In Studio's own page a title is read as it is
     * drawn; here it crosses as the words it answered with, so when the language changes, panels
     * that now answer differently are registered again. The new registration goes before the old
     * one is taken back: it replaces the panel where it stands, and one the author hid stays hidden.
     */
    const registerPanels = (method: string, panels: readonly PanelDefinition[], payload: () => unknown): PluginCleanup => {
        const readTitles = (): string => JSON.stringify(panels.map(panel => panel.title));
        let titles = readTitles();
        let current = register(method, payload());
        const rerun = (): void => {
            const now = readTitles();
            if (now === titles) {
                return;
            }
            titles = now;
            const previous = current;
            current = register(method, payload());
            void previous();
        };
        relocalize.add(rerun);
        return () => {
            relocalize.delete(rerun);
            void current();
        };
    };

    const app: PluginApp = {
        plugin: init.plugin,
        manifest: init.manifest,
        privileged: privileged as PluginApp["privileged"],
        services: {
            storage: {
                readJson: namespace => endpoint.call("storage.readJson", namespace),
                writeJson: (namespace, data) => endpoint.call("storage.writeJson", namespace, data),
            },
            assets: {
                getMap: () => mirror.assets,
                list: <T extends AssetType>(type: T) => Object.values(mirror.assets[type] ?? {}) as never,
                get: <T extends AssetType>(type: T, assetId: string) => mirror.assets[type]?.[assetId] as never,
                fetch: asset => endpoint.call("assets.fetch", asset),
                createObjectUrl: async (asset: Asset) => {
                    const bytes = await endpoint.call<Uint8Array>("assets.readBytes", asset);
                    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
                    return URL.createObjectURL(new Blob([buffer]));
                },
                revokeObjectUrl: url => {
                    if (url.startsWith("blob:")) {
                        URL.revokeObjectURL(url);
                    }
                },
            },
            workspace: {
                get frozen() {
                    return mirror.frozen;
                },
                get freezeReason() {
                    return mirror.freezeReason;
                },
                onFreezeChange: listener => {
                    freezeListeners.add(listener);
                    return () => {
                        freezeListeners.delete(listener);
                    };
                },
                registerReloader: reload => register("workspace.registerReloader", reload),
            },
            i18n: {
                get locale() {
                    return mirror.locale;
                },
                onLocaleChange: listener => {
                    localeListeners.add(listener);
                    return () => {
                        localeListeners.delete(listener);
                    };
                },
                formatNumber: (value, options) => new Intl.NumberFormat(intlLocale(mirror.locale), options).format(value),
                formatDate: (value, options) => new Intl.DateTimeFormat(intlLocale(mirror.locale), options).format(value),
                formatList: (items, options) => new Intl.ListFormat(intlLocale(mirror.locale), options).format(items),
                createTranslator: translator,
            },
            agent: {
                registerTool: def => register("agent.registerTool", def),
                registerTools: defs => register("agent.registerTools", defs),
            },
            tests: {
                protocolVersion: init.testProtocolVersion,
                register: definition => register("tests.register", plainTest(definition)),
                registerMany: definitions => register("tests.registerMany", definitions.map(plainTest)),
            },
            textEditor: {
                registerLanguage: def => register("textEditor.registerLanguage", def),
                registerPreview: def => register("textEditor.registerPreview", plainPreview(def)),
                registerAction: def => register("textEditor.registerAction", plainTextEditorAction(def)),
            },
            ui: {
                panels: {
                    register: panel => registerPanels("ui.panels.register", [panel], () => plainPanel(panel)),
                    registerMany: panels => registerPanels("ui.panels.registerMany", panels, () => panels.map(plainPanel)),
                    show: panelId => endpoint.send("ui.panels.show", panelId),
                    hide: panelId => endpoint.send("ui.panels.hide", panelId),
                    toggle: panelId => endpoint.send("ui.panels.toggle", panelId),
                    isVisible: panelId => mirror.panelVisibility[panelId] ?? false,
                },
                actions: {
                    register: action => register("ui.actions.register", plainAction(action)),
                    registerMany: actions => register("ui.actions.registerMany", actions.map(plainAction)),
                    registerGroup: group => register("ui.actions.registerGroup", plainGroup(group)),
                },
                editors: {
                    open: (tab, groupId) => {
                        void ask("ui.editors.open", plainTab(tab as EditorTabDefinition), groupId);
                    },
                    // In order with the opening it may be about.
                    close: (tabId, groupId) => void inOrder(async () => endpoint.send("ui.editors.close", tabId, groupId)),
                },
                keybindings: {
                    register: keybinding => register("ui.keybindings.register", plainKeybinding(keybinding)),
                    registerMany: keybindings => register("ui.keybindings.registerMany", keybindings.map(plainKeybinding)),
                },
                context: {
                    // Checked here so a bad key throws where it was written; sent, not called, so
                    // it lands in order with the registrations around it and costs no reply.
                    set: (key, value) => {
                        assertWhenKey(key);
                        assertWhenValue(value);
                        endpoint.send("ui.context.set", key, value ?? null);
                    },
                },
                notifications: {
                    info: message => endpoint.send("ui.notifications.info", message),
                    success: message => endpoint.send("ui.notifications.success", message),
                    warning: message => endpoint.send("ui.notifications.warning", message),
                    error: message => endpoint.send("ui.notifications.error", message),
                },
            },
            widgets: {
                register: () => refuse(REALM_REFUSALS.widgets),
                registerMany: () => refuse(REALM_REFUSALS.widgets),
                get: type => mirror.widgetTypes.find(info => info.type === type),
                list: () => mirror.widgetTypes,
                has: type => mirror.widgetTypes.some(info => info.type === type),
            },
            inlineTextEffects: {
                register: def => registerInlineTextEffects("inlineTextEffects.register", () => def),
                registerMany: defs => registerInlineTextEffects("inlineTextEffects.registerMany", () => defs),
            },
            interface: {
                listSurfaces: () => mirror.surfaces,
                listGlobalFns: () => mirror.globalFns,
            },
            localization: {
                listKeys: () => mirror.localizationKeys,
                registerWords: (source: PluginWordsSource) => {
                    const token = ask<RealmRegistration>("localization.registerWords", [...source.list()]);
                    const unsubscribe = source.subscribe?.(() => {
                        void token
                            .then(value => endpoint.send("localization.updateWords", value, [...source.list()]))
                            .catch(() => undefined);
                    });
                    const dispose = disposer(token);
                    return () => {
                        unsubscribe?.();
                        void dispose();
                    };
                },
            },
            story: {
                listStories: () => mirror.stories,
                listScenes: storyId => endpoint.call("story.listScenes", storyId),
                actions: {
                    register: registration => register("story.actions.register", plainStoryAction(registration)),
                    registerMany: registrations => register("story.actions.registerMany", registrations.map(plainStoryAction)),
                },
            },
            references: {
                list: () => endpoint.call("references.list"),
                active: () => mirror.activeReference,
                onActiveChange: listener => {
                    activeReferenceListeners.add(listener);
                    return () => {
                        activeReferenceListeners.delete(listener);
                    };
                },
                onQuote: listener => register("references.onQuote", listener),
            },
            voice: {
                listUnits: localeCode => endpoint.call("voice.listUnits", localeCode),
            },
            blueprintNodes: {
                register: def => {
                    void ask("blueprintNodes.register", plainNode(def));
                },
                registerMany: defs => {
                    void ask("blueprintNodes.registerMany", defs.map(plainNode));
                },
                registerDynamicSelectOptionsSource: (sourceId, provider) => {
                    const token = ask<RealmRegistration>(
                        "blueprintNodes.registerDynamicSelectOptionsSource",
                        sourceId,
                        provider(),
                    );
                    const entry = { provider, token };
                    selectSources.add(entry);
                    const dispose = disposer(token);
                    return () => {
                        selectSources.delete(entry);
                        void dispose();
                    };
                },
                notifyDynamicSelectOptionsChanged: () => {
                    // Studio answers a select from the last list pushed, so the lists go first and
                    // the notice that makes it look again goes after them.
                    const pushes = [...selectSources].map(entry => entry.token
                        .then(value => endpoint.send("blueprintNodes.updateDynamicSelectOptions", value, entry.provider()))
                        .catch(() => undefined));
                    void Promise.all(pushes).then(() => endpoint.send("blueprintNodes.notifyDynamicSelectOptionsChanged"));
                },
            },
        },
    };

    return {
        app,
        init,
        settled: async () => {
            while (unsettled.size > 0) {
                const batch = [...unsettled];
                unsettled.clear();
                await Promise.all(batch);
            }
            loaded = true;
        },
    };
}
