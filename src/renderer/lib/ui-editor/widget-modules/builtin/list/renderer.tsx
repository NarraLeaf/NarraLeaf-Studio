import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type FocusEvent,
    type KeyboardEvent,
    type MouseEvent,
    type PointerEvent,
} from "react";
import type { UIElement, UILayout } from "@shared/types/ui-editor/document";
import type {
    UIListItemScope,
    UIListScrollbarPartStyle,
} from "@shared/types/ui-editor/list";
import { AnimatePresence, motion } from "motion/react";
import {
    buildUIListItemInstanceKey,
    getUIListChildSlot,
    isUIListItemTemplateChild,
    isUIListScrolledToEnd,
    resolveUIListScrollMetrics,
} from "@shared/types/ui-editor/list";
import { focusNavigationTarget } from "@/lib/ui-editor/runtime/navigation/focusNavigation";
import { useGameNavigationEnabled } from "@/lib/ui-editor/runtime/navigation/gameNavigationContext";
import { resolvePageAnimationMotion } from "@/lib/ui-editor/runtime/pageAnimation";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";
import { makeDefaultStructItem } from "@shared/types/ui-editor/struct";
import { DEFAULT_ELEMENT_EFFECT_VALUES } from "@shared/types/ui-editor/effects";
import type { RectangleLikeProps } from "@shared/types/ui-editor/rectangleLike";
import type { WidgetRendererProps } from "@/lib/ui-editor/widget-modules/types";
import type { UIWidgetEventDispatch } from "@/lib/ui-editor/runtime/widgetEventDispatch";
import { useWidgetEventDispatch } from "@/lib/ui-editor/widget-modules/shared/useWidgetEventDispatch";
import {
    useWidgetRuntimeElementKey,
    useWidgetRuntimeSnapshot,
    useWidgetRuntimeStateStore,
    NavigationFocusProvider,
    WidgetRuntimeInstanceProvider,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { composeListHostEffectStyle } from "@/lib/ui-editor/widget-modules/shared/effects/effectStyleComposer";
import { verticalTypographyCss } from "@/lib/ui-editor/widget-modules/shared/text/verticalTypography";
import { RectangleChromeRenderer } from "@/lib/ui-editor/widget-modules/shared/chrome/RectangleChromeRenderer";
import {
    getListProps,
    listRowKeyboardMove,
    resolveListItemContentAlignmentStyle,
    resolveListItemsBindingArray,
    resolveListRepeatLayout,
    resolveListRowKeys,
} from "./helpers";
import { pressIsAnsweredInRow } from "./rowPress";

type ScrollMetrics = {
    viewport: number;
    content: number;
    offset: number;
};

type ListItemEventPayload = {
    index: number;
    count: number;
    key: string;
    item: unknown;
};

type BlueprintRuntime = NonNullable<WidgetRendererProps["hostAdapter"]["blueprintRuntime"]>;

function listItemEventPayload(scope: UIListItemScope): ListItemEventPayload {
    return {
        index: scope.index,
        count: scope.count,
        key: scope.key,
        item: scope.item,
    };
}

function listItemProps(item: unknown): Record<string, unknown> {
    return item && typeof item === "object" && !Array.isArray(item)
        ? { ...(item as Record<string, unknown>) }
        : { value: item };
}

/**
 * Item Render: the list's own event, raised once for each row as it is drawn.
 *
 * It carries the row the way Item Click does - its scope and its drawing's key - because a handler
 * answering "this row is being drawn" is asking about that row. Without them `Get Field` read
 * nothing, and a write to the row's own label went to the label's template, which no row draws: the
 * one event built for per-row decoration could not decorate a row.
 */
function ListItemRenderEvent(props: {
    runtime: BlueprintRuntime | undefined;
    dispatchEvent: UIWidgetEventDispatch;
    scope: UIListItemScope;
    instanceKey: string;
}) {
    const { runtime, dispatchEvent, scope, instanceKey } = props;
    useEffect(() => {
        if (!runtime) {
            return;
        }
        void dispatchEvent("itemRender", listItemEventPayload(scope), { listItemScope: scope, instanceKey });
    }, [dispatchEvent, instanceKey, runtime, scope.count, scope.index, scope.item, scope.key]);

    return null;
}

/**
 * List Item Refresh: raised on each widget of the row template, in that row.
 *
 * On the row's widgets rather than on the list, so it goes through the list's dispatch pointed at
 * each of them: that keeps the component the list is authored in, which a row of it is still inside.
 */
function ListItemRefreshEvent(props: {
    runtime: BlueprintRuntime | undefined;
    dispatchEvent: UIWidgetEventDispatch;
    elementIds: readonly string[];
    scope: UIListItemScope;
    instanceKey: string;
}) {
    const { runtime, dispatchEvent, elementIds, scope, instanceKey } = props;
    const elementKey = elementIds.join("\0");
    useEffect(() => {
        if (!runtime) {
            return;
        }
        const payload = {
            ...listItemEventPayload(scope),
            props: listItemProps(scope.item),
        };
        for (const elementId of elementIds) {
            void dispatchEvent("listItemRefresh", payload, { elementId, listItemScope: scope, instanceKey });
        }
    }, [dispatchEvent, elementKey, instanceKey, runtime, scope.count, scope.index, scope.item, scope.key]);

    return null;
}

function eventTargetElement(target: EventTarget | null): Element | null {
    if (target instanceof Element) {
        return target;
    }
    if (target instanceof Node) {
        return target.parentElement;
    }
    return null;
}

function closestUiElementIdInSet(target: EventTarget | null, ids: Set<string>): string | null {
    let element = eventTargetElement(target);
    while (element) {
        const id = element.getAttribute("data-ui-element-id");
        if (id && ids.has(id)) {
            return id;
        }
        element = element.parentElement;
    }
    return null;
}

function findRenderedUiElement(root: Element | null, id: string): HTMLElement | null {
    if (!root) {
        return null;
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-ui-element-id]")) {
        if (element.getAttribute("data-ui-element-id") === id) {
            return element;
        }
    }
    return null;
}

function styleToRectangleLike(style: UIListScrollbarPartStyle): RectangleLikeProps {
    return {
        backgroundColor: style.backgroundColor,
        borderRadius: style.borderRadius,
        borderRadiusTL: style.borderRadius,
        borderRadiusTR: style.borderRadius,
        borderRadiusBL: style.borderRadius,
        borderRadiusBR: style.borderRadius,
        borderRadiusLinked: true,
        borderColor: style.borderColor,
        borderWidth: style.borderWidth,
        borderStyle: style.borderStyle,
        backgroundImage: style.backgroundImage,
        backgroundFit: style.backgroundFit,
        imageFill: style.imageFill,
        // Passed through so a gradient part draws its own stops rather than the chrome's default.
        ...(style.gradientFill ? { gradientFill: style.gradientFill } : {}),
        fillType: style.fillType,
        fillVisible: true,
        fillOpacity: style.fillOpacity,
        strokeVisible: style.borderWidth > 0,
        strokeOpacity: 1,
        strokeAlign: "inside",
        strokeSide: "all",
        borderJoin: "round",
        cornerAdvanced: false,
        transformOffsetX: 0,
        transformOffsetY: 0,
        transformScale: 1,
        transformRotation: 0,
        transformOpacity: 1,
        effects: { ...DEFAULT_ELEMENT_EFFECT_VALUES },
    };
}

function resolveBoundItems(props: ReturnType<typeof getListProps>, runtimeData: WidgetRendererProps["runtimeData"]): unknown[] | null {
    return resolveListItemsBindingArray(props.itemsBinding, {
        surfaceState: runtimeData?.surfaceState,
        globalState: runtimeData?.globalState,
        pageProps: runtimeData?.pageProps,
    });
}

function collectElementDescendants(document: WidgetRendererProps["document"], rootIds: readonly string[]): string[] {
    const out: string[] = [];
    const visit = (id: string) => {
        const element = document.elements[id];
        if (!element) {
            return;
        }
        out.push(id);
        for (const childId of element.childrenIds ?? []) {
            visit(childId);
        }
    };
    for (const id of rootIds) {
        visit(id);
    }
    return out;
}

/**
 * The viewport measurements, watched for the scrollbar and reported to whoever else asked.
 *
 * `onMeasure` gets the raw numbers rather than the clamped ones this hook returns: the scrollbar
 * needs a non-zero divisor to draw a thumb, while a caller asking where the list is needs the truth,
 * including the zero-length range of a list with nothing to scroll.
 */
function useScrollMetrics(
    ref: React.RefObject<HTMLDivElement | null>,
    horizontal: boolean,
    onMeasure?: (viewportSize: number, contentSize: number, offset: number) => void,
): ScrollMetrics {
    const [metrics, setMetrics] = useState<ScrollMetrics>({ viewport: 1, content: 1, offset: 0 });
    // Through a ref so a caller can pass an inline function without re-subscribing the observer.
    const onMeasureRef = useRef(onMeasure);
    onMeasureRef.current = onMeasure;
    const update = useCallback(() => {
        const el = ref.current;
        if (!el) {
            return;
        }
        const viewport = horizontal ? el.clientWidth : el.clientHeight;
        const content = horizontal ? el.scrollWidth : el.scrollHeight;
        const offset = horizontal ? el.scrollLeft : el.scrollTop;
        onMeasureRef.current?.(viewport, content, offset);
        setMetrics({
            viewport: Math.max(1, viewport),
            content: Math.max(1, content),
            offset: Math.max(0, offset),
        });
    }, [horizontal, ref]);

    useEffect(() => {
        update();
        const el = ref.current;
        if (!el) {
            return;
        }
        const ro = new ResizeObserver(update);
        ro.observe(el);
        if (el.firstElementChild) {
            ro.observe(el.firstElementChild);
        }
        el.addEventListener("scroll", update, { passive: true });
        return () => {
            ro.disconnect();
            el.removeEventListener("scroll", update);
        };
    }, [update, ref]);

    return metrics;
}

function axisSize(layout: UILayout, horizontal: boolean): number {
    return Math.max(1, Math.abs(horizontal ? layout.width : layout.height));
}

function scrollbarProgress(metrics: ScrollMetrics): number {
    const range = Math.max(0, metrics.content - metrics.viewport);
    return range > 0 ? metrics.offset / range : 0;
}

function layoutWithMainAxisOffset(layout: UILayout, horizontal: boolean, offset: number): UILayout {
    return horizontal
        ? { ...layout, x: layout.x + offset }
        : { ...layout, y: layout.y + offset };
}

function resolveAuthoredThumbLayout(
    track: UIElement,
    thumb: UIElement,
    horizontal: boolean,
    metrics: ScrollMetrics,
): UILayout {
    const travel = Math.max(0, axisSize(track.layout, horizontal) - axisSize(thumb.layout, horizontal));
    return layoutWithMainAxisOffset(thumb.layout, horizontal, scrollbarProgress(metrics) * travel);
}

export function ListRenderer(props: WidgetRendererProps) {
    const { element, document, hostAdapter, renderChildren, runtimeData } = props;
    // The drawing this list is itself part of - a row of an enclosing list, a component placement.
    // Every row key extends it, so a row of this list names which of those it is in.
    const outerInstanceKey = props.instanceKey;
    const dispatchEvent = useWidgetEventDispatch(props.dispatchEvent);
    const p = getListProps(element);
    const listHostRef = useRef<HTMLDivElement | null>(null);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const widgetRuntimeStore = useWidgetRuntimeStateStore();
    const runtimeElementKey = useWidgetRuntimeElementKey(element.id);
    const runtimeSnapshot = useWidgetRuntimeSnapshot();
    const runtimeListItems = runtimeSnapshot.listItems.get(runtimeElementKey);
    const runtimeSelectedIndex = runtimeSnapshot.listSelectedIndexes.get(runtimeElementKey);
    const runtimeScrollRequest = runtimeSnapshot.listScrollRequests.get(runtimeElementKey);
    const suppressContentClickRef = useRef(false);
    const dragDisposeRef = useRef<(() => void) | null>(null);
    const reachedScrollEndRef = useRef(false);
    const selectedIndex = runtimeSelectedIndex ?? p.selectedIndex;
    const selectedIndexRef = useRef(selectedIndex);
    const horizontalScrollbar = p.scrollbar.side === "top" || p.scrollbar.side === "bottom";
    const repeatLayout = resolveListRepeatLayout(p);
    const overflowIsHorizontal = repeatLayout.overflowIsHorizontal;
    useEffect(() => () => dragDisposeRef.current?.(), []);
    // Published on every measurement rather than only on scroll: a list that never moves still has
    // to be able to answer where it is, and "never moved" is exactly the list no scroll event will
    // ever describe.
    const publishScrollMetrics = useCallback(
        (viewportSize: number, contentSize: number, offset: number) => {
            widgetRuntimeStore?.setListScrollMetrics(runtimeElementKey, resolveUIListScrollMetrics(viewportSize, contentSize, offset));
        },
        [runtimeElementKey, widgetRuntimeStore],
    );
    const metrics = useScrollMetrics(viewportRef, overflowIsHorizontal, publishScrollMetrics);
    useEffect(() => {
        selectedIndexRef.current = selectedIndex;
    }, [selectedIndex]);
    useEffect(() => {
        if (!widgetRuntimeStore) {
            return undefined;
        }
        return () => {
            widgetRuntimeStore.clearListItems(runtimeElementKey);
        };
    }, [runtimeElementKey, widgetRuntimeStore]);
    useEffect(() => {
        const runtime = hostAdapter.blueprintRuntime;
        const viewport = viewportRef.current;
        if (!runtime || !viewport) {
            return undefined;
        }
        const dispatchScroll = () => {
            const viewportSize = overflowIsHorizontal ? viewport.clientWidth : viewport.clientHeight;
            const contentSize = overflowIsHorizontal ? viewport.scrollWidth : viewport.scrollHeight;
            const offset = overflowIsHorizontal ? viewport.scrollLeft : viewport.scrollTop;
            const payload = resolveUIListScrollMetrics(viewportSize, contentSize, offset);
            void dispatchEvent("scroll", {
                ...payload,
            });
            const isAtEnd = isUIListScrolledToEnd(payload);
            if (isAtEnd && !reachedScrollEndRef.current) {
                void dispatchEvent("scrollEnd", payload);
            }
            reachedScrollEndRef.current = isAtEnd;
        };
        viewport.addEventListener("scroll", dispatchScroll, { passive: true });
        return () => viewport.removeEventListener("scroll", dispatchScroll);
    }, [dispatchEvent, overflowIsHorizontal, hostAdapter.blueprintRuntime]);
    const boundItems = resolveBoundItems(p, runtimeData);
    const itemStruct = resolveUIStruct(document, p.itemStructId);
    // Placeholder rows carry the declared shape at its empty values rather than `{index: n}`: a
    // child bound to a field then draws that field's blank, which is what the row will look like
    // once there is content. The old bag drew whatever a dot path happened to find in it, which
    // was never the row the author was laying out.
    const placeholderItems = useMemo(
        () => Array.from({ length: p.placeholderCount }, () => makeDefaultStructItem(itemStruct)),
        [itemStruct, p.placeholderCount],
    );
    const items = runtimeListItems
        ? [...runtimeListItems]
        : boundItems ?? (p.items.length > 0 ? p.items : placeholderItems);
    const count = Math.min(128, items.length);
    const shownItems = items.slice(0, count);
    const rowKeys = resolveListRowKeys(shownItems, itemStruct, p.itemKeyFieldId);
    const itemTemplateIds = element.childrenIds.filter(childId => isUIListItemTemplateChild(document.elements[childId]));
    const itemTemplateDescendantIds = useMemo(
        () => collectElementDescendants(document, itemTemplateIds),
        [document, itemTemplateIds.join("\0")],
    );
    const scrollbarTrackElement =
        (p.scrollbar.trackElementId ? document.elements[p.scrollbar.trackElementId] : undefined) ??
        element.childrenIds
            .map(id => document.elements[id])
            .find(child => getUIListChildSlot(child?.extra) === "scrollbarTrack");
    const scrollbarThumbElement =
        (p.scrollbar.thumbElementId ? document.elements[p.scrollbar.thumbElementId] : undefined) ??
        element.childrenIds
            .map(id => document.elements[id])
            .find(child => getUIListChildSlot(child?.extra) === "scrollbarThumb");
    const scrollbarThickness = Math.max(
        2,
        horizontalScrollbar
            ? Math.abs(scrollbarTrackElement?.layout.height ?? p.scrollbar.thickness)
            : Math.abs(scrollbarTrackElement?.layout.width ?? p.scrollbar.thickness),
    );
    const minThumbLength = Math.max(
        8,
        horizontalScrollbar
            ? Math.abs(scrollbarThumbElement?.layout.width ?? p.scrollbar.minThumbLength)
            : Math.abs(scrollbarThumbElement?.layout.height ?? p.scrollbar.minThumbLength),
    );

    const effectStyle = composeListHostEffectStyle(p.effects);
    const hasVisualOverflowEffects =
        Boolean(effectStyle.boxShadow) ||
        Boolean(effectStyle.filter) ||
        Boolean(effectStyle.backdropFilter);
    const useClipIsolation = hasVisualOverflowEffects;
    const overflowAvailable = metrics.content > metrics.viewport + 1;
    const showScrollbar =
        p.scrollbar.enabled &&
        p.scrollbar.visibility !== "hidden" &&
        (p.scrollbar.visibility === "always" || overflowAvailable);
    const reserveScrollbar = showScrollbar ? scrollbarThickness + p.scrollbar.contentInset : 0;
    const reserveRight = !horizontalScrollbar && p.scrollbar.side === "right" ? reserveScrollbar : 0;
    const reserveLeft = !horizontalScrollbar && p.scrollbar.side === "left" ? reserveScrollbar : 0;
    const reserveTop = horizontalScrollbar && p.scrollbar.side === "top" ? reserveScrollbar : 0;
    const reserveBottom = horizontalScrollbar && p.scrollbar.side === "bottom" ? reserveScrollbar : 0;

    const hostStyle: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        position: "relative",
        overflow: useClipIsolation ? "visible" : "hidden",
        ...effectStyle,
    };

    // Which way the items actually run on screen, and which way the box therefore scrolls.
    // `repeatDirection` names a flex axis rather than a screen axis, and a wrap moves the growing
    // axis across it, so everything physical below reads the resolved answer instead.
    const viewportStyle: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        ...verticalTypographyCss({ writingMode: p.writingMode, textOrientation: "mixed" }),
        overflowX: overflowIsHorizontal ? "auto" : "hidden",
        overflowY: overflowIsHorizontal ? "hidden" : "auto",
        scrollbarWidth: "none",
        paddingTop: p.contentPaddingTop + reserveTop,
        paddingRight: p.contentPaddingRight + reserveRight,
        paddingBottom: p.contentPaddingBottom + reserveBottom,
        paddingLeft: p.contentPaddingLeft + reserveLeft,
    };

    const flexHost = repeatLayout.flexHostStyle;

    const innerDir = p.templateDirection === "horizontal" ? "row" : "column";
    const listItemContentAlignment = resolveListItemContentAlignmentStyle(
        !horizontalScrollbar &&
            p.scrollbar.enabled &&
            p.scrollbar.visibility !== "hidden" &&
            p.scrollbar.side === "left",
        p.templateDirection,
    );
    const blueprintRuntime = hostAdapter.blueprintRuntime;
    const isRuntime = Boolean(blueprintRuntime);
    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport || !runtimeScrollRequest) {
            return;
        }
        if (runtimeScrollRequest.kind === "top") {
            viewport.scrollTop = 0;
            viewport.scrollLeft = 0;
            return;
        }
        if (runtimeScrollRequest.kind === "bottom") {
            viewport.scrollTop = viewport.scrollHeight;
            viewport.scrollLeft = viewport.scrollWidth;
            return;
        }
        const target = viewport.querySelector<HTMLElement>(
            `[data-ui-list-item-index="${runtimeScrollRequest.index}"]`,
        );
        target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [runtimeScrollRequest?.version]);
    const dispatchListItemEvent = useCallback(
        (eventName: "itemClick" | "itemHover" | "selectionChanged", scope: UIListItemScope, extra?: Record<string, unknown>) => {
            if (!blueprintRuntime) {
                return;
            }
            void dispatchEvent(
                eventName,
                {
                    ...listItemEventPayload(scope),
                    ...extra,
                },
                // The row is carried, not only described: a handler answering a click on a row is
                // asking about that row, so Get Field resolves there exactly as it does while
                // the row is being drawn. Without it the only way to read the row that was clicked
                // was to pull the item off the payload and index into it by hand.
                { listItemScope: scope, instanceKey: buildUIListItemInstanceKey(outerInstanceKey, element.id, scope.key) },
            );
        },
        [blueprintRuntime, dispatchEvent, element.id, outerInstanceKey],
    );
    const handleListItemClick = useCallback(
        (scope: UIListItemScope) => {
            dispatchListItemEvent("itemClick", scope);
            const previousIndex = selectedIndexRef.current;
            if (previousIndex === scope.index) {
                return;
            }
            selectedIndexRef.current = scope.index;
            widgetRuntimeStore?.setListSelectedIndex(runtimeElementKey, scope.index);
            dispatchListItemEvent("selectionChanged", scope, { previousIndex });
        },
        [dispatchListItemEvent, runtimeElementKey, widgetRuntimeStore],
    );
    const handleListItemHover = useCallback(
        (scope: UIListItemScope) => {
            dispatchListItemEvent("itemHover", scope);
        },
        [dispatchListItemEvent],
    );
    /** Whether a press inside a row was a control's in it rather than the row's: see `pressIsAnsweredInRow`. */
    const pressAnsweredInRow = useCallback(
        (event: MouseEvent<HTMLDivElement>): boolean => {
            const answers = blueprintRuntime?.elementAnswersPress;
            return answers
                ? pressIsAnsweredInRow({ target: event.target, row: event.currentTarget, rowRootIds: new Set(itemTemplateIds), answers })
                : false;
        },
        [blueprintRuntime, itemTemplateIds.join("\0")],
    );
    /**
     * The row the keyboard enters this list on: the one it last left, else the selected one, else the
     * first. The list is one stop on Tab however many rows it has - the rest are reached with the
     * arrows - so a menu of four options or a backlog of two hundred lines costs the same one press
     * to pass. In a game with navigation the arrows are navigation's, which moves between rows like
     * any other controls; without it they are the list's. See `listRowKeyboardMove`.
     */
    const [keyboardRowIndex, setKeyboardRowIndex] = useState<number | null>(null);
    const navigationEnabled = useGameNavigationEnabled();
    /** The row that has the focus right now, drawn as focused (`NavigationFocusProvider`). */
    const [focusedRowIndex, setFocusedRowIndex] = useState<number | null>(null);
    const tabStopRowIndex = count > 0
        ? Math.min(count - 1, Math.max(0, keyboardRowIndex ?? (selectedIndex >= 0 && selectedIndex < count ? selectedIndex : 0)))
        : -1;
    const handleListRowKeyDown = useCallback(
        (event: KeyboardEvent<HTMLDivElement>, scope: UIListItemScope) => {
            // A control inside the row - a button, a text field - answers its own keys.
            if (event.target !== event.currentTarget) {
                return;
            }
            if (event.key === "Enter" || event.key === " ") {
                // Prevented even when held, so the game does not read the repeats as its own: the key
                // is this row's for as long as it is down (see `keyInputClaimedByControl`).
                event.preventDefault();
                if (!event.repeat) {
                    handleListItemClick(scope);
                }
                return;
            }
            const next = listRowKeyboardMove(event.key, scope.index, scope.count, !navigationEnabled);
            if (next === null) {
                return;
            }
            event.preventDefault();
            const row = Array.from(event.currentTarget.parentElement?.children ?? [])
                .find(sibling => sibling.getAttribute("data-ui-list-item-index") === String(next));
            if (row instanceof HTMLElement) {
                if (navigationEnabled) {
                    focusNavigationTarget(row);
                } else {
                    row.focus();
                }
            }
        },
        [handleListItemClick, navigationEnabled],
    );
    // Resolved once for the whole list rather than per row: every row gets the same motion, and only
    // the delay differs. `initial={false}` on the presence below is what keeps a list that is simply
    // on screen from replaying its arrival every time an unrelated prop changes.
    const itemMotion = p.itemAnimation && isRuntime
        ? resolvePageAnimationMotion({ settings: p.itemAnimation })
        : null;
    const rowStaggerMs = Math.max(0, (p.itemAnimation?.childStaggerSeconds ?? 0) * 1000);
    const listBody = shownItems.map((item, i) => {
        const key = rowKeys[i]!;
        const instanceKey = buildUIListItemInstanceKey(outerInstanceKey, element.id, key);
        // On the canvas nothing is selected: `selectedIndex` defaults to a row, and drawing the
        // template in its selected state would show the author a row most rows will never look like.
        const selected = isRuntime && i === selectedIndex;
        const scope: UIListItemScope = { item, index: i, count, key, struct: itemStruct, selected };
        const rowStyle: CSSProperties = {
            display: "flex",
            flexDirection: innerDir,
            gap: p.templateGap,
            flexShrink: 0,
            pointerEvents: isRuntime || i === 0 ? "auto" : "none",
            ...listItemContentAlignment,
        };
        const rowProps = {
            "data-ui-list-item-key": key,
            "data-ui-list-item-index": i,
            style: rowStyle,
            onClick: isRuntime
                ? (event: MouseEvent<HTMLDivElement>) => {
                      if (!pressAnsweredInRow(event)) {
                          handleListItemClick(scope);
                      }
                  }
                : undefined,
            onPointerEnter: isRuntime ? () => handleListItemHover(scope) : undefined,
            // In a running game a row is a control the keyboard reaches, as a button is: Enter and
            // Space raise Item Click exactly as a click does. On the canvas it is only a drawing.
            tabIndex: isRuntime ? (i === tabStopRowIndex ? 0 : -1) : undefined,
            // The row holding the focus is drawn the way the pointer resting on it would draw it,
            // and says so the way the pointer does - Item Hover - so a hover look a graph paints
            // follows the D-pad too.
            onFocus: isRuntime
                ? (event: FocusEvent<HTMLDivElement>) => {
                      if (event.target === event.currentTarget) {
                          setKeyboardRowIndex(i);
                          setFocusedRowIndex(i);
                          handleListItemHover(scope);
                      }
                  }
                : undefined,
            onBlur: isRuntime
                ? (event: FocusEvent<HTMLDivElement>) => {
                      if (event.target === event.currentTarget) {
                          setFocusedRowIndex(current => (current === i ? null : current));
                      }
                  }
                : undefined,
            onKeyDown: isRuntime ? (event: KeyboardEvent<HTMLDivElement>) => handleListRowKeyDown(event, scope) : undefined,
        };
        const rowChildren = (
            <>
                <ListItemRenderEvent runtime={blueprintRuntime} dispatchEvent={dispatchEvent} scope={scope} instanceKey={instanceKey} />
                <ListItemRefreshEvent
                    runtime={blueprintRuntime}
                    dispatchEvent={dispatchEvent}
                    elementIds={itemTemplateDescendantIds}
                    scope={scope}
                    instanceKey={instanceKey}
                />
                <WidgetRuntimeInstanceProvider instance={{ key: instanceKey, selected }}>
                    <NavigationFocusProvider focused={isRuntime && i === focusedRowIndex}>
                        {renderChildren?.({
                            childrenIds: itemTemplateIds,
                            listItemScope: scope,
                            instanceKey,
                        })}
                    </NavigationFocusProvider>
                </WidgetRuntimeInstanceProvider>
            </>
        );
        if (!itemMotion) {
            return (
                <div key={`${element.id}__list__${key}`} {...rowProps}>
                    {rowChildren}
                </div>
            );
        }
        // Staggered by position, so a menu of five arrives one after another. The exit delay runs the
        // other way round on purpose: the row nearest the end leaves first, which reads as the list
        // rolling back up rather than unravelling from the top.
        const staggered = resolvePageAnimationMotion({
            settings: p.itemAnimation,
            delays: { enterMs: i * rowStaggerMs, exitMs: (count - 1 - i) * rowStaggerMs },
        });
        return (
            <motion.div
                key={`${element.id}__list__${key}`}
                {...rowProps}
                initial={staggered.initial}
                animate={staggered.animate}
                exit={staggered.exit}
            >
                {rowChildren}
            </motion.div>
        );
    });

    const scrollRange = Math.max(1, metrics.content - metrics.viewport);
    const trackViewportLength = horizontalScrollbar ? viewportRef.current?.clientWidth : viewportRef.current?.clientHeight;
    const fallbackTrackLength = Math.max(1, (trackViewportLength || metrics.viewport) - p.scrollbar.contentInset * 2);
    const fallbackThumbLength = Math.max(
        minThumbLength,
        Math.min(fallbackTrackLength, (metrics.viewport / Math.max(metrics.content, metrics.viewport)) * fallbackTrackLength),
    );
    const fallbackThumbTravel = Math.max(1, fallbackTrackLength - fallbackThumbLength);
    const fallbackThumbOffset = overflowAvailable ? (metrics.offset / scrollRange) * fallbackThumbTravel : 0;
    const authoredThumbLength = scrollbarThumbElement ? axisSize(scrollbarThumbElement.layout, horizontalScrollbar) : fallbackThumbLength;
    const authoredThumbTravel = scrollbarTrackElement
        ? Math.max(1, axisSize(scrollbarTrackElement.layout, horizontalScrollbar) - authoredThumbLength)
        : fallbackThumbTravel;

    const scrollToRatio = useCallback(
        (clientPosition: number, trackRect: DOMRect, thumbLength: number, thumbTravel: number) => {
            const viewport = viewportRef.current;
            if (!viewport) {
                return;
            }
            const trackStart = horizontalScrollbar ? trackRect.left : trackRect.top;
            // trackRect is measured in screen px while the thumb metrics are in
            // design px; the stage renders through transform: scale(), so the
            // pointer offset must be folded back into design px or the ratio
            // skews by the render scale.
            const trackScreenLength = horizontalScrollbar ? trackRect.width : trackRect.height;
            const screenToDesign = trackScreenLength > 0 ? (thumbLength + thumbTravel) / trackScreenLength : 1;
            const position = (clientPosition - trackStart) * screenToDesign - thumbLength / 2;
            const ratio = Math.max(0, Math.min(1, position / Math.max(1, thumbTravel)));
            const nextOffset = ratio * scrollRange;
            if (overflowIsHorizontal) {
                viewport.scrollLeft = nextOffset;
            } else {
                viewport.scrollTop = nextOffset;
            }
        },
        [horizontalScrollbar, overflowIsHorizontal, scrollRange],
    );

    const startThumbDrag = useCallback(
        (event: PointerEvent<Element>, thumbTravel: number, trackRect: DOMRect | null, trackDesignLength: number) => {
            event.preventDefault();
            event.stopPropagation();
            const viewport = viewportRef.current;
            if (!viewport) {
                return;
            }
            dragDisposeRef.current?.();
            // The window this list is drawn in: a detached editor's canvas is a second document,
            // and its pointer events never reach this realm's `window`.
            const view = event.currentTarget.ownerDocument.defaultView ?? window;
            const startPointer = horizontalScrollbar ? event.clientX : event.clientY;
            const startOffset = overflowIsHorizontal ? viewport.scrollLeft : viewport.scrollTop;
            // Pointer deltas arrive in screen px while thumbTravel is design px;
            // fold them back through the rendered track length so dragging stays
            // 1:1 under a scaled stage (captured once per drag — resizing while
            // dragging is not worth re-measuring every move).
            const trackScreenLength = trackRect ? (horizontalScrollbar ? trackRect.width : trackRect.height) : 0;
            const screenToDesign = trackScreenLength > 0 ? trackDesignLength / trackScreenLength : 1;
            const onMove = (moveEvent: globalThis.PointerEvent) => {
                moveEvent.preventDefault();
                const pointer = horizontalScrollbar ? moveEvent.clientX : moveEvent.clientY;
                const delta = (pointer - startPointer) * screenToDesign;
                const ratioDelta = delta / Math.max(1, thumbTravel);
                const nextOffset = startOffset + ratioDelta * scrollRange;
                if (overflowIsHorizontal) {
                    viewport.scrollLeft = nextOffset;
                } else {
                    viewport.scrollTop = nextOffset;
                }
            };
            const onUp = () => {
                view.removeEventListener("pointermove", onMove);
                view.removeEventListener("pointerup", onUp);
                view.removeEventListener("pointercancel", onUp);
                if (dragDisposeRef.current === onUp) {
                    dragDisposeRef.current = null;
                }
            };
            dragDisposeRef.current = onUp;
            view.addEventListener("pointermove", onMove, { passive: false });
            view.addEventListener("pointerup", onUp, { once: true });
            view.addEventListener("pointercancel", onUp, { once: true });
        },
        [horizontalScrollbar, overflowIsHorizontal, scrollRange],
    );

    const handleFallbackThumbPointerDown = useCallback(
        (event: PointerEvent<HTMLDivElement>) => {
            const track = event.currentTarget.parentElement;
            if (!track) {
                return;
            }
            startThumbDrag(
                event,
                fallbackThumbTravel,
                track.getBoundingClientRect(),
                fallbackThumbLength + fallbackThumbTravel,
            );
        },
        [fallbackThumbLength, fallbackThumbTravel, startThumbDrag],
    );

    const handleAuthoredScrollbarPointerDown = useCallback(
        (event: PointerEvent<HTMLDivElement>) => {
            if (!scrollbarTrackElement || !scrollbarThumbElement || event.button !== 0) {
                return;
            }
            const targetId = closestUiElementIdInSet(
                event.target,
                new Set([scrollbarTrackElement.id, scrollbarThumbElement.id]),
            );
            if (!targetId) {
                return;
            }
            const trackNode = findRenderedUiElement(listHostRef.current, scrollbarTrackElement.id);
            if (!trackNode) {
                return;
            }
            const trackRect = trackNode.getBoundingClientRect();
            if (targetId === scrollbarThumbElement.id) {
                startThumbDrag(event, authoredThumbTravel, trackRect, authoredThumbLength + authoredThumbTravel);
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            scrollToRatio(
                horizontalScrollbar ? event.clientX : event.clientY,
                trackRect,
                authoredThumbLength,
                authoredThumbTravel,
            );
        },
        [
            authoredThumbLength,
            authoredThumbTravel,
            horizontalScrollbar,
            scrollToRatio,
            scrollbarThumbElement,
            scrollbarTrackElement,
            startThumbDrag,
        ],
    );

    const handleContentDragPointerDown = useCallback(
        (event: PointerEvent<HTMLDivElement>) => {
            if (!p.dragContentScroll || event.button !== 0) {
                return;
            }
            const scrollbarIds = new Set(
                [scrollbarTrackElement?.id, scrollbarThumbElement?.id].filter((id): id is string => Boolean(id)),
            );
            if (closestUiElementIdInSet(event.target, scrollbarIds)) {
                return;
            }
            const viewport = viewportRef.current;
            if (!viewport) {
                return;
            }

            const useHorizontal = overflowIsHorizontal;
            const scrollable = useHorizontal
                ? viewport.scrollWidth > viewport.clientWidth + 1
                : viewport.scrollHeight > viewport.clientHeight + 1;
            if (!scrollable) {
                return;
            }
            dragDisposeRef.current?.();

            const startX = event.clientX;
            const startY = event.clientY;
            const startScrollLeft = viewport.scrollLeft;
            const startScrollTop = viewport.scrollTop;
            // The document this list is drawn in, and the window its pointer events belong to.
            const view = event.currentTarget.ownerDocument.defaultView ?? window;
            const bodyStyle = (event.currentTarget.ownerDocument ?? globalThis.document).body.style;
            const originalUserSelect = bodyStyle.userSelect;
            const originalCursor = bodyStyle.cursor;
            let dragging = false;

            event.stopPropagation();

            const onMove = (moveEvent: globalThis.PointerEvent) => {
                const dx = moveEvent.clientX - startX;
                const dy = moveEvent.clientY - startY;
                if (!dragging && Math.hypot(dx, dy) < 3) {
                    return;
                }
                if (!dragging) {
                    dragging = true;
                    suppressContentClickRef.current = true;
                    bodyStyle.userSelect = "none";
                    bodyStyle.cursor = "grabbing";
                }
                moveEvent.preventDefault();
                if (useHorizontal) {
                    viewport.scrollLeft = startScrollLeft - dx;
                } else {
                    viewport.scrollTop = startScrollTop - dy;
                }
            };

            const cleanup = () => {
                view.removeEventListener("pointermove", onMove);
                view.removeEventListener("pointerup", cleanup);
                view.removeEventListener("pointercancel", cleanup);
                if (dragging) {
                    bodyStyle.userSelect = originalUserSelect;
                    bodyStyle.cursor = originalCursor;
                }
                if (dragDisposeRef.current === cleanup) {
                    dragDisposeRef.current = null;
                }
            };

            dragDisposeRef.current = cleanup;
            view.addEventListener("pointermove", onMove, { passive: false });
            view.addEventListener("pointerup", cleanup, { once: true });
            view.addEventListener("pointercancel", cleanup, { once: true });
        },
        [
            p.dragContentScroll,
            overflowIsHorizontal,
            scrollbarThumbElement?.id,
            scrollbarTrackElement?.id,
        ],
    );

    const handleContentDragClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
        if (!suppressContentClickRef.current) {
            return;
        }
        suppressContentClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
    }, []);

    const trackPlacement: CSSProperties = horizontalScrollbar
        ? {
              left: p.scrollbar.contentInset,
              right: p.scrollbar.contentInset,
              height: scrollbarThickness,
              [p.scrollbar.side]: p.scrollbar.contentInset,
          }
        : {
              top: p.scrollbar.contentInset,
              bottom: p.scrollbar.contentInset,
              width: scrollbarThickness,
              [p.scrollbar.side]: p.scrollbar.contentInset,
          };

    const thumbPlacement: CSSProperties = horizontalScrollbar
        ? {
              left: fallbackThumbOffset,
              top: 0,
              width: fallbackThumbLength,
              height: "100%",
          }
        : {
              top: fallbackThumbOffset,
              left: 0,
              width: "100%",
              height: fallbackThumbLength,
          };

    const fakeTrack: UIElement = {
        id: `${element.id}:scrollbarTrack`,
        type: "nl.container",
        parentId: element.id,
        childrenIds: [],
        layout: { x: 0, y: 0, width: 1, height: 1, visible: true, opacity: 1 },
        props: {},
    };
    const fakeThumb: UIElement = {
        ...fakeTrack,
        id: `${element.id}:scrollbarThumb`,
    };

    const renderPart = (part: "track" | "thumb", style: UIListScrollbarPartStyle) => {
        const partElement = part === "track" ? fakeTrack : fakeThumb;
        return (
            <RectangleChromeRenderer
                {...props}
                element={partElement}
                children={null}
                rectangleLike={styleToRectangleLike(style)}
                clipContent={true}
            />
        );
    };

    // Drawn once per list, in the list's own drawing - not per row, and not under a key of their own,
    // which would name a drawing no graph addressing the scrollbar could name back.
    const hasAuthoredScrollbar = Boolean(scrollbarTrackElement && scrollbarThumbElement && renderChildren);
    const authoredScrollbar =
        showScrollbar && hasAuthoredScrollbar && scrollbarTrackElement && scrollbarThumbElement && renderChildren ? (
            <>
                {renderChildren({
                    childrenIds: [scrollbarTrackElement.id],
                })}
                {renderChildren({
                    childrenIds: [scrollbarThumbElement.id],
                    elementOverrides: {
                        [scrollbarThumbElement.id]: {
                            ...scrollbarThumbElement,
                            layout: resolveAuthoredThumbLayout(
                                scrollbarTrackElement,
                                scrollbarThumbElement,
                                horizontalScrollbar,
                                metrics,
                            ),
                            style: {
                                ...(scrollbarThumbElement.style ?? {}),
                                cursor: horizontalScrollbar ? "ew-resize" : "ns-resize",
                            },
                        },
                    },
                })}
            </>
        ) : null;

    const fallbackScrollbar = showScrollbar && !hasAuthoredScrollbar ? (
        <div
            data-ui-list-scrollbar-part="track"
            style={{
                position: "absolute",
                boxSizing: "border-box",
                ...trackPlacement,
            }}
            onPointerDown={event => {
                if (event.target !== event.currentTarget) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                scrollToRatio(
                    horizontalScrollbar ? event.clientX : event.clientY,
                    event.currentTarget.getBoundingClientRect(),
                    fallbackThumbLength,
                    fallbackThumbTravel,
                );
            }}
        >
            {renderPart("track", p.scrollbar.trackStyle)}
            <div
                data-ui-list-scrollbar-part="thumb"
                style={{
                    position: "absolute",
                    boxSizing: "border-box",
                    cursor: horizontalScrollbar ? "ew-resize" : "ns-resize",
                    ...thumbPlacement,
                }}
                onPointerDown={handleFallbackThumbPointerDown}
            >
                {renderPart("thumb", p.scrollbar.thumbStyle)}
            </div>
        </div>
    ) : null;

    const body = (
        <>
            <style>{`[data-ui-element-id="${element.id}"] [data-ui-list-viewport]::-webkit-scrollbar { display: none; }`}</style>
            <div
                ref={viewportRef}
                data-ui-list-viewport="true"
                style={viewportStyle}
                onPointerDown={handleContentDragPointerDown}
                onClickCapture={handleContentDragClickCapture}
            >
                <div style={flexHost}>
                    {itemMotion ? (
                        // `initial={false}` so the rows a list is already showing do not replay their
                        // arrival on an unrelated re-render; a row added later still animates in,
                        // because it was not there when the presence first mounted.
                        <AnimatePresence initial={false}>{listBody}</AnimatePresence>
                    ) : (
                        listBody
                    )}
                </div>
            </div>
            {authoredScrollbar}
            {fallbackScrollbar}
        </>
    );

    if (useClipIsolation) {
        return (
            <div style={hostStyle}>
                <div
                    ref={listHostRef}
                    style={{
                        position: "relative",
                        width: "100%",
                        height: "100%",
                        overflow: "hidden",
                        borderRadius: "inherit",
                    }}
                    onPointerDown={handleAuthoredScrollbarPointerDown}
                >
                    {body}
                </div>
            </div>
        );
    }

    return (
        <div ref={listHostRef} style={hostStyle} onPointerDown={handleAuthoredScrollbarPointerDown}>
            {body}
        </div>
    );
}
