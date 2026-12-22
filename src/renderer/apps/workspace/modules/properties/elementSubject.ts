import { isLinkedUIComponentElement, type UIElement } from "@shared/types/ui-editor/document";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import type { useTranslation } from "@/lib/i18n";

type Translate = ReturnType<typeof useTranslation>["t"];
type TranslateCount = ReturnType<typeof useTranslation>["tn"];

function typeNameOf(element: UIElement, t: Translate): string {
    return isLinkedUIComponentElement(element)
        ? t("properties.panel.component")
        : widgetModuleRegistry.get(element.type)?.displayName ?? t("properties.layout.uiElement");
}

/**
 * What the head of the panel says is selected: an element's own name and what kind it is, as every
 * other subject of the panel is named. Several are counted, and their kind is said when they share it.
 */
export function describeElementSubject(
    elements: readonly UIElement[],
    t: Translate,
    tn: TranslateCount,
): { title: string; kind?: string } | null {
    const [first] = elements;
    if (!first) {
        return null;
    }
    const kinds = new Set(elements.map(element => typeNameOf(element, t)));
    const kind = kinds.size === 1 ? [...kinds][0] : undefined;
    return elements.length === 1
        ? { title: first.name?.trim() || typeNameOf(first, t), kind }
        : { title: tn("properties.panel.elements", elements.length), kind };
}
