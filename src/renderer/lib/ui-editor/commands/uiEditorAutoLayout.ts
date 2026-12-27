import type { ContainerStackDirection } from "@shared/types/ui-editor/container";
import {
    isLinkedUIComponentElement,
    isUIStructuralWidgetPart,
    type UIDocument,
    type UIElement,
} from "@shared/types/ui-editor/document";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import { getContainerProps } from "@/lib/ui-editor/widget-modules/builtin/container/helpers";
import { resolveSurfaceRootElementId } from "@/lib/ui-editor/runtime/resolveSurfaceRoot";
import type { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import {
    collectSubtreeElementIds,
    planGroupElements,
    type PlannedGroup,
} from "@/lib/workspace/services/ui-editor/uiDocumentTreeMove";
import { isUIElementSelection, type SelectionState } from "@/lib/workspace/services/ui/UIStore";
import { filterToEditableTopLevel } from "./uiEditorSelection";

const CONTAINER_WIDGET_TYPE = "nl.container";
const AUTO_LAYOUT_GAP = 8;

type AutoLayoutSelectionInput = UIElementSelection | SelectionState | null | undefined;

type AutoLayoutPlan =
    | { kind: "convert"; elementId: string }
    | { kind: "group"; group: PlannedGroup };

function asElementSelection(selection: AutoLayoutSelectionInput): UIElementSelection | null {
    if (!selection) {
        return null;
    }
    if ("elementIds" in selection) {
        return selection;
    }
    return isUIElementSelection(selection) ? selection.data : null;
}

function getEditableTopLevelIds(
    document: UIDocument,
    surfaceId: string,
    selection: UIElementSelection,
): string[] {
    const rootId = resolveSurfaceRootElementId(document, surfaceId);
    if (!rootId) {
        return [];
    }
    const allowed = collectSubtreeElementIds(document, rootId);
    return filterToEditableTopLevel(document, selection.elementIds).filter(id => allowed.has(id));
}

/**
 * Whether a free selection reads as a row or a column: how much the selection's bounding box extends
 * beyond the widest/tallest item, respecting negative layout extents like the group planner does.
 * Ties fall back to a column, matching the single-container conversion.
 */
function inferAutoLayoutDirection(elements: readonly UIElement[]): ContainerStackDirection {
    if (elements.length <= 1) {
        return "vertical";
    }

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    let widest = 0;
    let tallest = 0;

    for (const { layout } of elements) {
        const itemLeft = layout.x + Math.min(0, layout.width);
        const itemRight = itemLeft + Math.abs(layout.width);
        const itemTop = layout.y + Math.min(0, layout.height);
        const itemBottom = itemTop + Math.abs(layout.height);
        left = Math.min(left, itemLeft);
        right = Math.max(right, itemRight);
        top = Math.min(top, itemTop);
        bottom = Math.max(bottom, itemBottom);
        widest = Math.max(widest, Math.abs(layout.width));
        tallest = Math.max(tallest, Math.abs(layout.height));
    }

    const horizontalSpread = right - left - widest;
    const verticalSpread = bottom - top - tallest;
    return horizontalSpread > verticalSpread ? "horizontal" : "vertical";
}

function planAutoLayout(
    document: UIDocument,
    surfaceId: string,
    rawSelection: AutoLayoutSelectionInput,
): AutoLayoutPlan | null {
    const selection = asElementSelection(rawSelection);
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return null;
    }

    const tops = getEditableTopLevelIds(document, surfaceId, selection);
    if (tops.length === 0) {
        return null;
    }

    if (tops.length === 1) {
        const only = document.elements[tops[0]];
        if (only?.type === CONTAINER_WIDGET_TYPE) {
            const layoutKind = getContainerProps(only).layoutKind;
            if (layoutKind === "stack" || layoutKind === "scroll") {
                return null;
            }
            const parent = only.parentId != null ? document.elements[only.parentId] : undefined;
            const canConvertInPlace =
                !isLinkedUIComponentElement(only) &&
                !isLinkedUIComponentElement(parent) &&
                !isUIStructuralWidgetPart(document, only);
            if (canConvertInPlace) {
                return { kind: "convert", elementId: only.id };
            }
        }
    }

    const group = planGroupElements(document, surfaceId, tops);
    return group ? { kind: "group", group } : null;
}

/** Whether "Add auto layout" has something it can wrap or convert. */
export function canAutoLayoutSelection(
    document: UIDocument,
    surfaceId: string,
    selection: AutoLayoutSelectionInput,
): boolean {
    return planAutoLayout(document, surfaceId, selection) !== null;
}

/**
 * Add auto layout to the selection.
 *
 * A single free container becomes a vertical stack in place, preserving its other props. Anything
 * else that can be grouped is wrapped in a new stack container: a free parent infers a row or column
 * from the selected boxes, a flow parent keeps the stack the group planner inherits from it, and the
 * new container hugs its content on both axes. When the selection was entirely absolutely positioned
 * inside a flow parent, the new stack itself stays absolute so siblings do not move, while its
 * children enter the new flow. Everything the group branch writes is one undo step.
 */
export function uiEditorAutoLayoutSelection(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: AutoLayoutSelectionInput,
): boolean {
    const document = documentService.getDocument();
    const plan = planAutoLayout(document, surfaceId, selection);
    if (!plan) {
        return false;
    }

    if (plan.kind === "convert") {
        documentService.updateElementProps(plan.elementId, {
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: AUTO_LAYOUT_GAP,
        });
        return true;
    }

    const direction = inferAutoLayoutDirection(
        plan.group.movers
            .map(id => document.elements[id])
            .filter((element): element is UIElement => element != null),
    );
    const result: { groupId: string | null } = { groupId: null };

    documentService.runSurfaceHistoryTransaction(surfaceId, () => {
        const groupId = documentService.groupElements(surfaceId, plan.group.movers);
        if (!groupId) {
            return;
        }
        result.groupId = groupId;
        const group = documentService.getDocument().elements[groupId];
        if (!group) {
            return;
        }
        // A group inside a flow parent already inherits that parent's direction, gap and alignment.
        if (getContainerProps(group).layoutKind !== "stack") {
            documentService.updateElementProps(groupId, {
                layoutKind: "stack",
                stackDirection: direction,
                stackGap: AUTO_LAYOUT_GAP,
            });
            const liveDocument = documentService.getDocument();
            const absoluteChildren = liveDocument.elements[groupId]?.childrenIds
                .map(id => liveDocument.elements[id])
                .filter(
                    (child): child is UIElement => child != null && child.layout.positioning === "absolute",
                ) ?? [];
            if (absoluteChildren.length > 0) {
                documentService.updateElementLayouts(
                    Object.fromEntries(
                        absoluteChildren.map(child => [
                            child.id,
                            { positioning: "auto" as const, x: 0, y: 0 },
                        ]),
                    ),
                );
            }
        }
        documentService.updateElementLayout(groupId, {
            widthSizing: "hug",
            heightSizing: "hug",
        });
    });

    if (!result.groupId) {
        return false;
    }

    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: [result.groupId],
        primaryId: result.groupId,
    });
    return true;
}
