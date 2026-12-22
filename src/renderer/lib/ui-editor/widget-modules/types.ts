import type { ReactElement, ReactNode, InputHTMLAttributes } from "react";
import type { UIElement, UIDocument, UISurface } from "@shared/types/ui-editor/document";
import type { UIListItemScope } from "@shared/types/ui-editor/list";
import type { WidgetLogicApi } from "@shared/types/ui-editor/widgetLogic";
import type { UITextSite } from "@shared/types/ui-editor/textSites";
import type { UIHostAdapter } from "../runtime/types";
import type { UIWidgetEventDispatch } from "../runtime/widgetEventDispatch";
import type { FieldDefinition, PropertyEditorSchema } from "@/apps/workspace/modules/properties/framework/types";
import type { ContextMenuItemDef } from "@/lib/components/elements/ContextMenu";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { LucideIcon } from "lucide-react";
import type { TranslationKey } from "@shared/i18n";

// ─── Element Renderer ───────────────────────────────────────────────────────

/**
 * Props passed to an element renderer
 */
export type WidgetRendererProps = {
    element: UIElement;
    surface: UISurface;
    document: UIDocument;
    hostAdapter: UIHostAdapter;
    children?: ReactNode;
    /** Stable suffix for repeated structural renderers such as list item previews. */
    instanceKey?: string;
    /** Current list item scope when this element renders inside a list-like item template. */
    listItemScope?: UIListItemScope | null;
    /**
     * Structural widgets may render children lazily with an instance scope.
     * `nl.list` uses this to repeat one authored item template without cloning UIDocument elements.
     */
    renderChildren?: (options?: {
        childrenIds?: string[];
        listItemScope?: UIListItemScope | null;
        instanceKey?: string;
        elementOverrides?: Record<string, UIElement>;
    }) => ReactNode[];
    /**
     * Render another Page surface inside the current element without using an iframe.
     * Runtime hosts may isolate state/lifecycle by frame instance.
     */
    renderSurface?: (options: {
        targetSurfaceId: string | null;
        frameElement: UIElement;
        params?: Record<string, unknown>;
        instanceKey?: string;
    }) => ReactNode;
    /** Runtime state readers exposed to structural widgets that resolve their own data source. */
    runtimeData?: {
        surfaceState?: { get(key: string): unknown };
        globalState?: { get(key: string): unknown };
        /** Props the current page was opened with; fixed for the life of the page instance. */
        pageProps?: Readonly<Record<string, unknown>>;
    };
    /**
     * When true, canvas appearance resolves the variant from the inspector cache (editing-area preview).
     * Dev Mode and other hosts omit this so runtime/blueprint variant overrides stay authoritative.
     */
    useAppearanceInspectorPreview?: boolean;
    /**
     * Raise one of this element's own events - a slider's Value Changed, a list's Scroll, a button
     * pressed from the keyboard - in the drawing it is being rendered in.
     *
     * The only way a renderer dispatches. Bound by the element tree to the row and the component
     * placement this element is drawn in, the same drawing its pointer events carry; a renderer that
     * reached past it to the host's `dispatchElementBlueprintEvent` with a bare id sent an event from
     * inside a card to a page that has no such element, and it was dropped without a word
     * (`widgetEventsCarryTheDrawing.test.ts` forbids it). A no-op on a host with no blueprint runtime.
     */
    dispatchEvent?: UIWidgetEventDispatch;
};

// ─── Property Inspector ─────────────────────────────────────────────────────

/**
 * Data object passed to the property inspector schema
 */
export type UIInspectorData = {
    element: UIElement;
    elements: UIElement[];
    /** Document mutations from inspector fields (stable custom components use this instead of per-schema closures). */
    documentService: UIDocumentService;
    /** Set when inspecting a canvas widget; required for Blueprint M2 binding UI. */
    surfaceId?: string;
};

/**
 * Context provided when building the property inspector
 */
export type InspectorContext = {
    element: UIElement;
    documentService: UIDocumentService;
};

// ─── Docker Bar ─────────────────────────────────────────────────────────────

/**
 * Individual docker bar item types
 */
export type DockerBarItem =
    | DockerBarButton
    | DockerBarSelect
    | DockerBarNumberInput
    | DockerBarSeparator;

export type DockerBarButton = {
    kind: "button";
    id: string;
    icon?: LucideIcon;
    label?: string;
    tooltip?: string;
    disabled?: boolean;
    active?: boolean;
    onClick: () => void;
};

export type DockerBarSelect = {
    kind: "select";
    id: string;
    label?: string;
    tooltip?: string;
    value: string | number;
    options: { value: string | number; label: string }[];
    /** Added for the read-only surface: without it a frozen workspace still offered the dropdown. */
    disabled?: boolean;
    onChange: (value: string | number) => void;
};

export type DockerBarNumberInput = {
    kind: "number";
    id: string;
    label?: string;
    tooltip?: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    readOnly?: boolean;
    onChange: (value: number) => void;
    placeholder?: string;
    inputProps?: InputHTMLAttributes<HTMLInputElement>;
};

export type DockerBarSeparator = {
    kind: "separator";
    id: string;
};

/**
 * Context provided when building docker bar items for a selected element
 */
export type DockerBarContext = {
    element: UIElement;
    documentService: UIDocumentService;
    stateService?: UIEditorStateService;
    surfaceId?: string;
    /** The size of a picture in the library; null while it is being read (see `imageAssetSize`). */
    imageSize?: (assetId: string) => { width: number; height: number } | null;
};

/** Optional element entries for canvas / outline context menus. */
export type WidgetContextMenuContext = {
    element: UIElement;
    documentService: UIDocumentService;
    surfaceId: string;
};

export type FloatingToolbarButton = {
    kind: "button";
    id: string;
    icon?: LucideIcon;
    label?: string;
    tooltip?: string;
    disabled?: boolean;
    onClick: () => void;
};

export type FloatingToolbarItem = FloatingToolbarButton;

export type FloatingToolbarContext = {
    element: UIElement;
    documentService: UIDocumentService;
    surfaceId: string;
    openSurfaceEditor?: (surfaceId: string) => void;
};

export type LayoutSizeFieldContext = {
    element: UIElement;
    documentService: UIDocumentService;
    surfaceId?: string;
    primaryId: string;
};

/**
 * The language a new widget's player-facing words are written in: `t` reads a Studio catalogue key in
 * that language (`widgetDefaultWordsFor`).
 */
export type UIWidgetDefaultWords = {
    t: (key: TranslationKey) => string;
};

export type DefaultChildElementContext = {
    element: UIElement;
    generateId: () => string;
};

export type DefaultChildElementResult = {
    elementPatch?: Partial<UIElement>;
    children: UIElement[];
};

// ─── Widget Module ──────────────────────────────────────────────────────────

/**
 * Unified module interface for defining a UI widget type.
 *
 * A single module declaration controls:
 * - Type metadata and default element creation
 * - Canvas rendering
 * - Property inspector fields
 * - Docker bar items when selected
 * - Docker bar creation button appearance
 */
export type UIWidgetDeclaration = Pick<UIWidgetModule,
    | "type" | "extends" | "logicApi" | "acceptsChildren" | "partSlots" | "textSites"
    | "displayName" | "icon" | "createDefaultElement" | "createDefaultChildElements" | "listEditorStates"
>;

export interface UIWidgetModule {
    /** Unique type identifier (e.g. "nl.container") */
    readonly type: string;

    /**
     * Widget type this module specialises, set by `extendWidgetModule`.
     *
     * Mirrors the entry in `WIDGET_TYPE_PARENTS`, which is the shared table the capability lookups
     * (effect kinds, logic API, appearance backfill) read - `shared` cannot see a renderer module.
     */
    readonly extends?: string;

    /** Shared logic capability schema for editor, runtime, and blueprint tooling. */
    readonly logicApi?: WidgetLogicApi;

    /**
     * Whether an author may put other elements inside this widget.
     *
     * Read for a plugin's widget only. The built-in answers live in `document.ts`
     * (`uiElementTypeAcceptsChildren`), because the game runtime and the shared document rules ask
     * them where no module registry exists; a plugin's answer is read from its registration through
     * `contributedWidgets.ts`, which is where those same functions look for a type they do not know.
     */
    readonly acceptsChildren?: boolean;

    /**
     * The parts this widget builds for itself and holds nothing else, by slot name.
     *
     * Read for a plugin's widget only, for the reason `acceptsChildren` is: the built-in part owners
     * are rows in `document.ts` (`getUIStructuralChildSlot`), and a plugin's answer reaches the same
     * function through `contributedWidgets.ts`. A child is one of the parts when its
     * `extra.partSlot` names one of these.
     */
    readonly partSlots?: readonly string[];

    /**
     * The props that hold words a player reads, for a plugin's widget only: the sites its manifest
     * declares (`contributes.widgetText`), settled on registration. Studio's own widgets are rows in
     * the shared site table (`textSites.ts`), and a plugin's answer reaches the same readers through
     * `contributedWidgets.ts` (`uiTextSitesOf`).
     */
    readonly textSites?: readonly UITextSite[];

    /** Human-readable display name */
    readonly displayName: string;

    /** Icon shown in the docker bar's element palette */
    readonly icon: LucideIcon;

    /**
     * Creates the default partial element when the user inserts this widget.
     * The returned object is merged with system defaults (id, parentId, etc.).
     *
     * `words` gives the words a player reads - a text's or a button's placeholder words, a list's
     * preview rows - in the language the project's game is written in; names and everything else an
     * author reads stay in the interface's language. Omitted, it is the interface's language too.
     */
    createDefaultElement(words?: UIWidgetDefaultWords): Partial<UIElement>;

    /**
     * Creates structural child elements that must be present immediately after inserting the widget.
     * The service applies the returned parent patch and child list in the same UIDocument mutation.
     */
    createDefaultChildElements?(context: DefaultChildElementContext): DefaultChildElementResult;

    /**
     * The states this widget can be shown in, when they belong to the widget rather than to an
     * appearance model.
     *
     * A switch is on or off whatever its parts look like, and it carries no appearance of its own, so
     * there are no variants for the state bar to list. Declaring them here puts the bar on the widget
     * itself; entering one broadcasts that variant id to the subtree, which is where the parts that
     * do carry variants pick it up. `id: null` is the state the widget rests in.
     */
    listEditorStates?(element: UIElement): { id: string | null; name: string }[];

    /**
     * Renders the element on the editor canvas.
     */
    render(props: WidgetRendererProps): ReactElement | null;

    /**
     * Returns property inspector fields for the properties panel.
     * These fields are appended after the common layout fields.
     * Return `undefined` to show only layout fields.
     */
    createInspector?(context: InspectorContext): PropertyEditorSchema<UIInspectorData> | undefined;

    /**
     * Returns docker bar items shown when this element is selected.
     * Return `undefined` or empty array for no element-specific docker items.
     */
    createDockerBarItems?(context: DockerBarContext): DockerBarItem[];

    /**
     * Returns docker bar items used when multiple elements of this type are selected.
     * The final multi-select docker bar shows only the items whose `id` exists for every selected module.
     */
    createMultiSelectDockerBarItems?(context: DockerBarContext): DockerBarItem[];

    /**
     * Extra context menu items when this element is the sole selection (canvas or outline).
     */
    createContextMenuItems?(context: WidgetContextMenuContext): ContextMenuItemDef[];

    /**
     * Returns icon actions rendered as one floating toolbar above the selected element's transform box.
     * Keep actions concise; all modules share the same group renderer.
     */
    createFloatingToolbarItems?(context: FloatingToolbarContext): FloatingToolbarItem[];

    /**
     * Override the common Width / Height row in the layout inspector.
     * Return `undefined` to use the default row, or `null` to hide the row.
     */
    createLayoutSizeField?(context: LayoutSizeFieldContext): FieldDefinition<UIInspectorData> | null | undefined;

    /**
     * Optional hook to register additional blueprint nodes (via `defineBlueprintNode`) when the module loads.
     * Keep side effects idempotent - the host may call this once per session.
     */
    registerBlueprintNodes?(): void;
}
