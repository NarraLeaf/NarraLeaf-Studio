import {
    createContext,
    memo,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type MouseEvent as ReactMouseEvent,
    type RefObject,
    type ReactNode,
} from "react";
import { AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import type { PersistentVariableRuntimeTable } from "@shared/types/variables/registry";
import {
    type UIDocument,
    type UISurface,
    type UISurfaceDesignSize,
    type UIElement,
    getUIComponentLink,
    isUIElementFlowLayoutChild,
    resolveUIComponentParams,
} from "@shared/types/ui-editor/document";
import { resolveUIComponentTextParams, type UIComponentTextValues } from "@shared/types/ui-editor/componentTextParams";
import { resolveUIPageTextParams, type UIPageTextValues } from "@shared/types/ui-editor/pageTextParams";
import { buildUIComponentInstanceKey } from "@shared/types/ui-editor/componentInstanceKey";
import { buildUIComponentDocumentView } from "@shared/types/ui-editor/componentDocumentView";
import { buildUIWidgetAddress } from "@shared/types/ui-editor/widgetAddress";
import { isListLikeWidgetType, type UIListItemScope } from "@shared/types/ui-editor/list";
import { UI_SWITCH_ELEMENT_TYPE } from "@shared/types/ui-editor/switch";
import { UI_TEXT_RUNTIME_ORIGIN_PROP, uiTextSiteOf } from "@shared/types/ui-editor/textSource";
import { isTrustedElementRenderer, type ElementRendererRegistry } from "@/lib/ui-editor/runtime/ElementRendererRegistry";
import type { UIHostAdapter, UIHostAdapterDrawings } from "@/lib/ui-editor/runtime/types";
import { bindWidgetEventDispatch, type UIWidgetEventDispatch } from "@/lib/ui-editor/runtime/widgetEventDispatch";
import { getAutoLayoutParentContext, getEffectiveElementSizing } from "@/lib/ui-editor/layout/autoLayout";
import { EditorNodeWrapper } from "@/lib/ui-editor/runtime/EditorNodeWrapper";
import { mergeElementWithBlueprintBindings } from "@/lib/ui-editor/blueprint-runtime/BindingEvaluator";
import {
    BlueprintValueRuntimeStore,
    mergeElementWithBlueprintValues,
} from "@/lib/ui-editor/blueprint-runtime/BlueprintValueRuntimeStore";
import { subscribeBlueprintStateWrites } from "@/lib/ui-editor/blueprint-runtime/blueprintStateWrites";
import type { BlueprintStateReader } from "@/lib/workspace/services/ui-editor/blueprint/fieldEvaluation";
import type { SurfaceStateStore } from "@/lib/ui-editor/blueprint-runtime/SurfaceStateStore";
import type { DebugBridge } from "@/lib/ui-editor/blueprint-runtime/DebugBridge";
import type { BindingDebugCoalescer } from "@/lib/ui-editor/blueprint-runtime/BindingDebugCoalescer";
import type { DevModeWidgetRuntimePatch } from "@/lib/ui-editor/blueprint-runtime/BlueprintHostApiBridge";
import { renderUnknownWidgetTypeContent } from "@/lib/ui-editor/runtime/unknownWidgetTypeUi";
import { usePlayerWords } from "@/lib/ui-editor/runtime/localization/GameLocalizationContext";
import type { TranslationKey } from "@shared/i18n";
import { BlueprintWidgetInitLifecycle } from "@/lib/ui-editor/runtime/surface/BlueprintWidgetInitLifecycle";
import {
    useWidgetRuntimeStateStore,
    WidgetRuntimeInstanceProvider,
    WidgetRuntimeScopeProvider,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { getUIFrameWidgetProps } from "@shared/types/ui-editor/frame";
import { resolvePageAnimationMotion } from "@/lib/ui-editor/runtime/pageAnimation";
import { getSurfaceBackgroundColor } from "@/lib/ui-editor/runtime/surfaceBackground";
import {
    getSurfaceAnimationPlan,
    getSurfaceAnimationTimings,
    type SurfaceAnimationPlan,
} from "@/lib/ui-editor/runtime/surfaceAnimationPlan";
import { getUIElementAnimationSettings } from "@shared/types/ui-editor/elementAnimation";
import {
    ElementAnimationLayer,
    ElementAnimationPresence,
} from "@/lib/ui-editor/runtime/surface/ElementAnimationLayer";
import { SurfaceAnimationLayer } from "@/lib/ui-editor/runtime/surface/SurfaceAnimationLayer";
import { FramePageBox } from "@/lib/ui-editor/runtime/surface/FramePageBox";
import { framePagePressPoint } from "@/lib/ui-editor/runtime/surface/framePageSurfacePresses";
import { readPointerInputGesture } from "@/lib/ui-editor/runtime/input/pointerInputGesture";
import { fitFramePage } from "@/lib/ui-editor/runtime/surface/framePageFit";
import { SurfaceBackgroundImageLayer } from "@/lib/ui-editor/runtime/surface/SurfaceBackgroundImageLayer";
import { shouldHoldCurrentSurfaceUntilEnterComplete } from "@/lib/ui-editor/runtime/surface/surfaceTransitionPlan";
import { resolveWidgetPrivateBlueprintId } from "@/lib/ui-editor/blueprint-runtime/widgetPrivateBlueprintHeads";
import {
    componentParamsKey,
    componentTextsKey,
    pageTextsKey,
    isReusableElementType,
    resolveElementReuseCache,
    sameChildren,
    sameDeps,
    sameResolvedElement,
    type ElementReuseCache,
} from "@/lib/ui-editor/runtime/surface/elementReuse";
import {
    SurfaceTreeInteractivityContext,
    SurfaceTreeLifecycleSignalsContext,
    useSurfaceTreeInteractivity,
    type SurfaceLifecycleSignals,
    type SurfaceTreeInteractivity,
} from "@/lib/ui-editor/runtime/surface/surfaceTreeContext";

export type { SurfaceLifecycleSignals } from "@/lib/ui-editor/runtime/surface/surfaceTreeContext";

export type SurfaceBlueprintBindingContext = {
    blueprintDocument: BlueprintDocument;
    /** M-VAR: persistent variable registry table, baked into the bundle (for blueprint value graphs that read persistent vars). */
    persistentVariables: PersistentVariableRuntimeTable;
    surfaceState: SurfaceStateStore;
    debug: DebugBridge;
    coalescer: BindingDebugCoalescer;
    globalState?: BlueprintStateReader & { subscribe?: (listener: () => void) => () => void };
    /**
     * Props this page instance was opened with. Widgets that resolve their own data source read
     * them here; unlike the two state stores they never change while the page is mounted, so there
     * is nothing to subscribe to.
     */
    pageProps?: Readonly<Record<string, unknown>>;
    /**
     * What the page's text parameters hold, worked out from the props it was opened with before its
     * defaults were laid over them (`resolveUIPageTextParams`) - what a `pageParam` binding shows.
     */
    pageTexts?: UIPageTextValues;
};

export type NestedSurfaceRuntimeInput = {
    document: UIDocument;
    parentSurface: UISurface;
    targetSurface: UISurface;
    frameElement: UIElement;
    params: Record<string, unknown>;
    instanceKey: string;
    parentHostAdapter: UIHostAdapter;
    runtimeScopeId: string;
    surfacePath: string[];
    /**
     * Raise one of the frame's own events - its Page Event - in the drawing the frame is in.
     *
     * The page inside a frame talks back to it through this. A frame is drawn in a row or a
     * placement like any other widget, and the nested page's runtime cannot know which, so it is
     * handed the frame's own dispatch rather than the frame's id: sent as the bare id, a page event
     * from a frame in a list row reached the frame's graph with no row to read.
     */
    dispatchFrameEvent?: (eventName: string, payload?: Record<string, unknown>) => Promise<void>;
};

type VisibleNestedSurfaceRuntimeInput = NestedSurfaceRuntimeInput & {
    exitBehind?: boolean;
};

export type NestedSurfaceRuntime = {
    createRuntimeScopeId?(input: Omit<NestedSurfaceRuntimeInput, "runtimeScopeId">): string;
    createHostAdapter?(input: NestedSurfaceRuntimeInput): UIHostAdapter;
    createBindingContext?(input: NestedSurfaceRuntimeInput): SurfaceBlueprintBindingContext | null;
    mountSurface?(input: NestedSurfaceRuntimeInput & { hostAdapter: UIHostAdapter }): void | (() => void);
    getWidgetRuntimePatches?(input: NestedSurfaceRuntimeInput): Record<string, DevModeWidgetRuntimePatch> | undefined;
};

export type SurfaceElementTreeProps = {
    document: UIDocument;
    /**
     * The project's document, where a Page widget finds the page it draws - when `document` is a
     * view of it that holds something else, as the component editor's is. Defaults to `document`.
     *
     * A page drawn in a frame is drawn from this rather than from whatever the frame was drawn
     * from: a page is the same page wherever a frame shows it, and a view rebuilt for one drawing
     * would hand the page's whole runtime a new document on every pass.
     */
    pageDocument?: UIDocument;
    surface: UISurface;
    rootElement: UIElement;
    rendererRegistry: ElementRendererRegistry;
    hostAdapter: UIHostAdapter;
    /** Editor canvas: resolve appearance variant from inspector cache. */
    useAppearanceInspectorPreview?: boolean;
    blueprintBindingContext?: SurfaceBlueprintBindingContext | null;
    /**
     * What the page's text parameters hold, for a host that opened the page without a binding
     * context - a Page widget on the editing canvas, which opens its page with the widget's values.
     * A binding context's own answer wins; with neither, the page is drawn as on its own canvas,
     * unopened.
     */
    pageTexts?: UIPageTextValues | null;
    widgetRuntimePatches?: Record<string, DevModeWidgetRuntimePatch>;
    nestedSurfaceRuntime?: NestedSurfaceRuntime;
    surfacePath?: string[];
    editorChrome?: boolean;
    /**
     * Whether the tree takes pointer / keyboard input, and the surface's lifecycle signals.
     *
     * Handed to the tree's readers through context rather than down the walk - see
     * `surfaceTreeContext` - so a change of either reaches the few things that read it without
     * rebuilding every element.
     */
    interactive?: boolean;
    keyboardInteractive?: boolean;
    surfaceLifecycleSignals?: SurfaceLifecycleSignals;
    blueprintLifecycleReady?: boolean;
    /**
     * Set by hosts whose `document` is a snapshot nothing can edit under them - the game runtime,
     * whose uidoc comes out of a compiled bundle and is replaced wholesale (a new object) when that
     * bundle is. It is what licenses {@link SurfaceElementTreeContent} to treat prop identity as the
     * whole truth and reuse the tree it built last time.
     *
     * The editor canvas must NOT set it: `UIDocumentService.mutateDocument` edits the document
     * object in place and re-emits the *same* reference, so identity there says nothing about
     * content and a memoised tree would simply stop showing edits.
     */
    staticDocument?: boolean;
    /**
     * Per-element enter/exit timings for this Surface, or nothing to leave every element static.
     *
     * Opt-in rather than inferred: the editing canvas renders the same tree, and an author dragging a
     * widget must not watch it animate itself back in. Only the runtime hosts pass one.
     */
    animationPlan?: SurfaceAnimationPlan | null;
    /**
     * Counter the host bumps when a store it subscribes to *on this tree's behalf* has changed -
     * `GameSurfaceRenderer` watches the surface-state store and the widget runtime patches for
     * exactly that reason. It has to be a prop because what those stores change is read during the
     * tree walk rather than passed in, so nothing else here would tell the memo they moved.
     */
    hostRenderTick?: number;
};

/**
 * Shared element-tree renderer for editor preview and Dev Mode runtime (same layout / registry semantics).
 *
 * **Not a component in practice: callers invoke it directly** (`SurfaceElementTree({...})`), and its
 * own tests read the returned tree. So it must stay hook-free - the brand palette is subscribed one
 * level down, in `EditorNodeWrapper`, which is a real component and wraps every element.
 */
export function SurfaceElementTree(props: SurfaceElementTreeProps): ReactNode {
    if (props.blueprintBindingContext) {
        return <SurfaceValueRuntimeBoundary {...props} />;
    }
    const { interactive, keyboardInteractive, surfaceLifecycleSignals, ...treeProps } = props;
    return provideSurfaceTreeInputs(
        { interactive: interactive ?? true, keyboardInteractive: keyboardInteractive ?? interactive ?? true },
        surfaceLifecycleSignals,
        renderSurfaceElementTreeWithValueRuntime(treeProps, null),
    );
}

/** The tree-wide inputs its readers take from context; see `surfaceTreeContext`. */
function provideSurfaceTreeInputs(
    interactivity: SurfaceTreeInteractivity,
    surfaceLifecycleSignals: SurfaceLifecycleSignals | undefined,
    tree: ReactNode,
): ReactNode {
    return (
        <SurfaceTreeInteractivityContext.Provider value={interactivity}>
            <SurfaceTreeLifecycleSignalsContext.Provider value={surfaceLifecycleSignals}>
                {tree}
            </SurfaceTreeLifecycleSignalsContext.Provider>
        </SurfaceTreeInteractivityContext.Provider>
    );
}

function SurfaceValueRuntimeBoundary(props: SurfaceElementTreeProps) {
    // Split off before the memoised tree below sees them: they reach their readers through context,
    // so a change of either must not count as a change of the tree's inputs.
    const { interactive, keyboardInteractive, surfaceLifecycleSignals, ...treeProps } = props;
    const {
        document,
        surface,
        hostAdapter,
        blueprintBindingContext,
    } = treeProps;
    const pointerInteractive = interactive ?? true;
    const keysInteractive = keyboardInteractive ?? interactive ?? true;
    const interactivity = useMemo<SurfaceTreeInteractivity>(
        () => ({ interactive: pointerInteractive, keyboardInteractive: keysInteractive }),
        [keysInteractive, pointerInteractive],
    );
    // Kept as a value, not a write-only tick setter: it is the only thing that can tell the memo
    // below that the value runtime handed out different values for the same document.
    const [bindingTick, setBindingTick] = useState(0);
    const runtimeScopeId = hostAdapter.blueprintRuntime?.runtimeScopeId ?? null;
    /**
     * The store's lifetime belongs to an effect rather than to `useMemo`, because `dispose()` is
     * terminal: a disposed store answers every `sync` / `ensureElementValue` with an early return
     * and has no way back. `React.StrictMode` - on in every unpackaged build, see `renderApp.tsx` -
     * mounts, tears down, and mounts again, and that second mount re-runs the effects against the
     * *same* instance the first mount captured. A memoized store would be killed by the throwaway
     * teardown and then synced while dead, so nothing on the surface would ever resolve and
     * nothing would say so. Letting the effect own the instance - adopting the one the first render
     * was drawn with, and building a new one every time it runs again - means the remount gets a
     * live one.
     */
    const [valueRuntime, setValueRuntime] = useState<BlueprintValueRuntimeStore | null>(
        // Built with the first render so the tree is drawn with it from the start. A store that has
        // not been synced answers like no store at all - nothing resolves until `sync` below - so
        // this draws exactly what `null` did, and saves handing the store over by redrawing every
        // element on the page right after it mounted. Constructing one does nothing else, so a
        // render React throws away leaves nothing behind.
        () => new BlueprintValueRuntimeStore(() => setBindingTick(tick => tick + 1)),
    );
    const firstStoreAdoptedRef = useRef(false);

    useEffect(() => {
        // The first run adopts the store the first render was drawn with. Every later run builds its
        // own: a new scope or surface wants a fresh one, and StrictMode's remount comes after a
        // teardown that disposed the first - which is the case this effect exists to own.
        const adopt = !firstStoreAdoptedRef.current && valueRuntime !== null;
        firstStoreAdoptedRef.current = true;
        const store = adopt ? valueRuntime : new BlueprintValueRuntimeStore(() => setBindingTick(tick => tick + 1));
        if (!adopt) {
            setValueRuntime(store);
        }
        return () => {
            store.dispose();
            setValueRuntime(current => (current === store ? null : current));
        };
        // `valueRuntime` is read only to adopt the first render's store; its later changes are this
        // effect's own doing and must not re-run it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [runtimeScopeId, surface.id]);

    useEffect(() => {
        if (!blueprintBindingContext || !valueRuntime) {
            return;
        }
        valueRuntime.sync({
            document,
            surface,
            blueprintDocument: blueprintBindingContext.blueprintDocument,
            persistentVariables: blueprintBindingContext.persistentVariables,
            hostAdapter,
        });
    }, [blueprintBindingContext, document, hostAdapter, surface, valueRuntime]);

    useEffect(() => {
        if (!blueprintBindingContext || !valueRuntime) {
            return undefined;
        }
        /**
         * Re-resolve, and say nothing else.
         *
         * The tree also reads state directly - a `widgetProp` binding is answered out of the store
         * during the walk - but the host that owns this tree subscribes to the very same store and
         * says so through `hostRenderTick`, so bumping here as well spent a second full rebuild of
         * every element on one write. What only this side can know is whether re-resolving produced
         * a different value, and the store announces that itself.
         */
        const onStateChanged = () => {
            valueRuntime.refreshAll();
        };
        const disposers = [
            blueprintBindingContext.surfaceState.subscribe(onStateChanged),
            blueprintBindingContext.globalState?.subscribe?.(onStateChanged),
            // Variables - of any blueprint, persistent, saved - are read by the graph rather than
            // handed to it, so they have no store to subscribe to here. Their writers announce the
            // key instead, from whatever graph and host wrote, and only the bindings whose last run
            // read that key run again.
            subscribeBlueprintStateWrites((stateKey, origin) => {
                valueRuntime.refreshStateReaders(stateKey, origin);
            }),
        ].filter((dispose): dispose is () => void => Boolean(dispose));
        return () => {
            disposers.forEach(dispose => dispose());
        };
    }, [blueprintBindingContext, valueRuntime]);

    return provideSurfaceTreeInputs(
        interactivity,
        surfaceLifecycleSignals,
        <SurfaceElementTreeContent {...treeProps} valueRuntime={valueRuntime} bindingTick={bindingTick} />,
    );
}

/** A tree's props less the inputs it hands out through context. */
type SurfaceElementTreeWalkProps = Omit<SurfaceElementTreeProps, "interactive" | "keyboardInteractive" | "surfaceLifecycleSignals">;

type SurfaceElementTreeContentProps = SurfaceElementTreeWalkProps & {
    valueRuntime: BlueprintValueRuntimeStore | null;
    /** See {@link SurfaceValueRuntimeBoundary}: the value runtime's own "I changed" counter. */
    bindingTick: number;
};

/**
 * Whether this tree's props say everything about what it draws, so work done for them may be reused.
 *
 * One answer for both kinds of reuse the tree does - skipping a whole re-render when no prop moved,
 * and handing back an unchanged element's node when some did - because they rest on the same
 * promises, and two copies of the condition would be free to drift apart.
 */
function treeInputsAreTheWholeTruth(props: SurfaceElementTreeWalkProps): boolean {
    // Only a host that promised its document is a snapshot - see `staticDocument`.
    if (props.staticDocument !== true) {
        return false;
    }
    /**
     * A tree that reads a store during its own walk may only be memoised by a host that says when
     * that store moved.
     *
     * `widgetProp` bindings are answered out of the surface state store inside `renderElementTree`,
     * where no prop can see them; `hostRenderTick` is the host promising to report it. Refusing to
     * memoise without one is what makes that promise safe to depend on - the failure it prevents is
     * a page whose bound widgets quietly stop updating, which nothing else here would catch.
     */
    return !(props.blueprintBindingContext && props.hostRenderTick === undefined);
}

function areSurfaceElementTreeInputsEqual(
    previous: SurfaceElementTreeContentProps,
    next: SurfaceElementTreeContentProps,
): boolean {
    // Everyone else falls through to a plain re-render, exactly as before.
    if (!treeInputsAreTheWholeTruth(next)) {
        return false;
    }
    const previousKeys = Object.keys(previous) as (keyof SurfaceElementTreeContentProps)[];
    const nextKeys = Object.keys(next) as (keyof SurfaceElementTreeContentProps)[];
    if (previousKeys.length !== nextKeys.length) {
        return false;
    }
    return nextKeys.every(key => Object.is(previous[key], next[key]));
}

/**
 * Building the element tree is the most expensive thing a surface does, and almost none of the
 * re-renders that reach it change what it produces.
 *
 * One page switch renders this ~33 times (measured in Dev Mode on a 16-element page): navigation
 * state settling, prepaint and interaction readiness, lifecycle signal bumps and each layer's own
 * transition state all land here, and every one of them used to walk every element, re-run the
 * binding merge and rebuild every `EditorNodeWrapper` - to produce a tree identical to the last one.
 *
 * The comparison is `React.memo`'s own, over *all* props rather than a hand-kept list, so a prop
 * added to {@link SurfaceElementTreeProps} later cannot quietly fall out of it. What it cannot see
 * is a store read during the walk; those have to announce themselves through `bindingTick` /
 * `hostRenderTick`.
 */
const SurfaceElementTreeContent = memo(function SurfaceElementTreeContent(
    props: SurfaceElementTreeContentProps,
): ReactNode {
    /**
     * The nodes this tree built last time, per element, for the re-renders the memo above cannot
     * skip - see `elementReuse`. Held for the life of the tree and started over whenever it is
     * drawing a different document; absent altogether unless the tree's props are the whole truth.
     */
    const reuseRef = useRef<ElementReuseCache | null>(null);
    let reuse: ElementReuseCache | null = null;
    if (treeInputsAreTheWholeTruth(props)) {
        reuse = resolveElementReuseCache(reuseRef.current, {
            document: props.document,
            surface: props.surface,
            rendererRegistry: props.rendererRegistry,
        });
        reuseRef.current = reuse;
    } else {
        reuseRef.current = null;
    }
    return renderSurfaceElementTreeWithValueRuntime(props, props.valueRuntime, reuse);
}, areSurfaceElementTreeInputsEqual);

function renderSurfaceElementTreeWithValueRuntime(
    props: SurfaceElementTreeWalkProps,
    valueRuntime: BlueprintValueRuntimeStore | null,
    reuse: ElementReuseCache | null = null,
): ReactNode {
    const {
        document,
        surface,
        rootElement,
        rendererRegistry,
        hostAdapter,
        useAppearanceInspectorPreview,
        blueprintBindingContext,
        widgetRuntimePatches,
    } = props;
    const editorChrome = props.editorChrome ?? true;
    const pageTexts =
        blueprintBindingContext?.pageTexts
        ?? props.pageTexts
        ?? resolveUIPageTextParams(surface, null, { opened: false });
    const tree = renderElementTree(
        rootElement,
        document,
        surface,
        hostAdapter,
        rendererRegistry,
        useAppearanceInspectorPreview === true,
        blueprintBindingContext ?? null,
        widgetRuntimePatches,
        null,
        "",
        props.nestedSurfaceRuntime,
        props.surfacePath ?? [surface.id],
        editorChrome,
        valueRuntime,
        [],
        props.blueprintLifecycleReady ?? true,
        null,
        null,
        props.animationPlan ?? null,
        reuse,
        props.pageDocument ?? document,
        pageTexts,
    );

    return (
        <WidgetRuntimeScopeProvider runtimeScopeId={hostAdapter.blueprintRuntime?.runtimeScopeId ?? null}>
            {tree}
        </WidgetRuntimeScopeProvider>
    );
}

/**
 * What a Page widget draws in place of a page it cannot draw. Drawn on the editor canvas and in the
 * game alike, so its words are the player's in a game and the author's on the canvas (`usePlayerWords`).
 */
function NestedSurfacePlaceholder({ labelKey }: { labelKey: TranslationKey }) {
    const words = usePlayerWords();
    return (
        <div className="flex h-full w-full items-center justify-center bg-fill-subtle px-3 text-center text-xs text-fg-muted">
            {words(labelKey)}
        </div>
    );
}

function defaultFrameRuntimeScopeId(input: Omit<NestedSurfaceRuntimeInput, "runtimeScopeId">): string {
    const parentScope =
        input.parentHostAdapter.blueprintRuntime?.runtimeScopeId ??
        input.parentHostAdapter.blueprintRuntime?.surfaceId ??
        input.parentSurface.id;
    const instancePart = input.instanceKey ? `:${input.instanceKey}` : "";
    return `${parentScope}/frame:${input.frameElement.id}${instancePart}->${input.targetSurface.id}`;
}

/**
 * `value`, or the value last returned when `same` says the two are alike.
 *
 * For inputs rebuilt on every render that something downstream keys on by identity. Deterministic
 * for given inputs, so recording it during render is safe to repeat.
 */
function useUnchangedIdentity<T>(value: T, same: (previous: T, next: T) => boolean): T {
    const ref = useRef(value);
    if (ref.current !== value && !same(ref.current, value)) {
        ref.current = value;
    }
    return ref.current;
}

/** Equal as JSON: for the small plain records a frame's page is keyed on. */
function sameJson(previous: unknown, next: unknown): boolean {
    try {
        return JSON.stringify(previous) === JSON.stringify(next);
    } catch {
        return false;
    }
}

const NO_CHANGING_PAGES: ReadonlySet<string> = new Set();

/** The design size of the page a frame's page box is sized for; see `NestedSurfaceRenderer`. */
const FramePageBoxSizeContext = createContext<UISurfaceDesignSize | null>(null);

const FILL_PAGE_CONTENT_STYLE: CSSProperties = { width: "100%", height: "100%" };

function NestedSurfaceRenderer(props: {
    document: UIDocument;
    parentSurface: UISurface;
    targetSurfaceId: string | null;
    frameElement: UIElement;
    params: Record<string, unknown>;
    instanceKey: string;
    rendererRegistry: ElementRendererRegistry;
    parentHostAdapter: UIHostAdapter;
    useAppearanceInspectorPreview: boolean;
    nestedSurfaceRuntime?: NestedSurfaceRuntime;
    surfacePath: string[];
    /** The frame's own event dispatch, in the drawing the frame is in; see `NestedSurfaceRuntimeInput`. */
    dispatchFrameEvent: UIWidgetEventDispatch;
}) {
    const {
        document,
        targetSurfaceId,
        instanceKey,
        rendererRegistry,
        parentHostAdapter,
        useAppearanceInspectorPreview,
        nestedSurfaceRuntime,
        surfacePath,
    } = props;
    // The tree the frame is drawn in; the page inside takes input only when that tree does.
    const {
        interactive: parentInteractive,
        keyboardInteractive: parentKeyboardInteractive,
    } = useSurfaceTreeInteractivity();
    // Every pass of the tree above hands these over as new objects - the frame is cloned for each
    // pass, a component's surface is rebuilt for each drawing, a bound params object is merged anew
    // - and the runtime input below is keyed on them. A new identity there tore the page's whole
    // runtime down and put it back: its scope closed (cancelling whatever its graphs were running)
    // and its Surface Init ran again, on every redraw of the page around the frame. So each keeps its
    // last identity for as long as nothing in it changed.
    const frameElement = useUnchangedIdentity(props.frameElement, sameResolvedElement);
    const parentSurface = useUnchangedIdentity(props.parentSurface, sameJson);
    const params = useUnchangedIdentity(props.params, sameJson);
    // Rebound on every render of the tree above, so it is read through a ref: the runtime input
    // below keys the nested page's whole runtime, and a new identity there would rebuild it.
    const dispatchFrameEventRef = useRef(props.dispatchFrameEvent);
    dispatchFrameEventRef.current = props.dispatchFrameEvent;
    const dispatchFrameEvent = useCallback(
        (eventName: string, payload?: Record<string, unknown>) => dispatchFrameEventRef.current(eventName, payload),
        [],
    );
    const prefersReducedMotion = useReducedMotion();
    const surfacePathKey = surfacePath.join("\0");
    const targetSurface = targetSurfaceId ? document.surfaces.find(surface => surface.id === targetSurfaceId) : undefined;
    const invalidLabel: TranslationKey | null = targetSurfaceId && !targetSurface
        ? "widgets.frame.missingPage"
        : targetSurface && targetSurface.kind !== "appSurface"
            ? "widgets.frame.targetNotPage"
            : targetSurface && surfacePath.includes(targetSurface.id)
              ? "widgets.frame.pageLoopBlocked"
              : null;
    /**
     * The page the box the frame's pages are drawn in is sized for.
     *
     * The frame's widget draws that box at the design size of the frame's page, fitted to the frame
     * - and, while the frame is cleared and its last page plays out, at the size of the page it
     * showed last (see `FrameRenderer`). Recorded during render, as the widget records it: the answer
     * is the same however often a render repeats. Handed to the pages through a context rather than
     * a prop because a page on its way out keeps the props it had when it started leaving, and the
     * box can change size under it again before it has gone.
     */
    const pageBoxSurfaceRef = useRef<UISurface | null>(null);
    if (targetSurface && !invalidLabel) {
        pageBoxSurfaceRef.current = targetSurface;
    }
    const pageBox = pageBoxSurfaceRef.current?.designSize ?? null;

    const runtimeBaseInput = useMemo<Omit<NestedSurfaceRuntimeInput, "runtimeScopeId"> | null>(() => {
        if (invalidLabel || !targetSurface) {
            return null;
        }
        return {
            document,
            parentSurface,
            targetSurface,
            frameElement,
            params,
            instanceKey,
            parentHostAdapter,
            surfacePath,
            dispatchFrameEvent,
        };
    }, [
        dispatchFrameEvent,
        document,
        frameElement,
        instanceKey,
        invalidLabel,
        params,
        parentHostAdapter,
        parentSurface,
        surfacePathKey,
        targetSurface,
    ]);

    const runtimeScopeId = useMemo(() => {
        if (!runtimeBaseInput) {
            return "";
        }
        return nestedSurfaceRuntime?.createRuntimeScopeId?.(runtimeBaseInput) ?? defaultFrameRuntimeScopeId(runtimeBaseInput);
    }, [nestedSurfaceRuntime, runtimeBaseInput]);

    const runtimeInput = useMemo<NestedSurfaceRuntimeInput | null>(() => {
        if (!runtimeBaseInput || !runtimeScopeId) {
            return null;
        }
        return { ...runtimeBaseInput, runtimeScopeId };
    }, [runtimeBaseInput, runtimeScopeId]);

    // Read once per frame record: normalising builds a new object, and the effect below runs on
    // this one's identity. Read on every render, a frame with an animation of its own set state from
    // that effect on every render, and drew its page again and again for as long as it was shown.
    const frameAnimation = useMemo(() => getUIFrameWidgetProps(frameElement).animation, [frameElement]);
    const reducedMotion = prefersReducedMotion === true || !parentHostAdapter.blueprintRuntime;
    const [visibleInputs, setVisibleInputs] = useState<VisibleNestedSurfaceRuntimeInput[]>(() =>
        runtimeInput ? [runtimeInput] : []
    );
    const [presenceMode, setPresenceMode] = useState<"sync" | "wait">("sync");
    const visibleInputsRef = useRef(visibleInputs);
    const pendingWaitInputRef = useRef<NestedSurfaceRuntimeInput | null>(null);
    const pendingUnderlayReadyKeyRef = useRef<string | null>(null);
    const pendingRemoveAfterEnterKeyRef = useRef<string | null>(null);
    /**
     * The pages still drawn that are no longer the frame's page: on their way out, or held on screen
     * while the page replacing them arrives. While there are any, the frame is changing page, and a
     * press nothing on the arriving page takes goes no further than the frame (see `FramePageBox`).
     */
    const [changingPageKeys, setChangingPageKeys] = useState<ReadonlySet<string>>(NO_CHANGING_PAGES);
    const reportChangingPage = useCallback((runtimeScopeId: string, changing: boolean) => {
        setChangingPageKeys(previous => {
            if (previous.has(runtimeScopeId) === changing) {
                return previous;
            }
            const next = new Set(previous);
            if (changing) {
                next.add(runtimeScopeId);
            } else {
                next.delete(runtimeScopeId);
            }
            return next;
        });
    }, []);

    useEffect(() => {
        visibleInputsRef.current = visibleInputs;
    }, [visibleInputs]);

    useEffect(() => {
        if (!runtimeInput) {
            pendingWaitInputRef.current = null;
            pendingUnderlayReadyKeyRef.current = null;
            pendingRemoveAfterEnterKeyRef.current = null;
            setPresenceMode("sync");
            setVisibleInputs([]);
            return;
        }
        const currentInput = visibleInputsRef.current[visibleInputsRef.current.length - 1] ?? null;
        if (!currentInput) {
            pendingWaitInputRef.current = null;
            pendingUnderlayReadyKeyRef.current = null;
            pendingRemoveAfterEnterKeyRef.current = null;
            setPresenceMode("sync");
            setVisibleInputs([runtimeInput]);
            return;
        }
        if (currentInput.runtimeScopeId === runtimeInput.runtimeScopeId) {
            // Unchanged state when the input already is this one, so an effect that runs again for
            // no reason does not draw the page again.
            setVisibleInputs(prev =>
                prev.some(input => input.runtimeScopeId === runtimeInput.runtimeScopeId && input !== runtimeInput)
                    ? prev.map(input => (input.runtimeScopeId === runtimeInput.runtimeScopeId ? runtimeInput : input))
                    : prev,
            );
            return;
        }

        const outgoing = getSurfaceAnimationTimings({
            elements: currentInput.document.elements,
            surface: currentInput.targetSurface,
            settingsOverride: frameAnimation,
            reducedMotion,
            cache: true,
        });
        const incoming = getSurfaceAnimationTimings({
            elements: runtimeInput.document.elements,
            surface: runtimeInput.targetSurface,
            settingsOverride: frameAnimation,
            reducedMotion,
            cache: true,
        });
        const waitForExit = outgoing.exitBlocking;
        const exitDurationMs = outgoing.exitMs;
        const enterDurationMs = incoming.enterMs;
        const holdCurrentUntilEnterComplete = shouldHoldCurrentSurfaceUntilEnterComplete({
            waitForExit,
            hasCurrentSurface: true,
            exitDurationMs,
            enterDurationMs,
        });
        pendingWaitInputRef.current = waitForExit ? runtimeInput : null;
        pendingUnderlayReadyKeyRef.current =
            waitForExit || holdCurrentUntilEnterComplete ? null : runtimeInput.runtimeScopeId;
        pendingRemoveAfterEnterKeyRef.current = holdCurrentUntilEnterComplete ? runtimeInput.runtimeScopeId : null;
        setPresenceMode(waitForExit ? "wait" : "sync");
        setVisibleInputs(
            waitForExit
                ? []
                : holdCurrentUntilEnterComplete
                    ? [{ ...currentInput, exitBehind: true }, runtimeInput]
                    : [runtimeInput, currentInput],
        );
    }, [frameAnimation, reducedMotion, runtimeInput]);

    const handleLayerPrepaintReady = (runtimeScopeId: string) => {
        if (pendingUnderlayReadyKeyRef.current !== runtimeScopeId) {
            return;
        }
        pendingUnderlayReadyKeyRef.current = null;
        setVisibleInputs(prev => prev.filter(input => input.runtimeScopeId === runtimeScopeId));
    };

    const handleLayerEnterComplete = (runtimeScopeId: string) => {
        if (pendingRemoveAfterEnterKeyRef.current !== runtimeScopeId) {
            return;
        }
        pendingRemoveAfterEnterKeyRef.current = null;
        setVisibleInputs(prev => prev.filter(input => input.runtimeScopeId === runtimeScopeId));
    };

    const handleExitComplete = () => {
        const pendingInput = pendingWaitInputRef.current;
        if (!pendingInput) {
            return;
        }
        pendingWaitInputRef.current = null;
        setPresenceMode("sync");
        setVisibleInputs([pendingInput]);
    };

    if (invalidLabel) {
        return <NestedSurfacePlaceholder labelKey={invalidLabel} />;
    }

    if (!runtimeInput && targetSurfaceId) {
        return <NestedSurfacePlaceholder labelKey="widgets.frame.previewUnavailable" />;
    }

    return (
        <FramePageBox changingPage={changingPageKeys.size > 0}>
            <FramePageBoxSizeContext.Provider value={pageBox}>
                <AnimatePresence custom="forward" initial={false} mode={presenceMode} onExitComplete={handleExitComplete}>
                    {visibleInputs.map((visibleInput, layerIndex) => (
                        <NestedSurfaceInstance
                            key={visibleInput.runtimeScopeId}
                            runtimeInput={visibleInput}
                            layerIndex={layerIndex}
                            rendererRegistry={rendererRegistry}
                            parentHostAdapter={parentHostAdapter}
                            useAppearanceInspectorPreview={useAppearanceInspectorPreview}
                            nestedSurfaceRuntime={nestedSurfaceRuntime}
                            surfacePath={surfacePath}
                            reducedMotion={reducedMotion}
                            active={visibleInput.runtimeScopeId === runtimeInput?.runtimeScopeId}
                            parentInteractive={parentInteractive}
                            parentKeyboardInteractive={parentKeyboardInteractive}
                            onPrepaintReady={handleLayerPrepaintReady}
                            onEnterComplete={handleLayerEnterComplete}
                            onChangingPage={reportChangingPage}
                        />
                    ))}
                </AnimatePresence>
            </FramePageBoxSizeContext.Provider>
        </FramePageBox>
    );
}

function NestedSurfaceInstance(props: {
    runtimeInput: VisibleNestedSurfaceRuntimeInput;
    layerIndex: number;
    rendererRegistry: ElementRendererRegistry;
    parentHostAdapter: UIHostAdapter;
    useAppearanceInspectorPreview: boolean;
    nestedSurfaceRuntime?: NestedSurfaceRuntime;
    surfacePath: string[];
    reducedMotion: boolean;
    active: boolean;
    parentInteractive: boolean;
    parentKeyboardInteractive: boolean;
    onPrepaintReady: (runtimeScopeId: string) => void;
    onEnterComplete: (runtimeScopeId: string) => void;
    /** Tells the frame whether this page is drawn without being the frame's page any more. */
    onChangingPage: (runtimeScopeId: string, changing: boolean) => void;
}) {
    const {
        runtimeInput,
        layerIndex,
        rendererRegistry,
        parentHostAdapter,
        useAppearanceInspectorPreview,
        nestedSurfaceRuntime,
        surfacePath,
        reducedMotion,
        active,
        parentInteractive,
        parentKeyboardInteractive,
        onPrepaintReady,
        onEnterComplete,
        onChangingPage,
    } = props;
    const [, setBindingTick] = useState(0);
    const [prepaintReady, setPrepaintReady] = useState(false);
    const [surfaceLifecycleSignals, setSurfaceLifecycleSignals] = useState<SurfaceLifecycleSignals>({
        beforeSurfaceExit: 0,
        afterSurfaceEnter: 0,
    });
    const surfaceTransitionStateRef = useRef({ isEntering: true, isExiting: false });
    const { document, targetSurface } = runtimeInput;
    const [, setRuntimePatchRenderTick] = useState(0);
    const widgetRuntimeStore = useWidgetRuntimeStateStore();
    const pageBox = useContext(FramePageBoxSizeContext);
    // Pointer input opens when the page is revealed, as its keys do - not when its enter animation
    // finishes, which dropped every press made on a page still fading in - and closes the moment the
    // presence group starts playing it out, whose last props would otherwise still say `active`.
    // See `AppSurfaceLayer`, which follows the same rule for the pages and layers of the app itself.
    const isPresent = useIsPresent();
    const effectiveInteractive = parentInteractive && active && prepaintReady && isPresent;
    const effectiveKeyboardInteractive = parentKeyboardInteractive && active && prepaintReady;
    // Drawn without being the frame's page: leaving, or held on screen while its replacement arrives.
    // A layout effect so the frame stops handing presses on in the same commit that takes this page
    // out of input, leaving no moment between the two in which a press could slip through.
    const changingPage = !active || !isPresent;
    useLayoutEffect(() => {
        if (!changingPage) {
            return undefined;
        }
        onChangingPage(runtimeInput.runtimeScopeId, true);
        return () => onChangingPage(runtimeInput.runtimeScopeId, false);
    }, [changingPage, onChangingPage, runtimeInput.runtimeScopeId]);
    /**
     * The host the page runs on, and whether it is the page's own. Without a nested runtime the page
     * borrows the surface holding the frame's - an editor preview - and its surface events would be
     * that surface's, so only a page with a runtime of its own answers presses on itself.
     */
    const { hostAdapter, ownsRuntime } = useMemo(() => {
        const getSurfaceTransitionState = () => surfaceTransitionStateRef.current;
        const nestedHostAdapter = nestedSurfaceRuntime?.createHostAdapter?.(runtimeInput);
        if (nestedHostAdapter) {
            if (nestedHostAdapter.blueprintRuntime) {
                nestedHostAdapter.blueprintRuntime.getSurfaceTransitionState = getSurfaceTransitionState;
            }
            return { hostAdapter: nestedHostAdapter, ownsRuntime: Boolean(nestedHostAdapter.blueprintRuntime) };
        }
        if (parentHostAdapter.blueprintRuntime) {
            return {
                hostAdapter: {
                    ...parentHostAdapter,
                    blueprintRuntime: {
                        ...parentHostAdapter.blueprintRuntime,
                        getSurfaceTransitionState,
                    },
                },
                ownsRuntime: false,
            };
        }
        return { hostAdapter: parentHostAdapter, ownsRuntime: false };
    }, [nestedSurfaceRuntime, parentHostAdapter, runtimeInput]);
    const bindingContext = useMemo(
        () => nestedSurfaceRuntime?.createBindingContext?.(runtimeInput) ?? null,
        [nestedSurfaceRuntime, runtimeInput],
    );
    // The widget opens its page with its own values, on the editing canvas as in the game - where a
    // binding context, built from the same values, answers first.
    const pageTexts = useMemo(
        () => resolveUIPageTextParams(runtimeInput.targetSurface, runtimeInput.params, {
            opened: true,
            giverId: runtimeInput.frameElement.id,
        }),
        [runtimeInput],
    );
    const widgetRuntimePatches = nestedSurfaceRuntime?.getWidgetRuntimePatches?.(runtimeInput);
    const dispatchSurfaceTransitionEvent = (eventName: "beforeSurfaceExit" | "afterSurfaceEnter") => {
        surfaceTransitionStateRef.current =
            eventName === "beforeSurfaceExit"
                ? { isEntering: false, isExiting: true }
                : { isEntering: false, isExiting: false };
        void hostAdapter.blueprintRuntime?.dispatchSurfaceBlueprintEvent?.(eventName);
        setSurfaceLifecycleSignals(prev => ({
            ...prev,
            [eventName]: prev[eventName] + 1,
        }));
    };

    const handleBeforeExit = (runtimeScopeId: string) => {
        if (runtimeScopeId !== runtimeInput.runtimeScopeId) {
            return;
        }
        widgetRuntimeStore?.clearInteractionStateForScope(runtimeInput.runtimeScopeId);
        dispatchSurfaceTransitionEvent("beforeSurfaceExit");
    };

    // Brought back before its exit finished: arriving again from this moment, as a page of the app
    // stack does (see `SurfaceLifecycleOrchestrator.returned`), rather than still exiting until the
    // return's enter animation ends.
    const handleReturn = (runtimeScopeId: string) => {
        if (runtimeScopeId === runtimeInput.runtimeScopeId) {
            surfaceTransitionStateRef.current = { isEntering: true, isExiting: false };
        }
    };

    const handleEnterComplete = (runtimeScopeId: string) => {
        if (runtimeScopeId === runtimeInput.runtimeScopeId) {
            dispatchSurfaceTransitionEvent("afterSurfaceEnter");
        }
        onEnterComplete(runtimeScopeId);
    };

    const handlePrepaintReady = (runtimeScopeId: string) => {
        if (runtimeScopeId === runtimeInput.runtimeScopeId) {
            setPrepaintReady(true);
        }
        onPrepaintReady(runtimeScopeId);
    };

    useEffect(() => {
        if (active) {
            return;
        }
        widgetRuntimeStore?.clearInteractionStateForScope(runtimeInput.runtimeScopeId);
    }, [active, runtimeInput.runtimeScopeId, widgetRuntimeStore]);

    useEffect(() => {
        if (parentInteractive) {
            return;
        }
        widgetRuntimeStore?.clearInteractionStateForScope(runtimeInput.runtimeScopeId);
    }, [parentInteractive, runtimeInput.runtimeScopeId, widgetRuntimeStore]);

    useEffect(() => {
        const store = bindingContext?.surfaceState;
        if (!store) {
            return undefined;
        }
        return store.subscribe(() => {
            setBindingTick(tick => tick + 1);
        });
    }, [bindingContext?.surfaceState]);

    useLayoutEffect(() => {
        if (!widgetRuntimeStore) {
            return undefined;
        }
        return widgetRuntimeStore.subscribeRuntimePatches(() => {
            setRuntimePatchRenderTick(tick => tick + 1);
        });
    }, [widgetRuntimeStore]);

    useEffect(() => nestedSurfaceRuntime?.mountSurface?.({ ...runtimeInput, hostAdapter }), [
        hostAdapter,
        nestedSurfaceRuntime,
        runtimeInput,
    ]);

    const rootElementId = targetSurface.rootElementId;
    const rootElement = document.elements[rootElementId];
    if (!rootElement) {
        return <NestedSurfacePlaceholder labelKey="widgets.frame.pageRootMissing" />;
    }

    const frameAnimation = getUIFrameWidgetProps(runtimeInput.frameElement).animation;
    const animationSettings = frameAnimation ?? targetSurface.settings?.pageAnimation;
    const timings = getSurfaceAnimationTimings({
        elements: document.elements,
        surface: targetSurface,
        settingsOverride: frameAnimation,
        reducedMotion,
        cache: true,
    });
    const animationDelays = { enterMs: timings.ownEnterDelayMs, exitMs: timings.ownExitDelayMs };
    const animationMotion = resolvePageAnimationMotion({
        settings: animationSettings,
        navigationDirection: "forward",
        reducedMotion,
        delays: animationDelays,
    });
    const resolveExit = () => resolvePageAnimationMotion({
        settings: animationSettings,
        navigationDirection: "forward",
        reducedMotion,
        delays: animationDelays,
    }).exit;
    // Every page the frame draws is placed in the frame's box itself, not after the one before it.
    // During a change the page leaving and the page arriving are both drawn, and in flow the second
    // of them sat just below the box, where the frame clips it: the leaving page vanished the moment
    // the change began, and a page held until its replacement finished arriving hid that arrival
    // until it jumped in at the end. Placed over each other, they play their animations in the
    // order the layer's z-index gives them. At rest a frame draws one page, at the box's origin
    // and at its own design size, where flow put it too.
    const designSize = targetSurface.designSize;
    // A page of another design size - on its way out of a frame now sized for the page after it -
    // is fitted into the box the way the frame fits a page, rather than drawn at the box's scale,
    // so it stays where it was in the frame for as long as it is still on screen.
    const fit = pageBox && (pageBox.width !== designSize.width || pageBox.height !== designSize.height)
        ? fitFramePage(designSize, pageBox)
        : null;
    const surfaceStyle: CSSProperties = {
        position: "absolute",
        left: fit?.left ?? 0,
        top: fit?.top ?? 0,
        width: fit?.width ?? designSize.width,
        height: fit?.height ?? designSize.height,
        overflow: "hidden",
        backgroundColor: getSurfaceBackgroundColor(targetSurface),
    };
    // The page's own Surface `Mouse Click` and `Right Click`, before the press goes on to the surface
    // holding the frame (see `framePageSurfacePresses`). Only while the page takes input, on the same
    // terms its elements do.
    const dispatchOwnSurfaceEvent = ownsRuntime && effectiveInteractive
        ? hostAdapter.blueprintRuntime?.dispatchSurfaceBlueprintEvent
        : undefined;
    const handlePageClick = dispatchOwnSurfaceEvent
        ? (event: ReactMouseEvent<HTMLDivElement>) => {
            const point = framePagePressPoint(event, designSize);
            if (point) {
                void dispatchOwnSurfaceEvent("mouseClick", point);
            }
        }
        : undefined;
    const handlePageContextMenu = dispatchOwnSurfaceEvent
        ? (event: ReactMouseEvent<HTMLDivElement>) => {
            // A held finger's platform duplicate is no right click; the surface holding the frame
            // swallows it (`GameSurfaceRenderer`).
            if (!readPointerInputGesture(event.nativeEvent)) {
                return;
            }
            const point = framePagePressPoint(event, designSize);
            if (point) {
                event.preventDefault();
                void dispatchOwnSurfaceEvent("rightClick", point);
            }
        }
        : undefined;
    const contentStyle: CSSProperties = fit
        ? {
              width: designSize.width,
              height: designSize.height,
              transform: `scale(${fit.scale})`,
              transformOrigin: "top left",
          }
        : FILL_PAGE_CONTENT_STYLE;

    return (
        <SurfaceAnimationLayer
            prepaintKey={runtimeInput.runtimeScopeId}
            direction="forward"
            pageMotion={animationMotion}
            className="ui-editor-surface"
            surfaceId={targetSurface.id}
            surfaceKind={targetSurface.kind}
            style={surfaceStyle}
            contentStyle={contentStyle}
            presentZIndex={10 + layerIndex}
            exitZIndex={runtimeInput.exitBehind ? 0 : 30 + layerIndex}
            exitHoldMs={timings.exitMs}
            interactive={effectiveInteractive}
            // A page on its way out takes no press, so one made over it reaches whatever is drawn
            // beneath: the page arriving in its place, or else the frame's page box, which keeps it.
            inertWhileLeaving
            resolveExit={resolveExit}
            onPrepaintReady={handlePrepaintReady}
            onBeforeExit={handleBeforeExit}
            onReturn={handleReturn}
            onEnterComplete={handleEnterComplete}
            onClick={handlePageClick}
            onContextMenu={handlePageContextMenu}
        >
            <SurfaceBackgroundImageLayer surface={targetSurface} />
            <SurfaceElementTree
                document={document}
                surface={targetSurface}
                rootElement={rootElement}
                rendererRegistry={rendererRegistry}
                hostAdapter={hostAdapter}
                useAppearanceInspectorPreview={useAppearanceInspectorPreview}
                blueprintBindingContext={bindingContext}
                pageTexts={pageTexts}
                widgetRuntimePatches={widgetRuntimePatches}
                nestedSurfaceRuntime={nestedSurfaceRuntime}
                surfacePath={[...surfacePath, targetSurface.id]}
                editorChrome={Boolean(parentHostAdapter.blueprintRuntime)}
                interactive={effectiveInteractive}
                keyboardInteractive={effectiveKeyboardInteractive}
                surfaceLifecycleSignals={surfaceLifecycleSignals}
                animationPlan={timings.plan}
            />
        </SurfaceAnimationLayer>
    );
}

/**
 * The element as this drawing of it currently is.
 *
 * Looked up by address rather than by element id: one element is drawn once per list row and once
 * per component placement, and a patch found by id alone would be every drawing's patch. That is
 * what made six placements of one component all show the sixth one's text.
 */
function applyWidgetRuntimePatches(
    element: UIElement,
    patches: Record<string, DevModeWidgetRuntimePatch>,
    instanceKey?: string,
): UIElement {
    const patch = patches[buildUIWidgetAddress(element.id, instanceKey)];
    if (!patch) {
        return element;
    }
    const next: UIElement = {
        ...element,
        layout: { ...element.layout },
        props: { ...(element.props ?? {}), ...(patch.props ?? {}) },
    };
    // Words written at run time are shown as written, in every language, ahead of a key, a
    // translation and a value binding, until the page is drawn afresh with no patch.
    const site = uiTextSiteOf(element.type);
    if (site && patch.props && Object.prototype.hasOwnProperty.call(patch.props, site.textProp)) {
        (next.props as Record<string, unknown>)[UI_TEXT_RUNTIME_ORIGIN_PROP] = "written";
    }
    if (patch.visible !== undefined) {
        next.layout.visible = patch.visible;
    }
    if (patch.layout) {
        next.layout = {
            ...next.layout,
            ...patch.layout,
        };
    }
    if (patch.enabled !== undefined) {
        (next.props as Record<string, unknown>).interactionDisabled = !patch.enabled;
    }
    if (element.type === "nl.frame" && patch.frame) {
        const props = next.props as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(patch.frame, "targetSurfaceId")) {
            props.targetSurfaceId = patch.frame.targetSurfaceId ?? null;
        }
        if (patch.frame.params !== undefined) {
            props.params = patch.frame.params;
        }
    }
    return next;
}

/** Characters no id or path segment may contain, so two different keys can never read the same. */
const REUSE_KEY_PATH_SEPARATOR = "\u0000";
const REUSE_KEY_ADDRESS_SEPARATOR = "\u0001";

function cloneElementRenderSnapshot(element: UIElement): UIElement {
    return {
        ...element,
        childrenIds: [...element.childrenIds],
        layout: { ...element.layout },
        props: element.props ? { ...element.props } : undefined,
        style: element.style ? { ...element.style } : undefined,
        valueBindings: element.valueBindings ? { ...element.valueBindings } : undefined,
        extra: element.extra ? { ...element.extra } : undefined,
    };
}

/**
 * One row a widget is drawing, announced to the runtime for as long as it is on screen.
 *
 * A layout effect rather than a plain one: a row's widgets run their Init in a microtask queued from
 * their own layout effects, and an Init that broadcasts straight away has to find the rows already
 * announced - a plain effect would land after paint, after the broadcast went out to no rows.
 */
function ListRowDrawing(props: {
    drawings: UIHostAdapterDrawings;
    listElementId: string;
    instanceKey: string;
    listItemScope: UIListItemScope;
}) {
    const { drawings, listElementId, instanceKey, listItemScope } = props;
    useLayoutEffect(
        () => drawings.registerListRow(listElementId, { instanceKey, listItemScope }),
        // A scope object is rebuilt on every render of the list; its fields are what say it moved.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            drawings,
            listElementId,
            instanceKey,
            listItemScope.index,
            listItemScope.count,
            listItemScope.key,
            listItemScope.item,
            listItemScope.selected,
            listItemScope.struct,
        ],
    );
    return null;
}

/** What a placed component draws when its definition cannot be drawn; worded like `NestedSurfacePlaceholder`. */
function ComponentInstancePlaceholder({ messageKey }: { messageKey: TranslationKey }) {
    const words = usePlayerWords();
    return (
        <div className="flex h-full w-full items-center justify-center border border-dashed border-edge-strong bg-fill-subtle px-3 text-center text-xs text-fg-muted">
            {words(messageKey)}
        </div>
    );
}

type LinkedComponentInstanceContentProps = {
    instanceElement: UIElement;
    document: UIDocument;
    /** Where a page drawn by a frame inside the definition comes from; see `renderElementTree`. */
    pageDocument: UIDocument;
    /** The surfaces the placement is drawn inside, outermost first. */
    surfacePath: string[];
    hostAdapter: UIHostAdapter;
    rendererRegistry: ElementRendererRegistry;
    useAppearanceInspectorPreview: boolean;
    widgetRuntimePatches?: Record<string, DevModeWidgetRuntimePatch>;
    nestedSurfaceRuntime?: NestedSurfaceRuntime;
    instanceKey: string;
    /**
     * The list row the placement is drawn in, or null outside one.
     *
     * Handed to the definition's insides rather than stopped at the placement: a card placed in a
     * gallery row is part of that row, and its graph and its field bindings are asking about the
     * row the same way a plain text in the row is. It used to be dropped here, so a component could
     * be placed in a list and never read the row it was in - and an event bubbling back out of it
     * reached the row's own widgets without the row either.
     */
    listItemScope: UIListItemScope | null;
    componentPath: string[];
    valueRuntime: BlueprintValueRuntimeStore | null;
    blueprintLifecycleReady?: boolean;
    animationPlan: SurfaceAnimationPlan | null;
};

function renderLinkedComponentInstanceContent(input: LinkedComponentInstanceContentProps): ReactNode | null {
    if (!getUIComponentLink(input.instanceElement)) {
        return null;
    }
    const dynamicSizing =
        getEffectiveElementSizing(input.document, input.instanceElement, "width") !== "fixed"
        || getEffectiveElementSizing(input.document, input.instanceElement, "height") !== "fixed";
    if (!dynamicSizing) {
        return renderLinkedComponentInstanceContentView(input, null, undefined);
    }
    return <LinkedComponentInstanceContent {...input} />;
}

function LinkedComponentInstanceContent(input: LinkedComponentInstanceContentProps): ReactNode | null {
    const link = getUIComponentLink(input.instanceElement);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number } | null>(null);

    useLayoutEffect(() => {
        if (!link) {
            return undefined;
        }
        const read = () => {
            const node = viewportRef.current;
            if (!node) {
                return;
            }
            const width = node.clientWidth;
            const height = node.clientHeight;
            if (width <= 0 || height <= 0) {
                return;
            }
            setMeasuredSize(current =>
                current && current.width === width && current.height === height ? current : { width, height },
            );
        };
        read();
        if (typeof ResizeObserver === "undefined") {
            return undefined;
        }
        const observer = new ResizeObserver(read);
        if (viewportRef.current) {
            observer.observe(viewportRef.current);
        }
        return () => observer.disconnect();
    }, [link?.componentId]);

    return renderLinkedComponentInstanceContentView(input, measuredSize, viewportRef);
}

function renderLinkedComponentInstanceContentView(
    input: LinkedComponentInstanceContentProps,
    measuredSize: { width: number; height: number } | null,
    viewportRef: RefObject<HTMLDivElement | null> | undefined,
): ReactNode | null {
    const link = getUIComponentLink(input.instanceElement);
    if (!link) {
        return null;
    }
    const component = input.document.components?.find(item => item.id === link.componentId);
    if (!component) {
        return <ComponentInstancePlaceholder messageKey="uiEditor.canvas.componentMissing" />;
    }
    if (input.componentPath.includes(component.id)) {
        return <ComponentInstancePlaceholder messageKey="uiEditor.canvas.componentLoopBlocked" />;
    }
    // The definition is drawn against the project's document with its own surface added - see
    // `buildUIComponentDocumentView` for why added rather than swapped in.
    const view = buildUIComponentDocumentView(input.document, component);
    if (!view) {
        return <ComponentInstancePlaceholder messageKey="uiEditor.canvas.componentRootMissing" />;
    }
    const { surface: virtualSurface, root: rootSnapshot, document: virtualDocument } = view;
    const root = component.elements[component.rootElementId]!;

    const rootWidth = virtualSurface.designSize.width;
    const rootHeight = virtualSurface.designSize.height;
    const instanceWidth = Math.max(
        1,
        measuredSize ? measuredSize.width : Math.abs(input.instanceElement.layout.width),
    );
    const instanceHeight = Math.max(
        1,
        measuredSize ? measuredSize.height : Math.abs(input.instanceElement.layout.height),
    );
    const componentInstanceKey = buildUIComponentInstanceKey(input.instanceKey, input.instanceElement.id);
    // The one point that holds both the instance element and the document, so the one point that can
    // answer "what does THIS placement supply". Everything below runs the shared definition and can
    // only be handed the answer. A component that declares nothing passes null rather than an empty
    // map, so the dispatch options of content without params are byte-for-byte what they were.
    const resolvedParams = resolveUIComponentParams(component, link);
    const componentParams = Object.keys(resolvedParams).length > 0 ? resolvedParams : null;
    // The words this placement gives the definition's text parameters, which a text inside it shows
    // through a `componentParam` binding - per placement, on the canvas as in the game, with no graph.
    const componentTexts = resolveUIComponentTextParams(component, link, input.instanceElement.id);
    /**
     * A definition is authored on its own, so its animations are timed from its own root rather than
     * from the Surface the instance sits on: an instance placed under a staggering container still
     * plays its insides from zero. Built off `component.elements`, whose identity survives a render,
     * so the cache holds - the virtual document assembled below does not.
     */
    const componentAnimationPlan = input.animationPlan
        ? getSurfaceAnimationPlan({
              elements: component.elements,
              rootElementId: component.rootElementId,
              rootSettings: getUIElementAnimationSettings(root),
              reducedMotion: input.animationPlan.reducedMotion,
              cache: true,
          })
        : null;
    const viewportStyle: CSSProperties = {
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
    };
    // A host that runs blueprints is a host where the definition's widgets are the player's to
    // press; anywhere else the instance is one object an author selects, and its insides are not
    // separately clickable. Both halves of that - who carries an element id, and what the pointer
    // can reach - answer to the same question, so they are decided once, here.
    const liveContent = Boolean(input.hostAdapter.blueprintRuntime);
    const contentStyle: CSSProperties = {
        position: "absolute",
        left: 0,
        top: 0,
        width: rootWidth,
        height: rootHeight,
        transform: `scale(${instanceWidth / rootWidth}, ${instanceHeight / rootHeight})`,
        transformOrigin: "top left",
        // Inherited by the whole definition, so leaving this "none" at runtime made every widget
        // inside every placement unreachable: the press landed on the placement's own wrapper, and
        // the card that drew perfectly answered nothing.
        pointerEvents: liveContent ? "auto" : "none",
    };
    return (
        // The placement is announced to everything below it, the way a list announces a row. Without
        // it the *read* side of widget runtime state keys by the template - so pointing at one
        // placement lights up all of them, and a value one placement wrote is read back by its
        // siblings. The write side has been addressing the placement since widget addresses existed;
        // this is the other half of the same pairing.
        <WidgetRuntimeInstanceProvider instance={{ key: componentInstanceKey, selected: false }}>
        <div ref={viewportRef} style={viewportStyle}>
            <div style={contentStyle}>
                {renderElementTree(
                    rootSnapshot,
                    virtualDocument,
                    virtualSurface,
                    input.hostAdapter,
                    input.rendererRegistry,
                    input.useAppearanceInspectorPreview,
                    null,
                    input.widgetRuntimePatches,
                    input.listItemScope,
                    componentInstanceKey,
                    input.nestedSurfaceRuntime,
                    // The way down, extended rather than started over. A Page widget refuses a page
                    // already on this path, and a definition that restarted the path forgot the page
                    // it is placed on: a card holding a frame onto the page the card sits on drew
                    // that page, which placed the card, which drew the page, without end.
                    [...input.surfacePath, virtualSurface.id],
                    // A definition's insides answer the player, but never the author's pointer.
                    //
                    // This was a flat `false` from when a component was a picture: nothing inside
                    // one ran, so "not the editor's to select" and "not the player's to press" were
                    // the same sentence. They stopped being the same the moment a definition could
                    // carry a blueprint - a card placed twelve times still had to answer a click,
                    // and `false` here meant no widget inside any placement ever heard one. The
                    // press landed on the DOM and was dropped at `EditorNodeWrapper`, which is why
                    // the card drew perfectly and did nothing.
                    //
                    // The predicate is the one the nested-surface renderer above already uses: a
                    // host that runs blueprints is a host where widgets are live. The editing
                    // canvas has no blueprint runtime, so a component's insides stay unselectable
                    // there, which is the half of the original `false` worth keeping - an author
                    // edits the definition, not one drawing of it.
                    liveContent,
                    input.valueRuntime,
                    [...input.componentPath, component.id],
                    input.blueprintLifecycleReady ?? true,
                    componentParams,
                    componentTexts,
                    componentAnimationPlan,
                    null,
                    input.pageDocument,
                    // A definition's insides are on no page: a page's parameters are not theirs to show.
                    null,
                )}
            </div>
        </div>
        </WidgetRuntimeInstanceProvider>
    );
}

function renderElementTree(
    element: UIElement,
    document: UIDocument,
    surface: UISurface,
    hostAdapter: UIHostAdapter,
    rendererRegistry: ElementRendererRegistry,
    useAppearanceInspectorPreview: boolean,
    blueprintBindingContext: SurfaceBlueprintBindingContext | null,
    widgetRuntimePatches?: Record<string, DevModeWidgetRuntimePatch>,
    listItemScope?: UIListItemScope | null,
    instanceKey = "",
    nestedSurfaceRuntime?: NestedSurfaceRuntime,
    surfacePath: string[] = [surface.id],
    /**
     * Whether this tree's wrappers carry the editor's element chrome - element ids, pointer and key
     * handling. Whether the tree takes input *right now* is not an argument: it changes for the whole
     * tree at once and is read from context (see `surfaceTreeContext`).
     */
    editorChrome = true,
    valueRuntime: BlueprintValueRuntimeStore | null = null,
    componentPath: string[] = [],
    blueprintLifecycleReady = true,
    /** Resolved params of the component instance this subtree belongs to; null outside one. */
    componentParams: Record<string, string> | null = null,
    /** What that placement gives its component's text parameters (`resolveUIComponentTextParams`); null outside one. */
    componentTexts: UIComponentTextValues | null = null,
    /** Enter/exit timings for this Surface, or null when the host wants a static tree. */
    animationPlan: SurfaceAnimationPlan | null = null,
    /** Last pass's nodes, when this tree may reuse them - see `elementReuse`. */
    reuse: ElementReuseCache | null = null,
    /**
     * The project's document, which a page drawn in a frame is drawn from. The same as `document`
     * except where `document` is a view - a component definition's, or the component editor's.
     */
    pageDocument: UIDocument = document,
    /**
     * What the page this tree is drawn on gives its text parameters (`resolveUIPageTextParams`), or
     * null inside a component placement, whose insides are on no page.
     */
    pageTexts: UIPageTextValues | null = null,
): ReactNode {
    const componentId = componentPath[componentPath.length - 1];
    const runtimePatch = widgetRuntimePatches?.[buildUIWidgetAddress(element.id, instanceKey)];
    const patched = applyWidgetRuntimePatches(element, widgetRuntimePatches ?? {}, instanceKey);
    const bound =
        blueprintBindingContext != null
            ? mergeElementWithBlueprintBindings(
                  patched,
                  surface.id,
                  blueprintBindingContext.blueprintDocument,
                  blueprintBindingContext.surfaceState,
                  e => blueprintBindingContext.debug.emit(e),
                  blueprintBindingContext.coalescer,
                  blueprintBindingContext.globalState,
                  listItemScope ?? null,
              )
            : patched;
    const merged = mergeElementWithBlueprintValues(
        bound,
        surface.id,
        valueRuntime,
        listItemScope ?? null,
        instanceKey,
        componentTexts,
        pageTexts,
    );
    const renderer = rendererRegistry.get(merged.type);
    // Widgets that place their own children call `renderChildren` themselves - with slot ids, an
    // instance key and (for the switch) per-part variant overrides - so the tree must not also
    // render them here, or every part would be drawn twice.
    const rendersOwnChildren =
        isListLikeWidgetType(merged.type)
        || merged.type === "nl.slider"
        || merged.type === UI_SWITCH_ELEMENT_TYPE;
    const nodeKey = `${merged.id}${instanceKey ? `:${instanceKey}` : ""}`;
    /**
     * Where last pass's node for this element is kept, or null when it may not be reused.
     *
     * Only for a renderer Studio ships, a type that places nothing of its own, and an element that
     * is not a component placement - see `elementReuse` for why each. Keyed by the component path as
     * well as the address, because one component's insides are drawn in several places.
     */
    const reuseKey =
        reuse
        && isTrustedElementRenderer(renderer)
        && isReusableElementType(merged.type, rendersOwnChildren)
        && !getUIComponentLink(merged)
            ? `${componentPath.join(REUSE_KEY_PATH_SEPARATOR)}${REUSE_KEY_ADDRESS_SEPARATOR}${nodeKey}`
            : null;
    const previous = reuseKey ? reuse?.entries.get(reuseKey) : undefined;
    const resolved =
        previous && sameResolvedElement(previous.resolved, merged)
            ? previous.resolved
            : cloneElementRenderSnapshot(merged);

    // An animated element is kept mounted through its exit, so "hidden" cannot mean "gone" here: the
    // presence wrapper at the bottom of this function decides when it actually leaves the tree.
    const visible = resolved.layout.visible !== false;
    const animationTiming = animationPlan?.elements.get(resolved.id) ?? null;
    const animated = Boolean(animationTiming?.subtreeAnimated) && resolved.parentId !== null;
    if (!visible && !animated) {
        return null;
    }

    const renderChildren = (options?: {
        childrenIds?: string[];
        listItemScope?: UIListItemScope | null;
        instanceKey?: string;
        elementOverrides?: Record<string, UIElement>;
    }): ReactNode[] => {
        const childIds = options?.childrenIds ?? resolved.childrenIds;
        const childScope = options?.listItemScope === undefined ? listItemScope : options.listItemScope;
        const childInstanceKey = options?.instanceKey ?? instanceKey;
        // A widget drawing its children as a row of its own - a new scope under a new key - is making
        // a drawing the document cannot see, so it is announced to the runtime for as long as it is
        // drawn: an event that is not raised in any one drawing (a broadcast, a window event) reaches
        // the row's widgets through that announcement, row by row. Here rather than in the list so
        // every widget that repeats a template announces its rows the same way.
        const drawings = hostAdapter.blueprintRuntime?.drawings;
        const announcesRow =
            drawings && options?.listItemScope && options.instanceKey && options.instanceKey !== instanceKey
                ? (
                      <ListRowDrawing
                          key={`row-drawing:${options.instanceKey}`}
                          drawings={drawings}
                          listElementId={resolved.id}
                          instanceKey={options.instanceKey}
                          listItemScope={options.listItemScope}
                      />
                  )
                : null;
        const rendered = childIds.map(childId => {
            const childElement = options?.elementOverrides?.[childId] ?? document.elements[childId];
            if (!childElement) {
                return null;
            }
            return renderElementTree(
                childElement,
                document,
                surface,
                hostAdapter,
                rendererRegistry,
                useAppearanceInspectorPreview,
                blueprintBindingContext,
                widgetRuntimePatches,
                childScope ?? null,
                childInstanceKey,
                nestedSurfaceRuntime,
                surfacePath,
                editorChrome,
                valueRuntime,
                componentPath,
                blueprintLifecycleReady,
                componentParams,
                componentTexts,
                animationPlan,
                // A widget placing its own children does it from inside its own render, later than
                // this walk and from data this walk cannot see - so what it places is never reused.
                rendersOwnChildren ? null : reuse,
                pageDocument,
                pageTexts,
            );
        })
        .filter((node): node is ReactNode => node !== null);
        return announcesRow ? [announcesRow, ...rendered] : rendered;
    };

    // The element's own events, bound to the drawing it is in - the same one `EditorNodeWrapper`
    // below dispatches its pointer events with.
    const dispatchEvent = bindWidgetEventDispatch(hostAdapter.blueprintRuntime, resolved.id, {
        listItemScope: listItemScope ?? null,
        instanceKey,
        componentId,
        componentParams,
    });

    const children = rendersOwnChildren ? [] : renderChildren();

    /**
     * Everything the node below reads besides the element and its children.
     *
     * Paths and params are folded to strings because they are rebuilt on every pass with the same
     * contents; every other entry is an identity the host keeps stable when nothing changed.
     */
    const reuseDeps: readonly unknown[] | null = reuseKey
        ? [
              renderer,
              runtimePatch,
              animationTiming,
              document,
              surface,
              hostAdapter,
              rendererRegistry,
              useAppearanceInspectorPreview,
              blueprintBindingContext,
              listItemScope ?? null,
              instanceKey,
              nestedSurfaceRuntime,
              surfacePath.join(REUSE_KEY_PATH_SEPARATOR),
              editorChrome,
              valueRuntime,
              blueprintLifecycleReady,
              componentParamsKey(componentParams),
              componentTextsKey(componentTexts),
              pageTextsKey(pageTexts),
              animationPlan,
              pageDocument,
          ]
        : null;
    if (
        previous
        && reuseDeps
        && resolved === previous.resolved
        && sameDeps(previous.deps, reuseDeps)
        && sameChildren(previous.children, children)
    ) {
        return previous.node;
    }
    const linkedComponentContent = renderLinkedComponentInstanceContent({
        instanceElement: resolved,
        document,
        pageDocument,
        surfacePath,
        hostAdapter,
        rendererRegistry,
        useAppearanceInspectorPreview,
        widgetRuntimePatches,
        nestedSurfaceRuntime,
        instanceKey,
        listItemScope: listItemScope ?? null,
        componentPath,
        valueRuntime,
        blueprintLifecycleReady,
        animationPlan,
    });
    const content = linkedComponentContent ?? (renderer
        ? renderer.render({
              element: resolved,
              document,
              surface,
              hostAdapter,
              children,
              renderChildren,
              renderSurface: options => (
                  <NestedSurfaceRenderer
                      document={pageDocument}
                      parentSurface={surface}
                      targetSurfaceId={options.targetSurfaceId}
                      frameElement={options.frameElement}
                      params={options.params ?? {}}
                      instanceKey={options.instanceKey ?? instanceKey}
                      rendererRegistry={rendererRegistry}
                      parentHostAdapter={hostAdapter}
                      useAppearanceInspectorPreview={useAppearanceInspectorPreview}
                      nestedSurfaceRuntime={nestedSurfaceRuntime}
                      surfacePath={surfacePath}
                      dispatchFrameEvent={dispatchEvent}
                  />
              ),
              instanceKey,
              listItemScope: listItemScope ?? null,
              dispatchEvent,
              runtimeData: blueprintBindingContext
                  ? {
                        surfaceState: blueprintBindingContext.surfaceState,
                        globalState: blueprintBindingContext.globalState,
                        pageProps: blueprintBindingContext.pageProps,
                    }
                  : undefined,
              useAppearanceInspectorPreview,
          })
        : renderUnknownWidgetTypeContent(resolved, children));

    const baseStyleOverrides = extractStyleOverrides(resolved);
    const styleOverrides =
        runtimePatch?.display === false
            ? { ...baseStyleOverrides, display: "none" }
            : baseStyleOverrides;
    const layoutMode =
        resolved.parentId === null
            ? "absolute"
            : isUIElementFlowLayoutChild(document, resolved)
              ? "flow"
              : "absolute";
    const autoLayoutParent =
        layoutMode === "flow" ? getAutoLayoutParentContext(document, resolved) : null;
    const animatedContent =
        animationTiming && animated && animationTiming.selfAnimated ? (
            <ElementAnimationLayer timing={animationTiming} reducedMotion={animationPlan?.reducedMotion === true}>
                {content}
            </ElementAnimationLayer>
        ) : (
            content
        );
    const node = (
        <EditorNodeWrapper
            key={nodeKey}
            element={resolved}
            layout={resolved.layout}
            document={document}
            autoLayoutParent={autoLayoutParent}
            isRoot={resolved.parentId === null}
            isComponentRoot={resolved.parentId === null && Boolean(componentId)}
            layoutMode={layoutMode}
            styleOverrides={styleOverrides}
            hasRuntimeOpacityOverride={Boolean(
                runtimePatch?.layout && Object.prototype.hasOwnProperty.call(runtimePatch.layout, "opacity"),
            )}
            hostAdapter={hostAdapter}
            // The chrome half only; whether the tree takes input right now is read from context.
            interactive={editorChrome}
            keyboardInteractive={editorChrome}
            useAppearanceInspectorPreview={useAppearanceInspectorPreview}
            listItemScope={listItemScope ?? null}
            instanceKey={instanceKey}
            componentId={componentId}
            componentParams={componentParams}
        >
            {blueprintLifecycleReady && hostAdapter.blueprintRuntime ? (
                <BlueprintWidgetInitLifecycle
                    surfaceId={surface.id}
                    elementId={resolved.id}
                    elementType={resolved.type}
                    ownedBlueprintId={resolveWidgetPrivateBlueprintId(
                        blueprintBindingContext?.blueprintDocument,
                        { surfaceId: surface.id, componentId },
                        resolved.id,
                    )}
                    hostAdapter={hostAdapter}
                    componentId={componentId}
                    componentParams={componentParams}
                    listItemScope={listItemScope}
                    instanceKey={instanceKey || undefined}
                />
            ) : null}
            {animatedContent}
        </EditorNodeWrapper>
    );

    const built =
        !animated || !animationTiming ? (
            node
        ) : (
            <ElementAnimationPresence key={nodeKey} timing={animationTiming} visible={visible}>
                {node}
            </ElementAnimationPresence>
        );
    if (reuse && reuseKey && reuseDeps) {
        reuse.entries.set(reuseKey, { resolved, deps: reuseDeps, children, node: built });
    }
    return built;
}

function extractStyleOverrides(element: UIElement): CSSProperties | undefined {
    const style = element.style;
    if (!style) {
        return undefined;
    }
    const overrides: CSSProperties = {};
    for (const [key, value] of Object.entries(style)) {
        if (typeof value === "number" || typeof value === "string") {
            (overrides as Record<string, string | number>)[key] = value;
        }
    }
    return Object.keys(overrides).length > 0 ? overrides : undefined;
}
