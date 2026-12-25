import { useCallback, useEffect, useRef, startTransition } from "react";
import type {
    OnDrag,
    OnDragEnd,
    OnDragGroup,
    OnDragGroupEnd,
    OnDragGroupStart,
    OnDragStart,
    OnResize,
    OnResizeEnd,
    OnResizeGroup,
    OnResizeGroupEnd,
    OnResizeGroupStart,
    OnResizeStart,
    OnRotate,
    OnRotateEnd,
    OnRotateGroup,
    OnRotateGroupEnd,
    OnRotateGroupStart,
    OnRotateStart,
} from "react-moveable";
import {
    ensureNormalizedLayout,
    computeResizeAxes,
    computeResizeAxis1D,
    computeResizeTranslate,
    buildTransform,
    applyFinalTransform,
    isHTMLElement,
} from "./utils";
import { createGestureDeadzone, type GestureDeadzone } from "./gestureDeadzone";
import { applyLockedAspectToResizePreview } from "@/lib/ui-editor/layout/aspectRatioLock";
import { hasDynamicAutoLayoutSizing, normalizeUILayoutSizing } from "@/lib/ui-editor/layout/autoLayout";
import { isUIElementFlowLayoutChild, type UIDocument, type UILayout } from "@shared/types/ui-editor/document";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import {
    commitStateAwareLayoutPatches,
    currentStateOffset,
} from "@/lib/ui-editor/widget-modules/shared/appearance/stateGeometry";
import {
    collectSnapGuideLines,
    splitSnapLinesToAxes,
    snapTranslateAxisAlignedRect,
    surfaceThresholdFromViewportPx,
    DEFAULT_SNAP_THRESHOLD_PX,
    unionAxisAlignedRects,
} from "@/lib/ui-editor/snapping";
import { getSurfaceAxisAlignedBoundsForLayout, getSurfaceTopLeftForLayout } from "@/lib/ui-editor/snapping/surfaceRect";
import { snapResizeLayoutInSurface } from "@/lib/ui-editor/snapping/resizeSnap";
import { resolveGridTranslate } from "@/lib/ui-editor/snapping/gridSnap";
import type { ActiveSnapGuides, SnapGuideLine, SmartSnapDetailSettings } from "@/lib/ui-editor/snapping/types";

type ResizeCacheEntry = {
    width?: number;
    height?: number;
    x?: number;
    y?: number;
};

type ResizeStartEntry = {
    clientX: number;
    clientY: number;
    layout: UILayout;
    direction: number[];
    /** Signed axis extents at delta=0; stabilizes locked aspect scale at drag start for all handles. */
    aspectInitialSx: number;
    aspectInitialSy: number;
};

/** Inline styles a dynamic-size element had before a resize preview borrowed its size controls. */
type ResizeOriginalStyle = {
    width: string;
    height: string;
    flexGrow: string;
    flexShrink: string;
    flexBasis: string;
    alignSelf: string;
    minWidth: string;
    minHeight: string;
};

function restoreResizeStyle(target: HTMLElement, style: ResizeOriginalStyle): void {
    target.style.width = style.width;
    target.style.height = style.height;
    target.style.flexGrow = style.flexGrow;
    target.style.flexShrink = style.flexShrink;
    target.style.flexBasis = style.flexBasis;
    target.style.alignSelf = style.alignSelf;
    target.style.minWidth = style.minWidth;
    target.style.minHeight = style.minHeight;
}

function setImagePreviewFlipVars(target: HTMLElement, flipX: number, flipY: number) {
    target.style.setProperty("--nl-image-drag-flip-x", String(flipX));
    target.style.setProperty("--nl-image-drag-flip-y", String(flipY));
}

function clearImagePreviewFlipVars(target: HTMLElement) {
    target.style.removeProperty("--nl-image-drag-flip-x");
    target.style.removeProperty("--nl-image-drag-flip-y");
}

function hasResizeAxisCrossed(initialSignedSize: number | undefined, currentSignedSize: number | undefined) {
    if (initialSignedSize === undefined || currentSignedSize === undefined) {
        return false;
    }
    return initialSignedSize * currentSignedSize < 0;
}

function getResizeFlipBaseline(
    layout: UILayout | undefined,
    startData: ResizeStartEntry | undefined,
    axis: "x" | "y"
) {
    if (!layout) {
        return undefined;
    }
    if (layout.lockAspectRatio) {
        return axis === "x" ? layout.width : layout.height;
    }
    return axis === "x" ? startData?.aspectInitialSx : startData?.aspectInitialSy;
}

function isCurrentFlowLayoutChild(documentService: UIDocumentService, elementId: string): boolean {
    const document = documentService.getDocument();
    const element = document.elements[elementId];
    return element != null && isUIElementFlowLayoutChild(document, element);
}

function coerceTranslate(value: readonly number[] | undefined): [number, number] {
    const x = Number(value?.[0] ?? 0);
    const y = Number(value?.[1] ?? 0);
    return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
}

export function resolveGroupDragTranslate(
    groupBeforeTranslate: readonly number[] | undefined,
    childBeforeTranslate: readonly number[] | undefined,
): [number, number] {
    return childBeforeTranslate ? coerceTranslate(childBeforeTranslate) : coerceTranslate(groupBeforeTranslate);
}

/** Optional smart snap for UI Surface (guides + snapping during drag/resize). */
export type SmartSnapContext = {
    surfaceId: string;
    designSize: { width: number; height: number };
    isEnabled: () => boolean;
    /** When true (Cmd/Ctrl held), snapping is skipped for this gesture. */
    isSuspended: () => boolean;
    setGuides: (guides: ActiveSnapGuides | null) => void;
    /** Elements excluded from snap targets (typically the current selection). */
    getExcludedElementIds: () => ReadonlySet<string>;
    /** Per-category snap lines when smart snap is enabled. */
    getDetailSettings: () => SmartSnapDetailSettings;
    /** The project's grid spacing while grid snapping is on, otherwise `null` (`gridSnap.ts`). */
    getGridSpacing: () => number | null;
};

/**
 * The surface-space top-left of a moving selection: the union of its elements' layout boxes at the
 * tentative translation, rotation ignored - the corner the grid snap puts on a grid point, and the
 * same box the align commands and the snap-to-grid key read (`getElementSurfaceAlignRect`).
 */
export function movingSelectionTopLeft(
    document: UIDocument,
    moving: readonly { elementId: string; layout: UILayout; tx: number; ty: number }[],
): { x: number; y: number } | null {
    let x = Infinity;
    let y = Infinity;
    for (const entry of moving) {
        const topLeft = getSurfaceTopLeftForLayout(document, entry.elementId, {
            ...entry.layout,
            x: entry.layout.x + entry.tx,
            y: entry.layout.y + entry.ty,
        });
        x = Math.min(x, topLeft.x);
        y = Math.min(y, topLeft.y);
    }
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * The guide snap's translation for one move event, with the grid filling in any axis no guide
 * caught (`resolveGridTranslate`). Without grid snapping it is the guide snap unchanged.
 */
export function resolveMoveSnapTranslate(
    guides: { dx: number; dy: number; activeGuides: ActiveSnapGuides },
    gridSpacing: number | null,
    topLeft: { x: number; y: number } | null,
): { dx: number; dy: number } {
    if (gridSpacing == null || topLeft == null) {
        return { dx: guides.dx, dy: guides.dy };
    }
    return resolveGridTranslate({
        topLeft,
        spacing: gridSpacing,
        guideDx: guides.activeGuides.vertical.length > 0 ? guides.dx : null,
        guideDy: guides.activeGuides.horizontal.length > 0 ? guides.dy : null,
    });
}

type MoveableHandlersConfig = {
    documentService: UIDocumentService;
    selectionIds: string[];
    selectedTargets: HTMLElement[];
    isGroupSelection: boolean;
    viewportScale: number;
    scheduleMoveableRectUpdate: () => void;
    beginTransform: () => void;
    endTransform: () => void;
    smartSnap?: SmartSnapContext;
    /**
     * Places copies of the dragged elements where an Alt-drag dropped them, leaving the originals
     * where they were (`positions` keyed by the original's id). Absent, Alt does nothing to a drag.
     */
    duplicateOnDrop?: (positions: Record<string, { x: number; y: number }>) => boolean;
};

/**
 * Shift while moving keeps the move on one axis, the one the pointer has travelled further along.
 * Read from each move's own event, so Shift can be pressed or let go mid-drag.
 */
export function constrainDragToAxis(translateX: number, translateY: number, constrain: boolean): [number, number] {
    if (!constrain) {
        return [translateX, translateY];
    }
    return Math.abs(translateX) >= Math.abs(translateY) ? [translateX, 0] : [0, translateY];
}

/** The step Shift turns a rotation in. */
const ROTATION_SNAP_DEGREES = 15;

/**
 * A canvas gesture commits whole design pixels, as a design tool does. A drag at 33% zoom used to
 * leave `x: 103.03, w: 248.48` behind: values no one typed and every neighbour then has to match.
 */
function wholePixel(value: number): number {
    return Math.round(value);
}

/** Whether a gesture's input event has a modifier down (Moveable hands the native event through). */
function inputHas(event: { inputEvent?: unknown }, key: "shiftKey" | "altKey"): boolean {
    const input = event.inputEvent as Partial<Record<"shiftKey" | "altKey", boolean>> | null | undefined;
    return Boolean(input?.[key]);
}

export type MoveableHandlers = {
    handleDragStart: (e: OnDragStart) => void;
    handleDrag: (e: OnDrag) => void;
    handleDragEnd: (e: OnDragEnd) => void;
    handleDragGroupStart: (e: OnDragGroupStart) => void;
    handleDragGroup: (e: OnDragGroup) => void;
    handleDragGroupEnd: (e: OnDragGroupEnd) => void;
    handleResizeStart: (e: OnResizeStart) => void;
    handleResize: (e: OnResize) => void;
    handleResizeEnd: (e: OnResizeEnd) => void;
    handleResizeGroupStart: (e: OnResizeGroupStart) => void;
    handleResizeGroup: (e: OnResizeGroup) => void;
    handleResizeGroupEnd: (e: OnResizeGroupEnd) => void;
    handleRotateStart: (e: OnRotateStart) => void;
    handleRotate: (e: OnRotate) => void;
    handleRotateEnd: (e: OnRotateEnd) => void;
    handleRotateGroupStart: (e: OnRotateGroupStart) => void;
    handleRotateGroup: (e: OnRotateGroup) => void;
    handleRotateGroupEnd: (e: OnRotateGroupEnd) => void;
};

export function useMoveableHandlers({
    documentService,
    selectionIds,
    selectedTargets,
    isGroupSelection,
    viewportScale,
    scheduleMoveableRectUpdate,
    beginTransform,
    endTransform,
    smartSnap,
    duplicateOnDrop,
}: MoveableHandlersConfig): MoveableHandlers {
    const layoutCache = useRef<Map<string, UILayout>>(new Map());
    const dragDeltaCache = useRef<Map<string, [number, number]>>(new Map());
    const resizeCache = useRef<Map<string, ResizeCacheEntry>>(new Map());
    const resizeStartCache = useRef<Map<string, ResizeStartEntry>>(new Map());
    const resizeOriginalStyleCache = useRef<Map<string, ResizeOriginalStyle>>(new Map());
    const rotateCache = useRef<Map<string, number>>(new Map());
    const snapLinesCacheRef = useRef<SnapGuideLine[]>([]);
    // Moveable runs one able at a time, so drag, resize and rotate can share a single deadzone.
    const gestureDeadzone = useRef<GestureDeadzone>(createGestureDeadzone());
    /**
     * What stays behind while an Alt-drag carries a copy away: a still picture of each dragged
     * element at its starting place, so the author sees the original stay put as they drag. Only a
     * picture - no element id, no selectable class, no pointer - and gone when the drag ends.
     */
    const duplicateGhosts = useRef<HTMLElement[]>([]);
    const syncDuplicateGhosts = useCallback(
        (show: boolean) => {
            if (!show) {
                duplicateGhosts.current.forEach(ghost => ghost.remove());
                duplicateGhosts.current = [];
                return;
            }
            if (duplicateGhosts.current.length > 0) {
                return;
            }
            duplicateGhosts.current = selectedTargets.flatMap(target => {
                const elementId = target.dataset.uiElementId;
                const parent = target.parentNode;
                if (!elementId || !parent) {
                    return [];
                }
                const ghost = target.cloneNode(true) as HTMLElement;
                for (const node of [ghost, ...Array.from(ghost.querySelectorAll<HTMLElement>("[data-ui-element-id], .ui-editor-node"))]) {
                    node.removeAttribute("data-ui-element-id");
                    node.classList.remove("ui-editor-node");
                }
                ghost.style.transform = buildTransform(0, 0, layoutCache.current.get(elementId)?.rotation);
                ghost.style.outline = "";
                ghost.style.pointerEvents = "none";
                ghost.setAttribute("aria-hidden", "true");
                ghost.inert = true;
                parent.insertBefore(ghost, target);
                return [ghost];
            });
        },
        [selectedTargets],
    );
    useEffect(() => () => syncDuplicateGhosts(false), [syncDuplicateGhosts]);

    const performanceHintCache = useRef<
        Map<HTMLElement, { willChange: string; backfaceVisibility: string; transformOrigin: string }>
    >(new Map());

    const applyPerformanceHints = useCallback(() => {
        selectedTargets.forEach(target => {
            if (!performanceHintCache.current.has(target)) {
                performanceHintCache.current.set(target, {
                    willChange: target.style.willChange,
                    backfaceVisibility: target.style.backfaceVisibility,
                    transformOrigin: target.style.transformOrigin,
                });
            }
            target.style.willChange = "transform,left,top,width,height";
            target.style.backfaceVisibility = "hidden";
            if (!target.style.transformOrigin) {
                target.style.transformOrigin = "center center";
            }
        });
    }, [selectedTargets]);

    const clearPerformanceHints = useCallback(() => {
        performanceHintCache.current.forEach((cached, target) => {
            target.style.willChange = cached.willChange;
            target.style.backfaceVisibility = cached.backfaceVisibility;
            target.style.transformOrigin = cached.transformOrigin;
        });
        performanceHintCache.current.clear();
    }, []);

    const clearSmartSnapGuides = useCallback(() => {
        smartSnap?.setGuides(null);
    }, [smartSnap]);

    const rebuildSmartSnapCandidateLines = useCallback(() => {
        if (!smartSnap?.isEnabled() || smartSnap.isSuspended()) {
            snapLinesCacheRef.current = [];
            return;
        }
        const doc = documentService.getDocument();
        snapLinesCacheRef.current = collectSnapGuideLines(
            doc,
            smartSnap.surfaceId,
            smartSnap.getExcludedElementIds(),
            smartSnap.designSize,
            smartSnap.getDetailSettings(),
        );
    }, [documentService, smartSnap]);

    /**
     * If the gesture began while snap was suspended (e.g. Alt held), the cache was cleared and never rebuilt.
     * Re-fill when snap is active again so snapping works after releasing Alt mid-drag/resize.
     */
    const ensureSmartSnapCandidateLines = useCallback(() => {
        if (!smartSnap?.isEnabled() || smartSnap.isSuspended()) {
            return;
        }
        if (snapLinesCacheRef.current.length > 0) {
            return;
        }
        const doc = documentService.getDocument();
        snapLinesCacheRef.current = collectSnapGuideLines(
            doc,
            smartSnap.surfaceId,
            smartSnap.getExcludedElementIds(),
            smartSnap.designSize,
            smartSnap.getDetailSettings(),
        );
    }, [documentService, smartSnap]);

    const cacheLayoutForElement = useCallback(
        (elementId: string) => {
            if (layoutCache.current.has(elementId)) {
                return layoutCache.current.get(elementId) ?? null;
            }
            const document = documentService.getDocument();
            const element = document.elements[elementId];
            if (!element) {
                return null;
            }
            const normalized = ensureNormalizedLayout(elementId, element.layout, documentService);
            layoutCache.current.set(elementId, normalized);
            return normalized;
        },
        [documentService],
    );

    const ensureSelectionLayoutsCached = useCallback(() => {
        if (selectionIds.length === 0) {
            return;
        }
        selectionIds.forEach(cacheLayoutForElement);
    }, [cacheLayoutForElement, selectionIds]);

    const finalizeDrag = useCallback((duplicate = false) => {
        syncDuplicateGhosts(false);
        const copying = duplicate && duplicateOnDrop != null;
        const patches: Record<string, Partial<UILayout>> = {};
        const copyPositions: Record<string, { x: number; y: number }> = {};
        // A move made while a state is entered is about where the element sits *in that state*, and
        // the state may already be holding it away from where it rests - so the gesture starts from
        // the position on screen, not from the layout, or the offset the state carries is lost.
        const enteredState = UIEditorStateService.getInstance().getEnteredState();
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const initialLayout = layoutCache.current.get(elementId);
            if (!initialLayout) {
                return;
            }
            const [translateX, translateY] = dragDeltaCache.current.get(elementId) ?? [0, 0];
            if (translateX === 0 && translateY === 0) {
                applyFinalTransform(target, initialLayout.rotation);
                layoutCache.current.delete(elementId);
                dragDeltaCache.current.delete(elementId);
                return;
            }
            const stateOffset =
                currentStateOffset(documentService.getDocument(), enteredState, elementId) ?? { x: 0, y: 0 };
            const nextX = wholePixel(initialLayout.x + stateOffset.x + translateX);
            const nextY = wholePixel(initialLayout.y + stateOffset.y + translateY);
            if (copying) {
                // The copy goes where the drag ended; the original goes back to where it was, which
                // is where its DOM still is - the drag only ever moved it by transform.
                copyPositions[elementId] = { x: wholePixel(initialLayout.x + translateX), y: wholePixel(initialLayout.y + translateY) };
            } else {
                patches[elementId] = {
                    x: nextX,
                    y: nextY,
                };
                // Keep the DOM at its final absolute position before React applies
                // the updated layout, so the controller does not flash back for a frame.
                target.style.left = `${nextX}px`;
                target.style.top = `${nextY}px`;
            }
            applyFinalTransform(target, initialLayout.rotation);
            layoutCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
        });
        if (Object.keys(patches).length > 0) {
            startTransition(() => {
                commitStateAwareLayoutPatches(
                    documentService,
                    enteredState,
                    patches,
                    smartSnap?.surfaceId ?? null,
                );
            });
        }
        if (copying && Object.keys(copyPositions).length > 0) {
            duplicateOnDrop(copyPositions);
        }
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, documentService, duplicateOnDrop, selectedTargets, scheduleMoveableRectUpdate, endTransform, smartSnap, syncDuplicateGhosts]);

    const finalizeResize = useCallback(() => {
        const patches: Record<string, Partial<UILayout>> = {};
        const imageFlipPatches: Record<string, Record<string, unknown>> = {};
        const document = documentService.getDocument();
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const cached = resizeCache.current.get(elementId);
            const initialLayout = layoutCache.current.get(elementId);
            const startData = resizeStartCache.current.get(elementId);
            const element = document.elements[elementId];
            const isFlowChild = element != null && isUIElementFlowLayoutChild(document, element);
            const flipBaselineX = getResizeFlipBaseline(initialLayout, startData, "x");
            const flipBaselineY = getResizeFlipBaseline(initialLayout, startData, "y");
            const patch: Partial<UILayout> = {};
            // Whole pixels, and never narrower than one: a handle dragged exactly onto the opposite
            // edge with snapping off committed a box of zero width.
            if (cached?.width !== undefined) {
                patch.width = Math.max(1, wholePixel(Math.abs(cached.width)));
            }
            if (cached?.height !== undefined) {
                patch.height = Math.max(1, wholePixel(Math.abs(cached.height)));
            }
            // Dragging a Hug/Fill edge is how Figma switches that axis to a fixed size. Only the
            // axis whose rendered size actually changed becomes fixed, so resizing a wide Hug frame
            // horizontally leaves its height hugging its contents.
            if (element && initialLayout) {
                if (
                    cached?.width !== undefined
                    && Math.abs(Math.abs(cached.width) - Math.abs(initialLayout.width)) > 0.01
                ) {
                    patch.widthSizing = "fixed";
                }
                if (
                    cached?.height !== undefined
                    && Math.abs(Math.abs(cached.height) - Math.abs(initialLayout.height)) > 0.01
                ) {
                    patch.heightSizing = "fixed";
                }
            }
            if (!isFlowChild && cached?.x !== undefined) {
                patch.x = wholePixel(cached.x);
            } else if (!isFlowChild && initialLayout) {
                patch.x = initialLayout.x;
            }
            if (!isFlowChild && cached?.y !== undefined) {
                patch.y = wholePixel(cached.y);
            } else if (!isFlowChild && initialLayout) {
                patch.y = initialLayout.y;
            }
            const [translateX, translateY] = dragDeltaCache.current.get(elementId) ?? [0, 0];
            if (!isFlowChild && initialLayout && (translateX !== 0 || translateY !== 0)) {
                patch.x = wholePixel(initialLayout.x + translateX);
                patch.y = wholePixel(initialLayout.y + translateY);
            }
            if (Object.keys(patch).length > 0) {
                patches[elementId] = patch;
            }
            if (element?.type === "nl.image" && (cached?.width !== undefined || cached?.height !== undefined)) {
                const raw = (element.props ?? {}) as Record<string, unknown>;
                const nextProps: Record<string, unknown> = {};
                if (hasResizeAxisCrossed(flipBaselineX, cached?.width)) {
                    nextProps.imageFlipX = raw.imageFlipX === true ? false : true;
                }
                if (hasResizeAxisCrossed(flipBaselineY, cached?.height)) {
                    nextProps.imageFlipY = raw.imageFlipY === true ? false : true;
                }
                if (Object.keys(nextProps).length > 0) {
                    imageFlipPatches[elementId] = nextProps;
                }
            }
            const originalStyle = resizeOriginalStyleCache.current.get(elementId);
            resizeOriginalStyleCache.current.delete(elementId);
            layoutCache.current.delete(elementId);
            resizeCache.current.delete(elementId);
            resizeStartCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
            clearImagePreviewFlipVars(target);
            applyFinalTransform(target, initialLayout?.rotation);
            if (originalStyle && isHTMLElement(target)) {
                restoreResizeStyle(target, originalStyle);
            }
            if (patch.width !== undefined || patch.height !== undefined) {
                const finalWidth = patch.width ?? (initialLayout ? Math.abs(initialLayout.width) : 0);
                const finalHeight = patch.height ?? (initialLayout ? Math.abs(initialLayout.height) : 0);
                // A non-resized dynamic axis keeps its browser-managed size until React's updated
                // props arrive; the other axis gets the committed pixel size immediately.
                const widthMode = element ? normalizeUILayoutSizing(element.layout.widthSizing) : "fixed";
                const heightMode = element ? normalizeUILayoutSizing(element.layout.heightSizing) : "fixed";
                if (!originalStyle || widthMode === "fixed" || patch.widthSizing === "fixed") {
                    target.style.width = `${finalWidth}px`;
                }
                if (!originalStyle || heightMode === "fixed" || patch.heightSizing === "fixed") {
                    target.style.height = `${finalHeight}px`;
                }
            } else if (isHTMLElement(target)) {
                target.style.width = "";
                target.style.height = "";
            }
            if (!isFlowChild && patch.x !== undefined) {
                target.style.left = `${patch.x}px`;
            }
            if (!isFlowChild && patch.y !== undefined) {
                target.style.top = `${patch.y}px`;
            }
        });
        if (Object.keys(patches).length > 0 || Object.keys(imageFlipPatches).length > 0) {
            startTransition(() => {
                const applyUpdates = () => {
                    if (Object.keys(patches).length > 0) {
                        documentService.updateElementLayouts(patches);
                    }
                    Object.entries(imageFlipPatches).forEach(([elementId, propsPatch]) => {
                        documentService.updateElementProps(elementId, propsPatch);
                    });
                };
                if (smartSnap?.surfaceId) {
                    documentService.runSurfaceHistoryTransaction(smartSnap.surfaceId, applyUpdates);
                } else {
                    applyUpdates();
                }
            });
        }
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, documentService, selectedTargets, scheduleMoveableRectUpdate, endTransform, smartSnap]);

    const finalizeRotate = useCallback(() => {
        const patches: Record<string, Partial<UILayout>> = {};
        const document = documentService.getDocument();
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const rotation = rotateCache.current.get(elementId);
            const layout = layoutCache.current.get(elementId);
            const [translateX, translateY] = dragDeltaCache.current.get(elementId) ?? [0, 0];
            const element = document.elements[elementId];
            const isFlowChild = element != null && isUIElementFlowLayoutChild(document, element);
            const patch: Partial<UILayout> = {};
            if (rotation !== undefined) {
                patch.rotation = rotation;
            }
            if (!isFlowChild && layout) {
                patch.x = layout.x + translateX;
                patch.y = layout.y + translateY;
            }
            if (Object.keys(patch).length > 0) {
                patches[elementId] = patch;
            }
            layoutCache.current.delete(elementId);
            rotateCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
            applyFinalTransform(target, rotation);
        });
        if (Object.keys(patches).length > 0) {
            startTransition(() => {
                documentService.updateElementLayouts(patches);
            });
        }
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, documentService, selectedTargets, scheduleMoveableRectUpdate, endTransform]);

    const cancelResize = useCallback(() => {
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const layout = layoutCache.current.get(elementId);
            const originalStyle = resizeOriginalStyleCache.current.get(elementId);
            resizeOriginalStyleCache.current.delete(elementId);
            layoutCache.current.delete(elementId);
            resizeCache.current.delete(elementId);
            resizeStartCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
            clearImagePreviewFlipVars(target);
            if (originalStyle && isHTMLElement(target)) {
                restoreResizeStyle(target, originalStyle);
            }
            applyFinalTransform(target, layout?.rotation);
        });
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, endTransform, scheduleMoveableRectUpdate, selectedTargets]);

    const cancelRotate = useCallback(() => {
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const layout = layoutCache.current.get(elementId);
            layoutCache.current.delete(elementId);
            rotateCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
            applyFinalTransform(target, layout?.rotation);
        });
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, endTransform, scheduleMoveableRectUpdate, selectedTargets]);

    /**
     * Escape during a drag, resize or rotate takes it back: the elements return to where they were
     * and nothing is written. The help said so and nothing did it - Escape went to "select parent"
     * while the drag carried on. Moveable keeps reporting the pointer until it comes up; those
     * reports are ignored, and so is the end of the gesture.
     */
    const gestureRef = useRef<"drag" | "resize" | "rotate" | null>(null);
    const cancelledRef = useRef(false);
    /** Called first by every end handler; true when the gesture was cancelled and nothing is left to do. */
    const endGesture = (): boolean => {
        const cancelled = cancelledRef.current;
        gestureRef.current = null;
        cancelledRef.current = false;
        if (cancelled) {
            scheduleMoveableRectUpdate();
        }
        return cancelled;
    };

    const cancelDrag = useCallback(() => {
        syncDuplicateGhosts(false);
        selectedTargets.forEach(target => {
            const elementId = target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const layout = layoutCache.current.get(elementId);
            layoutCache.current.delete(elementId);
            dragDeltaCache.current.delete(elementId);
            applyFinalTransform(target, layout?.rotation);
        });
        clearPerformanceHints();
        clearSmartSnapGuides();
        scheduleMoveableRectUpdate();
        endTransform();
    }, [clearPerformanceHints, clearSmartSnapGuides, endTransform, scheduleMoveableRectUpdate, selectedTargets, syncDuplicateGhosts]);

    useEffect(() => {
        // The window the canvas is in, which is not this module's `window` in a detached editor.
        const view = selectedTargets[0]?.ownerDocument.defaultView ?? window;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || gestureRef.current === null || cancelledRef.current) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            cancelledRef.current = true;
            if (gestureRef.current === "drag") {
                cancelDrag();
            } else if (gestureRef.current === "resize") {
                cancelResize();
            } else {
                cancelRotate();
            }
        };
        view.addEventListener("keydown", onKeyDown, true);
        return () => view.removeEventListener("keydown", onKeyDown, true);
    }, [cancelDrag, cancelResize, cancelRotate, selectedTargets]);

    const handleDragStart = useCallback((e: OnDragStart) => {
        gestureRef.current = "drag";
        cancelledRef.current = false;
        // Before the group guard: the origin has to be recorded whichever variant Moveable emits.
        gestureDeadzone.current.begin(e.clientX, e.clientY);
        if (isGroupSelection) {
            return;
        }
        ensureSelectionLayoutsCached();
        rebuildSmartSnapCandidateLines();
        applyPerformanceHints();
        beginTransform();
    }, [applyPerformanceHints, beginTransform, ensureSelectionLayoutsCached, isGroupSelection, rebuildSmartSnapCandidateLines]);

    const handleDrag = useCallback(
        (e: OnDrag) => {
            if (cancelledRef.current) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            syncDuplicateGhosts(duplicateOnDrop != null && inputHas(e, "altKey"));
            let [translateX, translateY] = constrainDragToAxis(
                e.beforeTranslate[0] ?? 0,
                e.beforeTranslate[1] ?? 0,
                inputHas(e, "shiftKey"),
            );
            if (smartSnap?.isEnabled() && !smartSnap.isSuspended()) {
                ensureSmartSnapCandidateLines();
                const doc = documentService.getDocument();
                const rects = selectedTargets
                    .map(target => {
                        const elementId = target.dataset.uiElementId;
                        if (!elementId) {
                            return null;
                        }
                        const layout0 = layoutCache.current.get(elementId);
                        if (!layout0) {
                            return null;
                        }
                        return getSurfaceAxisAlignedBoundsForLayout(doc, elementId, {
                            ...layout0,
                            x: layout0.x + translateX,
                            y: layout0.y + translateY,
                        });
                    })
                    .filter((r): r is NonNullable<typeof r> => r != null);
                const union = unionAxisAlignedRects(rects);
                if (union) {
                    const { vertical, horizontal } = splitSnapLinesToAxes(snapLinesCacheRef.current);
                    const th = surfaceThresholdFromViewportPx(viewportScale, DEFAULT_SNAP_THRESHOLD_PX);
                    const snapped = snapTranslateAxisAlignedRect({
                        rect: union,
                        verticalLines: vertical,
                        horizontalLines: horizontal,
                        thresholdSurface: th,
                        surfaceId: smartSnap.surfaceId,
                    });
                    const gridSpacing = smartSnap.getGridSpacing();
                    const { dx, dy } = resolveMoveSnapTranslate(
                        snapped,
                        gridSpacing,
                        gridSpacing == null
                            ? null
                            : movingSelectionTopLeft(
                                  doc,
                                  selectedTargets.flatMap(target => {
                                      const elementId = target.dataset.uiElementId;
                                      const layout = elementId ? layoutCache.current.get(elementId) : undefined;
                                      return elementId && layout ? [{ elementId, layout, tx: translateX, ty: translateY }] : [];
                                  }),
                              ),
                    );
                    translateX += dx;
                    translateY += dy;
                    smartSnap.setGuides(
                        snapped.activeGuides.vertical.length > 0 || snapped.activeGuides.horizontal.length > 0
                            ? snapped.activeGuides
                            : null,
                    );
                } else {
                    smartSnap.setGuides(null);
                }
            } else {
                smartSnap?.setGuides(null);
            }
            selectedTargets.forEach(target => {
                const elementId = target.dataset.uiElementId;
                if (!elementId) {
                    return;
                }
                const layout = layoutCache.current.get(elementId);
                const rotation = layout?.rotation;
                target.style.transform = buildTransform(translateX, translateY, rotation);
                dragDeltaCache.current.set(elementId, [translateX, translateY]);
            });
        },
        [documentService, duplicateOnDrop, ensureSmartSnapCandidateLines, isGroupSelection, selectedTargets, smartSnap, syncDuplicateGhosts, viewportScale],
    );

    const handleDragEnd = useCallback(
        (e: OnDragEnd) => {
            if (endGesture()) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            // Alt as the pointer comes up decides it, as Figma does: it can be pressed or let go
            // anywhere along the drag.
            finalizeDrag(inputHas(e, "altKey"));
        },
        [finalizeDrag, isGroupSelection],
    );

    const handleDragGroupStart = useCallback(
        (e: OnDragGroupStart) => {
        gestureRef.current = "drag";
        cancelledRef.current = false;
            gestureDeadzone.current.begin(e.clientX, e.clientY);
            if (!isGroupSelection) {
                return;
            }
            ensureSelectionLayoutsCached();
            rebuildSmartSnapCandidateLines();
            applyPerformanceHints();
            beginTransform();
        },
        [applyPerformanceHints, beginTransform, ensureSelectionLayoutsCached, isGroupSelection, rebuildSmartSnapCandidateLines],
    );

    const handleDragGroup = useCallback(
        (e: OnDragGroup) => {
            if (cancelledRef.current) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            syncDuplicateGhosts(duplicateOnDrop != null && inputHas(e, "altKey"));
            const doc = documentService.getDocument();
            const perEvent = e.events.map(event => {
                const target = event.target;
                if (!isHTMLElement(target)) {
                    return null;
                }
                const elementId = target.dataset.uiElementId;
                if (!elementId) {
                    return null;
                }
                const [rawX, rawY] = resolveGroupDragTranslate(e.beforeTranslate, event.beforeTranslate);
                const [tx, ty] = constrainDragToAxis(rawX, rawY, inputHas(e, "shiftKey"));
                return { target, elementId, tx, ty };
            }).filter((row): row is NonNullable<typeof row> => row != null);

            let dx = 0;
            let dy = 0;
            if (smartSnap?.isEnabled() && !smartSnap.isSuspended() && perEvent.length > 0) {
                ensureSmartSnapCandidateLines();
                const rects = perEvent
                    .map(row => {
                        const layout0 = layoutCache.current.get(row.elementId);
                        if (!layout0) {
                            return null;
                        }
                        return getSurfaceAxisAlignedBoundsForLayout(doc, row.elementId, {
                            ...layout0,
                            x: layout0.x + row.tx,
                            y: layout0.y + row.ty,
                        });
                    })
                    .filter((r): r is NonNullable<typeof r> => r != null);
                const union = unionAxisAlignedRects(rects);
                if (union) {
                    const { vertical, horizontal } = splitSnapLinesToAxes(snapLinesCacheRef.current);
                    const th = surfaceThresholdFromViewportPx(viewportScale, DEFAULT_SNAP_THRESHOLD_PX);
                    const snapped = snapTranslateAxisAlignedRect({
                        rect: union,
                        verticalLines: vertical,
                        horizontalLines: horizontal,
                        thresholdSurface: th,
                        surfaceId: smartSnap.surfaceId,
                    });
                    const gridSpacing = smartSnap.getGridSpacing();
                    ({ dx, dy } = resolveMoveSnapTranslate(
                        snapped,
                        gridSpacing,
                        gridSpacing == null
                            ? null
                            : movingSelectionTopLeft(
                                  doc,
                                  perEvent.flatMap(row => {
                                      const layout = layoutCache.current.get(row.elementId);
                                      return layout ? [{ elementId: row.elementId, layout, tx: row.tx, ty: row.ty }] : [];
                                  }),
                              ),
                    ));
                    smartSnap.setGuides(
                        snapped.activeGuides.vertical.length > 0 || snapped.activeGuides.horizontal.length > 0
                            ? snapped.activeGuides
                            : null,
                    );
                } else {
                    smartSnap.setGuides(null);
                }
            } else {
                smartSnap?.setGuides(null);
            }

            perEvent.forEach(row => {
                const layout = layoutCache.current.get(row.elementId);
                const rotation = layout?.rotation;
                const tx = row.tx + dx;
                const ty = row.ty + dy;
                row.target.style.transform = buildTransform(tx, ty, rotation);
                dragDeltaCache.current.set(row.elementId, [tx, ty]);
            });
        },
        [documentService, duplicateOnDrop, ensureSmartSnapCandidateLines, isGroupSelection, smartSnap, syncDuplicateGhosts, viewportScale],
    );

    const handleDragGroupEnd = useCallback(
        (e: OnDragGroupEnd) => {
            if (endGesture()) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            finalizeDrag(inputHas(e, "altKey"));
        },
        [finalizeDrag, isGroupSelection],
    );

    const handleResizeStart = useCallback(
        (e: OnResizeStart) => {
            gestureRef.current = "resize";
            cancelledRef.current = false;
            gestureDeadzone.current.begin(e.clientX, e.clientY);
            if (isGroupSelection) {
                return;
            }
            ensureSelectionLayoutsCached();
            rebuildSmartSnapCandidateLines();
            // A Hug/Fill wrapper's rendered size can differ from its stored fallback width/height.
            // Start the drag at what is on screen and temporarily borrow the size controls so the
            // preview moves while the document still describes the auto layout result.
            const target = isHTMLElement(e.target) ? e.target : null;
            const targetId = target?.dataset.uiElementId;
            if (target && targetId) {
                const cachedForTarget = layoutCache.current.get(targetId);
                if (cachedForTarget && hasDynamicAutoLayoutSizing(cachedForTarget)) {
                    const measuredWidth = target.offsetWidth > 0 ? target.offsetWidth : Math.abs(cachedForTarget.width);
                    const measuredHeight = target.offsetHeight > 0 ? target.offsetHeight : Math.abs(cachedForTarget.height);
                    layoutCache.current.set(targetId, {
                        ...cachedForTarget,
                        width: measuredWidth,
                        height: measuredHeight,
                    });
                    resizeOriginalStyleCache.current.set(targetId, {
                        width: target.style.width,
                        height: target.style.height,
                        flexGrow: target.style.flexGrow,
                        flexShrink: target.style.flexShrink,
                        flexBasis: target.style.flexBasis,
                        alignSelf: target.style.alignSelf,
                        minWidth: target.style.minWidth,
                        minHeight: target.style.minHeight,
                    });
                    target.style.width = `${measuredWidth}px`;
                    target.style.height = `${measuredHeight}px`;
                    target.style.flexGrow = "0";
                    target.style.flexShrink = "0";
                    target.style.flexBasis = "auto";
                    target.style.alignSelf = "auto";
                }
            }
            selectionIds.forEach(elementId => {
                const layout = cacheLayoutForElement(elementId);
                if (!layout) {
                    return;
                }
                const [dirX = 0, dirY = 0] = e.direction ?? [0, 0];
                const ix = computeResizeAxis1D(dirX, layout.width, 0);
                const iy = computeResizeAxis1D(dirY, layout.height, 0);
                resizeStartCache.current.set(elementId, {
                    clientX: e.clientX,
                    clientY: e.clientY,
                    layout,
                    direction: e.direction ?? [0, 0],
                    aspectInitialSx: ix.signedSize,
                    aspectInitialSy: iy.signedSize,
                });
            });
            e.setMin?.([-Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]);
            applyPerformanceHints();
            beginTransform();
        },
        [applyPerformanceHints, beginTransform, cacheLayoutForElement, ensureSelectionLayoutsCached, isGroupSelection, rebuildSmartSnapCandidateLines, selectionIds],
    );

    const handleResize = useCallback(
        (e: OnResize) => {
            if (cancelledRef.current) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            const elementId = e.target.dataset.uiElementId;
            if (!elementId) {
                return;
            }
            const initialLayout = layoutCache.current.get(elementId);
            const startData = resizeStartCache.current.get(elementId);
            if (!startData || !initialLayout) {
                return;
            }
            const element = documentService.getDocument().elements[elementId];
            const isFlowChild = isCurrentFlowLayoutChild(documentService, elementId);
            const axes = computeResizeAxes(e, startData, viewportScale);
            const { translateX: tx0, translateY: ty0 } = computeResizeTranslate(
                axes.layout,
                axes.xAxis,
                axes.yAxis,
                axes.xAxis.size,
                axes.yAxis.size,
                axes.cosR,
                axes.sinR,
            );
            let preview = {
                width: axes.xAxis.size,
                height: axes.yAxis.size,
                signedWidth: axes.xAxis.signedSize,
                signedHeight: axes.yAxis.signedSize,
                translateX: tx0,
                translateY: ty0,
            };
            // Shift keeps the proportions for this one gesture, as in every design tool; the stored
            // lock keeps them always. Read from the live event, so pressing or releasing Shift
            // mid-drag takes effect on the next move.
            const keepRatio =
                initialLayout.lockAspectRatio === true || Boolean((e.inputEvent as MouseEvent | undefined)?.shiftKey);
            if (keepRatio) {
                preview = applyLockedAspectToResizePreview(
                    true,
                    initialLayout,
                    axes.directionX,
                    axes.directionY,
                    axes.xAxis,
                    axes.yAxis,
                    axes.cosR,
                    axes.sinR,
                    preview,
                    {
                        sx0: startData.aspectInitialSx,
                        sy0: startData.aspectInitialSy,
                    },
                );
            }
            let { width, height, signedWidth, signedHeight, translateX, translateY } = preview;
            if (!isFlowChild && smartSnap?.isEnabled() && !smartSnap.isSuspended()) {
                ensureSmartSnapCandidateLines();
                const { vertical, horizontal } = splitSnapLinesToAxes(snapLinesCacheRef.current);
                const dir = startData.direction;
                const resizeDirection: readonly [number, number] = [
                    (dir[0] ?? 0) * (hasResizeAxisCrossed(getResizeFlipBaseline(initialLayout, startData, "x"), signedWidth) ? -1 : 1),
                    (dir[1] ?? 0) * (hasResizeAxisCrossed(getResizeFlipBaseline(initialLayout, startData, "y"), signedHeight) ? -1 : 1),
                ];
                // Snap layer interprets layout via min(0, width) for top-left, so it expects
                // unnormalized layout semantics. Our (translateX/Y) already encodes the visual
                // top-left, so feed positive width/height to keep both contributors consistent;
                // otherwise sign duplication shifts the box by ~one full extent at gesture start.
                const snapped = snapResizeLayoutInSurface(
                    documentService.getDocument(),
                    elementId,
                    {
                        x: initialLayout.x + translateX,
                        y: initialLayout.y + translateY,
                        width: width,
                        height: height,
                        rotation: initialLayout.rotation,
                    },
                    resizeDirection,
                    vertical,
                    horizontal,
                    viewportScale,
                    smartSnap.surfaceId,
                    {
                        preserveAspectRatio: keepRatio,
                        aspectRatio:
                            Math.abs(initialLayout.width) > 0 && Math.abs(initialLayout.height) > 0
                                ? Math.abs(initialLayout.width) / Math.abs(initialLayout.height)
                                : undefined,
                        gridSpacing: smartSnap.getGridSpacing(),
                    },
                );
                const nx = snapped.layout.x;
                const ny = snapped.layout.y;
                const nAbsW = Math.abs(snapped.layout.width);
                const nAbsH = Math.abs(snapped.layout.height);
                const sgnW = Math.sign(signedWidth) || 1;
                const sgnH = Math.sign(signedHeight) || 1;
                signedWidth = nAbsW * sgnW;
                signedHeight = nAbsH * sgnH;
                width = nAbsW;
                height = nAbsH;
                translateX = nx - initialLayout.x;
                translateY = ny - initialLayout.y;
                smartSnap.setGuides(
                    snapped.activeGuides.vertical.length > 0 || snapped.activeGuides.horizontal.length > 0
                        ? snapped.activeGuides
                        : null,
                );
            } else {
                smartSnap?.setGuides(null);
            }
            if (element?.type === "nl.image" && isHTMLElement(e.target)) {
                const flipBaselineX = getResizeFlipBaseline(initialLayout, startData, "x");
                const flipBaselineY = getResizeFlipBaseline(initialLayout, startData, "y");
                const dragFlipX = hasResizeAxisCrossed(flipBaselineX, signedWidth) ? -1 : 1;
                const dragFlipY = hasResizeAxisCrossed(flipBaselineY, signedHeight) ? -1 : 1;
                // Preview vars only represent the transient drag-side flip.
                // The persisted imageFlipX/Y state is already applied in RectangleChromeRenderer.
                setImagePreviewFlipVars(e.target, dragFlipX, dragFlipY);
            } else if (isHTMLElement(e.target)) {
                clearImagePreviewFlipVars(e.target);
            }
            e.target.style.width = `${width}px`;
            e.target.style.height = `${height}px`;
            resizeCache.current.set(elementId, {
                width: signedWidth,
                height: signedHeight,
                x: isFlowChild ? undefined : initialLayout.x + translateX,
                y: isFlowChild ? undefined : initialLayout.y + translateY,
            });
            const rotation = initialLayout?.rotation;
            e.target.style.transform = buildTransform(isFlowChild ? 0 : translateX, isFlowChild ? 0 : translateY, rotation);
            if (isFlowChild) {
                dragDeltaCache.current.delete(elementId);
            } else {
                dragDeltaCache.current.set(elementId, [translateX, translateY]);
            }
        },
        [documentService, ensureSmartSnapCandidateLines, isGroupSelection, smartSnap, viewportScale],
    );

    const handleResizeEnd = useCallback(
        (e: OnResizeEnd) => {
            if (endGesture()) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            // A gesture that never left the deadzone has written nothing to the caches, so
            // finalizing it would still commit the untouched layout back as an undoable edit.
            if (!e.isDrag || !gestureDeadzone.current.isArmed) {
                cancelResize();
                return;
            }
            finalizeResize();
        },
        [cancelResize, finalizeResize, isGroupSelection],
    );

    const handleResizeGroupStart = useCallback(
        (e: OnResizeGroupStart) => {
        gestureRef.current = "resize";
        cancelledRef.current = false;
            gestureDeadzone.current.begin(e.clientX, e.clientY);
            if (!isGroupSelection) {
                return;
            }
            ensureSelectionLayoutsCached();
            e.setMin?.([-Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]);
            applyPerformanceHints();
            beginTransform();
        },
        [applyPerformanceHints, beginTransform, ensureSelectionLayoutsCached, isGroupSelection],
    );

    const handleResizeGroup = useCallback(
        (e: OnResizeGroup) => {
            if (cancelledRef.current) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            smartSnap?.setGuides(null);
            e.events.forEach(event => {
                const target = event.target;
                if (!isHTMLElement(target)) {
                    return;
                }
                const elementId = target.dataset.uiElementId;
                if (!elementId) {
                    return;
                }
                const initialLayout = layoutCache.current.get(elementId);
                const isFlowChild = isCurrentFlowLayoutChild(documentService, elementId);
                const translateX = event.drag?.beforeTranslate?.[0] ?? 0;
                const translateY = event.drag?.beforeTranslate?.[1] ?? 0;
                target.style.width = `${event.width}px`;
                target.style.height = `${event.height}px`;
                target.style.transform = isFlowChild
                    ? buildTransform(0, 0, initialLayout?.rotation)
                    : event.drag?.transform ?? buildTransform(translateX, translateY, initialLayout?.rotation);
                resizeCache.current.set(elementId, {
                    width: event.width,
                    height: event.height,
                    x: !isFlowChild && initialLayout ? initialLayout.x + translateX : undefined,
                    y: !isFlowChild && initialLayout ? initialLayout.y + translateY : undefined,
                });
                if (isFlowChild) {
                    dragDeltaCache.current.delete(elementId);
                } else {
                    dragDeltaCache.current.set(elementId, [translateX, translateY]);
                }
            });
        },
        [documentService, isGroupSelection, smartSnap],
    );

    const handleResizeGroupEnd = useCallback(
        (e: OnResizeGroupEnd) => {
            if (endGesture()) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            if (!e.isDrag || !gestureDeadzone.current.isArmed) {
                cancelResize();
                return;
            }
            finalizeResize();
        },
        [cancelResize, finalizeResize, isGroupSelection],
    );

    const handleRotateStart = useCallback(
        (e: OnRotateStart) => {
        gestureRef.current = "rotate";
        cancelledRef.current = false;
            gestureDeadzone.current.begin(e.clientX, e.clientY);
            if (isGroupSelection) {
                return;
            }
            ensureSelectionLayoutsCached();
            applyPerformanceHints();
            beginTransform();
        },
        [applyPerformanceHints, beginTransform, ensureSelectionLayoutsCached, isGroupSelection],
    );

    const handleRotate = useCallback(
        (e: OnRotate) => {
            if (cancelledRef.current) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            clearSmartSnapGuides();
            const rawRotation = Number.isFinite(e.beforeRotation)
                ? e.beforeRotation
                : Number.isFinite(e.beforeRotate)
                    ? e.beforeRotate
                    : e.rotate;
            // Shift turns in 15° steps, so 0, 45 and 90 are reachable on purpose rather than by luck.
            const rotation = inputHas(e, "shiftKey") && Number.isFinite(rawRotation)
                ? Math.round(rawRotation / ROTATION_SNAP_DEGREES) * ROTATION_SNAP_DEGREES
                : rawRotation;
            const elementId = e.target.dataset.uiElementId;
            const fallbackRotation = Number.isFinite(rotation) ? rotation : 0;
            if (!elementId) {
                e.target.style.transform = e.transform;
                return;
            }
            if (Number.isFinite(rotation)) {
                rotateCache.current.set(elementId, fallbackRotation);
            }
            const translateX = e.drag?.beforeTranslate?.[0] ?? 0;
            const translateY = e.drag?.beforeTranslate?.[1] ?? 0;
            const isFlowChild = isCurrentFlowLayoutChild(documentService, elementId);
            e.target.style.transform = buildTransform(
                isFlowChild ? 0 : translateX,
                isFlowChild ? 0 : translateY,
                fallbackRotation,
            );
            if (isFlowChild) {
                dragDeltaCache.current.delete(elementId);
            } else {
                dragDeltaCache.current.set(elementId, [translateX, translateY]);
            }
        },
        [clearSmartSnapGuides, documentService, isGroupSelection],
    );

    const handleRotateEnd = useCallback(
        (e: OnRotateEnd) => {
            if (endGesture()) {
                return;
            }
            if (isGroupSelection) {
                return;
            }
            if (!e.isDrag || !gestureDeadzone.current.isArmed) {
                cancelRotate();
                return;
            }
            finalizeRotate();
        },
        [cancelRotate, finalizeRotate, isGroupSelection],
    );

    const handleRotateGroupStart = useCallback(
        (e: OnRotateGroupStart) => {
        gestureRef.current = "rotate";
        cancelledRef.current = false;
            gestureDeadzone.current.begin(e.clientX, e.clientY);
            if (!isGroupSelection) {
                return;
            }
            ensureSelectionLayoutsCached();
            applyPerformanceHints();
            beginTransform();
        },
        [applyPerformanceHints, beginTransform, ensureSelectionLayoutsCached, isGroupSelection],
    );

    const handleRotateGroup = useCallback(
        (e: OnRotateGroup) => {
            if (cancelledRef.current) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            if (!gestureDeadzone.current.update(e.clientX, e.clientY)) {
                return;
            }
            clearSmartSnapGuides();
            e.events.forEach(event => {
                const target = event.target;
                if (!isHTMLElement(target)) {
                    return;
                }
                const elementId = target.dataset.uiElementId;
                if (!elementId) {
                    return;
                }
                const rotation = Number.isFinite(event.beforeRotation)
                    ? event.beforeRotation
                    : Number.isFinite(event.beforeRotate)
                        ? event.beforeRotate
                        : event.rotate;
                const translateX = event.drag?.beforeTranslate?.[0] ?? 0;
                const translateY = event.drag?.beforeTranslate?.[1] ?? 0;
                const isFlowChild = isCurrentFlowLayoutChild(documentService, elementId);
                target.style.transform = buildTransform(
                    isFlowChild ? 0 : translateX,
                    isFlowChild ? 0 : translateY,
                    rotation,
                );
                rotateCache.current.set(elementId, rotation);
                if (isFlowChild) {
                    dragDeltaCache.current.delete(elementId);
                } else {
                    dragDeltaCache.current.set(elementId, [translateX, translateY]);
                }
            });
        },
        [clearSmartSnapGuides, documentService, isGroupSelection],
    );

    const handleRotateGroupEnd = useCallback(
        (e: OnRotateGroupEnd) => {
            if (endGesture()) {
                return;
            }
            if (!isGroupSelection) {
                return;
            }
            if (!e.isDrag || !gestureDeadzone.current.isArmed) {
                cancelRotate();
                return;
            }
            finalizeRotate();
        },
        [cancelRotate, finalizeRotate, isGroupSelection],
    );

    return {
        handleDragStart,
        handleDrag,
        handleDragEnd,
        handleDragGroupStart,
        handleDragGroup,
        handleDragGroupEnd,
        handleResizeStart,
        handleResize,
        handleResizeEnd,
        handleResizeGroupStart,
        handleResizeGroup,
        handleResizeGroupEnd,
        handleRotateStart,
        handleRotate,
        handleRotateEnd,
        handleRotateGroupStart,
        handleRotateGroup,
        handleRotateGroupEnd,
    };
}
