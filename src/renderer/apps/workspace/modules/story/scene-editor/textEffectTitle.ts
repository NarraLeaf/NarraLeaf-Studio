import type { Translator } from "@shared/i18n";
import { inlineTextEffectRegistry } from "@/lib/plugins/inlineTextEffectRegistry";

/** What the pointer reads over characters carrying an inline effect: the effect, by its plugin's name for it. */
export function textEffectTitle(effectId: string, t: Translator["t"]): string {
    const name = inlineTextEffectRegistry.get(effectId)?.label ?? t("story.textEffect.unavailable", { id: effectId });
    return t("story.richText.textEffect", { name });
}
