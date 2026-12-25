import "@xyflow/react/dist/style.css";
import {
    forwardRef,
    useCallback,
    useEffect,
    useId,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import {
    ReactFlow,
    Background,
    MiniMap,
    PanOnScrollMode,
    ReactFlowProvider,
    SelectionMode,
    useEdgesState,
    useNodesState,
    useReactFlow,
    useStoreApi,
    type Connection,
    type Edge,
    type FinalConnectionState,
    type OnConnectStartParams,
    type Node,
    type NodeChange,
    type OnNodeDrag,
    type Viewport,
} from "@xyflow/react";
import { frameBlueprintGraph, frameBlueprintNode } from "./blueprintFraming";
import type { BlueprintGraphIr } from "@shared/types/blueprint/document";
import { blueprintBreakpointKey } from "@shared/types/blueprint/breakpoints";
import { Check, EyeOff } from "lucide-react";
import { ContextMenu, type ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { ShortcutContextMenu } from "@/apps/workspace/components/ui/ShortcutContextMenu";
import { useTranslation, type UseTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n";
import { useFlowAriaLabels } from "@/lib/ui-editor/hooks/useFlowAriaLabels";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";
import { buildStructFieldPaletteEntries } from "../components/structFieldPaletteEntries";
import { useOptionalWorkspace } from "@/apps/workspace/context";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import {
    buildBreakpointContextMenu,
    canBlueprintNodeCarryBreakpoint,
    BREAKPOINT_MENU_ROW_IDS,
} from "@/lib/ui-editor/blueprint-debug/breakpointContextMenu";
import { useBlueprintBreakpointScope } from "@/lib/ui-editor/blueprint-debug/BlueprintBreakpointsContext";
import {
    BLUEPRINT_NODE_PARAM_FN_REF,
    BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE,
    BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT,
    BLUEPRINT_NODE_TYPE_DISPLAYABLE_ANIMATE_PROPERTY,
    BLUEPRINT_NODE_TYPE_ELEMENT_DISPLAYABLE_ANIMATE_PROPERTY,
    BLUEPRINT_NODE_TYPE_FN_CALL,
    BLUEPRINT_NODE_TYPE_LOCAL_DECLARE_VAR,
    BLUEPRINT_NODE_TYPE_LOCAL_GET,
    BLUEPRINT_NODE_TYPE_LOCAL_SET,
    readBlueprintFnSignatureSnapshot,
    type BlueprintFnSignatureSnapshot,
} from "@shared/types/blueprint/graph";
import { resolveBlueprintVariableDefaultValue } from "@shared/types/blueprint/variableTypes";
import {
    applyBlueprintIrConnection,
    countHiddenBlueprintConnectionsForNodes,
    createGraphNodeForPalette,
    isValidBlueprintIrExecConnection,
    writeNodeEditorLayout,
} from "@/lib/workspace/services/ui-editor/blueprint/graphEditing";
import { retypeBlueprintNodeInIr } from "@/lib/workspace/services/ui-editor/blueprint/graphNodeRetype";
import { isBlueprintNodeAllowedInGraphContext } from "@/lib/ui-editor/blueprint-nodes/BlueprintNodeRegistry";
import {
    pickBlueprintDragConnectTargetPin,
    resolveBlueprintDragConnectSource,
    type BlueprintDragConnectEnablement,
    type BlueprintDragConnectSource,
} from "@/lib/workspace/services/ui-editor/blueprint/blueprintDragConnect";
import { freezeContextMenuRows, useFreezeGuard } from "../../../components/ui/freezeGuard";
import { editableTextTarget } from "../../../components/EditableTextContextMenu";
import { blueprintFlowNodeTypes } from "./nodeTypes";
import { copyBlueprintNodesAsImage, measureBlueprintImageBounds, type BlueprintImageRect } from "./blueprintImageCopy";
import {
    applyBlueprintFlowNodeSelection,
    applyFlowPositionsToIr,
    BLUEPRINT_FLOW_Z_PLACEMENT_PREVIEW,
    blueprintDynamicSelectOptionsByNodeSignature,
    blueprintDynamicSelectOptionsSignature,
    blueprintElementPreviewsSignature,
    blueprintIrToFlowEdges,
    blueprintIrToFlowNodes,
    blueprintSelectedNodesDependencyKey,
    blueprintSelectionIdsEqual,
    type BlueprintDynamicSelectOptionsByNodeId,
} from "./useBlueprintFlowProjection";
import type { BlueprintFlowNodeData } from "./components/BlueprintFlowNode";
import { BlueprintCanvasToolbar, type BlueprintCanvasTool } from "./components/BlueprintCanvasToolbar";
import {
    BLUEPRINT_COMMENT_COLORS,
    BLUEPRINT_COMMENT_DEFAULT_COLOR,
    resolveBlueprintCommentColorKey,
} from "@/lib/ui-editor/blueprint-comment-colors";
import { blueprintMinimapNodeFill, blueprintMinimapNodeStroke } from "./blueprintMinimapNodeColors";
import {
    BLUEPRINT_MINIMAP_SIZE_ORDER,
    BLUEPRINT_MINIMAP_SIZES,
    DEFAULT_BLUEPRINT_MINIMAP_PREFERENCE,
    type BlueprintMinimapPreference,
    type BlueprintMinimapSize,
} from "./blueprintMinimapPreference";
import {
    BLUEPRINT_LAYOUT_LOOP_NODE_TYPES,
    layoutBlueprintGraph,
    type BlueprintLayoutCard,
    type BlueprintLayoutComment,
    type BlueprintLayoutDirection,
    type BlueprintLayoutGraph,
    type BlueprintLayoutPin,
} from "./blueprintAutoLayout";
import {
    blueprintGroupMemberIds,
    computeBlueprintGroupFrame,
    fitBlueprintGroupFrame,
    growBlueprintFrameToHold,
    growBlueprintGroupFramesForDrop,
    pickBlueprintGroupDropTarget,
    type BlueprintFrameBox,
    type BlueprintFrameRect,
} from "./blueprintGroupFrame";
import {
    BlueprintGroupDropPreview,
    type BlueprintGroupDropPreviewHandle,
} from "./components/BlueprintGroupDropPreview";
import { BlueprintAddNodeMenu } from "../components/BlueprintAddNodeMenu";
import { SaveSchemaFieldsModal } from "../components/SaveSchemaFieldsModal";
import {
    generateNextDynamicInputPinIds,
    getDynamicInputPinRemovalIds,
    readDynamicInputPinIds,
    readDynamicInputPinLabels,
    readDynamicInputPinValueTypes,
} from "@/lib/ui-editor/blueprint-nodes/effectivePins";
import {
    buildBlueprintFnSignatureSnapshotFromIr,
    parseBlueprintFnRef,
} from "@/lib/workspace/services/ui-editor/blueprint/fnCatalog";
import {
    BLUEPRINT_NODE_PARAM_DISPLAYABLE_ANIMATION_FROM_EXPLICIT,
    BLUEPRINT_NODE_PARAMS_INLINE_LITERAL_PINS_KEY,
    type BlueprintInspectorParamSelectOption,
    type BlueprintNodeEditorCatalogEntry,
    type BlueprintPaletteContext,
} from "@/lib/ui-editor/blueprint-nodes/types";
import type { IBlueprintNodeCatalogService } from "@/lib/workspace/services/services";
import type { BlueprintGraphEditorDiagnostic } from "@/lib/workspace/services/ui-editor/blueprint/graphValidation";
import type { BlueprintGraphVariableTypeInferenceContext } from "@/lib/workspace/services/ui-editor/blueprint/graphVariableTypeInference";
import {
    pinBlueprintFieldReaderStruct,
    withInferredBlueprintStructTypes,
    type BlueprintStructTypeInferenceContext,
} from "@/lib/workspace/services/ui-editor/blueprint/graphStructTypeInference";
import { interfaceDocumentFreezeScope } from "../../ui-editor/uiFreezeScope";
import { BLUEPRINT_EXEC_EDGE_COLOR, blueprintEdgeStyle } from "@/lib/ui-editor/blueprint-graph-edge-style";
import { useHostVisible } from "@/lib/components/layout/hostVisibility";
import {
    blueprintWireEnds,
    describeBlueprintWireEnd,
    formatBlueprintWireEnd,
    listBlueprintPinConnections,
    nameBlueprintWire,
    numberRepeatedNames,
    pickFarBlueprintWireEnd,
    readBlueprintPinAt,
    type BlueprintWireEnd,
} from "./blueprintWireEnds";
import {
    BLUEPRINT_CANVAS_ATTRIBUTE,
    BlueprintWireEmphasis,
    type BlueprintWireEmphasisHandle,
} from "./components/BlueprintWireEmphasis";

/** The node menu's Delete runs what the canvas's Delete key runs (a fixed key: React Flow owns it). */
const BLUEPRINT_NODE_MENU_SHORTCUTS: Readonly<Record<string, string>> = {
    "blueprint.node.copy": "blueprint.copy",
    "blueprint.node.cut": "blueprint.cut",
    "blueprint.node.duplicate": "blueprint.duplicate",
    "blueprint.node.copyAsText": "blueprint.copy-as-text",
    "blueprint.node.delete": "blueprint.delete",
};

const NODE_MENU_COPY_AS_TEXT = "blueprint.node.copyAsText";
const NODE_MENU_COPY_AS_IMAGE = "blueprint.node.copyAsImage";
/** Rows a frozen project leaves live: the debugger's, and copying, which writes only the clipboard. */
const NODE_MENU_READ_ONLY_ROW_IDS: ReadonlySet<string> = new Set([
    ...BREAKPOINT_MENU_ROW_IDS,
    NODE_MENU_COPY_AS_TEXT,
    NODE_MENU_COPY_AS_IMAGE,
    "blueprint.node.copy",
]);

/** Ephemeral React Flow node while choosing drop position — not in BlueprintGraphIr until commit. */
const BP_PLACEMENT_PREVIEW_ID = "__bp_placement_preview__";

/**
 * Which mouse buttons drag the canvas itself.
 *
 * Middle-drag pans under either tool - that gesture predates the toolbar and nothing about it
 * changes. The hand tool adds the left button, which is the whole of what "hand" means here: a drag
 * on empty canvas moves the view instead of drawing a marquee. `selectionOnDrag` has to come off at
 * the same time, because React Flow gives the marquee priority whenever both are on.
 *
 * Module constants, not inline arrays: React Flow compares this prop by identity, and a fresh array
 * every render would tear down and rebuild d3-zoom's handlers on every keystroke in a node card.
 */
const PAN_BUTTONS_SELECT_TOOL = [1];

/**
 * The event a drag handler is handed, read off React Flow rather than written out.
 *
 * The 12.x line has spelled it both ways - React’s synthetic `MouseEvent` and the DOM’s
 * `MouseEvent | TouchEvent` - and this repository pins no lockfile, so writing either one names a
 * type that only some installs agree with. Taking it from `OnNodeDrag` asks whichever version is
 * installed what it passes.
 */
type BlueprintNodeDragEvent = Parameters<OnNodeDrag>[0];
const PAN_BUTTONS_HAND_TOOL = [0, 1];

/**
 * How long a newly opened graph waits for its cards to be measured and its pane to settle before
 * it is framed anyway. The longest wait it is meant to cover is the canvas's 200ms slide.
 */
const MAX_FRAMES_BEFORE_FITTING = 30;

/**
 * How long a newly opened graph stays undrawn when neither its fit nor a reveal comes to frame it.
 * Well past the frames above even when they run slow, so it never cuts a framing short.
 */
const OPENING_FRAME_GIVE_UP_MS = 2000;

/**
 * How many of a pin's wires its context menu lists in place before it gathers them into a submenu.
 * An output can feed a dozen inputs - one element read by every node that acts on it - and a menu
 * that grew a row per wire would run off the bottom of the screen.
 */
const MAX_INLINE_PIN_CONNECTIONS = 5;

/** The colour a wire is drawn in, read from the inline style the projection gives it. */
function readWireColor(edge: Pick<Edge, "style"> | undefined): string {
    const stroke = edge?.style?.stroke;
    return typeof stroke === "string" && stroke ? stroke : BLUEPRINT_EXEC_EDGE_COLOR;
}

/** A node the way the group and layout geometry sees it: where it is and how big it measured. */
type BlueprintCanvasBox = BlueprintFrameBox & { isComment: boolean; isFrame: boolean };

/**
 * Measured boxes for every real node on the canvas.
 *
 * Unmeasured nodes are left out rather than defaulted to zero: a card React Flow has not sized yet
 * would read as a point, which is inside every frame and takes no room in a layer.
 */
function readBlueprintCanvasBoxes(nodes: readonly Node<BlueprintFlowNodeData>[]): BlueprintCanvasBox[] {
    const out: BlueprintCanvasBox[] = [];
    for (const node of nodes) {
        const width = node.measured?.width ?? 0;
        const height = node.measured?.height ?? 0;
        if (node.id === BP_PLACEMENT_PREVIEW_ID || width <= 0 || height <= 0) {
            continue;
        }
        const isComment = node.data.catalog.role === "comment";
        out.push({
            id: node.id,
            x: node.position.x,
            y: node.position.y,
            width,
            height,
            isComment,
            isFrame: isComment && node.data.params.frame === true,
        });
    }
    return out;
}

/**
 * Where React Flow drew a node's handles, relative to the node. Spelled out rather than imported:
 * only the id and the vertical extent are read, and those are stable across the 12.x line.
 */
type BlueprintHandleBounds =
    | {
          source?: readonly { id?: string | null; y: number; height: number }[] | null;
          target?: readonly { id?: string | null; y: number; height: number }[] | null;
      }
    | undefined;

/**
 * The graph as "Format graph" sees it: every card as it measured, its pins where React Flow drew
 * them, the comments, and the wires. Unmeasured nodes are left out for the same reason as above.
 */
function readBlueprintLayoutGraph(
    nodes: readonly Node<BlueprintFlowNodeData>[],
    handleBoundsOf: (id: string) => BlueprintHandleBounds,
    ir: BlueprintGraphIr,
): BlueprintLayoutGraph {
    const cards: BlueprintLayoutCard[] = [];
    const comments: BlueprintLayoutComment[] = [];
    // What each frame holds is decided by the same test dragging a group uses, read before anything
    // moves - afterwards the frames still stand where they were, answering about a graph that is gone.
    const boxes = readBlueprintCanvasBoxes(nodes);
    for (const node of nodes) {
        const width = node.measured?.width ?? 0;
        const height = node.measured?.height ?? 0;
        if (node.id === BP_PLACEMENT_PREVIEW_ID || width <= 0 || height <= 0) {
            continue;
        }
        if (node.data.catalog.role === "comment") {
            const frame = node.data.params.frame === true;
            const box = { x: node.position.x, y: node.position.y, width, height };
            comments.push({
                id: node.id,
                ...box,
                frame,
                ...(frame ? { members: blueprintGroupMemberIds(node.id, box, boxes) } : {}),
            });
            continue;
        }
        const bounds = handleBoundsOf(node.id);
        const pins: BlueprintLayoutPin[] = [];
        const sides = [
            ["out", bounds?.source ?? []],
            ["in", bounds?.target ?? []],
        ] as const;
        for (const [side, handles] of sides) {
            for (const handle of handles) {
                if (!handle.id) {
                    continue;
                }
                const def = node.data.catalog.pins.find(
                    pin => pin.id === handle.id && pin.kind === (side === "out" ? "output" : "input"),
                );
                pins.push({
                    id: handle.id,
                    side,
                    kind: def?.semantic === "exec" ? "exec" : "data",
                    offset: handle.y + handle.height / 2,
                });
            }
        }
        cards.push({
            id: node.id,
            x: node.position.x,
            y: node.position.y,
            width,
            height,
            pins,
            loop: BLUEPRINT_LAYOUT_LOOP_NODE_TYPES.has(node.data.catalog.type),
        });
    }
    const wires = (ir.edges ?? []).map(edge => ({
        from: edge.from.nodeId,
        fromPin: edge.from.port,
        to: edge.to.nodeId,
        toPin: edge.to.port,
    }));
    return { cards, wires, comments };
}

/**
 * The colour the outline of a group's drop preview is drawn in.
 *
 * A frame paints itself from its own `color` param, and the preview has to agree with it or the
 * outline would read as some other piece of chrome rather than as that group opening up. The
 * selected border is the one used, because a frame about to take a card is a frame in play.
 */
const BLUEPRINT_GROUP_DROP_FALLBACK_COLOR =
    BLUEPRINT_COMMENT_COLORS[BLUEPRINT_COMMENT_DEFAULT_COLOR]!.selectedBorder;

function readBlueprintFrameOutlineColor(nodes: readonly Node<BlueprintFlowNodeData>[], id: string): string {
    const frame = nodes.find(node => node.id === id);
    const key = resolveBlueprintCommentColorKey(frame?.data.params.color);
    return BLUEPRINT_COMMENT_COLORS[key]?.selectedBorder ?? BLUEPRINT_GROUP_DROP_FALLBACK_COLOR;
}

type BlueprintNodeParamHistoryOptions = { mergeKey?: string; mergeWindowMs?: number };

/**
 * The names a new Fn parameter and result start with, in the interface language, by the prefix the
 * node definitions spell them with. An author renames them; until then they are what the Fn card and
 * every Call Fn card print, so they are written in the author's language rather than in English.
 */
const DEFAULT_PIN_NAME_KEYS: Readonly<Record<string, TranslationKey>> = {
    param: "blueprint.pin.newParamName",
    result: "blueprint.pin.newResultName",
};

function generateUniqueDynamicPinLabel(existing: Record<string, string>, prefix: string, t: UseTranslation["t"]): string {
    const used = new Set(Object.values(existing).map(label => label.trim()).filter(Boolean));
    const nameKey = DEFAULT_PIN_NAME_KEYS[prefix];
    let n = 1;
    for (;;) {
        const candidate = nameKey ? t(nameKey, { n }) : `${prefix}${n}`;
        if (!used.has(candidate)) {
            return candidate;
        }
        n += 1;
    }
}

function buildPlacementPreviewFlowNode(
    entry: BlueprintNodeEditorCatalogEntry,
    position: { x: number; y: number },
    memberVariables: BlueprintFlowNodeData["memberVariables"],
    persistentVariables: BlueprintFlowNodeData["persistentVariables"],
    savedVariables: BlueprintFlowNodeData["savedVariables"],
): Node<BlueprintFlowNodeData> {
    const stub = createGraphNodeForPalette(entry.type, BP_PLACEMENT_PREVIEW_ID);
    return {
        id: BP_PLACEMENT_PREVIEW_ID,
        type: "blueprint",
        position,
        zIndex: BLUEPRINT_FLOW_Z_PLACEMENT_PREVIEW,
        draggable: false,
        selectable: false,
        focusable: false,
        style: { opacity: 0.92 },
        data: {
            catalog: entry,
            nodeId: BP_PLACEMENT_PREVIEW_ID,
            params: stub.params ?? {},
            memberVariables,
            persistentVariables,
            savedVariables,
            wiredInputPortIds: new Set(),
        },
    };
}

export function cloneBlueprintIr(ir: BlueprintGraphIr): BlueprintGraphIr {
    const c = structuredClone(ir);
    delete (c as { entries?: unknown }).entries;
    return c;
}

export function removeBlueprintNodeFromIr(ir: BlueprintGraphIr, nodeId: string): void {
    const nodes = { ...(ir.nodes ?? {}) };
    delete nodes[nodeId];
    ir.nodes = nodes;
    ir.edges = (ir.edges ?? []).filter(e => e.from.nodeId !== nodeId && e.to.nodeId !== nodeId);
}

type BlueprintFlowCanvasInnerProps = {
    nodeCatalog: IBlueprintNodeCatalogService;
    /**
     * The catalogue's revision (`getCatalogRevision`). A change redraws every card: node types a
     * plugin registers after this canvas drew them stop being unknown nodes.
     */
    nodeCatalogRevision?: number;
    graphKey: string;
    ir: BlueprintGraphIr;
    revision: number;
    /** Bumps React Flow sync when blueprint member variables change (node card dropdowns). */
    blueprintMembersSig: string;
    blueprintMemberVariables: NonNullable<BlueprintFlowNodeData["memberVariables"]>;
    blueprintPersistentVariables: NonNullable<BlueprintFlowNodeData["persistentVariables"]>;
    blueprintSavedVariables: NonNullable<BlueprintFlowNodeData["savedVariables"]>;
    selectedNodeIds: readonly string[];
    onSelectNodeIds: (ids: string[]) => void;
    /**
     * A node to bring into view, on top of selecting it — what the diagnostics list asks for when an
     * error is clicked, and what opening the blueprint at a node asks for. Selection alone leaves
     * the node wherever it was, which on a graph bigger than the viewport is off screen.
     */
    focusNodeId?: string | null;
    /** Bumped by the caller to bring the same node into view again; ignored while unchanged. */
    focusNonce?: number;
    onCommitIr: (next: BlueprintGraphIr, history?: { mergeKey?: string; mergeWindowMs?: number }) => void;
    /**
     * When set, right-click on the pane opens a compact search menu. After picking a type, a preview follows
     * the cursor until click; this callback runs on confirm with the final flow position. Return the new id
     * to select the node.
     */
    onAddNodeAtFlowPosition?: (
        entry: BlueprintNodeEditorCatalogEntry,
        flowPosition: { x: number; y: number },
    ) => string | undefined;
    /**
     * Per-kind enablement for the "drag off a pin onto empty canvas → create a compatible node"
     * flow. When a kind is false, dropping such a pin on the pane does nothing (legacy behavior).
     */
    dragConnectCreate?: BlueprintDragConnectEnablement;
    /**
     * Drag-off-a-pin variant of {@link onAddNodeAtFlowPosition}: creates the node at `flowPosition`
     * and wires it to the pin the drag started from, in a single commit. Returns the new node id.
     */
    onAddNodeAtFlowPositionAndConnect?: (
        entry: BlueprintNodeEditorCatalogEntry,
        flowPosition: { x: number; y: number },
        connect: {
            existingNodeId: string;
            existingHandleId: string;
            existingHandleType: "source" | "target";
            newNodePinId: string;
        },
    ) => string | undefined;
    paletteContext: BlueprintPaletteContext;
    /** When null, Delete/Backspace do not remove nodes (e.g. while typing in the sidebar). */
    deleteKeyCode?: string[] | null;
    /**
     * Dynamic select options keyed by `dynamicOptionsSource` id (e.g. `"surfaces"`).
     * Populated from workspace context and forwarded to node cards.
     */
    dynamicSelectOptions?: Record<string, BlueprintInspectorParamSelectOption[]>;
    /** Per-node dynamic select option overrides for cards whose choices depend on node wiring. */
    dynamicSelectOptionsByNodeId?: BlueprintDynamicSelectOptionsByNodeId;
    /** Active graph diagnostics, used to mark invalid nodes in-place. */
    diagnostics?: readonly BlueprintGraphEditorDiagnostic[];
    /** Preview data for bound Element Literal nodes by node id. */
    elementPreviews?: Record<string, BlueprintFlowNodeData["elementPreview"]>;
    /** Static Variant choices for Displayable Set Variant node cards by node id. */
    displayableTargetVariantsByNodeId?: Record<string, BlueprintFlowNodeData["displayableTargetVariants"]>;
    /** Starts Element Literal binding flow from a node card click. */
    onBindElementLiteral?: (nodeId: string) => void;
    /** Initial React Flow viewport restored from editor-session state. */
    initialViewport?: BlueprintFlowViewport | null;
    /** Called after pan/zoom changes so the owning editor tab can persist the view. */
    onViewportChange?: (viewport: BlueprintFlowViewport) => void;
    /**
     * Whether the graph overview is shown and how large, restored from editor-session state.
     *
     * Controlled from the owning tab for the same reason the viewport is: the canvas is remounted
     * on every graph switch, so a preference kept here would be forgotten each time the author
     * moved between layers.
     */
    minimap?: BlueprintMinimapPreference;
    /** Called when the author picks a size or closes the overview, so the tab can persist it. */
    onMinimapChange?: (preference: BlueprintMinimapPreference) => void;
    /** Active blueprint id; enables same-graph Fn signature snapshot sync on Call Fn nodes. */
    currentBlueprintId?: string;
    /** Resolves a callable fn signature (cross-blueprint) when a Call Fn picks a fnRef. */
    resolveCallableFnSignature?: (fnRef: string) => BlueprintFnSignatureSnapshot | null;
    /**
     * Adds the frame the toolbar's Group button draws around the current selection, and answers
     * with its node id so the canvas can select what it just made.
     *
     * The canvas works out the rectangle, because only it knows how big the selected cards measured
     * on screen; the owning tab makes the node, because only it can mint an id and reach the
     * blueprint document. Withheld (undefined) where grouping is not offered at all.
     */
    onCreateGroupFrame?: (frame: {
        x: number;
        y: number;
        width: number;
        height: number;
        color: string;
        name: string;
    }) => string | undefined;
    /** Puts these nodes on the clipboard as blueprint text. Withheld where the menu should not offer it. */
    onCopyNodesAsText?: (nodeIds: readonly string[]) => void;
    /** Copy, cut and duplicate from a card's context menu, on the cards the menu was opened on. */
    onNodeMenuCommand?: (command: "copy" | "cut" | "duplicate", nodeIds: readonly string[]) => void;
    /**
     * Where this graph's struct types come from: the document's list shapes and the row in scope.
     * Without it, pins are typed by the engine's own shapes only.
     */
    structTypeContext?: BlueprintStructTypeInferenceContext;
};

export type BlueprintFlowViewport = {
    x: number;
    y: number;
    zoom: number;
};

function buildNodeDiagnosticsByNodeId(
    diagnostics: readonly BlueprintGraphEditorDiagnostic[] | undefined,
    graphKey: string,
): Map<string, BlueprintGraphEditorDiagnostic[]> {
    const out = new Map<string, BlueprintGraphEditorDiagnostic[]>();
    for (const d of diagnostics ?? []) {
        const target = d.target;
        if (target?.kind !== "node") {
            continue;
        }
        if (`${target.graphKind}:${target.graphId}` !== graphKey) {
            continue;
        }
        const list = out.get(target.nodeId) ?? [];
        list.push(d);
        out.set(target.nodeId, list);
    }
    return out;
}

function nodeDiagnosticsSignature(map: ReadonlyMap<string, readonly BlueprintGraphEditorDiagnostic[]>): string {
    return [...map.entries()]
        .map(([nodeId, items]) =>
            `${nodeId}:${items.map(d => `${d.severity}:${d.code ?? ""}:${d.message}`).sort().join("\x1f")}`,
        )
        .sort()
        .join("\x1e");
}

function displayableTargetVariantsSignature(
    map: Record<string, BlueprintFlowNodeData["displayableTargetVariants"]> | undefined,
): string {
    return Object.entries(map ?? {})
        .map(([nodeId, item]) =>
            `${nodeId}:${item?.supported ? "1" : "0"}:${item?.targetLabel ?? ""}:${item?.message ?? ""}:${
                item?.options.map(option => `${option.value}:${option.label}`).join("\x1f") ?? ""
            }`,
        )
        .sort()
        .join("\x1e");
}

/**
 * Keep Call Fn signature snapshots in sync with fn heads declared in the SAME graph.
 * Runs on every IR commit (covers param edits, pin add/remove, wiring, and Return node changes).
 * Cross-graph staleness is healed by the entry tab on open + the validation warning.
 */
function syncSameGraphFnCallSnapshots(ir: BlueprintGraphIr, currentBlueprintId: string | undefined): void {
    if (!currentBlueprintId) {
        return;
    }
    for (const node of Object.values(ir.nodes ?? {})) {
        if (node.type !== BLUEPRINT_NODE_TYPE_FN_CALL) {
            continue;
        }
        const parsed = parseBlueprintFnRef(node.params?.[BLUEPRINT_NODE_PARAM_FN_REF]);
        if (!parsed || parsed.blueprintId !== currentBlueprintId) {
            continue;
        }
        const snapshot = buildBlueprintFnSignatureSnapshotFromIr(ir, parsed.headNodeId);
        if (!snapshot) {
            continue;
        }
        const current = readBlueprintFnSignatureSnapshot(node.params);
        if (current && JSON.stringify(current) === JSON.stringify(snapshot)) {
            continue;
        }
        node.params = { ...(node.params ?? {}), [BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT]: snapshot };
    }
}

function BlueprintFlowCanvasInner({
    nodeCatalog,
    nodeCatalogRevision = 0,
    graphKey,
    ir,
    revision,
    blueprintMembersSig,
    blueprintMemberVariables,
    blueprintPersistentVariables,
    blueprintSavedVariables,
    selectedNodeIds,
    onSelectNodeIds,
    focusNodeId,
    focusNonce,
    onCommitIr,
    onAddNodeAtFlowPosition,
    dragConnectCreate,
    onAddNodeAtFlowPositionAndConnect,
    paletteContext,
    deleteKeyCode = ["Backspace", "Delete"],
    dynamicSelectOptions,
    dynamicSelectOptionsByNodeId,
    diagnostics,
    elementPreviews,
    displayableTargetVariantsByNodeId,
    onBindElementLiteral,
    initialViewport,
    onViewportChange,
    minimap = DEFAULT_BLUEPRINT_MINIMAP_PREFERENCE,
    onMinimapChange,
    currentBlueprintId,
    resolveCallableFnSignature,
    onCreateGroupFrame,
    onCopyNodesAsText,
    onNodeMenuCommand,
    structTypeContext,
}: BlueprintFlowCanvasInnerProps) {
    // React Flow derives document-wide ids from this (the dot-grid `<pattern>`, edge
    // markers, handle element ids, ARIA descriptions) and falls back to a literal "1"
    // when unset — so every un-id'd instance on the page collides, and `url(#pattern-1)`
    // resolves to whichever mounted first. Colons would break React Flow's own
    // querySelector lookups for handles, so strip them out of useId's output.
    const flowId = useId().replace(/:/g, "");
    // A frozen workspace makes the canvas' four mutating gestures inert - node drag, pin connect,
    // right-click-to-add, Delete - and leaves selection, panning, zoom and the minimap exactly as they
    // were. There is nothing to grey out on a drag, so the only honest affordance is that it never
    // starts; see `components/ui/freezeGuard`.
    const freeze = useFreezeGuard(interfaceDocumentFreezeScope());
    const { t, tn } = useTranslation();
    const flowAriaLabels = useFlowAriaLabels();
    // Optional: the canvas also renders where there is no workspace provider (Dev Mode). Null there,
    // and the delete notice below simply does not fire.
    const workspace = useOptionalWorkspace();
    const uiService = useMemo(() => {
        const ctx = workspace?.context;
        return workspace?.isInitialized && ctx ? ctx.services.get<UIService>(Services.UI) : null;
    }, [workspace]);
    const { getNodes, getEdges, getInternalNode, screenToFlowPosition, getViewport, setViewport, setCenter } = useReactFlow();
    const store = useStoreApi();
    const [nodes, setNodes, onNodesChange] = useNodesState<Node<BlueprintFlowNodeData>>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
    /**
     * Which tool the toolbar has selected, which colour the next group takes, and which way the
     * next format runs.
     *
     * All three are view state and stay out of the document on purpose: the tool is where the
     * author's hand is right now, not something about the blueprint, and a colour or a direction
     * the toolbar remembers for the session is the difference between one click and two without
     * writing a preference nobody asked to set.
     */
    const [tool, setTool] = useState<BlueprintCanvasTool>("select");
    const [groupColor, setGroupColor] = useState<string>(BLUEPRINT_COMMENT_DEFAULT_COLOR);
    const [formatDirection, setFormatDirection] = useState<BlueprintLayoutDirection>("horizontal");
    const nodeDiagnosticsByNodeId = useMemo(
        () => buildNodeDiagnosticsByNodeId(diagnostics, graphKey),
        [diagnostics, graphKey],
    );
    const nodeDiagnosticsSig = useMemo(
        () => nodeDiagnosticsSignature(nodeDiagnosticsByNodeId),
        [nodeDiagnosticsByNodeId],
    );
    const displayableTargetVariantsSig = useMemo(
        () => displayableTargetVariantsSignature(displayableTargetVariantsByNodeId),
        [displayableTargetVariantsByNodeId],
    );
    const dynamicSelectOptionsByNodeSig = useMemo(
        () => blueprintDynamicSelectOptionsByNodeSignature(dynamicSelectOptionsByNodeId),
        [dynamicSelectOptionsByNodeId],
    );
    const dynamicSelectOptionsSig = useMemo(
        () => blueprintDynamicSelectOptionsSignature(dynamicSelectOptions),
        [dynamicSelectOptions],
    );
    const elementPreviewsSig = useMemo(
        () => blueprintElementPreviewsSignature(elementPreviews),
        [elementPreviews],
    );
    const variableTypeContext = useMemo<BlueprintGraphVariableTypeInferenceContext>(
        () => ({
            memberVariables: blueprintMemberVariables,
            persistentVariables: blueprintPersistentVariables,
        }),
        [blueprintMemberVariables, blueprintPersistentVariables],
    );
    const variableTypeContextRef = useRef(variableTypeContext);
    variableTypeContextRef.current = variableTypeContext;
    const structTypeContextRef = useRef(structTypeContext);
    structTypeContextRef.current = structTypeContext;
    const irRef = useRef(ir);
    irRef.current = ir;

    const commitBlueprintIr = useCallback(
        (next: BlueprintGraphIr, history?: { mergeKey?: string; mergeWindowMs?: number }) => {
            syncSameGraphFnCallSnapshots(next, currentBlueprintId);
            irRef.current = next;
            onCommitIr(next, history);
        },
        [currentBlueprintId, onCommitIr],
    );

    const patchNodeParam = useCallback(
        (nodeId: string, key: string, value: unknown, history?: BlueprintNodeParamHistoryOptions) => {
            const snap = cloneBlueprintIr(irRef.current);
            const n = snap.nodes?.[nodeId];
            if (!n) {
                return;
            }
            const next = { ...(n.params ?? {}) };
            if (value === undefined) {
                delete next[key];
            } else {
                next[key] = value;
            }
            if (
                key === "from" &&
                (n.type === BLUEPRINT_NODE_TYPE_DISPLAYABLE_ANIMATE_PROPERTY ||
                    n.type === BLUEPRINT_NODE_TYPE_ELEMENT_DISPLAYABLE_ANIMATE_PROPERTY)
            ) {
                if (value === undefined) {
                    delete next[BLUEPRINT_NODE_PARAM_DISPLAYABLE_ANIMATION_FROM_EXPLICIT];
                } else {
                    next[BLUEPRINT_NODE_PARAM_DISPLAYABLE_ANIMATION_FROM_EXPLICIT] = true;
                }
            }
            if (n.type === BLUEPRINT_NODE_TYPE_LOCAL_DECLARE_VAR && key === "valueType") {
                next.defaultValue = resolveBlueprintVariableDefaultValue(typeof value === "string" ? value : undefined);
                const variableId = typeof next.variableId === "string" ? next.variableId : undefined;
                for (const other of Object.values(snap.nodes ?? {})) {
                    if (
                        variableId &&
                        (other.type === BLUEPRINT_NODE_TYPE_LOCAL_GET || other.type === BLUEPRINT_NODE_TYPE_LOCAL_SET) &&
                        other.params?.variableId === variableId
                    ) {
                        const otherParams = { ...(other.params ?? {}) };
                        if (typeof value === "string") {
                            otherParams[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE] = value;
                        } else {
                            delete otherParams[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE];
                        }
                        other.params = otherParams;
                    }
                }
            }
            if (key === "variableId") {
                const selectedVariable =
                    typeof value === "string"
                        ? blueprintMemberVariables.find(variable => variable.value === value)
                        : undefined;
                if (selectedVariable?.valueType) {
                    next[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE] = selectedVariable.valueType;
                } else {
                    delete next[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE];
                }
            } else if (key === "persistentVariableId") {
                const selectedVariable =
                    typeof value === "string"
                        ? blueprintPersistentVariables.find(variable => variable.value === value)
                        : undefined;
                if (selectedVariable?.valueType) {
                    next[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE] = selectedVariable.valueType;
                } else {
                    delete next[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE];
                }
            }
            if (n.type === BLUEPRINT_NODE_TYPE_FN_CALL && key === BLUEPRINT_NODE_PARAM_FN_REF) {
                // Snapshot the selected fn signature so pins render without document access
                // (same-graph refs are re-synced on every commit; cross-blueprint refs need this resolver).
                const snapshot =
                    typeof value === "string" && value.length > 0
                        ? resolveCallableFnSignature?.(value) ?? null
                        : null;
                if (snapshot) {
                    next[BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT] = snapshot;
                } else {
                    delete next[BLUEPRINT_NODE_PARAMS_FN_SIGNATURE_SNAPSHOT];
                }
            }
            n.params = next;
            commitBlueprintIr(snap, history);
        },
        [blueprintMemberVariables, blueprintPersistentVariables, commitBlueprintIr, resolveCallableFnSignature],
    );

    /** Turns a card into another member of its node family, as one undo step. */
    const retypeNode = useCallback(
        (nodeId: string, nextType: string) => {
            const snap = cloneBlueprintIr(irRef.current);
            if (!retypeBlueprintNodeInIr(snap, nodeId, nextType, variableTypeContextRef.current)) {
                return;
            }
            commitBlueprintIr(snap);
        },
        [commitBlueprintIr],
    );
    const retypeNodeRef = useRef(retypeNode);
    retypeNodeRef.current = retypeNode;
    const stableRetypeNode = useCallback((nodeId: string, nextType: string) => {
        retypeNodeRef.current(nodeId, nextType);
    }, []);
    // What this graph may hold, which is what a card's family menu may switch it to: the palette's
    // own answer, so a member the add-node menu would not offer here is not offered on a card either.
    const paletteTypes = useMemo(
        () => new Set(nodeCatalog.listPaletteEntries(paletteContext).map(entry => entry.type)),
        // The revision is the catalogue changing under the same service: a plugin's nodes arriving.
        [nodeCatalog, nodeCatalogRevision, paletteContext],
    );
    const paletteTypesRef = useRef(paletteTypes);
    paletteTypesRef.current = paletteTypes;
    const paletteContextRef = useRef(paletteContext);
    paletteContextRef.current = paletteContext;
    const isFamilyMemberAllowed = useCallback(
        (type: string) => {
            if (paletteTypesRef.current.has(type)) {
                return true;
            }
            // A node that acts on an Element is listed only while this graph holds an Element it fits,
            // and a card of one can be wired to an element some other way. It may be placed wherever
            // its graph kind and owner allow, which is what the palette asks of it too once listed.
            const def = nodeCatalog.get(type);
            return Boolean(
                def?.magicElementTarget &&
                    !def.hideInPalette &&
                    isBlueprintNodeAllowedInGraphContext({ ...def, scope: undefined }, paletteContextRef.current),
            );
        },
        [nodeCatalog],
    );

    const patchNodeParamRef = useRef(patchNodeParam);
    patchNodeParamRef.current = patchNodeParam;
    /**
     * Stable identity so IR sync effect does not re-run on every parent render (reduces jank).
     *
     * A patch that names no history options merges with the previous patch of the same pin. The
     * inline text and number boxes on a card patch on every keystroke, and with nothing to merge on
     * each character was its own undo step: "Hello" took five Ctrl+Z to take back.
     */
    const stablePatchNodeParam = useCallback(
        (nodeId: string, key: string, value: unknown, history?: BlueprintNodeParamHistoryOptions) => {
            patchNodeParamRef.current(nodeId, key, value, history ?? { mergeKey: `node-param:${nodeId}:${key}` });
        },
        [],
    );

    const nodeCatalogRef = useRef(nodeCatalog);
    nodeCatalogRef.current = nodeCatalog;

    const addDynamicInputPin = useCallback(
        (nodeId: string) => {
            const snap = cloneBlueprintIr(irRef.current);
            const n = snap.nodes?.[nodeId];
            if (!n) {
                return;
            }
            const def = nodeCatalogRef.current.get(n.type);
            const d = def?.dynamicInputPins;
            if (!def || !d) {
                return;
            }
            const params = { ...(n.params ?? {}) };
            const nextIds = generateNextDynamicInputPinIds(def, params);
            const list = [...readDynamicInputPinIds(params, d.storageKey), ...nextIds];
            params[d.storageKey] = list;
            if (d.pinLabelParamKey) {
                const labels = readDynamicInputPinLabels(params, d.pinLabelParamKey);
                const nextLabels = { ...labels };
                for (const nextId of nextIds) {
                    nextLabels[nextId] = generateUniqueDynamicPinLabel(
                        nextLabels,
                        d.defaultPinLabelPrefix ?? d.labelPrefix ?? "input",
                        t,
                    );
                }
                params[d.pinLabelParamKey] = nextLabels;
            }
            n.params = params;
            commitBlueprintIr(snap);
        },
        [commitBlueprintIr, t],
    );

    const removeDynamicInputPin = useCallback(
        (nodeId: string, pinId: string) => {
            const snap = cloneBlueprintIr(irRef.current);
            const n = snap.nodes?.[nodeId];
            if (!n) {
                return;
            }
            const def = nodeCatalogRef.current.get(n.type);
            const d = def?.dynamicInputPins;
            if (!def || !d || d.fixedDataInputIds.includes(pinId)) {
                return;
            }
            if (!readDynamicInputPinIds(n.params, d.storageKey).includes(pinId)) {
                return;
            }
            const removalIds = getDynamicInputPinRemovalIds(def, n.params, pinId);
            const removalIdSet = new Set(removalIds);
            const params = { ...(n.params ?? {}) };
            const list = readDynamicInputPinIds(params, d.storageKey).filter(id => !removalIdSet.has(id));
            if (list.length > 0) {
                params[d.storageKey] = list;
            } else {
                delete params[d.storageKey];
            }
            for (const removalId of removalIds) {
                delete params[removalId];
            }
            const openRaw = params[BLUEPRINT_NODE_PARAMS_INLINE_LITERAL_PINS_KEY];
            if (Array.isArray(openRaw)) {
                const nextOpen = openRaw.filter(
                    (x): x is string => typeof x === "string" && !removalIdSet.has(x),
                );
                if (nextOpen.length > 0) {
                    params[BLUEPRINT_NODE_PARAMS_INLINE_LITERAL_PINS_KEY] = nextOpen;
                } else {
                    delete params[BLUEPRINT_NODE_PARAMS_INLINE_LITERAL_PINS_KEY];
                }
            }
            if (d.pinLabelParamKey) {
                const labels = readDynamicInputPinLabels(params, d.pinLabelParamKey);
                for (const removalId of removalIds) {
                    delete labels[removalId];
                }
                if (Object.keys(labels).length > 0) {
                    params[d.pinLabelParamKey] = labels;
                } else {
                    delete params[d.pinLabelParamKey];
                }
            }
            if (d.pinValueTypeParamKey) {
                const valueTypes = readDynamicInputPinValueTypes(params, d.pinValueTypeParamKey);
                for (const removalId of removalIds) {
                    delete valueTypes[removalId];
                }
                if (Object.keys(valueTypes).length > 0) {
                    params[d.pinValueTypeParamKey] = valueTypes;
                } else {
                    delete params[d.pinValueTypeParamKey];
                }
            }
            n.params = params;
            snap.edges = (snap.edges ?? []).filter(
                e =>
                    !(e.to.nodeId === nodeId && removalIdSet.has(e.to.port)) &&
                    !(e.from.nodeId === nodeId && removalIdSet.has(e.from.port)),
            );
            commitBlueprintIr(snap);
        },
        [commitBlueprintIr],
    );

    const addDynamicInputPinRef = useRef(addDynamicInputPin);
    addDynamicInputPinRef.current = addDynamicInputPin;
    /**
     * The project save-field editor, opened from a save node's card.
     *
     * Owned here rather than by the card: the card is rendered inside the flow surface, which is
     * scaled and translated by the viewport transform, and a dialog mounted inside it would inherit
     * both. The canvas is outside that transform, and the modal itself lands in the window overlay
     * host from there.
     */
    const [saveSchemaEditorOpen, setSaveSchemaEditorOpen] = useState(false);
    const openSaveSchemaEditor = useCallback(() => setSaveSchemaEditorOpen(true), []);

    /**
     * Groups sized to the cards they hold, from the frame's own title row or the context menu.
     *
     * The counterpart to a frame that only ever grows: dropping a card into a group stretches it,
     * and this is how the author takes the slack back. Membership is read from the canvas at the
     * moment of the click - the same containment test the drop used - so what a frame closes around
     * is exactly what it was holding when the button was pressed.
     *
     * Smallest first, each answer feeding the next, so fitting a group and the group around it in
     * one gesture wraps the result rather than the rectangle the inner frame started at. One
     * commit for the lot: it is one gesture, and one undo should take all of it back.
     */
    const fitGroupFrames = useCallback(
        (frameIds: readonly string[]) => {
            const wanted = new Set(frameIds);
            const working = new Map(
                readBlueprintCanvasBoxes(getNodes() as Node<BlueprintFlowNodeData>[]).map(box => [box.id, box]),
            );
            const innermostFirst = [...working.values()]
                .filter(box => box.isFrame && wanted.has(box.id))
                .sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : 1));
            const fitted: Array<readonly [string, BlueprintFrameRect]> = [];
            for (const frame of innermostFirst) {
                const rect = fitBlueprintGroupFrame(frame, [...working.values()]);
                if (
                    rect.x === frame.x &&
                    rect.y === frame.y &&
                    rect.width === frame.width &&
                    rect.height === frame.height
                ) {
                    continue;
                }
                working.set(frame.id, { ...frame, ...rect });
                fitted.push([frame.id, rect]);
            }
            if (fitted.length === 0) {
                return;
            }
            const next = cloneBlueprintIr(irRef.current);
            for (const [id, rect] of fitted) {
                const node = next.nodes?.[id];
                if (node) {
                    node.params = { ...(node.params ?? {}), width: rect.width, height: rect.height };
                    writeNodeEditorLayout(node, { x: rect.x, y: rect.y });
                }
            }
            commitBlueprintIr(next);
        },
        [commitBlueprintIr, getNodes],
    );

    /** The button on a frame's title row acts on that one frame. */
    const fitGroupFrame = useCallback((frameId: string) => fitGroupFrames([frameId]), [fitGroupFrames]);

    const closeSaveSchemaEditor = useCallback(() => setSaveSchemaEditorOpen(false), []);

    const stableAddDynamicInputPin = useCallback((nodeId: string) => {
        addDynamicInputPinRef.current(nodeId);
    }, []);

    const removeDynamicInputPinRef = useRef(removeDynamicInputPin);
    removeDynamicInputPinRef.current = removeDynamicInputPin;
    const stableRemoveDynamicInputPin = useCallback((nodeId: string, pinId: string) => {
        removeDynamicInputPinRef.current(nodeId, pinId);
    }, []);

    /** Avoid onSelectionChange feedback while we push selection from props into React Flow (prevents update loops). */
    const suppressSelectionEventsRef = useRef(false);
    const selectedNodeIdsRef = useRef(selectedNodeIds);
    selectedNodeIdsRef.current = selectedNodeIds;
    /**
     * The graph whose nodes React Flow has actually been handed. It lags `graphKey` by one commit,
     * and the gap is not cosmetic: `<ReactFlow>` is a child, so React runs its selection listener
     * BEFORE the effect below hands over the new graph — and that first event still describes the
     * graph being left. On a switch that carries a selection (the diagnostics list naming a node in
     * another graph) it says "nothing is selected", which used to be written straight back over the
     * node the author had just asked to be taken to.
     *
     * The suppression flag alone cannot cover this: it is raised in that same parent effect, which
     * is to say one beat too late. It still covers the beat after, so the two run in sequence.
     */
    const syncedGraphKeyRef = useRef<string | null>(null);
    const graphKeyRef = useRef(graphKey);
    graphKeyRef.current = graphKey;

    /**
     * Replacing the nodes array during a drag (e.g. IR revision from inline literal edit) drops React Flow's
     * drag state and triggers dev warning #015. Keep live positions from RF while a drag is active.
     */
    const isNodeDragActiveRef = useRef(false);

    const lastStructuralRef = useRef<{
        graphKey: string;
        revision: number;
        membersSig: string;
        diagnosticsSig: string;
        elementPreviewsSig: string;
        displayableTargetVariantsSig: string;
        dynamicSelectOptionsByNodeSig: string;
        dynamicSelectOptionsSig: string;
        /** The shapes the pins were typed with; a list's columns changing retypes its readers. */
        structTypeContext: BlueprintStructTypeInferenceContext | undefined;
        /** The translator the wires were named with; a new one is a language switch. */
        t: typeof t;
    } | null>(null);
    const lastNodeCatalogRef = useRef({ catalog: nodeCatalog, revision: nodeCatalogRevision });

    /**
     * The creation menu holds its own open/closed state and is reached through this handle.
     *
     * Deliberately a ref rather than canvas state: opening the menu is a right-click, and a right-click
     * that re-rendered the canvas would put the whole React Flow subtree through reconciliation before
     * the menu could appear — which is most of what made the gesture take a visible moment. Nothing on
     * the canvas depends on whether the menu is up, so nothing here has to know.
     */
    const addMenuRef = useRef<BlueprintAddNodeMenuHostHandle | null>(null);

    const [pendingPlacementEntry, setPendingPlacementEntry] = useState<BlueprintNodeEditorCatalogEntry | null>(null);
    const pendingPlacementEntryRef = useRef<BlueprintNodeEditorCatalogEntry | null>(null);
    pendingPlacementEntryRef.current = pendingPlacementEntry;
    const pendingPlacementPosRef = useRef({ x: 0, y: 0 });
    /** Latest screen pointer; used so preview snaps to cursor when picking a type (menu flow pos is stale). */
    const lastPointerClientRef = useRef({ x: 0, y: 0 });
    const controlPanStateRef = useRef<{
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startViewport: Viewport;
        latestViewport: Viewport;
    } | null>(null);

    useEffect(() => {
        const sync = (e: PointerEvent) => {
            lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
        };
        window.addEventListener("pointermove", sync, { passive: true });
        window.addEventListener("pointerdown", sync, { passive: true });
        return () => {
            window.removeEventListener("pointermove", sync);
            window.removeEventListener("pointerdown", sync);
        };
    }, []);

    const cancelPendingPlacement = useCallback(() => {
        pendingPlacementEntryRef.current = null;
        setPendingPlacementEntry(null);
        setNodes(nds =>
            nds.some(n => n.id === BP_PLACEMENT_PREVIEW_ID)
                ? nds.filter(n => n.id !== BP_PLACEMENT_PREVIEW_ID)
                : nds,
        );
    }, [setNodes]);

    const commitPendingPlacement = useCallback(() => {
        const entry = pendingPlacementEntryRef.current;
        if (!entry) {
            return;
        }
        const pos = pendingPlacementPosRef.current;
        cancelPendingPlacement();
        const newId = onAddNodeAtFlowPosition?.(entry, pos);
        if (typeof newId === "string" && newId.length > 0) {
            onSelectNodeIds([newId]);
        }
    }, [cancelPendingPlacement, onAddNodeAtFlowPosition, onSelectNodeIds]);

    const commitPendingPlacementRef = useRef(commitPendingPlacement);
    commitPendingPlacementRef.current = commitPendingPlacement;

    useLayoutEffect(() => {
        if (!pendingPlacementEntry) {
            return;
        }
        pendingPlacementPosRef.current = screenToFlowPosition(lastPointerClientRef.current);
    }, [pendingPlacementEntry, screenToFlowPosition]);

    useEffect(() => {
        if (!pendingPlacementEntry) {
            return;
        }
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                cancelPendingPlacement();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [cancelPendingPlacement, pendingPlacementEntry]);

    useEffect(() => {
        if (!pendingPlacementEntry) {
            return;
        }
        const onMove = (e: MouseEvent) => {
            const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
            pendingPlacementPosRef.current = p;
            setNodes(nds =>
                nds.map(n =>
                    n.id === BP_PLACEMENT_PREVIEW_ID ? { ...n, position: p, draggable: false } : n,
                ),
            );
        };
        window.addEventListener("mousemove", onMove);
        return () => window.removeEventListener("mousemove", onMove);
    }, [pendingPlacementEntry, screenToFlowPosition, setNodes]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const pan = controlPanStateRef.current;
            if (!pan || event.pointerId !== pan.pointerId) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();

            const nextViewport = {
                x: pan.startViewport.x + event.clientX - pan.startClientX,
                y: pan.startViewport.y + event.clientY - pan.startClientY,
                zoom: pan.startViewport.zoom,
            };
            pan.latestViewport = nextViewport;
            void setViewport(nextViewport, { duration: 0 });
        };

        const finishPointerPan = (event: PointerEvent) => {
            const pan = controlPanStateRef.current;
            if (!pan || event.pointerId !== pan.pointerId) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            controlPanStateRef.current = null;
            onViewportChange?.(pan.latestViewport);
        };

        window.addEventListener("pointermove", handlePointerMove, { passive: false });
        window.addEventListener("pointerup", finishPointerPan, { passive: false });
        window.addEventListener("pointercancel", finishPointerPan, { passive: false });
        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", finishPointerPan);
            window.removeEventListener("pointercancel", finishPointerPan);
        };
    }, [onViewportChange, setViewport]);

    useEffect(() => {
        const snap = irRef.current;
        suppressSelectionEventsRef.current = true;
        syncedGraphKeyRef.current = graphKey;

        const prevStruct = lastStructuralRef.current;
        const catalogChanged =
            lastNodeCatalogRef.current.catalog !== nodeCatalog || lastNodeCatalogRef.current.revision !== nodeCatalogRevision;
        lastNodeCatalogRef.current = { catalog: nodeCatalog, revision: nodeCatalogRevision };
        const structural =
            catalogChanged ||
            !prevStruct ||
            prevStruct.graphKey !== graphKey ||
            prevStruct.revision !== revision ||
            prevStruct.membersSig !== blueprintMembersSig ||
            prevStruct.diagnosticsSig !== nodeDiagnosticsSig ||
            prevStruct.elementPreviewsSig !== elementPreviewsSig ||
            prevStruct.displayableTargetVariantsSig !== displayableTargetVariantsSig ||
            prevStruct.dynamicSelectOptionsByNodeSig !== dynamicSelectOptionsByNodeSig ||
            prevStruct.dynamicSelectOptionsSig !== dynamicSelectOptionsSig ||
            prevStruct.structTypeContext !== structTypeContext ||
            prevStruct.t !== t;

        if (structural) {
            lastStructuralRef.current = {
                graphKey,
                revision,
                membersSig: blueprintMembersSig,
                diagnosticsSig: nodeDiagnosticsSig,
                elementPreviewsSig,
                displayableTargetVariantsSig,
                dynamicSelectOptionsByNodeSig,
                dynamicSelectOptionsSig,
                structTypeContext,
                t,
            };
            // Typed once for both the cards and the wires, so a wire is coloured by the pin types
            // the card it leaves draws.
            const typedSnap = withInferredBlueprintStructTypes(snap, structTypeContext);
            const base = blueprintIrToFlowNodes(
                typedSnap,
                nodeCatalog,
                stablePatchNodeParam,
                blueprintMemberVariables,
                blueprintPersistentVariables,
                blueprintSavedVariables,
                stableAddDynamicInputPin,
                stableRemoveDynamicInputPin,
                dynamicSelectOptions,
                dynamicSelectOptionsByNodeId,
                nodeDiagnosticsByNodeId,
                elementPreviews,
                displayableTargetVariantsByNodeId,
                onBindElementLiteral,
                openSaveSchemaEditor,
                fitGroupFrame,
                stableRetypeNode,
                isFamilyMemberAllowed,
            );
            setNodes(prevNodes => {
                const withSel = applyBlueprintFlowNodeSelection(base, selectedNodeIdsRef.current);
                let out = withSel;
                if (pendingPlacementEntry) {
                    out = [
                        ...withSel,
                        buildPlacementPreviewFlowNode(
                            pendingPlacementEntry,
                            pendingPlacementPosRef.current,
                            blueprintMemberVariables,
                            blueprintPersistentVariables,
                            blueprintSavedVariables,
                        ),
                    ];
                }
                if (!isNodeDragActiveRef.current) {
                    return out;
                }
                const prevById = new Map(prevNodes.map(n => [n.id, n]));
                return out.map(n => {
                    const live = prevById.get(n.id);
                    return live ? { ...n, position: live.position } : n;
                });
            });
            // Each wire is named from the cards just built, so its accessible name is the one the
            // hover tooltip would give its ends rather than React Flow's, which reads out node ids.
            const cards = new Map(base.map(node => [node.id, node.data]));
            setEdges(
                blueprintIrToFlowEdges(typedSnap, nodeCatalog, variableTypeContext).map(edge => ({
                    ...edge,
                    ariaLabel: nameBlueprintWire(edge, nodeId => cards.get(nodeId), t),
                })),
            );
        } else {
            setNodes(nds => {
                const withoutPreview = nds.filter(n => n.id !== BP_PLACEMENT_PREVIEW_ID);
                if (withoutPreview.length === 0 && !pendingPlacementEntry) {
                    return nds;
                }
                const next = applyBlueprintFlowNodeSelection(withoutPreview, selectedNodeIdsRef.current);
                if (!pendingPlacementEntry) {
                    return next;
                }
                return [
                    ...next,
                    buildPlacementPreviewFlowNode(
                        pendingPlacementEntry,
                        pendingPlacementPosRef.current,
                        blueprintMemberVariables,
                        blueprintPersistentVariables,
                        blueprintSavedVariables,
                    ),
                ];
            });
        }

        const timer = window.setTimeout(() => {
            suppressSelectionEventsRef.current = false;
        }, 0);
        return () => window.clearTimeout(timer);
    }, [
        blueprintMemberVariables,
        blueprintPersistentVariables,
        blueprintSavedVariables,
        blueprintMembersSig,
        variableTypeContext,
        structTypeContext,
        graphKey,
        nodeCatalog,
        nodeCatalogRevision,
        revision,
        blueprintSelectedNodesDependencyKey(selectedNodeIds),
        pendingPlacementEntry,
        stablePatchNodeParam,
        stableAddDynamicInputPin,
        stableRemoveDynamicInputPin,
        dynamicSelectOptions,
        dynamicSelectOptionsByNodeId,
        dynamicSelectOptionsByNodeSig,
        dynamicSelectOptionsSig,
        nodeDiagnosticsByNodeId,
        nodeDiagnosticsSig,
        elementPreviews,
        elementPreviewsSig,
        displayableTargetVariantsByNodeId,
        displayableTargetVariantsSig,
        onBindElementLiteral,
        openSaveSchemaEditor,
        fitGroupFrame,
        setEdges,
        setNodes,
        t,
    ]);

    /**
     * The focus request currently owed, keyed so that clicking the same diagnostic again re-centres
     * after the author has panned away — and so that a request is only owed while the node it names
     * is actually in this graph. Read off the IR rather than off `nodes`, which still holds the
     * previous graph's nodes for the render in which the graph is switched.
     */
    const focusRequestKey =
        focusNodeId && ir.nodes?.[focusNodeId] ? `${graphKey}:${focusNodeId}:${focusNonce ?? 0}` : null;
    const appliedFocusKeyRef = useRef<string | null>(null);
    const focusPendingRef = useRef(false);
    focusPendingRef.current = focusRequestKey !== null && focusRequestKey !== appliedFocusKeyRef.current;
    /** The last focus request made of this canvas, which an opening fit still waiting gives way to. */
    const lastFocusRequestRef = useRef<string | null>(null);
    if (focusRequestKey) {
        lastFocusRequestRef.current = focusRequestKey;
    }

    /**
     * The graph whose opening view is in place. Until it is, the graph is not drawn: React Flow mounts
     * a graph at the origin at 100%, and the fit below can only be taken frames later, once every card
     * has been measured and the pane has stopped changing size - so every layer opened flashed up at
     * the wrong place and zoom, then jumped to its frame. A graph opened where the author left it is in
     * place from the start and is drawn at once, unless it is opened to reveal a node, which then lands
     * without the glide meant for moving within a graph already on screen.
     */
    const [framedGraphKey, setFramedGraphKey] = useState<string | null>(null);
    const framedGraphKeyRef = useRef(framedGraphKey);
    framedGraphKeyRef.current = framedGraphKey;
    const awaitingOpeningFrame = framedGraphKey !== graphKey && (!initialViewport || focusPendingRef.current);

    useEffect(() => {
        // Opening a graph to reveal one node in it: fitting the whole graph first would be a jump
        // to somewhere the author did not ask to look, followed immediately by another one.
        if (focusPendingRef.current) {
            return undefined;
        }
        if (initialViewport) {
            setFramedGraphKey(graphKey);
            return undefined;
        }
        // The same holds for a node asked for while the fit is still waiting: a blueprint opened at
        // a node names it a render after the graph it is in, and the fit would land on top of it.
        const focusRequestAtStart = lastFocusRequestRef.current;
        // The zoom menu's own "fit", so the two agree, and so the graph is framed in the part of the
        // canvas the layer panel leaves rather than partly behind it. Framed once every card has
        // been measured - a card not sized yet would count as a point, and the frame would overshoot -
        // and once the pane has stopped changing size: coming from a script layer, the canvas slides
        // out from beside the panel to under it, and a frame taken mid-slide is a frame of a pane
        // that is about to be wider.
        let frame = 0;
        let framesLeft = MAX_FRAMES_BEFORE_FITTING;
        let lastWidth = Number.NaN;
        const fitWhenMeasured = () => {
            if (lastFocusRequestRef.current !== focusRequestAtStart) {
                return;
            }
            const state = store.getState();
            const measured = [...state.nodeLookup.values()].every(node => node.hidden || node.measured.width !== undefined);
            const settled = state.width === lastWidth;
            lastWidth = state.width;
            if ((!measured || !settled) && framesLeft > 0) {
                framesLeft -= 1;
                frame = window.requestAnimationFrame(fitWhenMeasured);
                return;
            }
            const viewport = frameBlueprintGraph(state, "contain");
            if (viewport) {
                setViewport(viewport, { duration: 0 });
            }
            setFramedGraphKey(graphKey);
        };
        // Two frames at the least, as before: the graph's nodes reach the store a frame after it is
        // switched to.
        frame = window.requestAnimationFrame(() => {
            frame = window.requestAnimationFrame(fitWhenMeasured);
        });
        return () => window.cancelAnimationFrame(frame);
    }, [graphKey, initialViewport, setViewport, store]);

    /**
     * Bring the requested node into view: in the part of the pane the layer panel leaves, at the
     * author's zoom unless the card would not fit at it (`frameBlueprintNode`). Centring on the whole
     * pane put a node half behind the panel, and a graph opened at a node used to be fitted whole
     * instead, which on a wide graph left the node at an edge or off the canvas altogether.
     *
     * Waits for React Flow to have measured the node, and for the answer to hold still for a frame.
     * On a graph switch the node has not been measured: the effect first runs against the previous
     * graph's `nodes`, then against freshly built ones that carry no dimensions yet, and framing a
     * node of size 0 lands its top-left corner where its middle belongs. The dimensions arrive as a
     * node change, which puts this effect back on its feet. Holding still covers the rest, the way
     * the opening fit waits: a tab just opened, or a canvas sliding out from beside the panel,
     * reports a pane size that is about to change, and the seeded entry nodes share their ids
     * across graphs, so the card read in the frame of a switch can be the previous graph's. And it
     * waits for the tab to be on screen: a tab restored behind another one is mounted under
     * `display: none`, where the layer panel measures no width and the node would be framed as if
     * the panel were not there.
     */
    const hostVisible = useHostVisible();
    useEffect(() => {
        if (!focusRequestKey || !focusNodeId || focusRequestKey === appliedFocusKeyRef.current || !hostVisible) {
            return undefined;
        }
        let frame = 0;
        let framesLeft = MAX_FRAMES_BEFORE_FITTING;
        let last: { x: number; y: number; zoom: number } | null = null;
        const revealWhenSettled = () => {
            const viewport = frameBlueprintNode(store.getState(), focusNodeId, getViewport());
            const settled =
                viewport !== null && last !== null && last.x === viewport.x && last.y === viewport.y && last.zoom === viewport.zoom;
            last = viewport;
            if (!viewport && framesLeft <= 0) {
                setFramedGraphKey(graphKey);
                return;
            }
            if (!viewport || (!settled && framesLeft > 0)) {
                framesLeft -= 1;
                frame = window.requestAnimationFrame(revealWhenSettled);
                return;
            }
            appliedFocusKeyRef.current = focusRequestKey;
            void setViewport(viewport, { duration: framedGraphKeyRef.current === graphKey ? 220 : 0 });
            setFramedGraphKey(graphKey);
        };
        revealWhenSettled();
        return () => window.cancelAnimationFrame(frame);
    }, [focusRequestKey, focusNodeId, graphKey, hostVisible, nodes, getViewport, setViewport, store]);

    /**
     * Drawn where it is rather than not at all, should neither the fit nor the reveal land - a node
     * asked for and taken back before it was reached leaves both of them standing aside.
     */
    useEffect(() => {
        if (!awaitingOpeningFrame || !hostVisible) {
            return undefined;
        }
        const timer = window.setTimeout(() => setFramedGraphKey(graphKey), OPENING_FRAME_GIVE_UP_MS);
        return () => window.clearTimeout(timer);
    }, [awaitingOpeningFrame, graphKey, hostVisible]);

    /** Clicking the overview goes there, keeping the author's zoom - the same bargain the reveal above strikes. */
    const jumpToMinimapPoint = useCallback(
        (_event: ReactMouseEvent, position: { x: number; y: number }) => {
            void setCenter(position.x, position.y, { zoom: getViewport().zoom, duration: 220 });
        },
        [getViewport, setCenter],
    );

    /** Where the overview's own menu is open, if it is. */
    const [minimapMenu, setMinimapMenu] = useState<{ x: number; y: number } | null>(null);

    /** Every path that changes the overview goes through here, and closes its menu behind itself. */
    const applyMinimapPreference = useCallback(
        (next: BlueprintMinimapPreference) => {
            onMinimapChange?.(next);
            setMinimapMenu(null);
        },
        [onMinimapChange],
    );

    const setMinimapSize = useCallback(
        (size: BlueprintMinimapSize) => applyMinimapPreference({ visible: true, size }),
        [applyMinimapPreference],
    );

    const minimapMenuItems = useMemo<ContextMenuDef>(() => {
        const sizeRows: ContextMenuDef = BLUEPRINT_MINIMAP_SIZE_ORDER.map(size => ({
            id: `minimap-size-${size}`,
            label: t(`blueprint.minimap.size.${size}` as const),
            // The current size wears the tick rather than being disabled: a greyed row reads as
            // "not available here", and this one is available - it is simply already chosen.
            icon: minimap.size === size ? <Check className="h-3.5 w-3.5" /> : undefined,
            onClick: () => setMinimapSize(size),
        }));
        return [
            ...sizeRows,
            { id: "minimap-sep", separator: true },
            {
                id: "minimap-hide",
                label: t("blueprint.minimap.hide"),
                icon: <EyeOff className="h-3.5 w-3.5" />,
                onClick: () => applyMinimapPreference({ ...minimap, visible: false }),
            },
        ];
    }, [applyMinimapPreference, minimap, setMinimapSize, t]);

    const onSelectionChange = useCallback(
        ({ nodes: sel }: { nodes: Node[] }) => {
            if (suppressSelectionEventsRef.current || syncedGraphKeyRef.current !== graphKeyRef.current) {
                return;
            }
            const nextIds = sel.map(n => n.id);
            if (blueprintSelectionIdsEqual(nextIds, selectedNodeIdsRef.current)) {
                return;
            }
            onSelectNodeIds(nextIds);
        },
        [onSelectNodeIds],
    );

    /**
     * What a frame is carrying, fixed the moment the drag starts.
     *
     * Membership has to be settled once and then left alone: recomputing it mid-drag would let a
     * frame pick up every card it swept over and drop the ones it left behind, so the group would
     * change shape while the author was only moving it. `origin` is where the frame stood at the
     * start, which is what the live offset is measured from.
     */
    const groupDragRef = useRef<{
        start: Map<string, { x: number; y: number }>;
        origin: { x: number; y: number };
    } | null>(null);

    /**
     * Where the drag would land, read once at the start of it.
     *
     * A group has no member list to add a card to, so a drop into one is a drop onto a rectangle -
     * and until it is over, nothing on the canvas says which rectangle. This is what the outline and
     * the resize are worked out from: the frames the drag is not carrying, at the size they were
     * before it started, and every box it is carrying, at where each stood then. Both are fixed for
     * the length of the drag, so the answer only ever changes because the pointer moved.
     */
    const dropTargetRef = useRef<{
        frames: BlueprintFrameBox[];
        colorByFrameId: Map<string, string>;
        dragged: BlueprintFrameBox[];
        pointerId: string;
        origin: { x: number; y: number };
    } | null>(null);
    const dropPreviewRef = useRef<BlueprintGroupDropPreviewHandle>(null);

    /** The frames as they would stand if the drag were let go now, and which one is taking it. */
    const readGroupDropAt = useCallback(
        (position: { x: number; y: number }) => {
            const drop = dropTargetRef.current;
            if (!drop) {
                return null;
            }
            const dx = position.x - drop.origin.x;
            const dy = position.y - drop.origin.y;
            const moved = drop.dragged.map(box => ({ ...box, x: box.x + dx, y: box.y + dy }));
            const pointer = moved.find(box => box.id === drop.pointerId);
            const target = pointer ? pickBlueprintGroupDropTarget(drop.frames, pointer) : null;
            return target ? { drop, target, moved } : null;
        },
        [],
    );

    const onNodeDragStart = useCallback(
        (_event: BlueprintNodeDragEvent, node: Node, dragged: Node[]) => {
            isNodeDragActiveRef.current = true;
            groupDragRef.current = null;
            dropTargetRef.current = null;
            dropPreviewRef.current?.clear();

            const flowNodes = getNodes() as Node<BlueprintFlowNodeData>[];
            const boxes = readBlueprintCanvasBoxes(flowNodes);
            const draggedIds = new Set(dragged.map(n => n.id));
            const frames = boxes.filter(box => box.isFrame && draggedIds.has(box.id));

            // React Flow already moves everything in the selection. Anything it is moving is left
            // out here, or a card that is both selected and inside the frame would travel twice.
            const start = new Map<string, { x: number; y: number }>();
            for (const frame of frames) {
                for (const id of blueprintGroupMemberIds(frame.id, frame, boxes)) {
                    if (draggedIds.has(id) || start.has(id)) {
                        continue;
                    }
                    const member = boxes.find(box => box.id === id);
                    if (member) {
                        start.set(id, { x: member.x, y: member.y });
                    }
                }
            }
            if (start.size > 0) {
                groupDragRef.current = { start, origin: { x: node.position.x, y: node.position.y } };
            }

            // A frame the drag is carrying cannot be the frame the drag is aimed at: it travels
            // with the card, so it would claim it wherever the card went. Neither can anything
            // inside such a frame, which is carried for the same reason.
            const moving = new Set([...draggedIds, ...start.keys()]);
            const candidates = boxes.filter(box => box.isFrame && !moving.has(box.id));
            if (candidates.length === 0 || !boxes.some(box => box.id === node.id)) {
                return;
            }
            dropTargetRef.current = {
                frames: candidates,
                colorByFrameId: new Map(
                    candidates.map(frame => [frame.id, readBlueprintFrameOutlineColor(flowNodes, frame.id)]),
                ),
                dragged: boxes.filter(box => moving.has(box.id)),
                pointerId: node.id,
                origin: { x: node.position.x, y: node.position.y },
            };
        },
        [getNodes],
    );

    const onNodeDrag = useCallback(
        (_event: BlueprintNodeDragEvent, node: Node) => {
            const carried = groupDragRef.current;
            if (carried) {
                const dx = node.position.x - carried.origin.x;
                const dy = node.position.y - carried.origin.y;
                setNodes(nds =>
                    nds.map(n => {
                        const from = carried.start.get(n.id);
                        return from ? { ...n, position: { x: from.x + dx, y: from.y + dy } } : n;
                    }),
                );
            }
            const landing = readGroupDropAt(node.position);
            if (!landing) {
                dropPreviewRef.current?.clear();
                return;
            }
            dropPreviewRef.current?.show({
                rect: growBlueprintFrameToHold(landing.target, landing.moved),
                color: landing.drop.colorByFrameId.get(landing.target.id) ?? BLUEPRINT_GROUP_DROP_FALLBACK_COLOR,
            });
        },
        [readGroupDropAt, setNodes],
    );

    /**
     * Let go: the positions are written, and the group the cards were dropped into is stretched
     * around them so that it really holds what it looked like it was about to hold.
     *
     * One commit, so one undo takes back the move and the resize together - they are one gesture,
     * and an undo that left a group standing open around nothing would be a puzzle to read.
     */
    const onNodeDragStop = useCallback(
        (_event: BlueprintNodeDragEvent, node: Node) => {
            isNodeDragActiveRef.current = false;
            groupDragRef.current = null;
            dropPreviewRef.current?.clear();

            // A press that went nowhere is a click, and a click reshapes nothing. Without this,
            // selecting a card that had always straddled a frame's edge would resize the frame
            // around it - a document change the author never asked for and did not gesture at.
            const origin = dropTargetRef.current?.origin;
            const stayedPut = origin ? node.position.x === origin.x && node.position.y === origin.y : true;
            const landing = stayedPut ? null : readGroupDropAt(node.position);
            dropTargetRef.current = null;
            const next = cloneBlueprintIr(irRef.current);
            applyFlowPositionsToIr(next, getNodes() as Node[]);
            if (landing) {
                const grown = growBlueprintGroupFramesForDrop(
                    landing.drop.frames,
                    landing.target.id,
                    landing.moved,
                );
                for (const [id, rect] of Object.entries(grown)) {
                    const frameNode = next.nodes?.[id];
                    if (frameNode) {
                        frameNode.params = { ...(frameNode.params ?? {}), width: rect.width, height: rect.height };
                        writeNodeEditorLayout(frameNode, { x: rect.x, y: rect.y });
                    }
                }
            }
            commitBlueprintIr(next);
        },
        [commitBlueprintIr, getNodes, readGroupDropAt],
    );

    /**
     * Cards moved with the arrow keys. React Flow moves a selected, focused card itself and reports
     * it as a position change, but only a drag ever wrote positions back to the graph - so the card
     * moved on screen and snapped back at the next rebuild (switching layers did it). A change that
     * arrives while no drag is under way is that move; it is written once the nodes have taken it,
     * and a run of presses merges into one undo step.
     */
    const pendingKeyboardMoveRef = useRef(false);
    const handleNodesChange = useCallback((changes: NodeChange<Node<BlueprintFlowNodeData>>[]) => {
        onNodesChange(changes);
        if (
            !isNodeDragActiveRef.current
            && changes.some(change => change.type === "position" && change.position !== undefined && !change.dragging)
        ) {
            pendingKeyboardMoveRef.current = true;
        }
    }, [onNodesChange]);
    useEffect(() => {
        if (!pendingKeyboardMoveRef.current) {
            return;
        }
        pendingKeyboardMoveRef.current = false;
        const next = cloneBlueprintIr(irRef.current);
        applyFlowPositionsToIr(next, nodes as Node[]);
        commitBlueprintIr(next, { mergeKey: "keyboard-move" });
    }, [nodes, commitBlueprintIr]);

    /**
     * Draw a frame around a set of cards.
     *
     * The rectangle is worked out here because only the canvas knows how big those cards measured;
     * the node itself is made by the owning tab, which is where ids and the blueprint document are.
     * The colour is remembered so the next group costs one click rather than two.
     *
     * The ids are passed in rather than read off the selection, because the context menu acts on
     * what it captured when it opened - which is not always what the selection has caught up to.
     */
    const createGroupFromIds = useCallback(
        (ids: readonly string[], color: string) => {
            if (!onCreateGroupFrame) {
                return;
            }
            setGroupColor(color);
            const wanted = new Set(ids);
            const boxes = readBlueprintCanvasBoxes(getNodes() as Node<BlueprintFlowNodeData>[]).filter(box =>
                wanted.has(box.id),
            );
            const frame = computeBlueprintGroupFrame(boxes);
            if (!frame) {
                return;
            }
            const id = onCreateGroupFrame({ ...frame, color, name: t("blueprint.group.untitled") });
            if (id) {
                onSelectNodeIds([id]);
            }
        },
        [getNodes, onCreateGroupFrame, onSelectNodeIds, t],
    );

    /** The toolbar's Group button: whatever is selected, in the colour it is showing. */
    const createGroupFromSelection = useCallback(
        (color: string) => createGroupFromIds(selectedNodeIdsRef.current, color),
        [createGroupFromIds],
    );

    /**
     * Lay the whole graph out again: left to right along the way its wires run, or down the page
     * for an author who would rather read a long chain that way.
     *
     * The layout is handed every card as it measured, with its pins where React Flow drew them, so
     * it can line execution pins up along a row and stack a card's feeders in the order of its
     * inputs. Comments go too: a note is moved to sit above the piece of graph it was written over,
     * and a frame is re-fitted around the cards it held, which is what keeps a group a group.
     *
     * One commit, so one undo puts every card back.
     */
    const formatGraph = useCallback((direction: BlueprintLayoutDirection) => {
        setFormatDirection(direction);
        const snap = irRef.current;
        const graph = readBlueprintLayoutGraph(
            getNodes() as Node<BlueprintFlowNodeData>[],
            id => getInternalNode(id)?.internals.handleBounds,
            snap,
        );
        if (graph.cards.length === 0) {
            return;
        }
        const result = layoutBlueprintGraph(graph, { direction });

        const next = cloneBlueprintIr(snap);
        for (const [id, point] of Object.entries(result.positions)) {
            const node = next.nodes?.[id];
            if (node) {
                writeNodeEditorLayout(node, { x: point.x, y: point.y });
            }
        }
        for (const [id, rect] of Object.entries(result.frames)) {
            const node = next.nodes?.[id];
            if (node) {
                node.params = { ...(node.params ?? {}), width: rect.width, height: rect.height };
                writeNodeEditorLayout(node, { x: rect.x, y: rect.y });
            }
        }
        commitBlueprintIr(next);
    }, [commitBlueprintIr, getInternalNode, getNodes]);

    /** Nothing to arrange on an empty graph, or on one that holds only comments. */
    const canFormat = useMemo(
        () => nodes.some(node => node.id !== BP_PLACEMENT_PREVIEW_ID && node.data.catalog.role !== "comment"),
        [nodes],
    );

    const isValidConnection = useCallback((connection: Connection | Edge) => {
        if (
            connection.source === BP_PLACEMENT_PREVIEW_ID ||
            connection.target === BP_PLACEMENT_PREVIEW_ID
        ) {
            return false;
        }
        const conn: Connection = {
            source: connection.source,
            target: connection.target,
            sourceHandle: connection.sourceHandle ?? null,
            targetHandle: connection.targetHandle ?? null,
        };
        return isValidBlueprintIrExecConnection(
            withInferredBlueprintStructTypes(irRef.current, structTypeContextRef.current),
            conn,
            variableTypeContextRef.current,
        );
    }, []);

    const onConnect = useCallback(
        (connection: Connection) => {
            const snap = irRef.current;
            if (
                !isValidBlueprintIrExecConnection(
                    withInferredBlueprintStructTypes(snap, structTypeContextRef.current),
                    connection,
                    variableTypeContextRef.current,
                )
            ) {
                return;
            }
            if (!connection.sourceHandle || !connection.targetHandle) {
                return;
            }
            const source = connection.source;
            const target = connection.target;
            if (!source || !target) {
                return;
            }
            const next = cloneBlueprintIr(snap);
            const wiring = {
                source,
                target,
                sourceHandle: connection.sourceHandle,
                targetHandle: connection.targetHandle,
            };
            next.edges = applyBlueprintIrConnection(next, wiring);
            // In the same commit as the wire, so one undo takes back both the wire and the shape.
            pinBlueprintFieldReaderStruct(next, wiring, structTypeContextRef.current);
            commitBlueprintIr(next);
        },
        [commitBlueprintIr],
    );

    /**
     * A wire being drawn is the colour of the wire it will be. Written onto the canvas as the
     * variables React Flow's own stylesheet reads, so a drag starting renders nothing.
     */
    const onConnectStart = useCallback((_event: MouseEvent | TouchEvent, from: OnConnectStartParams) => {
        const source = resolveBlueprintDragConnectSource(
            withInferredBlueprintStructTypes(irRef.current, structTypeContextRef.current),
            from.nodeId,
            from.handleId,
            from.handleType,
            variableTypeContextRef.current,
        );
        const style = blueprintEdgeStyle(source ? !source.isExec : false);
        const canvas = store.getState().domNode;
        canvas?.style.setProperty("--xy-connectionline-stroke", style.stroke);
        canvas?.style.setProperty("--xy-connectionline-stroke-width", String(style.strokeWidth));
    }, [store]);

    const onConnectEnd = useCallback(
        (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
            if (!onAddNodeAtFlowPositionAndConnect || !dragConnectCreate) {
                return;
            }
            // A drop onto a real handle is either a made connection (onConnect already ran) or an
            // explicit miss on that handle — in both cases the user aimed at a node, so don't hijack
            // it with the create menu. Only bare-canvas drops proceed.
            if (connectionState.isValid || connectionState.toHandle) {
                return;
            }
            const fromHandle = connectionState.fromHandle;
            if (!fromHandle) {
                return;
            }
            const source = resolveBlueprintDragConnectSource(
                withInferredBlueprintStructTypes(irRef.current, structTypeContextRef.current),
                fromHandle.nodeId,
                fromHandle.id,
                fromHandle.type,
                variableTypeContextRef.current,
            );
            if (!source || source.nodeId === BP_PLACEMENT_PREVIEW_ID) {
                return;
            }
            if (!dragConnectCreate[source.kind]) {
                return;
            }
            if (pendingPlacementEntryRef.current) {
                cancelPendingPlacement();
            }
            const point =
                "clientX" in event
                    ? { x: event.clientX, y: event.clientY }
                    : {
                          x: event.changedTouches[0]?.clientX ?? 0,
                          y: event.changedTouches[0]?.clientY ?? 0,
                      };
            lastPointerClientRef.current = point;
            const flow = screenToFlowPosition(point);
            addMenuRef.current?.open({
                clientX: point.x,
                clientY: point.y,
                flow: { x: flow.x, y: flow.y },
                connectSource: source,
            });
        },
        [cancelPendingPlacement, dragConnectCreate, onAddNodeAtFlowPositionAndConnect, screenToFlowPosition],
    );

    const onEdgesDelete = useCallback(
        (deleted: Edge[]) => {
            if (deleted.length === 0) {
                return;
            }
            const snap = irRef.current;
            const next = cloneBlueprintIr(snap);
            next.edges = (snap.edges ?? []).filter(
                e =>
                    !deleted.some(
                        d =>
                            d.source === e.from.nodeId &&
                            (d.sourceHandle ?? "") === e.from.port &&
                            d.target === e.to.nodeId &&
                            (d.targetHandle ?? "") === e.to.port,
                    ),
            );
            commitBlueprintIr(next);
        },
        [commitBlueprintIr],
    );

    const onEdgeDoubleClick = useCallback(
        (_e: ReactMouseEvent, edge: Edge) => {
            const snap = irRef.current;
            const src = edge.source;
            const tgt = edge.target;
            const sh = edge.sourceHandle ?? "";
            const th = edge.targetHandle ?? "";
            const before = snap.edges ?? [];
            const filtered = before.filter(
                e => !(e.from.nodeId === src && e.from.port === sh && e.to.nodeId === tgt && e.to.port === th),
            );
            if (filtered.length === before.length) {
                return;
            }
            const next = cloneBlueprintIr(snap);
            next.edges = filtered;
            commitBlueprintIr(next);
        },
        [commitBlueprintIr],
    );

    /**
     * The single way a node leaves the graph: the Delete key, and the node menu's Delete row.
     *
     * Both hand over ids, so neither has to know that a node takes its wiring with it. The
     * placement ghost is filtered out here rather than at each caller - it is a React Flow node
     * with no counterpart in the IR, so removing it is the caller's `cancelPendingPlacement`, not a
     * document edit.
     */
    const deleteNodeIds = useCallback(
        (ids: readonly string[]) => {
            const real = ids.filter(id => id !== BP_PLACEMENT_PREVIEW_ID);
            if (real.length === 0) {
                return;
            }
            const snap = irRef.current;
            // Measured before the edit: how many of the removed connections the author never saw,
            // because they sat on an unknown node's unrendered pins. The delete stays a single
            // undoable step; the notice makes the invisible part of it visible.
            const hiddenConnections = countHiddenBlueprintConnectionsForNodes(snap, real);
            const next = cloneBlueprintIr(snap);
            for (const id of real) {
                removeBlueprintNodeFromIr(next, id);
            }
            onSelectNodeIds([]);
            commitBlueprintIr(next);
            if (hiddenConnections > 0) {
                uiService?.showNotification(tn("blueprint.canvas.unknownNodeDeleted", hiddenConnections), "warning");
            }
        },
        [commitBlueprintIr, onSelectNodeIds, tn, uiService],
    );

    const onNodesDelete = useCallback(
        (deleted: Node[]) => {
            if (deleted.length === 0) {
                return;
            }
            if (deleted.some(n => n.id === BP_PLACEMENT_PREVIEW_ID)) {
                cancelPendingPlacement();
            }
            deleteNodeIds(deleted.map(n => n.id));
        },
        [cancelPendingPlacement, deleteNodeIds],
    );

    const onPaneClick = useCallback(
        (e: ReactMouseEvent) => {
            if (e.button !== 0 || !pendingPlacementEntryRef.current) {
                return;
            }
            e.preventDefault();
            commitPendingPlacementRef.current();
        },
        [],
    );

    const onControlPanPointerDownCapture = useCallback(
        (e: ReactPointerEvent<HTMLDivElement>) => {
            if (e.button !== 0 || !e.ctrlKey || pendingPlacementEntryRef.current) {
                return;
            }
            const target = e.target instanceof HTMLElement ? e.target : null;
            if (target?.closest("textarea, input, select, [contenteditable='true']")) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture?.(e.pointerId);

            const startViewport = getViewport();
            controlPanStateRef.current = {
                pointerId: e.pointerId,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startViewport,
                latestViewport: startViewport,
            };
        },
        [getViewport],
    );

    const onControlPanContextMenuCapture = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
        // The overview is a React Flow `Panel`, and MiniMap forwards none of the props it does not
        // know - `onContextMenu` included - so its right-click is caught here on the way down and
        // kept away from the pane, whose own right-click opens the node palette.
        if (e.target instanceof Element && e.target.closest(".react-flow__minimap")) {
            e.preventDefault();
            e.stopPropagation();
            setMinimapMenu({ x: e.clientX, y: e.clientY });
            return;
        }
        if (!e.ctrlKey) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
    }, []);

    const onPlacementPreviewNodeClick = useCallback((_e: ReactMouseEvent, node: Node) => {
        if (node.id !== BP_PLACEMENT_PREVIEW_ID || !pendingPlacementEntryRef.current) {
            return;
        }
        commitPendingPlacementRef.current();
    }, []);

    /**
     * Following a wire to its other end.
     *
     * On a graph wider than the screen one end of a wire is often off it, and nothing on the canvas
     * said where a wire went. So, in the places that did nothing before: hovering a wire makes it and
     * the two cards it joins stand out and, after the usual tooltip delay, names the end away from
     * the pointer; right-clicking it offers to go to either end, the far one first; and the node
     * menu, opened on a pin, lists that pin's wires the same way. Going there moves the view and
     * nothing else - the selection, the document and its undo history are left as they were - and
     * marks the card it arrives at for a moment.
     *
     * The emphasis and the tooltip are drawn by `BlueprintWireEmphasis`, reached through a handle so
     * that a pointer moving along a wire renders that and not this canvas.
     */
    const wireEmphasisRef = useRef<BlueprintWireEmphasisHandle | null>(null);
    const hoveredWireIdRef = useRef<string | null>(null);

    /** Where a pin sits on the graph: its handle's middle, or its card's when the handle was never measured. */
    const readWireEndPoint = useCallback(
        (end: BlueprintWireEnd) => {
            const internal = getInternalNode(end.nodeId);
            if (!internal) {
                return null;
            }
            const origin = internal.internals.positionAbsolute;
            const bounds = internal.internals.handleBounds;
            const handle = (end.side === "output" ? bounds?.source : bounds?.target)?.find(h => h.id === end.pinId);
            if (handle) {
                return { x: origin.x + handle.x + handle.width / 2, y: origin.y + handle.y + handle.height / 2 };
            }
            return {
                x: origin.x + (internal.measured.width ?? 0) / 2,
                y: origin.y + (internal.measured.height ?? 0) / 2,
            };
        },
        [getInternalNode],
    );

    /** The node and pin at one end, in the words its card uses. */
    const nameWireEnd = useCallback(
        (end: BlueprintWireEnd) => {
            const card = (getNodes() as Node<BlueprintFlowNodeData>[]).find(node => node.id === end.nodeId);
            return formatBlueprintWireEnd(describeBlueprintWireEnd(card?.data, end, t), t);
        },
        [getNodes, t],
    );

    /** A wire's two ends, the one away from `client` (a point on screen) first. */
    const orderWireEndsFrom = useCallback(
        (edge: Edge, client: { x: number; y: number }): [BlueprintWireEnd, BlueprintWireEnd] => {
            const { source, target } = blueprintWireEnds(edge);
            const sourcePoint = readWireEndPoint(source);
            const targetPoint = readWireEndPoint(target);
            if (!sourcePoint || !targetPoint) {
                return [target, source];
            }
            const far = pickFarBlueprintWireEnd(screenToFlowPosition(client), sourcePoint, targetPoint);
            return far === "source" ? [source, target] : [target, source];
        },
        [readWireEndPoint, screenToFlowPosition],
    );

    const clearWireHover = useCallback(() => {
        hoveredWireIdRef.current = null;
        wireEmphasisRef.current?.hoverWire(null);
    }, []);

    const showWireHover = useCallback(
        (event: ReactMouseEvent, edge: Edge) => {
            // A pointer moving with a button held is drawing - a connection, a pan, a box - and a
            // ghost card following the pointer is being placed; neither is reading the wires it crosses.
            if (event.buttons !== 0 || pendingPlacementEntryRef.current) {
                clearWireHover();
                return;
            }
            const client = { x: event.clientX, y: event.clientY };
            const [far] = orderWireEndsFrom(edge, client);
            const { source, target } = blueprintWireEnds(edge);
            hoveredWireIdRef.current = edge.id;
            wireEmphasisRef.current?.hoverWire({
                edgeId: edge.id,
                source,
                target,
                color: readWireColor(edge),
                tip: t("blueprint.wire.connectedTo", { target: nameWireEnd(far) }),
                clientX: client.x,
                clientY: client.y,
            });
        },
        [clearWireHover, nameWireEnd, orderWireEndsFrom, t],
    );

    const onEdgeMouseLeave = useCallback(
        (_event: ReactMouseEvent, edge: Edge) => {
            if (hoveredWireIdRef.current === edge.id) {
                clearWireHover();
            }
        },
        [clearWireHover],
    );

    // A wire deleted under the pointer - a double-click does exactly that - never reports the pointer
    // leaving it, so the emphasis is dropped here once the wire is gone; and a graph switch takes
    // every wire away at once.
    useEffect(() => {
        const hovered = hoveredWireIdRef.current;
        if (hovered && !edges.some(edge => edge.id === hovered)) {
            clearWireHover();
        }
    }, [clearWireHover, edges]);
    useEffect(() => clearWireHover, [clearWireHover, graphKey]);

    /**
     * Bring one end of a wire into view, marked. The author's zoom is kept unless the card would not
     * fit at it; the selection is not touched, and nothing is written.
     */
    const revealWireEnd = useCallback(
        (end: BlueprintWireEnd, color: string) => {
            if (!getInternalNode(end.nodeId)) {
                return;
            }
            const viewport = frameBlueprintNode(store.getState(), end.nodeId, getViewport());
            if (viewport) {
                void setViewport(viewport, { duration: 220 });
            }
            wireEmphasisRef.current?.markArrival({ end, color });
        },
        [getInternalNode, getViewport, setViewport, store],
    );

    /** The open wire menu: where it opened, the wire's two ends (the far one first) and its colour. */
    const [wireMenu, setWireMenu] = useState<{
        x: number;
        y: number;
        ends: [BlueprintWireEnd, BlueprintWireEnd];
        color: string;
    } | null>(null);

    const onEdgeContextMenu = useCallback(
        (event: ReactMouseEvent, edge: Edge) => {
            // While a ghost card follows the pointer the right click belongs to placing it, as before.
            if (pendingPlacementEntryRef.current) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            let client = { x: event.clientX, y: event.clientY };
            // Opened from the keyboard on a focused wire there is no pointer to measure from, so the
            // menu opens on the wire itself.
            const wire = event.currentTarget as Element | null;
            if (client.x === 0 && client.y === 0 && typeof wire?.getBoundingClientRect === "function") {
                const box = wire.getBoundingClientRect();
                client = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
            }
            setWireMenu({ x: client.x, y: client.y, ends: orderWireEndsFrom(edge, client), color: readWireColor(edge) });
        },
        [orderWireEndsFrom],
    );

    /** "Go to" labels for a list of ends, numbering the ones that would otherwise read alike. */
    const labelGoToRows = useCallback(
        (ends: readonly BlueprintWireEnd[]) => {
            const names = ends.map(nameWireEnd);
            const numbers = numberRepeatedNames(names);
            return names.map((target, index) => {
                const n = numbers[index];
                return n === null ? t("blueprint.wire.goTo", { target }) : t("blueprint.wire.goToNth", { target, n });
            });
        },
        [nameWireEnd, t],
    );

    const wireMenuItems = useMemo<ContextMenuDef>(() => {
        if (!wireMenu) {
            return [];
        }
        const labels = labelGoToRows(wireMenu.ends);
        return wireMenu.ends.map((end, index) => ({
            id: `blueprint.wire.goTo.${index}`,
            label: labels[index]!,
            onClick: () => {
                setWireMenu(null);
                revealWireEnd(end, wireMenu.color);
            },
        }));
    }, [labelGoToRows, revealWireEnd, wireMenu]);

    /**
     * The rows a pin adds to the node menu: one per wire on it, naming the end at the other side,
     * left to right as those cards sit on the graph - the way a graph is read and laid out - then top
     * to bottom. None for a pin with nothing wired to it: a row saying so would be a row that never
     * does anything.
     */
    const buildPinConnectionRows = useCallback(
        (pin: BlueprintWireEnd | null, close: () => void): ContextMenuDef => {
            if (!pin) {
                return [];
            }
            const seen = new Set<string>();
            const ends = listBlueprintPinConnections(irRef.current, pin).filter(end => {
                const key = JSON.stringify([end.nodeId, end.pinId]);
                if (seen.has(key)) {
                    return false;
                }
                seen.add(key);
                return true;
            });
            if (ends.length === 0) {
                return [];
            }
            const placeOf = (end: BlueprintWireEnd) =>
                getInternalNode(end.nodeId)?.internals.positionAbsolute ?? { x: Number.MAX_VALUE, y: Number.MAX_VALUE };
            ends.sort((a, b) => placeOf(a).x - placeOf(b).x || placeOf(a).y - placeOf(b).y);
            const flowEdges = getEdges();
            const colorOf = (end: BlueprintWireEnd) =>
                readWireColor(
                    flowEdges.find(edge =>
                        pin.side === "output"
                            ? edge.source === pin.nodeId &&
                              edge.sourceHandle === pin.pinId &&
                              edge.target === end.nodeId &&
                              edge.targetHandle === end.pinId
                            : edge.target === pin.nodeId &&
                              edge.targetHandle === pin.pinId &&
                              edge.source === end.nodeId &&
                              edge.sourceHandle === end.pinId,
                    ),
                );
            const labels = labelGoToRows(ends);
            const rows = ends.map((end, index) => ({
                id: `blueprint.pin.goTo.${index}`,
                label: labels[index]!,
                onClick: () => {
                    close();
                    revealWireEnd(end, colorOf(end));
                },
            }));
            const separator = { separator: true as const, id: "blueprint.pin.sep-connections" };
            if (rows.length <= MAX_INLINE_PIN_CONNECTIONS) {
                return [separator, ...rows];
            }
            return [
                separator,
                { id: "blueprint.pin.goToConnected", label: t("blueprint.wire.goToConnected"), submenu: rows },
            ];
        },
        [getEdges, getInternalNode, labelGoToRows, revealWireEnd, t],
    );

    const breakpointScope = useBlueprintBreakpointScope();
    const canvasRootRef = useRef<HTMLDivElement | null>(null);
    const copyImageInFlightRef = useRef(false);
    /**
     * The open node menu, plus the nodes it will act on.
     *
     * `targetIds` is fixed when the menu opens rather than read back off the selection when a row
     * is clicked: the retarget below travels out to the owning tab and back as a prop, so at click
     * time the selection may still be one beat behind what the author is looking at.
     */
    const [nodeMenu, setNodeMenu] = useState<
        {
            x: number;
            y: number;
            /** The node the breakpoint rows would act on, or null when the click landed on one that never runs. */
            breakpointNodeId: string | null;
            targetIds: string[];
            frameIds: string[];
            /** The pin the right click landed on, whose wires the menu lists; null anywhere else on a card. */
            pin: BlueprintWireEnd | null;
        } | null
    >(null);

    /**
     * Which of these nodes are group frames.
     *
     * A group is a comment card with `frame` set: it owns no members, it simply encloses whatever
     * it is drawn around, and membership is read back off the geometry whenever it matters. So the
     * frames are all "Ungroup" has to remove, and the cards inside them are left untouched.
     */
    const readFrameIds = useCallback(
        (ids: readonly string[]) => {
            const wanted = new Set(ids);
            return (getNodes() as Node<BlueprintFlowNodeData>[])
                .filter(
                    node =>
                        wanted.has(node.id) &&
                        node.data.catalog.role === "comment" &&
                        node.data.params.frame === true,
                )
                .map(node => node.id);
        },
        [getNodes],
    );
    /**
     * The node a breakpoint could be set on, of the one the click landed on.
     *
     * A breakpoint stops the graph on its way through a node, so it can only be offered on a node
     * the graph goes through. A comment - a note or the frame around a group - is drawn on the
     * canvas and never runs, so the rows were offering a stop that could not happen, on a card with
     * nowhere to show it.
     */
    const readBreakpointNodeId = useCallback(
        (id: string | null) => {
            if (!id) {
                return null;
            }
            const node = (getNodes() as Node<BlueprintFlowNodeData>[]).find(n => n.id === id);
            return node && canBlueprintNodeCarryBreakpoint(node.data.catalog.role) ? id : null;
        },
        [getNodes],
    );
    const onNodeContextMenu = useCallback(
        (event: ReactMouseEvent, node: Node) => {
            // The placement ghost is not a node of the graph yet; right-clicking it has nothing to
            // offer, and the click falls through to the pane the ghost is floating over.
            if (node.id === BP_PLACEMENT_PREVIEW_ID) {
                return;
            }
            // A card is not all card: its literal values are text fields, and a right click in one
            // is a text gesture. Left alone (no `preventDefault`), it reaches the window's editable
            // menu and comes back as cut/copy/paste - rather than a menu about the node, with a
            // Delete row sitting over the field the author was typing in.
            if (editableTextTarget(event.target)) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            // Right-click inside a multi-selection keeps the set - deleting five nodes should not
            // need five menus. Right-click outside it moves the selection onto the node under the
            // cursor first, so what the menu acts on is what the author can see is picked.
            const selected = selectedNodeIdsRef.current;
            const inSelection = selected.includes(node.id);
            const targetIds = inSelection ? [...selected] : [node.id];
            if (!inSelection) {
                onSelectNodeIds(targetIds);
            }
            setNodeMenu({
                x: event.clientX,
                y: event.clientY,
                breakpointNodeId: readBreakpointNodeId(node.id),
                targetIds,
                frameIds: readFrameIds(targetIds),
                pin: readBlueprintPinAt(event.target, node.id),
            });
        },
        [onSelectNodeIds, readBreakpointNodeId, readFrameIds],
    );
    /**
     * The same menu, for a right-click that lands on a box selection.
     *
     * After a marquee, React Flow lays its own rectangle over the picked cards and that rectangle
     * takes the click - `onNodeContextMenu` never fires, and the pane's handler only runs for
     * clicks on the pane itself, so without this the menu simply never appeared. The selection is
     * kept as it stands; nothing about a right-click on what is already picked should change it.
     *
     * Which card the click landed on is worked out from the geometry, because the rectangle covers
     * the gaps between the cards as well as the cards themselves. A click in a gap has no node to
     * speak of, so the menu comes up with the rows that act on the whole selection and none of the
     * per-node ones. Frames lose to the cards they enclose - a click inside a group is a click on
     * the card under the cursor, not on the box drawn around it.
     */
    const onSelectionContextMenu = useCallback(
        (event: ReactMouseEvent, nodes: Node[]) => {
            const targetIds = nodes.map(n => n.id).filter(id => id !== BP_PLACEMENT_PREVIEW_ID);
            if (targetIds.length === 0) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            const flow = screenToFlowPosition({ x: event.clientX, y: event.clientY });
            const under = readBlueprintCanvasBoxes(nodes as Node<BlueprintFlowNodeData>[])
                .filter(
                    box =>
                        flow.x >= box.x &&
                        flow.x <= box.x + box.width &&
                        flow.y >= box.y &&
                        flow.y <= box.y + box.height,
                )
                .sort((a, b) => a.width * a.height - b.width * b.height);
            // The selection's rectangle lies over the cards, so a pin under the pointer is found by
            // looking beneath it rather than at what the click landed on.
            const doc = (event.target as Element | null)?.ownerDocument ?? globalThis.document;
            let pin: BlueprintWireEnd | null = null;
            for (const element of doc.elementsFromPoint(event.clientX, event.clientY)) {
                const cardId = element.closest(".react-flow__node")?.getAttribute("data-id");
                pin = cardId && targetIds.includes(cardId) ? readBlueprintPinAt(element, cardId) : null;
                if (pin) {
                    break;
                }
            }
            setNodeMenu({
                x: event.clientX,
                y: event.clientY,
                breakpointNodeId: readBreakpointNodeId(under[0]?.id ?? null),
                targetIds,
                frameIds: readFrameIds(targetIds),
                pin,
            });
        },
        [readBreakpointNodeId, readFrameIds, screenToFlowPosition],
    );
    /**
     * Copy the nodes the menu was opened on as a PNG: the cards themselves plus the wires whose two
     * ends are both selected. The canvas owns the gesture because only it has the live measured
     * boxes and the rendered DOM the picture is taken from.
     */
    const copyNodesAsImage = useCallback(
        async (requestedIds: readonly string[]) => {
            if (copyImageInFlightRef.current) {
                return;
            }
            const requested = Array.from(new Set(requestedIds.filter(id => id !== BP_PLACEMENT_PREVIEW_ID)));
            const boxes: BlueprintImageRect[] = [];
            const nodeIds: string[] = [];
            for (const id of requested) {
                const node = getInternalNode(id);
                if (!node) {
                    continue;
                }
                const width = node.measured.width ?? node.width ?? 0;
                const height = node.measured.height ?? node.height ?? 0;
                if (width <= 0 || height <= 0) {
                    continue;
                }
                boxes.push({
                    x: node.internals.positionAbsolute.x,
                    y: node.internals.positionAbsolute.y,
                    width,
                    height,
                });
                nodeIds.push(id);
            }
            const bounds = measureBlueprintImageBounds(boxes);
            const included = new Set(nodeIds);
            const edgeIds = getEdges()
                .filter(edge => included.has(edge.source) && included.has(edge.target))
                .map(edge => edge.id);
            const canvasRoot = canvasRootRef.current?.querySelector<HTMLElement>(".react-flow") ?? null;
            copyImageInFlightRef.current = true;
            try {
                await copyBlueprintNodesAsImage({ canvasRoot, bounds, nodeIds, edgeIds, uiService });
            } finally {
                copyImageInFlightRef.current = false;
            }
        },
        [getEdges, getInternalNode, uiService],
    );

    const nodeMenuItems = useMemo<ContextMenuDef>(() => {
        if (!nodeMenu) {
            return [];
        }
        const { breakpointNodeId, targetIds, frameIds } = nodeMenu;
        const items: ContextMenuDef = [];
        // The menu had Copy as Text and Delete but not the plain Copy, Cut and Duplicate every other
        // editor's menu offers.
        if (onNodeMenuCommand) {
            const run = (command: "copy" | "cut" | "duplicate") => () => {
                setNodeMenu(null);
                onNodeMenuCommand(command, targetIds);
            };
            items.push(
                { id: "blueprint.node.copy", label: t("common.copy"), onClick: run("copy") },
                { id: "blueprint.node.cut", label: t("common.cut"), onClick: run("cut") },
                { id: "blueprint.node.duplicate", label: t("common.duplicate"), onClick: run("duplicate") },
            );
        }
        if (onCopyNodesAsText) {
            items.push({
                id: NODE_MENU_COPY_AS_TEXT,
                label: t("blueprint.textCopy.menu"),
                onClick: () => {
                    setNodeMenu(null);
                    onCopyNodesAsText(targetIds);
                },
            });
        }
        items.push(
            {
                id: NODE_MENU_COPY_AS_IMAGE,
                label: t("blueprint.imageCopy.menu"),
                onClick: () => {
                    setNodeMenu(null);
                    void copyNodesAsImage(targetIds);
                },
            },
            { separator: true, id: "blueprint.node.sep-copy" },
        );
        items.push({
            id: "blueprint.node.delete",
            label: t("common.delete"),
            onClick: () => {
                setNodeMenu(null);
                deleteNodeIds(targetIds);
            },
        });
        // Group and Ungroup are the same pair the toolbar offers, brought to where the cards are:
        // grouping is about the nodes under the cursor, so reaching the far corner of the canvas
        // for it was always a detour. The colour is the one the toolbar is showing - picking a
        // different one stays a toolbar job, so this menu keeps to one row per action.
        const groupRows: ContextMenuDef = [];
        if (onCreateGroupFrame) {
            groupRows.push({
                id: "blueprint.node.group",
                label: t("blueprint.group.create"),
                onClick: () => {
                    setNodeMenu(null);
                    createGroupFromIds(targetIds, groupColor);
                },
            });
        }
        if (frameIds.length > 0) {
            // Fit sits with the group rows because it is one: it closes the frame around whatever
            // the group is holding now, which is the only way back from a frame that stretched to
            // take a card and never shrank again.
            groupRows.push({
                id: "blueprint.node.fit",
                label: t("blueprint.group.fit"),
                onClick: () => {
                    setNodeMenu(null);
                    fitGroupFrames(frameIds);
                },
            });
            groupRows.push({
                id: "blueprint.node.ungroup",
                label: t("blueprint.group.ungroup"),
                onClick: () => {
                    setNodeMenu(null);
                    deleteNodeIds(frameIds);
                },
            });
        }
        if (groupRows.length > 0) {
            items.push({ separator: true, id: "blueprint.node.sep-group" }, ...groupRows);
        }
        // Formatting rearranges the whole graph rather than the selection, so it offers the two
        // directions outright instead of quietly reusing the last one: a row that moves every card
        // on the canvas should say which way it is about to move them.
        if (canFormat) {
            items.push(
                { separator: true, id: "blueprint.node.sep-format" },
                {
                    id: "blueprint.node.format",
                    label: t("blueprint.format.graph"),
                    // Frozen, this row says so itself rather than leaving the freeze pass below to
                    // grey the two directions inside it: a live row that opens onto two dead ones
                    // makes the author ask for the submenu to find out they cannot have it.
                    ...(freeze.frozen ? { disabled: true, tooltip: freeze.reason } : {}),
                    submenu: [
                        {
                            id: "blueprint.node.format.horizontal",
                            label: t("blueprint.format.horizontal"),
                            onClick: () => {
                                setNodeMenu(null);
                                formatGraph("horizontal");
                            },
                        },
                        {
                            id: "blueprint.node.format.vertical",
                            label: t("blueprint.format.vertical"),
                            onClick: () => {
                                setNodeMenu(null);
                                formatGraph("vertical");
                            },
                        },
                    ],
                },
            );
        }
        if (breakpointScope && breakpointNodeId) {
            const existing = breakpointScope.byKey.get(
                blueprintBreakpointKey({
                    blueprintId: breakpointScope.blueprintId,
                    graphId: breakpointScope.graphId,
                    nodeId: breakpointNodeId,
                }),
            );
            items.push(
                { separator: true, id: "blueprint.node.sep-breakpoint" },
                ...buildBreakpointContextMenu({
                    existing,
                    onToggle: () => {
                        breakpointScope.toggle(breakpointNodeId);
                        setNodeMenu(null);
                    },
                    onSetEnabled: enabled => {
                        breakpointScope.setEnabled(breakpointNodeId, enabled);
                        setNodeMenu(null);
                    },
                    onEdit: () => {
                        breakpointScope.edit(breakpointNodeId);
                        setNodeMenu(null);
                    },
                    labels: {
                        add: t("blueprint.breakpoint.add"),
                        remove: t("blueprint.breakpoint.remove"),
                        enable: t("blueprint.breakpoint.enable"),
                        disable: t("blueprint.breakpoint.disable"),
                        edit: t("blueprint.breakpoint.edit"),
                    },
                }),
            );
        }
        // Delete writes the document, so a frozen project greys it and says why. The breakpoint
        // rows are debugger state - readable and settable while frozen - so they are exempt, and
        // the menu stays open on a frozen project instead of being withheld whole the way the
        // pane's creation menu is. The pin's wires come last, after every row the menu has always
        // had, so that none of those moves; following a wire writes nothing, so they stay live too.
        return [
            ...freezeContextMenuRows(items, freeze.frozen, NODE_MENU_READ_ONLY_ROW_IDS, freeze.reason),
            ...buildPinConnectionRows(nodeMenu.pin, () => setNodeMenu(null)),
        ];
    }, [
        breakpointScope,
        buildPinConnectionRows,
        canFormat,
        copyNodesAsImage,
        createGroupFromIds,
        deleteNodeIds,
        fitGroupFrames,
        formatGraph,
        freeze.frozen,
        freeze.reason,
        groupColor,
        nodeMenu,
        onCopyNodesAsText,
        onNodeMenuCommand,
        onCreateGroupFrame,
        t,
    ]);

    const onAddMenuPickEntry = useCallback(
        (
            entry: BlueprintNodeEditorCatalogEntry,
            flowPos: { x: number; y: number },
            connectSource: BlueprintDragConnectSource | undefined,
        ) => {
            if (connectSource) {
                const newNodePinId = pickBlueprintDragConnectTargetPin(connectSource, entry);
                if (!newNodePinId) {
                    return;
                }
                const newId = onAddNodeAtFlowPositionAndConnect?.(entry, flowPos, {
                    existingNodeId: connectSource.nodeId,
                    existingHandleId: connectSource.handleId,
                    existingHandleType: connectSource.handleType,
                    newNodePinId,
                });
                if (typeof newId === "string" && newId.length > 0) {
                    onSelectNodeIds([newId]);
                }
                return;
            }
            setPendingPlacementEntry(entry);
        },
        [onAddNodeAtFlowPositionAndConnect, onSelectNodeIds],
    );

    /** The toolbar's Add Node: the same menu as a right-click, opened at the middle of the canvas. */
    const openAddMenuAtCenter = useCallback(() => {
        const rect = store.getState().domNode?.getBoundingClientRect();
        if (!rect) {
            return;
        }
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 3;
        lastPointerClientRef.current = { x: clientX, y: clientY };
        const flow = screenToFlowPosition({ x: clientX, y: clientY });
        addMenuRef.current?.open({ clientX, clientY, flow: { x: flow.x, y: flow.y } });
    }, [screenToFlowPosition, store]);

    const onPaneContextMenu = useCallback(
        (e: MouseEvent | ReactMouseEvent<Element>) => {
            if (!onAddNodeAtFlowPosition) {
                return;
            }
            e.preventDefault();
            if ("ctrlKey" in e && e.ctrlKey) {
                return;
            }
            if (pendingPlacementEntryRef.current) {
                commitPendingPlacementRef.current();
            }
            const clientX = "clientX" in e ? e.clientX : 0;
            const clientY = "clientY" in e ? e.clientY : 0;
            lastPointerClientRef.current = { x: clientX, y: clientY };
            const flow = screenToFlowPosition({ x: clientX, y: clientY });
            addMenuRef.current?.open({
                clientX,
                clientY,
                flow: { x: flow.x, y: flow.y },
            });
        },
        [onAddNodeAtFlowPosition, screenToFlowPosition],
    );

    return (
        <div
            ref={canvasRootRef}
            className="relative h-full w-full min-h-0"
            style={pendingPlacementEntry ? { cursor: "crosshair" } : undefined}
            onPointerDownCapture={onControlPanPointerDownCapture}
            onContextMenuCapture={onControlPanContextMenuCapture}
            data-blueprint-awaiting-frame={awaitingOpeningFrame ? "" : undefined}
            {...{ [BLUEPRINT_CANVAS_ATTRIBUTE]: flowId }}
        >
            <ReactFlow
                ariaLabelConfig={flowAriaLabels}
                // React Flow's own floor is 0.5, which left a large graph unable to fit even after
                // "Fit". The UI editor goes down to 10% and the page overview to 15%.
                minZoom={0.1}
                maxZoom={2}
                key={graphKey}
                nodes={nodes}
                edges={edges}
                nodeTypes={blueprintFlowNodeTypes}
                // Skip off-screen nodes and edges so large graphs keep their DOM bounded.
                onlyRenderVisibleElements
                onNodesChange={handleNodesChange}
                onEdgesChange={onEdgesChange}
                isValidConnection={isValidConnection}
                onConnect={onConnect}
                onConnectStart={onConnectStart}
                onConnectEnd={onConnectEnd}
                onNodeDragStart={onNodeDragStart}
                onNodeDrag={onNodeDrag}
                onNodeDragStop={onNodeDragStop}
                onEdgesDelete={onEdgesDelete}
                // Double-clicking an edge deletes it, so it goes with the rest of the write gestures.
                onEdgeDoubleClick={freeze.gesture(onEdgeDoubleClick)}
                // Reading where a wire goes writes nothing, so these stay live on a frozen project.
                onEdgeMouseEnter={showWireHover}
                onEdgeMouseMove={showWireHover}
                onEdgeMouseLeave={onEdgeMouseLeave}
                onEdgeContextMenu={onEdgeContextMenu}
                onNodesDelete={onNodesDelete}
                // The pane menu is a creation flow: right-click, pick a type, a ghost follows the
                // cursor, click places the node. Withheld whole rather than refused at the placement
                // click, so a frozen project never gets as far as showing a ghost it will discard.
                onPaneContextMenu={freeze.gesture(onPaneContextMenu)}
                onNodeContextMenu={onNodeContextMenu}
                onSelectionContextMenu={onSelectionContextMenu}
                onPaneClick={onPaneClick}
                // Selection stays on - reading a frozen graph is the point - so only the two gestures
                // that change it are switched off. React Flow keeps the handles drawn either way, so
                // the pins the author is inspecting still look like pins.
                // The hand tool is navigation, so nothing moves under it: a drag that started on a
                // card would otherwise edit the graph while the author believed they were only
                // travelling across it. With node dragging off, that press reaches the pane and
                // pans like every other one, so the hand has no dead spots either.
                nodesDraggable={!freeze.frozen && tool === "select"}
                nodesConnectable={!freeze.frozen}
                deleteKeyCode={freeze.frozen ? null : deleteKeyCode ?? null}
                onNodeClick={onPlacementPreviewNodeClick}
                onSelectionChange={onSelectionChange}
                selectionOnDrag={!pendingPlacementEntry && tool === "select"}
                selectionMode={SelectionMode.Partial}
                multiSelectionKeyCode="Shift"
                panOnDrag={tool === "pan" ? PAN_BUTTONS_HAND_TOOL : PAN_BUTTONS_SELECT_TOOL}
                panOnScroll
                panOnScrollMode={PanOnScrollMode.Free}
                panOnScrollSpeed={1}
                zoomOnScroll={false}
                zoomOnPinch
                onMoveEnd={(_, viewport) => onViewportChange?.({
                    x: viewport.x,
                    y: viewport.y,
                    zoom: viewport.zoom,
                })}
                defaultViewport={initialViewport ?? undefined}
                id={flowId}
                className="narraleaf-blueprint-flow bg-surface"
                proOptions={{ hideAttribution: true }}
                edgesReconnectable={false}
                edgesFocusable
                elevateEdgesOnSelect
                defaultEdgeOptions={{ selectable: true, focusable: true, interactionWidth: 24 }}
                zIndexMode="manual"
            >
                <Background color="rgb(var(--nl-fg-subtle))" gap={20} size={1} />
                <BlueprintGroupDropPreview ref={dropPreviewRef} />
                <BlueprintCanvasToolbar
                    tool={tool}
                    onToolChange={setTool}
                    groupColor={groupColor}
                    onCreateGroup={createGroupFromSelection}
                    canGroup={Boolean(onCreateGroupFrame) && selectedNodeIds.length > 0}
                    formatDirection={formatDirection}
                    onFormat={formatGraph}
                    canFormat={canFormat}
                    minimap={minimap}
                    onMinimapChange={applyMinimapPreference}
                    onAddNode={onAddNodeAtFlowPosition ? openAddMenuAtCenter : undefined}
                />
                {/* Shown unless the author closed it. A node-count threshold was tried first and
                    taken back out: guessing when an overview is worth its corner reads as the
                    control going missing, and this is the author's call to make rather than ours. */}
                {minimap.visible ? (
                <MiniMap
                    // Dragging pans the viewport and a click jumps to it — the two quickest ways
                    // to cross a large graph. xyflow ships no affordance for either, so the
                    // cursor and the tip say so.
                    pannable
                    onClick={jumpToMinimapPoint}
                    // The size has to go through `style`: the overview's <svg> is sized from
                    // `style.width ?? 200`, so a width set in classes alone leaves a 200×150
                    // drawing inside a smaller box, cropped. 16:9 because the canvas it
                    // summarises is, and a squarer map spends its height on empty margin.
                    style={BLUEPRINT_MINIMAP_SIZES[minimap.size]}
                    // React Flow renders this as the <svg>'s own <title>, which is both the
                    // accessible name and the tooltip a browser shows on hover - so the hint
                    // about what the map does rides along with the name. Left unset it would
                    // read as React Flow's English "Mini Map" in every language.
                    ariaLabel={`${t("blueprint.minimap.label")} — ${t("blueprint.minimap.hint")}`}
                    nodeColor={blueprintMinimapNodeFill}
                    nodeStrokeColor={blueprintMinimapNodeStroke}
                    nodeStrokeWidth={2}
                    maskColor="rgb(var(--nl-surface-sunken) / 0.55)"
                    // The one bright thing on the map: without an outline there is nothing to
                    // read the viewport's position against.
                    maskStrokeColor="rgb(var(--nl-primary))"
                    maskStrokeWidth={1}
                    // `border-edge` alone is a colour with no width. The shell is the toolbar's,
                    // so the two pieces of canvas chrome read as one set, and `m-4` replaces
                    // React Flow's own 15px panel margin with the same gap on both edges. The
                    // border is not decoration here: it is the edge of the graph's whole extent,
                    // without which the viewport rectangle has nothing to be positioned against.
                    className="!m-4 !rounded-md !border !border-edge-strong !bg-surface-overlay shadow-lg transition-shadow hover:!ring-1 hover:!ring-edge-strong cursor-grab active:cursor-grabbing"
                />
                ) : null}
            </ReactFlow>
            <BlueprintAddNodeMenuHost
                ref={addMenuRef}
                nodeCatalog={nodeCatalog}
                paletteContext={paletteContext}
                onPickEntry={onAddMenuPickEntry}
                structTypeContext={structTypeContext}
            />
            <BlueprintWireEmphasis ref={wireEmphasisRef} canvasId={flowId} />
            <SaveSchemaFieldsModal isOpen={saveSchemaEditorOpen} onClose={closeSaveSchemaEditor} />
            {nodeMenu ? (
                <ShortcutContextMenu
                    shortcuts={BLUEPRINT_NODE_MENU_SHORTCUTS}
                    items={nodeMenuItems}
                    position={{ x: nodeMenu.x, y: nodeMenu.y }}
                    visible
                    onClose={() => setNodeMenu(null)}
                />
            ) : null}
            {wireMenu ? (
                <ContextMenu
                    items={wireMenuItems}
                    position={{ x: wireMenu.x, y: wireMenu.y }}
                    visible
                    onClose={() => setWireMenu(null)}
                />
            ) : null}
            {minimapMenu ? (
                <ContextMenu
                    items={minimapMenuItems}
                    position={{ x: minimapMenu.x, y: minimapMenu.y }}
                    visible
                    iconsEnabled
                    onClose={() => setMinimapMenu(null)}
                />
            ) : null}
        </div>
    );
}

/** What the canvas hands the menu when a right-click (or a pin drag) asks for it. */
type BlueprintAddNodeMenuRequest = {
    clientX: number;
    clientY: number;
    flow: { x: number; y: number };
    /** Set when the menu was opened by dragging off a pin; filters to compatible nodes + auto-wires. */
    connectSource?: BlueprintDragConnectSource;
};

export type BlueprintAddNodeMenuHostHandle = {
    open: (request: BlueprintAddNodeMenuRequest) => void;
    close: () => void;
};

/**
 * Owns whether the creation menu is up, so the canvas does not have to.
 *
 * The canvas is the expensive tree on this page — one React Flow instance, every node card, every
 * pin row. Keeping "is the menu open" out of it means a right-click renders the menu and nothing
 * else. The handle is the whole interface: the canvas calls `open` from its gesture handlers and
 * never reads the answer back.
 */
const BlueprintAddNodeMenuHost = forwardRef<
    BlueprintAddNodeMenuHostHandle,
    {
        nodeCatalog: IBlueprintNodeCatalogService;
        paletteContext: BlueprintPaletteContext;
        onPickEntry: (
            entry: BlueprintNodeEditorCatalogEntry,
            flowPosition: { x: number; y: number },
            connectSource: BlueprintDragConnectSource | undefined,
        ) => void;
        structTypeContext?: BlueprintStructTypeInferenceContext;
    }
>(function BlueprintAddNodeMenuHost({ nodeCatalog, paletteContext, onPickEntry, structTypeContext }, ref) {
    const { t } = useTranslation();
    const [request, setRequest] = useState<BlueprintAddNodeMenuRequest | null>(null);

    useImperativeHandle(ref, () => ({
        open: next => setRequest(next),
        close: () => setRequest(null),
    }), []);

    const connectSource = request?.connectSource;
    const entryFilter = useMemo(
        () =>
            connectSource
                ? (entry: BlueprintNodeEditorCatalogEntry) =>
                      pickBlueprintDragConnectTargetPin(connectSource, entry) !== null
                : undefined,
        [connectSource],
    );

    const fieldEntries = useMemo(
        () =>
            connectSource
                ? buildStructFieldPaletteEntries({
                      source: connectSource,
                      resolveStruct: structId =>
                          structTypeContext?.resolveStruct?.(structId) ?? resolveUIStruct(null, structId),
                      resolveEntry: (type, params) => nodeCatalog.resolveCatalogEntryForNode(type, params),
                      t,
                  })
                : [],
        [connectSource, nodeCatalog, structTypeContext, t],
    );

    const close = useCallback(() => setRequest(null), []);
    const pick = useCallback(
        (entry: BlueprintNodeEditorCatalogEntry, flowPosition: { x: number; y: number }) => {
            onPickEntry(entry, flowPosition, connectSource);
        },
        [connectSource, onPickEntry],
    );

    if (!request) {
        return null;
    }

    return (
        <BlueprintAddNodeMenu
            nodeCatalog={nodeCatalog}
            open
            paletteContext={paletteContext}
            anchor={{ x: request.clientX, y: request.clientY }}
            flowPosition={request.flow}
            connectMode={Boolean(connectSource)}
            connectSourceLabel={
                connectSource && !connectSource.isExec
                    ? formatBlueprintValueTypeLabel(connectSource.valueType, t)
                    : undefined
            }
            entryFilter={entryFilter}
            leadingEntries={fieldEntries}
            onClose={close}
            onPickEntry={pick}
        />
    );
});

export type BlueprintFlowCanvasProps = BlueprintFlowCanvasInnerProps;

export function BlueprintFlowCanvas(props: BlueprintFlowCanvasProps) {
    return (
        <div className="h-full w-full min-h-0">
            <ReactFlowProvider>
                <BlueprintFlowCanvasInner {...props} />
            </ReactFlowProvider>
        </div>
    );
}
