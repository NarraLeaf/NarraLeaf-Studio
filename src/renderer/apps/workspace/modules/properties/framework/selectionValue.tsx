import { createContext, useCallback, useContext } from "react";
import type { UIElement } from "@shared/types/ui-editor/document";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { MixedValue } from "@/lib/components/elements/mixedValue";
import type { SelectionTouch } from "../selectionWrite";
import { isUIInspectorData } from "../blueprint/bindingMeta";

/** Set around an inspector that edits several elements at once; null everywhere else. */
const SelectionTouchContext = createContext<SelectionTouch | null>(null);
export const SelectionTouchProvider = SelectionTouchContext.Provider;

export function useSelectionTouch(): SelectionTouch | null {
    return useContext(SelectionTouchContext);
}

/** `service`, whose document holds `element` as given: many readers look the element up again by id. */
function showing(service: UIDocumentService, element: UIElement): UIDocumentService {
    return Object.create(service, {
        getDocument: {
            value: () => {
                const document = service.getDocument();
                const elements = Object.create(document.elements, { [element.id]: { value: element, enumerable: true } });
                return { ...document, elements };
            },
        },
    }) as UIDocumentService;
}

export type ReadMixed = <TData>(data: TData, read: (data: TData) => unknown) => MixedValue | null;

/**
 * Whether the selected elements hold a value differently: `read` is asked of each of them, as the
 * `element` of the inspector's data. Null when they agree, or when there is one of them.
 */
export function useReadMixed(): ReadMixed {
    const touch = useContext(SelectionTouchContext);
    return useCallback(<TData,>(data: TData, read: (data: TData) => unknown) => {
        if (touch === null || !isUIInspectorData(data) || data.elements.length < 2) {
            return null;
        }
        const readElement = (element: UIElement) => read({
            ...data,
            element,
            documentService: showing(data.documentService, element),
        });
        try {
            const first = JSON.stringify(readElement(data.element));
            if (data.elements.every(element => JSON.stringify(readElement(element)) === first)) {
                return null;
            }
        } catch {
            // A plugin's reader that cannot take another element: its field shows the first one's value.
            return null;
        }
        return { touch: () => touch.set({ kind: "value", read: readElement }) };
    }, [touch]);
}
