import type { AssetVariantMap } from "../assetSet";
import { isContainerFlowLayoutParent } from "./container";
import {
    CONTRIBUTED_WIDGET_PART_SLOT_KEY,
    getContributedWidget,
    getContributedWidgetPartSlots,
} from "./contributedWidgets";
import type { UIInputActionDef, UISurfaceActionEnablement } from "./inputAction";
import { getUIListChildSlot, isListLikeWidgetType, isUIListScrollbarSlot, UI_LIST_LIKE_WIDGET_TYPES } from "./list";
import type { UIElementNavigation, UISurfaceNavigation } from "./navigation";
import type { UIPageAnimationSettings } from "./pageAnimation";
import type { UIPageMusicSetting } from "./pageMusic";
import { getUISliderChildSlot } from "./slider";
import type { UIStructDef, UIStructId } from "./struct";
import type { UISurfaceBackgroundImage } from "./surfaceBackgroundImage";
import { getUISwitchChildSlot } from "./switch";

/**
 * The interface document version this build writes.
 *
 * v13: every text site has one source of words and stores only that one (`textSourceMigration.ts`).
 * A keyed element holds its key's name and no words of its own, an element's own words are
 * translated whenever the project has a second language - the switch that opted them in is gone -
 * and keys are read whether or not the project has a source language. An older Studio must refuse
 * it: it would leave the words of a v13 document untranslated, and draw a keyed element's missing
 * words as blank in a project without a source language. The step from v12 needs the key registry
 * and the translation files, so it is not run in `migrateSchemaVersion` with the others: every
 * reader that meets an older document runs `migrateUITextSourcesV13` itself, with the project's.
 *
 * A component's text parameters arrived in the same version (`componentTextParams.ts`): a parameter
 * of `type: "text"`, the key an instance may name for one (`UIComponentLink.paramKeys`), and the
 * `componentParam` value binding a text or a button inside the definition shows it through. A Studio
 * that reads v12 would draw every placement with the definition's sample words and translate none of
 * them, and it refuses v13 already, so they carry no version of their own.
 *
 * v14: a page declares the values it is opened with (`UIAppSurface.params`, `pageParams.ts`). Nothing
 * is converted - a page without declarations reads exactly as before - but an older Studio has no
 * reading for one: the nodes that open such a page would show inputs it does not know as broken
 * wires, and a game it built would open the page without the values. So it must refuse the document
 * rather than load it and quietly lose them.
 *
 * Text and list parameters arrived in the same version (`pageTextParams.ts`): a parameter of `type:
 * "text"`, whose default is words translated like an element's own, and the `pageParam` value binding a
 * text or a button on the page shows it through; and `type: "list"` with the shape of its rows
 * (`UIPageParam.struct`). A Studio that reads v13 refuses v14 already, so they carry no version of
 * their own.
 *
 * v15: elements record auto layout sizing and positioning (`UILayout.widthSizing`,
 * `heightSizing`, `positioning`). An older Studio ignores them and draws Hug/Fill as fixed sizes,
 * so it must refuse the document instead of opening a layout that cannot behave the same way.
 */
export const UI_DOCUMENT_SCHEMA_VERSION = 15 as const;

/**
 * The oldest UI document version this build can read.
 *
 * The versions from v2 up to v11 were bumps and nothing more: each one recorded that an older Studio
 * must refuse a newer document (a list slot, a value binding, a stage slot it has no reading for),
 * and none of them converted a document, so a v10 document differs from a v11 one by nothing a
 * reader has to reconstruct. Only v1 ever needed real work - surfaces named `playerStageSurface`
 * before a stage surface named the slot it mounts into - and that step is gone, so v1 is refused with
 * the rest of what is under the floor. See `UIDocumentService.migrateSchemaVersion`. The steps to
 * v12 and v13 are real, and neither moved the floor.
 */
export const UI_DOCUMENT_MIN_SUPPORTED_VERSION = 10;

export type UIDocumentVersion = number;
export type UIDocumentId = string;
export type UISurfaceId = string;
export type UIElementId = string;

export type UIDocument = {
    schemaVersion: UIDocumentVersion;
    id: UIDocumentId;
    name: string;
    surfaces: UISurface[];
    components?: UIComponentDefinition[];
    elements: Record<UIElementId, UIElement>;
    /**
     * The shapes this document's widgets describe their data with, keyed by id.
     *
     * No authoring surface manages this table: an author edits the fields on the widget that uses
     * them, and a widget stores only the id. It is a document-level table rather than a copy on each
     * widget so that a shape has one spelling for the whole project - which is what lets one list's
     * content feed another's, and what a Break node's pins are generated from. The rules that keep
     * an implicit library safe to edit are in `struct.ts`.
     */
    structs?: Record<UIStructId, UIStructDef>;
    /**
     * What the gestures of this project mean, keyed by id.
     *
     * The vocabulary half of the input model: "advance", "skip", "open the menu" - named once for
     * the whole project, with the bindings a surface gets unless it says otherwise. A surface stores
     * only the id, in {@link UISurface.actions}, so renaming an action here renames it everywhere
     * and rebinding it rebinds every surface that took the default. The rules are in
     * `inputAction.ts`.
     */
    actions?: Record<string, UIInputActionDef>;
    /**
     * The page the game starts on, by id.
     *
     * Absent means the page carrying `MAIN_APP_SURFACE_ID` - the id a new document gives its first
     * page, and the only entry a document had before this field existed - so a document whose author
     * never moved the entry stays exactly as short as it was. Read only through `resolveEntrySurface`
     * (`entrySurface.ts`), which also says what a pointer that has lost its page falls back to.
     *
     * A pointer rather than an id swap: a page's id is what its blueprints are filed under and what
     * every `Go Page` names, so making another page the entry must not change which id it has.
     *
     * Carries no schema bump, for the reason `actions` and `structs` did not: absence already means a
     * defined answer, so a document written before this field reads correctly without one.
     */
    entrySurfaceId?: UISurfaceId;
    meta?: UIDocumentMeta;
};

export type UIDocumentMeta = {
    createdAt?: string;
    updatedAt?: string;
};

export type UIHost = "app" | "player";

export type UISurfaceKind = "appSurface" | "stageSurface";

export type UIStageSlotId = "onStage" | "dialog" | "notification" | "choice" | "nvl";

export type UIStageSurfaceMount = {
    kind: "slot";
    slotId: UIStageSlotId;
};

export type UIAppSurface = {
    id: UISurfaceId;
    name: string;
    host: "app";
    kind: "appSurface";
    designSize: UISurfaceDesignSize;
    rootElementId: UIElementId;
    settings?: UISurfaceSettings;
    /**
     * Which of the project's actions this surface answers. An id here names an entry of
     * {@link UIDocument.actions}; absent means it answers none of them.
     *
     * Input that lands on this surface's content stops here whether or not an action answered it,
     * unless the action that answered says otherwise. There is no surface-wide setting for that: a
     * surface drawn over another is drawn over it, and an action is the only thing that knows
     * whether what it just did leaves anything for the surface behind to do.
     */
    actions?: UISurfaceActionEnablement[];
    /** The values this page is opened with, in author order. See {@link UIPageParam}. */
    params?: UIPageParam[];
};

/**
 * A value whoever opens a page hands it, declared on the page.
 *
 * The page's counterpart of a component's parameter ({@link UIComponentParam}): placing a page - in a
 * Page widget, or by opening it - is the same act as placing a component, and both say up front what
 * the placement supplies. One contract read from both ends. The page declares what it takes; the
 * nodes that open it by name (`Go Page`, `Replace Page`, `Show Layer`, `Set Frame Page`) grow one typed
 * input per declaration, a Page widget's inspector one field, and `Get Page Param` reads one back
 * from a dropdown. Before this, the two ends met on a key typed into both, which nothing checked.
 *
 * Only a page declares them. A Game UI is mounted by the player, which opens it with nothing.
 *
 * `id` is what blueprints point at - the inputs of the nodes that open the page and the `Get Page
 * Param` that reads it - so renaming a parameter unpoints nothing. `name` is the key the page's props
 * carry the value under, and so what everything that reads props by name sees: a script's
 * `getPageProps()`, a list bound to a page prop, `Get Page Props`, and `Show Confirm`, which opens its
 * page with `message` and `buttons`. Names are unique on a page; ids are unique on a page.
 */
export type UIPageParam = {
    id: string;
    name: string;
    type: UIPageParamType;
    /**
     * For a `list`: the shape each row has, as a struct id (an engine shape such as `nl.confirmButton`,
     * a plugin's, or one of the project's). It types the value on both ends - the inputs that give it
     * and `Get Page Param` - and a list on the page bound to it is checked against it. Absent for
     * every other type, and for a list of rows of no declared shape.
     */
    struct?: string;
    /**
     * What the page reads when whoever opened it gave nothing for this name, in the declared type.
     * Absent reads as the type's empty value (`uiPageParamDefaultValue`).
     */
    defaultValue?: unknown;
};

/**
 * What a page parameter holds.
 *
 * - `string`, `number`, `boolean`: a value, as a blueprint pin carries it.
 * - `text`: words a player reads. A string on every pin, but its default is translated like an
 *   element's own words, and a text or a button on the page can show it directly through a
 *   `pageParam` value binding - the page's counterpart of a component's text parameter.
 * - `list`: rows, each of the shape `UIPageParam.struct` names - what a list on the page draws.
 * - `json`: anything else - a record, rows of no declared shape.
 */
export type UIPageParamType = "string" | "text" | "number" | "boolean" | "list" | "json";

export type UIStageSurface = {
    id: UISurfaceId;
    name: string;
    host: "player";
    kind: "stageSurface";
    designSize: UISurfaceDesignSize;
    rootElementId: UIElementId;
    settings?: UISurfaceSettings;
    mount: UIStageSurfaceMount;
    slots?: Record<string, UISlotDefinition>;
    /** @see UIAppSurface.actions */
    actions?: UISurfaceActionEnablement[];
};

export type UISurface = UIAppSurface | UIStageSurface;

export type UISurfaceDesignSize = {
    width: number;
    height: number;
};

export type UISurfaceSettings = {
    backgroundColor?: string;
    /**
     * Painted over {@link backgroundColor}, inside the design area only - the letterbox bars around
     * a scaled Surface keep showing the colour, so the two settings are not alternatives.
     */
    backgroundImage?: UISurfaceBackgroundImage;
    /**
     * What a page does to the music while it is the page on screen: play this, or silence. Absent
     * keeps whatever is playing (see `pageMusic.ts`). Read for pages only: a Game UI is drawn over
     * the running scene, whose own music is what plays there.
     */
    music?: UIPageMusicSetting;
    pageAnimation?: UIPageAnimationSettings;
    /** Where the focus starts when this Surface opens, and whether it is put there. See `navigation.ts`. */
    navigation?: UISurfaceNavigation;
    /**
     * What the asset set this Surface's own background names resolves to, per locale. Build-written
     * exactly as {@link UIElement.assetVariants} is, and here rather than on the Surface so the
     * answer sits beside the only asset a Surface names by itself.
     */
    assetVariants?: AssetVariantMap;
};

export type UISlotDefinition = {
    id: string; 
    name: string;
    rootElementId?: UIElementId;
};

export type UIComponentId = string;

export type UIComponentDefinition = {
    id: UIComponentId;
    name: string;
    rootElementId: UIElementId;
    elements: Record<UIElementId, UIElement>;
    /** Declared in the component's own inspector; each instance supplies its own values. */
    params?: UIComponentParam[];
    previewMeta?: {
        width?: number;
        height?: number;
    };
    createdAt?: string;
    updatedAt?: string;
};

/**
 * A value an instance supplies to the component it is an instance of.
 *
 * Without these a component is only worth placing once. Twelve save slots differ by one string - the
 * save id - and sharing a definition means sharing its blueprint, so twelve instances would read the
 * one literal baked into it and every slot would show the same save. The repeated thing is exactly
 * the thing worth making a component of, so the difference has to live on the instance.
 *
 * Three types (`UIComponentParamType`). A `string` is what a text field gives back - an index, an id,
 * a mode - and reaches the definition only through a blueprint's `Get Component Param`. A `text` is
 * words a player reads: an instance gives them the way a text's words are given, written directly or
 * as a translation key, and a text or a button inside the definition shows them through a
 * `componentParam` value binding, translated per placement (`componentTextParams.ts`). An
 * `audioTrack` is one of the project's audio tracks, stored as its id and picked by its name - what a
 * volume slider placed once per track reads, so an author never types a track's id. Adding a type
 * later is additive as long as `type` stays required.
 */
export type UIComponentParam = {
    /** Stable identity. Blueprints and instance values reference this, so renaming `name` is free. */
    id: string;
    /** What the author called it, shown in the instance's inspector. */
    name: string;
    type: UIComponentParamType;
    /**
     * Used by an instance that has not overridden it, and by the definition's own preview. For a
     * `text` parameter these are words written directly, translated through the definition's own unit
     * (`uiComponentParamUnitId(componentId, paramId)`).
     */
    defaultValue: string;
};

/**
 * What a component parameter holds: a plain string, words a player reads, or an audio track. See
 * {@link UIComponentParam}.
 *
 * All three are stored as a string, so a Studio that does not know a type reads the parameter as a
 * plain string and loses nothing but the picker.
 */
export type UIComponentParamType = "string" | "text" | "audioTrack";

/** Whether a parameter holds words a player reads, which a text inside the definition may be bound to. */
export function isUIComponentTextParam(param: { type?: string } | null | undefined): boolean {
    return param?.type === "text";
}

/** Whether a parameter holds one of the project's audio tracks, by id, picked from the track list. */
export function isUIComponentAudioTrackParam(param: { type?: string } | null | undefined): boolean {
    return param?.type === "audioTrack";
}

/** A parameter's declared type, read defensively: anything unknown is a plain string. */
export function readUIComponentParamType(param: { type?: unknown } | null | undefined): UIComponentParamType {
    return param?.type === "text" || param?.type === "audioTrack" ? param.type : "string";
}

export type UIComponentLink = {
    componentId: UIComponentId;
    linked: true;
    /** Values by param id. Absent ids fall back to the definition's `defaultValue`. */
    params?: Record<string, string>;
    /**
     * The translation key a text parameter's value is read from, by param id.
     *
     * The same choice a text's words make: a value names a key or holds words of its own, and stores
     * only that one - naming a key removes the words from `params`, and writing words removes the key.
     * Read only for a `text` parameter; a key here wins over words in `params`, as it does on an
     * element.
     */
    paramKeys?: Record<string, string>;
};

export type UIElementExtraComponentLink = {
    componentLink?: UIComponentLink;
};

/** Types that may own `childrenIds` (structural parents). Leaf widgets must stay childless. */
const UI_PARENT_CAPABLE_ELEMENT_TYPES = new Set<string>(["nl.root", "nl.container", "nl.button", "nl.slider", "nl.switch", ...UI_LIST_LIKE_WIDGET_TYPES]);
/** Types that accept ordinary user-inserted children. Structural part parents can be narrower. */
const UI_USER_CHILD_PARENT_ELEMENT_TYPES = new Set<string>(["nl.root", "nl.container", "nl.button", ...UI_LIST_LIKE_WIDGET_TYPES]);

/**
 * Whether a plugin's widget said it holds children, and which kind of parent it is.
 *
 * Its own declaration on the widget module, read through the realm's plugin registrations rather
 * than copied into the sets above, so a plugin switched off stops accepting children the moment it
 * stops being drawn. Two answers, as the built-in widgets have: `acceptsChildren` is the Container
 * one - it takes whatever an author puts in it - and `partSlots` is the Slider one - it holds the
 * parts it built and nothing else (see {@link getUIStructuralChildSlot} for how a part is told
 * from anything else).
 */
function contributedWidgetParentKind(elementType: string): "none" | "user" | "parts" {
    const declared = getContributedWidget(elementType);
    if (!declared) {
        return "none";
    }
    if ((declared.partSlots?.length ?? 0) > 0) {
        return "parts";
    }
    return declared.acceptsChildren === true ? "user" : "none";
}

export function uiElementTypeAcceptsChildren(elementType: string): boolean {
    return UI_PARENT_CAPABLE_ELEMENT_TYPES.has(elementType) || contributedWidgetParentKind(elementType) !== "none";
}

export function uiElementTypeAcceptsUserChildren(elementType: string): boolean {
    return UI_USER_CHILD_PARENT_ELEMENT_TYPES.has(elementType) || contributedWidgetParentKind(elementType) === "user";
}

export type UIElement = {
    id: UIElementId;
    type: string;
    name?: string;
    parentId: UIElementId | null;
    childrenIds: UIElementId[];
    layout: UILayout;
    style?: UIStyle;
    props?: Record<string, unknown>;
    valueBindings?: Record<string, UIElementValueBinding>;
    /**
     * How this element arrives and leaves - the same record a Surface uses for its page animation.
     * Absent means it does neither. Read it through `elementAnimation.ts` rather than directly.
     *
     * Its own field rather than a `props` key, because it belongs to the placement and not to the
     * widget: every type has one, no renderer reads it, and a linked component instance may set it
     * even though its props come from the definition.
     */
    animation?: UIPageAnimationSettings;
    /**
     * How the player reaches this element without a pointer - whether it can hold the focus, where
     * a direction goes from it, whether it is a group. Absent on almost every element: a control is
     * reachable without saying so. Read it through `navigation.ts`.
     *
     * Its own field for the reason {@link animation} is: it belongs to the placement, every type has
     * one, and a linked component instance may set it.
     */
    navigation?: UIElementNavigation;
    extra?: Record<string, unknown>;
    /**
     * What each asset set THIS element names resolves to, per locale.
     *
     * **Never authored and never on disk under `editor/`.** It is written while a package is being
     * assembled (`@shared/build/uiAssetSets`) and exists only in the bundle a game runs from, which
     * is why editing a widget cannot produce one and why version control never sees it.
     *
     * It sits on the element rather than in a document-wide table for the reason the story row's
     * copy gives: a table would enumerate every localized asset the project has, which is the one
     * thing a protected pack refuses to disclose. One element discloses the variants of the sets
     * that element itself uses, which is what drawing the widget already discloses.
     *
     * Keyed by the set id the props still name - the prop keeps the set id, so a widget whose map is
     * missing fails loudly at a resolver rather than quietly fetching one language's picture.
     */
    assetVariants?: AssetVariantMap;
};

export function getUIComponentLink(element: Pick<UIElement, "extra"> | null | undefined): UIComponentLink | null {
    const raw = element?.extra?.componentLink;
    if (!raw || typeof raw !== "object") {
        return null;
    }
    const link = raw as Partial<UIComponentLink>;
    if (link.linked !== true || typeof link.componentId !== "string" || link.componentId.trim().length === 0) {
        return null;
    }
    // Rebuilt rather than spread, so a link cannot smuggle unknown keys through; params are copied
    // across explicitly because dropping them here would silently unset every instance value.
    const params: Record<string, string> = {};
    if (link.params && typeof link.params === "object" && !Array.isArray(link.params)) {
        for (const [id, value] of Object.entries(link.params as Record<string, unknown>)) {
            if (typeof value === "string") {
                params[id] = value;
            }
        }
    }
    const paramKeys: Record<string, string> = {};
    if (link.paramKeys && typeof link.paramKeys === "object" && !Array.isArray(link.paramKeys)) {
        for (const [id, value] of Object.entries(link.paramKeys as Record<string, unknown>)) {
            if (typeof value === "string" && value.trim()) {
                paramKeys[id] = value.trim();
            }
        }
    }
    return {
        componentId: link.componentId,
        linked: true,
        ...(Object.keys(params).length > 0 ? { params } : {}),
        ...(Object.keys(paramKeys).length > 0 ? { paramKeys } : {}),
    };
}

/** Declared params of a component definition, in author order. */
export function getUIComponentParams(component: Pick<UIComponentDefinition, "params"> | null | undefined): UIComponentParam[] {
    const raw = component?.params;
    if (!Array.isArray(raw)) {
        return [];
    }
    return raw.filter(
        (param): param is UIComponentParam =>
            Boolean(param) &&
            typeof param === "object" &&
            typeof (param as UIComponentParam).id === "string" &&
            (param as UIComponentParam).id.trim().length > 0,
    );
}

/**
 * What a param resolves to for one instance: the instance's own value, or the declared default.
 *
 * An undeclared id resolves to the empty string rather than undefined - blueprints have one empty
 * value, and a param that was renamed out from under an instance should read as blank, not crash.
 *
 * This is the value a blueprint reads (`Get Component Param`): the string as the instance stores it.
 * A text parameter that names a translation key reads as the key's name, which a `Translation Key
 * Text` node turns into the key's words; the words a placement shows are resolved per placement by
 * `resolveUIComponentTextParams`, translated.
 */
export function resolveUIComponentParams(
    component: Pick<UIComponentDefinition, "params"> | null | undefined,
    link: UIComponentLink | null | undefined,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const param of getUIComponentParams(component)) {
        const key = isUIComponentTextParam(param) ? link?.paramKeys?.[param.id] : undefined;
        if (key) {
            out[param.id] = key;
            continue;
        }
        const supplied = link?.params?.[param.id];
        out[param.id] = typeof supplied === "string" ? supplied : (param.defaultValue ?? "");
    }
    return out;
}

export function isLinkedUIComponentElement(element: Pick<UIElement, "extra"> | null | undefined): boolean {
    return getUIComponentLink(element) != null;
}

export type UIElementValueBindingValueType = "string" | "json" | "float" | "boolean";

export type UIElementValueBinding =
    | {
          kind: "blueprintValue";
          blueprintId: string;
          valueType: UIElementValueBindingValueType;
      }
    /**
     * Read one declared field of the list item this element is being drawn for.
     *
     * The whole reason the struct model exists. Reaching a row's own data used to take a private
     * blueprint per element - Get List Item Props into Get JSON Field with the key typed into a
     * string pin - which is three abstractions deep for "show the title". This is the same read with
     * none of them: the field is picked from a dropdown, and an element outside an item template
     * simply has nothing to bind to.
     *
     * No `valueType` of its own. The field declares one and the bound prop declares one, and the
     * conversion between them belongs to the target, not to the binding - the same reason the
     * slider's binding does not restate that a slider holds a number.
     */
    | {
          kind: "listItemField";
          fieldId: string;
      }
    /**
     * Show the value one placement gives a text parameter of the component this element is part of.
     *
     * The component's counterpart of `listItemField`, and the same kind of read: no graph, nothing
     * kept alive - the value is taken from the placement being drawn (`resolveUIComponentTextParams`),
     * so the editing canvas draws each placement with its own words, and the game translates each
     * through the placement's own unit or reads the key it names. Only a text parameter answers one,
     * and only a widget's words take one; outside a placement (the component's own editor) the
     * element's own words are drawn, as sample text.
     */
    | {
          kind: "componentParam";
          paramId: string;
      }
    /**
     * Show the value the page this element is on was opened with for one of its text parameters.
     *
     * The page's counterpart of `componentParam`, read the same way: no graph - the value is taken from
     * the props the page was opened with (`resolveUIPageTextParams`), words given at the opening shown
     * as given, the declared default translated through the page's own unit. Only a text parameter
     * answers one, only a widget's words take one, and only on a page: a component's insides and a
     * Game UI have no page parameters to show. The editing canvas, where the page has not been opened,
     * draws the default, or the element's own words as sample text while the default is empty.
     */
    | {
          kind: "pageParam";
          paramId: string;
      };

/**
 * How an element takes its size along one axis.
 *
 * - `fixed`: the authored `width`/`height` in pixels.
 * - `hug`: the element's own content (only meaningful for auto layout frames and text-like widgets).
 * - `fill`: the space its auto layout parent leaves free on that axis.
 */
export type UILayoutSizing = "fixed" | "hug" | "fill";

/** Whether a child takes part in its auto layout parent's flow or is placed by its own x/y. */
export type UILayoutPositioning = "auto" | "absolute";

export type UILayout = {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    opacity?: number;
    visible?: boolean;
    /** When true, width and height stay proportional in the inspector and on-canvas resize. */
    lockAspectRatio?: boolean;
    /** Auto layout sizing on the horizontal axis. Absent reads as `"fixed"`. */
    widthSizing?: UILayoutSizing;
    /** Auto layout sizing on the vertical axis. Absent reads as `"fixed"`. */
    heightSizing?: UILayoutSizing;
    /**
     * Whether this element is a normal auto layout child or is positioned freely inside its parent.
     * Absent reads as `"auto"`; it has no effect outside an auto layout parent.
     */
    positioning?: UILayoutPositioning;
};

export type UIStyle = Record<string, unknown>;

/**
 * True when this element acts as a flow-layout parent: direct children use flex inside the parent
 * instead of canvas absolute positioning (`nl.list`, or `nl.container` with stack/scroll layout).
 *
 * This is the **child layout** axis (`getContainerChildLayoutParticipation` for containers), not
 * `clipContent`: clipping can still hide overflow without changing flex vs absolute rules.
 */
export function isUIFlowLayoutParentElement(element: UIElement): boolean {
    if (isListLikeWidgetType(element.type)) {
        return true;
    }
    return isContainerFlowLayoutParent(element);
}

/**
 * Widgets that build and place their own children, and how to read the slot marker off one.
 *
 * A table rather than a chain of `parent.type === "nl.x" && getUIXChildSlot(...)` tests, because
 * every such chain that misses a row fails silently. The switch had to be added to four of them by
 * hand and a fifth - the tree-move planner - was missed, which is how a thumb could be dragged out
 * of its own switch. A new part-owning widget is one row here - a built-in one; a plugin's widget
 * says it owns parts in its own declaration, which {@link getUIStructuralChildSlot} reads after this.
 */
// The type argument goes on `new Map`, not on the const: inference from the entries alone widens to
// the FIRST reader's return type and then rejects the second.
const UI_STRUCTURAL_SLOT_READERS = new Map<string, (extra: Record<string, unknown> | undefined) => string | null>([
    ["nl.slider", getUISliderChildSlot],
    ["nl.switch", getUISwitchChildSlot],
]);

/**
 * The prop a built-in part owner keeps each of its parts' ids in, by slot.
 *
 * The slot marker says which part a child is; this prop is how the widget and its properties panel
 * find it. The renderer falls back to the marker when the prop names nothing, the panel does not -
 * so a part that arrives in a slot by any route other than the widget building it (a paste into an
 * emptied slot) has to be pointed at here too, or the panel reports the slot empty and its repair
 * button builds a second part over the first. A plugin's widget finds its parts by marker alone and
 * has no row.
 */
const UI_STRUCTURAL_SLOT_POINTER_PROPS = new Map<string, Readonly<Record<string, string>>>([
    ["nl.slider", { track: "trackElementId", handle: "handleElementId" }],
    ["nl.switch", { track: "trackElementId", thumb: "thumbElementId" }],
]);

/** The prop that holds the id of `parentType`'s part in `slot`, or null when the widget keeps none. */
export function getUIStructuralSlotPointerProp(parentType: string | undefined, slot: string): string | null {
    if (parentType == null) {
        return null;
    }
    return UI_STRUCTURAL_SLOT_POINTER_PROPS.get(parentType)?.[slot] ?? null;
}

/**
 * The structural slot `extra` claims inside `parentType`, or null when that pairing has no slots.
 *
 * A type the table does not know is looked up among the widgets loaded plugins contribute: one that
 * declares `partSlots` is a part owner exactly like the rows above, and a child is one of its parts
 * when `extra.partSlot` names one of the slots it declared. This is the whole extension - every
 * rule that keeps a part in its widget and keeps anything else out already reads this function and
 * `uiElementTypeAcceptsUserChildren`, so a plugin's parts are held by the same code as a switch's.
 */
export function getUIStructuralChildSlot(
    parentType: string | undefined,
    extra: Record<string, unknown> | undefined,
): string | null {
    if (parentType == null) {
        return null;
    }
    const read = UI_STRUCTURAL_SLOT_READERS.get(parentType);
    if (read) {
        return read(extra);
    }
    const slots = getContributedWidgetPartSlots(parentType);
    if (slots.length === 0) {
        return null;
    }
    const claimed = extra?.[CONTRIBUTED_WIDGET_PART_SLOT_KEY];
    return typeof claimed === "string" && slots.includes(claimed) ? claimed : null;
}

/**
 * True when `element` is a part its parent widget built, rather than something an author put there.
 *
 * Both halves matter. The parent has to be a widget that takes no user children, because that is
 * what makes moving the part out irreversible: `planMoveElementsInSurface` refuses to move anything
 * back *in*, so a part dragged onto the canvas can never be dragged home. And the child has to carry
 * that widget's slot marker, so a stray element that somehow ended up under one is still rescuable
 * instead of sealed in forever.
 *
 * A list is deliberately not covered: it does accept user children, so lifting an item template out
 * is reversible by the same gesture that did it.
 */
export function isUIStructuralWidgetPart(document: UIDocument, element: UIElement): boolean {
    if (element.parentId == null) {
        return false;
    }
    const parent = document.elements[element.parentId];
    if (!parent || uiElementTypeAcceptsUserChildren(parent.type)) {
        return false;
    }
    return getUIStructuralChildSlot(parent.type, element.extra) != null;
}

/** True when this element is a direct child of a flow-layout parent (Container stack/scroll or List). */
export function isUIElementFlowLayoutChild(document: UIDocument, element: UIElement): boolean {
    if (element.parentId == null) {
        return false;
    }
    const parent = document.elements[element.parentId];
    // Absolute positioning only exists inside an auto layout container. A list owns every child's
    // slot, so a stale positioning value must not pull a list template out of its flow.
    if (element.layout.positioning === "absolute" && parent?.type === "nl.container" && isContainerFlowLayoutParent(parent)) {
        return false;
    }
    if (isListLikeWidgetType(parent?.type) && isUIListScrollbarSlot(getUIListChildSlot(element.extra))) {
        return false;
    }
    if (getUIStructuralChildSlot(parent?.type, element.extra) != null) {
        return false;
    }
    return parent != null && isUIFlowLayoutParentElement(parent);
}
