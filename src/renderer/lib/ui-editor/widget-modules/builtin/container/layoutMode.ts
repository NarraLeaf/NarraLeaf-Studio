import type { ContainerLayoutKind } from "@shared/types/ui-editor/container";
import type { UIElement, UILayout } from "@shared/types/ui-editor/document";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { normalizeUILayoutPositioning } from "@/lib/ui-editor/layout/autoLayout";
import { measureAutoLayoutChildBox } from "@/lib/ui-editor/layout/autoLayoutDom";
import { getContainerProps } from "./helpers";

/**
 * Switch a container between free and flow layout (and between stack and scroll views).
 *
 * Entering stack/scroll reuses the existing normalized flow layout. Leaving it captures where each
 * in-flow child is currently drawn so turning auto layout off leaves the composition in place; Fill
 * axes are frozen to the measured pixel size because their parent is no longer distributing space.
 * A stack-to-scroll switch freezes only Fill on the scrolled main axis, which scroll content cannot
 * size against; cross-axis Fill keeps filling the viewport.
 */
export function switchContainerLayoutKind(
    documentService: UIDocumentService,
    element: UIElement,
    nextKind: ContainerLayoutKind,
    surfaceId?: string,
): void {
    const currentKind = getContainerProps(element).layoutKind;
    if (currentKind === nextKind) {
        return;
    }
    if (nextKind !== "free") {
        if (currentKind !== "stack" || nextKind !== "scroll") {
            documentService.updateElementProps(element.id, { layoutKind: nextKind });
            return;
        }
        const scrollAxis = getContainerProps(element).scrollAxis === "x" ? "width" : "height";
        const scrollSizingKey = scrollAxis === "width" ? "widthSizing" : "heightSizing";
        const document = documentService.getDocument();
        const childLayouts: Record<string, Partial<UILayout>> = {};
        for (const childId of element.childrenIds) {
            const child = document.elements[childId];
            if (
                !child
                || normalizeUILayoutPositioning(child.layout.positioning) === "absolute"
                || child.layout[scrollSizingKey] !== "fill"
            ) {
                continue;
            }
            const measured = measureAutoLayoutChildBox(element.id, childId, surfaceId);
            if (!measured) {
                // Switching first would silently drop the child back to its stale fallback size.
                return;
            }
            childLayouts[childId] = {
                [scrollSizingKey]: "fixed",
                [scrollAxis]: Math.max(1, Math.round(measured[scrollAxis])),
            };
        }
        if (Object.keys(childLayouts).length === 0) {
            documentService.updateElementProps(element.id, { layoutKind: nextKind });
            return;
        }
        const applyScrollSwitch = () => {
            documentService.updateElementProps(element.id, { layoutKind: nextKind });
            documentService.updateElementLayouts(childLayouts);
        };
        if (surfaceId && typeof documentService.runSurfaceHistoryTransaction === "function") {
            documentService.runSurfaceHistoryTransaction(surfaceId, applyScrollSwitch);
        } else {
            applyScrollSwitch();
        }
        return;
    }

    const document = documentService.getDocument();
    const childLayouts: Record<string, Partial<UILayout>> = {};
    for (const childId of element.childrenIds) {
        const child = document.elements[childId];
        if (!child || normalizeUILayoutPositioning(child.layout.positioning) === "absolute") {
            continue;
        }
        const measured = measureAutoLayoutChildBox(element.id, childId, surfaceId, {
            compensateScroll: true,
        });
        if (!measured) {
            // Never turn the frame free while any child would have to fall back to (0,0) or an old
            // pixel size. Leaving auto layout on is the recoverable failure; corrupting position is not.
            return;
        }
        const patch: Partial<UILayout> = { x: measured.x, y: measured.y };
        if (child.layout.widthSizing === "fill") {
            patch.widthSizing = "fixed";
            patch.width = Math.max(1, Math.round(measured.width));
        }
        if (child.layout.heightSizing === "fill") {
            patch.heightSizing = "fixed";
            patch.height = Math.max(1, Math.round(measured.height));
        }
        childLayouts[childId] = patch;
    }

    const apply = () => {
        // Parent first: once it is free the following child writes keep their x/y instead of being
        // normalized back to 0,0 as flow children.
        documentService.updateElementProps(element.id, { layoutKind: "free" });
        if (Object.keys(childLayouts).length === 0) {
            return;
        }
        if (typeof documentService.updateElementLayouts === "function") {
            documentService.updateElementLayouts(childLayouts);
        } else {
            for (const [childId, layout] of Object.entries(childLayouts)) {
                documentService.updateElementLayout(childId, layout);
            }
        }
    };

    if (surfaceId && typeof documentService.runSurfaceHistoryTransaction === "function") {
        documentService.runSurfaceHistoryTransaction(surfaceId, apply);
    } else {
        apply();
    }
}
