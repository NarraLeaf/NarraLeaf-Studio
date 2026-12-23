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
    PluginReference,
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
    activeReference: PluginReference | null;
    assets: AssetsMap;
    panelVisibility: Record<string, boolean>;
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
export const REALM_KIT_WORD_KEYS = [
    "common.clear",
    "dialogs.select.placeholder",
    "dialogs.select.searchPlaceholder",
] as const;

export type RealmMirrorKey = keyof RealmMirror;

/**
 * How long a run of changes is gathered before the mirror is sent, and the least time between two
 * readings of it that nothing but the plugin's own calls asked for.
 */
export const REALM_MIRROR_SETTLE_MS = 50;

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
 *  - `realm.hello()`: answers. That it does says the frame's script is there and running.
 *  - `realm.load(entryUrl)`: import the plugin's entry, and check that it is one.
 *  - `realm.setup()`: run its `setup`, and resolve once Studio has accepted everything it
 *    registered - or reject with why not. Apart from the import because it may take as long as it
 *    likes: `setup` can wait for the author.
 *  - `realm.unload()`: run the cleanup `setup` returned.
 */
export const REALM_HELLO = "realm.hello";
export const REALM_LOAD = "realm.load";
export const REALM_SETUP = "realm.setup";
export const REALM_UNLOAD = "realm.unload";

/**
 * The two `app.privileged` members that subscribe rather than ask. They answer with a token the
 * plugin cancels, synchronously, so the realm side builds that token itself.
 */
export const PRIVILEGED_SUBSCRIPTIONS: readonly string[] = ["agent.network.onFrame", "agent.tools.onAwaitingApproval"];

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
 *
 * A press inside a view is not among them. Studio's page sees nothing of what happens in a frame,
 * and has to know of a press - it is what closes a menu left open outside the view, and what
 * says the author is using the plugin - but it learns of one from the main process, which saw
 * the input itself (`FrameInputNotice`), and not from the frame, which could say so at any time.
 *
 *  - `ui.views.key`: see the stand-ins, below.
 *  - `ui.views.tip`: the pointer has come to rest on a control in the view that has a tooltip
 *    (`data-tip`), or has left it. The view works out which control and when, with the same
 *    code Studio's window uses; Studio draws the bubble, in its page, beside that control. A
 *    view's document is clipped to its rectangle, so a bubble drawn inside it would be cut off
 *    at the panel's edge - and would not be Studio's.
 */
export const REALM_VIEW_MOUNT = "realm.view.mount";
export const REALM_VIEW_UPDATE = "realm.view.update";
export const REALM_VIEW_UNMOUNT = "realm.view.unmount";
export const REALM_VIEW_APPEARANCE = "realm.view.appearance";
export const REALM_VIEW_FAILED = "ui.views.failed";
export const REALM_VIEW_TIP = "ui.views.tip";

/**
 * Stand-ins: what a plugin's view cannot draw, because it ends at its own edge.
 *
 * The list of a select, a context menu, a dialog, the asset picker - each is drawn over the
 * window, outside any one panel. A view is a frame and cannot reach there, and must not: what is
 * drawn outside a plugin's rectangle has to be Studio's. So the plugin's side of each such
 * component (`frame/standIns.tsx`) draws only its closed state, and while it is open asks Studio
 * to draw the real one - Studio's own component, in Studio's page - at the place in the view it
 * names. What the author picks there comes back as an event.
 *
 *  - `ui.standIns.show`: show this stand-in, or change what it shows.
 *  - `ui.standIns.hide`: take it away.
 *  - `realm.standIn.event`: something happened in it - a choice, a confirmation, a dismissal.
 *    Carried by name, never as a function: a component passes new functions on every render,
 *    and each one that crossed would be kept for the life of the channel. `close` is news, not
 *    a request: by the time it arrives Studio has taken the stand-in down, dialogs included.
 *  - `ui.views.key`: a key Studio may want was pressed while focus was inside a view. A frame's
 *    keys never reach Studio's page, so without this Escape would not close a dialog and no
 *    shortcut would work while a plugin's panel had focus.
 */
export const REALM_STANDIN_SHOW = "ui.standIns.show";
export const REALM_STANDIN_HIDE = "ui.standIns.hide";
export const REALM_STANDIN_EVENT = "realm.standIn.event";
export const REALM_VIEW_KEY = "ui.views.key";
/** Studio to the frame: what `RealmViewFreeze` says for a view changed. */
export const REALM_VIEW_FREEZE = "realm.view.freeze";

export const REALM_STANDIN_KINDS = [
    "select",
    "combobox",
    "contextMenu",
    "assetSelector",
    "confirm",
    "alert",
    "dialog",
    "wordsField",
] as const;
export type RealmStandInKind = typeof REALM_STANDIN_KINDS[number];

/** A box in a view's own coordinates: from the top left corner of what the view shows. */
export type RealmRect = { x: number; y: number; width: number; height: number };

export type RealmStandInShow = {
    view: number;
    /** The plugin's number for this stand-in; events about it carry the same one. */
    standIn: number;
    kind: RealmStandInKind;
    /** Where in the view it is anchored; null for what Studio centres in the window. */
    rect: RealmRect | null;
    props: Record<string, unknown>;
    /**
     * The dialog stand-in whose contents this one was opened from, when it was: its `rect` is
     * then measured in that dialog's contents rather than in the view.
     */
    within?: number;
    /**
     * For a stand-in that stays in the flow of the view (the words field): the part of `rect`
     * the view actually shows, after everything that scrolls or clips around it. Studio draws
     * no more of its component than this, so it is cut off where the view's own content is.
     */
    clip?: RealmRect;
};

/**
 * A key press as it crosses.
 *
 * What the frame sends is a request: this key was pressed in the view, the plugin did not answer
 * it, and Studio may want it. Studio repeats a key in its own page only when the main process saw
 * that very key go down with focus in that very frame (`FrameInputNotice`), and repeats each one
 * it saw once. So a plugin can keep a key from Studio by not passing it on, and cannot press one
 * the author did not.
 *
 * A key that is repeated is treated as typed into a text field, wherever in the view it was
 * pressed: the shortcuts Studio allows while typing fire, as they would for the author typing in
 * a field of Studio's own, and the others do not.
 */
export type RealmViewKey = {
    key: string;
    code: string;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    repeat: boolean;
};

const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Control", "Shift", "Alt", "Meta"]);

/**
 * The keys that walk a menu and choose from it. They cross only while a context menu of the
 * plugin's is up, when they are the menu's and do nothing in the view.
 */
export const REALM_MENU_KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Home", "End"]);

/**
 * The keys Studio is told about: Escape, the function keys, and anything pressed with Ctrl, Alt
 * or the command key - what a shortcut or a dismissal is made of. Plain typing stays in the view.
 * Asked on both sides: by the frame, to decide what to pass on, and by Studio, of what arrives.
 */
export function isStudioKey(key: Pick<RealmViewKey, "key" | "ctrlKey" | "altKey" | "metaKey">): boolean {
    if (MODIFIER_KEYS.has(key.key)) {
        return false;
    }
    return key.key === "Escape" || /^F\d{1,2}$/.test(key.key) || key.ctrlKey || key.metaKey || key.altKey;
}

/**
 * The view number of what a plugin shows from no view at all: the dialog an action opens, drawn
 * from a root the plugin made in its own frame. Views are numbered from one.
 */
export const REALM_AMBIENT_VIEW = 0;
/** What may be shown from no view: only what Studio draws over the whole window. */
export const REALM_AMBIENT_KINDS: readonly RealmStandInKind[] = ["dialog", "confirm", "alert", "assetSelector"];

/**
 * Frame to Studio: put this text on the clipboard. Answered only just after the author acted -
 * pressed or typed in one of the plugin's views, chose something in what Studio drew for it, or
 * used an action, a key or a rail button of its own. Studio decides whether they did from what
 * it saw itself; nothing the frame sends counts as the author having done anything.
 */
export const REALM_CLIPBOARD_WRITE = "ui.clipboard.writeText";
export const REALM_CLIPBOARD_MAX_LENGTH = 1_000_000;
/**
 * How long after the author pressed, typed or chose something of a plugin's the plugin may still
 * write to the clipboard. The browser's own rule for a page, kept for a frame that the browser
 * does not count the press for.
 */
export const REALM_AUTHOR_ACT_MS = 5000;

/** How many stand-ins one view may have showing at once, words fields aside. */
export const REALM_STANDINS_PER_VIEW = 8;
/**
 * How many words fields one view may have showing at once. They are counted apart: a field is in
 * the flow of the view, so an editor with a list of rows shows one per row, where nothing opens
 * eight lists at a time. Only the fields the view is showing are asked for.
 */
export const REALM_WORDS_FIELDS_PER_VIEW = 32;
/** The most options a select, or rows a menu, may be sent with. */
export const REALM_STANDIN_MAX_ITEMS = 2000;

/** Names a component the plugin holds; what a definition carries in place of the component. */
export type RealmComponentRef = number;

/** What Studio's root element says about how the window looks; copied onto a view's own. */
export type RealmViewAppearance = {
    className: string;
    style: string;
    lang: string;
    /** How long the pointer rests on a control before its tooltip shows, in milliseconds. */
    tipDelay: number;
};

/** A tooltip to draw: the words, and the control they belong to, in the view's coordinates. */
export type RealmViewTip = {
    rect: RealmRect;
    text: string;
    side: "top" | "bottom" | "left" | "right";
    /** The key that does what the control does, already formatted. */
    shortcut?: string;
};
/** The longest tooltip drawn; the rest is cut. */
export const REALM_TIP_MAX_LENGTH = 500;

/**
 * Whether the controls in a view that write project data are switched off right now, and the one
 * sentence Studio shows on a control that is. What `ui.useFreezeGuard()` answers from.
 *
 * Worked out by Studio where the view sits in the window, with the hook its own panels use: the
 * project may be frozen, this part of the window may be showing a version that has already
 * happened, an agent may hold the editor. The plugin is told the answer, not the cause.
 */
export type RealmViewFreeze = { frozen: boolean; reason: string };

export type RealmViewMount = {
    /** Studio's number for this view; every later message about it carries the same one. */
    view: number;
    /** The `name` of the frame the view lives in, by which the plugin's frame finds it. */
    frame: string;
    component: RealmComponentRef;
    props: Record<string, unknown>;
    appearance: RealmViewAppearance;
    freeze: RealmViewFreeze;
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
/** How many registrations of one plugin's Studio keeps standing at once. One `registerMany` is one. */
export const REALM_REGISTRATIONS_MAX = 10_000;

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
/**
 * What Studio sends when it wants the block of a plugin's story action.
 *
 * The plugin's `createBlock` asks for ids as it goes, and an id has to be Studio's to give. So
 * Studio sends a handful with the request, which is more than a row and its children use.
 */
export type RealmStoryBlockRequest = { ids: string[]; initialText?: string };
/** How many ids go with one {@link RealmStoryBlockRequest}. */
export const REALM_STORY_BLOCK_IDS = 32;
/** The longest text a row of a plugin's story action is shown as. */
export const REALM_STORY_ROW_WORDS_MAX = 500;
/** How long what a plugin said a row reads as is taken as still true before it is asked again. */
export const REALM_STORY_ROW_WORDS_FRESH_MS = 3000;

export const REALM_REFUSALS = {
    widgets: "app.services.widgets.register is not available to a plugin that runs in a frame of its own: a widget is drawn inside Studio's interface editor, which only Studio's own page can do. Draw the widget from the runtime entry with app.game.widgets.",
    ui: "This component of narraleaf-studio/plugin's `ui` is not available to a plugin that runs in a frame of its own yet.",
} as const;
