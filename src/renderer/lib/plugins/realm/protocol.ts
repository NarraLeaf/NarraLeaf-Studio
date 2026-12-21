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
};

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
    panels: "app.services.ui.panels is not available to a plugin that runs in a frame of its own yet.",
    editors: "app.services.ui.editors.open is not available to a plugin that runs in a frame of its own yet.",
    textPreview: "app.services.textEditor.registerPreview is not available to a plugin that runs in a frame of its own yet.",
    widgets: "app.services.widgets.register is not available to a plugin that runs in a frame of its own: a widget is drawn inside Studio's interface editor, which only Studio's own page can do. Draw the widget from the runtime entry with app.game.widgets.",
    storyActions: "app.services.story.actions is not available to a plugin that runs in a frame of its own yet.",
    ui: "The components of narraleaf-studio/plugin's `ui` are not available to a plugin that runs in a frame of its own yet.",
} as const;
