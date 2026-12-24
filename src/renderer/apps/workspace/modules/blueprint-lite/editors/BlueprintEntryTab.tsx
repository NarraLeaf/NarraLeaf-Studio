import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from "react";
import { MotionConfig } from "motion/react";
import { getActiveBrandPalette } from "@shared/brand/brandRegistry";
import { useTranslation, type UseTranslation } from "@/lib/i18n";
import { useOpenBlueprintTarget } from "../hooks/useOpenBlueprintTarget";
import { updateDetachedEditorPayload } from "@/apps/workspace/detached/detachedEditors";
import {
    findEditorGroupIdForTab,
    findEditorTabTitle,
    useDetachBlueprintEditor,
} from "@/apps/workspace/detached/detachBlueprintEditor";
import { useIsDetachedHost } from "@/lib/components/layout";
import { EditorComponentProps } from "../../types";
import { useWorkspace } from "../../../context";
import { Services } from "@/lib/workspace/services/services";
import { useCanvasDeleteKeys, useKeybindings, whenEditorFocused } from "@/apps/workspace/hooks";
import { isDeferredWriteAllowed, useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { useRegistry } from "@/apps/workspace/registry";
import type { EditorLayout } from "@/apps/workspace/registry/types";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { VariableRegistryService } from "@/lib/workspace/services/variables/VariableRegistryService";
import type { BlueprintNodeCatalogService } from "@/lib/workspace/services/ui-editor/BlueprintNodeCatalogService";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { UuidService } from "@/lib/workspace/services/core/UuidService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import type { PanelStateService } from "@/lib/workspace/services/core/PanelStateService";
import type { UIRuntimeBridgeService } from "@/lib/workspace/services/ui-editor/UIRuntimeBridgeService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import type { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { AudioTrackService } from "@/lib/workspace/services/audio/AudioTrackService";
import type { AppTagService } from "@/lib/workspace/services/appTag/AppTagService";
import type { DlcService } from "@/lib/workspace/services/dlc/DlcService";
import { DLC_OPTIONS_SOURCE } from "@/lib/ui-editor/blueprint-nodes/built-in/dlcNodes";
import {
    BLUEPRINT_AUDIO_TRACK_OPTIONS_SOURCE,
    BLUEPRINT_MUSIC_TRACK_OPTIONS_SOURCE,
    BLUEPRINT_SOUND_TRACK_OPTIONS_SOURCE,
} from "@/lib/ui-editor/blueprint-nodes/built-in/soundNodes";
import { BLUEPRINT_COMPONENT_PARAM_OPTIONS_SOURCE } from "@/lib/ui-editor/blueprint-nodes/built-in/componentNodes";
import { LocalizationService } from "@/lib/workspace/services/localization/LocalizationService";
import { FocusArea } from "@/lib/workspace/services/ui/types";
import { isEditableKeyboardTarget } from "@/lib/workspace/services/ui/keyboardEditable";
import { blueprintTargetKeepingLayer, type BlueprintEntryTabPayload } from "../blueprintEntryTabId";
import type { Blueprint, BlueprintGraphIr } from "@shared/types/blueprint/document";
import type { StoryDocument } from "@shared/types/story";
import { AUDIO_TRACK_ID_BGM, AUDIO_TRACK_ID_SOUND, audioTrackDisplayName, resolveAudioTrack } from "@shared/types/audioTrack";
import { listSceneIdsInDocumentOrder, listStoryEndings } from "@shared/types/story";
import type { UIDocument, UIElement, UISurface } from "@shared/types/ui-editor/document";
import { getUIComponentParams } from "@shared/types/ui-editor/document";
import {
    getActiveUIPageParams,
    getActiveUIPageParamsRevision,
    subscribeActiveUIPageParams,
} from "@shared/types/ui-editor/pageParams";
import { BLUEPRINT_PAGE_PARAM_OPTIONS_SOURCE } from "@/lib/ui-editor/blueprint-nodes/built-in/frameNodes";
import { BLUEPRINT_SCENE_VARIABLE_OPTIONS_SOURCE } from "@/lib/ui-editor/blueprint-nodes/built-in/storyVariableNodes";
import { buildSceneVariableOptions, sceneVariablesRunningBlueprint } from "./sceneVariableOptions";
import { isAppearanceModel } from "@shared/types/ui-editor/appearance";
import { blueprintDisplayName, isFactoryStoryBlueprintName, ownerLabelKey } from "@shared/types/ui-editor/ownerLabels";
import { workspaceStoryBlueprintSummary } from "@/lib/story/storyBlueprintSummary";
import { syncEditorTabTitle } from "@/lib/workspace/services/ui/editorTabTitle";
import { findOwningListItemTemplate } from "@shared/types/ui-editor/listItemContext";
import { isListLikeWidgetType } from "@shared/types/ui-editor/list";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";
import { uiStructFieldLabel } from "@shared/types/ui-editor/struct";
import {
    BLUEPRINT_LIST_ITEM_FIELD_OPTIONS_SOURCE,
    BLUEPRINT_STRUCT_FIELD_OPTIONS_SOURCE,
} from "@/lib/ui-editor/blueprint-nodes/built-in/listNodes";
import {
    analyzeBlueprintStructTypes,
    buildBlueprintStructTypeContext,
    pageSurfaceIdOf,
    pinBlueprintFieldReaderStruct,
} from "@/lib/workspace/services/ui-editor/blueprint/graphStructTypeInference";
import { blueprintValueTypeForVariable } from "@/lib/workspace/services/ui-editor/blueprint/graphVariableTypeInference";
import {
    BLUEPRINT_INPUT_ACTION_OPTIONS_SOURCE,
    listBlueprintInputActionOptions,
} from "@/lib/ui-editor/blueprint-nodes/built-in/inputActionNodes";
import { blueprintNodeRegistry } from "@/lib/ui-editor/blueprint-nodes/BlueprintNodeRegistry";
import type { BlueprintInspectorParamDef } from "@/lib/ui-editor/blueprint-nodes/types";
import {
    applyBlueprintIrConnection,
    captureBlueprintNodePinSnapshots,
    createGraphNodeForPalette,
    ensureBlueprintGraphIr,
    graphIrHasFunctionEntry,
    writeNodeEditorLayout,
} from "@/lib/workspace/services/ui-editor/blueprint/graphEditing";
import { buildBlueprintGraphContext } from "@/lib/ui-editor/behavior-graph/nodeEditorCatalog";
import { useBlueprintDocumentRevision } from "../hooks/useBlueprintDocumentRevision";
import {
    normalizeBlueprintMinimapPreference,
    type BlueprintMinimapPreference,
} from "../flow/blueprintMinimapPreference";
import { useBlueprintDiagnostics } from "../hooks/useBlueprintDiagnostics";
import { useBlueprintNodeCatalogRevision } from "../hooks/useBlueprintNodeCatalogRevision";
import { useAssetNameGaps } from "../hooks/useAssetNameGaps";
import { useBlueprintDragConnectSettings } from "../hooks/useBlueprintDragConnectSettings";
import { useBlueprintEditorState, type BlueprintEditorGraphView } from "../state/useBlueprintEditorState";
import { BlueprintEditorLayout } from "../components/BlueprintEditorLayout";
import { BlueprintMemberTree, type BlueprintVariableGroupKey } from "../components/BlueprintMemberTree";
import {
    BlueprintLayerDialogContent,
    createDefaultBlueprintLayerValue,
    type BlueprintLayerDialogValue,
} from "../components/BlueprintLayerDialogContent";
import { BlueprintLayerTemplateGrid } from "../components/BlueprintLayerTemplateGrid";
import { BlueprintTemplateLibrary } from "../components/BlueprintTemplateLibrary";
import { blueprintTemplateText, type BlueprintLayerTemplate } from "../templates/blueprintLayerTemplates";
import {
    buildBlueprintLayerTemplate,
    listBlueprintLayerTemplates,
    pickFeaturedBlueprintTemplates,
    type BlueprintLayerTemplateTarget,
} from "../templates/buildBlueprintLayerTemplate";
import { SUPPORTED_LOCALES, type Locale } from "@shared/i18n/locales";
import { collectBlueprintLayerTemplateFacts } from "../templates/blueprintLayerTemplateFacts";
import { BlueprintDiagnosticsPanel } from "../components/BlueprintDiagnosticsPanel";
import { useBlueprintProblems } from "../../lint/rowProblems";
import type { LintReportEntry } from "@/lib/lint";
import { BlueprintBreakpointScope } from "../components/BlueprintBreakpointScope";
import {
    BlueprintFlowCanvas,
    cloneBlueprintIr,
    removeBlueprintNodeFromIr,
    type BlueprintFlowViewport,
} from "../flow/BlueprintFlowCanvas";
import type { BlueprintFlowNodeData } from "../flow/components/BlueprintFlowNode";
import { BlueprintGraphToolbar } from "../components/BlueprintGraphToolbar";
import type { BlueprintGraphEditorDiagnostic } from "@/lib/workspace/services/ui-editor/blueprint/graphValidation";
import { ScriptSourceView } from "../ts/ScriptPreviewEditor";
import { blueprintContract } from "@shared/blueprint/ownerShape";
import type { FileSystemService } from "@/lib/workspace/services/core/FileSystem";
import {
    scriptBindingsByRef,
    walkProjectScripts,
} from "@/lib/workspace/services/ui-editor/blueprint/projectScripts";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import type {
    BlueprintInspectorParamSelectOption,
    BlueprintMagicElementRefPaletteEntry,
    BlueprintNodeEditorCatalogEntry,
} from "@/lib/ui-editor/blueprint-nodes/types";
import {
    BLUEPRINT_NODE_PARAM_SHOW_MAGIC_ELEMENT_TARGET_PIN,
    blueprintPinLiteralOptionsSource,
} from "@/lib/ui-editor/blueprint-nodes/types";
import {
    BLUEPRINT_NODE_PARAM_FIELD,
    BLUEPRINT_NODE_PARAM_FN_REF,
    BLUEPRINT_NODE_PARAM_INPUT_ACTION_ID,
    BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT,
    BLUEPRINT_NODE_TYPE_DISPLAYABLE_SET_VARIANT,
    BLUEPRINT_NODE_TYPE_ELEMENT_DISPLAYABLE_SET_VARIANT,
    BLUEPRINT_NODE_TYPE_ELEMENT_FRAME_SET_PAGE,
    BLUEPRINT_NODE_TYPE_ELEMENT_REF,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_ELEMENT_CLICK,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_ELEMENT_FLUSH,
    BLUEPRINT_NODE_TYPE_FLOW_COMMENT,
    BLUEPRINT_NODE_TYPE_FN_CALL,
    BLUEPRINT_NODE_TYPE_FRAME_WIDGET_SET_PAGE,
    BLUEPRINT_NODE_TYPE_GAME_GET_CHARACTER,
    BLUEPRINT_NODE_TYPE_LIST_GET_ITEM_FIELD,
    readBlueprintFnSignatureSnapshot,
} from "@shared/types/blueprint/graph";
import {
    buildBlueprintFnSignatureSnapshot,
    isBlueprintFnSnapshotStale,
    listCallableBlueprintFnOptions,
    resolveBlueprintFnCallTarget,
} from "@/lib/workspace/services/ui-editor/blueprint/fnCatalog";
import { readBlueprintElementRefParams } from "@/lib/ui-editor/blueprint-nodes/built-in/elementRefUtils";
import { UISurfaceEditorTab } from "@/apps/workspace/modules/ui-editor/editors/UISurfaceEditorTab";
import { showUiSurfaceEditorTab } from "@/apps/workspace/modules/ui-editor/openUiSurfaceEditorTab";
import { FileCode2, PanelsTopLeft, SquareArrowOutUpRight } from "lucide-react";
import {
    clearElementBindingCompletion,
    readElementBindingCompletion,
    startElementBindingSession,
    subscribeElementBindingSession,
    withPickedElement,
} from "../elementBindingSession";
import {
    createComponentDocumentServiceAdapter,
    getComponentTabId,
    parseComponentEditorSurfaceId,
} from "@/apps/workspace/modules/ui-editor/editors/componentEditorAdapter";
import {
    buildAccessibleBlueprintVariableOptions,
    listEffectiveBlueprintVariables,
} from "@/lib/workspace/services/ui-editor/blueprint/blueprintVariableRefs";
import { anchorElementId, isWidgetEventGraph } from "@shared/blueprint/ownerShape";
import { isSameUIElementRefSurface } from "@shared/types/ui-editor/componentInstanceKey";
import { resolveWidgetEventLayerSlotsForPalette } from "./blueprintPaletteContext";
import { createElementCardTargetResolver } from "./elementCardTarget";
import {
    buildBlueprintGraphClipboardPayload,
    pasteBlueprintGraphClipboardPayload,
    setBlueprintGraphClipboard,
    type BlueprintGraphClipboardPayload,
} from "@/lib/workspace/services/ui-editor/blueprint/graphClipboard";
import {
    graphClipboardSourceStamp,
    importForeignGraphAssets,
    isGraphPasteRefusal,
    publishGraphClipboard,
    publishGraphText,
    readGraphClipboardEnvironment,
    reportForeignGraphPaste,
    reportGraphTextPaste,
    reportRefusedGraphTextPaste,
    resolveGraphPasteSource,
    type ForeignGraphPasteReport,
} from "@/lib/workspace/services/ui-editor/blueprint/graphClipboardBridge";
import { printBlueprintGraphText } from "@/lib/workspace/services/ui-editor/blueprint/graphTextCopy";
import { readBlueprintTextPaste } from "@/lib/workspace/services/ui-editor/blueprint/graphTextPaste";
import {
    BLUEPRINT_FRAME_TARGET_SURFACE_OPTIONS_SOURCE,
    listBlueprintSetFramePageTargetOptions,
} from "@/lib/ui-editor/blueprint-nodes/frameTargetSurfaceOptions";
import { interfaceDocumentFreezeScope } from "../../ui-editor/uiFreezeScope";

function getActiveIr(bp: Blueprint, view: BlueprintEditorGraphView | null): BlueprintGraphIr | null {
    if (!view) {
        return null;
    }
    if (view.kind === "event") {
        const layer = bp.graphs.events[view.graphId];
        // A script layer has no graph to hand back, and the canvas shows its file instead.
        return layer && !layer.script ? ensureBlueprintGraphIr(layer.graph) : null;
    }
    return ensureBlueprintGraphIr(bp.graphs.functions[view.graphId]?.graph);
}

/**
 * An element as a card names it: by its name, or - unnamed - by the name the insert palette gives
 * its kind. Never by its type id, which is not a word.
 */
function elementCardLabel(element: UIElement | null | undefined): string | undefined {
    if (!element) {
        return undefined;
    }
    return element.name?.trim() || widgetModuleRegistry.get(element.type)?.displayName || element.type;
}

function getGraphToolbarLabel(bp: Blueprint, view: BlueprintEditorGraphView | null): string {
    if (!view) {
        return "";
    }
    if (view.kind === "event") {
        const name = bp.graphs.events[view.graphId]?.name ?? view.graphId;
        return `Event · ${name}`;
    }
    const name = bp.graphs.functions[view.graphId]?.name ?? view.graphId;
    return `Function · ${name}`;
}

function isTypingInField(): boolean {
    return isEditableKeyboardTarget(document.activeElement);
}

type BlueprintEditorMemberPanelState = {
    memberPanelCollapsed: boolean;
    variableGroupOpen: Partial<Record<BlueprintVariableGroupKey, boolean>>;
};

type BlueprintEditorViewportPanelState = {
    graphViewports?: Record<string, BlueprintFlowViewport>;
};

const BLUEPRINT_EDITOR_MEMBER_PANEL_STATE_ID = "blueprintEditor.memberPanel";
/**
 * The graph overview's size and whether it is up.
 *
 * One record for every blueprint rather than one per graph: it is a preference about the editor,
 * not about a particular layer, and an overview that came and went as the author moved between
 * layers would read as a bug rather than a setting.
 */
const BLUEPRINT_EDITOR_MINIMAP_STATE_ID = "blueprintEditor.minimap";
const BLUEPRINT_EDITOR_FLOW_VIEWPORT_STATE_PREFIX = "blueprintEditor.flowViewport";
const BLUEPRINT_VARIABLE_GROUP_KEYS: BlueprintVariableGroupKey[] = ["page", "global", "persistent"];
const SURFACE_TAB_PREFIX = "ui-editor:surface:";

function normalizeBlueprintFlowViewport(raw: unknown): BlueprintFlowViewport | null {
    if (!raw || typeof raw !== "object") {
        return null;
    }
    const record = raw as Record<string, unknown>;
    const x = Number(record.x);
    const y = Number(record.y);
    const zoom = Number(record.zoom);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom) || zoom <= 0) {
        return null;
    }
    return {
        x,
        y,
        zoom: Math.min(4, Math.max(0.05, zoom)),
    };
}

function getBlueprintFlowViewportPanelId(tabId: string): string {
    return `${BLUEPRINT_EDITOR_FLOW_VIEWPORT_STATE_PREFIX}:${tabId}`;
}

function getSurfaceTabId(targetSurfaceId: string): string {
    return `${SURFACE_TAB_PREFIX}${targetSurfaceId}`;
}

function buildBlueprintPayloadWithGraphFocus(
    payload: BlueprintEntryTabPayload,
    graphView: BlueprintEditorGraphView | null,
): BlueprintEntryTabPayload {
    const next: BlueprintEntryTabPayload = {
        ...payload,
        focusEventId: undefined,
        focusFunctionId: undefined,
        focusFieldId: undefined,
        focusNodeId: undefined,
    };
    if (graphView?.kind === "event") {
        next.focusEventId = graphView.graphId;
    } else if (graphView?.kind === "function") {
        next.focusFunctionId = graphView.graphId;
    }
    return next;
}

function hasSameBlueprintGraphFocus(a: BlueprintEntryTabPayload, b: BlueprintEntryTabPayload): boolean {
    return (
        a.focusEventId === b.focusEventId &&
        a.focusFunctionId === b.focusFunctionId &&
        a.focusFieldId === b.focusFieldId &&
        a.focusNodeId === b.focusNodeId
    );
}

function normalizeBlueprintEditorMemberPanelState(raw: unknown): BlueprintEditorMemberPanelState {
    if (!raw || typeof raw !== "object") {
        return { memberPanelCollapsed: false, variableGroupOpen: {} };
    }
    const record = raw as Record<string, unknown>;
    const variableGroupOpen: Partial<Record<BlueprintVariableGroupKey, boolean>> = {};
    const storedGroupOpen = record.variableGroupOpen;
    if (storedGroupOpen && typeof storedGroupOpen === "object") {
        const groupRecord = storedGroupOpen as Record<string, unknown>;
        for (const key of BLUEPRINT_VARIABLE_GROUP_KEYS) {
            if (typeof groupRecord[key] === "boolean") {
                variableGroupOpen[key] = groupRecord[key];
            }
        }
    }
    return {
        memberPanelCollapsed:
            typeof record.memberPanelCollapsed === "boolean" ? record.memberPanelCollapsed : false,
        variableGroupOpen,
    };
}

function collectMagicElementRefs(input: {
    ir: BlueprintGraphIr | null;
    document: ReturnType<UIDocumentService["getDocument"]>;
    surfaceId: string | undefined;
}): BlueprintMagicElementRefPaletteEntry[] {
    if (!input.ir || !input.surfaceId) {
        return [];
    }
    const out: BlueprintMagicElementRefPaletteEntry[] = [];
    for (const node of Object.values(input.ir.nodes ?? {})) {
        if (!isElementBindingNodeType(node.type)) {
            continue;
        }
        const ref = readBlueprintElementRefParams(node.params);
        // Either spelling of a component definition's surface: a definition's blueprint is opened under
        // the component editor's, and its references are stored under the definition's own.
        if (!ref || !isSameUIElementRefSurface(ref.surfaceId, input.surfaceId)) {
            continue;
        }
        const element = input.document.elements[ref.elementId];
        if (!element || element.type !== ref.elementType) {
            continue;
        }
        out.push({
            sourceNodeId: node.id,
            sourcePortId: "element",
            targetPortId: "element",
            surfaceId: ref.surfaceId,
            elementId: ref.elementId,
            elementType: ref.elementType,
            label: element.name?.trim() || element.type,
        });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label) || a.sourceNodeId.localeCompare(b.sourceNodeId));
}

const ELEMENT_LITERAL_PREVIEW_WIDTH = 176;
const ELEMENT_LITERAL_PREVIEW_HEIGHT = 72;

function isElementBindingNodeType(type: string): boolean {
    return (
        type === BLUEPRINT_NODE_TYPE_ELEMENT_REF ||
        type === BLUEPRINT_NODE_TYPE_EVENT_HEAD_ELEMENT_FLUSH ||
        type === BLUEPRINT_NODE_TYPE_EVENT_HEAD_ELEMENT_CLICK
    );
}

function elementVariantOptions(
    element: UIElement | undefined,
    targetLabel: string | undefined,
    t: UseTranslation["t"],
): NonNullable<BlueprintFlowNodeData["displayableTargetVariants"]> {
    if (!element) {
        return {
            supported: false,
            options: [],
            message: t("blueprint.displayable.variant.targetMissing"),
        };
    }
    const appearance = (element.props as { appearance?: unknown } | undefined)?.appearance;
    if (!isAppearanceModel(appearance)) {
        return {
            supported: false,
            targetLabel,
            options: [],
            message: t("blueprint.displayable.variant.unsupportedNamed", {
                name: targetLabel ?? element.name ?? element.type,
            }),
        };
    }
    return {
        supported: true,
        targetLabel,
        options: appearance.variants.map((variant, index) => ({
            value: variant.id,
            label: variant.name?.trim() || t("blueprint.displayable.variant.fallbackName", { index: index + 1 }),
        })),
        message: targetLabel,
    };
}

function previewNumber(value: number | undefined, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function ElementLiteralSurfacePreview({
    runtimeBridge,
    document,
    surface,
    element,
}: {
    runtimeBridge: UIRuntimeBridgeService;
    document: UIDocument;
    surface: UISurface;
    element: UIElement;
}) {
    const { t } = useTranslation();
    const width = Math.max(1, Math.abs(previewNumber(element.layout.width, 1)));
    const height = Math.max(1, Math.abs(previewNumber(element.layout.height, 1)));
    const scale = Math.max(
        0.02,
        Math.min(2.2, ELEMENT_LITERAL_PREVIEW_WIDTH / width, ELEMENT_LITERAL_PREVIEW_HEIGHT / height),
    );
    const frameWidth = Math.max(24, Math.min(ELEMENT_LITERAL_PREVIEW_WIDTH, width * scale));
    const frameHeight = Math.max(18, Math.min(ELEMENT_LITERAL_PREVIEW_HEIGHT, height * scale));
    const previewSurfaceId = `${surface.id}:element-preview:${element.id}`;
    const previewDocument = useMemo<UIDocument>(() => {
        const previewRoot: UIElement = {
            ...element,
            parentId: null,
            childrenIds: [...element.childrenIds],
            layout: {
                ...element.layout,
                x: 0,
                y: 0,
                width,
                height,
            },
            props: element.props ? { ...element.props } : undefined,
            style: element.style ? { ...element.style } : undefined,
            valueBindings: element.valueBindings ? { ...element.valueBindings } : undefined,
            extra: element.extra ? { ...element.extra } : undefined,
        };
        const previewSurface: UISurface = {
            ...surface,
            id: previewSurfaceId,
            name: `${surface.name} Element Preview`,
            designSize: { width, height },
            rootElementId: element.id,
            settings: {
                ...(surface.settings ?? {}),
                backgroundColor: "transparent",
            },
        };
        return {
            ...document,
            surfaces: [previewSurface, ...document.surfaces.filter(item => item.id !== previewSurfaceId)],
            elements: {
                ...document.elements,
                [element.id]: previewRoot,
            },
        };
    }, [document, element, height, previewSurfaceId, surface, width]);
    // `nl-motion-keep` for the same reason the UI editor's canvas carries it (see the exemption note
    // in styles.css): what is drawn here is the game's own widget, and `ui.reduceMotion` is a
    // promise about Studio's chrome rather than about the thing being authored. It costs no calm —
    // this preview is inert (`editorChrome: false`, `pointer-events-none`, nothing changes state on
    // it), so the tag holds the rule rather than restarting any motion.
    const rendered = runtimeBridge.renderDocumentSurface({
        document: previewDocument,
        surfaceId: previewSurfaceId,
        hostAdapter: { host: surface.host },
        className: "nl-motion-keep pointer-events-none select-none",
        style: { backgroundColor: "transparent" },
        editorChrome: false,
    });

    if (!rendered) {
        return (
            <div className="flex h-[72px] w-full items-center justify-center rounded-sm bg-surface-sunken text-2xs text-fg-subtle">
                {t("blueprint.canvas.previewUnavailable")}
            </div>
        );
    }

    return (
        <div className="relative flex h-[72px] w-full items-center justify-center overflow-hidden rounded-sm bg-surface-sunken">
            <div
                className="relative overflow-hidden rounded-sm border border-edge shadow-sm"
                style={{
                    width: frameWidth,
                    height: frameHeight,
                    // Resolved rather than used as stored: a surface background can be a brand link,
                    // and an `nlbrand:` token in a CSS declaration paints nothing at all. The white
                    // default stays this thumbnail's own - `getSurfaceBackgroundColor` answers
                    // `transparent` for an unset stage surface, which is right on the canvas and
                    // would leave a hole here.
                    backgroundColor: getActiveBrandPalette().resolveValueCss(surface.settings?.backgroundColor ?? "") ?? "#ffffff",
                }}
            >
                <div
                    className="absolute"
                    style={{
                        left: 0,
                        top: 0,
                        transform: `scale(${scale})`,
                        transformOrigin: "top left",
                        pointerEvents: "none",
                    }}
                >
                    {/* The other half of the exemption: the widget renderers animate from
                        framer-motion, which no CSS rule reaches. Renders no node of its own. */}
                    <MotionConfig reducedMotion="never">{rendered}</MotionConfig>
                </div>
            </div>
        </div>
    );
}

/**
 * Guard wrapper: resolves the target blueprint and only mounts the editor when it exists.
 * If the blueprint is deleted while open (e.g. a Blueprint Value binding is reverted to a
 * literal), this unmounts the inner editor as a whole instead of returning early between its
 * hooks — which would otherwise trip React's "rendered fewer hooks than expected" error.
 */
export function BlueprintEntryTab(props: EditorComponentProps<BlueprintEntryTabPayload | undefined>) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    // Subscribe so the wrapper re-evaluates (and can unmount the inner editor) on deletion.
    useBlueprintDocumentRevision();

    if (!isInitialized || !context || !props.payload?.blueprintId) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-fg-muted">
                {t("blueprint.tab.invalid")}
            </div>
        );
    }
    const localBp = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
    if (!localBp.getBlueprintDocument().blueprints[props.payload.blueprintId]) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-warning">
                {t("blueprint.tab.notFound")}
            </div>
        );
    }
    return <BlueprintEntryTabInner key={props.payload.blueprintId} {...props} />;
}

function BlueprintEntryTabInner({ tabId, payload, active }: EditorComponentProps<BlueprintEntryTabPayload | undefined>) {
    const { t, locale } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const { openEditorTab } = useRegistry();
    /** Already in a window of its own: the pop-out control has nothing left to offer. */
    const isDetachedHost = useIsDetachedHost();
    const detachBlueprint = useDetachBlueprintEditor();
    const revision = useBlueprintDocumentRevision();
    // The canvas and its cards carry their own clamp (`BlueprintFlowCanvas`, `BlueprintFlowNode`);
    // what is left in this file is the keyboard, the empty state and one on-open normalisation.
    const freeze = useFreezeGuard(interfaceDocumentFreezeScope());

    if (!isInitialized || !context || !payload?.blueprintId) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-fg-muted">
                {t("blueprint.tab.invalid")}
            </div>
        );
    }

    const localBp = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
    const uuid = context.services.get<UuidService>(Services.Uuid);
    const uidoc = context.services.get<UIDocumentService>(Services.UIDocument);
    const isComponentDefinitionGraph = payload.ownerKind === "componentWidgetMain";
    const blueprintDocumentService = useMemo(
        () =>
            isComponentDefinitionGraph && payload.componentId
                ? createComponentDocumentServiceAdapter(uidoc, payload.componentId)
                : uidoc,
        [isComponentDefinitionGraph, payload.componentId, uidoc],
    );
    const uiService = context.services.get<UIService>(Services.UI);
    const historyService = context.services.get<HistoryService>(Services.History);
    const panelStateService = context.services.get<PanelStateService>(Services.PanelState);
    const nodeCatalog = context.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog);
    // A plugin's nodes are registered when it loads, which can be after this tab has drawn them.
    const nodeCatalogRevision = useBlueprintNodeCatalogRevision(nodeCatalog);
    const runtimeBridge = context.services.get<UIRuntimeBridgeService>(Services.RuntimeBridge);
    const storyService = context.services.get<StoryService>(Services.Story);
    const characterService = context.services.get<CharacterService>(Services.Character);
    const variableRegistry = context.services.get<VariableRegistryService>(Services.VariableRegistry);
    const audioTrackService = context.services.get<AudioTrackService>(Services.AudioTracks);
    const appTagService = context.services.get<AppTagService>(Services.AppTags);
    const dlcService = context.services.get<DlcService>(Services.Dlc);
    // DLC live in a project document of their own, so adding or renaming one has to reach the
    // `Is DLC Installed` picker without anything touching the blueprint.
    const [dlcRevision, setDlcRevision] = useState(0);
    useEffect(
        () => dlcService.onDlcChanged(() => setDlcRevision(r => r + 1)),
        [dlcService],
    );
    // The declared addresses live in the variants document, so adding one has to reach the
    // `Open Link` picker without anything touching the blueprint.
    const [appTagRevision, setAppTagRevision] = useState(0);
    useEffect(
        () => appTagService.onTagsChanged(() => setAppTagRevision(r => r + 1)),
        [appTagService],
    );
    // Persistent variables live in the M-VAR registry; its edits do not bump the blueprint revision.
    const [registryRevision, setRegistryRevision] = useState(0);
    useEffect(() => variableRegistry.onRegistryChanged(() => setRegistryRevision(r => r + 1)), [variableRegistry]);
    // Audio tracks are a project document of their own, so renaming or adding one has to reach the
    // `Play Sound` picker without anything touching the blueprint.
    const [audioTrackRevision, setAudioTrackRevision] = useState(0);
    useEffect(
        () => audioTrackService.onTracksChanged(() => setAudioTrackRevision(r => r + 1)),
        [audioTrackService],
    );
    const [uiDocumentRevision, setUiDocumentRevision] = useState(() => uidoc.getRevision());
    const [storyDocumentsById, setStoryDocumentsById] = useState<Record<string, StoryDocument>>({});
    const [storyLibraryRevision, setStoryLibraryRevision] = useState(0);
    const [dynamicSelectOptionsRevision, setDynamicSelectOptionsRevision] = useState(0);
    // The pages' declared parameters: the nodes that open a page grow an input per parameter of the
    // page they name, and `Get Page Param` picks one, so a parameter added or renamed in the page's
    // inspector has to reach the cards of a blueprint that is already open.
    const pageParamsRevision = useSyncExternalStore(
        subscribeActiveUIPageParams,
        getActiveUIPageParamsRevision,
        getActiveUIPageParamsRevision,
    );
    // The `characters` source is reactive: renaming or deleting a character while a blueprint tab is
    // open has to be visible in the picker, otherwise a stale list is the only evidence the author
    // ever sees that the reference they are about to pick no longer exists.
    const [characterLibraryRevision, setCharacterLibraryRevision] = useState(0);
    useEffect(
        () => characterService.subscribe(() => setCharacterLibraryRevision(value => value + 1)),
        [characterService],
    );
    const [memberPanelState, setMemberPanelState] = useState<BlueprintEditorMemberPanelState>(() =>
        normalizeBlueprintEditorMemberPanelState(
            panelStateService.getPanelState<Partial<BlueprintEditorMemberPanelState>>(
                BLUEPRINT_EDITOR_MEMBER_PANEL_STATE_ID,
            ),
        ),
    );
    const [minimapPreference, setMinimapPreference] = useState<BlueprintMinimapPreference>(() =>
        normalizeBlueprintMinimapPreference(
            panelStateService.getPanelState<Partial<BlueprintMinimapPreference>>(
                BLUEPRINT_EDITOR_MINIMAP_STATE_ID,
            ),
        ),
    );
    const onMinimapChange = useCallback(
        (next: BlueprintMinimapPreference) => {
            setMinimapPreference(next);
            panelStateService.replacePanelState<BlueprintMinimapPreference>(
                BLUEPRINT_EDITOR_MINIMAP_STATE_ID,
                next,
            );
        },
        [panelStateService],
    );
    useEffect(() => uidoc.onDocumentChanged(() => setUiDocumentRevision(uidoc.getRevision())), [uidoc]);
    useEffect(
        () => nodeCatalog.onDynamicSelectOptionsChanged(() => setDynamicSelectOptionsRevision(value => value + 1)),
        [nodeCatalog],
    );
    useEffect(() => {
        let disposed = false;
        const refreshLibrary = () => {
            setStoryLibraryRevision(value => value + 1);
            const entries = storyService.listStories();
            void Promise.all(
                entries.map(entry => (
                    storyService.loadStory(entry.id)
                        .then(document => [entry.id, document] as const)
                        .catch(() => null)
                )),
            ).then(results => {
                if (disposed) {
                    return;
                }
                const next: Record<string, StoryDocument> = {};
                for (const result of results) {
                    if (result) {
                        next[result[0]] = result[1];
                    }
                }
                setStoryDocumentsById(next);
            });
        };

        refreshLibrary();
        const offLibrary = storyService.onLibraryChanged(refreshLibrary);
        const offDocument = storyService.onDocumentChanged(({ storyId, document }) => {
            setStoryDocumentsById(prev => ({ ...prev, [storyId]: document }));
            setStoryLibraryRevision(value => value + 1);
        });
        return () => {
            disposed = true;
            offLibrary();
            offDocument();
        };
    }, [storyService]);
    const doc = localBp.getBlueprintDocument();
    // Existence is guaranteed by the BlueprintEntryTab wrapper, which unmounts this component
    // when the blueprint is deleted (avoids an early return between the hooks below).
    const bp = doc.blueprints[payload.blueprintId]!;

    // A story blueprint's tab is named as its row reads - the name an author gave it, or what it
    // does - and follows it as the graph is edited. A title fixed at open would go on naming a
    // function the graph no longer calls, and two such tabs side by side would both read as their kind.
    const storyTabTitle = bp.owner.kind === "storyAction"
        ? blueprintDisplayName(bp, t, workspaceStoryBlueprintSummary(doc, nodeCatalog, t)(bp))
        : null;
    useEffect(() => {
        if (storyTabTitle && uiService.editor.get(tabId)?.title !== storyTabTitle) {
            syncEditorTabTitle(uiService, tabId, storyTabTitle);
        }
    }, [storyTabTitle, tabId, uiService]);

    const uiDocument = blueprintDocumentService.getDocument();
    const widgetElement =
        anchorElementId(bp.owner) !== null && payload.elementId
            ? uiDocument.elements[payload.elementId]
            : undefined;
    // The scene variables a story blueprint can reach - those of the scenes whose rows run it - with
    // their declared types, which type Get / Set Scene Var's `Value` pin. Kept as one array for as
    // long as no variable is added, removed or retyped, so editing a story line does not retype the
    // graph's pins.
    const reachableSceneVariables = useMemo(
        () =>
            bp.owner.kind === "storyAction"
                ? sceneVariablesRunningBlueprint(
                      storyService.listStories().map(story => ({ id: story.id, document: storyDocumentsById[story.id] })),
                      payload.blueprintId,
                  )
                : [],
        // `storyLibraryRevision` stands in for the story list read through the service.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [bp.owner.kind, payload.blueprintId, storyDocumentsById, storyLibraryRevision, storyService],
    );
    const sceneVariablesKey = reachableSceneVariables.map(variable => `${variable.id}:${variable.valueType}`).join("|");
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const sceneVariables = useMemo(() => reachableSceneVariables, [sceneVariablesKey]);
    /** The shapes this graph's pins are typed with: the document's lists, and the row in scope. */
    const structTypeContext = useMemo(
        () =>
            buildBlueprintStructTypeContext({
                uiDocument: blueprintDocumentService.getDocument(),
                widgetElement,
                owner: bp.owner,
                isComponentDefinitionGraph,
                savedVariables: localBp.listSavedVariables(),
                sceneVariables,
            }),
        // `uiDocumentRevision` stands in for the document read through the service, `registryRevision`
        // for the variable table read through the blueprint service, and `pageParamsRevision` for the
        // pages' parameters, read through their shared table.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [blueprintDocumentService, bp.owner, isComponentDefinitionGraph, uiDocumentRevision, registryRevision, pageParamsRevision, widgetElement, sceneVariables],
    );
    const widgetLogicEvents = useMemo(() => {
        const t = widgetElement?.type;
        return t ? widgetModuleRegistry.get(t)?.logicApi?.events : undefined;
    }, [widgetElement?.type]);
    const eventIds = useMemo(() => localBp.listEventGraphIds(payload.blueprintId), [localBp, payload.blueprintId, revision]);
    const functionIds = useMemo(
        () => localBp.listFunctionGraphIds(payload.blueprintId),
        [localBp, payload.blueprintId, revision],
    );

    const editor = useBlueprintEditorState(payload, { eventIds, functionIds });
    const assetNameGaps = useAssetNameGaps(context);
    const diagnostics = useBlueprintDiagnostics(doc, payload.blueprintId, revision + registryRevision + nodeCatalogRevision, {
        assetNameGaps,
        widgetElement,
        // The same document the palette walks, so the two agree about which element a list draws.
        uiDocument,
        widgetSurfaceId: payload.surfaceId,
        widgetBlueprintEvents: widgetLogicEvents,
        isComponentDefinitionGraph,
        // REGISTRY ONLY, and deliberately not the merged persistent view the story surfaces read.
        //
        // A blueprint `persistentVariableId` is resolved at runtime against the table the bundle
        // carries (`bundle.ui.persistentVariables`), which `loadPersistentVariableTable` builds from
        // `editor/variables.json` alone - a story `/persis` row is not in it. Accepting a story row's
        // id here would silence the "unknown persistent variable" warning on a node that throws
        // "Persistent variable not found" the moment it executes, which is the one case the
        // diagnostic exists for.
        persistentVariables: localBp.listPersistentVariables(),
        // Same reasoning, other scope: a saved id is resolved against the `saved` half of the registry,
        // so the picker's options and the diagnostic's accepted set have to be the one same list.
        savedVariables: localBp.listSavedVariables(),
        sceneVariables,
    });
    const openBlueprint = useOpenBlueprintTarget();
    const dragConnectCreate = useBlueprintDragConnectSettings();
    const focusBlueprintEditor = useCallback(() => {
        uiService.focus.setFocus(FocusArea.Editor, tabId);
    }, [tabId, uiService]);

    useEffect(() => {
        const handleCompletion = () => {
            const completion = readElementBindingCompletion();
            if (!completion || completion.session.blueprintId !== payload.blueprintId) {
                return;
            }
            const { session, target } = completion;
            const apply = (draft: BlueprintGraphIr) => {
                const node = draft.nodes?.[session.nodeId];
                if (!node) {
                    return;
                }
                node.params = withPickedElement(node.params, target);
            };
            if (session.graphKind === "event") {
                localBp.updateEventGraphIr(payload.blueprintId, session.graphId, apply);
            } else if (session.graphKind === "function") {
                localBp.updateFunctionGraphIr(payload.blueprintId, session.graphId, apply);
            }
            clearElementBindingCompletion();
            openBlueprint({
                blueprintId: payload.blueprintId,
                ownerKind: payload.ownerKind,
                surfaceId: payload.surfaceId,
                componentId: payload.componentId,
                elementId: payload.elementId,
                propPath: payload.propPath,
                title: t("blueprint.tab.title"),
                focusEventId: session.graphKind === "event" ? session.graphId : undefined,
                focusFunctionId: session.graphKind === "function" ? session.graphId : undefined,
                focusNodeId: session.nodeId,
            });
        };
        handleCompletion();
        return subscribeElementBindingSession(handleCompletion);
    }, [localBp, openBlueprint, payload, tabId, t]);

    const reopenRevision = useCallback(
        (blueprintId: string) => {
            openBlueprint({
                blueprintId,
                ownerKind: payload.ownerKind,
                surfaceId: payload.surfaceId,
                componentId: payload.componentId,
                elementId: payload.elementId,
                propPath: payload.propPath,
                title: t("blueprint.tab.title"),
            });
        },
        [openBlueprint, payload, t],
    );

    /**
     * The layer on screen, when it is one of the author's files rather than a graph.
     *
     * There is no separate script tab any more, and there is nothing for one to be: a slot is one
     * blueprint, its layers are a graph or a file, and the tab is the slot. A tab per script was
     * what the model needed while a script displaced the blueprint it sat in.
     */
    const activeScriptLayer =
        editor.graphView?.kind === "event" ? bp.graphs.events[editor.graphView.graphId]?.script ?? null : null;

    const ir = getActiveIr(bp, editor.graphView);
    const activeIrRef = useRef<BlueprintGraphIr | null>(null);
    activeIrRef.current = ir;

    const commitIr = useCallback(
        (next: BlueprintGraphIr, history?: { mergeKey?: string; mergeWindowMs?: number }) => {
            if (!editor.graphView) {
                return;
            }
            // Keep every plugin node's recorded pin shape current while its plugin is loaded, so the
            // node stays legible if that plugin is later removed. A no-op once the shapes are settled.
            captureBlueprintNodePinSnapshots(next);
            activeIrRef.current = next;
            const { blueprintId } = payload;
            const apply = (draft: BlueprintGraphIr) => {
                draft.nodes = next.nodes;
                draft.edges = next.edges;
                draft.meta = next.meta;
                draft.variables = next.variables;
            };
            if (editor.graphView.kind === "event") {
                localBp.updateEventGraphIr(blueprintId, editor.graphView.graphId, apply, history);
            } else {
                localBp.updateFunctionGraphIr(blueprintId, editor.graphView.graphId, apply, history);
            }
        },
        [editor.graphView, localBp, payload],
    );

    // The project behind a copy and a paste: what stamps a payload with where it came from, and
    // what a foreign one is compared against. Read at each gesture rather than once, because a
    // service that was still coming up when this tab mounted is available by the time the author
    // presses anything - and a null cached then would cost the editor its cross-project reach for
    // as long as the tab stayed open.
    const readGraphClipboard = useCallback(() => readGraphClipboardEnvironment(context), [context]);

    /**
     * Fill both clipboards from the current selection, or answer null when it holds nothing.
     *
     * The in-window payload is written first and synchronously, so the copy has happened by the time
     * the gesture returns; the platform clipboard is filled behind it, which is what carries the
     * fragment to another project's window.
     */
    const fillGraphClipboard = useCallback(
        (activeIr: BlueprintGraphIr, nodeIds: readonly string[] = editor.selectedNodeIds): BlueprintGraphClipboardPayload | null => {
            const environment = readGraphClipboard();
            const clipboard = buildBlueprintGraphClipboardPayload(activeIr, nodeIds, {
                copyId: uuid.generate(),
                ...(environment ? { source: graphClipboardSourceStamp(environment) } : {}),
            });
            if (!clipboard) {
                return null;
            }
            setBlueprintGraphClipboard(clipboard);
            if (environment) {
                publishGraphClipboard(environment, clipboard);
            }
            return clipboard;
        },
        [editor.selectedNodeIds, readGraphClipboard, uuid],
    );

    const copySelectedGraphNodes = useCallback(() => {
        if (isTypingInField()) {
            return;
        }
        const activeIr = activeIrRef.current;
        if (activeIr) {
            fillGraphClipboard(activeIr);
        }
    }, [fillGraphClipboard]);

    /**
     * Put `nodeIds` on the clipboard as blueprint text, the format a paste here reads back.
     *
     * Only the platform clipboard is written. The in-window copy is left as it was: a paste reads
     * the text ahead of it, and a Ctrl+C after this replaces both the usual way.
     */
    const copyGraphNodesAsText = useCallback(
        (nodeIds: readonly string[]) => {
            const activeIr = activeIrRef.current;
            const copied = activeIr ? buildBlueprintGraphClipboardPayload(activeIr, nodeIds) : null;
            if (!copied) {
                return;
            }
            const blueprint = localBp.getBlueprintDocument().blueprints[payload.blueprintId];
            const text = printBlueprintGraphText(copied, blueprint?.members?.variables);
            if (text) {
                void publishGraphText(uiService, text, copied.nodeIds.length);
            }
        },
        [localBp, payload.blueprintId, uiService],
    );

    const copySelectedGraphNodesAsText = useCallback(() => {
        if (isTypingInField()) {
            return;
        }
        copyGraphNodesAsText(editor.selectedNodeIds);
    }, [copyGraphNodesAsText, editor.selectedNodeIds]);

    const cutSelectedGraphNodes = useCallback((nodeIds?: readonly string[]) => {
        if (isTypingInField()) {
            return;
        }
        const activeIr = activeIrRef.current;
        if (!activeIr) {
            return;
        }
        const clipboard = fillGraphClipboard(activeIr, nodeIds);
        if (!clipboard) {
            return;
        }
        const next = cloneBlueprintIr(activeIr);
        for (const nodeId of clipboard.nodeIds) {
            removeBlueprintNodeFromIr(next, nodeId);
        }
        commitIr(next);
        editor.setSelectedNodeIds([]);
    }, [commitIr, editor, fillGraphClipboard]);

    /**
     * Paste whatever the author last copied, from this window or from another project's.
     *
     * Asynchronous because the platform clipboard and the file transfer both are, and the freeze is
     * re-read after each await: nodes written into a frozen workspace reach the in-memory blueprint,
     * are refused at the file-system boundary, and are gone again at the thaw. The graph is read
     * from the ref rather than captured, so the paste lands on what the editor holds now.
     */
    /**
     * Copies of the selection beside it, without going through either clipboard - Ctrl+D leaves what
     * the author copied where it was. One commit, so one undo step, and the copies are selected.
     */
    const duplicateSelectedGraphNodes = useCallback((nodeIds?: readonly string[]) => {
        if (isTypingInField()) {
            return;
        }
        const activeIr = activeIrRef.current;
        const ids = nodeIds ?? editor.selectedNodeIds;
        if (!activeIr || ids.length === 0) {
            return;
        }
        const copied = buildBlueprintGraphClipboardPayload(activeIr, ids, { copyId: uuid.generate() });
        if (!copied) {
            return;
        }
        const pasted = pasteBlueprintGraphClipboardPayload({
            ir: activeIr,
            payload: copied,
            generateId: () => uuid.generate(),
            targetBlueprintId: payload.blueprintId,
        });
        if (!pasted) {
            return;
        }
        commitIr(pasted.ir);
        editor.setSelectedNodeIds(pasted.newNodeIds);
    }, [commitIr, editor, payload.blueprintId, uuid]);

    const pasteGraphNodes = useCallback(() => {
        if (isTypingInField()) {
            return;
        }
        void (async () => {
            const environment = readGraphClipboard();
            // Blueprint text on the clipboard is compiled for this graph as it is when the author
            // pastes: the owner decides which nodes may go here, the open graph which kind it is.
            const readText = (text: string) => {
                const blueprint = localBp.getBlueprintDocument().blueprints[payload.blueprintId];
                const elements = blueprintDocumentService.getDocument();
                const graphView = editor.graphView;
                if (!blueprint || !graphView) {
                    return { kind: "none" as const };
                }
                const elementId = anchorElementId(blueprint.owner) !== null ? payload.elementId : undefined;
                return readBlueprintTextPaste(text, {
                    owner: blueprint.owner,
                    graphKind: graphView.kind === "function" ? "function" : "event",
                    variables: blueprint.members?.variables,
                    widgetElementType: elementId ? elements.elements[elementId]?.type : undefined,
                    uiElements: elements.elements,
                    uiStructs: elements.structs,
                });
            };
            const resolved = await resolveGraphPasteSource(environment, readText);
            if (!resolved || environment?.isFrozen()) {
                return;
            }
            if (isGraphPasteRefusal(resolved)) {
                reportRefusedGraphTextPaste(resolved);
                return;
            }
            const source = resolved;
            let imported: ForeignGraphPasteReport = { imported: 0, frozen: false };
            if (source.foreign) {
                imported = await importForeignGraphAssets(source);
                if (imported.frozen || environment?.isFrozen()) {
                    return;
                }
            }
            const activeIr = activeIrRef.current;
            if (!activeIr) {
                return;
            }
            const pasted = pasteBlueprintGraphClipboardPayload({
                ir: activeIr,
                payload: source.payload,
                generateId: () => uuid.generate(),
                targetBlueprintId: payload.blueprintId,
            });
            if (!pasted) {
                return;
            }
            commitIr(pasted.ir);
            editor.setSelectedNodeIds(pasted.newNodeIds);
            if (source.foreign) {
                reportForeignGraphPaste(source, imported);
            } else if (source.text) {
                reportGraphTextPaste(source, pasted.newNodeIds.length);
            }
        })();
    }, [blueprintDocumentService, commitIr, editor, localBp, readGraphClipboard, uuid, payload.blueprintId, payload.elementId]);

    // A keystroke has no button to grey out, so `freeze.run` is how these are refused: undo, redo,
    // cut and paste all rewrite the graph, and on a frozen project they moved nodes about on screen
    // and threw the result away on thaw - a graph that visibly edits itself and then does not.
    // Copy is left alone: it only fills the clipboard, which is the author's, not the project's.
    const blueprintKeybindings = useMemo(
        () => [
            // `mod` resolves to ⌘/Ctrl per platform, replacing the ctrl/meta twin
            // registrations this list used to carry.
            {
                id: "undo",
                key: "mod+z",
                handler: freeze.run(() => {
                    if (isTypingInField()) {
                        return;
                    }
                    localBp.undoBlueprint(payload.blueprintId);
                }),
            },
            {
                id: "redo",
                key: "mod+shift+z",
                handler: freeze.run(() => {
                    if (isTypingInField()) {
                        return;
                    }
                    localBp.redoBlueprint(payload.blueprintId);
                }),
            },
            {
                id: "copy",
                key: "mod+c",
                handler: copySelectedGraphNodes,
            },
            {
                id: "copy-as-text",
                key: "mod+shift+c",
                handler: copySelectedGraphNodesAsText,
            },
            {
                id: "cut",
                key: "mod+x",
                handler: freeze.run(() => cutSelectedGraphNodes()),
            },
            {
                id: "paste",
                key: "mod+v",
                handler: freeze.run(pasteGraphNodes),
            },
            {
                id: "duplicate",
                key: "mod+d",
                handler: freeze.run(() => duplicateSelectedGraphNodes()),
            },
            {
                id: "select-all",
                key: "mod+a",
                handler: () => {
                    if (isTypingInField()) {
                        return;
                    }
                    const ids = Object.keys(activeIrRef.current?.nodes ?? {});
                    if (ids.length > 0) {
                        editor.setSelectedNodeIds(ids);
                    }
                },
            },
            {
                id: "deselect",
                key: "escape",
                handler: () => {
                    if (isTypingInField() || editor.selectedNodeIds.length === 0) {
                        return;
                    }
                    editor.setSelectedNodeIds([]);
                },
            },
        ],
        [
            duplicateSelectedGraphNodes,
            editor,
            copySelectedGraphNodes,
            copySelectedGraphNodesAsText,
            cutSelectedGraphNodes,
            freeze,
            localBp,
            pasteGraphNodes,
            payload.blueprintId,
        ],
    );

    useKeybindings({
        keybindings: blueprintKeybindings,
        enabled: Boolean(payload.blueprintId),
        when: whenEditorFocused(tabId),
        idPrefix: `blueprint-editor-${tabId}`,
        catalogPrefix: "blueprint.",
    });

    const writeTabPayload = useCallback(
        (nextPayload: BlueprintEntryTabPayload) => {
            // Detached, this editor has no tab to write to; its restore payload takes the state
            // instead, so which graph was open survives the trip back to the workspace.
            if (updateDetachedEditorPayload(tabId, nextPayload)) {
                return;
            }
            const store = uiService.getStore();
            const groupId = findEditorGroupIdForTab(store.getEditorLayout(), tabId);
            if (!groupId) {
                return;
            }
            store.updateEditorTabPayload<BlueprintEntryTabPayload>(tabId, nextPayload, groupId);
        },
        [tabId, uiService],
    );

    const persistGraphViewToTabPayload = useCallback(
        (graphView: BlueprintEditorGraphView | null) => {
            const nextPayload = buildBlueprintPayloadWithGraphFocus(payload, graphView);
            if (hasSameBlueprintGraphFocus(payload, nextPayload)) {
                return;
            }
            writeTabPayload(nextPayload);
        },
        [payload, writeTabPayload],
    );

    /**
     * Move this editor out of the tab strip and into a window of its own.
     *
     * The entry goes in first and the tab closes second: the detached host mounts the window from
     * that entry, and closing the tab is what unmounts this component, so the other order would
     * tear the editor down before anything had been asked to rebuild it elsewhere.
     */
    const detachToOwnWindow = useCallback(() => {
        if (isDetachedHost) {
            return;
        }
        // The same route a right click on any blueprint entry takes, so the window this editor
        // moves into is named, keyed and restored exactly like one opened from outside. It opens on
        // the layer this tab had open.
        detachBlueprint(blueprintTargetKeepingLayer(
            payload,
            // Carried across so closing the window puts back the tab that was here, name included -
            // this editor is opened under several names (the blueprint's own, the widget it belongs
            // to), and re-deriving one would rename it on the way back.
            findEditorTabTitle(uiService.getStore().getEditorLayout(), tabId) ?? t("blueprint.tab.title"),
        ));
    }, [detachBlueprint, isDetachedHost, payload, t, tabId, uiService]);

    /**
     * Middle click on the title row detaches, matching the control beside it.
     *
     * Only on the title row: the canvas already spends the middle button on panning, and a stray
     * click there while panning would throw the editor into a window the author never asked for.
     */
    const onHeaderAuxClick = useCallback(
        (event: ReactMouseEvent) => {
            if (event.button !== 1 || isDetachedHost) {
                return;
            }
            event.preventDefault();
            detachToOwnWindow();
        },
        [detachToOwnWindow, isDetachedHost],
    );

    const selectEventGraph = useCallback(
        (eventId: string) => {
            const view: BlueprintEditorGraphView = { kind: "event", graphId: eventId };
            persistGraphViewToTabPayload(view);
            editor.selectEventGraph(eventId);
        },
        [editor, persistGraphViewToTabPayload],
    );

    const selectFunctionGraph = useCallback(
        (functionId: string) => {
            const view: BlueprintEditorGraphView = { kind: "function", graphId: functionId };
            persistGraphViewToTabPayload(view);
            editor.selectFunctionGraph(functionId);
        },
        [editor, persistGraphViewToTabPayload],
    );

    const clearGraphView = useCallback(() => {
        persistGraphViewToTabPayload(null);
        editor.setGraphView(null);
        editor.setMemberFocus({ kind: "none" });
    }, [editor, persistGraphViewToTabPayload]);

    const onAddGraphNodeAtFlowPosition = useCallback(
        (entry: BlueprintNodeEditorCatalogEntry, flowPosition: { x: number; y: number }): string | undefined => {
            if (!editor.graphView) {
                return undefined;
            }
            const id = uuid.generate();
            const node = createGraphNodeForPalette(entry.type, id);
            if (entry.preset) {
                node.params = { ...(node.params ?? {}), ...entry.preset.params };
            }
            if (entry.magicElementRef) {
                node.params = {
                    ...(node.params ?? {}),
                    [BLUEPRINT_NODE_PARAM_SHOW_MAGIC_ELEMENT_TARGET_PIN]: true,
                };
            }
            writeNodeEditorLayout(node, flowPosition);
            const mut = (draft: BlueprintGraphIr) => {
                // Mutate `draft` in place — `ensureBlueprintGraphIr(draft)` returns a new object, so assigning
                // to that copy would not update the IR reference held by LocalBlueprintService.
                draft.nodes = { ...(draft.nodes ?? {}), [node.id]: node };
                if (entry.magicElementRef) {
                    draft.edges = applyBlueprintIrConnection(draft, {
                        source: entry.magicElementRef.sourceNodeId,
                        sourceHandle: entry.magicElementRef.sourcePortId,
                        target: node.id,
                        targetHandle: entry.magicElementRef.targetPortId,
                    });
                }
            };
            if (editor.graphView.kind === "event") {
                localBp.updateEventGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            } else {
                localBp.updateFunctionGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            }
            return id;
        },
        [editor.graphView, localBp, payload.blueprintId, uuid],
    );

    /**
     * The node behind a group: a comment card in frame mode, at the rectangle the canvas measured
     * around the selection.
     *
     * `background: false` is what puts it behind its members - a frame drawn on the node layer
     * would tint every card it encloses. There is no group record anywhere; a frame and the cards
     * that happen to sit inside it are all a group ever is, which is why creating one is a single
     * ordinary node write and undoes like one.
     */
    const onCreateGroupFrame = useCallback(
        (frame: {
            x: number;
            y: number;
            width: number;
            height: number;
            color: string;
            name: string;
        }): string | undefined => {
            if (!editor.graphView) {
                return undefined;
            }
            const id = uuid.generate();
            const node = createGraphNodeForPalette(BLUEPRINT_NODE_TYPE_FLOW_COMMENT, id);
            node.params = {
                ...(node.params ?? {}),
                text: frame.name,
                color: frame.color,
                background: false,
                frame: true,
                width: frame.width,
                height: frame.height,
            };
            writeNodeEditorLayout(node, { x: frame.x, y: frame.y });
            const mut = (draft: BlueprintGraphIr) => {
                draft.nodes = { ...(draft.nodes ?? {}), [node.id]: node };
            };
            if (editor.graphView.kind === "event") {
                localBp.updateEventGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            } else {
                localBp.updateFunctionGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            }
            return id;
        },
        [editor.graphView, localBp, payload.blueprintId, uuid],
    );

    const onAddGraphNodeAtFlowPositionAndConnect = useCallback(
        (
            entry: BlueprintNodeEditorCatalogEntry,
            flowPosition: { x: number; y: number },
            connect: {
                existingNodeId: string;
                existingHandleId: string;
                existingHandleType: "source" | "target";
                newNodePinId: string;
            },
        ): string | undefined => {
            if (!editor.graphView) {
                return undefined;
            }
            const id = uuid.generate();
            const node = createGraphNodeForPalette(entry.type, id);
            if (entry.preset) {
                node.params = { ...(node.params ?? {}), ...entry.preset.params };
            }
            if (entry.magicElementRef) {
                node.params = {
                    ...(node.params ?? {}),
                    [BLUEPRINT_NODE_PARAM_SHOW_MAGIC_ELEMENT_TARGET_PIN]: true,
                };
            }
            writeNodeEditorLayout(node, flowPosition);
            const mut = (draft: BlueprintGraphIr) => {
                draft.nodes = { ...(draft.nodes ?? {}), [node.id]: node };
                // Wire the dragged pin to the new node. The dragged pin's direction decides which
                // end of the edge the new node is: an output pin feeds the new node's input, an
                // input pin is fed by the new node's output.
                const wiring =
                    connect.existingHandleType === "source"
                        ? {
                              source: connect.existingNodeId,
                              sourceHandle: connect.existingHandleId,
                              target: node.id,
                              targetHandle: connect.newNodePinId,
                          }
                        : {
                              source: node.id,
                              sourceHandle: connect.newNodePinId,
                              target: connect.existingNodeId,
                              targetHandle: connect.existingHandleId,
                          };
                draft.edges = applyBlueprintIrConnection(draft, wiring);
                pinBlueprintFieldReaderStruct(draft, wiring, structTypeContext);
                if (entry.magicElementRef) {
                    draft.edges = applyBlueprintIrConnection(draft, {
                        source: entry.magicElementRef.sourceNodeId,
                        sourceHandle: entry.magicElementRef.sourcePortId,
                        target: node.id,
                        targetHandle: entry.magicElementRef.targetPortId,
                    });
                }
            };
            if (editor.graphView.kind === "event") {
                localBp.updateEventGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            } else {
                localBp.updateFunctionGraphIr(payload.blueprintId, editor.graphView.graphId, mut);
            }
            return id;
        },
        [editor.graphView, localBp, payload.blueprintId, structTypeContext, uuid],
    );

    const onBindElementLiteral = useCallback(
        (nodeId: string) => {
            if (!editor.graphView || !payload.surfaceId) {
                return;
            }
            const surface = blueprintDocumentService.getDocument().surfaces.find(item => item.id === payload.surfaceId);
            if (!surface) {
                return;
            }
            startElementBindingSession({
                id: uuid.generate(),
                blueprintId: payload.blueprintId,
                blueprintTabId: tabId,
                graphKind: editor.graphView.kind,
                graphId: editor.graphView.graphId,
                nodeId,
                surfaceId: surface.id,
            });
            const tabPayload = isComponentDefinitionGraph && payload.componentId
                ? { componentId: payload.componentId }
                : { surfaceId: surface.id };
            showUiSurfaceEditorTab({
                id: isComponentDefinitionGraph && payload.componentId ? getComponentTabId(payload.componentId) : getSurfaceTabId(surface.id),
                title: surface.name,
                icon: <PanelsTopLeft className="w-4 h-4" />,
                component: UISurfaceEditorTab,
                payload: tabPayload,
                closable: true,
                modified: false,
            }, openEditorTab);
        },
        [
            blueprintDocumentService,
            editor.graphView,
            isComponentDefinitionGraph,
            openEditorTab,
            payload.blueprintId,
            payload.componentId,
            payload.surfaceId,
            tabId,
            uuid,
        ],
    );

    /**
     * Every file under `scripts/`, with how many layers already run it.
     *
     * Read when the dialog is opened rather than held: a file can arrive without Studio - an author
     * writes one in their own editor - and opening the dialog is the only moment that can be
     * noticed. Files nothing runs and files something runs are both offered, because a file two
     * layers share is a legitimate arrangement and hiding it makes it look like Studio lost track.
     */
    const listScriptFilesWithUse = useCallback(async () => {
        const fs = context.services.get<FileSystemService>(Services.FileSystem);
        const files = await walkProjectScripts(async relative => {
            const result = await fs.list(context.project.resolve(relative.split("/")));
            return result.ok ? result.data : null;
        });
        const bound = scriptBindingsByRef(localBp.getBlueprintDocument());
        return files.map(scriptRef => ({ scriptRef, usedBy: bound.get(scriptRef)?.length ?? 0 }));
    }, [context, localBp]);

    /**
     * Declare a layer, having asked which of the two it is.
     *
     * The one place that choice is made. It used to live under a "revisions" list beside the
     * blueprint, where picking a script displaced the whole blueprint and its graphs went inactive;
     * here a script joins the layer list like any other layer and the graphs beside it keep running.
     */
    const onAddEvent = useCallback(async () => {
        const defaultLayerName = t("blueprint.eventLayer.defaultName", { index: eventIds.length + 1 });
        // A value binding is re-run whenever a dependency changes, and only a graph has a palette
        // cut down to the nodes that are safe to re-run - so it is the one slot with no choice.
        const scriptAllowed = blueprintContract(bp.owner).invocation !== "valueBinding";
        const scriptFiles = scriptAllowed ? await listScriptFilesWithUse() : [];

        let selection: BlueprintLayerDialogValue = createDefaultBlueprintLayerValue(defaultLayerName);
        const selected = await new Promise<BlueprintLayerDialogValue | null>(resolve => {
            let dialogId: string | null = null;
            let settled = false;
            const safeResolve = (value: BlueprintLayerDialogValue | null) => {
                if (settled) {
                    return;
                }
                settled = true;
                resolve(value);
            };
            const closeDialog = () => {
                if (dialogId) {
                    uiService.dialogs.close(dialogId);
                    dialogId = null;
                }
            };
            const handleCreate = () => {
                if (!selection.valid) {
                    uiService.showNotification(t("blueprint.eventLayer.createInvalid"), "warning");
                    return;
                }
                safeResolve({ ...selection });
                closeDialog();
            };
            const handleCancel = () => {
                safeResolve(null);
                closeDialog();
            };
            dialogId = uiService.dialogs.show({
                title: t("blueprint.eventLayer.createTitle"),
                content: (
                    <BlueprintLayerDialogContent
                        defaultName={defaultLayerName}
                        scriptFiles={scriptFiles}
                        scriptAllowed={scriptAllowed}
                        onChange={value => {
                            selection = value;
                        }}
                    />
                ),
                closable: true,
                width: 460,
                buttons: [
                    { label: t("common.cancel"), onClick: handleCancel },
                    { label: t("common.create"), primary: true, onClick: handleCreate },
                ],
                onClose: handleCancel,
            });
        });
        if (!selected) {
            return;
        }
        if (selected.kind === "script") {
            // Not inside a history transaction: writing the starter file is a disk write that no
            // undo can take back, so the document edit stands alone the way every other one does.
            const layerId = await localBp.addScriptLayer(payload.blueprintId, {
                existingScriptRef: selected.scriptRef ?? undefined,
            });
            selectEventGraph(layerId);
            return;
        }
        const id = uuid.generate();
        localBp.ensureEventGraph(payload.blueprintId, id, selected.name);
        selectEventGraph(id);
    }, [
        bp.owner,
        eventIds.length,
        listScriptFilesWithUse,
        localBp,
        payload.blueprintId,
        selectEventGraph,
        uiService,
        uuid,
        t,
    ]);

    const [templateLibraryOpen, setTemplateLibraryOpen] = useState(false);
    // A template's text is written in the editor's language; one the library is not written in
    // falls back to English, as the catalogue does.
    const templateLocale = useMemo<Locale>(() => {
        const base = locale.split("-")[0];
        return (SUPPORTED_LOCALES as readonly string[]).includes(base) ? (base as Locale) : "en";
    }, [locale]);

    // Only while the templates are on screen - an empty blueprint, or the library open - since the
    // facts walk the whole blueprint document.
    const layerTemplateTarget = useMemo<BlueprintLayerTemplateTarget | null>(() => {
        if (eventIds.length > 0 && !templateLibraryOpen) {
            return null;
        }
        const storyId = storyService.getDefaultStoryId() ?? storyService.listStories()[0]?.id;
        return {
            owner: bp.owner,
            widgetElementType: widgetElement?.type,
            uiElements: uiDocument.elements,
            facts: collectBlueprintLayerTemplateFacts({
                owner: bp.owner,
                uiDocument: uidoc.getDocument(),
                blueprintDocument: doc,
                storyId,
                storyDocuments: storyDocumentsById,
                locale: templateLocale,
            }),
        };
        // `revision` and `uiDocumentRevision` stand in for the two documents read through services.
    }, [
        bp.owner,
        eventIds.length,
        revision,
        storyDocumentsById,
        storyService,
        templateLibraryOpen,
        templateLocale,
        uiDocumentRevision,
        uidoc,
        widgetElement?.type,
    ]);
    const layerTemplates = useMemo(
        () => (layerTemplateTarget ? listBlueprintLayerTemplates(layerTemplateTarget) : []),
        [layerTemplateTarget],
    );
    const featuredLayerTemplates = useMemo(() => pickFeaturedBlueprintTemplates(layerTemplates), [layerTemplates]);
    const openTemplateLibrary = useCallback(() => setTemplateLibraryOpen(true), []);
    const closeTemplateLibrary = useCallback(() => setTemplateLibraryOpen(false), []);
    /** The graph a template builds here, for the library's preview; ids are throwaway. */
    const previewLayerTemplate = useCallback(
        (template: BlueprintLayerTemplate) => {
            if (!layerTemplateTarget) {
                return null;
            }
            let next = 0;
            return buildBlueprintLayerTemplate(template, layerTemplateTarget, () => `preview-${(next += 1)}`);
        },
        [layerTemplateTarget],
    );

    /**
     * Create a layer from a template, as one undo step, and open it with whatever is left for the
     * author to choose already selected.
     */
    const onPickLayerTemplate = useCallback(
        (template: BlueprintLayerTemplate) => {
            if (!layerTemplateTarget) {
                return;
            }
            const built = buildBlueprintLayerTemplate(template, layerTemplateTarget, () => uuid.generate());
            if (!built) {
                return;
            }
            const layerId = uuid.generate();
            localBp.runBlueprintHistoryTransaction(payload.blueprintId, () => {
                localBp.ensureEventGraph(payload.blueprintId, layerId, blueprintTemplateText(template, templateLocale).title);
                localBp.updateEventGraphIr(payload.blueprintId, layerId, ir => {
                    ir.nodes = built.ir.nodes;
                    ir.edges = built.ir.edges;
                });
            });
            selectEventGraph(layerId);
            editor.setSelectedNodeIds(built.pendingNodeIds);
        },
        [editor, layerTemplateTarget, localBp, payload.blueprintId, selectEventGraph, templateLocale, uuid],
    );

    const onDeleteLayer = useCallback(
        (layerId: string) => {
            const wasActive = editor.graphView?.kind === "event" && editor.graphView.graphId === layerId;
            localBp.runBlueprintHistoryTransaction(payload.blueprintId, () => {
                localBp.removeEventGraph(payload.blueprintId, layerId);
            });
            if (wasActive) {
                const remaining = localBp.listEventGraphIds(payload.blueprintId);
                if (remaining.length > 0) {
                    selectEventGraph(remaining[0]!);
                } else {
                    clearGraphView();
                }
            }
        },
        [clearGraphView, editor.graphView, localBp, payload.blueprintId, selectEventGraph],
    );

    const onDeleteSelectedNode = useCallback(() => {
        if (!editor.graphView || editor.selectedNodeIds.length === 0 || !ir) {
            return;
        }
        const next = cloneBlueprintIr(ir);
        for (const id of editor.selectedNodeIds) {
            removeBlueprintNodeFromIr(next, id);
        }
        commitIr(next);
        editor.setSelectedNodeIds([]);
    }, [commitIr, editor, ir]);

    /**
     * The node the canvas was last asked to bring into view, and a count that makes asking for the
     * same node again a new request. Two things ask: the diagnostics list (see
     * {@link onDiagnosticPick}), and a payload that names a node - the editor opened at one of its
     * nodes from a writer list, a search result, a problem, a preview.
     */
    const [nodeFocus, setNodeFocus] = useState<{ nodeId: string; nonce: number } | null>(null);

    /**
     * A payload that names a node is a request to be taken there, and it is spent once made: the
     * node goes to the canvas, and the payload is written back without it. Opening the blueprint at
     * that node again then names it afresh - re-opening a tab that is already open replaces its
     * payload with an equal one - and a session restored later puts the tab back where the author
     * left it rather than at the node it was first opened at. `useBlueprintEditorState` has already
     * selected the node and switched to its graph by the time this runs.
     */
    useEffect(() => {
        const nodeId = payload.focusNodeId;
        if (!nodeId) {
            return;
        }
        setNodeFocus(previous => ({ nodeId, nonce: (previous?.nonce ?? 0) + 1 }));
        writeTabPayload({ ...payload, focusNodeId: undefined });
    }, [payload, writeTabPayload]);

    const onDiagnosticPick = useCallback(
        (d: BlueprintGraphEditorDiagnostic) => {
            const t = d.target;
            if (!t) {
                return;
            }
            if (t.kind === "field") {
                editor.applyDiagnosticTarget({ kind: "field", fieldId: t.fieldId });
                return;
            }
            if (t.kind === "binding") {
                editor.applyDiagnosticTarget({ kind: "binding", bindingId: t.bindingId });
                return;
            }
            if ((t.kind === "graph" || t.kind === "node") && t.graphKind && t.graphId) {
                if (t.graphKind === "event") {
                    selectEventGraph(t.graphId);
                } else {
                    selectFunctionGraph(t.graphId);
                }
                if (t.kind === "node" && t.nodeId) {
                    const nodeId = t.nodeId;
                    editor.setSelectedNodeIds([nodeId]);
                    // Selecting a node off screen selects something the author cannot see. The nonce
                    // is what makes clicking the same row twice bring it back after a pan.
                    setNodeFocus(previous => ({ nodeId, nonce: (previous?.nonce ?? 0) + 1 }));
                }
                return;
            }
            editor.applyDiagnosticTarget({
                kind: t.kind,
                graphKind: t.graphKind,
                graphId: t.graphId,
                nodeId: t.kind === "node" ? t.nodeId : undefined,
            });
        },
        [editor, selectEventGraph, selectFunctionGraph],
    );

    /** The project checks' findings in this blueprint, listed under the editor's own. */
    const blueprintProblems = useBlueprintProblems(payload.blueprintId);
    const onProblemPick = useCallback(
        (entry: LintReportEntry) => {
            const location = entry.location;
            if (location.kind !== "blueprint" || !location.graphId) {
                return;
            }
            // The finding's jump target says which kind of graph the node lives in; the location only
            // names the graph.
            const inFunction = entry.target?.kind === "blueprint" && entry.target.focusFunctionId === location.graphId;
            if (inFunction) {
                selectFunctionGraph(location.graphId);
            } else {
                selectEventGraph(location.graphId);
            }
            if (location.nodeId) {
                const nodeId = location.nodeId;
                editor.setSelectedNodeIds([nodeId]);
                setNodeFocus(previous => ({ nodeId, nonce: (previous?.nonce ?? 0) + 1 }));
            }
        },
        [editor, selectEventGraph, selectFunctionGraph],
    );

    const graphKey = editor.graphView ? `${editor.graphView.kind}:${editor.graphView.graphId}` : "none";
    const flowViewportPanelId = useMemo(() => getBlueprintFlowViewportPanelId(tabId), [tabId]);
    const initialFlowViewport = useMemo(() => {
        const saved = panelStateService.getPanelState<BlueprintEditorViewportPanelState>(flowViewportPanelId);
        return normalizeBlueprintFlowViewport(saved?.graphViewports?.[graphKey]);
    }, [flowViewportPanelId, graphKey, panelStateService]);
    const onFlowViewportChange = useCallback(
        (viewport: BlueprintFlowViewport) => {
            if (graphKey === "none") {
                return;
            }
            const nextViewport = normalizeBlueprintFlowViewport(viewport);
            if (!nextViewport) {
                return;
            }
            const saved = panelStateService.getPanelState<BlueprintEditorViewportPanelState>(flowViewportPanelId);
            panelStateService.setPanelState<BlueprintEditorViewportPanelState>(flowViewportPanelId, {
                graphViewports: {
                    ...(saved?.graphViewports ?? {}),
                    [graphKey]: nextViewport,
                },
            });
        },
        [flowViewportPanelId, graphKey, panelStateService],
    );
    const hasAnyGraph = eventIds.length > 0;

    const widgetEventLayerSlots = useMemo(() => {
        return resolveWidgetEventLayerSlotsForPalette({
            owner: bp.owner,
            widgetElement,
            graphView: editor.graphView,
            widgetBlueprintEvents: widgetLogicEvents,
        });
    }, [bp.owner, editor.graphView, widgetElement, widgetLogicEvents]);

    const paletteContext = useMemo(() => {
        const gk = editor.graphView?.kind ?? "event";
        const activeIr = editor.graphView ? ir : null;
        const magicElementRefs = collectMagicElementRefs({
            ir: activeIr,
            document: blueprintDocumentService.getDocument(),
            surfaceId: payload.surfaceId,
        });
        return buildBlueprintGraphContext({
            graphKind: gk,
            owner: bp.owner,
            widgetElement,
            uiDocument,
            widgetBlueprintEvents: widgetLogicEvents,
            widgetEventLayerSlots,
            hasEventHead: false,
            hasFunctionEntry: gk === "function" && activeIr ? graphIrHasFunctionEntry(activeIr) : false,
            magicElementRefs,
            isComponentDefinitionGraph,
        });
    }, [
        blueprintDocumentService,
        bp.owner,
        editor.graphView,
        ir,
        isComponentDefinitionGraph,
        payload.surfaceId,
        revision,
        uiDocument,
        widgetElement,
        widgetEventLayerSlots,
        widgetLogicEvents,
    ]);

    /**
     * Against the project's document rather than this tab's. On a component definition's blueprint
     * this tab's document is the component editor's view of the definition, and a definition is drawn
     * from the project's document, not from that view (see `elementCardTarget`). Rebuilt when the
     * interface document changes and only then, so the previews keep their objects while the graph
     * around them is edited.
     */
    const resolveElementCardTarget = useMemo(
        () => createElementCardTargetResolver(uidoc.getDocument()),
        [uidoc, uiDocumentRevision],
    );

    const elementPreviews = useMemo(() => {
        const activeIr = editor.graphView ? ir : null;
        if (!activeIr) {
            return {};
        }
        const previews: Record<string, NonNullable<BlueprintFlowNodeData["elementPreview"]>> = {};
        for (const node of Object.values(activeIr.nodes ?? {})) {
            if (!isElementBindingNodeType(node.type)) {
                continue;
            }
            const ref = readBlueprintElementRefParams(node.params);
            const target = ref ? resolveElementCardTarget(ref) : null;
            if (!ref || !target) {
                continue;
            }
            const { document: targetDocument, surface, element } = target;
            const revisionKey = `${node.id}:${ref.surfaceId}:${ref.elementId}:${uiDocumentRevision}`;
            // The kind of control by the name the insert palette gives it, for an unnamed element too:
            // the card prints both lines, and a type id is not a word.
            const kindName = widgetModuleRegistry.get(element.type)?.displayName ?? element.type;
            previews[node.id] = {
                revisionKey,
                name: element.name?.trim() || kindName,
                type: kindName,
                text: typeof element.props?.text === "string" ? element.props.text : undefined,
                layout: {
                    width: element.layout.width,
                    height: element.layout.height,
                },
                preview: (
                    <ElementLiteralSurfacePreview
                        key={revisionKey}
                        runtimeBridge={runtimeBridge}
                        document={targetDocument}
                        surface={surface}
                        element={element}
                    />
                ),
            };
        }
        return previews;
    }, [editor.graphView, ir, resolveElementCardTarget, runtimeBridge, uiDocumentRevision]);

    const displayableTargetVariantsByNodeId = useMemo(() => {
        const activeIr = editor.graphView ? ir : null;
        if (!activeIr) {
            return {};
        }
        const currentDocument = blueprintDocumentService.getDocument();
        const out: Record<string, BlueprintFlowNodeData["displayableTargetVariants"]> = {};
        for (const node of Object.values(activeIr.nodes ?? {})) {
            if (node.type === BLUEPRINT_NODE_TYPE_DISPLAYABLE_SET_VARIANT) {
                const label = elementCardLabel(widgetElement);
                out[node.id] = elementVariantOptions(widgetElement, label, t);
                continue;
            }
            if (node.type !== BLUEPRINT_NODE_TYPE_ELEMENT_DISPLAYABLE_SET_VARIANT) {
                continue;
            }
            const edge = activeIr.edges?.find(item => item.to.nodeId === node.id && item.to.port === "element");
            if (!edge) {
                out[node.id] = {
                    supported: false,
                    options: [],
                    message: t("blueprint.displayable.variant.connectElement"),
                };
                continue;
            }
            const sourceNode = activeIr.nodes?.[edge.from.nodeId];
            if (!sourceNode || !isElementBindingNodeType(sourceNode.type) || edge.from.port !== "element") {
                out[node.id] = {
                    supported: false,
                    options: [],
                    message: t("blueprint.displayable.variant.staticRequired"),
                };
                continue;
            }
            const ref = readBlueprintElementRefParams(sourceNode.params);
            const element = ref ? currentDocument.elements[ref.elementId] : undefined;
            const label = elementCardLabel(element);
            out[node.id] = elementVariantOptions(element, label, t);
        }
        return out;
    }, [blueprintDocumentService, editor.graphView, ir, revision, uiDocumentRevision, widgetElement, t]);

    const dynamicSelectOptionsByNodeId = useMemo(() => {
        const activeIr = editor.graphView ? ir : null;
        if (!activeIr) {
            return {};
        }
        const currentDocument = blueprintDocumentService.getDocument();
        const out: Record<string, Record<string, BlueprintInspectorParamSelectOption[]>> = {};

        // The fields each struct-typed node can name, from the same pass the canvas types its pins with.
        const structTypes = analyzeBlueprintStructTypes(activeIr, structTypeContext);

        /**
         * Which list one field picker is asking about.
         *
         * Three shapes, in the order a node can carry them: a node wired to an Element follows that
         * wire, a node on a list's own blueprint is asking about that list, and a node inside an
         * item template is asking about the list drawing it. An unwired Element pin resolves to
         * nothing, which leaves the picker empty rather than offering another list's fields.
         */
        const resolveFieldPickerList = (node: { id: string; type: string }): UIElement | undefined => {
            const edge = activeIr.edges?.find(item => item.to.nodeId === node.id && item.to.port === "list");
            if (edge) {
                const sourceNode = activeIr.nodes?.[edge.from.nodeId];
                const ref = sourceNode ? readBlueprintElementRefParams(sourceNode.params) : null;
                return ref ? currentDocument.elements[ref.elementId] : undefined;
            }
            if (widgetElement && isListLikeWidgetType(widgetElement.type)) {
                return widgetElement;
            }
            const context = findOwningListItemTemplate(currentDocument, widgetElement);
            return context ? currentDocument.elements[context.listElementId] : undefined;
        };
        // Built lazily: most graphs have no Get Character node, and listing the cast per projection
        // would be pure cost for them.
        let characterOptions: BlueprintInspectorParamSelectOption[] | null = null;
        for (const node of Object.values(activeIr.nodes ?? {})) {
            const def = blueprintNodeRegistry.get(node.type);
            if (def?.inspectorParams?.some((param: BlueprintInspectorParamDef) => param.dynamicOptionsSource === BLUEPRINT_INPUT_ACTION_OPTIONS_SOURCE)) {
                out[node.id] = {
                    [BLUEPRINT_INPUT_ACTION_OPTIONS_SOURCE]: listBlueprintInputActionOptions({
                        document: currentDocument,
                        pickedId: String(node.params?.[BLUEPRINT_NODE_PARAM_INPUT_ACTION_ID] ?? ""),
                        unnamedLabel: t("blueprint.options.unnamedInputAction"),
                        missingLabel: () => t("blueprint.options.missingInputAction"),
                    }),
                };
                continue;
            }
            if (node.type === BLUEPRINT_NODE_TYPE_LIST_GET_ITEM_FIELD) {
                const picked = String(node.params?.[BLUEPRINT_NODE_PARAM_FIELD] ?? "").trim();
                const options: BlueprintInspectorParamSelectOption[] = (structTypes.get(node.id)?.struct?.fields ?? []).map(field => ({
                    value: field.id,
                    label: uiStructFieldLabel(field),
                }));
                // The field this node names and its shape no longer has. Kept in the list for the
                // reason a deleted character is: an empty picker reads as never having been set.
                if (picked && !options.some(option => option.value === picked)) {
                    options.push({ value: picked, label: t("blueprint.options.missingField", { field: picked }) });
                }
                out[node.id] = { [BLUEPRINT_STRUCT_FIELD_OPTIONS_SOURCE]: options };
                continue;
            }
            const keyPin = def?.elementTypeFlow?.keyPin;
            const keyedStruct = keyPin ? structTypes.get(node.id)?.struct : null;
            if (keyPin && keyedStruct) {
                out[node.id] = {
                    [blueprintPinLiteralOptionsSource(keyPin)]: keyedStruct.fields.map(field => ({
                        value: field.key,
                        label: uiStructFieldLabel(field),
                    })),
                };
                continue;
            }
            if (def?.inspectorParams?.some((param: BlueprintInspectorParamDef) => param.dynamicOptionsSource === BLUEPRINT_LIST_ITEM_FIELD_OPTIONS_SOURCE)) {
                const listElement = resolveFieldPickerList(node);
                const structId = (listElement?.props as Record<string, unknown> | undefined)?.itemStructId;
                const struct = resolveUIStruct(currentDocument, typeof structId === "string" ? structId : null);
                out[node.id] = {
                    [BLUEPRINT_LIST_ITEM_FIELD_OPTIONS_SOURCE]: (struct?.fields ?? []).map(field => ({
                        value: field.id,
                        label: uiStructFieldLabel(field),
                    })),
                };
                continue;
            }
            if (node.type === BLUEPRINT_NODE_TYPE_GAME_GET_CHARACTER) {
                const pickedId = String(node.params?.characterId ?? "").trim();
                if (!pickedId) {
                    continue;
                }
                characterOptions ??= characterService.listCharacter().map(character => ({
                    value: character.profile.getId(),
                    label: character.profile.getName().trim() || t("blueprint.options.unnamedCharacter"),
                }));
                if (characterOptions.some(option => option.value === pickedId)) {
                    continue;
                }
                // The character this node points at is gone. Append a stand-in so the picker keeps
                // showing the dangling id: without it the `<select>` falls back to the empty option
                // and a deleted reference looks exactly like one that was never set.
                out[node.id] = {
                    characters: [
                        ...characterOptions,
                        { value: pickedId, label: t("blueprint.options.missingCharacter") },
                    ],
                };
                continue;
            }
            if (
                node.type !== BLUEPRINT_NODE_TYPE_FRAME_WIDGET_SET_PAGE &&
                node.type !== BLUEPRINT_NODE_TYPE_ELEMENT_FRAME_SET_PAGE
            ) {
                continue;
            }
            out[node.id] = {
                [BLUEPRINT_FRAME_TARGET_SURFACE_OPTIONS_SOURCE]: listBlueprintSetFramePageTargetOptions({
                    // The project's document, not a component editor's view of one definition: where
                    // a page leads is read off the pages, whose elements that view does not carry.
                    document: blueprintDocumentService.getPageDocument(),
                    owner: bp.owner,
                    ir: activeIr,
                    nodeId: node.id,
                    nodeType: node.type,
                }).filter(option => !parseComponentEditorSurfaceId(String(option.value))),
            };
        }
        return out;
    }, [
        blueprintDocumentService,
        bp.owner,
        characterService,
        characterLibraryRevision,
        editor.graphView,
        ir,
        revision,
        structTypeContext,
        t,
        uiDocumentRevision,
        widgetElement,
    ]);

    const blueprintMemberVariables = useMemo(() => {
        return buildAccessibleBlueprintVariableOptions({
            doc,
            currentBlueprintId: payload.blueprintId,
            surfaceId: payload.surfaceId,
        }).map(option => ({
            id: option.id,
            name: option.name,
            value: option.value,
            valueType: option.valueType,
            disambiguationLabel: option.disambiguationLabel,
        }));
    }, [doc, revision, payload.blueprintId, payload.surfaceId]);

    // A breakpoint condition may only test the blueprint's OWN variables: the debugger reads them
    // off the paused frame's locals by bare id, and a variable belonging to another blueprint is
    // reachable there only under its explicit `bp:` ref.
    const breakpointConditionVariables = useMemo(
        () =>
            listEffectiveBlueprintVariables(bp).map(variable => ({
                id: variable.id,
                name: variable.name || variable.id,
            })),
        [bp, revision],
    );

    // The node-param picker, and registry-only for the same reason the diagnostic above is: this list
    // is what an author may PICK, and every option in it has to be one the runtime table can resolve.
    const blueprintPersistentVariables = useMemo(() => {
        return localBp.listPersistentVariables()
            .map(variable => ({
                id: variable.id,
                name: variable.name,
                value: variable.id,
                valueType: blueprintValueTypeForVariable(variable.valueType),
            }));
    }, [localBp, registryRevision]);

    /** The `Get/Set Saved Var` picker; the saved half of the same registry, offered on the same terms. */
    const blueprintSavedVariables = useMemo(() => {
        return localBp.listSavedVariables()
            .map(variable => ({
                id: variable.id,
                name: variable.name,
                value: variable.id,
                valueType: blueprintValueTypeForVariable(variable.valueType),
            }));
    }, [localBp, registryRevision]);

    const blueprintMembersSig = useMemo(
        () =>
            [
                blueprintMemberVariables
                    .map(v => `${v.value}:${v.name}:${v.valueType ?? ""}:${v.disambiguationLabel ?? ""}`)
                    .join("|"),
                blueprintPersistentVariables
                    .map(v => `${v.value}:${v.name}:${v.valueType ?? ""}`)
                    .join("|"),
                blueprintSavedVariables
                    .map(v => `${v.value}:${v.name}:${v.valueType ?? ""}`)
                    .join("|"),
            ].join("||"),
        [blueprintMemberVariables, blueprintPersistentVariables, blueprintSavedVariables],
    );

    const dynamicSelectOptions = useMemo<Record<string, BlueprintInspectorParamSelectOption[]>>(() => {
        const uiDocument = blueprintDocumentService.getDocument();
        // The project's pages. A component definition's graph is edited against a view that also
        // lists the definition itself as a surface, which is not a page anything can open.
        const surfaceOptions: BlueprintInspectorParamSelectOption[] = uiDocument.surfaces
            .filter(s => s.kind === "appSurface" && !parseComponentEditorSurfaceId(s.id))
            .map(s => ({ value: s.id, label: s.name || t("blueprint.options.untitledSurface") }));
        const storyEntries = storyService.listStories();
        const storyOptions: BlueprintInspectorParamSelectOption[] = storyEntries
            .map(story => ({ value: story.id, label: story.name || t("blueprint.options.untitledStory") }));
        const storySceneOptions: BlueprintInspectorParamSelectOption[] = [];
        // The `Is Option Picked` picker. Author order, same as the scene list above, and labelled
        // "<scene> / <option text>": an option's own text is rarely unique across a story ("Yes."
        // appears everywhere), so the scene it belongs to is what makes the row identifiable. The
        // VALUE is the option row's block id - a rewrite of the text must not invalidate a graph
        // that already points at it, which is the same reason the scene picker stores scene ids.
        const storyChoiceOptions: BlueprintInspectorParamSelectOption[] = [];
        // The ending picker, for `Is Ending Reached` / `Get Endings` / `Clear Ending State`.
        //
        // Built from `listStoryEndings` - the one scan the compiler emits from - rather than a
        // second walk of the blocks, so the picker can never offer an ending that is not in the
        // build. It skips disabled rows for the same reason.
        //
        // Labelled "<scene> / <ending>" like the option picker above: an ending's own name is rarely
        // unique across a story ("Bad End" appears more than once by design), so the scene it sits
        // in is what makes the row identifiable. The value is the ending row's block id, so
        // renaming an ending leaves every graph and every unlock pointing at it.
        const storyEndings: BlueprintInspectorParamSelectOption[] = [];
        for (const story of storyEntries) {
            const storyDocument = storyDocumentsById[story.id];
            if (!storyDocument) {
                continue;
            }
            // This used to compose chapters itself and then `.sort()` the leftovers, because key
            // order could not be trusted to be stable. Sorting UUIDs is stable but it is not the
            // author's order; `unassignedSceneIds` now carries that, so the picker can show it.
            for (const sceneId of listSceneIdsInDocumentOrder(storyDocument)) {
                const scene = storyDocument.scenes[sceneId];
                if (!scene) {
                    continue;
                }
                const sceneLabel = scene.name || scene.runtimeName || t("blueprint.options.untitledScene");
                storySceneOptions.push({
                    value: scene.id,
                    label: sceneLabel,
                    meta: { storyId: story.id },
                });
                // Block order within the scene, not `rootBlockIds` order: an option is a child of a
                // choice row, so a document-order walk would have to descend anyway, and the block
                // table is already the flat form of that.
                for (const block of Object.values(scene.blocks)) {
                    if (block?.kind !== "nodeAction" || block.payload.action !== "choiceOption") {
                        continue;
                    }
                    const optionText = block.payload.text.value.trim();
                    storyChoiceOptions.push({
                        value: block.id,
                        label: `${sceneLabel} / ${optionText || t("blueprint.options.untitledChoiceOption")}`,
                        meta: { storyId: story.id },
                    });
                }
            }
            // Document order too, but from the scan rather than this walk: an ending is a fact about
            // the whole story, and the scan is what decides which rows the build actually emits.
            for (const ending of listStoryEndings(storyDocument)) {
                const endingSceneLabel = ending.sceneName || t("blueprint.options.untitledScene");
                storyEndings.push({
                    value: ending.endingId,
                    label: `${endingSceneLabel} / ${ending.name || t("blueprint.options.untitledEnding")}`,
                    meta: { storyId: story.id },
                });
            }
        }
        // Named localization keys: pick by source text, key name as context.
        let localizationKeyOptions: BlueprintInspectorParamSelectOption[] = [];
        try {
            const keys = LocalizationService.getInstance().getKeysIfLoaded()?.keys ?? {};
            localizationKeyOptions = Object.entries(keys)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([name, definition]) => ({
                    value: name,
                    label: definition.sourceText.trim() ? `${definition.sourceText} (${name})` : name,
                }));
        } catch {
            // Outside a workspace context; no key options.
        }
        // The project's cast, for `Get Character`. Ids, not names: a rename must not invalidate a
        // graph that already points at the character.
        const characterOptions: BlueprintInspectorParamSelectOption[] = characterService
            .listCharacter()
            .map(character => ({
                value: character.profile.getId(),
                label: character.profile.getName().trim() || t("blueprint.options.unnamedCharacter"),
            }));
        // The `Play Sound` Track picker and the track volume nodes'. Author order, built-ins first - the
        // same order the project Audio surface shows, so the first row here is the one an author looks for.
        const audioTracks = audioTrackService.listTracks();
        const audioTrackOptions: BlueprintInspectorParamSelectOption[] = audioTracks
            .map(track => ({ value: track.id, label: audioTrackDisplayName(track, t) }));
        const opts: Record<string, BlueprintInspectorParamSelectOption[]> = {
            surfaces: surfaceOptions,
            stories: storyOptions,
            storyScenes: storySceneOptions,
            storyChoiceOptions,
            storyEndings,
            // The `Is DLC Installed` picker. Author order, and the label is the DLC's name while the
            // stored value is its id - the id is the filename a player already has, so renaming a
            // DLC must not unpoint a graph.
            [DLC_OPTIONS_SOURCE]: dlcService.list().map(dlc => ({ value: dlc.id, label: dlc.name })),
            characters: characterOptions,
            localizationKeys: localizationKeyOptions,
            [BLUEPRINT_AUDIO_TRACK_OPTIONS_SOURCE]: audioTrackOptions,
            // `Play Sound`'s: the same rows under an empty one that names the track an unpicked
            // sound plays on, worded as a sound row's Track field words it.
            [BLUEPRINT_SOUND_TRACK_OPTIONS_SOURCE]: [
                {
                    value: "",
                    label: t("storyInspector.audio.trackDefault", {
                        name: audioTrackDisplayName(resolveAudioTrack(audioTracks, undefined, AUDIO_TRACK_ID_SOUND), t),
                    }),
                },
                ...audioTrackOptions,
            ],
            // `Play Page Music`'s: the same, under an empty one naming the Music track.
            [BLUEPRINT_MUSIC_TRACK_OPTIONS_SOURCE]: [
                {
                    value: "",
                    label: t("storyInspector.audio.trackDefault", {
                        name: audioTrackDisplayName(resolveAudioTrack(audioTracks, undefined, AUDIO_TRACK_ID_BGM), t),
                    }),
                },
                ...audioTrackOptions,
            ],
            callableFns: listCallableBlueprintFnOptions({
                blueprintDocument: doc,
                uiDocument,
                caller: bp.owner,
            }),
            ...nodeCatalog.getDynamicSelectOptions(),
        };
        // The params of the component this blueprint belongs to, for `Get Component Param`. Ids, not
        // names: the id is what the node stores, so renaming a param must not unpoint a graph.
        if (payload.ownerKind === "componentWidgetMain" && payload.componentId) {
            const component = uiDocument.components?.find(item => item.id === payload.componentId);
            opts[BLUEPRINT_COMPONENT_PARAM_OPTIONS_SOURCE] = getUIComponentParams(component).map(param => ({
                value: param.id,
                label: param.name.trim() || param.id,
            }));
        }
        // The variables of the scene whose row runs this blueprint, for `Get Scene Var` / `Set Scene
        // Var`. Ids, not names: the variable's row id is what the node stores and what the compiled
        // scene answers to, so renaming the variable must not unpoint the graph.
        if (bp.owner.kind === "storyAction") {
            opts[BLUEPRINT_SCENE_VARIABLE_OPTIONS_SOURCE] = buildSceneVariableOptions(
                storyEntries.map(story => ({ id: story.id, document: storyDocumentsById[story.id] })),
                payload.blueprintId,
                t("blueprint.options.untitledScene"),
            );
        }
        // The parameters of the page this blueprint belongs to, for `Get Page Param`. Ids, not names,
        // for the same reason.
        const pageSurfaceId = pageSurfaceIdOf(bp.owner);
        if (pageSurfaceId) {
            opts[BLUEPRINT_PAGE_PARAM_OPTIONS_SOURCE] = getActiveUIPageParams(pageSurfaceId).map(param => ({
                value: param.id,
                label: param.name,
            }));
        }
        if (isWidgetEventGraph(bp.owner) && payload.surfaceId) {
            const surface = uiDocument.surfaces.find(s => s.id === payload.surfaceId);
            if (surface) {
                const collectElements = (rootId: string): BlueprintInspectorParamSelectOption[] => {
                    const result: BlueprintInspectorParamSelectOption[] = [];
                    const visit = (id: string) => {
                        const el = uiDocument.elements[id];
                        if (!el) return;
                        if (el.type !== "nl.root") {
                            result.push({ value: el.id, label: el.name || el.type });
                        }
                        for (const cid of el.childrenIds) visit(cid);
                    };
                    visit(rootId);
                    return result;
                };
                opts.elements = collectElements(surface.rootElementId);
            }
        }
        return opts;
    }, [
        blueprintDocumentService,
        revision,
        bp.owner,
        payload.ownerKind,
        payload.surfaceId,
        payload.componentId,
        storyService,
        storyDocumentsById,
        storyLibraryRevision,
        characterService,
        characterLibraryRevision,
        audioTrackService,
        audioTrackRevision,
        dlcRevision,
        dlcService,
        appTagService,
        appTagRevision,
        nodeCatalog,
        dynamicSelectOptionsRevision,
        pageParamsRevision,
        doc,
        bp.owner,
        t,
    ]);

    const resolveCallableFnSignature = useCallback(
        (fnRef: string) => {
            const currentDoc = localBp.getBlueprintDocument();
            const decl = resolveBlueprintFnCallTarget(currentDoc, fnRef, bp.owner);
            return decl ? buildBlueprintFnSignatureSnapshot(decl) : null;
        },
        [localBp, bp.owner],
    );

    // Heal stale Call Fn signature snapshots when this blueprint is opened. Cross-blueprint
    // signature changes are pull-based: same-graph edits sync on commit, other graphs are
    // covered by the fn.call_signature_stale diagnostic until reopened or re-picked.
    //
    // Deferred, not refused, while the workspace is frozen: nobody asked for this write, so merely
    // opening a blueprint on a frozen project raised "Nothing is being saved right now" about the
    // editor's own bookkeeping. `frozen` is an input of the effect, so the heal runs the moment the
    // workspace is writable again - sound because whatever snapshot was stale still is.
    useEffect(() => {
        if (!isDeferredWriteAllowed(freeze.frozen)) {
            return;
        }
        const currentDoc = localBp.getBlueprintDocument();
        const currentBp = currentDoc.blueprints[payload.blueprintId];
        if (!currentBp) {
            return;
        }
        for (const [graphId, eventGraph] of Object.entries(currentBp.graphs.events ?? {})) {
            const staleSnapshots = new Map<string, ReturnType<typeof buildBlueprintFnSignatureSnapshot>>();
            for (const [nodeId, node] of Object.entries(eventGraph.graph?.nodes ?? {})) {
                if (node.type !== BLUEPRINT_NODE_TYPE_FN_CALL) {
                    continue;
                }
                const fnRef = node.params?.[BLUEPRINT_NODE_PARAM_FN_REF];
                if (typeof fnRef !== "string" || fnRef.length === 0) {
                    continue;
                }
                const decl = resolveBlueprintFnCallTarget(currentDoc, fnRef, currentBp.owner);
                if (!decl) {
                    // A target that does not resolve is left exactly as it is: the graph editor and
                    // `blueprint/fn-target-missing` both report it, and the stored snapshot is the
                    // only remaining record of what it used to name.
                    continue;
                }
                if (isBlueprintFnSnapshotStale(readBlueprintFnSignatureSnapshot(node.params), decl)) {
                    staleSnapshots.set(nodeId, buildBlueprintFnSignatureSnapshot(decl));
                }
            }
            if (staleSnapshots.size === 0) {
                continue;
            }
            // Not an undo step, for the same reason it is deferred while frozen: the author did not
            // make this change. Recorded, it was the first thing Ctrl+Z took back in a blueprint that
            // had only just been opened, and it read as an edit - so a blueprint opened as a preview
            // tab became an ordinary tab before the author had touched it.
            historyService.withoutRecording(() => {
                localBp.updateEventGraphIr(payload.blueprintId, graphId, draft => {
                    for (const [nodeId, snapshot] of staleSnapshots) {
                        const node = draft.nodes?.[nodeId];
                        if (!node) {
                            continue;
                        }
                        node.params = { ...(node.params ?? {}), [BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT]: snapshot };
                    }
                });
            });
        }
    }, [freeze.frozen, historyService, localBp, payload.blueprintId]);

    const [memberPanelFocusContained, setMemberPanelFocusContained] = useState(false);
    const deleteKeys = useCanvasDeleteKeys(tabId);

    useEffect(() => {
        setMemberPanelState(
            normalizeBlueprintEditorMemberPanelState(
                panelStateService.getPanelState<Partial<BlueprintEditorMemberPanelState>>(
                    BLUEPRINT_EDITOR_MEMBER_PANEL_STATE_ID,
                ),
            ),
        );
    }, [panelStateService]);

    const setMemberPanelCollapsed = useCallback(
        (collapsed: boolean) => {
            setMemberPanelState(prev => {
                if (prev.memberPanelCollapsed === collapsed) {
                    return prev;
                }
                const next = { ...prev, memberPanelCollapsed: collapsed };
                panelStateService.setPanelState<BlueprintEditorMemberPanelState>(
                    BLUEPRINT_EDITOR_MEMBER_PANEL_STATE_ID,
                    { memberPanelCollapsed: collapsed },
                );
                return next;
            });
        },
        [panelStateService],
    );

    const setVariableGroupOpen = useCallback(
        (groupKey: BlueprintVariableGroupKey, open: boolean) => {
            setMemberPanelState(prev => {
                if (prev.variableGroupOpen[groupKey] === open) {
                    return prev;
                }
                const variableGroupOpen = {
                    ...prev.variableGroupOpen,
                    [groupKey]: open,
                };
                const next = { ...prev, variableGroupOpen };
                panelStateService.setPanelState<BlueprintEditorMemberPanelState>(
                    BLUEPRINT_EDITOR_MEMBER_PANEL_STATE_ID,
                    { variableGroupOpen },
                );
                return next;
            });
        },
        [panelStateService],
    );

    /**
     * The pop-out control, absent once the editor is already in its own window.
     *
     * Its middle-click twin is on the whole title row (`onHeaderAuxClick`), so the gesture works
     * anywhere along the row rather than only on this 24px square.
     */
    const detachAction = isDetachedHost ? null : (
        <button
            type="button"
            className="flex h-6 w-6 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-fill hover:text-fg"
            onClick={detachToOwnWindow}
            data-tip={t("blueprint.header.detach")}
            aria-label={t("blueprint.header.detach")}
        >
            <SquareArrowOutUpRight className="h-4 w-4" />
        </button>
    );

    const header = (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-fg">{t("blueprint.header.title")}</span>
            {/* A story blueprint nobody has named yet carries an English placeholder; its kind
                is what the Blueprint Overview and the function lists call it too. */}
            <span className="truncate font-mono text-2xs text-fg-muted">
                {storyTabTitle ?? (isFactoryStoryBlueprintName(bp.name) ? t(ownerLabelKey(bp.owner.kind)) : bp.name)}
            </span>
        </div>
    );

    const canvas =
        activeScriptLayer ? (
            <ScriptSourceView scriptRef={activeScriptLayer.scriptRef} active={active} />
        ) : editor.graphView && ir ? (
            <BlueprintBreakpointScope
                projectPath={context.project.getConfig().projectPath}
                blueprintId={payload.blueprintId}
                graphId={editor.graphView.graphId}
                ir={ir}
                variables={breakpointConditionVariables}
            >
            <div className="flex h-full min-h-0 flex-col">
                <BlueprintGraphToolbar
                    graphLabel={getGraphToolbarLabel(bp, editor.graphView)}
                    canDelete={editor.selectedNodeIds.length > 0}
                    onDeleteSelectedNode={onDeleteSelectedNode}
                />
                <div className="min-h-0 flex-1">
                    <BlueprintFlowCanvas
                        nodeCatalog={nodeCatalog}
                        nodeCatalogRevision={nodeCatalogRevision}
                        graphKey={graphKey}
                        ir={ir}
                        revision={revision}
                        blueprintMembersSig={blueprintMembersSig}
                        blueprintMemberVariables={blueprintMemberVariables}
                        blueprintPersistentVariables={blueprintPersistentVariables}
                        blueprintSavedVariables={blueprintSavedVariables}
                        selectedNodeIds={editor.selectedNodeIds}
                        onSelectNodeIds={editor.setSelectedNodeIds}
                        focusNodeId={nodeFocus?.nodeId ?? null}
                        focusNonce={nodeFocus?.nonce}
                        onCommitIr={commitIr}
                        onAddNodeAtFlowPosition={onAddGraphNodeAtFlowPosition}
                        dragConnectCreate={dragConnectCreate}
                        onAddNodeAtFlowPositionAndConnect={onAddGraphNodeAtFlowPositionAndConnect}
                        paletteContext={paletteContext}
                        deleteKeyCode={memberPanelFocusContained ? null : deleteKeys}
                        dynamicSelectOptions={dynamicSelectOptions}
                        dynamicSelectOptionsByNodeId={dynamicSelectOptionsByNodeId}
                        diagnostics={diagnostics}
                        elementPreviews={elementPreviews}
                        displayableTargetVariantsByNodeId={displayableTargetVariantsByNodeId}
                        onBindElementLiteral={onBindElementLiteral}
                        initialViewport={initialFlowViewport}
                        onViewportChange={onFlowViewportChange}
                        minimap={minimapPreference}
                        onMinimapChange={onMinimapChange}
                        currentBlueprintId={payload.blueprintId}
                        resolveCallableFnSignature={resolveCallableFnSignature}
                        onCreateGroupFrame={onCreateGroupFrame}
                        onCopyNodesAsText={copyGraphNodesAsText}
                        onNodeMenuCommand={(command, nodeIds) => {
                            const activeIr = activeIrRef.current;
                            if (command === "copy") {
                                if (activeIr) fillGraphClipboard(activeIr, nodeIds);
                            } else if (command === "cut") {
                                freeze.run(() => cutSelectedGraphNodes(nodeIds))();
                            } else {
                                freeze.run(() => duplicateSelectedGraphNodes(nodeIds))();
                            }
                        }}
                        structTypeContext={structTypeContext}
                    />
                </div>
            </div>
            </BlueprintBreakpointScope>
        ) : !hasAnyGraph ? (
            <BlueprintLayerTemplateGrid
                templates={featuredLayerTemplates}
                onPickTemplate={onPickLayerTemplate}
                onOpenLibrary={layerTemplates.length > featuredLayerTemplates.length ? openTemplateLibrary : undefined}
                onPickBlank={onAddEvent}
                // Declaring a layer writes the blueprint, the same as the member panel's New button
                // beside it - which was already refused while the empty state's button was not, so
                // an empty frozen blueprint offered a layer it could not keep.
                writeProps={freeze.writes()}
            />
        ) : (
            <div className="flex h-full min-h-0 items-center justify-center text-xs text-fg-subtle">
                {t("blueprint.canvas.selectLayer")}
            </div>
        );

    return (
        <div
            className="h-full min-h-0"
            data-tour="blueprint-editor"
            data-blueprint-id={payload.blueprintId}
            data-blueprint-event-id={editor.graphView?.kind === "event" ? editor.graphView.graphId : ""}
            data-blueprint-owner-kind={payload.ownerKind}
            onMouseDownCapture={focusBlueprintEditor}
            onFocusCapture={focusBlueprintEditor}
        >
            <BlueprintEditorLayout
                header={header}
                helpTopic={activeScriptLayer ? "scripts" : "blueprints"}
                canvasUnderPanel={!activeScriptLayer}
                headerActions={detachAction}
                onHeaderAuxClick={onHeaderAuxClick}
                memberPanelCollapsed={memberPanelState.memberPanelCollapsed}
                onMemberPanelCollapsedChange={setMemberPanelCollapsed}
                onMemberPanelFocusContainedChange={setMemberPanelFocusContained}
                memberTree={
                    <div className="flex min-h-0 flex-col gap-3">
                        <BlueprintMemberTree
                            blueprint={bp}
                            blueprintId={payload.blueprintId}
                            blueprintDocumentRevision={revision}
                            graphView={editor.graphView}
                            diagnostics={diagnostics}
                            localBp={localBp}
                            surfaceId={payload.surfaceId}
                            widgetElementType={widgetElement?.type}
                            variableGroupOpenState={memberPanelState.variableGroupOpen}
                            onVariableGroupOpenChange={setVariableGroupOpen}
                            onSelectLayer={selectEventGraph}
                            onAddLayer={onAddEvent}
                            onOpenTemplateLibrary={openTemplateLibrary}
                            onDeleteLayer={onDeleteLayer}
                        />
                    </div>
                }
                canvas={canvas}
                diagnostics={(
                    <BlueprintDiagnosticsPanel
                        diagnostics={diagnostics}
                        onPick={onDiagnosticPick}
                        problems={blueprintProblems}
                        onPickProblem={onProblemPick}
                    />
                )}
            />
            <BlueprintTemplateLibrary
                isOpen={templateLibraryOpen}
                onClose={closeTemplateLibrary}
                templates={layerTemplates}
                build={previewLayerTemplate}
                onAdd={onPickLayerTemplate}
                addDisabledReason={freeze.frozen ? freeze.reason : undefined}
            />
        </div>
    );
}
