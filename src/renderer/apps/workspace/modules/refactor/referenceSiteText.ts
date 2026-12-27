import type { TranslationKey } from "@shared/i18n/catalog";
import { blueprintNodeRegistry } from "@/lib/ui-editor/blueprint-nodes/BlueprintNodeRegistry";
import { resolveBlueprintNodeTitle } from "@/lib/ui-editor/blueprint-nodes/blueprintNodeI18n";
import type { ReferenceSite } from "@/lib/workspace/services/refactor/renameModel";

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** Where a site is: `story › scene`, a blueprint, or the Variables panel. */
export function referenceSitePlace(site: ReferenceSite, t: Translate): string {
    if (site.slot === "blueprintNode") {
        return t("refactor.site.blueprint" as TranslationKey, { name: site.blueprintName || t("refactor.site.unnamedBlueprint" as TranslationKey) });
    }
    if (site.slot === "registry") {
        return t("refactor.slot.registry" as TranslationKey);
    }
    if (site.slot === "characterName") {
        return t("refactor.slot.characterName" as TranslationKey);
    }
    if (site.storyName && site.sceneName) {
        return `${site.storyName} › ${site.sceneName}`;
    }
    return site.sceneName ?? site.storyName ?? "";
}

/** What a site is: `Line 3 · Condition`. */
export function referenceSiteDetail(site: ReferenceSite, t: Translate): string {
    // The registry entry and the character record are their own place; what they are there is the declaration.
    const slotKey = site.slot === "registry" || site.slot === "characterName" ? "declaration" : site.slot;
    const slot = t(`refactor.slot.${slotKey}` as TranslationKey);
    return site.line ? `${t("refactor.site.line" as TranslationKey, { line: site.line })} · ${slot}` : slot;
}

/** The words at a site. A blueprint node is named as its card is; the model carries its type. */
export function referenceSiteExcerpt(site: ReferenceSite, t: Translate): string | undefined {
    if (site.slot !== "blueprintNode" || !site.excerpt) {
        return site.excerpt;
    }
    const definition = blueprintNodeRegistry.get(site.excerpt);
    return definition ? resolveBlueprintNodeTitle(definition.displayName, t) : undefined;
}

/** The key a site groups under in a list: one group per scene, one for everything outside scenes. */
export function referenceSiteGroupKey(site: ReferenceSite): string {
    return site.sceneId ? `${site.storyId}\u0000${site.sceneId}` : site.slot === "blueprintNode" ? "\u0000blueprint" : "\u0000project";
}
