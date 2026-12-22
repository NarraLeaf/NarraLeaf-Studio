import type { UIElement } from "@shared/types/ui-editor/document";
import { resolveUIElementAnimationSettings } from "@shared/types/ui-editor/elementAnimation";
import { readUIElementNavigation, type UIElementNavigation } from "@shared/types/ui-editor/navigation";
import {
    isDefaultUIPageAnimationSettings,
    type UIPageAnimationSettings,
} from "@shared/types/ui-editor/pageAnimation";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { applyChange, beforeTouched, patchForOtherElement, type SelectionTouch } from "./selectionWrite";

/**
 * A document service for editing several elements of one widget type through one inspector.
 *
 * Widget inspectors are written for one element: each field reads `ctx.element` and writes through
 * `documentService.updateElementProps(ctx.element.id, ...)`. Selecting three text widgets and
 * getting only position and size meant the author changed a font size three times. Handed this
 * instead, the inspector of the primary element edits all of them, and each write is one undo step
 * for the whole selection - the layout section already worked that way.
 *
 * What reaches the other elements is what the write changed on the primary, and nothing else it
 * happened to carry (see `selectionWrite`): changing one font size leaves each element its own colour,
 * states and pictures.
 *
 * A field whose value differs across the selection says so instead of showing the primary's (see
 * `useReadMixed`), and names itself through `touch` before it writes: what is chosen there goes to
 * every element, whichever of them had it already.
 */
export function createMultiElementDocumentService(
    base: UIDocumentService,
    elementIds: readonly string[],
    primaryId: string,
    surfaceId: string,
    touch?: SelectionTouch,
): UIDocumentService {
    const others = elementIds.filter(id => id !== primaryId);
    const elementOf = (id: string): UIElement | undefined => base.getDocument().elements[id];

    /** Write to the primary, then to each other element, as one undo step. */
    const fanOut = (
        writePrimary: () => void,
        writeOther: (other: UIElement, before: UIElement, partIds: ReadonlySet<string>) => void,
    ): void => {
        base.runSurfaceHistoryTransaction(surfaceId, () => {
            const primary = elementOf(primaryId);
            const before = primary && structuredClone(primary);
            const partIds = descendantIds(base, primaryId);
            const touched = touch?.current() ?? null;
            writePrimary();
            if (!before) {
                return;
            }
            for (const id of others) {
                const other = elementOf(id);
                if (other) {
                    writeOther(other, touched === null ? before : beforeTouched(before, other, touched), partIds);
                }
            }
        });
    };

    const updateElementProps: UIDocumentService["updateElementProps"] = (elementId, propsPatch, options) => {
        // An inspector filling in what an element predates does it from that element's own values, the
        // moment it is selected. Nobody asked for it, and it says nothing about the others.
        if (elementId !== primaryId || options?.skipHistory) {
            base.updateElementProps(elementId, propsPatch, options);
            return;
        }
        fanOut(
            () => base.updateElementProps(elementId, propsPatch, options),
            (other, before, partIds) => {
                const patch = patchForOtherElement(before.props ?? {}, propsPatch, other.props ?? {}, partIds);
                if (Object.keys(patch).length > 0) {
                    base.updateElementProps(other.id, patch, options);
                }
            },
        );
    };

    const updateElementExtra: UIDocumentService["updateElementExtra"] = (elementId, extraPatch) => {
        if (elementId !== primaryId) {
            base.updateElementExtra(elementId, extraPatch);
            return;
        }
        fanOut(
            () => base.updateElementExtra(elementId, extraPatch),
            (other, before, partIds) => {
                const patch = patchForOtherElement(before.extra ?? {}, extraPatch, other.extra ?? {}, partIds);
                if (Object.keys(patch).length > 0) {
                    base.updateElementExtra(other.id, patch);
                }
            },
        );
    };

    const updateElementAnimation: UIDocumentService["updateElementAnimation"] = (elementId, animation, options) => {
        if (elementId !== primaryId) {
            base.updateElementAnimation(elementId, animation, options);
            return;
        }
        fanOut(
            () => base.updateElementAnimation(elementId, animation, options),
            (other, before, partIds) => {
                const after = resolveUIElementAnimationSettings({ ...before, animation: animation ?? undefined });
                const own = resolveUIElementAnimationSettings(other);
                const next = applyChange(resolveUIElementAnimationSettings(before), after, own, partIds) as UIPageAnimationSettings;
                base.updateElementAnimation(other.id, isDefaultUIPageAnimationSettings(next) ? null : next, options);
            },
        );
    };

    const updateElementNavigation: UIDocumentService["updateElementNavigation"] = (elementId, navigation, options) => {
        if (elementId !== primaryId) {
            base.updateElementNavigation(elementId, navigation, options);
            return;
        }
        fanOut(
            () => base.updateElementNavigation(elementId, navigation, options),
            (other, before, partIds) => {
                const next = applyChange(readUIElementNavigation(before), navigation ?? {}, readUIElementNavigation(other), partIds);
                base.updateElementNavigation(other.id, next as UIElementNavigation, options);
            },
        );
    };

    const fannedOut = new Map<string | symbol, unknown>(Object.entries({
        updateElementProps,
        updateElementExtra,
        updateElementAnimation,
        updateElementNavigation,
    }));

    return new Proxy(base, {
        get(target, prop, receiver) {
            const replaced = fannedOut.get(prop);
            if (replaced) {
                return replaced;
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
}

function descendantIds(service: UIDocumentService, rootId: string): Set<string> {
    const elements = service.getDocument().elements;
    const found = new Set<string>();
    const queue = [...(elements[rootId]?.childrenIds ?? [])];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
        if (!found.has(id)) {
            found.add(id);
            queue.push(...(elements[id]?.childrenIds ?? []));
        }
    }
    return found;
}
