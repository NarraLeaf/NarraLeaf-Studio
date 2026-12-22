import type { useTranslation } from "@/lib/i18n";

type Translate = ReturnType<typeof useTranslation>["t"];

/**
 * A stored weight as the weight menus name it. The menus write "normal", "600" and "bold", but the
 * same weights also arrive as numbers, from templates and from tools writing the document, and a
 * menu that does not recognize its own value asks the author to choose one.
 */
export function fontWeightChoice(stored: unknown): string {
    const weight = typeof stored === "number" ? String(stored) : typeof stored === "string" ? stored.trim() : "";
    if (weight === "" || weight === "400") {
        return "normal";
    }
    return weight === "700" ? "bold" : weight;
}

/** The weights to offer, with one more under its own number when the stored one is none of them. */
export function fontWeightOptions(stored: unknown, t: Translate): Array<{ value: string; label: string }> {
    const options = [
        { value: "normal", label: t("widgetAppearance.typography.weightRegular") },
        { value: "600", label: t("widgetAppearance.typography.weightSemibold") },
        { value: "bold", label: t("widgetAppearance.typography.weightBold") },
    ];
    const choice = fontWeightChoice(stored);
    return options.some(option => option.value === choice) ? options : [...options, { value: choice, label: choice }];
}
