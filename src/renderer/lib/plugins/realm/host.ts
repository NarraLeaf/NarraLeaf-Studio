/**
 * Studio's end of a plugin realm: the list of things a plugin in a frame of its own may ask for.
 *
 * The plugin's real `app` object - the one `createPluginApp` builds, with its registrations
 * tracked and its privileged facade bound to the plugin's own actor - stays here, in Studio's
 * page, and never crosses. What the frame holds is a look-alike (`realmApp.ts`) whose every
 * member ends in a message to one of the methods exposed below. So this table *is* the plugin's
 * reach: a member of `app` that is not named here cannot be used from a frame at all.
 *
 * Three kinds of member need more than passing the call along:
 *
 *  - **Synchronous reads** (`assets.getMap()`, `workspace.frozen`): sent ahead as a mirror and
 *    re-sent when they change. See {@link RealmMirror}.
 *  - **Values Studio asks a plugin for synchronously** (the words a plugin offers for translation,
 *    the options of a dynamic select): the plugin pushes them, and Studio answers from the last
 *    push.
 *  - **Registrations**: what comes back is a number. The realm hands it to `dispose`; the
 *    cleanup function itself stays here.
 *  - **Components** (a panel, an editor tab, a text preview): the component stays in the realm
 *    and a number names it. What Studio registers is a frame the realm draws in; see
 *    `hostViews.tsx`.
 */

import type { Asset, PluginApp, PluginBlueprintNodeDef, PluginCleanup, PluginWordsEntry } from "@/plugin";
// The enums come from where they are declared rather than through `@/plugin`, which would bring
// Studio's whole component kit along with them.
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { AssetSource } from "@/lib/workspace/services/assets/types";
import { PanelPosition } from "@/apps/workspace/registry/types";
import type { PanelDefinition } from "@/apps/workspace/registry/types";
import type { PluginActionDefinition, PluginActionGroup, PluginActionMenuItem, PluginKeybinding } from "../pluginWhen";
import { translate } from "@/lib/i18n";
import type { BlueprintInspectorParamSelectOption } from "@/lib/ui-editor/blueprint-nodes/types";
import type { TestDefinition } from "@/lib/testing/types";
import type { PluginTextEditorActionDef } from "@/lib/workspace/services/ui/textEditorContributions";
import type { RealmEndpoint, RealmMethod } from "./endpoint";
import { createPluginViewHost } from "./hostViews";
import {
    PRIVILEGED_SUBSCRIPTIONS,
    REALM_KIT_WORD_KEYS,
    REALM_NOTIFICATION_MAX_LENGTH,
    type RealmInit,
    type RealmMirror,
    type RealmMirrorKey,
    type RealmNodeExecution,
    type RealmRegistration,
    type RealmStoryBlockRequest,
    type RealmTextEditorActionCall,
    REALM_AUTHOR_ACT_MS,
    REALM_CLIPBOARD_MAX_LENGTH,
    REALM_CLIPBOARD_WRITE,
    REALM_STORY_BLOCK_IDS,
    REALM_STORY_ROW_WORDS_FRESH_MS,
    REALM_STORY_ROW_WORDS_MAX,
} from "./protocol";
import { blockLater } from "@/lib/story/pluginActionBlockLater";
import type { StoryPluginActionRegistration } from "@/lib/workspace/services/services";
import type { StoryBlock } from "@shared/types/story";

export type PluginRealmHost = {
    /**
     * Re-read the mirrored values and send the ones that changed.
     *
     * Runs by itself just before the plugin hears anything from Studio - a callback, or the answer
     * to a call - so plugin code reacting to Studio always reads current values. Call it as well
     * when something changes that a plugin may be showing without being told, which is what
     * keeps a plugin's own timers and listeners from reading stale ones.
     *
     * The asset catalogue is the exception to "re-read": it is large, so it is only compared
     * after {@link assetsChanged} says it moved.
     */
    refresh(): void;
    /** The asset catalogue changed; the next refresh sends it. */
    assetsChanged(): void;
    /** Take back everything the realm registered and stop following the workspace. */
    dispose(): void;
};

export type PluginRealmPanels = {
    /** The visibility of every panel, copied into the mirror for synchronous reads. */
    getVisibility(): Record<string, boolean>;
    /** Called when a panel opens, closes or is registered; returns an unsubscribe function. */
    onChange(listener: () => void): () => void;
};

export type PluginRealmHostOptions = {
    testProtocolVersion: number;
    /** The document Studio serves for a frame this plugin draws in; see `hostViews.tsx`. */
    viewUrl: string;
    log?: (level: "info" | "warning" | "error", message: string) => void;
    /** In place of the page's own clipboard, where there is none to write to. */
    writeClipboard?: (text: string) => Promise<void>;
    /** Panel state and changes, when the facade has a workspace to read them from. */
    panels?: PluginRealmPanels;
};

type RemoteFunction = (...args: unknown[]) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireFunction(value: unknown, what: string): RemoteFunction {
    if (typeof value !== "function") {
        throw new Error(`${what} must be a function`);
    }
    return value as RemoteFunction;
}

function requireRecord(value: unknown, what: string): Record<string, unknown> {
    if (!isRecord(value)) {
        throw new Error(`${what} must be an object`);
    }
    return value;
}

function requireList(value: unknown, what: string): unknown[] {
    if (!Array.isArray(value)) {
        throw new Error(`${what} must be a list`);
    }
    return value;
}

function requireString(value: unknown, what: string): string {
    if (typeof value !== "string" || value.length === 0) {
        throw new Error(`${what} must be a non-empty string`);
    }
    return value;
}

/**
 * Every function on the privileged facade, by dotted path.
 *
 * The facade is Studio's own object, a literal of nested literals (`privilegedFacade.ts`), so
 * walking it here names exactly the verbs it has - and a verb added there is reachable from a
 * realm without a second list to forget. Nothing the realm sends is used as a property name.
 */
function collectPrivilegedMethods(facade: unknown): Map<string, RemoteFunction> {
    const found = new Map<string, RemoteFunction>();
    const visit = (node: unknown, prefix: string, depth: number): void => {
        if (!isRecord(node) || depth > 4) {
            return;
        }
        for (const key of Object.keys(node)) {
            const value = node[key];
            const path = prefix ? `${prefix}.${key}` : key;
            if (typeof value === "function") {
                found.set(path, value as RemoteFunction);
            } else {
                visit(value, path, depth + 1);
            }
        }
    };
    visit(facade, "", 0);
    return found;
}

function readMirror(app: PluginApp, panels?: PluginRealmPanels): RealmMirror {
    const services = app.services;
    return {
        locale: services.i18n.locale,
        frozen: services.workspace.frozen,
        freezeReason: services.workspace.freezeReason,
        activeReference: services.references.active(),
        assets: services.assets.getMap(),
        panelVisibility: panels?.getVisibility() ?? {},
        stories: services.story.listStories(),
        surfaces: services.interface.listSurfaces(),
        globalFns: services.interface.listGlobalFns(),
        localizationKeys: services.localization.listKeys(),
        widgetTypes: services.widgets.list(),
        kitWords: Object.fromEntries(REALM_KIT_WORD_KEYS.map(key => [key, translate(key)])),
    };
}

/** A comparison that is cheap to write and exact for what the mirror holds, which is all JSON. */
function fingerprint(value: unknown): string {
    return JSON.stringify(value) ?? "undefined";
}

export function createPluginRealmHost(
    app: PluginApp,
    endpoint: RealmEndpoint,
    options: PluginRealmHostOptions,
): PluginRealmHost {
    const services = app.services;
    const pluginId = app.plugin.id;
    const log = options.log ?? (() => undefined);

    const registrations = new Map<RealmRegistration, PluginCleanup>();
    let nextRegistration = 1;
    const track = (cleanup: PluginCleanup): RealmRegistration => {
        const token = nextRegistration++;
        registrations.set(token, cleanup);
        return token;
    };
    const release = (token: unknown): void => {
        const cleanup = registrations.get(token as RealmRegistration);
        if (!cleanup) {
            return;
        }
        registrations.delete(token as RealmRegistration);
        void cleanup();
    };

    // When the author last pressed, typed or chose something of this plugin's: in one of its
    // views, in what Studio draws for them, or an action, a key or a rail button of its own.
    let actedAt = 0;
    const acted = (): void => {
        actedAt = Date.now();
    };
    const views = createPluginViewHost(endpoint, options.viewUrl, { pluginName: app.plugin.name, onAuthorAct: acted });
    /** Tabs this plugin opened. Their contents are drawn by the plugin, so they close with it. */
    const openedTabs = new Set<string>();

    // --- mirror -----------------------------------------------------------------------------

    let sent: Partial<Record<RealmMirrorKey, string>> = {};
    let initialized = false;
    let assetsDirty = false;
    const refresh = (): void => {
        if (endpoint.closed || !initialized) {
            return;
        }
        const current = readMirror(app, options.panels);
        const changed: Partial<RealmMirror> = {};
        let any = false;
        for (const key of Object.keys(current) as RealmMirrorKey[]) {
            if (key === "assets" && !assetsDirty) {
                continue;
            }
            const print = fingerprint(current[key]);
            if (sent[key] !== print) {
                sent[key] = print;
                (changed as Record<string, unknown>)[key] = current[key];
                any = true;
            }
        }
        assetsDirty = false;
        if (any) {
            endpoint.send("mirror.update", changed);
        }
    };
    endpoint.setBeforeDeliver(refresh);
    const stopFollowingFreeze = services.workspace.onFreezeChange(() => refresh());
    const stopFollowingLocale = services.i18n.onLocaleChange(() => refresh());
    const stopFollowingReferences = services.references.onActiveChange(() => refresh());
    const stopFollowingPanels = options.panels?.onChange(() => refresh());

    // --- values the plugin pushes ----------------------------------------------------------

    /** One value the realm pushed, and the listeners Studio left on it. */
    const createPushed = <T,>(initial: T) => {
        let current = initial;
        const listeners = new Set<() => void>();
        return {
            get: () => current,
            set: (next: T) => {
                current = next;
                for (const listener of [...listeners]) {
                    listener();
                }
            },
            subscribe: (listener: () => void) => {
                listeners.add(listener);
                return () => {
                    listeners.delete(listener);
                };
            },
        };
    };
    const pushedWords = new Map<RealmRegistration, ReturnType<typeof createPushed<readonly PluginWordsEntry[]>>>();
    const pushedOptions = new Map<RealmRegistration, ReturnType<typeof createPushed<BlueprintInspectorParamSelectOption[]>>>();

    // --- adapters for definitions that carry functions --------------------------------------

    /**
     * An action as Studio's store takes it. `onClick` is handed the live workspace by the store;
     * nothing of it is passed on, and nothing could be. `icon` arrives as markup and is drawn as
     * an image. `when` arrives as an expression, which Studio's side of the plugin services reads
     * and evaluates (`pluginWhen.ts`); anything else in its place is refused there.
     */
    const hostWhen = (when: unknown, whose: string): string | undefined => {
        if (when !== undefined && typeof when !== "string") {
            throw new TypeError(`${whose} \`when\` is an expression, written as text.`);
        }
        return when;
    };
    const hostAction = (raw: unknown): PluginActionDefinition => {
        const action = requireRecord(raw, "An action");
        const onClick = requireFunction(action.onClick, "An action's onClick");
        return {
            ...(action as unknown as PluginActionDefinition),
            icon: views.icon(action.icon),
            when: hostWhen(action.when, "An action's"),
            onClick: () => {
                acted();
                void onClick();
            },
        };
    };
    const hostMenuItem = (raw: unknown): PluginActionMenuItem => {
        const item = requireRecord(raw, "A menu item");
        if (item.separator === true) {
            return item as unknown as PluginActionMenuItem;
        }
        if (Array.isArray(item.items)) {
            return { ...(item as unknown as PluginActionMenuItem), icon: views.icon(item.icon), items: item.items.map(hostMenuItem) } as PluginActionMenuItem;
        }
        return hostAction(item);
    };
    const hostGroup = (raw: unknown): PluginActionGroup => {
        const group = requireRecord(raw, "An action group");
        return {
            ...(group as unknown as PluginActionGroup),
            icon: views.icon(group.icon),
            actions: Array.isArray(group.actions)
                ? group.actions.map(item => (isRecord(item) && item.separator === true ? item : hostAction(item))) as PluginActionGroup["actions"]
                : undefined,
            items: Array.isArray(group.items) ? group.items.map(hostMenuItem) : undefined,
        };
    };
    const hostKeybinding = (raw: unknown): PluginKeybinding => {
        const keybinding = requireRecord(raw, "A keybinding");
        const handler = requireFunction(keybinding.handler, "A keybinding's handler");
        return {
            ...(keybinding as unknown as PluginKeybinding),
            when: hostWhen(keybinding.when, "A keybinding's"),
            handler: async () => {
                acted();
                await handler();
            },
        };
    };

    /**
     * A node as the catalogue takes it. Studio hands `execute` a lazy `resolveInput`; a realm
     * cannot be asked mid-execution, so every declared data input is read here, before the call.
     */
    const hostNode = (raw: unknown): PluginBlueprintNodeDef => {
        const def = requireRecord(raw, "A blueprint node");
        const execute = requireFunction(def.execute, "A blueprint node's execute");
        const pins = Array.isArray(def.pins) ? def.pins.filter(isRecord) : [];
        const inputPins = pins
            .filter(pin => pin.kind === "input" && pin.semantic === "data" && typeof pin.id === "string")
            .map(pin => pin.id as string);
        return {
            ...(def as unknown as PluginBlueprintNodeDef),
            execute: async ctx => {
                const inputs: Record<string, unknown> = {};
                for (const pinId of inputPins) {
                    inputs[pinId] = ctx.resolveInput?.(pinId);
                }
                const call: RealmNodeExecution = {
                    params: ctx.params,
                    inputs,
                    eventName: ctx.eventName,
                    eventPayload: ctx.eventPayload,
                    signal: ctx.signal,
                };
                const result = await execute(call);
                return isRecord(result) ? result : undefined;
            },
        };
    };

    /**
     * A test as the registry takes it. The two members Studio calls synchronously while drawing
     * the picker cannot be served from another realm: availability is left to the host's own
     * checks, and a select answers with no options, which the picker shows by greying the test
     * out and naming the parameter.
     */
    const hostTest = (raw: unknown): TestDefinition => {
        const definition = requireRecord(raw, "A test definition");
        requireFunction(definition.run, "A test's run");
        const parameters = Array.isArray(definition.parameters)
            ? definition.parameters.map(parameter => (
                isRecord(parameter) && parameter.kind === "select"
                    ? { ...parameter, options: () => [] }
                    : parameter
            ))
            : definition.parameters;
        const { checkAvailability: _checkAvailability, ...rest } = definition;
        return { ...rest, parameters } as unknown as TestDefinition;
    };

    const hostTextEditorAction = (raw: unknown): PluginTextEditorActionDef => {
        const def = requireRecord(raw, "A text editor action");
        const run = requireFunction(def.run, "A text editor action's run");
        return {
            ...(def as unknown as PluginTextEditorActionDef),
            icon: views.icon(def.icon),
            run: async ctx => {
                acted();
                const call: RealmTextEditorActionCall = {
                    assetId: ctx.assetId,
                    fileName: ctx.fileName,
                    encoding: ctx.encoding,
                    text: ctx.getText(),
                };
                const next = await run(call);
                if (typeof next === "string") {
                    ctx.setText(next);
                }
            },
        };
    };

    /**
     * A panel as the workspace takes it. Its component is the frame the plugin draws in; its
     * rail action, like an action's `onClick`, is called with nothing.
     */
    const hostPanel = (raw: unknown): PanelDefinition => {
        const panel = requireRecord(raw, "A panel");
        const { icon, component, railAction, ...rest } = panel;
        return {
            ...(rest as unknown as PanelDefinition),
            icon: views.icon(icon) ?? views.fallbackIcon(),
            component: component === undefined ? undefined : views.component(component, String(panel.title ?? "")),
            railAction: typeof railAction === "function"
                ? () => {
                    acted();
                    void (railAction as RemoteFunction)();
                }
                : undefined,
        };
    };
    /** A tab or a text preview: the same exchange of a component for the frame it is drawn in. */
    const withView = (raw: unknown, what: string): Record<string, unknown> => {
        const def = requireRecord(raw, what);
        const { icon, component, ...rest } = def;
        return { ...rest, icon: views.icon(icon), component: views.component(component, String(def.title ?? "")) };
    };

    /**
     * A story action of the plugin's, as the scene editor takes one.
     *
     * The editor calls both of its functions while it works - `createBlock` as the author commits
     * a line, `describe` as it draws each row - and the plugin's code is a message away. So:
     *
     *  - the block is handed over as one that is on its way ({@link blockLater}), made by the
     *    plugin from ids Studio generated for it;
     *  - what a row reads as is answered from what the plugin last said for those params, and
     *    asked for in the background. A row shows the action's label until the first answer, and
     *    the action is registered again when an answer changes, which is what makes the editor
     *    draw its rows again.
     */
    const registerStoryAction = (raw: unknown): PluginCleanup => {
        const def = requireRecord(raw, "A story action");
        const createBlock = requireFunction(def.createBlock, "A story action's createBlock");
        const describe = typeof def.describe === "function" ? (def.describe as RemoteFunction) : null;
        const { createBlock: _createBlock, describe: _describe, ...rest } = def;
        const said = new Map<string, { words: string | null; at: number; asking: boolean }>();
        let alive = true;
        let again: ReturnType<typeof setTimeout> | null = null;
        let unregister: PluginCleanup = () => undefined;
        const announce = (): void => {
            if (again !== null || !alive) {
                return;
            }
            // A scene's rows are asked about together and answered together: one redraw for them.
            again = setTimeout(() => {
                again = null;
                if (!alive) {
                    return;
                }
                void unregister();
                unregister = services.story.actions.register({ ...registration });
            }, 30);
        };
        const registration: StoryPluginActionRegistration = {
            ...(rest as unknown as StoryPluginActionRegistration),
            createBlock: input => {
                const request: RealmStoryBlockRequest = {
                    ids: Array.from({ length: REALM_STORY_BLOCK_IDS }, () => input.generateId()),
                    ...(input.initialText !== undefined ? { initialText: input.initialText } : {}),
                };
                return blockLater(Promise.resolve(createBlock(request)).then(block => {
                    if (!isRecord(block)) {
                        throw new Error("createBlock must return a story block");
                    }
                    return block as unknown as StoryBlock;
                }));
            },
            ...(describe
                ? {
                    describe: (params: Record<string, unknown>) => {
                        let key: string;
                        try {
                            key = JSON.stringify(params) ?? "";
                        } catch {
                            return undefined;
                        }
                        if (key.length > 4000) {
                            return undefined;
                        }
                        let entry = said.get(key);
                        if (!entry) {
                            if (said.size >= 500) {
                                said.clear();
                            }
                            entry = { words: null, at: 0, asking: false };
                            said.set(key, entry);
                        }
                        const held = entry;
                        if (!held.asking && Date.now() - held.at > REALM_STORY_ROW_WORDS_FRESH_MS) {
                            held.asking = true;
                            Promise.resolve(describe(params)).then(
                                answer => {
                                    const words = typeof answer === "string" && answer.trim()
                                        ? answer.slice(0, REALM_STORY_ROW_WORDS_MAX)
                                        : null;
                                    const changed = words !== held.words;
                                    held.words = words;
                                    held.at = Date.now();
                                    held.asking = false;
                                    if (changed) {
                                        announce();
                                    }
                                },
                                () => {
                                    held.at = Date.now();
                                    held.asking = false;
                                },
                            );
                        }
                        return held.words ?? undefined;
                    },
                }
                : {}),
        };
        unregister = services.story.actions.register(registration);
        return () => {
            alive = false;
            if (again !== null) {
                clearTimeout(again);
                again = null;
            }
            return unregister();
        };
    };

    const notify = (level: "info" | "success" | "warning" | "error") => (message: unknown): void => {
        const text = String(message ?? "");
        services.ui.notifications[level](
            text.length > REALM_NOTIFICATION_MAX_LENGTH ? `${text.slice(0, REALM_NOTIFICATION_MAX_LENGTH)}…` : text,
        );
    };

    /**
     * Studio's own record of the asset the realm names. What arrives is a copy the plugin could
     * have edited - its source, its storage details - so only its type and id are read, and the
     * fetch is made with the record Studio holds.
     */
    const ownAsset = (raw: unknown): Asset => {
        const named = requireRecord(raw, "An asset");
        const found = typeof named.id === "string"
            ? services.assets.get(named.type as AssetType, named.id)
            : undefined;
        if (!found) {
            throw new Error("No such asset in this project");
        }
        return found;
    };

    // --- the table --------------------------------------------------------------------------

    const privileged = collectPrivilegedMethods(app.privileged);
    const subscriptions = new Set(PRIVILEGED_SUBSCRIPTIONS);

    const methods: Record<string, RealmMethod> = {
        init: (): RealmInit => {
            const mirror = readMirror(app, options.panels);
            initialized = true;
            assetsDirty = false;
            sent = {};
            for (const key of Object.keys(mirror) as RealmMirrorKey[]) {
                sent[key] = fingerprint(mirror[key]);
            }
            return {
                plugin: app.plugin,
                manifest: app.manifest,
                mirror,
                privilegedMethods: [...privileged.keys()],
                testProtocolVersion: options.testProtocolVersion,
                constants: {
                    AssetType: { ...AssetType },
                    AssetSource: { ...AssetSource },
                    PanelPosition: { ...PanelPosition },
                },
            };
        },
        dispose: (token: unknown) => release(token),
        log: (level: unknown, message: unknown) => {
            const kind = level === "error" || level === "warning" ? level : "info";
            log(kind, `[plugin:${pluginId}] ${String(message ?? "")}`);
        },

        "storage.readJson": (namespace: string) => services.storage.readJson(namespace),
        "storage.writeJson": (namespace: string, data: Record<string, unknown>) => services.storage.writeJson(namespace, data),

        "assets.fetch": (asset: unknown) => services.assets.fetch(ownAsset(asset)),
        /**
         * The bytes behind `createObjectUrl`. A `blob:` address belongs to the page that made it,
         * so the one Studio's page would make is of no use to a frame; the frame makes its own.
         */
        "assets.readBytes": async (asset: unknown): Promise<Uint8Array> => {
            const result = await services.assets.fetch(ownAsset(asset)) as { data?: unknown };
            const data = result?.data;
            return data instanceof Uint8Array ? data : new TextEncoder().encode(JSON.stringify(data ?? null));
        },

        "workspace.registerReloader": (reload: unknown) => {
            const run = requireFunction(reload, "A reloader");
            return track(services.workspace.registerReloader(async () => {
                await run();
            }));
        },

        "agent.registerTool": (def: unknown) => track(services.agent.registerTool(def as never)),
        "agent.registerTools": (defs: unknown) => track(services.agent.registerTools(requireList(defs, "Agent tools") as never)),

        "tests.register": (definition: unknown) => track(services.tests.register(hostTest(definition))),
        "tests.registerMany": (definitions: unknown) =>
            track(services.tests.registerMany(requireList(definitions, "Test definitions").map(hostTest))),

        "textEditor.registerLanguage": (def: unknown) => track(services.textEditor.registerLanguage(def as never)),
        "textEditor.registerAction": (def: unknown) => track(services.textEditor.registerAction(hostTextEditorAction(def))),
        "textEditor.registerPreview": (def: unknown) =>
            track(services.textEditor.registerPreview(withView(def, "A text editor preview") as never)),

        "ui.panels.register": (panel: unknown) => track(services.ui.panels.register(hostPanel(panel))),
        "ui.panels.registerMany": (panels: unknown) =>
            track(services.ui.panels.registerMany(requireList(panels, "Panels").map(hostPanel))),
        "ui.panels.show": (panelId: unknown) => services.ui.panels.show(requireString(panelId, "A panel id")),
        "ui.panels.hide": (panelId: unknown) => services.ui.panels.hide(requireString(panelId, "A panel id")),
        "ui.panels.toggle": (panelId: unknown) => services.ui.panels.toggle(requireString(panelId, "A panel id")),
        "ui.editors.open": (tab: unknown, groupId?: unknown) => {
            const def = withView(tab, "An editor tab");
            services.ui.editors.open(def as never, typeof groupId === "string" ? groupId : undefined);
            openedTabs.add(String(def.id));
        },

        "ui.actions.register": (action: unknown) => track(services.ui.actions.register(hostAction(action))),
        "ui.actions.registerMany": (actions: unknown) =>
            track(services.ui.actions.registerMany(requireList(actions, "Actions").map(hostAction))),
        "ui.actions.registerGroup": (group: unknown) => track(services.ui.actions.registerGroup(hostGroup(group))),
        "ui.keybindings.register": (keybinding: unknown) => track(services.ui.keybindings.register(hostKeybinding(keybinding))),
        "ui.keybindings.registerMany": (keybindings: unknown) =>
            track(services.ui.keybindings.registerMany(requireList(keybindings, "Keybindings").map(hostKeybinding))),
        // The key and the value are checked where they are kept, whoever sent them.
        "ui.context.set": (key: unknown, value: unknown) => services.ui.context.set(key as string, value as null),
        "ui.notifications.info": notify("info"),
        "ui.notifications.success": notify("success"),
        "ui.notifications.warning": notify("warning"),
        "ui.notifications.error": notify("error"),
        "ui.editors.close": (tabId: string, groupId?: string) => {
            openedTabs.delete(tabId);
            services.ui.editors.close(tabId, groupId);
        },
        ...views.methods,

        "inlineTextEffects.register": (def: unknown) => track(services.inlineTextEffects.register(def as never)),
        "inlineTextEffects.registerMany": (defs: unknown) =>
            track(services.inlineTextEffects.registerMany(requireList(defs, "Inline text effects") as never)),

        "localization.registerWords": (entries: unknown) => {
            const pushed = createPushed<readonly PluginWordsEntry[]>(requireList(entries, "Words") as PluginWordsEntry[]);
            const unregister = services.localization.registerWords({ list: pushed.get, subscribe: pushed.subscribe });
            const token = track(() => {
                pushedWords.delete(token);
                return unregister();
            });
            pushedWords.set(token, pushed);
            return token;
        },
        "localization.updateWords": (token: unknown, entries: unknown) => {
            pushedWords.get(token as RealmRegistration)?.set(requireList(entries, "Words") as PluginWordsEntry[]);
        },

        [REALM_CLIPBOARD_WRITE]: async (text: unknown) => {
            if (typeof text !== "string" || text.length > REALM_CLIPBOARD_MAX_LENGTH) {
                throw new Error("What is written to the clipboard must be text, and not more than Studio copies for a plugin");
            }
            // The rule a page lives by, for a frame the browser does not count a press for: only
            // just after the author did something with this plugin, so that nothing lands on the
            // clipboard that they did not ask for.
            if (Date.now() - actedAt > REALM_AUTHOR_ACT_MS) {
                throw new Error("A plugin can write to the clipboard only just after the author pressed or chose something of its own");
            }
            await (options.writeClipboard ?? (value => navigator.clipboard.writeText(value)))(text);
        },

        "story.listScenes": (storyId: string) => services.story.listScenes(storyId),
        "story.actions.register": (raw: unknown) => track(registerStoryAction(raw)),
        "story.actions.registerMany": (raws: unknown) => {
            const cleanups = requireList(raws, "Story actions").map(registerStoryAction);
            return track(() => {
                for (const cleanup of cleanups.splice(0).reverse()) {
                    void cleanup();
                }
            });
        },
        "voice.listUnits": (localeCode?: string) => services.voice.listUnits(localeCode),

        "references.list": () => services.references.list(),
        "references.onQuote": (handler: unknown) => {
            const listener = requireFunction(handler, "A reference quote listener");
            return track(services.references.onQuote(reference => {
                void listener(reference);
            }));
        },

        "blueprintNodes.register": (def: unknown) => services.blueprintNodes.register(hostNode(def)),
        "blueprintNodes.registerMany": (defs: unknown) =>
            services.blueprintNodes.registerMany(requireList(defs, "Blueprint nodes").map(hostNode)),
        "blueprintNodes.registerDynamicSelectOptionsSource": (sourceId: unknown, initial: unknown) => {
            const pushed = createPushed(requireList(initial, "Select options") as BlueprintInspectorParamSelectOption[]);
            const unregister = services.blueprintNodes.registerDynamicSelectOptionsSource(String(sourceId), pushed.get);
            const token = track(() => {
                pushedOptions.delete(token);
                return unregister();
            });
            pushedOptions.set(token, pushed);
            return token;
        },
        "blueprintNodes.updateDynamicSelectOptions": (token: unknown, next: unknown) => {
            pushedOptions.get(token as RealmRegistration)
                ?.set(requireList(next, "Select options") as BlueprintInspectorParamSelectOption[]);
        },
        "blueprintNodes.notifyDynamicSelectOptionsChanged": () => services.blueprintNodes.notifyDynamicSelectOptionsChanged(),
    };

    for (const [path, fn] of privileged) {
        methods[`privileged.${path}`] = subscriptions.has(path)
            // A subscription answers with a token whose `cancel` lives here; the realm gets a
            // registration instead and builds its own token around it.
            ? (handler: unknown) => {
                const token = fn(requireFunction(handler, "A subscription handler")) as { cancel(): void };
                return track(() => token.cancel());
            }
            : (...args: unknown[]) => fn(...args);
    }

    endpoint.expose(methods);

    return {
        refresh,
        assetsChanged: () => {
            assetsDirty = true;
        },
        dispose: () => {
            endpoint.setBeforeDeliver(null);
            stopFollowingFreeze();
            stopFollowingLocale();
            stopFollowingReferences();
            stopFollowingPanels?.();
            for (const token of [...registrations.keys()].reverse()) {
                release(token);
            }
            // A tab Studio's own page draws outlives the plugin that opened it. One the plugin
            // draws cannot: its frame is about to go, and an empty tab would be all that is left.
            for (const tabId of openedTabs) {
                services.ui.editors.close(tabId);
            }
            openedTabs.clear();
            views.dispose();
        },
    };
}
