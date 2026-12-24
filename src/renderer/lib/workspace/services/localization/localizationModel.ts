/**
 * Pure model helpers for the game localization service: translation-unit
 * extraction from story documents (in narrative order), derived unit state,
 * and per-locale progress. Kept side-effect free for unit testing.
 * Comments in English per project convention.
 */

import type {
    StoryBlock,
    StoryBlockId,
    StoryDocument,
    StoryRichRun,
    StoryScene,
    StoryTextSegment,
} from "@shared/types/story";
import { listScenesInDocumentOrder, listStoryEndings, listStoryRenames } from "@shared/types/story";
import type { LocalizationDocument, LocalizationKeysDocument, LocalizationUnit } from "@shared/types/localization";
import {
    characterTranslationUnitId,
    endingTranslationUnitId,
    isTranslatableRenameName,
    localizationKeyUnitId,
    renameTranslationUnitId,
    sceneTranslationUnitId,
} from "@shared/types/localization";
import type { TranslationExchangeRow } from "@shared/utils/localizationExchange";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import { findUIElementSurfaceId } from "@shared/types/ui-editor/frame";
import {
    uiTextSiteLabel,
    uiTextSitesOf,
    uiTextUnitBindingOf,
    uiTextUnitId,
    type UITextSite,
} from "@shared/types/ui-editor/textSource";
import { uiTextSampleCauseOf } from "@shared/types/ui-editor/textSample";
import { listUIPlacementTextValues, uiComponentTextValueUnitBinding } from "@shared/types/ui-editor/componentTextParams";
import { listUIPageTextValues } from "@shared/types/ui-editor/pageTextParams";
import {
    countSegmentInterpolations,
    segmentHasInlineImage,
    segmentHasMarkup,
    serializeSegmentMarkupText,
    isSourceHashStale,
    serializeSegmentSourceText,
} from "@shared/utils/localizationText";

/**
 * One translatable story line, in narrative order. `unitId` is the segment's
 * stable `textId` - the authoring layer never needs manual keys.
 */
export type StoryTranslationRow = {
    unitId: string;
    storyId: string;
    sceneId: string;
    sceneName: string;
    blockId: StoryBlockId;
    role: StoryTextSegment["role"];
    /** Speaking character id for dialogue rows (context for translators). */
    characterId?: string;
    /**
     * The bare name a dialogue row speaks under when no character profile backs it (`#name` on the
     * story row) - a speaker in its own right, not a missing one. Whatever has to say who speaks
     * reads this when `characterId` names nobody, so a temp speaker is not reported as narration.
     */
    speakerName?: string;
    /** Translator-facing source text; interpolations appear as `{n}`. What the unit is hashed against. */
    sourceText: string;
    /**
     * The same text with a run tag around every styled span and every zero-width token, when the
     * line has any. What the translator is shown and asked to reproduce - see
     * `serializeSegmentMarkupText`.
     */
    sourceMarkup?: string;
    /**
     * The segment's own runs, when it has any worth tagging. What lets the translation editor draw
     * the line rather than describe it, and what a placed tag is resolved against.
     */
    sourceRuns?: StoryRichRun[];
    interpolationCount: number;
};

/** Derived display state of a unit against the current source text. */
export type LocalizationUnitState = "untranslated" | "machine" | "translated" | "reviewed" | "stale";

export function deriveUnitState(unit: LocalizationUnit | undefined, sourceText: string): LocalizationUnitState {
    if (!unit || !unit.target) {
        return "untranslated";
    }
    if (isSourceHashStale(unit.sourceHash, sourceText)) {
        return "stale";
    }
    return unit.status === "untranslated" ? "translated" : unit.status;
}

/**
 * Scenes in narrative order: chapters first (in order), then the scenes no chapter claims, in the
 * order `unassignedSceneIds` declares.
 *
 * A thin alias kept because the localization vocabulary calls this narrative order, and because the
 * row order here is what an exported translation file is written in - a translator diffing two
 * exports must not see the whole file move because the scene record got rewritten.
 */
export function listScenesInNarrativeOrder(document: StoryDocument): StoryScene[] {
    return listScenesInDocumentOrder(document);
}

type TranslatableSegment = {
    segment: StoryTextSegment;
    /**
     * What kind of row this is, read off the block payload rather than off `segment.role`.
     *
     * The role is authored data, and a document written by a template or migrated from an older
     * schema can carry one that disagrees with the action it sits on - real projects hold
     * `role: "choiceOption"` on option segments, which is not even a member of the declared union.
     * Every consumer of this row means "what kind of row is this", and only the payload answers it.
     * The lint's segment walk derives its `kind` the same way, for the same reason.
     */
    role: StoryTextSegment["role"];
    characterId?: string;
    /** Non-empty bare speaker name, when the row has one instead of a character. */
    speakerName?: string;
};

/** Pull the translatable segment out of a block, if any (notes are editor-only). */
function getTranslatableSegment(block: StoryBlock): TranslatableSegment | null {
    if (block.kind !== "nodeAction") {
        return null;
    }
    const payload = block.payload;
    if (payload.action === "narration") {
        return { segment: payload.text, role: "narration" };
    }
    if (payload.action === "dialogue") {
        // A blank bare name is no name: it carries nothing a reader or a file name could use.
        const speakerName = payload.speakerName?.trim();
        return {
            segment: payload.text,
            role: "dialogue",
            characterId: payload.characterId,
            ...(speakerName ? { speakerName } : {}),
        };
    }
    if (payload.action === "choice") {
        return payload.prompt ? { segment: payload.prompt, role: "choicePrompt" } : null;
    }
    if (payload.action === "choiceOption") {
        return { segment: payload.text, role: "choiceText" };
    }
    return null;
}

/**
 * Extract every translatable line of a story document in narrative order
 * (chapter order → scene order → depth-first block order). Empty segments
 * (no text and no interpolation) are skipped.
 */
export function extractStoryTranslationRows(document: StoryDocument): StoryTranslationRow[] {
    const rows: StoryTranslationRow[] = [];
    for (const scene of listScenesInNarrativeOrder(document)) {
        const visit = (blockId: StoryBlockId): void => {
            const block = scene.blocks[blockId];
            if (!block) {
                return;
            }
            const translatable = getTranslatableSegment(block);
            if (translatable) {
                const sourceText = serializeSegmentSourceText(translatable.segment);
                if (sourceText.trim() || countSegmentInterpolations(translatable.segment) > 0 || segmentHasInlineImage(translatable.segment)) {
                    rows.push({
                        unitId: translatable.segment.textId,
                        storyId: document.id,
                        sceneId: scene.id,
                        sceneName: scene.name,
                        blockId: block.id,
                        role: translatable.role,
                        ...(translatable.characterId ? { characterId: translatable.characterId } : {}),
                        ...(translatable.speakerName ? { speakerName: translatable.speakerName } : {}),
                        sourceText,
                        // Only when there is something to tag. A line with no styling has one
                        // serialization, and carrying a second copy of it would put run tags in front
                        // of translators who have no use for them.
                        ...(segmentHasMarkup(translatable.segment)
                            ? {
                                sourceMarkup: serializeSegmentMarkupText(translatable.segment),
                                sourceRuns: translatable.segment.rich,
                            }
                            : {}),
                        interpolationCount: countSegmentInterpolations(translatable.segment),
                    });
                }
            }
            for (const childId of block.childrenIds) {
                visit(childId);
            }
        };
        for (const rootId of scene.rootBlockIds) {
            visit(rootId);
        }
    }
    return rows;
}

/** One scene name as a translation row (unit id `scene:<id>`). */
export type SceneTranslationRow = {
    unitId: string;
    sceneId: string;
    storyId: string;
    /** The scene's source-language name - what a save slot or a chapter list shows the player. */
    sourceText: string;
};

/**
 * Scene names as translation rows, in narrative order.
 *
 * Narrative order rather than alphabetical, for the reason the story lines are in it: a translator
 * naming the places of a script reads them in the order the script visits them. Scenes with a blank
 * name are skipped - there is nothing to translate, and nothing renders it.
 */
export function extractSceneTranslationRows(document: StoryDocument): SceneTranslationRow[] {
    return listScenesInNarrativeOrder(document)
        .filter(scene => scene.name.trim().length > 0)
        .map(scene => ({
            unitId: sceneTranslationUnitId(scene.id),
            sceneId: scene.id,
            storyId: document.id,
            sourceText: scene.name,
        }));
}

/** One ending's name as a translation row (unit id `ending:<endingId>`). */
export type EndingTranslationRow = {
    unitId: string;
    endingId: string;
    storyId: string;
    sceneId: string;
    /** The scene the `/ending` row is in, for the translator's context. */
    sceneName: string;
    /** The ending's source-language name - what an endings screen shows the player. */
    sourceText: string;
};

/**
 * Ending names as translation rows, in story order.
 *
 * The same scan every other reader of endings uses (`listStoryEndings`), so the table offers exactly
 * the endings the game can name: a disabled row is no ending, and an unnamed one has nothing to
 * translate.
 */
export function extractEndingTranslationRows(document: StoryDocument): EndingTranslationRow[] {
    return listStoryEndings(document)
        .filter(ending => ending.name.length > 0)
        .map(ending => ({
            unitId: endingTranslationUnitId(ending.endingId),
            endingId: ending.endingId,
            storyId: document.id,
            sceneId: ending.sceneId,
            sceneName: ending.sceneName,
            sourceText: ending.name,
        }));
}

/** The words one `/rename` row gives a character, as a translation row (unit id `rename:<renameId>`). */
export type RenameTranslationRow = {
    unitId: string;
    renameId: string;
    storyId: string;
    sceneId: string;
    /** The scene the `/rename` row is in, for the translator's context. */
    sceneName: string;
    /** The character the row renames, when it names one. */
    characterId?: string;
    /** The words the row gives - what the name plate shows from that row on. */
    sourceText: string;
};

/**
 * The words `/rename` rows give, as translation rows, in story order.
 *
 * The same scan the build ships from (`listStoryRenames`), narrowed to the rows whose words are a
 * unit of their own (`isTranslatableRenameName`): blank words have nothing to translate, and words
 * that are a character's name are read as that character's name, translated where the character is.
 * `characters` is the project's cast, which is what that second test reads.
 */
export function extractRenameTranslationRows(
    document: StoryDocument,
    characters: readonly { id: string; name: string }[],
): RenameTranslationRow[] {
    return listStoryRenames(document)
        .filter(rename => isTranslatableRenameName(rename.name, characters))
        .map(rename => ({
            unitId: renameTranslationUnitId(rename.renameId),
            renameId: rename.renameId,
            storyId: document.id,
            sceneId: rename.sceneId,
            sceneName: rename.sceneName,
            ...(rename.characterId ? { characterId: rename.characterId } : {}),
            sourceText: rename.name,
        }));
}

/**
 * One widget's own words on an interface (implicit unit `ui:<elementId>.<prop>`), or the words a
 * component placement gives a text parameter (`ui:<placementId>.param.<paramId>`, or the
 * definition's `ui:<componentId>.param.<paramId>` for a default).
 */
export type UiTranslationRow = {
    unitId: string;
    /** The widget, or the placement whose parameter value this is. */
    elementId: string;
    /** The prop holding the widget's words, or `param.<paramId>` for a parameter's value. */
    prop: UITextSite["textProp"] | `param.${string}`;
    /**
     * Author-facing element name (never the raw element id); "placement › parameter" for a parameter,
     * and "widget › words" for a plugin widget that declares more than one prop as words.
     */
    elementName: string;
    /** Page (or component) the element lives on, for grouping. */
    groupName: string;
    sourceText: string;
};

/**
 * The words an element translates through its own unit, site by site - each site's prop, read the way
 * the game reads it (`uiTextUnitBindingOf`): every element's own words with a letter in them. A named
 * key translates through the key registry instead, and its row is the key's. Studio's own widgets have
 * one site; a plugin's widget has one per prop its manifest declares as words (`uiTextSitesOf`).
 *
 * Sample words have no row (`textSample.ts`): a value binding decides what the game shows there, and
 * a package carries neither the sample words nor a translation of them. Words a blueprint writes over
 * do have one - they are the element's default value, which the game shows until the first write.
 */
function getLocalizableWidgetTexts(element: UIElement): { site: UITextSite; sourceText: string }[] {
    const out: { site: UITextSite; sourceText: string }[] = [];
    for (const site of uiTextSitesOf(element.type)) {
        if (site.role !== "words" || uiTextSampleCauseOf(element, site)) {
            continue;
        }
        const binding = uiTextUnitBindingOf(element, site);
        if (binding?.kind === "implicit") {
            out.push({ site, sourceText: binding.sourceText });
        }
    }
    return out;
}

/** Stable unit id for a widget's own words - the runtime resolver's (`uiTextUnitId`). */
export function uiTranslationUnitId(elementId: string, prop: string): string {
    return uiTextUnitId(elementId, prop);
}

/**
 * Collect every widget's own words: top-level elements grouped by their page,
 * component-definition elements grouped by their component's name.
 *
 * `locale` is the editor's, for what a plugin widget calls each of its words.
 */
export function extractUiTranslationRows(
    document: UIDocument,
    options: { locale?: string } = {},
): UiTranslationRow[] {
    const rows: UiTranslationRow[] = [];
    // A parameter's default is one unit however many placements fall back to it.
    const paramUnits = new Set<string>();
    const pushRow = (element: UIElement, groupName: string) => {
        const texts = getLocalizableWidgetTexts(element);
        const severalSites = uiTextSitesOf(element.type).length > 1;
        for (const { site, sourceText } of texts) {
            const elementName = element.name || element.type;
            rows.push({
                unitId: uiTranslationUnitId(element.id, site.textProp),
                elementId: element.id,
                prop: site.textProp,
                elementName: severalSites ? `${elementName} › ${uiTextSiteLabel(site, options.locale ?? "")}` : elementName,
                groupName,
                sourceText,
            });
        }
        // A placement carries none of its definition's words - inside it they are sample text - but it
        // puts the words it gives the definition's text parameters on screen, each in its own unit.
        for (const { component, param, value } of listUIPlacementTextValues(document, element)) {
            const binding = uiComponentTextValueUnitBinding(value);
            if (binding?.kind !== "implicit" || paramUnits.has(binding.unitId)) {
                continue;
            }
            paramUnits.add(binding.unitId);
            const paramName = param.name.trim() || param.id;
            rows.push({
                unitId: binding.unitId,
                elementId: element.id,
                prop: `param.${param.id}`,
                elementName: value.origin === "default"
                    ? `${component.name || element.name || element.type} › ${paramName}`
                    : `${element.name || component.name || element.type} › ${paramName}`,
                groupName: value.origin === "default" ? component.name || groupName : groupName,
                sourceText: binding.sourceText,
            });
        }
        // A page's text parameters: the default the page's texts show, filed under the page as one row
        // however many show it, and the words a Page widget gives, under the widget.
        for (const { surfaceId, param, value } of listUIPageTextValues(document, element)) {
            const binding = uiComponentTextValueUnitBinding(value);
            if (binding?.kind !== "implicit" || paramUnits.has(binding.unitId)) {
                continue;
            }
            paramUnits.add(binding.unitId);
            const page = document.surfaces.find(surface => surface.id === surfaceId);
            rows.push({
                unitId: binding.unitId,
                elementId: element.id,
                prop: value.origin === "default" ? `param.${param.id}` : `param.${param.name}`,
                elementName: value.origin === "default"
                    ? `${page?.name || groupName} › ${param.name}`
                    : `${element.name || element.type} › ${param.name}`,
                groupName: value.origin === "default" ? page?.name || groupName : groupName,
                sourceText: binding.sourceText,
            });
        }
    };
    for (const element of Object.values(document.elements)) {
        const surfaceId = findUIElementSurfaceId(document, element.id);
        const surface = surfaceId ? document.surfaces.find(entry => entry.id === surfaceId) : undefined;
        pushRow(element, surface?.name ?? "");
    }
    for (const component of document.components ?? []) {
        for (const element of Object.values(component.elements)) {
            pushRow(element, component.name || "Component");
        }
    }
    return rows;
}

/** One character display name as a translation row (unit id `char:<id>`). */
export type CharacterTranslationRow = {
    unitId: string;
    characterId: string;
    /** The character's source-language display name (what the nametag renders). */
    sourceText: string;
};

/**
 * Character display names as translation rows, sorted by name for a stable
 * reading order. Characters without a name are skipped - there is nothing
 * to translate and the nametag never renders for them.
 */
export function extractCharacterTranslationRows(
    characters: readonly { id: string; name: string }[],
): CharacterTranslationRow[] {
    return characters
        .filter(character => character.name.trim().length > 0)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(character => ({
            unitId: characterTranslationUnitId(character.id),
            characterId: character.id,
            sourceText: character.name,
        }));
}

/** One named key as a translation row (unit id `key:<name>`). */
export type KeyTranslationRow = {
    unitId: string;
    keyName: string;
    sourceText: string;
    note?: string;
};

export function extractKeyTranslationRows(document: LocalizationKeysDocument): KeyTranslationRow[] {
    return Object.entries(document.keys)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([keyName, definition]) => ({
            unitId: localizationKeyUnitId(keyName),
            keyName,
            sourceText: definition.sourceText,
            ...(definition.note ? { note: definition.note } : {}),
        }));
}

/** The minimal shape progress/state derivation needs; all row kinds satisfy it. */
export type TranslatableUnitRef = {
    unitId: string;
    sourceText: string;
    /**
     * The source with its run tags, when the line has any. Absent when there is nothing to tag.
     *
     * Kept apart from `sourceText` on purpose: `sourceText` is what a translation is hashed against,
     * and it must not move when the author restyles a line. This is what the translator is shown and
     * asked to reproduce.
     */
    sourceMarkup?: string;
};

/** A unit plus the one line of context an exported file shows the translator. */
export type TranslatableUnitContext = TranslatableUnitRef & {
    /** Scene name, widget path or key name - whatever tells a stranger where this line lives. */
    context: string;
};

/**
 * How much of the project one export carries.
 *
 * `pending` is the working shape once a game has shipped once: everything
 * untranslated, plus everything whose source line moved since it was
 * translated. Sending the whole table for a two-line change is how translation
 * budgets get spent twice.
 */
export type TranslationExportScope = "all" | "pending";

/**
 * Assemble the rows of an exchange file for one locale.
 *
 * The state is derived here, not read off the stored unit: `stale` exists only
 * as a comparison against the current source text, and it is the single most
 * useful thing the file can tell a translator.
 */
export function buildTranslationExchangeRows(
    units: readonly TranslatableUnitContext[],
    document: LocalizationDocument | undefined,
    scope: TranslationExportScope = "all",
): TranslationExchangeRow[] {
    const rows: TranslationExchangeRow[] = [];
    for (const unit of units) {
        const stored = document?.units[unit.unitId];
        const state = deriveUnitState(stored, unit.sourceText);
        if (scope === "pending" && state !== "untranslated" && state !== "stale") {
            continue;
        }
        rows.push({
            unitId: unit.unitId,
            context: unit.context,
            // What the translator reads and copies from; the state above is derived from the plain
            // serialization, so a restyled line does not go stale on its way out of the door.
            source: unit.sourceMarkup ?? unit.sourceText,
            target: stored?.target ?? "",
            status: state === "untranslated" ? "" : state,
            note: stored?.note ?? "",
        });
    }
    return rows;
}

export type LocalizationProgress = {
    total: number;
    /** Units with a current (non-stale) translation, any of machine/translated/reviewed. */
    completed: number;
    reviewed: number;
    machine: number;
    stale: number;
    untranslated: number;
};

export function computeLocalizationProgress(
    rows: readonly TranslatableUnitRef[],
    document: LocalizationDocument | undefined,
): LocalizationProgress {
    const progress: LocalizationProgress = {
        total: rows.length,
        completed: 0,
        reviewed: 0,
        machine: 0,
        stale: 0,
        untranslated: 0,
    };
    for (const row of rows) {
        const state = deriveUnitState(document?.units[row.unitId], row.sourceText);
        if (state === "untranslated") {
            progress.untranslated += 1;
        } else if (state === "stale") {
            progress.stale += 1;
        } else {
            progress.completed += 1;
            if (state === "reviewed") {
                progress.reviewed += 1;
            } else if (state === "machine") {
                progress.machine += 1;
            }
        }
    }
    return progress;
}
