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
};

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
    panels: "app.services.ui.panels is not available to a plugin that runs in its own realm yet: a panel is drawn in the plugin's own frame, which a later Studio version provides.",
    editors: "app.services.ui.editors.open is not available to a plugin that runs in its own realm yet: an editor tab is drawn in the plugin's own frame, which a later Studio version provides.",
    textPreview: "app.services.textEditor.registerPreview is not available to a plugin that runs in its own realm yet: a preview is drawn in the plugin's own frame, which a later Studio version provides.",
    widgets: "app.services.widgets.register is not available to a plugin that runs in its own realm: a widget is drawn inside Studio's interface editor, which only Studio's own page can do. Draw the widget from the runtime entry with app.game.widgets.",
    storyActions: "app.services.story.actions is not available to a plugin that runs in its own realm yet.",
} as const;
