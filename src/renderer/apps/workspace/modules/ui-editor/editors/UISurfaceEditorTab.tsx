import {
    useCallback,
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
} from "react";
import { MotionConfig } from "motion/react";
import { AgentEditorLockCapsule } from "../../agent/AgentEditorLockCapsule";
import { EditorComponentProps } from "../../types";
import { UIEditorInteractionLayer, useUIEditorKeybindings } from "@/lib/ui-editor/interaction";
import type { UIEditorZoomActions } from "@/lib/ui-editor/interaction/useUIEditorKeybindings";
import { SURFACE_ZOOM_MAX_SCALE, SURFACE_ZOOM_MIN_SCALE } from "@/lib/ui-editor/geometry/fitViewport";
import { useUiClipboardSync } from "@/lib/ui-editor/commands/useUiClipboardSync";
import { UIEditorDockerBar } from "@/lib/ui-editor/docker";
import { MousePointer2, Move, Play, Magnet, PanelsTopLeft, MonitorPlay, SquareArrowOutUpRight } from "lucide-react";
import type { UITool } from "@/lib/ui-editor/editor/types";
import { useContextMenu } from "@/lib/components/elements/ContextMenu";
import { createInputDialog } from "@/lib/components/dialogs";
import { useTranslation } from "@/lib/i18n";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { isUIElementSelection } from "@/lib/workspace/services/ui/UIStore";
import { useUISurfaceEditorServices } from "@/apps/workspace/modules/ui-editor/editors/useUISurfaceEditorServices";
import { useWorkspace } from "@/apps/workspace/context";
import { useProjectDistrusted, useProjectDistrustedReason } from "@/apps/workspace/hooks/useProjectDistrusted";
import { ShortcutContextMenu } from "@/apps/workspace/components/ui/ShortcutContextMenu";
import { UI_EDITOR_MENU_SHORTCUTS } from "@/lib/ui-editor/context-menu/menuShortcutBindings";
import { DevModeService } from "@/lib/workspace/services/core/DevModeService";
import { Services } from "@/lib/workspace/services/services";
import { FocusArea } from "@/lib/workspace/services/ui/types";
import type { UIHostAdapter } from "@/lib/ui-editor/runtime/types";
import { UIGraphService } from "@/lib/workspace/services/ui-editor/UIGraphService";
import { UIEditorHistoryService, uiEditorHistoryScope } from "@/lib/workspace/services/ui-editor/UIEditorHistoryService";
import { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { collectSurfaceDiagnostics } from "@/lib/ui-editor/diagnostics/collectSurfaceDiagnostics";
import { flushUIDocAndGraphIfDirty } from "@/apps/workspace/modules/actions/flushDevModeAssets";
import { WidgetRuntimeStateProvider } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { SurfaceLayoutDiagnosticMarkers } from "@/apps/workspace/modules/ui-editor/editors/SurfaceLayoutDiagnosticMarkers";
import { SurfaceOutlinePanel } from "@/apps/workspace/modules/ui-editor/editors/SurfaceOutlinePanel";
import {
    useDocumentDirtyIndicator,
    useEditorToolState,
    useSurfaceDocument,
    useViewportTransform,
    useSmartSnapEnabled,
    useSmartSnapDetailSettings,
    useGridSpacing,
    useGridStyle,
    usePreviewAspectId,
    usePreviewSafeAreaId,
    usePreviewReferenceSlotIds,
} from "@/apps/workspace/modules/ui-editor/editors/useSurfaceEditorTabModel";
import { useSurfaceViewportZoom } from "@/apps/workspace/modules/ui-editor/editors/useSurfaceViewportZoom";
import { editorSidebarCssWidth, useEditorSidebarWidth } from "@/apps/workspace/components/ui/EditorSidebar";
import {
    CANVAS_CORNER_CHROME_MAX_WIDTH,
    EDITOR_SIDEBAR_INSET_PROPERTY,
    CANVAS_SIDEBAR_INSET_PADDING,
} from "@/lib/components/layout/editorSidebarInset";
import { SurfaceZoomMenu } from "@/apps/workspace/modules/ui-editor/editors/SurfaceZoomMenu";
import { useSurfaceCanvasContextMenu } from "@/apps/workspace/modules/ui-editor/editors/useSurfaceCanvasContextMenu";
import { useSurfaceImageDrop } from "@/apps/workspace/modules/ui-editor/editors/useSurfaceImageDrop";
import { useSurfaceDoubleClick } from "@/apps/workspace/modules/ui-editor/editors/useSurfaceDoubleClick";
import { useSurfaceInteractionCropDimming } from "@/apps/workspace/modules/ui-editor/editors/useSurfaceInteractionCropDimming";
import {
    SurfaceEditorToolbarButton,
    SurfaceEditorToolbarButtonGroup,
    SurfaceEditorToolbarSegButton,
} from "@/apps/workspace/modules/ui-editor/editors/SurfaceEditorToolbarButtonGroup";
import { SurfaceSnapSettingsTrigger } from "@/apps/workspace/modules/ui-editor/editors/SurfaceSnapSettingsMenu";
import { SurfaceGridOverlay } from "@/apps/workspace/modules/ui-editor/editors/SurfaceGridOverlay";
import { SurfaceAlignTrigger } from "@/apps/workspace/modules/ui-editor/editors/SurfaceAlignMenu";
import { SurfacePreviewFramesTrigger } from "@/apps/workspace/modules/ui-editor/editors/SurfacePreviewFramesMenu";
import { SurfacePreviewFramesReadout } from "@/apps/workspace/modules/ui-editor/editors/SurfacePreviewFramesReadout";
import { SurfaceReferenceLayersTrigger } from "@/apps/workspace/modules/ui-editor/editors/SurfaceReferenceLayersMenu";
import {
    SurfaceReferenceLayer,
    SurfaceReferenceLayersReadout,
} from "@/apps/workspace/modules/ui-editor/editors/SurfaceReferenceLayer";
import {
    listGameUiReferenceCandidates,
    planGameUiReferenceLayers,
    type GameUiReferenceCandidate,
    type GameUiReferenceLayer,
    type GameUiReferencePlan,
} from "@/lib/ui-editor/preview/gameUiReferenceLayers";
import { SurfaceOffPageVeil, SurfaceStageBacking } from "@/apps/workspace/modules/ui-editor/editors/SurfaceOffPageVeil";
import { getEditorSurfaceStyle } from "@/apps/workspace/modules/ui-editor/editors/editorSurfaceStyle";
import {
    readProjectMobileOrientation,
    readProjectStageFit,
    readProjectViewportConfig,
} from "@/apps/workspace/modules/ui-editor/editors/projectMobileOrientation";
import { SurfacePreviewFramesOverlay } from "@/lib/ui-editor/preview/SurfacePreviewFramesOverlay";
import { listInsertPaletteModules } from "@/lib/ui-editor/widget-modules/insertPalette";
import { MOVEABLE_DOUBLE_CLICK_TARGET_SELECTOR } from "@/lib/ui-editor/interaction/surfaceInlineTextEditActivation";
import {
    debugUIDoubleClick,
    describeDoubleClickTarget,
} from "@/lib/ui-editor/interaction/doubleClickDebug";
import { useRegistry } from "@/apps/workspace/registry";
import { useSurfaceTabSelection } from "./useSurfaceTabSelection";
import { showGameUiInStoryPreview } from "@/apps/workspace/modules/story/scene-editor/preview/showGameUiInStoryPreview";
import { storyPreviewCanShowSlot } from "@/apps/workspace/modules/story/scene-editor/preview/storyPreviewSlotRows";
import { readRectInArea } from "@/apps/workspace/modules/story/scene-editor/preview/storyPreviewFloatGeometry";
import {
    createComponentDocumentServiceAdapter,
    getComponentEditorSurfaceId,
    getComponentTabId,
} from "./componentEditorAdapter";
import { isComponentEditorRootElement } from "@/lib/ui-editor/componentEditorRoot";
import { insertToolCanPlace } from "@/lib/ui-editor/tree/resolveAddTarget";
import {
    cancelElementBindingSession,
    cancelElementBindingSessionById,
    completeElementBindingSessionForSession,
    readElementBindingSession,
    subscribeElementBindingSession,
} from "@/apps/workspace/modules/blueprint-lite/elementBindingSession";
import type { EditorLayout } from "@/apps/workspace/registry/types";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { useBrandPaletteRevision } from "@/lib/ui-editor/runtime/useBrandPaletteRevision";
import { CANVAS_SCALE_PROPERTY } from "@/styles/transparencyBackdrop";
import type { UIEditorReadOnly } from "@/lib/ui-editor/interaction/readOnlyInteraction";
import { isMacPlatform } from "@/lib/app/platform";
import { formatKeybinding } from "@/lib/workspace/services/ui/keybindingFormat";
import { DetachedTitleBarControls, useDetachedTitleBar, useIsDetachedHost } from "@/lib/components/layout";
import { UI_SURFACE_EDITOR_WINDOWS_OFFERED, useDetachUiSurfaceEditor } from "@/apps/workspace/detached/detachUiSurfaceEditor";
import { showUiSurfaceEditorTab } from "../openUiSurfaceEditorTab";
import { interfaceDocumentFreezeScope } from "../uiFreezeScope";

const SURFACE_TAB_PREFIX = "ui-editor:surface:";
const NO_REFERENCE_CANDIDATES: readonly GameUiReferenceCandidate[] = [];
const NO_REFERENCE_PLAN: GameUiReferencePlan = { below: [], above: [] };
const getSurfaceTabId = (targetSurfaceId: string) => `${SURFACE_TAB_PREFIX}${targetSurfaceId}`;

function findEditorGroupIdByTabId(layout: EditorLayout, tabId: string): string | null {
    if ("tabs" in layout) {
        return layout.tabs.some(tab => tab.id === tabId) ? layout.id : null;
    }
    return findEditorGroupIdByTabId(layout.first, tabId) ?? findEditorGroupIdByTabId(layout.second, tabId);
}

/**
 * The title bar of a detached interface editor.
 *
 * Docked, the tab strip is this editor's title and this renders nothing. Detached, the window is
 * frameless like every Studio window, so this row does the OS frame's work: it is the drag region,
 * it leaves the macOS traffic lights their space, and off macOS it carries the window buttons.
 * Rendered before either body so a surface that cannot be found still has a window that can be
 * moved and closed.
 */
function SurfaceEditorWindowHeader({ title }: { title: string }) {
    const detachedTitleBar = useDetachedTitleBar();
    if (!detachedTitleBar.isDetached) {
        return null;
    }
    return (
        <header
            className={`flex h-10 min-h-10 shrink-0 items-center gap-2 border-b border-edge bg-surface px-3 ${
                detachedTitleBar.rowProps.className ?? ""
            }`}
            style={detachedTitleBar.rowProps.style}
        >
            <PanelsTopLeft className="h-4 w-4 shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{title}</span>
            <DetachedTitleBarControls />
        </header>
    );
}

export function UISurfaceEditorTab({ tabId, payload, active }: EditorComponentProps<{ surfaceId?: string; componentId?: string }>) {
    const { t } = useTranslation();
    // A detached window has nowhere further out to go, so its toolbar draws no pop-out control.
    const isDetachedHost = useIsDetachedHost();
    const detachSurfaceEditor = useDetachUiSurfaceEditor();
    const componentId = payload?.componentId;
    const isComponentEdit = Boolean(componentId);
    const baseSurfaceId = payload?.surfaceId;
    const { runtimeBridge, stateService, documentService: baseDocumentService, uiService } = useUISurfaceEditorServices();
    const documentService = useMemo(() => {
        if (!baseDocumentService || !componentId) {
            return baseDocumentService;
        }
        return createComponentDocumentServiceAdapter(baseDocumentService, componentId);
    }, [baseDocumentService, componentId]);
    const surfaceId = componentId ? getComponentEditorSurfaceId(componentId) : baseSurfaceId;
    const { context, workspace } = useWorkspace();
    const { editorLayout, openEditorTab, setActiveEditorTab } = useRegistry();
    const localBlueprint = useMemo(
        () => context?.services.get<LocalBlueprintService>(Services.LocalBlueprint) ?? null,
        [context],
    );
    const historyService = useMemo(
        () => context?.services.get<UIEditorHistoryService>(Services.UIEditorHistory) ?? null,
        [context],
    );
    const inputDialog = useMemo(() => (uiService ? createInputDialog(uiService) : null), [uiService]);
    const graphService = useMemo(() => context?.services.get<UIGraphService>(Services.UIGraph) ?? null, [context]);
    const [graphVersion, setGraphVersion] = useState(0);
    useEffect(() => {
        if (!graphService) {
            return undefined;
        }
        return graphService.onGraphsChanged(() => {
            setGraphVersion(v => v + 1);
        });
    }, [graphService]);

    const tool = useEditorToolState(stateService);
    const viewport = useViewportTransform(stateService);
    const smartSnapEnabled = useSmartSnapEnabled(stateService);
    const smartSnapDetail = useSmartSnapDetailSettings(stateService);
    const gridSpacing = useGridSpacing(stateService);
    const gridStyle = useGridStyle(stateService);
    const previewAspectId = usePreviewAspectId(stateService);
    const previewSafeAreaId = usePreviewSafeAreaId(stateService);
    const referenceSlotIds = usePreviewReferenceSlotIds(stateService);
    // What the shells lock to, which is what decides which edge a device inset lands on.
    const mobileOrientation = readProjectMobileOrientation(context);
    // Whether the build letterboxes or crops; both frames read differently under `cover`.
    const stageFit = readProjectStageFit(context);
    const { surface, documentVersion } = useSurfaceDocument(surfaceId, stateService, documentService);
    /**
     * A palette edit repaints the canvas for the same reason a document edit does, and is invisible
     * for the opposite one: `nlbrand:` colours are resolved while the tree is built, so the document
     * version does not move and the memo below would hand back the tree it built against the old
     * palette. Measured: editing the primary colour left the canvas on the previous colour until an
     * unrelated re-render, which reads as "the link does not work".
     */
    const brandRevision = useBrandPaletteRevision();
    const widgetModules = useMemo(() => listInsertPaletteModules(surface), [surface]);
    /**
     * The other Game UI the game draws together with this surface, offered on the canvas as a faint
     * reference. Only a Game UI surface has any: a page is not composed with the stage slots, and a
     * component is drawn wherever it is placed.
     */
    const showsGameUiReferences = !isComponentEdit && surface?.kind === "stageSurface";
    const referenceCandidates = useMemo(
        () =>
            showsGameUiReferences && surface && baseDocumentService
                ? listGameUiReferenceCandidates(baseDocumentService.getDocument(), surface)
                : NO_REFERENCE_CANDIDATES,
        [baseDocumentService, documentVersion, showsGameUiReferences, surface],
    );
    const referencePlan = useMemo(
        () =>
            showsGameUiReferences && surface && baseDocumentService
                ? planGameUiReferenceLayers(baseDocumentService.getDocument(), surface, referenceSlotIds)
                : NO_REFERENCE_PLAN,
        [baseDocumentService, documentVersion, referenceSlotIds, showsGameUiReferences, surface],
    );
    const deferredDocumentVersion = useDeferredValue(documentVersion);
    const deferredGraphVersion = useDeferredValue(graphVersion);
    const [bindingSession, setBindingSession] = useState(readElementBindingSession());
    const [selectionVersion, setSelectionVersion] = useState(0);
    const bindingAutoCancelTimerRef = useRef<number | null>(null);

    const clearPendingBindingAutoCancel = useCallback(() => {
        if (bindingAutoCancelTimerRef.current == null) {
            return;
        }
        window.clearTimeout(bindingAutoCancelTimerRef.current);
        bindingAutoCancelTimerRef.current = null;
    }, []);

    useEffect(() => subscribeElementBindingSession(() => setBindingSession(readElementBindingSession())), []);
    useEffect(() => {
        if (!stateService) {
            return undefined;
        }
        return stateService.on("selectionChanged", () => setSelectionVersion(v => v + 1));
    }, [stateService]);

    // The one shared selection belongs to whichever surface tab is on screen; a hidden tab only
    // remembers what was its own, so switching back hands that back. See `useSurfaceTabSelection`.
    useSurfaceTabSelection({ stateService, documentService, surfaceId: surface?.id, active });

    const surfaceDiagnostics = useMemo(() => {
        if (!documentService || !surface) {
            return [];
        }
        const bp = graphService?.getDocument().blueprintDocument;
        return collectSurfaceDiagnostics(documentService.getDocument(), surface.id, { blueprintDocument: bp });
    }, [documentService, surface, graphService, deferredDocumentVersion, deferredGraphVersion]);

    const surfaceLevelDiagnosticMessages = useMemo(
        () => surfaceDiagnostics.filter(d => !d.elementId).map(d => d.message),
        [surfaceDiagnostics],
    );

    // A component editor answers too: an Element card on a definition's blueprint is bound to an
    // element of the definition by picking it here, and the picker stores it under the definition's
    // own surface (`withPickedElement`).
    const activeBindingSession =
        bindingSession && surface && bindingSession.surfaceId === surface.id ? bindingSession : null;

    const returnToBindingBlueprint = useCallback(
        (blueprintTabId: string) => {
            const sourceGroupId = findEditorGroupIdByTabId(editorLayout, blueprintTabId);
            if (sourceGroupId) {
                setActiveEditorTab(blueprintTabId, sourceGroupId);
            }
        },
        [editorLayout, setActiveEditorTab],
    );

    useEffect(() => {
        clearPendingBindingAutoCancel();
        if (!activeBindingSession) {
            return undefined;
        }
        const sessionId = activeBindingSession.id;
        return () => {
            clearPendingBindingAutoCancel();
            bindingAutoCancelTimerRef.current = window.setTimeout(() => {
                bindingAutoCancelTimerRef.current = null;
                cancelElementBindingSessionById(sessionId);
            }, 0);
        };
    }, [activeBindingSession?.id, clearPendingBindingAutoCancel]);

    const bindingSelection = useMemo(() => {
        if (!activeBindingSession || !stateService || !documentService) {
            return null;
        }
        const sel = stateService.getSelection();
        if (!isUIElementSelection(sel)) {
            return null;
        }
        const data = sel.data;
        if (data.surfaceId !== activeBindingSession.surfaceId || data.elementIds.length !== 1) {
            return null;
        }
        const elementId = data.primaryId ?? data.elementIds[0];
        const element = documentService.getDocument().elements[elementId];
        if (!element || element.type === "nl.root" || isComponentEditorRootElement(element)) {
            return null;
        }
        return { elementId: element.id, elementType: element.type, label: element.name || element.type };
    }, [activeBindingSession, documentService, selectionVersion, stateService]);

    const handleConfirmElementBinding = useCallback(() => {
        if (!activeBindingSession || !stateService || !documentService) {
            return;
        }
        const sel = stateService.getSelection();
        if (!isUIElementSelection(sel)) {
            return;
        }
        const data = sel.data;
        if (data.surfaceId !== activeBindingSession.surfaceId || data.elementIds.length !== 1) {
            return;
        }
        const elementId = data.primaryId ?? data.elementIds[0];
        const element = documentService.getDocument().elements[elementId];
        if (!element || element.type === "nl.root" || isComponentEditorRootElement(element)) {
            return;
        }
        clearPendingBindingAutoCancel();
        completeElementBindingSessionForSession(activeBindingSession, {
            surfaceId: activeBindingSession.surfaceId,
            elementId: element.id,
            elementType: element.type,
        });
        returnToBindingBlueprint(activeBindingSession.blueprintTabId);
    }, [activeBindingSession, clearPendingBindingAutoCancel, documentService, returnToBindingBlueprint, stateService]);

    const handleCancelElementBinding = useCallback(() => {
        clearPendingBindingAutoCancel();
        if (!activeBindingSession) {
            cancelElementBindingSession();
            return;
        }
        const blueprintTabId = activeBindingSession.blueprintTabId;
        cancelElementBindingSession();
        returnToBindingBlueprint(blueprintTabId);
    }, [activeBindingSession, clearPendingBindingAutoCancel, returnToBindingBlueprint]);

    const layoutInteractionHints = useMemo(
        () =>
            surfaceDiagnostics
                .filter(d => d.elementId && (d.source === "layout" || d.source === "interaction"))
                .map(d => ({ elementId: d.elementId!, label: d.message })),
        [surfaceDiagnostics],
    );
    useDocumentDirtyIndicator(documentService, uiService, tabId);

    const { menuState, showMenu, hideMenu } = useContextMenu();

    const editorRootRef = useRef<HTMLDivElement | null>(null);
    const toolbarRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLDivElement | null>(null);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const doubleClickMouseDownRef = useRef<{
        time: number;
        x: number;
        y: number;
        button: number;
    } | null>(null);
    const focusSurfaceEditor = useCallback(() => {
        uiService?.focus.setFocus(FocusArea.Editor, tabId);
    }, [tabId, uiService]);

    /**
     * Move this editor out of the tab strip and into a window of its own.
     *
     * The same route the interface panel and every other entry into a surface take, so the window
     * is keyed, named and restored exactly like one opened from outside. A component editor is
     * keyed by its definition, the surface editor by its surface; the payload carries whichever one
     * this tab is editing.
     */
    const detachToOwnWindow = useCallback(() => {
        if (isDetachedHost || !surfaceId) {
            return;
        }
        detachSurfaceEditor({
            surfaceId: isComponentEdit ? undefined : surfaceId,
            componentId,
            title: surface?.name,
        });
    }, [componentId, detachSurfaceEditor, isComponentEdit, isDetachedHost, surface?.name, surfaceId]);

    // The interface editor's canvas is the case the frozen workspace was described by: *"select an
    // element and read its properties, but not modify or move it"*. This is the only place the freeze
    // enters the canvas - everything below `lib/ui-editor` takes a plain `readOnly` and knows nothing
    // about version control.
    const freeze = useFreezeGuard(interfaceDocumentFreezeScope());
    // A separate question from the freeze above, and it reaches exactly one control: the canvas
    // launch button. Main refuses every launch for a project that arrived from elsewhere, so the
    // button is greyed rather than left to hand over a request that comes back refused. Affordance
    // only - nothing here enforces anything, and the tip says which of the two causes applies.
    const distrusted = useProjectDistrusted();
    const distrustedTitle = useProjectDistrustedReason();
    const readOnly = useMemo<UIEditorReadOnly>(
        () => ({ active: freeze.frozen, reason: freeze.reason }),
        [freeze.frozen, freeze.reason],
    );

    // Opening an interface shows all of it: the canvas is fitted to the free part of the editing
    // area and centred there, and keeps answering whichever mode is in force while that area
    // changes size - until the author zooms, pans or types a number, after which the view is theirs
    // and only the zoom menu in the tool bar below puts it back on a mode.
    const outlineWidth = useEditorSidebarWidth("uiOutline");
    const zoom = useSurfaceViewportZoom({
        stateService,
        surfaceId,
        designSize: surface?.designSize,
        viewportRef,
        active,
        enabled: Boolean(surface && stateService),
        outlineWidth,
    });

    const { createElementAtClientPoint, layoutAtClientPoint, surfaceImageDropTargetProps, surfaceImageDropOverlayClass } =
        useSurfaceImageDrop({
            viewportRef,
            viewport,
            documentService,
            surface,
            stateService,
            workspaceContext: context,
        });

    const { menuItems, handleCanvasContextMenu } = useSurfaceCanvasContextMenu({
        surface,
        documentService,
        stateService,
        uiService,
        localBlueprint,
        widgetModules,
        inputDialog,
        createElementAtClientPoint,
        layoutAtClientPoint,
        allowAddSelectionToComponentLibrary: !isComponentEdit,
        showMenu,
        hideMenu,
    });

    const requestRenamePrimary = useCallback(() => {
        if (!stateService || !documentService || !surface || !inputDialog) {
            return;
        }
        const sel = stateService.getSelection();
        if (!isUIElementSelection(sel)) {
            return;
        }
        const data = sel.data;
        if (data.surfaceId !== surface.id || data.elementIds.length !== 1) {
            return;
        }
        const pid = data.primaryId ?? data.elementIds[0];
        const el = documentService.getDocument().elements[pid];
        // A component's frame is named like any layer; only a page's own root has no name to edit.
        if (!el || el.type === "nl.root") {
            return;
        }
        void inputDialog.showRenameDialog(el.name ?? el.type ?? t("uiEditor.editor.layerFallback"), "layer").then(name => {
            if (name) {
                documentService.renameElement(pid, name);
            }
        });
    }, [documentService, inputDialog, stateService, surface, t]);

    useUiClipboardSync(Boolean(surface && documentService));

    // The zoom keys: = and - step about the middle of the free canvas, Shift+0 is 100%, Shift+1 fits
    // the page, Shift+2 frames the selection.
    // Read through a ref: `zoom` is a new object every render, and the keybindings re-register
    // whenever the actions they are handed change.
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const zoomActions = useMemo<UIEditorZoomActions | null>(() => {
        if (!stateService) {
            return null;
        }
        return {
            zoomBy: factor => zoomRef.current.setZoomScale(stateService.getViewportTransform().scale * factor),
            zoomTo: scale => zoomRef.current.setZoomScale(scale),
            fit: () => zoomRef.current.applyFitMode("contain"),
            toSelection: () => {
                const container = viewportRef.current;
                const selection = stateService.getSelection();
                if (!container || !isUIElementSelection(selection) || selection.data.surfaceId !== surface?.id) {
                    return;
                }
                const boxes = selection.data.elementIds
                    .map(id => container.querySelector(`[data-ui-element-id="${id}"]`)?.getBoundingClientRect())
                    .filter((box): box is DOMRect => Boolean(box && box.width > 0 && box.height > 0));
                if (boxes.length === 0) {
                    return;
                }
                const origin = container.getBoundingClientRect();
                const current = stateService.getViewportTransform();
                // The selection's box in design pixels, from its box on screen.
                const toSurfaceX = (x: number) => (x - origin.left - current.offsetX) / current.scale;
                const toSurfaceY = (y: number) => (y - origin.top - current.offsetY) / current.scale;
                const left = toSurfaceX(Math.min(...boxes.map(box => box.left)));
                const top = toSurfaceY(Math.min(...boxes.map(box => box.top)));
                const right = toSurfaceX(Math.max(...boxes.map(box => box.right)));
                const bottom = toSurfaceY(Math.max(...boxes.map(box => box.bottom)));
                const margin = 0.8;
                const scale = Math.max(
                    SURFACE_ZOOM_MIN_SCALE,
                    Math.min(SURFACE_ZOOM_MAX_SCALE, Math.min((origin.width * margin) / (right - left), (origin.height * margin) / (bottom - top))),
                );
                stateService.updateViewport({
                    scale,
                    offsetX: origin.width / 2 - ((left + right) / 2) * scale,
                    offsetY: origin.height / 2 - ((top + bottom) / 2) * scale,
                });
            },
        };
    }, [stateService, surface?.id]);

    useUIEditorKeybindings({
        zoom: zoomActions,
        tabId,
        surfaceId: surface?.id,
        enabled: Boolean(surface && documentService && stateService && localBlueprint),
        contextMenuOpen: menuState.visible,
        onCloseContextMenu: hideMenu,
        documentService,
        localBlueprint,
        historyService,
        stateService,
        uiService,
        requestRenamePrimary,
        readOnly,
    });

    const hostAdapter = useMemo<UIHostAdapter>(() => {
        return {
            host: surface?.host ?? "app",
            editorStateService: stateService ?? undefined,
            editorDocumentService: documentService ?? undefined,
            // Beside the two services rather than anywhere else, because those two ARE the write
            // path a widget renderer can reach from inside its own markup - see
            // `resolveInlineTextEditHost`, which reads all three together.
            editorReadOnly: readOnly,
        };
    }, [documentService, readOnly, stateService, surface?.host]);

    /**
     * What is on the canvas is the game, so `ui.reduceMotion` must not reach it.
     *
     * The same pair the story preview's stage carries (`NlrStageLayer`), for the same reason
     * styles.css gives for exempting it: a transition an author is prevented from seeing is one they
     * cannot tune. `nl-motion-keep` lifts the surface out of the CSS blanket, and
     * `reducedMotion="never"` lifts it out of the MotionConfig in `lib/renderApp` - the widget
     * renderers animate their appearance transitions from framer-motion, where no CSS rule reaches,
     * and that half is most of what the canvas moves.
     *
     * Here rather than inside `renderSurface`: the page thumbnails and the component library go
     * through that same method, and a panel of thirty cards all moving at once is one of the reasons
     * somebody turns the setting on in the first place.
     */
    const surfaceContent = useMemo(() => {
        if (!surfaceId || !runtimeBridge || !documentService) {
            return null;
        }
        const style = getEditorSurfaceStyle(surface, isComponentEdit);
        // On the surface root, not on the canvas node above it: the reference frames and the layout
        // diagnostic markers beside it are Studio chrome, and stay calm with the rest of the window.
        const className = "relative nl-motion-keep";
        const rendered = isComponentEdit
            ? runtimeBridge.renderDocumentSurface({
                document: documentService.getDocument(),
                // A Page widget in the definition draws a project page, whose elements this
                // editor's own document does not carry.
                pageDocument: baseDocumentService?.getDocument(),
                surfaceId,
                hostAdapter,
                className,
                style,
            })
            : runtimeBridge.renderSurface({
                surfaceId,
                hostAdapter,
                className,
                style,
            });
        if (!rendered) {
            return null;
        }
        // Renders no node of its own, so the canvas keeps the shape the interaction layer measures.
        return <MotionConfig reducedMotion="never">{rendered}</MotionConfig>;
    }, [baseDocumentService, documentService, isComponentEdit, runtimeBridge, surface, surfaceId, hostAdapter, documentVersion, brandRevision]);

    const applyTool = useCallback(
        (nextTool: UITool) => {
            if (!stateService) return;
            stateService.setTool(nextTool);
        },
        [stateService]
    );

    const handleSelectTool = useCallback(() => applyTool({ kind: "select" }), [applyTool]);
    const handlePanTool = useCallback(() => applyTool({ kind: "pan" }), [applyTool]);
    const handleToggleSmartSnap = useCallback(() => {
        if (!stateService) {
            return;
        }
        stateService.setSmartSnapEnabled(!stateService.getSmartSnapEnabled());
    }, [stateService]);
    const devModeService = useMemo(() => {
        if (!context) {
            return null;
        }
        return context.services.get<DevModeService>(Services.DevMode);
    }, [context]);
    const handleStartCurrentSurface = useCallback(() => {
        if (isComponentEdit || !surfaceId || !devModeService || !workspace) {
            return;
        }
        void (async () => {
            try {
                await flushUIDocAndGraphIfDirty(workspace);
            } catch (e) {
                console.error("[DevMode] flush before launch failed", e);
            }
            // The canvas launch button is the one that carries the canvas's own reference frame
            // across. The top bar's Run is "play it as the player gets it" and passes nothing, so
            // the two launches stay meaningfully different.
            await devModeService.launch({
                kind: "surface",
                surfaceId,
                safeAreaId: previewSafeAreaId,
                mobileOrientation,
                viewport: readProjectViewportConfig(context),
            });
        })();
    }, [context, devModeService, isComponentEdit, mobileOrientation, previewSafeAreaId, surfaceId, workspace]);

    /**
     * The Game UI slot this surface fills, which the story's live preview can show at a row - the
     * way to see a dialogue box with a real line in it without starting Dev Mode. A page is not drawn
     * with the stage, and a component is drawn wherever it is placed.
     */
    const livePreviewSlotId = !isComponentEdit && surface?.kind === "stageSurface" ? surface.mount.slotId : null;
    const handleShowInLivePreview = useCallback(() => {
        if (!context || !uiService || !livePreviewSlotId) {
            return;
        }
        void showGameUiInStoryPreview({
            context,
            slotId: livePreviewSlotId,
            groupId: findEditorGroupIdByTabId(uiService.getStore().getEditorLayout(), tabId),
            // A window opened for the first time sits over the canvas, under its toolbar: the bottom
            // corner is where a dialogue box is being edited.
            anchor: area => {
                const canvas = readRectInArea(editorRootRef.current, area);
                const toolbar = readRectInArea(toolbarRef.current, area);
                if (!canvas) {
                    return null;
                }
                const top = toolbar ? Math.max(canvas.y, toolbar.y + toolbar.height) : canvas.y;
                return { ...canvas, y: top, height: canvas.y + canvas.height - top };
            },
        }).then(result => {
            if (result === "noRow") {
                uiService.notifications.info(t("uiEditor.editor.livePreviewNoRow"));
            }
        }).catch(error => {
            console.error("[UIEditor] showing the surface in the live preview failed", error);
        });
    }, [context, livePreviewSlotId, t, tabId, uiService]);

    const handleOpenSurfaceEditor = useCallback(
        (targetSurfaceId: string) => {
            const targetSurface = baseDocumentService?.getDocument().surfaces.find(next => next.id === targetSurfaceId);
            if (!targetSurface) {
                return;
            }
            showUiSurfaceEditorTab({
                id: getSurfaceTabId(targetSurface.id),
                title: targetSurface.name,
                icon: <PanelsTopLeft className="w-4 h-4" />,
                component: UISurfaceEditorTab,
                payload: { surfaceId: targetSurface.id },
                closable: true,
                modified: false,
            }, openEditorTab);
        },
        [baseDocumentService, openEditorTab],
    );

    const handleOpenComponentEditor = useCallback(
        (targetComponentId: string) => {
            const component = baseDocumentService?.getComponent(targetComponentId);
            if (!component) {
                return;
            }
            showUiSurfaceEditorTab({
                id: getComponentTabId(component.id),
                title: component.name,
                icon: <PanelsTopLeft className="w-4 h-4" />,
                component: UISurfaceEditorTab,
                payload: { componentId: component.id },
                closable: true,
                modified: false,
            }, openEditorTab);
        },
        [baseDocumentService, openEditorTab],
    );

    useSurfaceInteractionCropDimming({
        surfaceId,
        stateService,
        canvasRef,
        documentVersion,
    });

    const handleSurfaceDoubleClick = useSurfaceDoubleClick({
        surfaceId: surfaceId ?? "",
        tool,
        stateService,
        documentService,
        readOnly,
    });

    /**
     * Say which stack a scope-less undo means while this surface is the one on screen.
     *
     * Every other editor claims this on editor focus, through `useHistoryScope`. This one owns its
     * stack through {@link UIEditorHistoryService} instead and so claimed nothing at all - which the
     * canvas never noticed, because its own `mod+z` addresses the surface directly, but the Edit
     * menu and the shell keybinding both read the active scope and were therefore answering for the
     * project stack whatever the author had open.
     *
     * Keyed on `active` rather than on focus: an edit made in the property inspector belongs to the
     * surface being shown, and by then focus is on the panel rather than on the canvas. A component
     * tab claims its definition's stack, which is the one its edits land in (`uiEditorHistoryScope`).
     *
     * The focus claim on top covers the detached window: there the tab stays `active` while the
     * author works in the workspace, so clicking back into this canvas has to put the scope back on
     * the stack this editor undoes - being shown is no longer the same as being the one in use.
     */
    useEffect(() => {
        if (!historyService || !surfaceId || !active || !context) {
            return undefined;
        }
        const history = context.services.get<HistoryService>(Services.History);
        const scopeId = uiEditorHistoryScope(surfaceId);
        history.setActiveScope(scopeId);
        const stopFocusClaim = uiService?.focus.onFocusChange(focus => {
            if (focus.area === FocusArea.Editor && focus.targetId === tabId) {
                history.setActiveScope(scopeId);
            }
        });
        return () => {
            stopFocusClaim?.();
            if (history.getActiveScopeId() === scopeId) {
                history.setActiveScope(null);
            }
        };
    }, [active, context, historyService, surfaceId, tabId, uiService]);

    // The insert tool is the workspace's rather than this tab's, so one armed on a page is still armed
    // when the author switches here. A component's editor places no component, and one whose root holds
    // nothing places nothing at all; such a tool is put down when the tab is shown, instead of staying
    // lit in the bar over a canvas where every drag creates nothing.
    useEffect(() => {
        if (!active || !stateService || !documentService || !surfaceId) {
            return;
        }
        const current = stateService.getTool();
        if (current.kind === "insert" && !insertToolCanPlace(documentService.getDocument(), surfaceId, current)) {
            stateService.setTool({ kind: "select" });
        }
    }, [active, documentService, stateService, surfaceId]);

    useEffect(() => {
        const root = editorRootRef.current;
        // These are document-level capture listeners; a kept-alive tab stays mounted while hidden, so
        // only the visible surface editor should listen — otherwise every hidden editor runs its
        // handler on every app-wide mousedown/dblclick.
        if (!root || !active) {
            return undefined;
        }
        const shouldHandleEditorClick = (event: MouseEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) {
                debugUIDoubleClick("document dblclick ignored no element target", {});
                return false;
            }
            const isInsideEditor = root.contains(target);
            const isMoveableTarget = Boolean(target.closest(MOVEABLE_DOUBLE_CLICK_TARGET_SELECTOR));
            debugUIDoubleClick("document editor click candidate", {
                target: describeDoubleClickTarget(target),
                isInsideEditor,
                isMoveableTarget,
                clientX: event.clientX,
                clientY: event.clientY,
            });
            return isInsideEditor || isMoveableTarget;
        };

        const handleNativeDoubleClick = (event: MouseEvent) => {
            if (!shouldHandleEditorClick(event)) {
                return;
            }
            debugUIDoubleClick("native dblclick handled", {
                clientX: event.clientX,
                clientY: event.clientY,
            });
            handleSurfaceDoubleClick(event);
        };

        const handleMouseDown = (event: MouseEvent) => {
            if (event.button !== 0 || !shouldHandleEditorClick(event)) {
                doubleClickMouseDownRef.current = null;
                return;
            }

            const now = event.timeStamp || performance.now();
            const previous = doubleClickMouseDownRef.current;
            doubleClickMouseDownRef.current = {
                time: now,
                x: event.clientX,
                y: event.clientY,
                button: event.button,
            };
            if (!previous || previous.button !== event.button) {
                return;
            }

            const dt = now - previous.time;
            const dx = event.clientX - previous.x;
            const dy = event.clientY - previous.y;
            const closeEnough = dx * dx + dy * dy <= 64;
            if (dt < 80 || dt > 500 || !closeEnough) {
                return;
            }

            doubleClickMouseDownRef.current = null;
            debugUIDoubleClick("manual doubleclick handled", {
                dt,
                dx,
                dy,
                clientX: event.clientX,
                clientY: event.clientY,
            });
            handleSurfaceDoubleClick(event);
        };

        // The document this canvas is actually drawn in. In a detached window that is the popup's
        // document, not the workspace's: a listener on the workspace's never hears the double click
        // the author makes over there.
        const ownerDocument = root.ownerDocument;
        ownerDocument.addEventListener("mousedown", handleMouseDown, true);
        ownerDocument.addEventListener("dblclick", handleNativeDoubleClick, true);
        return () => {
            ownerDocument.removeEventListener("mousedown", handleMouseDown, true);
            ownerDocument.removeEventListener("dblclick", handleNativeDoubleClick, true);
        };
    }, [handleSurfaceDoubleClick, active]);

    // `stateService` is null only while the workspace context is, and `surface` is read through
    // that same context - so a surface implies a state service. Guarding both here is what lets the
    // toolbar below use it without a null branch: the alternative is a disabled twin control that
    // can never render but still has to be written, styled and translated.
    if (!surface || !stateService) {
        return (
            <div className="flex h-full flex-col overflow-hidden">
                <SurfaceEditorWindowHeader
                    title={isComponentEdit ? t("uiEditor.editor.componentNotFound") : t("uiEditor.editor.interfaceNotFound")}
                />
                <div className="flex flex-1 items-center justify-center text-sm text-fg-subtle">
                    {isComponentEdit ? t("uiEditor.editor.componentNotFound") : t("uiEditor.editor.interfaceNotFound")}
                </div>
            </div>
        );
    }

    const referenceLayers: readonly GameUiReferenceLayer[] = [...referencePlan.below, ...referencePlan.above];
    const renderReferenceLayers = (layers: readonly GameUiReferenceLayer[]) =>
        runtimeBridge && baseDocumentService
            ? layers.map(layer => (
                  <SurfaceReferenceLayer
                      key={`${layer.slotId}:${layer.surfaceId}`}
                      runtimeBridge={runtimeBridge}
                      slotId={layer.slotId}
                      surfaceId={layer.surfaceId}
                      contentRevision={baseDocumentService.getSurfaceContentRevision(layer.surfaceId)}
                      brandRevision={brandRevision}
                  />
              ))
            : null;

    const transformStyle = {
        transform: `translate(${viewport.offsetX}px, ${viewport.offsetY}px) scale(${viewport.scale})`,
        transformOrigin: "top left" as const,
        // Read by the component frame's squares, which stay screen-sized under any zoom.
        [CANVAS_SCALE_PROPERTY]: viewport.scale,
    } as CSSProperties;

    return (
        // A component being edited is the same canvas answering a different question, so the two
        // read as different topics even though the editor is one component.
        <div
            className="flex h-full flex-col overflow-hidden border border-edge"
            data-tour="workspace-ui-editor"
            data-help-topic={isComponentEdit ? "uiComponents" : "uiSurfaces"}
        >
            {/* Only in a detached window; the tab strip is this editor's title when docked. */}
            <SurfaceEditorWindowHeader title={surface.name} />
            <div className="flex min-h-0 flex-1 overflow-hidden">
                <WidgetRuntimeStateProvider key={surface.id}>
                {/* `nl-canvas-surface`: under a wallpaper the canvas around the page is the wallpaper,
                    as the blueprint canvas is; the page keeps the stage colour (`SurfaceStageBacking`). */}
                <div
                    ref={editorRootRef}
                    className="nl-canvas-surface relative flex-1 bg-surface-canvas"
                    style={{
                        [EDITOR_SIDEBAR_INSET_PROPERTY]: zoom.outlineCollapsed
                            ? "0px"
                            : editorSidebarCssWidth("uiOutline", outlineWidth),
                    } as CSSProperties}
                    onContextMenu={handleCanvasContextMenu}
                    onMouseDownCapture={focusSurfaceEditor}
                    onFocusCapture={focusSurfaceEditor}
                >
                    <SurfaceOutlinePanel
                        surfaceId={surface.id}
                        stateService={stateService}
                        documentService={documentService}
                        uiService={uiService}
                        localBlueprint={localBlueprint}
                        inputDialog={inputDialog}
                        allowAddSelectionToComponentLibrary={!isComponentEdit}
                        readOnly={readOnly}
                    />

                    {/* Top toolbar. Kept to the canvas the outline leaves free, wrapping onto a second
                        row rather than covering the outline's title row when that is too narrow. */}
                    <div
                        ref={toolbarRef}
                        className="absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-2 rounded-md border border-edge-strong bg-surface-canvas/80 px-2 py-1"
                        style={{ maxWidth: CANVAS_CORNER_CHROME_MAX_WIDTH }}
                    >
                        <SurfaceEditorToolbarButton
                            active={tool.kind === "select"}
                            onClick={handleSelectTool}
                            data-tip={t("uiEditor.editor.selectTool")} aria-label={t("uiEditor.editor.selectTool")}
                        >
                            <MousePointer2 className="w-4 h-4" />
                        </SurfaceEditorToolbarButton>
                        <SurfaceEditorToolbarButton
                            active={tool.kind === "pan"}
                            onClick={handlePanTool}
                            data-tip={t("uiEditor.editor.panTool")} aria-label={t("uiEditor.editor.panTool")}
                        >
                            <Move className="w-4 h-4" />
                        </SurfaceEditorToolbarButton>
                        <SurfaceZoomMenu
                            scale={viewport.scale}
                            fit={zoom.fit}
                            applyFitMode={zoom.applyFitMode}
                            setZoomScale={zoom.setZoomScale}
                            enabled={Boolean(stateService)}
                        />
                        <SurfaceEditorToolbarButtonGroup aria-label={t("uiEditor.snap.label")}>
                            <SurfaceEditorToolbarSegButton
                                type="button"
                                active={smartSnapEnabled}
                                onClick={handleToggleSmartSnap}
                                data-tip={t("uiEditor.snap.tip", { key: formatKeybinding("mod", isMacPlatform()) })}
                                aria-pressed={smartSnapEnabled}
                            >
                                <Magnet className="h-4 w-4" />
                            </SurfaceEditorToolbarSegButton>
                            <SurfaceSnapSettingsTrigger
                                stateService={stateService}
                                detail={smartSnapDetail}
                                gridSpacing={gridSpacing}
                                gridStyle={gridStyle}
                            />
                        </SurfaceEditorToolbarButtonGroup>
                        <SurfaceAlignTrigger
                            surfaceId={surface.id}
                            documentService={documentService}
                            stateService={stateService}
                            readOnly={readOnly.active}
                            readOnlyReason={readOnly.reason}
                            revision={`${documentVersion}:${selectionVersion}`}
                        />
                        {/* A screen's ratio and safe area are about a page filling a screen, and a
                            component never fills one - it is drawn wherever it is placed. */}
                        {isComponentEdit ? null : (
                            <SurfacePreviewFramesTrigger
                                stateService={stateService}
                                aspectId={previewAspectId}
                                safeAreaId={previewSafeAreaId}
                            />
                        )}
                        {showsGameUiReferences ? (
                            <SurfaceReferenceLayersTrigger
                                stateService={stateService}
                                candidates={referenceCandidates}
                                enabledSlotIds={referenceSlotIds}
                            />
                        ) : null}
                        {isDetachedHost || !UI_SURFACE_EDITOR_WINDOWS_OFFERED ? null : (
                            <SurfaceEditorToolbarButton
                                onClick={detachToOwnWindow}
                                data-tip={t("uiEditor.editor.detach")}
                                aria-label={t("uiEditor.editor.detach")}
                            >
                                <SquareArrowOutUpRight className="w-4 h-4" />
                            </SurfaceEditorToolbarButton>
                        )}
                        <div className="mx-1 h-6 w-px bg-fill" />
                        {livePreviewSlotId ? (
                            <SurfaceEditorToolbarButton
                                onClick={handleShowInLivePreview}
                                data-tip={storyPreviewCanShowSlot(livePreviewSlotId)
                                    ? t("uiEditor.editor.showInLivePreview")
                                    : t("uiEditor.editor.livePreviewShowsNoNotifications")}
                                aria-label={t("uiEditor.editor.showInLivePreview")}
                                disabled={!storyPreviewCanShowSlot(livePreviewSlotId)}
                            >
                                <MonitorPlay className="w-4 h-4" />
                            </SurfaceEditorToolbarButton>
                        ) : null}
                        <SurfaceEditorToolbarButton
                            onClick={handleStartCurrentSurface}
                            data-tip={isComponentEdit
                                ? t("uiEditor.editor.componentDefinitionHint")
                                : distrusted ? distrustedTitle : t("uiEditor.editor.openInDevMode")}
                            aria-label={isComponentEdit ? t("uiEditor.editor.componentDefinitionHint") : t("uiEditor.editor.openInDevMode")}
                            disabled={!surfaceId || isComponentEdit || distrusted}
                        >
                            <Play className="w-4 h-4" />
                        </SurfaceEditorToolbarButton>
                    </div>

                    {activeBindingSession ? (
                        <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-primary/30 bg-surface-overlay/95 px-3 py-2 text-xs text-fg shadow-lg">
                            <div className="min-w-[220px]">
                                <div className="font-medium text-primary">{t("uiEditor.editor.bindElement")}</div>
                                <div className="max-w-[300px] truncate text-2xs text-fg-muted">
                                    {bindingSelection ? bindingSelection.label : t("uiEditor.editor.bindSelectHint")}
                                </div>
                            </div>
                            <button
                                type="button"
                                className="rounded-md border border-primary/35 bg-primary/15 px-2.5 py-1 text-2xs font-medium text-fg hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-45"
                                {...freeze.writes(!bindingSelection)}
                                onClick={handleConfirmElementBinding}
                            >
                                {t("common.confirm")}
                            </button>
                            <button
                                type="button"
                                className="rounded-md border border-edge bg-fill-subtle px-2.5 py-1 text-2xs text-fg-muted hover:bg-fill"
                                onClick={handleCancelElementBinding}
                            >
                                {t("common.cancel")}
                            </button>
                        </div>
                    ) : null}

                    {/* Viewport / Canvas */}
                    <div
                        ref={viewportRef}
                        data-tour="workspace-ui-canvas"
                        className={`absolute inset-0 overflow-hidden ${surfaceImageDropOverlayClass}`}
                        {...surfaceImageDropTargetProps}
                    >
                        {surfaceLevelDiagnosticMessages.length > 0 ? (
                            <div
                                className="absolute right-36 top-14 z-20 rounded-md border border-warning/35 bg-warning/10 px-3 py-2 text-2xs text-warning"
                                style={{ left: editorSidebarCssWidth("uiOutline", outlineWidth) }}
                            >
                                <span className="font-medium text-warning">{t("uiEditor.editor.staticChecks")}</span>
                                <span className="text-warning/85">{surfaceLevelDiagnosticMessages.join(" · ")}</span>
                                <span className="mt-1 block text-2xs text-fg-subtle">
                                    {t("uiEditor.editor.devModeHint")}
                                </span>
                            </div>
                        ) : null}
                        <div ref={canvasRef} className="relative h-full w-full" style={transformStyle}>
                            {surfaceContent ? <SurfaceStageBacking designSize={surface.designSize} /> : null}
                            {/* Other Game UI, in the order the game stacks it: what it draws under this
                                surface goes first, what it draws over it after. */}
                            {renderReferenceLayers(referencePlan.below)}
                            {surfaceContent}
                            {renderReferenceLayers(referencePlan.above)}
                            {surfaceContent ? <SurfaceOffPageVeil designSize={surface.designSize} /> : null}
                            {/* Design-space reference frames, under the diagnostics and interaction layers. */}
                            {isComponentEdit ? null : (
                                <SurfacePreviewFramesOverlay
                                    designSize={surface.designSize}
                                    aspectId={previewAspectId}
                                    safeAreaId={previewSafeAreaId}
                                    mobileOrientation={mobileOrientation}
                                    stageFit={stageFit}
                                    viewportScale={viewport.scale}
                                />
                            )}
                            {documentService ? (
                                <SurfaceLayoutDiagnosticMarkers
                                    document={documentService.getDocument()}
                                    hints={layoutInteractionHints}
                                />
                            ) : null}
                        </div>
                        {/* Shown while it acts: smart snap on with Grid among its targets. Outside the
                            transformed node so the lines stay one device pixel wide at any zoom. */}
                        {smartSnapEnabled && smartSnapDetail.snapGrid ? (
                            <SurfaceGridOverlay
                                designSize={surface.designSize}
                                spacing={gridSpacing}
                                style={gridStyle}
                                viewport={viewport}
                            />
                        ) : null}
                        {/* Outside the transformed node on purpose - these are text. */}
                        {isComponentEdit ? null : (
                            <div className="pointer-events-none absolute bottom-3 right-3 z-20 flex flex-col items-end gap-1">
                                <SurfaceReferenceLayersReadout layers={referenceLayers} />
                                <SurfacePreviewFramesReadout
                                    designSize={surface.designSize}
                                    aspectId={previewAspectId}
                                    safeAreaId={previewSafeAreaId}
                                    mobileOrientation={mobileOrientation}
                                    stageFit={stageFit}
                                />
                            </div>
                        )}
                    </div>

                    {stateService && documentService ? (
                        <UIEditorInteractionLayer
                            surfaceId={surface.id}
                            surface={surface}
                            containerRef={viewportRef}
                            stateService={stateService}
                            documentService={documentService}
                            uiService={uiService}
                            showOutlines={true}
                            openSurfaceEditor={handleOpenSurfaceEditor}
                            openComponentEditor={handleOpenComponentEditor}
                            readOnly={readOnly}
                            localBlueprint={localBlueprint}
                        />
                    ) : null}

                    {/* Docker bar */}
                    {stateService && documentService && (
                        <UIEditorDockerBar
                            surfaceId={surface.id}
                            stateService={stateService}
                            documentService={documentService}
                            runtimeBridge={runtimeBridge}
                            enableComponents={!isComponentEdit}
                            readOnly={readOnly}
                        />
                    )}

                    {/* Context menu */}
                    <ShortcutContextMenu
                        shortcuts={UI_EDITOR_MENU_SHORTCUTS}
                        items={menuItems}
                        position={menuState.position}
                        visible={menuState.visible}
                        onClose={hideMenu}
                    />
                    {/* An agent set the interface editor read-only while it works; the author can switch it back. */}
                    {/* In the part of the canvas the outline leaves, above the docked bar. */}
                    <AgentEditorLockCapsule area="interface" position={{ left: CANVAS_SIDEBAR_INSET_PADDING, offset: "80px" }} />
                </div>
                </WidgetRuntimeStateProvider>
            </div>
        </div>
    );
}
