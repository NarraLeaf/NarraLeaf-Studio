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
import type { ActionSeparator } from "@/apps/workspace/registry/types";
import type { PluginActionDefinition, PluginActionGroup, PluginActionMenuItem, PluginActionSubmenu, PluginKeybinding } from "../pluginWhen";
import { translate } from "@/lib/i18n";
import type { BlueprintInspectorParamSelectOption } from "@/lib/ui-editor/blueprint-nodes/types";
import type { TestDefinition, TestGameHandle, TestProjectHandle, TestRunContext } from "@/lib/testing/types";
import type {
    PluginTextEditorActionDef,
    PluginTextEditorLanguageDef,
    PluginTextEditorPreviewDef,
} from "@/lib/workspace/services/ui/textEditorContributions";
import type { EditorTabDefinition } from "@/apps/workspace/registry/types";
import { definitionFields, withoutUnsaid } from "./definitionFields";
import type { RealmEndpoint, RealmMethod } from "./endpoint";
import type { PluginRealmHostTabs } from "./hostTabs";
import { createPluginViewHost } from "./hostViews";
import { REALM_NOTIFICATIONS_AT_ONCE, REALM_NOTIFICATION_EVERY_MS, createAllowance } from "./pace";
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
    REALM_MIRROR_SETTLE_MS,
    REALM_REGISTRATIONS_MAX,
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
    /** The asset catalogue changed; it is sent a moment later, once for a run of changes, or ahead of whatever the plugin hears first. */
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
    /** The workspace's editor tabs; see {@link PluginRealmHostTabs}. */
    tabs?: PluginRealmHostTabs;
};

export type { PluginRealmHostTabs };

type RemoteFunction = (...args: unknown[]) => unknown;

const PANEL_POSITIONS: readonly PanelPosition[] = [PanelPosition.Left, PanelPosition.Right, PanelPosition.Bottom];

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

/**
 * What a test's `run` is handed, as something that can cross: plain objects holding functions.
 *
 * The game session above all. Studio's is an instance of a class, which a channel refuses - and it
 * would be refused only once the game was already up, leaving the test nothing to stop it by. A
 * capability the test did not declare is left out here as it is there; `"game" in ctx` is how a
 * test asks.
 */
function testContextForRealm(ctx: TestRunContext): TestRunContext {
    const project = ctx.project && ((from: TestProjectHandle): TestProjectHandle => ({
        projectPath: from.projectPath,
        listStories: () => from.listStories(),
        listScenes: storyId => from.listScenes(storyId),
    }))(ctx.project);
    const game = ctx.game && ((from: TestGameHandle): TestGameHandle => ({
        launch: async options => {
            const session = await from.launch(options);
            return {
                id: session.id,
                onEvent: listener => session.onEvent(listener),
                sendCommand: command => session.sendCommand(command),
                waitForExit: () => session.waitForExit(),
                stop: () => session.stop(),
            };
        },
    }))(ctx.game);
    return {
        runId: ctx.runId,
        protocolVersion: ctx.protocolVersion,
        signal: ctx.signal,
        parameters: { ...ctx.parameters },
        log: (level, message) => ctx.log(level, message),
        progress: progress => ctx.progress(progress),
        report: finding => ctx.report(finding),
        ...(project ? { project } : {}),
        ...(game ? { game } : {}),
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
    /**
     * Keep what takes a registration back, under the number the realm is given for it. The
     * functions that came with the registration are held for as long as it stands and let go with
     * it: a plugin that rebuilds its menu each time something changes sends new ones every time.
     */
    const track = (cleanup: PluginCleanup): RealmRegistration => {
        if (registrations.size >= REALM_REGISTRATIONS_MAX) {
            void cleanup();
            throw new Error("A plugin has more registrations standing than Studio keeps for one");
        }
        const letGo = endpoint.holdArguments();
        const token = nextRegistration++;
        registrations.set(token, () => {
            try {
                return cleanup();
            } finally {
                letGo();
            }
        });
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
    // Set only from what Studio saw for itself - its own components being used, and the input
    // the main process reports - and never from anything the plugin's frame sends.
    let actedAt = 0;
    const views = createPluginViewHost(endpoint, options.viewUrl, {
        pluginName: app.plugin.name,
        pluginId: app.plugin.id,
        // In one of its views, or in what Studio drew for one: the view host saw it.
        onAuthorAct: () => {
            actedAt = Date.now();
        },
    });
    // Outside any view - an action, a key, a rail button of the plugin's, used in Studio's page.
    const acted = (): void => {
        actedAt = Date.now();
        views.authorActed();
    };
    /**
     * Whether a tab is this plugin's: one that draws a view of the plugin's, which nothing but the
     * plugin's own `ui.editors.open` puts in a tab. Its contents are the plugin's to draw, so it
     * closes with the plugin - and it is the only kind of tab a plugin opens over or closes.
     *
     * Asked of the tab that is there, each time, and not of a list of ids kept here: see
     * `hostTabs.ts` for what goes wrong with the list.
     */
    const isOwnTab = (component: unknown): boolean => views.draws(component);
    /**
     * The ids this plugin opened tabs under, where the workspace's tabs cannot be looked at: all
     * there is to go by then. Unused where they can.
     */
    const openedTabs = new Set<string>();

    // --- mirror -----------------------------------------------------------------------------

    let sent: Partial<Record<RealmMirrorKey, string>> = {};
    let initialized = false;
    let assetsDirty = false;
    let readAt = Number.NEGATIVE_INFINITY;
    let refreshLater: ReturnType<typeof setTimeout> | null = null;
    const refresh = (): void => {
        if (refreshLater !== null) {
            clearTimeout(refreshLater);
            refreshLater = null;
        }
        if (endpoint.closed || !initialized) {
            return;
        }
        readAt = Date.now();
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
    /**
     * Refresh in a moment, once for however much happens until then. A timer and not an animation
     * frame: a window that is covered draws none, and the plugin would be left with old values.
     */
    const refreshSoon = (): void => {
        refreshLater ??= setTimeout(() => {
            refreshLater = null;
            refresh();
        }, REALM_MIRROR_SETTLE_MS);
    };
    endpoint.setBeforeDeliver(what => {
        // Reading everything the mirror holds is work for this page. Ahead of a call Studio makes
        // it is always done: that call is about something that just happened. The answers are as
        // many as the plugin cares to ask for, so ahead of those it is done at most so often, and
        // whatever changed in between follows.
        if (what === "answer" && !assetsDirty && Date.now() - readAt < REALM_MIRROR_SETTLE_MS) {
            refreshSoon();
            return;
        }
        refresh();
    });
    const assetsChanged = (): void => {
        assetsDirty = true;
        refreshSoon();
    };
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

    // --- adapters for definitions ------------------------------------------------------------
    //
    // Each builds the definition again from the fields it names (`definitionFields.ts`). Nothing
    // a frame sent is spread into what Studio registers: a field of the wrong type refuses the
    // registration, and a field not named here does not arrive.

    const hostWhen = (when: unknown, whose: string): string | undefined => {
        if (when !== undefined && typeof when !== "string") {
            throw new TypeError(`${whose} \`when\` is an expression, written as text.`);
        }
        return when;
    };
    /**
     * An action as Studio's store takes it. `onClick` is handed the live workspace by the store;
     * nothing of it is passed on, and nothing could be. `icon` arrives as markup and is drawn as
     * an image. `when` arrives as an expression, which Studio's side of the plugin services reads
     * and evaluates (`pluginWhen.ts`); anything else in its place is refused there.
     *
     * `menuRole` is not among the fields: it makes an action the thing the system's Copy or Paste
     * does, which is for the surfaces Studio ships.
     */
    const hostAction = (raw: unknown): PluginActionDefinition => {
        const action = requireRecord(raw, "An action");
        const onClick = requireFunction(action.onClick, "An action's onClick");
        const fields = definitionFields(action, "An action's");
        return withoutUnsaid({
            id: fields.requiredText("id"),
            label: fields.text("label"),
            labelKey: fields.text("labelKey") as PluginActionDefinition["labelKey"],
            tooltip: fields.text("tooltip"),
            tooltipKey: fields.text("tooltipKey") as PluginActionDefinition["tooltipKey"],
            shortcut: fields.text("shortcut"),
            shortcutId: fields.text("shortcutId"),
            order: fields.number("order"),
            disabled: fields.flag("disabled"),
            visible: fields.flag("visible"),
            checked: fields.flag("checked"),
            badge: fields.textOrNumber("badge"),
            group: fields.text("group"),
            paletteCategoryKey: fields.text("paletteCategoryKey") as PluginActionDefinition["paletteCategoryKey"],
            allowInEditable: fields.flag("allowInEditable"),
            icon: views.icon(action.icon),
            when: hostWhen(action.when, "An action's"),
            onClick: () => {
                acted();
                void onClick();
            },
        });
    };
    const hostSeparator = (item: Record<string, unknown>): ActionSeparator => withoutUnsaid({
        separator: true as const,
        order: definitionFields(item, "A separator's").number("order"),
    });
    /**
     * A row of a menu. What kind of row it is gets decided once, here, and the row is built from
     * that kind's fields alone - so a row that opens a submenu carries neither a `when` nor an
     * `onClick` into Studio, whatever was sent beside its `items`, and every row that can be
     * pressed has had its `when` read as an expression.
     */
    const hostMenuItem = (raw: unknown): PluginActionMenuItem => {
        const item = requireRecord(raw, "A menu item");
        if (item.separator === true) {
            return hostSeparator(item);
        }
        if (item.items === undefined || item.items === null) {
            return hostAction(item);
        }
        const fields = definitionFields(item, "A submenu's");
        return withoutUnsaid({
            id: fields.requiredText("id"),
            label: fields.text("label") ?? "",
            labelKey: fields.text("labelKey") as PluginActionSubmenu["labelKey"],
            order: fields.number("order"),
            icon: views.icon(item.icon),
            items: (fields.list("items") ?? []).map(hostMenuItem),
        });
    };
    /**
     * A menu of the plugin's own. No `mnemonic`: a package that could claim Alt+F would be taking
     * a key off the File menu on every machine that installed it.
     */
    const hostGroup = (raw: unknown): PluginActionGroup => {
        const group = requireRecord(raw, "An action group");
        const fields = definitionFields(group, "An action group's");
        return withoutUnsaid({
            id: fields.requiredText("id"),
            label: fields.text("label") ?? "",
            labelKey: fields.text("labelKey") as PluginActionGroup["labelKey"],
            order: fields.number("order"),
            menuSlot: fields.text("menuSlot") as PluginActionGroup["menuSlot"],
            icon: views.icon(group.icon),
            actions: fields.list("actions")?.map(item => (isRecord(item) && item.separator === true ? hostSeparator(item) : hostAction(item))),
            items: fields.list("items")?.map(hostMenuItem),
        });
    };
    /** No `catalogId`: it files the binding under an entry of Studio's own shortcut catalogue. */
    const hostKeybinding = (raw: unknown): PluginKeybinding => {
        const keybinding = requireRecord(raw, "A keybinding");
        const handler = requireFunction(keybinding.handler, "A keybinding's handler");
        const fields = definitionFields(keybinding, "A keybinding's");
        const key = fields.requiredText("key");
        if (!key.trim()) {
            throw new TypeError("A keybinding's `key` must name a key");
        }
        return withoutUnsaid({
            id: fields.requiredText("id"),
            key,
            description: fields.text("description"),
            allowInEditable: fields.flag("allowInEditable"),
            when: hostWhen(keybinding.when, "A keybinding's"),
            handler: async () => {
                acted();
                await handler();
            },
        });
    };

    /**
     * A node as the catalogue takes it. Studio hands `execute` a lazy `resolveInput`; a realm
     * cannot be asked mid-execution, so every declared data input is read here, before the call.
     */
    const hostNode = (raw: unknown): PluginBlueprintNodeDef => {
        const def = requireRecord(raw, "A blueprint node");
        const execute = requireFunction(def.execute, "A blueprint node's execute");
        // What the node declares - pins, parameters, how it is drawn - is a schema of its own,
        // read by the catalogue; here only what names the node is held to its type.
        definitionFields(def, "A blueprint node's").requiredText("type");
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
        const run = requireFunction(definition.run, "A test's run");
        const fields = definitionFields(definition, "A test's");
        /** Words in a test are an object naming them; see `TestText`. */
        const words = (key: string): unknown => {
            const value = definition[key];
            if (value !== undefined && value !== null && typeof value !== "string" && !isRecord(value)) {
                throw new TypeError(`A test's \`${key}\` must be text`);
            }
            return value ?? undefined;
        };
        const parameters = fields.list("parameters")?.map(parameter => {
            const declared = requireRecord(parameter, "A test parameter");
            return declared.kind === "select" ? { ...declared, options: () => [] } : declared;
        });
        return withoutUnsaid({
            id: fields.requiredText("id"),
            title: words("title"),
            description: words("description"),
            category: fields.text("category"),
            presentation: fields.text("presentation"),
            requires: fields.texts("requires"),
            parameters,
            run: (ctx: TestRunContext) => run(testContextForRealm(ctx)),
        }) as unknown as TestDefinition;
    };

    const hostTextEditorAction = (raw: unknown): PluginTextEditorActionDef => {
        const def = requireRecord(raw, "A text editor action");
        const run = requireFunction(def.run, "A text editor action's run");
        const fields = definitionFields(def, "A text editor action's");
        return withoutUnsaid({
            id: fields.requiredText("id"),
            title: fields.requiredText("title"),
            titleKey: fields.text("titleKey") as PluginTextEditorActionDef["titleKey"],
            extensions: fields.texts("extensions"),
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
        });
    };
    /** A grammar and its configuration are monaco's own schemas; here they only have to be objects. */
    const hostLanguage = (raw: unknown): PluginTextEditorLanguageDef => {
        const def = requireRecord(raw, "A text editor language");
        const fields = definitionFields(def, "A text editor language's");
        return withoutUnsaid({
            id: fields.requiredText("id"),
            extensions: fields.requiredTexts("extensions"),
            aliases: fields.texts("aliases"),
            monarch: fields.record("monarch") as PluginTextEditorLanguageDef["monarch"],
            configuration: fields.record("configuration"),
        });
    };

    /**
     * A panel as the workspace takes it. Its component is the frame the plugin draws in; its
     * rail action, like an action's `onClick`, is called with nothing.
     */
    const hostPanel = (raw: unknown): PanelDefinition => {
        const panel = requireRecord(raw, "A panel");
        const fields = definitionFields(panel, "A panel's");
        const id = fields.requiredText("id");
        const title = fields.requiredText("title");
        const { component, railAction } = panel;
        return withoutUnsaid({
            id,
            title,
            titleKey: fields.text("titleKey") as PanelDefinition["titleKey"],
            position: fields.requiredOneOf("position", PANEL_POSITIONS),
            defaultVisible: fields.flag("defaultVisible"),
            order: fields.number("order"),
            badge: fields.textOrNumber("badge"),
            // Handed back to the plugin's own component and read by nothing of Studio's.
            payload: panel.payload,
            icon: views.icon(panel.icon) ?? views.fallbackIcon(),
            component: component === undefined || component === null ? undefined : views.component(component, title, `panel:${id}`),
            railAction: typeof railAction === "function"
                ? () => {
                    acted();
                    void (railAction as RemoteFunction)();
                }
                : undefined,
        });
    };
    /** A tab: the same exchange of a component for the frame it is drawn in. */
    const hostTab = (raw: unknown): EditorTabDefinition => {
        const tab = requireRecord(raw, "An editor tab");
        const fields = definitionFields(tab, "An editor tab's");
        const id = fields.requiredText("id");
        const title = fields.requiredText("title");
        return withoutUnsaid({
            id,
            title,
            closable: fields.flag("closable"),
            modified: fields.flag("modified"),
            preview: fields.flag("preview"),
            payload: tab.payload,
            icon: views.icon(tab.icon),
            component: views.component(tab.component, title, `tab:${id}`),
        });
    };
    /** A text preview, likewise. */
    const hostPreview = (raw: unknown): PluginTextEditorPreviewDef => {
        const def = requireRecord(raw, "A text editor preview");
        const fields = definitionFields(def, "A text editor preview's");
        const id = fields.requiredText("id");
        const title = fields.requiredText("title");
        return withoutUnsaid({
            id,
            extensions: fields.requiredTexts("extensions"),
            title,
            titleKey: fields.text("titleKey") as PluginTextEditorPreviewDef["titleKey"],
            icon: views.icon(def.icon),
            component: views.component(def.component, title, `preview:${id}`) as PluginTextEditorPreviewDef["component"],
        });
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
        const fields = definitionFields(def, "A story action's");
        // `params` and `keywords` are read, field by field, where the story service keeps them.
        const rest = withoutUnsaid({
            id: fields.requiredText("id"),
            label: fields.requiredText("label"),
            detail: fields.text("detail"),
            group: fields.text("group"),
            keywords: fields.texts("keywords"),
            params: fields.list("params")?.map(param => requireRecord(param, "A story action's parameter")),
        });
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

    /**
     * The words a plugin offers for translation, as the three fields a row of them has. A field
     * that is not text is left out rather than refused: the list is pushed again whenever the
     * plugin's words change, and the registry already passes over an entry it cannot use.
     */
    const hostWords = (raw: unknown): PluginWordsEntry[] => requireList(raw, "Words").map(entry => {
        const said = requireRecord(entry, "A words entry");
        const text = (key: string): string | undefined => (typeof said[key] === "string" ? said[key] as string : undefined);
        return withoutUnsaid({ id: text("id"), text: text("text"), context: text("context") }) as PluginWordsEntry;
    });
    /** The options of a select a plugin fills in, as a value and the words for it. */
    const hostSelectOptions = (raw: unknown): BlueprintInspectorParamSelectOption[] =>
        requireList(raw, "Select options").map(option => {
            const said = requireRecord(option, "A select option");
            const fields = definitionFields(said, "A select option's");
            const meta = fields.record("meta");
            if (meta && !Object.values(meta).every(value => typeof value === "string")) {
                throw new TypeError("A select option's `meta` must hold text");
            }
            return withoutUnsaid({
                value: fields.requiredText("value"),
                label: fields.requiredText("label"),
                meta: meta as Record<string, string> | undefined,
            });
        });

    /**
     * A notification takes a place in the corner of the window for some seconds and a line in the
     * history for good, so a plugin puts up a few at a time; see `pace.ts`. Of those sent faster
     * than that only the last is kept, and shown when there is room: what a plugin said last -
     * that it finished, that it failed - is what the author most needs to have heard.
     */
    const notices = createAllowance(REALM_NOTIFICATIONS_AT_ONCE, REALM_NOTIFICATION_EVERY_MS);
    let heldNotice: { show(): void; timer: ReturnType<typeof setTimeout> } | null = null;
    const showHeldNotice = (): void => {
        const held = heldNotice;
        if (!held) {
            return;
        }
        if (notices.take() !== "yes") {
            // Woken a moment early: wait out the rest.
            held.timer = setTimeout(showHeldNotice, Math.max(1, notices.waitMs()));
            return;
        }
        heldNotice = null;
        held.show();
    };
    const notify = (level: "info" | "success" | "warning" | "error") => (message: unknown): void => {
        const said = String(message ?? "");
        const text = said.length > REALM_NOTIFICATION_MAX_LENGTH ? `${said.slice(0, REALM_NOTIFICATION_MAX_LENGTH)}…` : said;
        const show = (): void => void services.ui.notifications[level](text);
        if (heldNotice) {
            // One is waiting already; this one is later, and takes its place and its turn.
            heldNotice.show = show;
            return;
        }
        const allowed = notices.take();
        if (allowed === "yes") {
            show();
            return;
        }
        heldNotice = { show, timer: setTimeout(showHeldNotice, Math.max(1, notices.waitMs())) };
        if (allowed === "no") {
            throw new Error("A plugin puts up a few notifications at a time; of those sent faster, only the last is shown, once there is room");
        }
    };

    /**
     * Studio's own record of the asset the realm names. What arrives is a copy the plugin could
     * have edited - its source, its storage details - so only its type and id are read, and the
     * fetch is made with the record Studio holds.
     */
    const ownAsset = (raw: unknown): Asset => {
        const named = requireRecord(raw, "An asset");
        // Both are the plugin's own text, so they are looked up among what the catalogue holds and
        // not among what any object answers to.
        const catalogue = services.assets.getMap() as unknown as Record<string, Record<string, Asset>>;
        const ofType = typeof named.type === "string" && Object.hasOwn(catalogue, named.type) ? catalogue[named.type] : undefined;
        const found = ofType && typeof named.id === "string" && Object.hasOwn(ofType, named.id) ? ofType[named.id] : undefined;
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
            if (initialized) {
                throw new Error("This plugin realm has already been handed its app");
            }
            const mirror = readMirror(app, options.panels);
            // The answer to this is everything there is; it needs nothing read ahead of it.
            readAt = Date.now();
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
                // The project was read again from disk, its assets among it.
                assetsDirty = true;
                await run();
            }));
        },

        "agent.registerTool": (def: unknown) => track(services.agent.registerTool(def as never)),
        "agent.registerTools": (defs: unknown) => track(services.agent.registerTools(requireList(defs, "Agent tools") as never)),

        "tests.register": (definition: unknown) => track(services.tests.register(hostTest(definition))),
        "tests.registerMany": (definitions: unknown) =>
            track(services.tests.registerMany(requireList(definitions, "Test definitions").map(hostTest))),

        "textEditor.registerLanguage": (def: unknown) => track(services.textEditor.registerLanguage(hostLanguage(def))),
        "textEditor.registerAction": (def: unknown) => track(services.textEditor.registerAction(hostTextEditorAction(def))),
        "textEditor.registerPreview": (def: unknown) =>
            track(services.textEditor.registerPreview(hostPreview(def))),

        "ui.panels.register": (panel: unknown) => track(services.ui.panels.register(hostPanel(panel))),
        "ui.panels.registerMany": (panels: unknown) =>
            track(services.ui.panels.registerMany(requireList(panels, "Panels").map(hostPanel))),
        "ui.panels.show": (panelId: unknown) => services.ui.panels.show(requireString(panelId, "A panel id")),
        "ui.panels.hide": (panelId: unknown) => services.ui.panels.hide(requireString(panelId, "A panel id")),
        "ui.panels.toggle": (panelId: unknown) => services.ui.panels.toggle(requireString(panelId, "A panel id")),
        "ui.editors.open": (tab: unknown, groupId?: unknown) => {
            const def = hostTab(tab);
            // A tab open under this id that does not draw a view of this plugin's is somebody
            // else's: Studio's own, or another plugin's - whether or not this plugin once had a
            // tab of its own there. Opening over it would put this plugin's view in its place.
            if (options.tabs?.drawnUnder(def.id).some(component => !isOwnTab(component))) {
                throw new Error(`An editor tab is already open under the id "${def.id}", and it is not this plugin's`);
            }
            services.ui.editors.open(def as never, typeof groupId === "string" ? groupId : undefined);
            if (!options.tabs) {
                openedTabs.add(def.id);
            }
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
        "ui.editors.close": (tabId: unknown, groupId?: unknown) => {
            if (typeof tabId !== "string") {
                throw new TypeError("A tab is closed by its id");
            }
            // A tab this plugin opened, and no other: the rest are Studio's and other plugins',
            // with the author's work in them. Its own is closed wherever the author has moved it.
            const refused = (): Error =>
                new Error(`The editor tab "${tabId}" was not opened by this plugin, and a plugin closes only the tabs it opened`);
            if (!options.tabs) {
                if (!openedTabs.delete(tabId)) {
                    throw refused();
                }
                services.ui.editors.close(tabId, typeof groupId === "string" ? groupId : undefined);
                return;
            }
            const drawn = options.tabs.drawnUnder(tabId);
            if (drawn.some(isOwnTab)) {
                options.tabs.close(isOwnTab, tabId);
                return;
            }
            // Nothing open under that id is a tab already gone - closed twice, or closed by the
            // author first - and nothing is wrong.
            if (drawn.length > 0) {
                throw refused();
            }
        },
        ...views.methods,

        "inlineTextEffects.register": (def: unknown) => track(services.inlineTextEffects.register(def as never)),
        "inlineTextEffects.registerMany": (defs: unknown) =>
            track(services.inlineTextEffects.registerMany(requireList(defs, "Inline text effects") as never)),

        "localization.registerWords": (entries: unknown) => {
            const pushed = createPushed<readonly PluginWordsEntry[]>(hostWords(entries));
            const unregister = services.localization.registerWords({ list: pushed.get, subscribe: pushed.subscribe });
            const token = track(() => {
                pushedWords.delete(token);
                return unregister();
            });
            pushedWords.set(token, pushed);
            return token;
        },
        "localization.updateWords": (token: unknown, entries: unknown) => {
            pushedWords.get(token as RealmRegistration)?.set(hostWords(entries));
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
            const pushed = createPushed(hostSelectOptions(initial));
            const unregister = services.blueprintNodes.registerDynamicSelectOptionsSource(String(sourceId), pushed.get);
            const token = track(() => {
                pushedOptions.delete(token);
                return unregister();
            });
            pushedOptions.set(token, pushed);
            return token;
        },
        "blueprintNodes.updateDynamicSelectOptions": (token: unknown, next: unknown) => {
            pushedOptions.get(token as RealmRegistration)?.set(hostSelectOptions(next));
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
        assetsChanged,
        dispose: () => {
            endpoint.setBeforeDeliver(null);
            if (refreshLater !== null) {
                clearTimeout(refreshLater);
                refreshLater = null;
            }
            stopFollowingFreeze();
            stopFollowingLocale();
            stopFollowingReferences();
            stopFollowingPanels?.();
            if (heldNotice) {
                // What it had not yet been shown saying goes unsaid: it is no longer there to have said it.
                clearTimeout(heldNotice.timer);
                heldNotice = null;
            }
            for (const token of [...registrations.keys()].reverse()) {
                release(token);
            }
            // A tab Studio's own page draws outlives the plugin that opened it. One the plugin
            // draws cannot: its frame is about to go, and an empty tab would be all that is left.
            if (options.tabs) {
                options.tabs.close(isOwnTab);
            } else {
                for (const tabId of openedTabs) {
                    services.ui.editors.close(tabId);
                }
            }
            openedTabs.clear();
            views.dispose();
        },
    };
}
