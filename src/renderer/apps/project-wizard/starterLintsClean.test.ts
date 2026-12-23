/**
 * A project made from the starter template passes its own interface and story checks, in each of
 * the three languages the template is written in.
 *
 * The template is the first project an author opens, and the lint panel is one of the first things
 * they see in it. It used to open on twenty-six warnings about work nobody had done yet - words on a
 * page no player could reach, three scenes each fading to the picture already on screen, placeholder
 * words in list rows that the rows' own data replaces - which teaches, on the first morning, that a
 * warning is something to scroll past.
 *
 * Three categories and one rule more, run the way the lint panel runs them, because they are the three a context built
 * from the template's files can answer honestly: the story rules read the story, the interface
 * rules read the interface and blueprint documents plus the language list, and the localization
 * rules read the translation files the template ships beside them - for the script's lines and for
 * the interface's own words alike. The one more is about words too: those a value blueprint gives a
 * text, which are the player's to read and have no row in a translation file. The rest read asset bytes or the reference index a running Studio
 * builds; `--lint` on a freshly created project is the check for those.
 *
 * A zero is what a sweep that checks nothing also produces, so the same context is run once more
 * with the game's title missing its translation, and has to report exactly that.
 *
 * Comments in English per project convention.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { UIDocument } from "@shared/types/ui-editor/document";
import type { LocalizationDocument, LocalizationKeysDocument } from "@shared/types/localization";
import { migrateBlueprintDocumentToLatest } from "@shared/blueprint/migrateBlueprintDocument";
import { createTestLintContext, LINT_RULES, runLintRules } from "@/lib/lint";
import type { LintContext } from "@/lib/lint/context";
import { listStories, readStoryDocument } from "@/lib/story-cli/project";

const TEMPLATE = path.join(process.cwd(), "resources/templates/skeleton");

/**
 * Each language the template ships, as the wizard lands it: the English content, with a variant's
 * files laid over it when the author writes in that language. `sourceLocale` is what the wizard
 * writes for an author reading Studio in that language.
 */
const LANGUAGES = [
    { name: "English", variant: null, sourceLocale: "en" },
    { name: "Chinese", variant: "content.zh", sourceLocale: "zh" },
    { name: "Japanese", variant: "content.ja", sourceLocale: "ja" },
] as const;

const CATEGORIES = new Set(["story", "ui", "localization"]);
const WORDS_IN_VALUE_BLUEPRINTS = "blueprint/value-text-untranslated";

/** The file a project made in this language ends up with: the variant's copy when it has one. */
function landed(variant: string | null, relative: string): string {
    const override = variant ? path.join(TEMPLATE, variant, relative) : null;
    return override && fs.existsSync(override) ? override : path.join(TEMPLATE, "content", relative);
}

function readJson<T>(file: string): T {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
}

/** The translation files a project made in this language receives. */
function translationFiles(variant: string | null): string[] {
    const dir = path.dirname(landed(variant, "editor/localization/keys.json"));
    return fs
        .readdirSync(dir)
        .filter(name => name.endsWith(".json") && name !== "keys.json")
        .map(name => path.join(dir, name));
}

/** The languages the project registers: its own, and one per translation file it received. */
function targetLocales(variant: string | null, sourceLocale: string): string[] {
    return [sourceLocale, ...translationFiles(variant).map(file => path.basename(file, ".json"))];
}

/** Each translation file, keyed by the language it is for. */
function translationDocuments(variant: string | null): Map<string, LocalizationDocument> {
    return new Map(
        translationFiles(variant).map(file => [path.basename(file, ".json"), readJson<LocalizationDocument>(file)]),
    );
}

/** The named keys - the menu's own words - mapped to the words they say in the source language. */
function localizationKeys(variant: string | null): Map<string, string> {
    const { keys } = readJson<LocalizationKeysDocument>(landed(variant, "editor/localization/keys.json"));
    return new Map(Object.entries(keys).map(([name, entry]) => [name, entry.sourceText]));
}

function contextFor(language: (typeof LANGUAGES)[number]): LintContext {
    const storyDir = language.variant ? path.join(TEMPLATE, language.variant) : path.join(TEMPLATE, "content");
    return createTestLintContext({
        uiDocument: readJson<UIDocument>(landed(language.variant, "editor/ui/uidoc.json")),
        blueprintDocument: migrateBlueprintDocumentToLatest(
            readJson<{ blueprintDocument: unknown }>(landed(language.variant, "editor/ui/uigraphs.json")).blueprintDocument,
        ),
        stories: listStories(storyDir).map(story => ({
            id: story.id,
            name: story.name,
            document: readStoryDocument(storyDir, story.id).document,
        })),
        // The cast, so a row that brings a character on stage names somebody the project has.
        characters: readJson<{ characters: { profile: { id: string; name: string } }[] }>(
            landed(language.variant, "editor/services/character.json"),
        ).characters.map(({ profile }) => ({ id: profile.id, name: profile.name, assetIds: [] })),
        localization: {
            sourceLocale: language.sourceLocale,
            targetLocales: targetLocales(language.variant, language.sourceLocale),
            documents: translationDocuments(language.variant),
        },
        localizationKeys: localizationKeys(language.variant),
    });
}

async function sweep(context: LintContext): Promise<string[]> {
    const report = await runLintRules(context, {
        rules: LINT_RULES.filter(rule => CATEGORIES.has(rule.category) || rule.id === WORDS_IN_VALUE_BLUEPRINTS),
    });
    return report.entries.map(entry => `${entry.ruleId} ${JSON.stringify(entry.location)}`);
}

describe.each(LANGUAGES)("a project made from the starter template in $name", language => {
    it("has a second language, so the interface rules have something to say", () => {
        expect(targetLocales(language.variant, language.sourceLocale).length).toBeGreaterThan(1);
    });

    it("passes the story, interface and localization checks with nothing to report", async () => {
        expect(await sweep(contextFor(language))).toEqual([]);
    });

    it("says so only because it can report: the game's title, with its translation gone, is found", async () => {
        // The title is the one widget whose own words a player reads; since v13 they are translated
        // without anything on the widget asking for it.
        const context = contextFor(language);
        const [, document] = [...context.localization!.documents][0];
        const unitId = Object.keys(document.units).find(id => id.startsWith("ui:") && id.endsWith(".text"));
        expect(unitId).toBeDefined();
        delete document.units[unitId!];
        const findings = await sweep(context);
        expect(findings.filter(finding => finding.startsWith("localization/missing"))).toHaveLength(1);
    });

    it("says so only because it can report: a menu word whose translation is gone is found", async () => {
        const context = contextFor(language);
        const [locale, document] = [...context.localization!.documents][0];
        const unitId = Object.keys(document.units).find(id => id.startsWith("key:"));
        expect(unitId).toBeDefined();
        delete document.units[unitId!];
        const findings = await sweep(context);
        expect(findings.filter(finding => finding.startsWith("localization/missing"))).toHaveLength(1);
        expect(locale).not.toBe(language.sourceLocale);
    });
});
