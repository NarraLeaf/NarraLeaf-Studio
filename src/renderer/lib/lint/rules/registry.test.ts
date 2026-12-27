import { describe, expect, it } from "vitest";
import { flattenCatalog } from "@shared/i18n/flatten";
import { en } from "@shared/i18n/catalog/en";
import { zh } from "@shared/i18n/catalog/zh";
import { ja } from "@shared/i18n/catalog/ja";
import { LINT_CATEGORY_ORDER, LINT_RULELESS_IDS, deriveLintRuleSlug, type LintRuleId } from "../types";
import { LINT_RULES, LINT_RULES_BY_CATEGORY, getLintRule } from "./index";

/**
 * The registry's own guards.
 *
 * The i18n assertion is the one that earns its keep: a rule ships with a `slug` and the settings
 * panel renders `lint.rule.<slug>.title` for it, so a slug that has no matching catalogue entry is
 * a rule whose row in the settings list is blank - and nothing else in the build would notice.
 * Asserting against BOTH catalogues (not just en) means a rule cannot ship English-only either.
 */

/**
 * Every rule id, written out. The registry is checked against this literal rather than against its
 * own length, so adding a rule is a deliberate edit here as well - which is the point: a rule that
 * appears without anyone deciding it should is exactly what a lint registry must not allow.
 */
const EXPECTED_RULE_IDS: readonly LintRuleId[] = [
    "assets/unused",
    "assets/missing",
    "assets/unreadable",
    "assets/oversized",
    "assets/sprite-animation-finite",
    "assets/group-incomplete",
    "portability/media-format",
    "portability/vfx-alpha",
    "network/fetch-disallowed",
    "network/fetch-not-allowlisted",
    "story/invalid-command",
    "story/goto-missing",
    "story/label-duplicate",
    "story/label-unused",
    "story/jump-missing",
    "story/declared-never-shown",
    "story/empty-choice",
    "story/dead-end",
    "story/call-cycle",
    "story/unreachable-scene",
    "story/empty-scene",
    "story/app-tag-unknown",
    "story/cut-point-orphan",
    "story/rows-after-ending",
    "story/quit-page-missing",
    "story/page-missing",
    "story/custom-command-broken",
    "story/input-action-missing",
    "story/input-locked-dialogue",
    "story/ending-name-duplicate",
    "story/cut-point-unreachable",
    "story/stage-object-missing",
    "story/stage-object-duplicate",
    "story/video-control-after-end",
    "story/character-missing",
    "story/transition-unavailable",
    "story/background-unchanged",
    "story/tag-name-shared",
    "story/parallel-same-target",
    "story/behaviour-conflict",
    "blueprint/reference-missing",
    "blueprint/element-ref-missing",
    "blueprint/fn-target-missing",
    "blueprint/unreachable-node",
    "blueprint/empty-event",
    "blueprint/dlc-entrance-unguarded",
    "blueprint/unknown-node",
    "blueprint/assembled-asset-name",
    "blueprint/value-text-untranslated",
    "ui/page-unreachable",
    "ui/empty-behavior",
    "ui/unknown-widget",
    "ui/component-missing",
    "ui/frame-target-missing",
    "ui/frame-loop",
    "ui/list-item-field-missing",
    "ui/component-param-missing",
    "ui/page-prop-undeclared",
    "ui/page-param-unknown",
    "ui/page-text-param-missing",
    "ui/page-param-list-mismatch",
    "ui/gesture-answered-twice",
    "ui/list-text-untranslated",
    "ui/localization-key-missing",
    "blueprint/save-field-empty",
    "blueprint/start-scene-foreign",
    "blueprint/required-input-unwired",
    "blueprint/field-missing",
    "blueprint/list-shape-mismatch",
    "blueprint/page-param-missing",
    "variables/undeclared",
    "variables/unused",
    "variables/name-collision",
    "variables/random-outside-assignment",
    "variables/read-never-written",
    "variables/condition-never-holds",
    "text/overlong",
    "text/empty",
    "text/unknown-effect",
    "localization/missing",
    "localization/stale",
    "localization/markup",
    "localization/orphan",
    "voice/missing",
    "voice/stale",
    "voice/orphan",
    "brand/broken-link",
    "typography/glyph-coverage",
    "typography/locale-no-font",
];

const EN_KEYS = flattenCatalog(en);
const ZH_KEYS = flattenCatalog(zh);
const JA_KEYS = flattenCatalog(ja);

describe("lint rule registry", () => {
    it("contains exactly the planned rule set", () => {
        expect([...LINT_RULES].map(rule => rule.id).sort()).toEqual([...EXPECTED_RULE_IDS].sort());
        expect(LINT_RULES).toHaveLength(89);
    });

    it("gives every rule a unique id", () => {
        const ids = LINT_RULES.map(rule => rule.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("prefixes every rule id with its category", () => {
        for (const rule of LINT_RULES) {
            expect(rule.id.startsWith(`${rule.category}/`), `${rule.id} is not in category ${rule.category}`).toBe(true);
        }
    });

    it("derives every slug from its id", () => {
        for (const rule of LINT_RULES) {
            expect(rule.slug, `${rule.id} carries the wrong slug`).toBe(deriveLintRuleSlug(rule.id));
        }
    });

    it("resolves every rule through getLintRule", () => {
        for (const id of EXPECTED_RULE_IDS) {
            expect(getLintRule(id)?.id, `${id} is not resolvable`).toBe(id);
        }
    });

    for (const [locale, keys] of [["en", EN_KEYS], ["zh", ZH_KEYS], ["ja", JA_KEYS]] as const) {
        it(`translates every rule's title, description, message and help in ${locale}`, () => {
            const missing: string[] = [];
            for (const rule of LINT_RULES) {
                // `help` is the rule's topic - what it found, what that does to the game, and how
                // to fix it - which every finding's `?` opens. A rule without one is a finding with
                // nothing behind its question mark.
                for (const leaf of ["title", "description", "message", "help"]) {
                    const key = `lint.rule.${rule.slug}.${leaf}`;
                    if (!keys.get(key)) {
                        missing.push(key);
                    }
                }
            }
            expect(
                missing,
                `${locale} is missing ${missing.length} lint rule string(s). A rule whose keys are absent\n` +
                    `renders as a blank row in Project -> Linting:\n  ${missing.join("\n  ")}\n`,
            ).toEqual([]);
        });
    }

    it("partitions the registry by category with nothing lost", () => {
        const partitioned = LINT_CATEGORY_ORDER.flatMap(category => LINT_RULES_BY_CATEGORY[category]);
        expect(partitioned).toHaveLength(LINT_RULES.length);
        expect(new Set(partitioned.map(rule => rule.id))).toEqual(new Set(LINT_RULES.map(rule => rule.id)));
        for (const category of LINT_CATEGORY_ORDER) {
            for (const rule of LINT_RULES_BY_CATEGORY[category]) {
                expect(rule.category).toBe(category);
            }
        }
    });

    it("keeps the ids no rule owns out of the registry", () => {
        // The whole of what `story/unreadable` promises: no rule ran, so there is nothing to
        // resolve, nothing to partition into a category, and - the part an author sees - no row in
        // Project -> Project offering to retune or silence a check that is not one.
        for (const id of LINT_RULELESS_IDS) {
            expect(EXPECTED_RULE_IDS, `${id} is registered`).not.toContain(id);
            expect(getLintRule(id), `${id} resolves to a rule`).toBeUndefined();
            for (const category of LINT_CATEGORY_ORDER) {
                expect(LINT_RULES_BY_CATEGORY[category].map(rule => rule.id)).not.toContain(id);
            }
        }
    });

    for (const [locale, keys] of [["en", EN_KEYS], ["zh", ZH_KEYS], ["ja", JA_KEYS]] as const) {
        it(`names every id no rule owns in ${locale}`, () => {
            for (const id of LINT_RULELESS_IDS) {
                const slug = deriveLintRuleSlug(id);
                // Title and description, because the report groups by rule and these findings need
                // a heading like any other. No `message`: what one says is `lint.message.story*`,
                // which names which end of the schema ladder the document fell off.
                expect(keys.get(`lint.rule.${slug}.title`), `lint.rule.${slug}.title`).toBeTruthy();
                expect(keys.get(`lint.rule.${slug}.description`), `lint.rule.${slug}.description`).toBeTruthy();
                expect(keys.get(`lint.rule.${slug}.help`), `lint.rule.${slug}.help`).toBeTruthy();
            }
        });
    }

    for (const [locale, keys] of [["en", EN_KEYS], ["zh", ZH_KEYS], ["ja", JA_KEYS]] as const) {
        it(`labels every rule option and every choice of one in ${locale}`, () => {
            // The settings page renders an option's row from `lint.settings.option<Key>` and falls
            // back to the bare key, so a missing label shows `maxMegabytes` to the author.
            const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
            const missing: string[] = [];
            for (const rule of LINT_RULES) {
                for (const [key, spec] of Object.entries(rule.options ?? {})) {
                    const label = `lint.settings.option${capitalize(key)}`;
                    if (!keys.get(label)) {
                        missing.push(label);
                    }
                    if (spec.kind === "enum") {
                        for (const choice of spec.values) {
                            const choiceKey = `lint.settings.${key}${capitalize(choice)}`;
                            if (!keys.get(choiceKey)) {
                                missing.push(choiceKey);
                            }
                        }
                    }
                }
            }
            expect(missing).toEqual([]);
        });
    }

    it("declares option specs only where they are called for", () => {
        const withOptions = LINT_RULES.filter(rule => rule.options).map(rule => rule.id);
        expect(withOptions).toEqual(["assets/oversized", "text/overlong", "typography/glyph-coverage"]);
        expect(getLintRule("assets/oversized")?.options?.maxMegabytes)
            .toEqual({ kind: "number", default: 64, min: 1, max: 4096 });
        const overlong = getLintRule("text/overlong");
        expect(overlong?.options?.maxChars).toEqual({ kind: "number", default: 120, min: 1, max: 2000 });
        expect(overlong?.options?.countMode).toEqual({
            kind: "enum",
            default: "eastAsianWidth",
            values: ["eastAsianWidth", "codePoints"],
        });
        expect(getLintRule("typography/glyph-coverage")?.options?.maxCharacters)
            .toEqual({ kind: "number", default: 20, min: 1, max: 200 });
    });
});
