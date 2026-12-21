/**
 * What the two ends of a plugin realm channel agree on: the values the host keeps mirrored in the
 * realm, and what the realm is handed before the plugin's `setup` runs.
 *
 * Types only, shared by `host.ts` (Studio's page) and `realmApp.ts` (the plugin's frame).
 */

import type { PluginIdentity } from "@shared/types/pluginPermissions";
import type { NormalizedPluginManifestV2 } from "@shared/types/plugins";
import type { AssetsMap } from "@/lib/workspace/services/assets/types";
import type {
    PluginBlueprintFnEntry,
    PluginFreezeReason,
    PluginLocalizationKeyEntry,
    PluginStoryEntry,
    PluginSurfaceEntry,
    PluginWidgetTypeInfo,
} from "@/plugin";

/**
 * The reads a plugin makes synchronously - `app.services.assets.getMap()`, `workspace.frozen` and
 * the like. A realm of its own cannot ask and wait, so the host sends these ahead and again
 * whenever they change, and the plugin reads its copy.
 */
export type RealmMirror = {
    locale: string;
    frozen: boolean;
    freezeReason: PluginFreezeReason | null;
    assets: AssetsMap;
    stories: PluginStoryEntry[];
    surfaces: PluginSurfaceEntry[];
    globalFns: PluginBlueprintFnEntry[];
    localizationKeys: PluginLocalizationKeyEntry[];
    widgetTypes: PluginWidgetTypeInfo[];
    /**
     * The few words of Studio's own that the components bundled into a frame say - the label of a
     * search field's clear button - in the editor's language. Keyed by Studio's translation key.
     */
    kitWords: Record<string, string>;
};

/** The translation keys {@link RealmMirror.kitWords} carries. */
export const REALM_KIT_WORD_KEYS = ["common.clear"] as const;

export type RealmMirrorKey = keyof RealmMirror;

/** What `init` answers with. */
export type RealmInit = {
    plugin: PluginIdentity;
    manifest: NormalizedPluginManifestV2;
    mirror: RealmMirror;
    /** Dotted paths of every function on `app.privileged`, e.g. `fs.stat`. */
    privilegedMethods: string[];
    testProtocolVersion: number;
    /**
     * The enums `narraleaf-studio/plugin` exports, sent as the plain objects they are, so the
     * frame's copy of the module cannot drift from Studio's.
     */
    constants: RealmConstants;
};

export type RealmConstants = {
    AssetType: Record<string, string>;
    AssetSource: Record<string, string>;
    PanelPosition: Record<string, string>;
};

/**
 * The one message Studio's page posts to a plugin frame's window: it carries the port everything
 * else travels over. Anything else arriving on the window is ignored.
 */
export const REALM_HANDSHAKE = "nls-plugin-realm";

export type RealmHandshake = {
    type: typeof REALM_HANDSHAKE;
};

/**
 * What the frame exposes to Studio, beside the mirror updates the app itself listens for.
 *
 *  - `realm.load(entryUrl)`: import the plugin's entry, run its `setup`, and resolve once Studio
 *    has accepted everything it registered - or reject with why not.
 *  - `realm.unload()`: run the cleanup `setup` returned.
 */
export const REALM_LOAD = "realm.load";
export const REALM_UNLOAD = "realm.unload";

/**
 * The two `app.privileged` members that subscribe rather than ask. They answer with a token the
 * plugin cancels, synchronously, so the realm side builds that token itself.
 */
export const PRIVILEGED_SUBSCRIPTIONS: readonly string[] = ["agent.network.onFrame", "agent.tools.onApproval"];

/**
 * Views: where a plugin draws.
 *
 * A panel, an editor tab or a text preview a plugin contributes is a React component, and it stays
 * in the plugin's frame. What Studio's page puts where the component would have gone is a second
 * frame on the plugin's origin - a *view* - whose document runs no script at all; the plugin's
 * frame, being of the same origin, renders the component into it. So the component is never
 * handed to Studio, and nothing it draws can land outside the rectangle Studio gave it.
 *
 *  - `realm.view.mount`: a view's document is ready; render the named component into it.
 *  - `realm.view.update`: the props changed.
 *  - `realm.view.unmount`: Studio removed the view.
 *  - `realm.view.appearance`: Studio's accent, font, motion preference or language changed.
 *
 * And from the frame to Studio:
 *
 *  - `ui.views.failed`: the component threw while rendering; Studio shows what it shows for a
 *    panel of its own that failed.
 *  - `ui.views.pressed`: a pointer went down inside the view. Studio's page sees nothing of what
 *    happens in a frame, so this is what closes a menu left open outside it.
 */
export const REALM_VIEW_MOUNT = "realm.view.mount";
export const REALM_VIEW_UPDATE = "realm.view.update";
export const REALM_VIEW_UNMOUNT = "realm.view.unmount";
export const REALM_VIEW_APPEARANCE = "realm.view.appearance";
export const REALM_VIEW_FAILED = "ui.views.failed";
export const REALM_VIEW_PRESSED = "ui.views.pressed";

/** Names a component the plugin holds; what a definition carries in place of the component. */
export type RealmComponentRef = number;

/** What Studio's root element says about how the window looks; copied onto a view's own. */
export type RealmViewAppearance = {
    className: string;
    style: string;
    lang: string;
};

export type RealmViewMount = {
    /** Studio's number for this view; every later message about it carries the same one. */
    view: number;
    /** The `name` of the frame the view lives in, by which the plugin's frame finds it. */
    frame: string;
    component: RealmComponentRef;
    props: Record<string, unknown>;
    appearance: RealmViewAppearance;
};

/**
 * An icon as it crosses: the markup of one `<svg>`, which Studio draws as a mask in the colour of
 * the text around it. Never inserted into Studio's page as markup.
 */
export type RealmIcon = {
    svg: string;
};

/** The longest icon Studio accepts. A drawn icon is a few hundred characters. */
export const REALM_ICON_MAX_LENGTH = 16 * 1024;

/** A registration the host holds for the realm; the realm gives it back to `dispose`. */
export type RealmRegistration = number;

/** What a plugin node's `execute` is sent: the host's lazy inputs, read ahead. */
export type RealmNodeExecution = {
    params: Record<string, unknown>;
    inputs: Record<string, unknown>;
    eventName?: string;
    eventPayload?: Record<string, unknown>;
    signal?: AbortSignal;
};

/** What a text editor action is sent, and may answer with to replace the document. */
export type RealmTextEditorActionCall = {
    assetId: string;
    fileName: string;
    encoding: string;
    text: string;
};

/** The longest message a plugin may put in a notification Studio draws for it. */
export const REALM_NOTIFICATION_MAX_LENGTH = 2000;

/**
 * Contributions that hand Studio something to run inside its own page. They have no meaning
 * across realms; the plugin side refuses them with a sentence saying what to use instead.
 */
export const REALM_REFUSALS = {
    widgets: "app.services.widgets.register is not available to a plugin that runs in a frame of its own: a widget is drawn inside Studio's interface editor, which only Studio's own page can do. Draw the widget from the runtime entry with app.game.widgets.",
    storyActions: "app.services.story.actions is not available to a plugin that runs in a frame of its own yet.",
    ui: "This component of narraleaf-studio/plugin's `ui` is not available to a plugin that runs in a frame of its own yet.",
} as const;
