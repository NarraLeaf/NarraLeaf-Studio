import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";

/**
 * The per-element writes a widget inspector makes. A write to the primary element is made to every
 * element of the selection; the rest of the service is passed through untouched.
 */
const FANNED_OUT = new Set<string | symbol>([
    "updateElementProps",
    "updateElementExtra",
    "updateElementAnimation",
    "updateElementNavigation",
]);

/**
 * A document service for editing several elements of one widget type through one inspector.
 *
 * Widget inspectors are written for one element: each field reads `ctx.element` and writes through
 * `documentService.updateElementProps(ctx.element.id, ...)`. Selecting three text widgets and
 * getting only position and size meant the author changed a font size three times. Handed this
 * instead, the inspector of the primary element edits all of them, and each write is one undo step
 * for the whole selection - the layout section already worked that way.
 *
 * The fields show the primary element's values; a field whose value differs across the selection
 * shows the primary's, which is what the next write will make all of them.
 */
export function createMultiElementDocumentService(
    base: UIDocumentService,
    elementIds: readonly string[],
    primaryId: string,
    surfaceId: string,
): UIDocumentService {
    return new Proxy(base, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== "function") {
                return value;
            }
            if (!FANNED_OUT.has(prop)) {
                return value.bind(target);
            }
            return (elementId: string, ...rest: unknown[]) => {
                if (elementId !== primaryId) {
                    return (value as (...args: unknown[]) => unknown).call(target, elementId, ...rest);
                }
                target.runSurfaceHistoryTransaction(surfaceId, () => {
                    for (const id of elementIds) {
                        (value as (...args: unknown[]) => unknown).call(target, id, ...rest);
                    }
                });
                return undefined;
            };
        },
    });
}
