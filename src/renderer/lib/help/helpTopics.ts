import type { TranslationKey } from "@shared/i18n";
import { en } from "@shared/i18n/catalog/en";

/**
 * The help topic registry - the one list both windows read.
 *
 * A topic is an id plus the section it files under; its words live in the `help` i18n namespace
 * under `help.topics.<id>`, so a topic cannot exist half-translated (the parity test catches the
 * other half). Everything else here is a cross-reference: `shortcuts` are keybinding *catalog* ids
 * resolved against the user's current bindings at render time, and `related` are other topic ids.
 *
 * Adding one is three steps, listed in `docs/help-system.md` §7. Nothing here is generated: a
 * surface with no topic simply has no help, which is the honest state and not a placeholder.
 */

export const HELP_SECTIONS = [
    "start",
    "story",
    "content",
    "interface",
    "quality",
    "version",
    "ship",
    // One topic per project check rule, last: they are what a finding's `?` opens, and the browser
    // lists them for reading ahead rather than as a place to start.
    "checks",
] as const;

export type HelpSectionId = (typeof HELP_SECTIONS)[number];

/**
 * Every topic id, in the order the browser lists them within their section.
 *
 * Ids are camelCase and match their catalog key exactly - `helpTopics.test.ts` asserts it, so a
 * typo is a failing test rather than a topic that renders its own key.
 */
export const HELP_TOPIC_IDS = [
    "gettingHelp",
    "workspaceLayout",
    "newProject",
    "runModes",
    "keyboard",
    "search",
    "undo",
    "studioSettings",
    "agents",
    "storyScene",
    "storyCommands",
    "customStoryCommands",
    "storyVariables",
    "renameRefactor",
    "storyExpressions",
    "storyFlow",
    "storyScript",
    "storyPaste",
    "storyManuscript",
    "sceneSnapshot",
    "sceneHistory",
    "storyMotion",
    "stageTimeline",
    "stagePlacement",
    "dictionary",
    "storyComments",
    "storyInlineExpression",
    "dictionaryMarks",
    "assets",
    "assetSources",
    "assetSets",
    "assetSetAxes",
    "mediaConversion",
    "characters",
    "appearances",
    "characterBehaviours",
    "puppetRuntimes",
    "audio",
    "audioClips",
    "videoClips",
    "voice",
    "localization",
    "brand",
    "uiSurfaces",
    "pageOverview",
    "inputActions",
    "inputActionBindings",
    "inputActionAnswering",
    "inputActionsInBlueprints",
    "focusNavigation",
    "focusNavigationSettings",
    "pageMusic",
    "uiComponents",
    "designImport",
    "blueprints",
    "scripts",
    "uiBindings",
    "networkNodes",
    "spellcheck",
    "lint",
    "tests",
    "projectCleanup",
    "dashboard",
    "recovery",
    "versionControl",
    "versionChanges",
    "versionViewing",
    "versionRestore",
    "versionConflicts",
    "versionServer",
    "teamProject",
    "freeze",
    "build",
    "playerExport",
    "saveLocation",
    "olderSaves",
    "saveSameStory",
    "saveStoryChanged",
    "patches",
    "buildVariant",
    "appTags",
    "variantContent",
    "icons",
    "signing",
    "assetProtection",
    "networkAllowlist",
    "assetCompression",
    "screenEffects",
    "plugins",
] as const;

/** A topic written in the `help` namespace and listed above. */
export type StaticHelpTopicId = (typeof HELP_TOPIC_IDS)[number];

/**
 * The topic about one project check rule: `lintRule.<slug>`, the slug the rule's strings are filed
 * under (`lint.rule.<slug>`).
 *
 * Not listed by hand, unlike every other topic: there is one per rule, the rule list is closed and
 * tested elsewhere, and a second hand-kept list of seventy-odd ids would be the one that falls
 * behind. A rule's topic exists when its catalogue entry carries `help`, and the lint registry test
 * fails for a rule whose entry does not.
 */
export type LintRuleHelpTopicId = `lintRule.${string}`;

export type HelpTopicId = StaticHelpTopicId | LintRuleHelpTopicId;

export interface HelpTopic {
    id: HelpTopicId;
    section: HelpSectionId;
    /**
     * Keybinding catalog ids to show as chord rows under the body, or fixed-input catalog ids for a
     * mouse gesture or a key that cannot be rebound. Rendered through the keybinding service, so a
     * rebound chord shows rebound here too; an id with no catalog entry is a test failure rather
     * than a blank row.
     */
    shortcuts?: readonly string[];
    related?: readonly HelpTopicId[];
    /** An http(s) page carrying the version that would not fit the eight-line budget. */
    learnMore?: string;
    /**
     * The topic has a short recording of the thing it describes, shown above the body. There is one
     * per recorded interface language, `src/renderer/public/help/<en|zh>/<id>.webp` (an animated
     * WebP, served from `app://public`), and `helpTopics.test.ts` fails both for a flag missing a
     * file and for a file with no flag.
     */
    clip?: true;
}

/** The interface languages the recordings were made in; every other language shows the English one. */
export const HELP_CLIP_LOCALES = ["en", "zh"] as const;

/** Where a topic's recording is served from, relative to the window. */
export function helpClipUrl(id: HelpTopicId, locale: string): string {
    const folder = HELP_CLIP_LOCALES.find(code => code === locale) ?? "en";
    return `/help/${folder}/${id}.webp`;
}

const DOCS_URL = "https://www.narraleaf.com/docs/studio";

export const HELP_TOPICS: readonly HelpTopic[] = [
    // --- Getting around -------------------------------------------------------
    // First in the list, which makes it the topic the browser opens on and the one `F1` lands on
    // when nothing under the pointer has a topic of its own.
    {
        id: "gettingHelp",
        section: "start",
        clip: true,
        shortcuts: ["workspace-context-help", "workspace-command-palette"],
        related: ["workspaceLayout", "keyboard", "search"],
    },
    {
        id: "workspaceLayout",
        section: "start",
        clip: true,
        shortcuts: ["editor-split-right", "editor-split-down", "workspace.split.reset", "workspace-editor-quick-switch-next"],
        related: ["keyboard", "search", "undo"],
    },
    {
        id: "newProject",
        section: "start",
        related: ["workspaceLayout", "versionServer"],
    },
    {
        id: "runModes",
        section: "start",
        clip: true,
        shortcuts: ["run:dev-mode", "run:preview", "run:stop"],
        related: ["tests", "build", "freeze", "sceneSnapshot"],
    },
    {
        id: "keyboard",
        section: "start",
        clip: true,
        shortcuts: ["workspace-keybinding-cheatsheet", "workspace-command-palette"],
        related: ["workspaceLayout", "studioSettings"],
    },
    {
        id: "search",
        section: "start",
        clip: true,
        shortcuts: ["workspace-command-palette", "workspace-quick-open", "story.find", "search.undo", "search.redo"],
        related: ["storyScene"],
    },
    {
        id: "undo",
        section: "start",
        clip: true,
        shortcuts: ["workspace.undo", "workspace.redo", "workspace-reopen-closed-tab"],
        related: ["workspaceLayout", "versionControl"],
    },
    {
        id: "studioSettings",
        section: "start",
        clip: true,
        related: ["keyboard", "plugins", "agents"],
    },
    {
        id: "agents",
        section: "start",
        related: ["studioSettings", "undo", "runModes"],
    },

    // --- Story ----------------------------------------------------------------
    {
        id: "storyScene",
        section: "story",
        clip: true,
        shortcuts: [
            "story.edit-active",
            "story.edit-line",
            "story.edit.enter",
            "story.insert-blank-after-selection",
            "story.row.range-select",
            "story.duplicate",
            "story.move-row-down",
        ],
        related: ["storyCommands", "storyVariables", "storyFlow"],
    },
    {
        id: "storyCommands",
        section: "story",
        clip: true,
        related: ["storyScene", "storyVariables", "storyExpressions", "customStoryCommands"],
    },
    {
        id: "customStoryCommands",
        section: "story",
        related: ["storyCommands", "characterBehaviours", "lint"],
    },
    {
        id: "storyVariables",
        section: "story",
        clip: true,
        related: ["storyCommands", "storyExpressions", "sceneSnapshot", "renameRefactor"],
    },
    {
        id: "renameRefactor",
        section: "story",
        related: ["storyVariables", "storyExpressions", "undo"],
    },
    {
        id: "storyExpressions",
        section: "story",
        related: ["storyVariables", "storyCommands"],
    },
    {
        id: "storyFlow",
        section: "story",
        clip: true,
        related: ["storyScene", "lint"],
    },
    {
        id: "storyScript",
        section: "story",
        related: ["storyScene", "storyPaste", "localization"],
    },
    // The paste wizard's own topic. It asks a different question from the export and import above -
    // who is speaking in text that came from elsewhere - and it is what F1 answers inside it.
    {
        id: "storyPaste",
        section: "story",
        shortcuts: ["story.paste-plain"],
        related: ["storyScene", "characters", "storyScript"],
    },
    // Script documents: Word, Fountain and spreadsheet scripts in, a readable PDF or Word script out.
    {
        id: "storyManuscript",
        section: "story",
        related: ["storyPaste", "storyScript", "voice"],
    },
    {
        id: "sceneSnapshot",
        section: "story",
        clip: true,
        related: ["storyVariables", "runModes"],
    },
    {
        id: "sceneHistory",
        section: "story",
        related: ["storyScene", "studioSettings"],
    },
    {
        id: "dictionary",
        section: "story",
        clip: true,
        related: ["dictionaryMarks", "spellcheck", "storyScene"],
    },
    {
        id: "storyComments",
        section: "story",
        related: ["storyScene", "versionControl"],
    },
    // The expression change a dialogue line carries inline, and its cross-fade - F1 inside its settings.
    {
        id: "storyInlineExpression",
        section: "story",
        related: ["storyScene", "characters", "appearances"],
    },
    {
        id: "dictionaryMarks",
        section: "story",
        related: ["dictionary", "spellcheck", "lint"],
    },
    {
        id: "storyMotion",
        section: "story",
        clip: true,
        shortcuts: [
            "story-motion.play-pause",
            "story-motion.prev-keyframe",
            "story-motion.next-keyframe",
            "story-motion.insert-keyframe",
            "story-motion.box-select",
            "story-motion.delete",
            "story-motion.no-snap",
        ],
        related: ["storyCommands", "characters"],
    },
    {
        id: "stageTimeline",
        section: "story",
        clip: true,
        related: ["storyScene", "voice", "storyMotion"],
    },
    {
        id: "stagePlacement",
        section: "story",
        related: ["storyScene", "storyMotion", "undo"],
    },

    // --- Content --------------------------------------------------------------
    {
        id: "assets",
        section: "content",
        clip: true,
        shortcuts: ["assets.rename", "assets.copy", "assets.paste", "assets.range-select", "assets.up"],
        related: ["assetSources", "assetSets", "characters", "audio", "lint"],
    },
    {
        id: "assetSources",
        section: "content",
        related: ["assets", "mediaConversion", "versionChanges"],
    },
    {
        id: "assetSets",
        section: "content",
        related: ["assetSetAxes", "assets", "localization"],
    },
    {
        id: "assetSetAxes",
        section: "content",
        related: ["assetSets", "appTags", "variantContent"],
    },
    {
        id: "mediaConversion",
        section: "content",
        related: ["assets", "assetCompression"],
    },
    {
        id: "characters",
        section: "content",
        clip: true,
        related: ["appearances", "assets", "storyScene"],
    },
    {
        id: "characterBehaviours",
        section: "content",
        related: ["characters", "storyCommands", "lint"],
    },
    {
        id: "appearances",
        section: "content",
        related: ["characters", "puppetRuntimes", "assets"],
    },
    {
        id: "puppetRuntimes",
        section: "content",
        related: ["appearances", "assets"],
    },
    {
        id: "audio",
        section: "content",
        related: ["assets", "audioClips"],
    },
    {
        id: "audioClips",
        section: "content",
        clip: true,
        shortcuts: [
            "assets.audio.play-pause",
            "assets.audio.audition-seam",
            "assets.audio.mark-in",
            "assets.audio.mark-loop",
            "assets.audio.mark-out",
            "assets.audio.clear-markers",
            "assets.audio.zoom-time",
        ],
        related: ["audio", "assets"],
    },
    {
        id: "videoClips",
        section: "content",
        shortcuts: [
            "assets.video.play-pause",
            "assets.video.previous-frame",
            "assets.video.next-frame",
            "assets.video.loop",
            "assets.video.audition-seam",
            "assets.video.zoom",
        ],
        related: ["assets", "audioClips"],
    },
    {
        id: "voice",
        section: "content",
        related: ["localization", "audio", "characters"],
    },
    {
        id: "localization",
        section: "content",
        clip: true,
        related: ["storyScene", "voice", "build"],
    },

    // --- Game interface -------------------------------------------------------
    // Brand leads the section: the palette is what every surface below it is painted from, and a
    // reader who meets "point this at a project color" on a widget arrives here for the answer.
    {
        id: "brand",
        section: "interface",
        clip: true,
        related: ["uiSurfaces", "uiComponents", "lint"],
    },
    {
        id: "uiSurfaces",
        section: "interface",
        clip: true,
        shortcuts: ["ui-editor.pan", "ui-editor.zoom", "ui-editor.select-inside", "ui-editor.edit-text", "ui-editor.suspend-snap", "ui-editor.snap-to-grid"],
        related: ["uiComponents", "blueprints", "inputActions", "focusNavigation"],
    },
    {
        id: "pageOverview",
        section: "interface",
        related: ["uiSurfaces", "blueprints", "undo"],
    },
    // Four topics rather than one card. The feature has four separate things an author has to know
    // and no way to show a heading inside a topic, so each is its own and they carry each other.
    {
        id: "inputActions",
        section: "interface",
        related: ["inputActionBindings", "inputActionAnswering", "inputActionsInBlueprints", "focusNavigation"],
    },
    {
        id: "inputActionBindings",
        section: "interface",
        related: ["inputActions", "inputActionAnswering", "focusNavigation"],
    },
    {
        id: "inputActionAnswering",
        section: "interface",
        related: ["inputActions", "inputActionBindings", "uiSurfaces", "focusNavigation"],
    },
    {
        id: "inputActionsInBlueprints",
        section: "interface",
        related: ["inputActions", "blueprints", "uiBindings"],
    },
    // Two topics, split where the author meets them: the slots and what the player sees, behind the
    // `?` on the Input Actions panel's Focus navigation block; and the Navigation sections of the
    // properties panel, behind the `?` on both of them, for a page and for an element alike.
    {
        id: "focusNavigation",
        section: "interface",
        related: ["focusNavigationSettings", "inputActions", "inputActionBindings", "inputActionAnswering", "uiSurfaces"],
    },
    {
        id: "focusNavigationSettings",
        section: "interface",
        related: ["focusNavigation", "uiSurfaces"],
    },
    {
        id: "pageMusic",
        section: "interface",
        related: ["uiSurfaces", "blueprints"],
    },
    {
        id: "uiComponents",
        section: "interface",
        clip: true,
        shortcuts: ["ui-editor.group", "ui-editor.dup"],
        related: ["uiSurfaces", "uiBindings"],
    },
    {
        id: "designImport",
        section: "interface",
        related: ["uiSurfaces", "uiComponents", "brand"],
    },
    {
        id: "blueprints",
        section: "interface",
        clip: true,
        shortcuts: [
            "blueprint.add-node",
            "blueprint.add-connected-node",
            "blueprint.delete-wire",
            "blueprint.pan",
            "blueprint.copy",
            "blueprint.paste",
            "blueprint.copy-as-text",
            "blueprint.undo",
        ],
        related: ["scripts", "uiBindings", "uiSurfaces", "storyVariables"],
        // The per-node reference: every node's pins and flags, one page per palette category. Far
        // too long for a topic, so the blueprint editor's F1 reaches it through this link.
        learnMore: `${DOCS_URL}/blueprint/nodes`,
    },
    {
        id: "scripts",
        section: "interface",
        related: ["blueprints", "uiSurfaces", "storyVariables"],
    },
    {
        id: "uiBindings",
        section: "interface",
        related: ["blueprints", "uiSurfaces", "storyVariables"],
    },
    {
        id: "networkNodes",
        section: "interface",
        related: ["blueprints", "networkAllowlist", "assetProtection", "lint"],
    },

    // --- Checks ---------------------------------------------------------------
    {
        id: "spellcheck",
        section: "quality",
        related: ["dictionary", "dictionaryMarks", "studioSettings"],
    },
    {
        id: "lint",
        section: "quality",
        clip: true,
        related: ["tests", "build"],
    },
    {
        id: "tests",
        section: "quality",
        related: ["lint", "runModes", "build"],
    },
    // The Run menu's clean-up dialog: which tasks touch what, and which of them undo.
    {
        id: "projectCleanup",
        section: "quality",
        related: ["blueprints", "storyComments", "localization", "lint"],
    },
    {
        id: "dashboard",
        section: "quality",
        clip: true,
        related: ["storyScene", "localization"],
    },
    {
        id: "recovery",
        section: "quality",
        related: ["versionRestore", "freeze", "lint"],
    },

    // --- Versions -------------------------------------------------------------
    {
        id: "versionControl",
        section: "version",
        clip: true,
        related: ["versionChanges", "versionViewing", "versionRestore", "versionServer", "teamProject"],
    },
    {
        id: "versionChanges",
        section: "version",
        related: ["versionControl", "versionConflicts"],
    },
    {
        id: "versionViewing",
        section: "version",
        related: ["versionControl", "versionRestore", "freeze"],
    },
    {
        id: "versionRestore",
        section: "version",
        related: ["versionControl", "versionViewing"],
    },
    {
        id: "versionConflicts",
        section: "version",
        related: ["versionServer", "versionChanges", "freeze", "teamProject"],
    },
    {
        id: "versionServer",
        section: "version",
        related: ["versionControl", "versionConflicts", "newProject", "teamProject"],
    },
    {
        id: "teamProject",
        section: "version",
        related: ["versionServer", "versionControl", "newProject"],
    },
    {
        id: "freeze",
        section: "version",
        related: ["versionViewing", "runModes"],
    },

    // --- Shipping -------------------------------------------------------------
    {
        id: "build",
        section: "ship",
        clip: true,
        related: ["patches", "icons", "signing", "assetProtection"],
        learnMore: DOCS_URL,
    },
    // The build target that is not an installer: a multi-game launcher reads one package, so its
    // identity, tile art and start behaviour are answered here rather than in the platform rows.
    {
        id: "playerExport",
        section: "ship",
        related: ["build", "icons", "saveLocation"],
    },
    // Where those saves are in the first place. Its own topic rather than a note under the two
    // below: it is answered once per project and the answer is what a player has to be able to find
    // again, while those decide what a build does with what it finds.
    {
        id: "saveLocation",
        section: "ship",
        related: ["olderSaves", "patches"],
    },
    // What a build does with the saves players already have. Three topics rather than one, because
    // the parent answers which of the three cases an author is looking at and the two children
    // answer what each setting produces - a single topic would need a heading between them.
    {
        id: "olderSaves",
        section: "ship",
        related: ["saveSameStory", "saveStoryChanged", "patches"],
    },
    {
        id: "saveSameStory",
        section: "ship",
        related: ["olderSaves", "saveStoryChanged"],
    },
    {
        id: "saveStoryChanged",
        section: "ship",
        related: ["olderSaves", "saveSameStory", "patches"],
    },
    // The other thing an author ships, and the reason it is a topic of its own rather than a note
    // under `build`: a patch reaches a game that is already installed, so what it can carry and
    // what it cannot is a different question from how a build is made.
    {
        id: "patches",
        section: "ship",
        related: ["build", "appTags", "assetProtection", "lint"],
        learnMore: DOCS_URL,
    },
    // The build dialog's first page. Separate from `appTags`, which answers what a variant is and
    // how one is edited: this one answers what picking it here does to the build.
    {
        id: "buildVariant",
        section: "ship",
        related: ["appTags", "variantContent", "build"],
    },
    {
        id: "appTags",
        section: "ship",
        related: ["build", "buildVariant", "variantContent", "lint"],
    },
    // The content half of a variant: which rows and scenes a build of it carries. Separate from
    // `appTags`, which answers what a variant states about the application itself.
    {
        id: "variantContent",
        section: "ship",
        related: ["appTags", "buildVariant", "storyExpressions", "lint"],
    },
    {
        id: "icons",
        section: "ship",
        related: ["build", "assets"],
    },
    {
        id: "signing",
        section: "ship",
        related: ["build", "assetProtection"],
        learnMore: DOCS_URL,
    },
    {
        id: "assetProtection",
        section: "ship",
        related: ["build", "assetCompression", "plugins", "networkNodes"],
    },
    {
        id: "networkAllowlist",
        section: "ship",
        related: ["networkNodes", "assetProtection", "plugins", "lint"],
    },
    {
        id: "assetCompression",
        section: "ship",
        related: ["build", "assets"],
    },
    // Filed with shipping rather than with the story commands it is set for: what an author decides
    // here is what the package carries and what a build spends making it, which is the question the
    // topic above answers for images.
    {
        id: "screenEffects",
        section: "ship",
        related: ["build", "assetCompression", "storyCommands"],
    },
    {
        id: "plugins",
        section: "ship",
        clip: true,
        related: ["uiSurfaces", "storyCommands", "studioSettings"],
        learnMore: DOCS_URL,
    },
];

const LINT_RULE_TOPIC_PREFIX = "lintRule.";

/** The topic id for the rule whose strings are filed under `lint.rule.<slug>`. */
export function lintRuleHelpTopicId(slug: string): LintRuleHelpTopicId {
    return `${LINT_RULE_TOPIC_PREFIX}${slug}`;
}

/**
 * The rule topics, in the order the lint catalogue lists the rules - which is category order, so the
 * browser reads assets, then stories, then blueprints, as the settings page does.
 *
 * Read from the English catalogue because it is the source every other language is checked against.
 */
export const LINT_RULE_HELP_TOPICS: readonly HelpTopic[] = Object.entries(en.lint.rule as Record<string, object>)
    .filter(([, strings]) => typeof (strings as { help?: unknown }).help === "string")
    .map(([slug]) => ({ id: lintRuleHelpTopicId(slug), section: "checks" as const, related: ["lint"] as const }));

/** Every topic the browser lists: the written ones, then one per check rule. */
export const ALL_HELP_TOPICS: readonly HelpTopic[] = [...HELP_TOPICS, ...LINT_RULE_HELP_TOPICS];

const TOPICS_BY_ID = new Map<string, HelpTopic>(ALL_HELP_TOPICS.map(topic => [topic.id, topic]));

export function getHelpTopic(id: string | null | undefined): HelpTopic | undefined {
    return id ? TOPICS_BY_ID.get(id) : undefined;
}

export function isHelpTopicId(id: string): id is HelpTopicId {
    return TOPICS_BY_ID.has(id);
}

/** The slug a rule topic is about, or null for a written topic. */
function lintRuleSlugOf(id: HelpTopicId): string | null {
    return id.startsWith(LINT_RULE_TOPIC_PREFIX) ? id.slice(LINT_RULE_TOPIC_PREFIX.length) : null;
}

/** A rule topic is titled with the rule's own name, the one every finding and the settings row show. */
export function helpTitleKey(id: HelpTopicId): TranslationKey {
    const slug = lintRuleSlugOf(id);
    return (slug ? `lint.rule.${slug}.title` : `help.topics.${id}.title`) as TranslationKey;
}

export function helpBodyKey(id: HelpTopicId): TranslationKey {
    const slug = lintRuleSlugOf(id);
    return (slug ? `lint.rule.${slug}.help` : `help.topics.${id}.body`) as TranslationKey;
}

export function helpSectionKey(section: HelpSectionId): TranslationKey {
    return `help.sections.${section}` as TranslationKey;
}

/** The registry grouped for the browser's left column; sections with no topics are dropped. */
export function helpTopicsBySection(): Array<{ section: HelpSectionId; topics: HelpTopic[] }> {
    return HELP_SECTIONS.map(section => ({
        section,
        topics: ALL_HELP_TOPICS.filter(topic => topic.section === section),
    })).filter(group => group.topics.length > 0);
}

/**
 * Free-text filter over title and body.
 *
 * Body is searched as well as title because an author looks for the word they met in the interface
 * ("checkpoint", "CSV"), which is rarely the word a topic is titled with. Matching is plain
 * substring on the resolved strings, so it works in whichever language the interface is in.
 */
export function filterHelpTopics(
    topics: readonly HelpTopic[],
    rawQuery: string,
    translate: (key: TranslationKey) => string,
): HelpTopic[] {
    const query = rawQuery.trim().toLowerCase();
    if (!query) {
        return [...topics];
    }
    return topics.filter(topic => {
        const haystack = `${translate(helpTitleKey(topic.id))}\n${translate(helpBodyKey(topic.id))}`;
        return haystack.toLowerCase().includes(query);
    });
}
