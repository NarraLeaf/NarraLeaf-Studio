import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState, useRef } from "react";
import { flushSync } from "react-dom";
import Selecto from "react-selecto";
import Moveable, { type OnClick, type OnClickGroup } from "react-moveable";
import { Share2, Unlink } from "lucide-react";
import { ViewportTransform, clientToSurface, Rect2D } from "../geometry";
import { isHTMLElement } from "./utils";
import { useSurfaceInteractionEvents } from "./useSurfaceInteractionEvents";
import { useHoverFollowsCanvas } from "./useHoverFollowsCanvas";
import { isPlainSelectionPress, pressLandsInSelectionFrame } from "./clippedSelectionDrag";
import { useTranslation } from "@/lib/i18n";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import { isUIElementSelection } from "@/lib/workspace/services/ui/UIStore";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { getUIComponentLink, type UISurface } from "@shared/types/ui-editor/document";
import type { ActiveSnapGuides } from "@/lib/ui-editor/snapping/types";
import type { UITool } from "@/lib/ui-editor/editor/types";
import { collectSubtreeElementIds } from "@/lib/workspace/services/ui-editor/uiDocumentTreeMove";
import { PRIMARY_OUTLINE_STRONG, PRIMARY_OUTLINE_WEAK, SELECTABLE_TARGET } from "./constants";
import type { InsertPreview, InsertToolDragState } from "./useSurfaceInteractionEvents";
import { useTransformController } from "./controllers/TransformController";
import { useImageCropController } from "./controllers/ImageCropController";
import { useWidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { useUIDocumentRevision } from "@/lib/ui-editor/hooks/useUIDocumentRevision";
import { SnapGuidesOverlay } from "@/lib/ui-editor/snapping/SnapGuidesOverlay";
import { CanvasMeasureLayer } from "./measure/CanvasMeasureLayer";
import { createFrameSignal } from "./measure/frameSignal";
import { hasFlagOnChain, useEditorLayerFlags } from "./useEditorLayerFlags";
import { filterMarqueeHitsToLevel, resolveMarqueeLevelParent, resolvePlainPressTarget } from "./containerDrillSelection";
import {
    getSingleSelectedElementId,
    isMoveableInteractionTarget,
} from "./surfaceInlineTextEditActivation";
import { beginOrExplainInlineTextEdit, isInlineTextEditableElement } from "./inlineTextEdit";
import { beginImageCropEdit } from "./imageCropEdit";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import type { FloatingToolbarItem } from "@/lib/ui-editor/widget-modules/types";
import { resolveFloatingToolbarPosition } from "./floatingToolbarPosition";
import { resolveSurfaceRootElementId } from "@/lib/ui-editor/runtime/resolveSurfaceRoot";
import { filterSelectionToTopLevelMovers, selectSurfaceForProperties } from "@/lib/ui-editor/commands/uiEditorSelection";
import { uiEditorDuplicateSelectionAt } from "@/lib/ui-editor/commands/uiEditorCommands";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import {
    isSurfaceGestureEnabled,
    toReadOnlyFloatingToolbarItems,
    toReadOnlyMoveableProps,
    UI_EDITOR_WRITABLE,
    type UIEditorReadOnly,
} from "./readOnlyInteraction";

/** Frames the selection frame has to sit still before a state transition counts as finished. */
const MOVEABLE_FOLLOW_SETTLED_FRAMES = 3;

/** Hard stop, in case something keeps the frame moving forever. Roughly two seconds at 60fps. */
const MOVEABLE_FOLLOW_MAX_FRAMES = 120;

const EMPTY_IDS: readonly string[] = [];

function InsertPreviewOverlay({ preview, viewport }: { preview: InsertPreview; viewport: ViewportTransform }) {
    const x = Math.min(preview.startX, preview.currentX);
    const y = Math.min(preview.startY, preview.currentY);
    const width = Math.abs(preview.currentX - preview.startX);
    const height = Math.abs(preview.currentY - preview.startY);

    // Convert surface coordinates to viewport(screen) coordinates.
    // The canvas transform is: translate(offsetX, offsetY) scale(scale).
    // Therefore: viewport = surface * scale + offset.
    const screenX = x * viewport.scale + viewport.offsetX;
    const screenY = y * viewport.scale + viewport.offsetY;
    const screenWidth = width * viewport.scale;
    const screenHeight = height * viewport.scale;

    return (
        <div
            className="absolute pointer-events-none border-2 border-dashed border-primary bg-primary/10 rounded-none"
            style={{
                left: screenX,
                top: screenY,
                width: screenWidth,
                height: screenHeight,
            }}
        >
            <div className="absolute -top-6 left-0 text-2xs text-primary font-mono whitespace-nowrap">
                {Math.round(width)} × {Math.round(height)}
            </div>
        </div>
    );
}

type Props = {
    surfaceId: string;
    surface: UISurface;
    containerRef: React.RefObject<HTMLElement | null>;
    stateService: UIEditorStateService;
    documentService: UIDocumentService;
    uiService?: UIService | null;
    showOutlines?: boolean;
    openSurfaceEditor?: (surfaceId: string) => void;
    openComponentEditor?: (componentId: string) => void;
    /**
     * Makes every editing gesture on this surface inert while leaving selection, hover, drill-in, pan
     * and zoom alone. The workspace passes its freeze state down; see `./readOnlyInteraction`.
     */
    readOnly?: UIEditorReadOnly;
    /** Widgets' private blueprints, copied along with an Alt-drag's copies. Without it Alt-drag only moves. */
    localBlueprint?: LocalBlueprintService | null;
};
export function UIEditorInteractionLayer({
    surfaceId,
    surface,
    containerRef,
    stateService,
    documentService,
    uiService,
    showOutlines = true,
    openSurfaceEditor,
    openComponentEditor,
    readOnly = UI_EDITOR_WRITABLE,
    localBlueprint = null,
}: Props) {
    const { t } = useTranslation();
    const [selection, setSelection] = useState(stateService.getSelection());
    const previousSelectedTargets = useRef<HTMLElement[]>([]);
    const outlineCache = useRef<WeakMap<HTMLElement, { outline?: string; outlineOffset?: string }>>(new WeakMap());
    const documentRevision = useUIDocumentRevision(documentService);
    type MoveableInstance = React.ElementRef<typeof Moveable>;
    const moveableRef = useRef<MoveableInstance | null>(null);
    type SelectoInstance = React.ElementRef<typeof Selecto>;
    const selectoRef = useRef<SelectoInstance | null>(null);
    /** Each frame the selection frame is redrawn; the measurements over it follow along. */
    const gestureFrames = useMemo(createFrameSignal, []);

    // Insert mode drag-to-create state
    const [insertPreview, setInsertPreview] = useState<InsertPreview | null>(null);
    const insertPreviewRef = useRef<InsertPreview | null>(null);
    const insertState = useRef<InsertToolDragState | null>(null);

    const [snapGuides, setSnapGuidesState] = useState<ActiveSnapGuides | null>(() => stateService.getSnapGuides());
    /** Cmd (macOS) or Ctrl held: snapping is off for as long as it is, mid-gesture included. */
    const snapSuspendKeyRef = useRef(false);

    const scheduleMoveableRectUpdate = useCallback(() => {
        // Keep the overlay controller aligned after DOM/layout updates.
        requestAnimationFrame(() => {
            moveableRef.current?.updateRect?.();
            gestureFrames.notify();
        });
    }, [gestureFrames]);
    const updateMoveableRectNow = useCallback(() => {
        moveableRef.current?.updateRect?.();
    }, []);

    useEffect(() => {
        const unsubscribe = stateService.on("selectionChanged", setSelection);
        return () => unsubscribe();
    }, [stateService]);

    /**
     * The selection frame follows the element into the state it is being shown in - and follows it
     * while it travels there.
     *
     * Entering a state plays the author's own transition rather than teleporting, so a single update
     * after the switch measures a position the element is only passing through and the handles are
     * left standing where it used to be. Nothing here knows how long that transition is (it is per
     * field, and the author sets it), so this follows until the frame stops moving instead of
     * guessing a duration.
     */
    useEffect(() => {
        return stateService.on("enteredStateChanged", () => {
            let framesSinceMoved = 0;
            let frames = 0;
            let previous = "";
            const tick = () => {
                moveableRef.current?.updateRect?.();
                gestureFrames.notify();
                const box = moveableRef.current?.getRect?.();
                const signature = box ? `${box.left},${box.top},${box.width},${box.height}` : "";
                framesSinceMoved = signature === previous ? framesSinceMoved + 1 : 0;
                previous = signature;
                frames += 1;
                // Settled, or long past any transition worth watching - either way, stop.
                if (framesSinceMoved < MOVEABLE_FOLLOW_SETTLED_FRAMES && frames < MOVEABLE_FOLLOW_MAX_FRAMES) {
                    requestAnimationFrame(tick);
                }
            };
            requestAnimationFrame(tick);
        });
    }, [gestureFrames, stateService]);

    useEffect(() => {
        if (!isUIElementSelection(selection) || selection.data.surfaceId !== surfaceId) {
            return;
        }
        const document = documentService.getDocument();
        const rootId = resolveSurfaceRootElementId(document, surfaceId);
        if (!rootId) {
            selectSurfaceForProperties(stateService, surfaceId, uiService);
            return;
        }
        const allowed = collectSubtreeElementIds(document, rootId);
        // A component's frame stays selectable: it is how the component is sized.
        const nextIds = selection.data.elementIds.filter(id => allowed.has(id) && document.elements[id] != null);
        if (nextIds.length === 0) {
            selectSurfaceForProperties(stateService, surfaceId, uiService);
            return;
        }
        const currentPrimary =
            selection.data.primaryId ?? selection.data.elementIds[selection.data.elementIds.length - 1];
        const nextPrimary =
            selection.data.primaryId && nextIds.includes(selection.data.primaryId)
                ? selection.data.primaryId
                : nextIds[nextIds.length - 1];
        const sameIds =
            nextIds.length === selection.data.elementIds.length &&
            nextIds.every((id, index) => id === selection.data.elementIds[index]);
        if (sameIds && nextPrimary === currentPrimary) {
            return;
        }
        stateService.setUIElementSelection({
            editor: "ui",
            surfaceId,
            elementIds: nextIds,
            primaryId: nextPrimary,
        });
    }, [documentRevision, documentService, selection, stateService, surfaceId, uiService]);

    const [tool, setTool] = useState<UITool>(stateService.getTool());
    const [viewport, setViewport] = useState<ViewportTransform>(stateService.getViewportTransform());

    useEffect(() => {
        const unsubscribe = stateService.on("toolChanged", setTool);
        return () => unsubscribe();
    }, [stateService]);

    useEffect(() => {
        const unsubscribe = stateService.on("viewportChanged", setViewport);
        return () => unsubscribe();
    }, [stateService]);

    useEffect(() => {
        setSnapGuidesState(stateService.getSnapGuides());
        return stateService.on("snapGuidesChanged", setSnapGuidesState);
    }, [stateService]);


    // containerRef.current is often null on the first render (sibling viewport not committed yet).
    // Reading it only during render leaves Selecto's dragContainer stuck on the pointer-events-none
    // overlay parent, so mousedown never reaches the listener. Sync after layout so Selecto/Moveable
    // attach to the real viewport.
    const [surfaceElement, setSurfaceElement] = useState<HTMLElement | null>(null);
    /** Where Moveable draws (`useSurfaceInteractionEvents` reads presses on its group drag area). */
    const [overlayElement, setOverlayElement] = useState<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        setSurfaceElement(containerRef.current);
    }, [containerRef]);

    useEffect(() => {
        // The window the canvas is actually in: a detached editor window is a second document this
        // realm's bare `window` never hears keys from.
        const view = surfaceElement?.ownerDocument.defaultView;
        if (!view) {
            return undefined;
        }
        // The state after the key event, whichever key it was: a missed keyup (Cmd-Tab away, a
        // menu) is corrected by the next key, and blur below clears it outright.
        const track = (e: KeyboardEvent) => {
            snapSuspendKeyRef.current = e.metaKey || e.ctrlKey;
        };
        const reset = () => {
            snapSuspendKeyRef.current = false;
        };
        view.addEventListener("keydown", track);
        view.addEventListener("keyup", track);
        view.addEventListener("blur", reset);
        view.document.addEventListener("visibilitychange", reset);
        return () => {
            view.removeEventListener("keydown", track);
            view.removeEventListener("keyup", track);
            view.removeEventListener("blur", reset);
            view.document.removeEventListener("visibilitychange", reset);
        };
    }, [surfaceElement]);

    const layerFlagsRevision = useEditorLayerFlags(surfaceElement, stateService, documentService, documentRevision);

    const widgetRuntimeStore = useWidgetRuntimeStateStore();

    useEffect(() => {
        const root = containerRef.current;
        if (!root || !widgetRuntimeStore) {
            return undefined;
        }
        const down = (e: PointerEvent) => {
            if (e.button !== 0) {
                return;
            }
            const t = e.target as HTMLElement | null;
            const el = t?.closest("[data-ui-element-id]") as HTMLElement | null;
            const id = el?.dataset.uiElementId ?? null;
            widgetRuntimeStore.setActivePointerTarget(id);
        };
        const up = () => widgetRuntimeStore.setActivePointerTarget(null);
        root.addEventListener("pointerdown", down, true);
        // Released in the window the canvas is drawn in, which a detached editor's is not this one.
        const view = root.ownerDocument.defaultView ?? window;
        view.addEventListener("pointerup", up, true);
        view.addEventListener("pointercancel", up, true);
        return () => {
            root.removeEventListener("pointerdown", down, true);
            view.removeEventListener("pointerup", up, true);
            view.removeEventListener("pointercancel", up, true);
        };
    }, [containerRef, widgetRuntimeStore]);

    useEffect(() => {
        const root = containerRef.current;
        if (!root || !widgetRuntimeStore) {
            return undefined;
        }
        const focusIn = (e: FocusEvent) => {
            const t = e.target as HTMLElement | null;
            const el = t?.closest("[data-ui-element-id]") as HTMLElement | null;
            widgetRuntimeStore.setFocusedTarget(el?.dataset.uiElementId ?? null);
        };
        const focusOut = (e: FocusEvent) => {
            const next = e.relatedTarget as Node | null;
            if (next && root.contains(next)) {
                return;
            }
            widgetRuntimeStore.setFocusedTarget(null);
        };
        root.addEventListener("focusin", focusIn, true);
        root.addEventListener("focusout", focusOut, true);
        return () => {
            root.removeEventListener("focusin", focusIn, true);
            root.removeEventListener("focusout", focusOut, true);
        };
    }, [containerRef, widgetRuntimeStore]);

    useHoverFollowsCanvas(containerRef, widgetRuntimeStore, viewport, documentRevision);

    // Resolve DOM nodes after commit: querySelector during render cannot see widgets inserted in the same commit.
    const [selectedTargets, setSelectedTargets] = useState<HTMLElement[]>([]);
    useLayoutEffect(() => {
        if (!isUIElementSelection(selection) || selection.data.surfaceId !== surfaceId || !surfaceElement) {
            setSelectedTargets([]);
            scheduleMoveableRectUpdate();
            return;
        }
        const ids = selection.data.elementIds;
        const next = ids
            .map(id => surfaceElement.querySelector(`[data-ui-element-id="${id}"]`))
            .filter(isHTMLElement);
        setSelectedTargets(prev => {
            if (prev.length === next.length && prev.every((el, i) => el === next[i])) {
                return prev;
            }
            return next;
        });
        // Defer: Moveable reads `targets` after this commit; avoid flushSync inside useLayoutEffect (React warning).
        scheduleMoveableRectUpdate();
    }, [selection, surfaceElement, surfaceId, documentRevision, scheduleMoveableRectUpdate]);

    // Selecto keeps its own list of what is selected, and a Shift marquee adds to that list. The
    // selection also changes from the outline, the keyboard and every click (which the canvas's
    // pointerdown applies, not Selecto), so the list is handed the real one each time it changes.
    useEffect(() => {
        selectoRef.current?.setSelectedTargets(selectedTargets);
    }, [selectedTargets]);

    const selectionData = isUIElementSelection(selection) ? selection.data : null;
    const selectionIds = selectionData?.elementIds ?? [];
    const primaryId = selectionData?.primaryId ?? selectionIds[selectionIds.length - 1];
    const transformSelectionIds = useMemo(() => {
        if (!selectionData || selectionData.surfaceId !== surfaceId || selectionData.elementIds.length === 0) {
            return [];
        }
        return filterSelectionToTopLevelMovers(documentService.getDocument(), selectionData);
    }, [documentRevision, documentService, selectionData, surfaceId]);
    const transformTargetIds = useMemo(() => new Set(transformSelectionIds), [transformSelectionIds]);
    const transformTargets = useMemo(
        () =>
            selectedTargets.filter(target => {
                const elementId = target.dataset.uiElementId;
                return Boolean(elementId && transformTargetIds.has(elementId));
            }),
        [selectedTargets, transformTargetIds],
    );
    const isGroupSelection = transformSelectionIds.length > 1;
    const transformLocks = useRef(0);
    const [selectionEnabled, setSelectionEnabled] = useState(true);
    const [interactionOverride, setInteractionOverride] = useState(() => stateService.getInteractionOverride());

    useEffect(() => {
        const unsub = stateService.on("interactionOverrideChanged", payload => {
            setInteractionOverride(payload.next);
        });
        return unsub;
    }, [stateService]);

    // An override that was already open when the surface went read-only would leave a live
    // `contenteditable` (or the crop handles) on screen, taking keystrokes nothing will keep. Close it
    // rather than gate it: the author becomes read-only in the middle of a gesture, not before it.
    useEffect(() => {
        if (!readOnly.active) {
            return;
        }
        if (stateService.getInteractionOverride()) {
            stateService.setInteractionOverride(null);
        }
        // The insert tool armed before the freeze would leave the canvas genuinely dead: the select
        // tool's whole overlay is unmounted under it, and pointerdown only selects while it is chosen.
        // The tool is editor state, so putting it back is not a write the freeze has to refuse.
        if (stateService.getTool().kind === "insert") {
            stateService.setTool({ kind: "select" });
        }
    }, [readOnly.active, stateService]);

    const inlineTextEditElementId =
        interactionOverride?.kind === "textEdit" && interactionOverride.surfaceId === surfaceId
            ? interactionOverride.elementId
            : null;
    const isInlineTextEditing =
        Boolean(inlineTextEditElementId) &&
        !isGroupSelection &&
        selectionIds.length === 1 &&
        selectionIds[0] === inlineTextEditElementId;
    const selectedSingleElementId =
        selectionData?.surfaceId === surfaceId && selectionIds.length === 1
            ? selectionIds[0] ?? null
            : null;
    const selectedSingleElement = selectedSingleElementId
        ? documentService.getDocument().elements[selectedSingleElementId]
        : null;
    const isInlineTextEditableSelection = isInlineTextEditableElement(selectedSingleElement);
    const floatingToolbarItems = useMemo<FloatingToolbarItem[]>(() => {
        if (!selectedSingleElement) {
            return [];
        }
        const componentLink = getUIComponentLink(selectedSingleElement);
        if (componentLink) {
            const component = documentService.getComponent(componentLink.componentId);
            return [
                {
                    kind: "button",
                    id: "open-linked-component",
                    icon: Share2,
                    tooltip: component
                        ? t("uiEditor.editor.openComponentNamed", { name: component.name })
                        : t("uiEditor.editor.openComponent"),
                    disabled: !component || !openComponentEditor,
                    onClick: () => {
                        if (component) {
                            openComponentEditor?.(component.id);
                        }
                    },
                },
                {
                    kind: "button",
                    id: "unlink-component",
                    icon: Unlink,
                    tooltip: t("uiEditor.editor.unlinkComponent"),
                    onClick: () => {
                        const ids = documentService.unlinkComponentInstance(selectedSingleElement.id);
                        const primary = ids[0] ?? selectedSingleElement.id;
                        stateService.setUIElementSelection({
                            editor: "ui",
                            surfaceId,
                            elementIds: [primary],
                            primaryId: primary,
                        });
                    },
                },
            ];
        }
        const module = widgetModuleRegistry.get(selectedSingleElement.type);
        return module?.createFloatingToolbarItems?.({
            element: selectedSingleElement,
            documentService,
            surfaceId,
            openSurfaceEditor,
        }) ?? [];
    }, [documentRevision, documentService, selectedSingleElement, openComponentEditor, openSurfaceEditor, stateService, surfaceId, t]);
    const effectiveFloatingToolbarItems = useMemo(
        () => toReadOnlyFloatingToolbarItems(floatingToolbarItems, readOnly),
        [floatingToolbarItems, readOnly],
    );
    const hasFloatingToolbar = effectiveFloatingToolbarItems.length > 0;
    const [floatingToolbarPosition, setFloatingToolbarPosition] = useState<{ left: number; top: number } | null>(null);

    const floatingToolbarRef = useRef<HTMLDivElement | null>(null);
    /** The elements drawn beside the selected one, which its bar keeps off where it can. */
    const floatingToolbarNeighbours = useMemo(() => {
        const element = hasFloatingToolbar ? selectedSingleElement : null;
        const doc = documentService.getDocument();
        const parent = element?.parentId ? doc.elements[element.parentId] : undefined;
        const ids = parent?.childrenIds.filter(id => id !== element?.id) ?? [];
        let nodes: HTMLElement[] | null = null;
        return () => {
            if (!nodes || nodes.some(node => !node.isConnected)) {
                nodes = ids
                    .map(id => surfaceElement?.querySelector<HTMLElement>(`[data-ui-element-id="${CSS.escape(id)}"]`) ?? null)
                    .filter((node): node is HTMLElement => node !== null);
            }
            return nodes.map(node => node.getBoundingClientRect());
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the document is read by revision
    }, [documentRevision, documentService, hasFloatingToolbar, selectedSingleElement, surfaceElement]);

    const beginTransform = () => {
        transformLocks.current += 1;
        if (transformLocks.current === 1) {
            setSelectionEnabled(false);
        }
    };

    const endTransform = () => {
        transformLocks.current = Math.max(0, transformLocks.current - 1);
        if (transformLocks.current === 0) {
            setSelectionEnabled(true);
        }
    };

    useEffect(() => {
        previousSelectedTargets.current.forEach(target => {
            const cached = outlineCache.current.get(target);
            if (cached) {
                target.style.outline = cached.outline ?? "";
                target.style.outlineOffset = cached.outlineOffset ?? "";
                outlineCache.current.delete(target);
            }
        });

        if (showOutlines) {
            selectedTargets.forEach(target => {
                if (!outlineCache.current.has(target)) {
                    outlineCache.current.set(target, {
                        outline: target.style.outline,
                        outlineOffset: target.style.outlineOffset,
                    });
                }
                const elementId = target.dataset.uiElementId ?? "";
                // The outline is drawn inside the zoomed canvas, so a fixed 1px became a quarter of a
                // pixel at 25% and four at 400%. One screen pixel, whatever the zoom.
                const width = `${1 / Math.max(0.0001, viewport.scale)}px`;
                target.style.outline = elementId === primaryId
                    ? `${width} solid ${PRIMARY_OUTLINE_STRONG}`
                    : `${width} dashed ${PRIMARY_OUTLINE_WEAK}`;
                target.style.outlineOffset = "0px";
            });
            previousSelectedTargets.current = selectedTargets;
        } else {
            previousSelectedTargets.current = [];
        }
    }, [selectedTargets, primaryId, showOutlines, viewport.scale]);

    const updateFloatingToolbarPosition = useCallback(() => {
        if (!hasFloatingToolbar || selectedTargets.length !== 1 || !surfaceElement) {
            setFloatingToolbarPosition(null);
            return;
        }
        const targetRect = selectedTargets[0].getBoundingClientRect();
        const surfaceRect = surfaceElement.getBoundingClientRect();
        const next = resolveFloatingToolbarPosition({
            targetRect,
            surfaceRect,
            toolbar: { width: floatingToolbarRef.current?.offsetWidth ?? 0, height: floatingToolbarRef.current?.offsetHeight ?? 0 },
            neighbours: floatingToolbarNeighbours(),
        });
        setFloatingToolbarPosition(prev => {
            if (
                prev &&
                Math.abs(prev.left - next.left) < 0.25 &&
                Math.abs(prev.top - next.top) < 0.25
            ) {
                return prev;
            }
            return next;
        });
    }, [floatingToolbarNeighbours, hasFloatingToolbar, selectedTargets, surfaceElement]);

    useLayoutEffect(() => {
        updateFloatingToolbarPosition();
    }, [
        updateFloatingToolbarPosition,
        viewport.scale,
        viewport.offsetX,
        viewport.offsetY,
        documentRevision,
    ]);

    useEffect(() => {
        if (!hasFloatingToolbar || !surfaceElement) {
            return undefined;
        }
        // Resizing the detached window must move the floating toolbar with it; the opener's window
        // never fires that resize.
        const view = surfaceElement.ownerDocument.defaultView ?? window;
        view.addEventListener("resize", updateFloatingToolbarPosition);
        return () => {
            view.removeEventListener("resize", updateFloatingToolbarPosition);
        };
    }, [hasFloatingToolbar, surfaceElement, updateFloatingToolbarPosition]);

    useEffect(() => {
        if (!hasFloatingToolbar) {
            return undefined;
        }
        let frameId = 0;
        let disposed = false;
        const tick = () => {
            updateFloatingToolbarPosition();
            if (!disposed) {
                frameId = requestAnimationFrame(tick);
            }
        };
        frameId = requestAnimationFrame(tick);
        return () => {
            disposed = true;
            cancelAnimationFrame(frameId);
        };
    }, [hasFloatingToolbar, updateFloatingToolbarPosition]);

    useLayoutEffect(() => {
        moveableRef.current?.updateRect?.();
    }, [
        interactionOverride,
        selectedTargets,
        viewport.scale,
        viewport.offsetX,
        viewport.offsetY,
        showOutlines,
    ]);

    // What a click would select, framed while the pointer rests on it - the outermost frame, the
    // selected container, or with Cmd/Ctrl the deepest element - so the author sees which layer
    // they are about to pick before picking it. Not drawn on what is already selected, nor while a
    // gesture is under way.
    const [pointerHoverId, setHoverTargetId] = useState<string | null>(null);
    // A row the pointer rests on in the outline is framed on the canvas too, so the author can see
    // which layer a row is before picking it.
    const [outlineHoverId, setOutlineHoverId] = useState<string | null>(() => stateService.getOutlineHover());
    useEffect(() => stateService.on("outlineHoverChanged", setOutlineHoverId), [stateService]);
    const hoverTargetId = outlineHoverId && !selectionIds.includes(outlineHoverId) ? outlineHoverId : pointerHoverId;
    const [hoverRect, setHoverRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    useEffect(() => {
        if (!surfaceElement || tool.kind !== "select" || !selectionEnabled || isInlineTextEditing) {
            setHoverTargetId(null);
            return undefined;
        }
        const view = surfaceElement.ownerDocument.defaultView;
        let last: { target: EventTarget | null; deep: boolean } | null = null;
        let frame = 0;
        const resolve = () => {
            frame = 0;
            if (!last) {
                setHoverTargetId(null);
                return;
            }
            const node = (last.target as Element | null)?.closest?.(SELECTABLE_TARGET) as HTMLElement | null;
            const hitId = node && surfaceElement.contains(node) ? node.dataset.uiElementId : undefined;
            const doc = documentService.getDocument();
            if (!hitId || !doc.elements[hitId]) {
                setHoverTargetId(null);
                return;
            }
            const live = stateService.getSelection();
            const liveData = isUIElementSelection(live) && live.data.surfaceId === surfaceId ? live.data : null;
            const id = last.deep ? hitId : resolvePlainPressTarget(doc, surfaceId, liveData, hitId);
            setHoverTargetId(liveData?.elementIds.includes(id) ? null : id);
        };
        const schedule = () => {
            if (!frame) {
                frame = requestAnimationFrame(resolve);
            }
        };
        const onMove = (event: PointerEvent) => {
            if (event.buttons !== 0 || event.pointerType === "touch") {
                last = null;
            } else {
                last = { target: event.target, deep: event.metaKey || event.ctrlKey };
            }
            schedule();
        };
        const onLeave = () => {
            last = null;
            schedule();
        };
        const onKey = (event: KeyboardEvent) => {
            if (last && (event.key === "Meta" || event.key === "Control")) {
                last = { ...last, deep: event.metaKey || event.ctrlKey };
                schedule();
            }
        };
        surfaceElement.addEventListener("pointermove", onMove);
        surfaceElement.addEventListener("pointerdown", onLeave);
        surfaceElement.addEventListener("pointerleave", onLeave);
        view?.addEventListener("keydown", onKey);
        view?.addEventListener("keyup", onKey);
        const unsubscribe = stateService.on("selectionChanged", schedule);
        return () => {
            if (frame) {
                cancelAnimationFrame(frame);
            }
            surfaceElement.removeEventListener("pointermove", onMove);
            surfaceElement.removeEventListener("pointerdown", onLeave);
            surfaceElement.removeEventListener("pointerleave", onLeave);
            view?.removeEventListener("keydown", onKey);
            view?.removeEventListener("keyup", onKey);
            unsubscribe();
        };
    }, [documentService, isInlineTextEditing, selectionEnabled, stateService, surfaceElement, surfaceId, tool.kind]);

    useLayoutEffect(() => {
        if (!hoverTargetId || !surfaceElement) {
            setHoverRect(null);
            return;
        }
        const node = surfaceElement.querySelector(`[data-ui-element-id="${hoverTargetId}"]`);
        if (!isHTMLElement(node)) {
            setHoverRect(null);
            return;
        }
        const box = node.getBoundingClientRect();
        const origin = surfaceElement.getBoundingClientRect();
        setHoverRect({ left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height });
    }, [hoverTargetId, surfaceElement, viewport.scale, viewport.offsetX, viewport.offsetY, documentRevision]);

    const handleSelectEnd = useCallback(
        (e: any) => {
            if (!surfaceElement) {
                return;
            }
            const targets = e.selected as HTMLElement[];
            const doc = documentService.getDocument();
            const targetIds = targets
                .map(target => target.dataset.uiElementId)
                .filter((id): id is string => Boolean(id && doc.elements[id]));
            if (targetIds.length === 0) {
                selectSurfaceForProperties(stateService, surfaceId, uiService);
                return;
            }

            const input = e.inputEvent as MouseEvent | PointerEvent | undefined;
            // A click (Selecto ends one on the press itself) was already applied by the canvas's
            // pointerdown, which owns every click rule - outermost-frame pick, drill, Cmd/Ctrl deep
            // select, Shift at the selection's level. Applying Selecto's own idea of it on top
            // overwrote that with a list Selecto keeps for itself; only a marquee is Selecto's.
            if (input?.type === "mousedown") {
                // Selecto has just put its own click result in its list; hand it the real selection
                // back, or a later Shift marquee adds to an element that was never selected.
                const live = stateService.getSelection();
                const liveIds = isUIElementSelection(live) && live.data.surfaceId === surfaceId ? live.data.elementIds : [];
                selectoRef.current?.setSelectedTargets(
                    liveIds
                        .map(id => surfaceElement.querySelector(`[data-ui-element-id="${id}"]`))
                        .filter(isHTMLElement),
                );
                return;
            }
            const multiIntent = Boolean(input?.shiftKey || input?.metaKey || input?.ctrlKey);
            const prev = stateService.getSelection();
            const prevData = isUIElementSelection(prev) && prev.data.surfaceId === surfaceId ? prev.data : null;
            const levelParentId = resolveMarqueeLevelParent(doc, surfaceId, prevData);
            const kept = multiIntent && prevData ? targetIds.filter(id => prevData.elementIds.includes(id)) : [];
            const picked = filterMarqueeHitsToLevel(
                doc,
                surfaceId,
                levelParentId,
                targetIds.filter(id => !kept.includes(id)),
            );
            const elementIds = [...kept, ...picked.filter(id => !kept.includes(id))];
            if (elementIds.length === 0) {
                selectSurfaceForProperties(stateService, surfaceId, uiService);
                return;
            }
            const primaryId = elementIds[elementIds.length - 1];

            stateService.setUIElementSelection({
                editor: "ui",
                surfaceId,
                elementIds,
                primaryId,
            });
        },
        [documentService, stateService, surfaceElement, surfaceId, uiService],
    );

    const isMoveableControlTarget = useCallback((target: Element | null | undefined) => {
        return isMoveableInteractionTarget(target);
    }, []);

    const isTargetInsideSelection = useCallback(
        (target: Element | null | undefined) => {
            if (!target) {
                return false;
            }
            return selectedTargets.some(selected => selected.contains(target));
        },
        [selectedTargets],
    );

    // A selection inside a locked layer is picked from the outline to be looked at or edited in the
    // properties panel; the canvas does not move or resize it, as it does not pick it.
    const selectionLocked = useMemo(() => {
        void layerFlagsRevision;
        const doc = documentService.getDocument();
        return selectionIds.some(id => hasFlagOnChain(doc, id, flagged => stateService.isElementLocked(flagged)));
    }, [documentRevision, documentService, layerFlagsRevision, selectionIds, stateService]);
    const transformEnabled = isSurfaceGestureEnabled("transform", readOnly) && !selectionLocked;

    const panState = useRef<{
        active: boolean;
        startX: number;
        startY: number;
        startOffsetX: number;
        startOffsetY: number;
    }>({ active: false, startX: 0, startY: 0, startOffsetX: 0, startOffsetY: 0 });

    // Helper to convert client coords to surface coords
    const clientToSurfaceCoords = useCallback((clientX: number, clientY: number) => {
        if (!surfaceElement) return { x: 0, y: 0 };
        const rect = surfaceElement.getBoundingClientRect();
        const containerRect: Rect2D = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        return clientToSurface({ x: clientX, y: clientY }, viewport, containerRect);
    }, [surfaceElement, viewport]);

    const insertSnapEnabled = useCallback(() => stateService.getSmartSnapEnabled(), [stateService]);
    const insertSnapSuspended = useCallback(() => snapSuspendKeyRef.current, []);
    const transformSnapSuspended = useCallback(() => snapSuspendKeyRef.current, []);

    // Alt-drag leaves the originals and drops copies (`useMoveableHandlers`). The selection is read
    // live: it is the one being dragged, and the callback outlives the render that made it.
    const duplicateOnDrop = useCallback(
        (positions: Record<string, { x: number; y: number }>) => {
            if (!localBlueprint || !isSurfaceGestureEnabled("transform", readOnly)) {
                return false;
            }
            const live = stateService.getSelection();
            return uiEditorDuplicateSelectionAt(
                documentService,
                localBlueprint,
                stateService,
                surfaceId,
                isUIElementSelection(live) ? live.data : null,
                positions,
            );
        },
        [documentService, localBlueprint, readOnly, stateService, surfaceId],
    );

    // What a moving selection does not snap to: itself and everything inside it - a container used to
    // stick to its own children's old edges for its first few pixels, then jump - and the layers
    // hidden on the canvas, which are not there to line up with.
    const snapExcludedElementIds = useMemo(() => {
        void layerFlagsRevision;
        const doc = documentService.getDocument();
        const excluded = new Set<string>();
        for (const id of selectionIds) {
            if (doc.elements[id]) {
                for (const inner of collectSubtreeElementIds(doc, id)) {
                    excluded.add(inner);
                }
            }
        }
        for (const id of Object.keys(doc.elements)) {
            if (stateService.isElementHiddenInEditor(id)) {
                for (const inner of collectSubtreeElementIds(doc, id)) {
                    excluded.add(inner);
                }
            }
        }
        return [...excluded];
    }, [documentRevision, documentService, layerFlagsRevision, selectionIds, stateService]);

    const transformController = useTransformController({
        documentService,
        selectionIds: transformSelectionIds,
        snapExcludedElementIds: snapExcludedElementIds,
        selectedTargets: transformTargets,
        isGroupSelection,
        viewportScale: viewport.scale,
        scheduleMoveableRectUpdate,
        beginTransform,
        endTransform,
        inlineTextEditElementId,
        surfaceId,
        surfaceDesignSize: surface.designSize,
        stateService,
        snapSuspended: transformSnapSuspended,
        documentRevision,
        duplicateOnDrop: localBlueprint ? duplicateOnDrop : undefined,
    });
    const imageCropController = useImageCropController({
        documentService,
        stateService,
        selectedTargets,
        viewportScale: viewport.scale,
        scheduleMoveableRectUpdate,
        updateMoveableRectNow,
        beginTransform,
        endTransform,
        surfaceId,
    });

    const activeController = useMemo(() => {
        const candidates = [imageCropController, transformController]
            .filter(controller => controller.match && controller.targets.length > 0)
            .sort((a, b) => b.priority - a.priority);
        return candidates[0] ?? transformController;
    }, [imageCropController, transformController]);

    // A press inside the selection's frame that reaches something else - a clipping container hides
    // the element there, or a sibling is drawn over it (see `pressLandsInSelectionFrame`). The
    // canvas's pointerdown would select whatever the press hit and Selecto would start a marquee;
    // Moveable takes it instead, and a press released without moving is still the click it would
    // have been (`useSurfaceInteractionEvents`).
    const selectionDraggable =
        transformEnabled && activeController.id === "transform" && activeController.moveableProps.draggable === true;
    const activeTargets = activeController.targets;
    const pressDragsSelectionFrame = useCallback(
        (event: MouseEvent | PointerEvent) => {
            const moveable = moveableRef.current;
            if (!selectionDraggable || !moveable || !isPlainSelectionPress(event)) {
                return false;
            }
            const point = { x: event.clientX, y: event.clientY };
            return pressLandsInSelectionFrame({
                point,
                targets: activeTargets,
                insideFrame: moveable.hitTest({ left: point.x, top: point.y, width: 1, height: 1 }) > 0,
                pressTarget: event.target instanceof Element ? event.target : null,
            });
        },
        [activeTargets, selectionDraggable],
    );

    // Started from the canvas's own pointerdown rather than from Selecto: a press that lands on a
    // selectable element - the sibling drawn over the selection - is a click to Selecto, which then
    // never reports a drag start at all.
    const startSelectionFrameDrag = useCallback((event: MouseEvent) => {
        moveableRef.current?.dragStart(event);
    }, []);

    useSurfaceInteractionEvents({
        surfaceElement,
        surfaceId,
        surface,
        tool,
        viewport,
        selectionData,
        clientToSurfaceCoords,
        setInsertPreview,
        insertPreviewRef,
        insertStateRef: insertState,
        panStateRef: panState,
        documentService,
        stateService,
        uiService,
        insertSnapEnabled,
        insertSnapSuspended,
        readOnly,
        pressDragsSelectionFrame,
        startSelectionFrameDrag,
        overlayElement,
    });

    const handleSelectionDragStart = useCallback(
        (e: any) => {
            const input = e.inputEvent as MouseEvent | undefined;
            const eventTarget = input?.target as Element | null;
            if (isMoveableControlTarget(eventTarget)) {
                return false;
            }
            // Yielding a drag that starts inside the selection exists only so Moveable can move it.
            // With no transform to hand it to, keep Selecto: dragging there marquees like anywhere else
            // instead of doing nothing at all.
            if (transformEnabled && isTargetInsideSelection(eventTarget)) {
                return false;
            }
            // Here Moveable would not start on its own: the press hit what is behind the element, or
            // what is drawn over it. The canvas's pointerdown already handed the press to Moveable
            // (`startSelectionFrameDrag`); Selecto only has to keep out of it.
            if (input && pressDragsSelectionFrame(input)) {
                return false;
            }
        },
        [isMoveableControlTarget, isTargetInsideSelection, pressDragsSelectionFrame, transformEnabled],
    );

    const inlineTextEditEnabled = isSurfaceGestureEnabled("inlineTextEdit", readOnly);
    const imageCropEnabled = isSurfaceGestureEnabled("imageCrop", readOnly);

    const handleMoveableInlineTextClick = useCallback(
        (event: OnClick | OnClickGroup) => {
            if (!event.isDouble || activeController.id !== "transform") {
                return;
            }
            const liveSelection = stateService.getSelection();
            const liveSelectionData = isUIElementSelection(liveSelection) ? liveSelection.data : null;
            const liveSelectedSingleElementId = getSingleSelectedElementId(liveSelectionData, surfaceId);
            if (!liveSelectedSingleElementId) {
                return;
            }
            const inputTarget = event.inputTarget as Element | null | undefined;
            if (inputTarget?.closest?.("textarea, input, [contenteditable='true']")) {
                return;
            }

            const element = documentService.getDocument().elements[liveSelectedSingleElementId];
            if (inlineTextEditEnabled && isInlineTextEditableElement(element)) {
                event.inputEvent?.preventDefault?.();
                event.inputEvent?.stopPropagation?.();
                beginOrExplainInlineTextEdit({ stateService, documentService }, surfaceId, liveSelectedSingleElementId);
                return;
            }

            if (
                imageCropEnabled &&
                beginImageCropEdit({
                    documentService,
                    stateService,
                    surfaceId,
                    elementId: liveSelectedSingleElementId,
                    source: "moveableDoubleClick",
                })
            ) {
                event.inputEvent?.preventDefault?.();
                event.inputEvent?.stopPropagation?.();
            }
        },
        [activeController.id, documentService, imageCropEnabled, inlineTextEditEnabled, stateService, surfaceId],
    );

    const SELECTO_CLASS_NAME = "narraleaf-selecto";

    // Read-only borrows the trick inline text editing already uses: with the overlay transparent to
    // the pointer, clicks and hovers reach the elements underneath, so selection and the properties
    // panel keep working. It is also what makes the stripped overlay provably inert rather than
    // merely handler-less.
    const moveablePointerClass =
        isInlineTextEditing || !transformEnabled ? "pointer-events-none" : "pointer-events-auto";
    const isInlineTextMoveableTarget =
        activeController.id === "transform" &&
        isInlineTextEditableSelection &&
        !isInlineTextEditing &&
        inlineTextEditEnabled;
    const moveableModeClass = activeController.id === "imageCrop"
        ? "narraleaf-moveable--crop"
        : isInlineTextMoveableTarget
          ? "narraleaf-moveable--inline-text-target"
          : "";
    const moveableProps = transformEnabled
        ? activeController.moveableProps
        : toReadOnlyMoveableProps(activeController.moveableProps);

    return (
        <>
            {tool.kind === "select" && surfaceElement && (
                <div ref={setOverlayElement} className="pointer-events-none absolute inset-0 z-[9]">
                    <CanvasMeasureLayer
                        surfaceElement={surfaceElement}
                        surfaceId={surfaceId}
                        designSize={surface.designSize}
                        viewport={viewport}
                        documentService={documentService}
                        stateService={stateService}
                        documentRevision={documentRevision}
                        selectionIds={selectionData?.surfaceId === surfaceId ? selectionIds : EMPTY_IDS}
                        primaryId={primaryId}
                        selectedTargets={selectedTargets}
                        snapGuides={snapGuides}
                        snapExcludedElementIds={snapExcludedElementIds}
                        frames={gestureFrames}
                        showSize={activeController.id === "transform" && !isInlineTextEditing}
                        measureEnabled={activeController.id === "transform" && !isInlineTextEditing}
                    />
                    {hoverRect ? (
                        <div
                            aria-hidden
                            data-ui-editor-hover-frame=""
                            className="pointer-events-none absolute border border-primary"
                            style={hoverRect}
                        />
                    ) : null}
                    <Selecto
                        ref={selectoRef}
                        className={SELECTO_CLASS_NAME}
                        container={surfaceElement}
                        rootContainer={surfaceElement}
                        dragContainer={surfaceElement}
                        boundContainer={surfaceElement}
                        checkOverflow={true}
                        selectableTargets={selectionEnabled ? [SELECTABLE_TARGET] : []}
                        hitRate={0}
                        selectByClick={true}
                        selectFromInside={false}
                        toggleContinueSelect={["shift"]}
                        ratio={0}
                        onSelectEnd={handleSelectEnd}
                        onDragStart={handleSelectionDragStart}
                    />
                    <Moveable
                        ref={moveableRef}
                        targets={activeController.targets}
                        container={surfaceElement}
                        flushSync={flushSync}
                        className={`narraleaf-moveable ${moveableModeClass} ${moveablePointerClass}`.trim()}
                        {...moveableProps}
                        clickable={isInlineTextMoveableTarget ? true : moveableProps.clickable}
                        onClick={inlineTextEditEnabled || imageCropEnabled ? handleMoveableInlineTextClick : undefined}
                        onClickGroup={inlineTextEditEnabled || imageCropEnabled ? handleMoveableInlineTextClick : undefined}
                        onRender={gestureFrames.notify}
                        onRenderGroup={gestureFrames.notify}
                        onRenderEnd={gestureFrames.notify}
                        onRenderGroupEnd={gestureFrames.notify}
                    />
                    {/* Out of the way while the element is being moved, resized or turned. */}
                    {hasFloatingToolbar && floatingToolbarPosition && selectionEnabled ? (
                        <div
                            ref={floatingToolbarRef}
                            data-ui-editor-floating-toolbar=""
                            className="pointer-events-auto absolute z-[10000] flex -translate-y-full overflow-hidden rounded-md border border-edge bg-surface-overlay/90 text-fg shadow-lg shadow-black/30"
                            style={{
                                left: floatingToolbarPosition.left,
                                top: floatingToolbarPosition.top,
                            }}
                            onPointerDown={event => {
                                event.stopPropagation();
                            }}
                            onMouseDown={event => {
                                event.stopPropagation();
                            }}
                        >
                            {effectiveFloatingToolbarItems.map((item, index) => {
                                const Icon = item.icon;
                                const label = item.label ?? item.tooltip ?? item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        className={`flex h-7 items-center justify-center text-xs transition-colors hover:bg-fill hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 ${
                                            Icon ? "w-7" : "min-w-7 px-2"
                                        } ${
                                            index < effectiveFloatingToolbarItems.length - 1 ? "border-r border-edge" : ""
                                        }`}
                                        data-tip={item.tooltip ?? label}
                                        aria-label={item.tooltip ?? label}
                                        disabled={item.disabled}
                                        onClick={event => {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            if (!item.disabled) {
                                                item.onClick();
                                            }
                                        }}
                                    >
                                        {Icon ? <Icon className="h-4 w-4" /> : label}
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}
                    {activeController.overlay ? (
                        <div className="pointer-events-auto">{activeController.overlay}</div>
                    ) : null}
                </div>
            )}

            {/* Insert mode preview overlay */}
            {tool.kind === "insert" && surfaceElement && snapGuides && snapGuides.surfaceId === surfaceId ? (
                <div className="pointer-events-none absolute inset-0 z-[9]">
                    <SnapGuidesOverlay guides={snapGuides} viewport={viewport} />
                </div>
            ) : null}
            {tool.kind === "insert" && insertPreview && (
                <InsertPreviewOverlay preview={insertPreview} viewport={viewport} />
            )}
        </>
    );
}
