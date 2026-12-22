import type { PluralKey, TranslationKey } from "@shared/i18n/catalog";
import type { SearchJumpTarget } from "../workspace/services/search/searchIndexModel";
import type { LintContext } from "./context";

/**
 * Project lint - the vocabulary.
 *
 * The engine is one loop over a registry of pure rules (see `engine.ts`); this file is what a rule
 * is allowed to say. Three decisions are load-bearing and worth knowing before editing anything
 * here:
 *
 *  - **Rules never build prose.** A finding carries a `messageKey` plus params, never a rendered
 *    sentence. The report tab, the console channel and the build gate each render it their own way
 *    (and in the user's locale, which a rule running during a build has no business deciding).
 *  - **Severity is not on the finding.** A rule states what it found; the *project* states how much
 *    that matters. Resolving `config.severities[id] ?? rule.defaultSeverity` happens once, in the
 *    engine, so a rule can never smuggle an un-configurable error past the settings panel.
 *  - **Options are declared, not read ad hoc.** `LintRuleOptionSpec` exists so the settings UI can
 *    render an editor for a rule it has never heard of. A rule that reads an option it did not
 *    declare gets `undefined` and deserves it.
 */

/**
 * How much a finding matters, worst first.
 *
 *  - `error` - the game will not be what the author wrote; refuses the build of any project that
 *    checks before building.
 *  - `warning` - probably wrong; refuses a build only on a project set to stop on warnings too.
 *  - `minor` - strictly a problem, in practice unimportant: a line with no translation yet, an
 *    asset nothing uses. Listed like any finding and reachable from the Problems panel's filter,
 *    but never counted with the warnings, never coloured like one, and never refuses a build or
 *    fails a command-line sweep, whatever the project's threshold says. It exists so a rule that
 *    fires once per line of a long script does not bury the few findings that need the author.
 *  - `info` - a note about something that may well be intended.
 */
export type LintSeverity = "error" | "warning" | "minor" | "info";

/** A configured severity: the four real ones, plus the "do not run this at all" state. */
export type LintRuleSeverity = LintSeverity | "off";

export type LintCategory =
    | "assets"
    | "portability"
    | "network"
    | "story"
    | "blueprint"
    | "ui"
    | "variables"
    | "text"
    | "localization"
    | "voice"
    | "brand"
    | "typography";

/** Fixed presentation (and sort) order of categories. */
export const LINT_CATEGORY_ORDER: readonly LintCategory[] = [
    "assets",
    "portability",
    "network",
    "story",
    // Beside `story` rather than after `network`: the two answer the same question about the two
    // halves of a project - does every route this names still lead somewhere.
    "blueprint",
    // Beside `blueprint` for the same reason `blueprint` sits beside `story`: a page nothing opens
    // and a graph that navigates nowhere are one subject seen from its two ends, and an author who
    // has just read one wants the other in the next few rows rather than at the bottom of the list.
    "ui",
    "variables",
    "text",
    "localization",
    "voice",
    "brand",
    // Last, beside `brand`: the two are the project's own look decided in one place, and an
    // author who has just read what a colour link cannot paint is in the right frame of mind
    // for what a typeface cannot draw.
    "typography",
] as const;

/**
 * Error first, info last - the order findings are reported and rendered in.
 *
 * `minor` sits between `warning` and `info`: it is a problem, which a note is not, and it is one
 * the author can leave for later, which a warning is not.
 */
export const LINT_SEVERITY_ORDER: Record<LintSeverity, number> = {
    error: 0,
    warning: 1,
    minor: 2,
    info: 3,
};

/** How many findings a report holds at each severity. */
export type LintSeverityCounts = Record<LintSeverity, number>;

/** Tally entries by severity. One function, so no surface can forget a severity in its own tally. */
export function countLintSeverities(entries: readonly Pick<LintReportEntry, "severity">[]): LintSeverityCounts {
    const counts: LintSeverityCounts = { error: 0, warning: 0, minor: 0, info: 0 };
    for (const entry of entries) {
        counts[entry.severity] += 1;
    }
    return counts;
}

/**
 * The ids that name a finding no rule produces.
 *
 * A rule id is a promise: Project ▸ Project lists a row for it, the project can retune or silence
 * it, and every surface prints the id so the author knows which row that is. `story/unreadable`
 * can keep none of that, and borrowing an id that can would state two false things at once - that
 * a rule looked at the document, and that the author may decide how much it matters.
 *
 * It is raised while the context is being assembled: a document the schema ladder refuses is never
 * handed to a rule at all, and a project whose stories cannot be read has not been checked, so the
 * severity is fixed at `error` rather than configured. Hence no registry entry, no settings row,
 * and {@link RegisteredLintRuleId} to keep a rule from ever claiming one of these.
 *
 * A title and a description are still catalogued for each: the report groups by rule, and the
 * heading over these findings is a name like any other. The messages are not - they are
 * `lint.message.story*`, which say which end of the ladder the document fell off.
 */
export const LINT_RULELESS_IDS = ["story/unreadable"] as const;

export type LintRulelessId = (typeof LINT_RULELESS_IDS)[number];

/**
 * Every rule id, spelled out, plus the handful of {@link LINT_RULELESS_IDS} that no rule owns.
 *
 * A closed union rather than `string`: the config maps ids to severities, and a typo in a stored
 * config or a UI call site should not silently address a rule that does not exist.
 */
export type LintRuleId =
    | LintRulelessId
    | "assets/unused"
    | "assets/missing"
    | "assets/unreadable"
    | "assets/oversized"
    | "assets/sprite-animation-finite"
    | "assets/group-incomplete"
    | "portability/media-format"
    | "portability/vfx-alpha"
    | "network/fetch-disallowed"
    | "network/fetch-not-allowlisted"
    | "story/invalid-command"
    | "story/goto-missing"
    | "story/label-duplicate"
    | "story/label-unused"
    | "story/jump-missing"
    | "story/empty-choice"
    | "story/dead-end"
    | "story/call-cycle"
    | "story/unreachable-scene"
    | "story/empty-scene"
    | "story/app-tag-unknown"
    | "story/cut-point-orphan"
    | "story/cut-point-unreachable"
    | "story/rows-after-ending"
    | "story/quit-page-missing"
    | "story/page-missing"
    | "story/custom-command-broken"
    | "story/input-action-missing"
    | "story/input-locked-dialogue"
    | "story/ending-name-duplicate"
    | "story/stage-object-missing"
    | "story/stage-object-duplicate"
    | "story/video-control-after-end"
    | "story/declared-never-shown"
    | "story/character-missing"
    | "story/transition-unavailable"
    | "story/background-unchanged"
    | "story/tag-name-shared"
    | "story/parallel-same-target"
    | "story/behaviour-conflict"
    | "blueprint/reference-missing"
    | "blueprint/element-ref-missing"
    | "blueprint/fn-target-missing"
    | "blueprint/unreachable-node"
    | "blueprint/empty-event"
    | "blueprint/dlc-entrance-unguarded"
    | "blueprint/unknown-node"
    | "blueprint/assembled-asset-name"
    | "blueprint/value-text-untranslated"
    | "ui/page-unreachable"
    | "ui/empty-behavior"
    | "ui/unknown-widget"
    | "ui/component-missing"
    | "ui/frame-target-missing"
    | "ui/frame-loop"
    | "ui/list-item-field-missing"
    | "ui/component-param-missing"
    | "ui/page-prop-undeclared"
    | "ui/page-param-unknown"
    | "ui/page-text-param-missing"
    | "ui/page-param-list-mismatch"
    | "ui/gesture-answered-twice"
    | "ui/list-text-untranslated"
    | "ui/localization-key-missing"
    | "blueprint/save-field-empty"
    | "blueprint/start-scene-foreign"
    | "blueprint/required-input-unwired"
    | "blueprint/field-missing"
    | "blueprint/list-shape-mismatch"
    | "blueprint/page-param-missing"
    | "variables/undeclared"
    | "variables/unused"
    | "variables/name-collision"
    | "variables/random-outside-assignment"
    | "variables/read-never-written"
    | "variables/condition-never-holds"
    | "text/overlong"
    | "text/empty"
    | "text/unknown-effect"
    | "localization/missing"
    | "localization/stale"
    | "localization/markup"
    | "localization/orphan"
    | "voice/missing"
    | "voice/stale"
    | "voice/orphan"
    | "brand/broken-link"
    | "typography/glyph-coverage"
    | "typography/locale-no-font";

/**
 * An id a rule may register under - every {@link LintRuleId} except the rule-less ones.
 *
 * `LintRuleMeta.id` is typed with this rather than with `LintRuleId`, so "no rule behind it" is a
 * compile error rather than a convention the registry test has to catch after the fact.
 */
export type RegisteredLintRuleId = Exclude<LintRuleId, LintRulelessId>;

/** Whether an id names one of the findings no rule produces. */
export function isLintRulelessId(id: LintRuleId): id is LintRulelessId {
    return (LINT_RULELESS_IDS as readonly string[]).includes(id);
}

/**
 * Where a finding lives.
 *
 * Coarser than the jump target on purpose: this is what the report *groups* by and what the console
 * line names, so it has to be readable without resolving anything. `target` carries the precise
 * deep link when there is one.
 */
export type LintLocation =
    | { kind: "project" }
    | { kind: "asset"; assetId: string; assetName: string }
    | {
          kind: "story";
          storyId: string;
          storyName: string;
          sceneId?: string;
          sceneName?: string;
          blockId?: string;
          /**
           * The row's number within its scene, 1-based - the very number the scene editor prints in
           * its gutter, so "line 12" in the report and "12" in the editor are the same row.
           *
           * Not written by rules: {@link annotateStoryLocation} resolves it from `blockId` once, for
           * every rule at once. A rule that names a row therefore cannot forget to number it, and a
           * rule added later gets the number for free.
           */
          line?: number;
          /**
           * The row's own words, clipped - the author's text, never a rendered description.
           *
           * It is what makes four hundred `localization/missing` findings tellable apart: "No zh
           * translation" is the same sentence on every one of them, and the line the author wrote is
           * the only thing that says *which* of them this is. Absent on rows that carry no text
           * (a jump, a `/show`), which is honest rather than a gap.
           */
          excerpt?: string;
      }
    | {
          kind: "blueprint";
          blueprintId: string;
          blueprintName?: string;
          graphId?: string;
          nodeId?: string;
          /**
           * The name of the layer (or function graph) `graphId` is, as the author gave it; absent
           * for one with no name.
           *
           * Not written by rules: `annotateBlueprintLocation` resolves it, with {@link nodeTitle},
           * once for every rule. They are what tells two findings of one rule in one blueprint apart,
           * the way `line` and `excerpt` do inside a scene.
           */
          layerName?: string;
          /**
           * The node's title as the node catalogue spells it (English), translated where the
           * finding is drawn. Absent for a node the catalogue does not know.
           */
          nodeTitle?: string;
      }
    | {
          kind: "surface";
          surfaceId: string;
          /** The page's own name, as the surface list shows it - never a translated kind word. */
          surfaceName: string;
          elementId?: string;
          /**
           * The widget's author-given name, when it has one.
           *
           * What tells two findings of one rule on one page apart, the way `excerpt` does inside a
           * scene. Absent rather than filled with the raw element type: `nl.button` is an internal
           * id, and printing it in the locator column would say less than an empty cell.
           */
          elementName?: string;
      }
    /**
     * A widget inside a component definition.
     *
     * Its own kind rather than a `surface` whose id is the definition's: a definition is edited in a
     * tab of its own, placed on any number of pages, and on none of them is the widget the author
     * wrote - so a finding about it is filed under the definition, once, and opens the definition.
     */
    | {
          kind: "component";
          componentId: string;
          /** The definition's own name, as the component library shows it. */
          componentName: string;
          elementId?: string;
          /** The widget's author-given name, when it has one; see the `surface` case. */
          elementName?: string;
      }
    | { kind: "character"; characterId: string; characterName: string };

/** What a rule emits. Severity is resolved from config when the report is assembled. */
export type LintFinding = {
    ruleId: LintRuleId;
    /** `lint.rule.<slug>.message` (or a declared variant); never a rendered sentence. */
    messageKey: TranslationKey;
    messageParams?: Record<string, string | number>;
    /**
     * Params that are themselves catalogue entries, rendered in the reader's locale.
     *
     * For the words a rule cannot write down without choosing a language - a blueprint node's
     * title is the case it exists for: the catalogue declares every node in English and localizes
     * the title as it is drawn, so a rule that put the English title in {@link messageParams} would
     * name a node the author's canvas calls something else. A name here wins over the same name in
     * `messageParams`, which may carry the English as the fallback for a title with no entry.
     *
     * A list of keys is a list of words - the platforms a file will not play on - each rendered and
     * then joined the way the reader's locale writes a list (`lint.message.listSeparator`).
     *
     * Every surface that renders a finding goes through {@link resolveLintMessageParams}.
     */
    messageParamKeys?: Record<string, TranslationKey | readonly TranslationKey[]>;
    /**
     * Params that are a count with its noun - "1 condition", "3 conditions" - spelled in the
     * reader's locale and in that locale's plural for the number.
     *
     * A rule knows the number and not the language, so it names the plural group and the number and
     * {@link resolveLintMessageParams} spells them, with {@link messageParams} available to the
     * group's text. The bare number stays in `messageParams` under its own name, so a translation
     * written against the number still reads it.
     */
    messageParamCounts?: Record<string, { key: PluralKey; count: number }>;
    location: LintLocation;
    /** Reuse of the global-search navigation layer; absent when a site has no deep link. */
    target?: SearchJumpTarget;
};

export type LintReportEntry = LintFinding & { severity: LintSeverity };

export type LintReport = {
    startedAt: number;
    finishedAt: number;
    entries: LintReportEntry[];
    counts: LintSeverityCounts;
    rulesRun: LintRuleId[];
    /** Rules configured `off`, plus anything left unrun when the sweep was cancelled. */
    skipped: LintRuleId[];
    /**
     * How long each rule that ran took, in milliseconds. What says which rule a slow sweep is slow
     * in; absent on a report put together by hand.
     */
    durations?: Partial<Record<LintRuleId, number>>;
};

/**
 * One tunable knob on a rule. The settings panel renders from this, so a new option kind means a
 * new editor there - keep the set small and boring.
 */
export type LintRuleOptionSpec =
    | { kind: "number"; default: number; min?: number; max?: number }
    | { kind: "enum"; default: string; values: readonly string[] };

/** Resolved option values handed to `run` - defaults merged with the project's overrides. */
export type LintRuleOptions = Record<string, string | number>;

export type LintRuleMeta = {
    id: RegisteredLintRuleId;
    category: LintCategory;
    defaultSeverity: LintRuleSeverity;
    /** i18n: lint.rule.<slug>.title / .description */
    slug: string;
    options?: Record<string, LintRuleOptionSpec>;
};

export type LintRule = LintRuleMeta & {
    run(ctx: LintContext, options: LintRuleOptions): LintFinding[] | Promise<LintFinding[]>;
};

/**
 * The params a finding's message is rendered with, {@link LintFinding.messageParamKeys} resolved in
 * the caller's locale. The one way every surface renders a finding, so none of them can print a
 * catalogue key where a word belongs.
 */
export function resolveLintMessageParams(
    finding: Pick<LintFinding, "messageParams" | "messageParamKeys" | "messageParamCounts">,
    translate: (key: TranslationKey) => string,
    translatePlural: (base: PluralKey, count: number, params?: Record<string, string | number>) => string,
): Record<string, string | number> | undefined {
    if (!finding.messageParamKeys && !finding.messageParamCounts) {
        return finding.messageParams;
    }
    const params: Record<string, string | number> = { ...finding.messageParams };
    for (const [name, key] of Object.entries(finding.messageParamKeys ?? {})) {
        params[name] = typeof key === "string"
            ? translate(key)
            : key.map(entry => translate(entry)).join(translate("lint.message.listSeparator"));
    }
    for (const [name, { key, count }] of Object.entries(finding.messageParamCounts ?? {})) {
        params[name] = translatePlural(key, count, finding.messageParams);
    }
    return params;
}

/**
 * `assets/unused` -> `assetsUnused`, `story/goto-missing` -> `storyGotoMissing`.
 *
 * The slug is written out literally on every rule (it is what the i18n keys are named after, and a
 * grep for `assetsUnused` should find both the rule and its strings), and the registry test asserts
 * each literal equals what this derives - so the two can never drift.
 */
export function deriveLintRuleSlug(id: LintRuleId): string {
    const words = id.split(/[/-]/).filter(Boolean);
    return words
        .map((word, index) => (index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)))
        .join("");
}
