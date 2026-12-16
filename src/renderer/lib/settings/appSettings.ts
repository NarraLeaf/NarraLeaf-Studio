import { AppSettingDefinition, SettingCategory, SettingScope } from "@/lib/settings/models";
import { MENU_BAR_MODE_DEFAULT, MENU_BAR_MODE_KEY, MENU_BAR_MODES } from "@/lib/settings/menuBarOptions";
import { TEAM_AVATAR_VISIBLE_DEFAULT, TEAM_AVATAR_VISIBLE_KEY, TEAM_LATENCY_VISIBLE_DEFAULT, TEAM_LATENCY_VISIBLE_KEY } from "@/lib/settings/teamAvatarOptions";
import { SettingValueType } from "@/lib/settings/types";
import {
    EDITOR_FONT_FAMILY_DEFAULT,
    EDITOR_FONT_FAMILY_PRESETS,
    EDITOR_FONT_PRESET_STACKS,
    EDITOR_FONT_SIZE_DEFAULT,
    EDITOR_FONT_SIZE_MAX,
    EDITOR_FONT_SIZE_MIN,
} from "@/lib/settings/editorFontOptions";
import {
    UI_FONT_FAMILY_DEFAULT,
    UI_FONT_FAMILY_KEY,
    UI_FONT_FAMILY_PRESETS,
    UI_FONT_PRESET_STACKS,
} from "@/lib/settings/uiFontOptions";
import {
    MAX_ACTIVE_EDITORS_DEFAULT,
    MAX_ACTIVE_EDITORS_MAX,
    MAX_ACTIVE_EDITORS_MIN,
} from "@/lib/settings/editorLayoutOptions";
import { SLASH_AT_ALIAS_KEY, slashAtAliasDefault } from "@/lib/settings/slashAliasOptions";
import { LOCALIZED_COMMANDS_DEFAULT, LOCALIZED_COMMANDS_KEY } from "@/lib/settings/commandLanguageOptions";
import { HIDE_PARAM_NAMES_DEFAULT, HIDE_PARAM_NAMES_KEY } from "@/lib/settings/commandParamNameOptions";
import {
    STORY_ROW_HIGHLIGHT_DEFAULT,
    STORY_ROW_HIGHLIGHT_KEY,
    STORY_ROW_HIGHLIGHT_OPTIONS,
} from "@/lib/settings/storyRowHighlightOptions";
import {
    GROUP_SUBMENUS_DEFAULT,
    GROUP_SUBMENUS_KEY,
    CHARACTER_LIST_GROUPING_DEFAULT,
    CHARACTER_LIST_GROUPING_KEY,
    CHARACTER_LIST_GROUPING_OPTIONS,
} from "@/lib/settings/characterListOptions";
import {
    TEAM_PROJECTS_PLACEMENT_DEFAULT,
    TEAM_PROJECTS_PLACEMENT_KEY,
    TEAM_PROJECTS_PLACEMENT_OPTIONS,
} from "@/lib/settings/teamProjectsPlacement";
import {
    SPELLCHECK_FOLLOW_PROJECT,
    SPELLCHECK_LANGUAGE_DEFAULT,
    SPELLCHECK_LANGUAGE_KEY,
    SPELLCHECK_OFF,
} from "@shared/types/spellcheck";
import {
    DETACHED_EDITOR_ON_CLOSE_DEFAULT,
    DETACHED_EDITOR_ON_CLOSE_KEY,
    DETACHED_EDITOR_ON_CLOSE_OPTIONS,
} from "@/lib/settings/detachedEditorCloseOptions";
import {
    ACCENT_COLOR_DEFAULT,
    ACCENT_PRESETS,
    ACCENT_SWATCHES,
} from "@shared/constants/accent";
import {
    ZOOM_PERCENT_DEFAULT,
    ZOOM_PERCENT_MAX,
    ZOOM_PERCENT_MIN,
} from "@shared/constants/zoom";
import {
    CONFIRM_QUIT_DEFAULT,
    CONFIRM_QUIT_KEY,
    QUIT_CHECKPOINT_TIMEOUT_DEFAULT_SECONDS,
    QUIT_CHECKPOINT_TIMEOUT_KEY,
    QUIT_CHECKPOINT_TIMEOUT_MAX_SECONDS,
    QUIT_CHECKPOINT_TIMEOUT_MIN_SECONDS,
    QUIT_CHECKPOINT_TIMEOUT_STEP_SECONDS,
} from "@shared/constants/quit";
import { isLinuxPlatform, isMacPlatform, isWindowsPlatform } from "@/lib/app/platform";
import { LOCALE_META, SUPPORTED_LOCALES } from "@shared/i18n";
import { deviceDefaultLocale } from "@/lib/i18n/deviceLocale";
import { clearAllProjectStats } from "@/lib/stats/clearAllProjectStats";
import { resetAllPreferences, resetWorkspaceLayout } from "@/lib/settings/resetSettings";
import { DASHBOARD_OPEN_DEFAULT_KEY } from "@shared/constants/dashboard";
import { SERVERS_PANEL_SETTING_KEY } from "@shared/constants/servers";
import {
    UPDATE_AUTO_CHECK_KEY,
    UPDATE_AUTO_DOWNLOAD_KEY,
    UPDATE_PANEL_SETTING_KEY,
    UPDATE_SOURCE_KEY,
    UPDATE_SOURCE_PREFERENCES,
} from "@shared/constants/update";
import { KEYBINDING_OVERRIDES_SETTINGS_KEY } from "@/lib/workspace/services/ui/KeybindingService";
import { DOWNLOAD_REWRITES_KEY, USE_SYSTEM_PROXY_KEY } from "@shared/types/downloadSource";
import { AGENT_FOLLOW_DEFAULT, AGENT_FOLLOW_KEY } from "@shared/agent/follow";
import { OFFICIAL_SOURCE_VALUE } from "@/lib/settings/sourceSelection";
import { readStoreSourcePreference, STORE_SOURCE_KEY, STORE_SOURCE_PREFERENCES } from "@shared/constants/storeSource";
import {
    MIRROR_ELECTRON_BUILDER_BINARIES_URL,
    MIRROR_ELECTRON_URL,
    MIRROR_ZIG_URL,
} from "@shared/constants/buildMirrors";
import {
    EDITOR_LINE_NUMBERS_DEFAULT,
    EDITOR_LINE_NUMBERS_KEY,
    EDITOR_SOFT_WRAP_DEFAULT,
    EDITOR_SOFT_WRAP_KEY,
} from "@/lib/settings/textEditorOptions";
import {
    RECENT_PROJECTS_LIMIT_DEFAULT,
    RECENT_PROJECTS_LIMIT_MAX,
    RECENT_PROJECTS_LIMIT_MIN,
} from "@shared/constants/recentProjects";
import { DEVELOPER_MODE_DEFAULT, DEVELOPER_MODE_KEY } from "@/lib/developer";
import {
    SCREEN_EFFECT_QUALITY_DEFAULT,
    SCREEN_EFFECT_QUALITY_KEY,
    SCREEN_EFFECT_THREAD_CHOICES,
    SCREEN_EFFECT_THREADS_DEFAULT,
    SCREEN_EFFECT_THREADS_KEY,
} from "@shared/constants/screenEffects";
import { WEATHER_BAKE_QUALITIES } from "@shared/weather/model";
import {
    TOOLTIP_DELAY_DEFAULT_MS,
    TOOLTIP_DELAY_KEY,
    TOOLTIP_DELAY_MAX_MS,
    TOOLTIP_DELAY_MIN_MS,
    TOOLTIP_DELAY_STEP_MS,
} from "@/lib/settings/tooltipOptions";
import {
    WINDOW_ICON_DEFAULT,
    WINDOW_ICON_IDS,
    WINDOW_ICON_KEY,
    resolveWindowIcon,
    windowIconUrl,
} from "@shared/constants/windowIcon";

/**
 * Category metadata used by the shared settings UI.
 */
export const AppSettingCategories: SettingCategory[] = [
    {
        key: "general",
        label: "General",
        labelKey: "settings.categories.general.label",
        description: "Application defaults, language, and notifications.",
        descriptionKey: "settings.categories.general.description",
        order: 0,
    },
    {
        key: "appearance",
        label: "Appearance",
        labelKey: "settings.categories.appearance.label",
        description: "Interface theme, accent colors, and motion preferences.",
        descriptionKey: "settings.categories.appearance.description",
        order: 1,
    },
    {
        key: "editor",
        label: "Editor",
        labelKey: "settings.categories.editor.label",
        description: "Font rendering, lines, wrapping and layout defaults.",
        descriptionKey: "settings.categories.editor.description",
        order: 2,
    },
    {
        key: "workspace",
        label: "Workspace",
        labelKey: "settings.categories.workspace.label",
        description: "Startup behavior, workspace history, and auto-save helpers.",
        descriptionKey: "settings.categories.workspace.description",
        order: 3,
    },
    {
        // Its own category rather than a row filed under Workspace, and the reason is what the
        // settings here have in common: every one of them trades the author's time against this
        // machine, and none of them changes what a project contains or what a player receives.
        // An author looking for "why is this slow" has one place to look, and an author who never
        // looks is never asked a question about threads.
        key: "performance",
        label: "Performance",
        labelKey: "settings.categories.performance.label",
        description: "How much of this machine Studio spends, and how long you wait for it.",
        descriptionKey: "settings.categories.performance.description",
        order: 4,
    },
    {
        // Its own category rather than a panel filed under Editor: shortcuts reach every surface in
        // Studio, not just the editors, and nobody looking for them thought to open Editor first.
        key: "shortcuts",
        label: "Shortcuts",
        labelKey: "settings.categories.shortcuts.label",
        description: "Keys bound to each command throughout Studio.",
        descriptionKey: "settings.categories.shortcuts.description",
        order: 5,
    },
    {
        // Was "Sync", whose description promised a backup cadence that was never implemented; the
        // keys behind that promise are gone (RETIRED_GLOBAL_STATE_KEYS) and what is left here is
        // version control, so the category now says so.
        key: "versionControl",
        label: "Version control",
        labelKey: "settings.categories.versionControl.label",
        description: "Checkpoints and the identity recorded on them.",
        descriptionKey: "settings.categories.versionControl.description",
        order: 6,
    },
    {
        // Its own category rather than a panel under Version control: a server is signed in to
        // once and then serves every project pointed at it, so it outlives any of them. Filing
        // it under version control would say the opposite - that it is a property of a project.
        // Named after the product, in full: "Team" alone reads as an untranslated word. The key
        // stays `servers` because it is what the stored category id has always been.
        key: "servers",
        label: "NarraLeaf Team",
        labelKey: "settings.categories.servers.label",
        description: "NarraLeaf Team servers this installation is signed in to, and the accounts it uses.",
        descriptionKey: "settings.categories.servers.description",
        order: 7,
    },
    {
        // Absorbed the former "Plugins" and "Advanced" categories, which between them held four
        // mirror URLs kept apart by which feature happened to need them. Where Studio downloads
        // from is one question, so it is one place.
        key: "network",
        label: "Network",
        labelKey: "settings.categories.network.label",
        description: "Where Studio downloads plugins, templates and build tooling from.",
        descriptionKey: "settings.categories.network.description",
        order: 8,
    },
    {
        // The MCP endpoint an author's own AI agent connects to. Its own category rather than a
        // corner of Network: what it decides is who may change a project, not where Studio
        // downloads from.
        key: "agent",
        label: "Agent access",
        labelKey: "settings.categories.agent.label",
        description: "Let AI agents connect to Studio over MCP and work on the open project.",
        descriptionKey: "settings.categories.agent.description",
        order: 9,
    },
    {
        key: "data",
        label: "Data",
        labelKey: "settings.categories.data.label",
        description: "Cached files, resetting preferences, and moving them between machines.",
        descriptionKey: "settings.categories.data.description",
        order: 10,
    },
];

/**
 * The typed registry addresses are read only under the Custom store source. Under any other choice
 * their rows stay in place, closed, with the reason - an address typed there is kept, and the author
 * can see it is not the one in use.
 */
/**
 * The two Team rows (avatar, latency) only mean something once this machine is signed in to a Team
 * server: without an account there is nothing to show or to time.
 */
async function teamSignInAvailability(): Promise<{ enabled: boolean; reasonKey?: "settings.items.teamAvatarVisible.noServer" }> {
    const { getInterface } = await import("@/lib/app/bridge");
    const listed = await getInterface().vcs.listServers().catch(() => null);
    const signedIn = listed?.success === true && listed.data.servers.length > 0;
    return signedIn
        ? { enabled: true }
        : { enabled: false, reasonKey: "settings.items.teamAvatarVisible.noServer" };
}

async function customStoreSourceAvailability(): Promise<{ enabled: boolean; reasonKey?: "settings.items.storeSource.customOnly" }> {
    const { getInterface } = await import("@/lib/app/bridge");
    const result = await getInterface().app.state.getGlobalState(STORE_SOURCE_KEY);
    return readStoreSourcePreference(result.success ? result.data.value : undefined) === "custom"
        ? { enabled: true }
        : { enabled: false, reasonKey: "settings.items.storeSource.customOnly" };
}

/**
 * Implemented application-wide settings.
 *
 * Do not add placeholders here. A setting belongs in this list only after
 * production code reads the stored value and applies it to real behavior.
 */
export const AppSettings: AppSettingDefinition[] = [
    {
        // Read by the main process when a Dev Mode session asks for a screen effect it has no clip
        // for (`weather/screenEffectQuality`), and by the pre-baker beside it - both through the same
        // reader, because two answers would make the speculative bake a different task from the one
        // the author is waiting on.
        //
        // Dev Mode only, and the row says so rather than leaving it to be discovered: a preview and a
        // build always produce the final picture, because what they produce is what a player gets.
        // There is deliberately no option here that could change that.
        //
        // Names the wait, not the machinery. The author is choosing how long they sit watching a
        // progress cell, and the encoder that decides how long that is has no business appearing in
        // the row - the same rule the status bar's own label follows.
        key: SCREEN_EFFECT_QUALITY_KEY,
        category: "performance",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Screen effects in Dev Mode",
        labelKey: "settings.items.screenEffectQuality.label",
        description: "Draft is generated in about a third of the time. Previews and builds always use the final quality.",
        descriptionKey: "settings.items.screenEffectQuality.description",
        defaultValue: SCREEN_EFFECT_QUALITY_DEFAULT,
        // Derived from the shared list so a tier added there cannot be missing here.
        options: [...WEATHER_BAKE_QUALITIES],
        optionLabels: {
            draft: "Draft",
            final: "Final quality",
        },
        optionLabelKeys: {
            draft: "settings.items.screenEffectQuality.options.draft",
            final: "settings.items.screenEffectQuality.options.final",
        },
    },
    {
        // Read by the main process on its way into a bake (`weather/screenEffectQuality`), and
        // applied to every one of them - Dev Mode, preview and build alike. Unlike the row above it
        // is not a statement about the file: drawing frames on more threads cannot change a frame,
        // because each one is a pure function of its phase.
        //
        // Four stops and no more. Past four the curve flattens and then reverses - the drawing
        // starts taking the cores the encoder was using - so the options past the knee would be
        // options to make it slower, and an author cannot tell which side of the knee they are on.
        key: SCREEN_EFFECT_THREADS_KEY,
        category: "performance",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Threads for screen effects",
        labelKey: "settings.items.screenEffectThreads.label",
        description: "How many threads draw frames while the encoder runs. Automatic reads this machine.",
        descriptionKey: "settings.items.screenEffectThreads.description",
        defaultValue: SCREEN_EFFECT_THREADS_DEFAULT,
        // Derived from the shared list so a stop added there cannot be missing here.
        options: [...SCREEN_EFFECT_THREAD_CHOICES],
        optionLabels: {
            auto: "Automatic",
            "1": "1",
            "2": "2",
            "3": "3",
            "4": "4",
        },
        optionLabelKeys: {
            auto: "settings.items.screenEffectThreads.options.auto",
        },
    },
    {
        // Applied by the i18n runtime (`src/shared/i18n`): changing this writes the
        // `app.language` global-state key, which the main process broadcasts so every
        // window re-localizes live. Options are locale codes; the dropdown shows each
        // language's endonym via `optionLabels`.
        key: "app.language",
        category: "general",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Language",
        labelKey: "settings.items.language.label",
        description: "Display language for the Studio interface.",
        descriptionKey: "settings.items.language.description",
        // The device's language, not a fixed "en": this row has to show what an unset key
        // actually resolves to, and both the i18n bootstrap and the main process resolve it
        // through the same device-preference walk. See `lib/i18n/deviceLocale`.
        defaultValue: deviceDefaultLocale(),
        options: [...SUPPORTED_LOCALES],
        optionLabels: Object.fromEntries(
            SUPPORTED_LOCALES.map((code) => [code, LOCALE_META[code].nativeName]),
        ),
    },
    {
        // Read by `lib/developer`, whose store every context menu consults as it is assembled: with
        // this on, a menu grows a final section that copies the identifier of whatever was
        // right-clicked. Nothing else in Studio reads it - it is not a mode the app runs in, and in
        // particular it is not Dev Mode, which runs the game. Kept in General rather than behind an
        // "Advanced" category, because a preference nobody can find is one that gets asked for again.
        key: DEVELOPER_MODE_KEY,
        category: "general",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Developer options",
        labelKey: "settings.items.developerMode.label",
        description: "Right-click menus gain a section for copying the ID of what you clicked.",
        descriptionKey: "settings.items.developerMode.description",
        defaultValue: DEVELOPER_MODE_DEFAULT,
    },
    {
        // Applied by the main process (`ConfirmQuitManager`), which is the only place the keystroke
        // can be seen at all: ⌘Q reaches Studio as the App menu's key equivalent, and swallowing it
        // has to happen before the menu acts on it.
        //
        // macOS only, and hidden outright everywhere else. ⌘Q is a macOS keystroke; on Windows and
        // Linux there is no gesture for this row to govern, so a disabled row with "not available on
        // this operating system" under it was answering a question the author had no way to ask.
        // The key is still stored and still exported - see `getAllAppSettings` - so a settings file
        // that travels between machines keeps whatever the Mac chose.
        key: CONFIRM_QUIT_KEY,
        category: "general",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Confirm before quitting with ⌘Q",
        labelKey: "settings.items.confirmQuit.label",
        description: "⌘Q quits when it is pressed twice in a row. A single press does nothing.",
        descriptionKey: "settings.items.confirmQuit.description",
        defaultValue: CONFIRM_QUIT_DEFAULT,
        // Asked at render, never at module load: `isMacPlatform` reads the bootstrap's cached
        // platform info and answers `false` where no window has booted, which is also where this
        // module gets loaded by the settings export/import scope walker.
        visible: () => isMacPlatform(),
    },
    {
        // Read by the main process's UpdateManager at launch and at every periodic check. Off means
        // Studio never asks on its own; the Check button in the panel below and the tray's Check
        // for Updates row still work, so this turns off the *asking*, not the feature.
        key: UPDATE_AUTO_CHECK_KEY,
        category: "general",
        group: "update",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Check for updates automatically",
        labelKey: "update.setting.checkOnLaunch.label",
        description: "Asks for a newer version shortly after Studio starts, and every few hours while it runs.",
        descriptionKey: "update.setting.checkOnLaunch.description",
        defaultValue: true,
    },
    {
        // Read by the main process's UpdateManager whenever a check finds a version. Off brings back
        // the two presses: the check announces the version, Download in the panel starts it.
        key: UPDATE_AUTO_DOWNLOAD_KEY,
        category: "general",
        group: "update",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Download updates automatically",
        labelKey: "update.setting.autoDownload.label",
        description: "A new version is downloaded and prepared in the background. Restarting Studio applies it.",
        descriptionKey: "update.setting.autoDownload.description",
        defaultValue: true,
        // Linux installs its own AppImage updates, so it needs the same switch Windows has.
        visible: () => isWindowsPlatform() || isLinuxPlatform(),
    },
    {
        // Read by the main process's UpdateManager at every check (`updateSource.ts`). Automatic asks
        // GitHub and GitCode, which hold the same files, and downloads from whichever is faster
        // right now; naming one asks only that one. Shown everywhere: on macOS it still decides
        // where Studio looks for a newer version and which release page it links to.
        key: UPDATE_SOURCE_KEY,
        category: "general",
        group: "update",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Update download source",
        labelKey: "update.setting.source.label",
        description: "Where new versions are downloaded from. Automatic compares GitHub and GitCode and uses the faster one.",
        descriptionKey: "update.setting.source.description",
        defaultValue: "auto",
        options: [...UPDATE_SOURCE_PREFERENCES],
        optionLabels: {
            auto: "Automatic",
            github: "GitHub",
            gitcode: "GitCode (mainland China)",
        },
        optionLabelKeys: {
            auto: "update.setting.source.options.auto",
            gitcode: "update.setting.source.options.gitcode",
        },
    },
    {
        // Rendered by `SETTING_PANELS.softwareUpdate`. Nothing is stored under this key: the state
        // it draws lives in the main process (UpdateManager) and arrives pushed, so the progress
        // bar is the downloader's own byte counts rather than an animation.
        //
        // This key is also the `highlight` that opens Settings here - the notification's action
        // and the tray's Check for Updates row both send it (`UPDATE_PANEL_SETTING_KEY`).
        key: UPDATE_PANEL_SETTING_KEY,
        category: "general",
        group: "update",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "softwareUpdate",
        label: "Updates",
        labelKey: "update.title",
        description: "",
        defaultValue: null,
    },
    {
        // Applied by the main process (`applyThemeMode`): the stored mode drives
        // nativeTheme.themeSource, every renderer's prefers-color-scheme follows it
        // and flips the CSS tokens in styles.css, and window background colors track
        // nativeTheme in baseApp.
        key: "ui.themeMode",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Theme",
        labelKey: "settings.items.themeMode.label",
        description: "Color theme for the Studio interface.",
        descriptionKey: "settings.items.themeMode.description",
        defaultValue: "auto",
        options: ["auto", "light", "dark"],
        optionLabelKeys: {
            auto: "settings.items.themeMode.options.auto",
            light: "settings.items.themeMode.options.light",
            dark: "settings.items.themeMode.options.dark",
        },
    },
    {
        // Applied by the main process (`BaseApp.refreshWindowIcons`), which is the only side that
        // can call `BrowserWindow.setIcon` and `app.dock.setIcon`: writing this key re-icons every
        // open window, the tray and the Dock tile, so the change lands without a restart.
        //
        // It does not reach the interface: the title bars and the launcher keep the leaf
        // (`PRODUCT_MARK_SRC`). What it cannot reach is the installed icon: the desktop shortcut, the
        // Start menu entry and a pinned taskbar item on Windows carry resources compiled into the
        // executable, and Finder, Launchpad and the Dock of a Studio that is not running read the
        // app bundle. The row's description says as much, per platform, because otherwise the first
        // thing this setting looks like is one that did not work.
        key: WINDOW_ICON_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "App icon",
        labelKey: "settings.items.windowIcon.label",
        description: "The icon Studio shows on the taskbar and in the notification area. Desktop and Start menu shortcuts keep the installed icon.",
        descriptionKey: "settings.items.windowIcon.description",
        defaultValue: WINDOW_ICON_DEFAULT,
        // What the main process wears for the stored id. A profile from before the Narra icon
        // carries `default` (written to disk as the default it then was), and an id can outlive
        // its icon; both resolve to the current default there, so the row shows that option and
        // reads as unchanged rather than printing an id no option carries.
        resolveStoredValue: stored => resolveWindowIcon(typeof stored === "string" ? stored : null).id,
        options: [...WINDOW_ICON_IDS],
        optionLabelKeys: {
            narra: "settings.items.windowIcon.options.narra",
            leafWhite: "settings.items.windowIcon.options.leafWhite",
            leaf: "settings.items.windowIcon.options.leaf",
        },
        // Each choice's Windows tile, so the dropdown shows which icon a label means.
        optionImages: Object.fromEntries(WINDOW_ICON_IDS.map(id => [id, windowIconUrl(id)])),
        availability: async () => {
            // Static for the lifetime of the window. macOS takes the choice too, on the Dock rather
            // than on a window, and says so in place of the Windows wording. Linux keeps the row
            // disabled rather than hidden - a window icon does exist there, it is just the
            // compositor's to honour or ignore.
            const { isMacPlatform, isWindowsPlatform } = await import("@/lib/app/platform");
            if (isMacPlatform()) {
                return { enabled: true, reasonKey: "settings.items.windowIcon.descriptionMac" };
            }
            return isWindowsPlatform()
                ? { enabled: true }
                : { enabled: false, reasonKey: "settings.items.windowIcon.unsupportedPlatform" };
        },
    },
    {
        // Applied by the renderer (`lib/appearance`): the stored value overrides the
        // `--nl-primary` channels on the root element, which every `*-primary` utility in the
        // product resolves through. Stored as a preset id or a `#rrggbb` hex — the presets are
        // the guided path (hue-shifts of the brand anchor at low saturation, see
        // @shared/constants/accent), the picker is there for anything else. What keeps "any
        // color" honest is the pair of derived inks: `--nl-on-primary` stops a pale accent from
        // making every primary button unreadable, and `--nl-primary-ink` does the same for the
        // accent drawn as text on a surface. Studio chrome only; a game keeps the anchor.
        key: "ui.accentColor",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Color,
        label: "Accent color",
        labelKey: "settings.items.accentColor.label",
        description: "Color used for selection, focus rings, and primary buttons.",
        descriptionKey: "settings.items.accentColor.description",
        defaultValue: ACCENT_COLOR_DEFAULT,
        options: ACCENT_PRESETS.map(preset => preset.id),
        optionLabels: Object.fromEntries(ACCENT_PRESETS.map(preset => [preset.id, preset.label])),
        optionLabelKeys: {
            teal: "settings.items.accentColor.options.teal",
            sky: "settings.items.accentColor.options.sky",
            indigo: "settings.items.accentColor.options.indigo",
            rose: "settings.items.accentColor.options.rose",
            slate: "settings.items.accentColor.options.slate",
        },
        optionColors: ACCENT_SWATCHES,
        allowCustomColor: true,
        // Live preview while dragging; the commit on release is what persists and broadcasts.
        onPreview: (value) => {
            void import("@/lib/appearance").then(({ previewAccentColor }) => previewAccentColor(value));
        },
    },
    {
        // Applied by `lib/appearance` as the `--nl-ui-font` custom property, which one guarded rule
        // in styles.css reads (`html.nl-studio`). Studio chrome only: the game stage in Dev Mode
        // and every surface preview on a canvas stay in the base stack, because what they show is
        // the author's game and not their editor.
        //
        // `Font`, not `Enum`, for the same reason as the story editor's font below: the list is the
        // presets PLUS every family installed on this computer, which the picker discovers at open
        // time. `options` therefore carries only the presets, and nothing validates a stored value
        // against it.
        key: UI_FONT_FAMILY_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Font,
        label: "Interface font",
        labelKey: "settings.items.uiFontFamily.label",
        description: "Typeface used for the Studio interface. Any font installed on this computer can be chosen.",
        descriptionKey: "settings.items.uiFontFamily.description",
        defaultValue: UI_FONT_FAMILY_DEFAULT,
        options: [...UI_FONT_FAMILY_PRESETS],
        optionFontStacks: UI_FONT_PRESET_STACKS,
        // The same four preset ids as the story editor's font, so the same four labels.
        optionLabelKeys: {
            "Default": "settings.items.editorFontFamily.options.default",
            "Sans Serif": "settings.items.editorFontFamily.options.sansSerif",
            "Serif": "settings.items.editorFontFamily.options.serif",
            "Monospace": "settings.items.editorFontFamily.options.monospace",
        },
    },
    {
        // Handed to the tooltip controller by `lib/appearance`, which is also where the accent and
        // the motion preference are applied: a value JS has to read, with no media query or CSS
        // custom property that could carry it instead.
        key: TOOLTIP_DELAY_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Tooltip delay",
        labelKey: "settings.items.tooltipDelay.label",
        description: "How long the pointer rests on a control before its tooltip appears. Within a toolbar the wait applies to the first tooltip only.",
        descriptionKey: "settings.items.tooltipDelay.description",
        defaultValue: TOOLTIP_DELAY_DEFAULT_MS,
        min: TOOLTIP_DELAY_MIN_MS,
        max: TOOLTIP_DELAY_MAX_MS,
        step: TOOLTIP_DELAY_STEP_MS,
        unit: "ms",
    },
    {
        // Applied by the renderer in two halves, because one cannot reach the other: the
        // `.nl-reduce-motion` class on the root element neutralizes CSS transitions and
        // animations (styles.css), and the MotionConfig in `lib/renderApp` does the same for
        // framer-motion, which animates from JS where no CSS rule applies. Game content — the
        // story preview's stage, the UI editor's canvas, Dev Mode — is exempt from both.
        key: "ui.reduceMotion",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Reduce motion",
        labelKey: "settings.items.reduceMotion.label",
        description: "Turn off animated transitions in the Studio interface. Your game's own animations are unaffected.",
        descriptionKey: "settings.items.reduceMotion.description",
        defaultValue: false,
    },
    {
        // Applied by the main process to every Studio window's webContents
        // (`AppWindow.applyStoredZoom`). Cmd/Ctrl +/-/0 write this same key, so the
        // shortcuts and this field stay in agreement. The Dev Mode window is
        // excluded - it renders the game at its real stage size.
        key: "ui.zoomPercent",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Interface zoom",
        labelKey: "settings.items.zoomPercent.label",
        description: `Zoom level of the Studio interface (${ZOOM_PERCENT_MIN}%-${ZOOM_PERCENT_MAX}%).`,
        descriptionKey: "settings.items.zoomPercent.description",
        descriptionParams: { min: ZOOM_PERCENT_MIN, max: ZOOM_PERCENT_MAX },
        defaultValue: ZOOM_PERCENT_DEFAULT,
        min: ZOOM_PERCENT_MIN,
        max: ZOOM_PERCENT_MAX,
        step: 5,
        unit: "%",
    },
    {
        // Applied by the Story scene editor via `storyEditorTextStyle.tsx`.
        key: "editor.fontSize",
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Story editor font size",
        labelKey: "settings.items.editorFontSize.label",
        description: `Font size for story text in the scene editor (${EDITOR_FONT_SIZE_MIN}-${EDITOR_FONT_SIZE_MAX}).`,
        descriptionKey: "settings.items.editorFontSize.description",
        descriptionParams: { min: EDITOR_FONT_SIZE_MIN, max: EDITOR_FONT_SIZE_MAX },
        defaultValue: EDITOR_FONT_SIZE_DEFAULT,
        unit: "px",
    },
    {
        // Applied by the Story scene editor via `storyEditorTextStyle.tsx`.
        //
        // `Font`, not `Enum`: the list is the presets below PLUS every family installed on this
        // computer, which the picker discovers at open time. `options` therefore carries only the
        // presets - what the stored value may be is any family name, so nothing validates against
        // this list (see `editorFontCssFamily`, which is what actually has to accept it).
        key: "editor.fontFamily",
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Font,
        label: "Story editor font",
        labelKey: "settings.items.editorFontFamily.label",
        description: "Typeface used for story text in the scene editor. Any font installed on this computer can be chosen.",
        descriptionKey: "settings.items.editorFontFamily.description",
        defaultValue: EDITOR_FONT_FAMILY_DEFAULT,
        options: [...EDITOR_FONT_FAMILY_PRESETS],
        optionFontStacks: EDITOR_FONT_PRESET_STACKS,
        optionLabelKeys: {
            "Default": "settings.items.editorFontFamily.options.default",
            "Sans Serif": "settings.items.editorFontFamily.options.sansSerif",
            "Serif": "settings.items.editorFontFamily.options.serif",
            "Monospace": "settings.items.editorFontFamily.options.monospace",
        },
    },
    {
        // Applied by the built-in text editor (`TextEditor` -> Monaco `lineNumbers`). The key
        // shipped a default long before anything read it; it is wired rather than retired
        // because the editor it describes exists. Live: the editor is never re-created for a
        // settings change, which would take the undo stack with it.
        key: EDITOR_LINE_NUMBERS_KEY,
        category: "editor",
        group: "textEditor",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show line numbers",
        labelKey: "settings.items.editorLineNumbers.label",
        description: "In the built-in text editor, for files opened from the asset library.",
        descriptionKey: "settings.items.editorLineNumbers.description",
        defaultValue: EDITOR_LINE_NUMBERS_DEFAULT,
    },
    {
        // Applied by the built-in text editor (`TextEditor` -> Monaco `wordWrap`), same story
        // as the line-number gutter above.
        key: EDITOR_SOFT_WRAP_KEY,
        category: "editor",
        group: "textEditor",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Wrap long lines",
        labelKey: "settings.items.editorSoftWrap.label",
        description: "Wrap instead of scrolling sideways in the built-in text editor.",
        descriptionKey: "settings.items.editorSoftWrap.description",
        defaultValue: EDITOR_SOFT_WRAP_DEFAULT,
    },
    {
        // Applied by the workspace editor area (`EditorGroup` keep-alive logic).
        key: "editor.maxActiveEditors",
        category: "editor",
        group: "editorTabs",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Maximum active editors",
        labelKey: "settings.items.maxActiveEditors.label",
        description: `How many editor tabs stay loaded at once, keeping their scroll position and focus (${MAX_ACTIVE_EDITORS_MIN}-${MAX_ACTIVE_EDITORS_MAX}). The rest reload when reopened.`,
        descriptionKey: "settings.items.maxActiveEditors.description",
        descriptionParams: { min: MAX_ACTIVE_EDITORS_MIN, max: MAX_ACTIVE_EDITORS_MAX },
        defaultValue: MAX_ACTIVE_EDITORS_DEFAULT,
    },
    {
        // Read by the blueprint editor (useBlueprintDragConnectSettings): when on, dragging off an
        // execution (next) output pin onto empty canvas opens a menu of compatible nodes and wires
        // the chosen one automatically. Gates only the exec-output direction.
        key: "blueprint.dragConnect.execOutput",
        category: "editor",
        group: "blueprint",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Drag from execution output pins to create nodes",
        labelKey: "settings.items.blueprintDragConnectExecOutput.label",
        description: "Drop on empty canvas to pick a node; it is wired in after that pin.",
        descriptionKey: "settings.items.blueprintDragConnectExecOutput.description",
        defaultValue: true,
    },
    {
        // Read by the blueprint editor (useBlueprintDragConnectSettings). Gates the data-output
        // direction: only nodes that accept the dragged pin's value type are offered.
        key: "blueprint.dragConnect.dataOutput",
        category: "editor",
        group: "blueprint",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Drag from data output pins to create nodes",
        labelKey: "settings.items.blueprintDragConnectDataOutput.label",
        description: "Drop on empty canvas to pick a node; only nodes that accept that value type are listed.",
        descriptionKey: "settings.items.blueprintDragConnectDataOutput.description",
        defaultValue: true,
    },
    {
        // Read by the blueprint editor (useBlueprintDragConnectSettings). Gates dragging off any
        // input pin: the new node's matching output is wired into that input.
        key: "blueprint.dragConnect.input",
        category: "editor",
        group: "blueprint",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Drag from input pins to create nodes",
        labelKey: "settings.items.blueprintDragConnectInput.label",
        description: "Drop on empty canvas to pick a node; its output is wired into that pin.",
        descriptionKey: "settings.items.blueprintDragConnectInput.description",
        defaultValue: true,
    },
    {
        // Applied by the Story scene editor: `handleInsertValueChange` rewrites a leading "@" to "/"
        // in the insert slot, so "@" opens the action creator exactly as "/" does. The default is
        // device-locale dependent (on for Simplified Chinese, where the "/" key types "、"), which is
        // why nothing is stored under this key until the user toggles it - the value shown here, and
        // the editor's fallback, both come from `slashAtAliasDefault()`. See globalState.ts.
        key: SLASH_AT_ALIAS_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Use “@” to open the action creator",
        labelKey: "settings.items.slashAtAlias.label",
        description: "Avoids the clash between / and 、 in Chinese input methods.",
        descriptionKey: "settings.items.slashAtAlias.description",
        defaultValue: slashAtAliasDefault(),
    },
    {
        // Applied by `lib/i18n/commandLocale`: this value picks the translator the Story action
        // creator reads - its menu labels and categories, the parameter candidates, the inline ghost
        // hint, the command reference, the verb the line itself settles on and the verb a committed
        // row reads back - and the same locale keys the three derived alias tables the parser
        // consults (`commands/registry.ts`, `commands/localizedParams.ts`, `commands/localizedEnums.ts`),
        // so the word shown and the word accepted are always one word. A switch rather than a third
        // language picker:
        // the only two useful answers are "my language" and "the one the grammar is written in". The
        // canonical English spellings parse in every locale regardless.
        key: LOCALIZED_COMMANDS_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show story commands in the interface language",
        labelKey: "settings.items.localizedCommands.label",
        description: "Turn this off to keep the action creator's command names, parameter names and values in English. Their English spellings work either way.",
        descriptionKey: "settings.items.localizedCommands.description",
        defaultValue: LOCALIZED_COMMANDS_DEFAULT,
    },
    {
        // Applied by the Story scene editor's committed rows (`StoryCommandLineProvider` ->
        // `StoryCommandLineText`): the param key and its `=` are dropped at RENDER time, from the spans
        // `storyCommandHighlight` marks as keys. The projection underneath is untouched, so every value
        // stays click-to-edit and the row still knows which slot it is writing to - and the live field,
        // which is a mirror over a textarea and has to match it character for character, is never
        // affected. Off by default because of the trade it makes: a row carrying two modifiers loses
        // the words that told them apart.
        key: HIDE_PARAM_NAMES_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Commands show only parameter values",
        labelKey: "settings.items.hideParamNames.label",
        description: "A more compact reading of the commands in a row.",
        descriptionKey: "settings.items.hideParamNames.description",
        defaultValue: HIDE_PARAM_NAMES_DEFAULT,
    },
    {
        // Applied by the Story scene editor's rows (`StoryBlockRow`, through `useStoryRowHighlight`):
        // the chosen layer gets a `fill-subtle` wash behind the whole row. It changes nothing about
        // what a row IS - the gutter mark is what says whether a line gets performed, on every row and
        // in every mode - so this is a reading aid and is off by default. Which half to paint depends
        // on what the author is doing rather than on the document: highlighting the script suits
        // writing, highlighting the directives suits staging.
        key: STORY_ROW_HIGHLIGHT_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Highlight story rows",
        labelKey: "settings.items.storyRowHighlight.label",
        description: "Give one kind of row a background tint, so it separates from the rest at a glance.",
        descriptionKey: "settings.items.storyRowHighlight.description",
        defaultValue: STORY_ROW_HIGHLIGHT_DEFAULT,
        options: [...STORY_ROW_HIGHLIGHT_OPTIONS],
        optionLabelKeys: {
            none: "settings.items.storyRowHighlight.options.none",
            script: "settings.items.storyRowHighlight.options.script",
            command: "settings.items.storyRowHighlight.options.command",
        },
    },
    {
        // Applied wherever the cast is offered for picking: the story editor's speaker picker (the
        // "#" slot and the nametag) and the voice table's speaker filter. It arranges a list and
        // nothing else - every character is offered either way, and the groups themselves are the
        // Characters panel's, which this cannot change. Grouped by default; a project that files no
        // cast groups sees the same list under both.
        key: CHARACTER_LIST_GROUPING_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Character lists",
        labelKey: "settings.items.characterListGrouping.label",
        description: "How the cast is arranged where a character is picked.",
        descriptionKey: "settings.items.characterListGrouping.description",
        defaultValue: CHARACTER_LIST_GROUPING_DEFAULT,
        options: [...CHARACTER_LIST_GROUPING_OPTIONS],
        optionLabelKeys: {
            grouped: "settings.items.characterListGrouping.options.grouped",
            all: "settings.items.characterListGrouping.options.all",
        },
    },
    {
        // Read by the story editor's candidate menus: the speaker picker (the "#" slot and the
        // nametag) files characters under their cast groups, the argument menu files assets under
        // their folders and characters under their groups. On, each group or folder is one entry
        // whose contents open in a column beside it; off, everything is one list. Typing a name lists
        // the matches either way.
        key: GROUP_SUBMENUS_KEY,
        category: "editor",
        group: "story",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show groups as submenus",
        labelKey: "settings.items.groupSubmenus.label",
        description: "In candidate menus, each character group and asset folder is one entry whose contents open in a column beside it.",
        descriptionKey: "settings.items.groupSubmenus.description",
        defaultValue: GROUP_SUBMENUS_DEFAULT,
    },
    {
        /**
         * Applied by `DictionaryService`, which sends the project's source language and its own
         * words to the main process; main turns the pair into the language it checks in
         * (`@shared/types/spellcheck`). Only the story script is checked - translations are somebody
         * else's language and not the author's to respell.
         *
         * The option list is finished at render time from the dictionaries actually installed on
         * this machine. It has to be, because that list is not a fact this module can know: it is
         * whatever the author has downloaded, and hard-coding it here would offer a language
         * nothing can be checked against.
         */
        key: SPELLCHECK_LANGUAGE_KEY,
        category: "editor",
        group: "spellcheck",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Spellcheck language",
        labelKey: "settings.items.spellcheckLanguage.label",
        description: "Marks misspellings in the story script. Translations are never checked.",
        descriptionKey: "settings.items.spellcheckLanguage.description",
        defaultValue: SPELLCHECK_LANGUAGE_DEFAULT,
        options: [SPELLCHECK_FOLLOW_PROJECT, SPELLCHECK_OFF],
        optionLabelKeys: {
            [SPELLCHECK_FOLLOW_PROJECT]: "settings.items.spellcheckLanguage.options.followProject",
            [SPELLCHECK_OFF]: "settings.items.spellcheckLanguage.options.off",
        },
        /**
         * Enabled, and carrying a reason anyway.
         *
         * No dictionary covers the project's own language: either the author has not downloaded
         * one, or - for Chinese and Japanese - none exists, since neither language has spelling in
         * the word-list sense. Either way, following the project's language checks nothing. The row
         * says so instead of leaving a control that looks live and produces not one underline. It
         * stays usable because naming a language outright is still a real choice, and a control
         * closed for the length of a project is worse than a control that explains itself.
         */
        availability: async () => {
            const { getInterface } = await import("@/lib/app/bridge");
            const { projectLanguageHasNoDictionary } = await import("@shared/types/spellcheck");
            const result = await getInterface().app.spellcheck.getStatus();
            return result.success && projectLanguageHasNoDictionary(result.data)
                ? { enabled: true, reasonKey: "settings.items.spellcheckLanguage.noDictionary" as const }
                : { enabled: true };
        },
    },
    {
        // Rendered by `SETTING_PANELS.dictionaries`. Nothing is stored under this key: the
        // dictionaries are files in a cache the main process owns, and the panel lists them,
        // fetches them and deletes them over IPC.
        //
        // Beneath the language row rather than folded into it, because the two answer different
        // questions. The row above asks which language THIS PROJECT is checked in; this asks which
        // languages the machine can check at all - a fact every project on it shares, and the reason
        // the row above can have nothing to offer.
        key: "editor.dictionaries",
        category: "editor",
        group: "spellcheck",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "dictionaries",
        label: "Spelling dictionaries",
        labelKey: "settings.items.dictionaries.label",
        description: "",
        defaultValue: null,
    },
    {
        // Read by the workspace's detached-editor host when a popped-out window goes away. An
        // editor can be popped out of its tab into a window of its own (the blueprint editor's
        // title row offers it, and a middle click there does the same); this decides whether
        // closing that window hands the editor back to the workspace or ends it.
        key: DETACHED_EDITOR_ON_CLOSE_KEY,
        category: "editor",
        group: "editorTabs",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "When a detached editor window closes",
        labelKey: "settings.items.detachedEditorOnClose.label",
        description: "An editor opened in its own window either returns to the workspace or closes with the window.",
        descriptionKey: "settings.items.detachedEditorOnClose.description",
        defaultValue: DETACHED_EDITOR_ON_CLOSE_DEFAULT,
        options: [...DETACHED_EDITOR_ON_CLOSE_OPTIONS],
        optionLabelKeys: {
            restoreTab: "settings.items.detachedEditorOnClose.options.restoreTab",
            close: "settings.items.detachedEditorOnClose.options.close",
        },
    },
    {
        // Applied by the main process in `App.handleWorkspaceExitRequest`, so it covers both ways
        // out of a workspace: closing the window and going back to the launcher each show the
        // confirmation sheet before the exit is allowed through.
        key: "workspace.confirmBeforeClose",
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Confirm before closing a workspace",
        labelKey: "settings.items.confirmBeforeClose.label",
        description: "Ask for confirmation when you close a workspace window.",
        descriptionKey: "settings.items.confirmBeforeClose.description",
        defaultValue: false,
    },
    {
        // Applied by the main process in `App.handleWorkspaceExitRequest`, for the close box,
        // the macOS red light and Cmd+W. Only when the window was the last workspace on screen;
        // File ▸ Back to Launcher goes home whichever way this is set.
        key: "workspace.closeShowsLauncher",
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show the launcher after closing a workspace",
        labelKey: "settings.items.closeShowsLauncher.label",
        description: "Turn this off to keep NarraLeaf Studio running in the background with no window open.",
        descriptionKey: "settings.items.closeShowsLauncher.description",
        defaultValue: true,
    },
    {
        // Read once per launch by `App.resolveSessionStartupProject`. Closing a workspace is no
        // longer what this is about: leaving a project for the home screen is its own File menu
        // entry, so both behaviours are available whichever way this is set.
        key: "workspace.reopenLastProject",
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Reopen the last project on startup",
        labelKey: "settings.items.reopenLastProject.label",
        description: "Open the project the last session was in, instead of starting on the launcher.",
        descriptionKey: "settings.items.reopenLastProject.description",
        defaultValue: false,
    },
    {
        // Applied by the main process in `App.launchWorkspace`, as the window is built rather than
        // once its page has rendered, so a maximized workspace comes up maximized instead of
        // appearing small and jumping.
        //
        // Switching project inside a window does not consult this: the replacement adopts the frame
        // of the window it takes over from, which is what makes the switch read as one window
        // rather than two.
        key: "workspace.maximizeOnOpen",
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Open workspaces maximized",
        labelKey: "settings.items.maximizeOnOpen.label",
        description: "Fill the screen when a workspace window opens. Switching project keeps the frame of the window it replaces.",
        descriptionKey: "settings.items.maximizeOnOpen.description",
        defaultValue: false,
    },
    {
        // Read by the main process (`RecentlyOpened.limit`) every time the history is written, so
        // shortening it takes effect on the next project opened rather than retroactively. Has
        // been honored since the history existed and simply had no control anywhere.
        key: "workspace.recentProjectsLimit",
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Recent projects to remember",
        labelKey: "settings.items.recentProjectsLimit.label",
        description: "How many projects the home screen and the Open Recent menu keep.",
        descriptionKey: "settings.items.recentProjectsLimit.description",
        defaultValue: RECENT_PROJECTS_LIMIT_DEFAULT,
        min: RECENT_PROJECTS_LIMIT_MIN,
        max: RECENT_PROJECTS_LIMIT_MAX,
        step: 1,
    },
    {
        // The fallback half of a per-project preference (see `@shared/constants/dashboard`): read
        // by `useWorkspaceEditorSession` only for projects whose dashboard toggle has never been
        // touched. A project that has decided for itself ignores this.
        key: DASHBOARD_OPEN_DEFAULT_KEY,
        category: "workspace",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show the project dashboard by default",
        labelKey: "settings.items.dashboardOnOpen.label",
        description: "Applies to projects you haven't decided about. Each project can override it.",
        descriptionKey: "settings.items.dashboardOnOpen.description",
        defaultValue: true,
    },
    {
        // Rendered by `SETTING_PANELS.servers`. Nothing is stored under this key: the servers
        // themselves are in `versionControl.serverSessions`, written by the main process when a
        // sign-in succeeds, and the panel reads them over IPC rather than out of the store so
        // that a session the backend has since dropped is not drawn as one that is in force.
        //
        // This key is also the `highlight` that opens Settings here, which is what the version
        // rail's server dialog sends (`SERVERS_PANEL_SETTING_KEY`).
        key: SERVERS_PANEL_SETTING_KEY,
        category: "servers",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "servers",
        label: "Servers",
        labelKey: "settings.items.servers.label",
        description: "",
        defaultValue: null,
    },
    {
        // What a collaborator sees this machine called, beside the account name, wherever a
        // Team server lists who has a project open. Read by the main process as each session
        // opens (`managers/team/clientInstance.ts`), so a change reaches the next server this
        // machine connects to rather than the next launch.
        //
        // Empty falls back to the host name, which is what most people would put here anyway.
        // It is a field rather than a fact because a host name is published to everybody on
        // that server, and somebody who would rather it were not has to have somewhere to say
        // so. Nothing here identifies the installation - that is a separate id which is never
        // shown and never leaves the main process.
        key: "team.machineLabel",
        category: "servers",
        scope: SettingScope.Global,
        type: SettingValueType.String,
        label: "This machine's name",
        labelKey: "settings.items.teamMachineLabel.label",
        description: "Shown to collaborators beside your account. Leave empty to use the host name.",
        descriptionKey: "settings.items.teamMachineLabel.description",
        defaultValue: "",
    },
    {
        // Where the launcher lists the projects on the Team server the account menu shows: in
        // the Projects tab beside the ones on this disk, or in the Team tab on their own. Read
        // live by both tabs, so a change moves the list without reopening the window. See
        // lib/settings/teamProjectsPlacement.
        key: TEAM_PROJECTS_PLACEMENT_KEY,
        category: "servers",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Team projects",
        labelKey: "settings.items.teamProjectsPlacement.label",
        description: "Where the launcher lists the projects on your Team server.",
        descriptionKey: "settings.items.teamProjectsPlacement.description",
        defaultValue: TEAM_PROJECTS_PLACEMENT_DEFAULT,
        options: [...TEAM_PROJECTS_PLACEMENT_OPTIONS],
        optionLabelKeys: {
            projects: "settings.items.teamProjectsPlacement.options.projects",
            team: "settings.items.teamProjectsPlacement.options.team",
        },
    },
    {
        // Rendered by `SETTING_PANELS.agentAccess`. Nothing is stored under this key: agent access
        // lives in main (`<userData>/agent-mcp.json`, owner-only), because it holds the token and
        // decides whether an outside program may change a project - and every renderer can write
        // the settings store. The panel reads and writes it over a Settings-only channel.
        key: "agent.access",
        category: "agent",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "agentAccess",
        label: "MCP endpoint",
        labelKey: "settings.items.agentAccess.label",
        description: "",
        defaultValue: null,
    },
    {
        // Follow mode, read by each workspace's `AgentFollowService` and switched from there by the
        // Agent menu and the status bar cell - one value for every project and window. An ordinary
        // preference in the settings store, unlike the endpoint above: it grants an agent nothing,
        // it only decides whether the author is taken to what the agent changed.
        key: AGENT_FOLLOW_KEY,
        category: "agent",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Follow the agent's edits",
        labelKey: "settings.items.agentFollow.label",
        description: "Open each page, scene or blueprint an agent changes, bring it to the front and outline the change.",
        descriptionKey: "settings.items.agentFollow.description",
        defaultValue: AGENT_FOLLOW_DEFAULT,
    },
    {
        // Rendered by `SETTING_PANELS.projectTrust`. Nothing is stored under this key; the ledger
        // lives in main, under `authorization/`, where no renderer can reach it.
        key: "data.projectTrust",
        category: "data",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "projectTrust",
        label: "Trusted projects",
        labelKey: "settings.items.projectTrust.label",
        description: "Projects that Studio did not create, and whether they may run.",
        descriptionKey: "settings.items.projectTrust.description",
        defaultValue: null,
    },
    {
        // Rendered by `SETTING_PANELS.cacheInventory`. Nothing is stored under this key; the panel
        // measures the buckets over IPC and clears them the same way.
        key: "data.cache",
        category: "data",
        group: "cacheAndLogs",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "cacheInventory",
        label: "Cached files",
        labelKey: "settings.items.cacheInventory.label",
        description: "",
        defaultValue: null,
    },
    {
        // The folder itself, not a bundle to hand over - that is the crash screen's export. Nothing
        // is stored under this key; it is only the identity of the button, and main names the folder
        // so this cannot become a way to open an arbitrary directory.
        key: "data.openLogsFolder",
        category: "data",
        group: "cacheAndLogs",
        scope: SettingScope.Global,
        type: SettingValueType.Action,
        label: "Studio's log files",
        labelKey: "settings.items.openLogsFolder.label",
        description: "The record Studio writes as it runs. Opens the folder in the file manager.",
        descriptionKey: "settings.items.openLogsFolder.description",
        defaultValue: null,
        actionLabel: "Open folder",
        actionLabelKey: "settings.items.openLogsFolder.action",
        // Nothing is changed or deleted by looking at a folder, so the row does not ask
        // twice - every other Action here resets or clears something, which is why the
        // confirm step is the default rather than the exception.
        skipConfirm: true,
        onInvoke: async () => {
            // Imported here rather than at the top of the file, the way the other bridge callers in
            // this table do: the settings catalogue is read in contexts that have no bridge.
            const { getInterface } = await import("@/lib/app/bridge");
            await getInterface().app.openLogsFolder();
        },
    },
    {
        // Rendered by `SETTING_PANELS.settingsTransfer`: export with its two opt-ins, and import
        // with the preview that has to come before anything is written.
        key: "data.transfer",
        category: "data",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "settingsTransfer",
        label: "Move settings between machines",
        labelKey: "settings.items.settingsTransfer.label",
        description: "",
        defaultValue: null,
    },
    {
        // Deletes the workspace's shape keys, read out of the store because the per-project ones
        // (`ui.editor.session.project.<id>`) exist nowhere else. Separate from the preferences
        // reset below on purpose - see `resetSettings`.
        key: "data.resetWorkspaceLayout",
        category: "data",
        group: "reset",
        scope: SettingScope.Global,
        type: SettingValueType.Action,
        label: "Reset the workspace layout",
        labelKey: "settings.items.resetWorkspaceLayout.label",
        description: "Put the panels, sidebars and open editor tabs back to how they start. Your projects are not touched.",
        descriptionKey: "settings.items.resetWorkspaceLayout.description",
        defaultValue: null,
        actionLabel: "Reset",
        actionLabelKey: "settings.items.resetWorkspaceLayout.action",
        confirmLabelKey: "settings.items.resetWorkspaceLayout.confirm",
        onInvoke: resetWorkspaceLayout,
    },
    {
        // Deletes every preference key this build has. The project history and the per-project
        // statistics are refused by the main process, so this cannot take them with it.
        key: "data.resetAllPreferences",
        category: "data",
        group: "reset",
        scope: SettingScope.Global,
        type: SettingValueType.Action,
        label: "Reset all settings",
        labelKey: "settings.items.resetAllPreferences.label",
        description: "Put every setting back to its default. Your projects, their history and your statistics are not touched.",
        descriptionKey: "settings.items.resetAllPreferences.description",
        defaultValue: null,
        actionLabel: "Reset",
        actionLabelKey: "settings.items.resetAllPreferences.action",
        confirmLabelKey: "settings.items.resetAllPreferences.confirm",
        danger: true,
        onInvoke: resetAllPreferences,
    },
    {
        // Handled entirely by `clearAllProjectStats`; nothing is stored under this key - it is
        // only the identity of the button. Scoped to every project because the Settings window is
        // its own window and has no current project; the per-project reset lives on the dashboard.
        key: "dashboard.clearAllStats",
        category: "data",
        group: "reset",
        scope: SettingScope.Global,
        type: SettingValueType.Action,
        label: "Clear all statistics data",
        labelKey: "settings.items.clearAllStats.label",
        description: "Erase the writing history, active time, and build history of every project. Counts read from your projects are unaffected.",
        descriptionKey: "settings.items.clearAllStats.description",
        defaultValue: null,
        actionLabel: "Clear",
        actionLabelKey: "settings.items.clearAllStats.action",
        confirmLabelKey: "settings.items.clearAllStats.confirm",
        danger: true,
        onInvoke: clearAllProjectStats,
    },
    {
        // Read by WorkspaceLayout: hides the bottom status bar and gives its height back to the
        // dock layout when off.
        key: "ui.statusBar.visible",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show status bar",
        labelKey: "settings.items.statusBarVisible.label",
        description: "The strip along the bottom of the workspace.",
        descriptionKey: "settings.items.statusBarVisible.description",
        defaultValue: true,
    },
    {
        // Read by WorkspaceLayout, which either hands the groups to the title bar's ActionBar or
        // hides them there and draws the hamburger that holds them (`MainMenuButton`). The same
        // choice is on the title bar's own right-click menu, which is where an author who has just
        // lost their File menu goes looking for it.
        key: MENU_BAR_MODE_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Main menu",
        labelKey: "settings.items.menuBarMode.label",
        description: "Where the File, Help and panel menus live in the title bar.",
        descriptionKey: "settings.items.menuBarMode.description",
        defaultValue: MENU_BAR_MODE_DEFAULT,
        options: [...MENU_BAR_MODES],
        // The mode names belong to the title bar rather than to this window, so both readers take
        // them from the same keys - a second wording here could only disagree with the menu.
        optionLabelKeys: {
            hamburger: "workspace.shell.mainMenu.modes.hamburger",
            toolbar: "workspace.shell.mainMenu.modes.toolbar",
        },
        availability: async () => {
            // macOS puts these groups on the system menu bar instead (`useNativeMenuSync`), so
            // neither value would move anything. Shown disabled with the reason rather than hidden
            // like the ⌘Q row: this preference has a meaning on every platform and the author can
            // still read which one is stored - it is only the applying of it that macOS takes over.
            const { isMacPlatform } = await import("@/lib/app/platform");
            return isMacPlatform()
                ? { enabled: false, reasonKey: "settings.items.menuBarMode.unsupportedPlatform" }
                : { enabled: true };
        },
    },
    {
        // Read by WorkspaceLayout: drops the title-bar search pill. The palette keeps working -
        // with the box gone it renders its own input inside the candidate card.
        key: "ui.titleBarSearch.visible",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show title bar search box",
        labelKey: "settings.items.titleBarSearchVisible.label",
        description: "The search box in the middle of the title bar.",
        descriptionKey: "settings.items.titleBarSearchVisible.description",
        defaultValue: true,
    },
    {
        // Read by the workspace title bar (`TeamAccountAvatar`). Only meaningful while a window has
        // a session with a Team server, so the row stays disabled until this machine is signed in
        // to one: without an account there is nothing for it to show or hide.
        key: TEAM_AVATAR_VISIBLE_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show Team avatar",
        labelKey: "settings.items.teamAvatarVisible.label",
        description: "Your Team account in the title bar, while a project is connected to a Team server.",
        descriptionKey: "settings.items.teamAvatarVisible.description",
        defaultValue: TEAM_AVATAR_VISIBLE_DEFAULT,
        availability: teamSignInAvailability,
    },
    {
        // Read by the status bar's Team cell (`TeamStatusEntry`), which pings the server only while
        // this is on. Disabled until this machine is signed in to a Team server, like the avatar.
        key: TEAM_LATENCY_VISIBLE_KEY,
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Show Team server latency",
        labelKey: "settings.items.teamLatencyVisible.label",
        description: "The round trip to the Team server, beside its name in the status bar.",
        descriptionKey: "settings.items.teamLatencyVisible.description",
        defaultValue: TEAM_LATENCY_VISIBLE_DEFAULT,
        availability: teamSignInAvailability,
    },
    {
        // Nothing is stored under this key - the background's own settings (image, opacity, fill,
        // anchor) are written by the workspace dialog this button opens. Picking a file, previewing
        // the opacity and choosing how it fills the window only make sense together, so they live
        // in one dialog instead of three unrelated rows here. Like `keybindings.open`, the button
        // asks main to reveal the dialog, because it can only exist in a workspace window.
        key: "ui.backgroundImage.configure",
        category: "appearance",
        scope: SettingScope.Global,
        type: SettingValueType.Action,
        label: "Custom background image",
        labelKey: "settings.items.backgroundImage.label",
        description: "Show a picture of your choice behind the workspace.",
        descriptionKey: "settings.items.backgroundImage.description",
        defaultValue: null,
        actionLabel: "Configure…",
        actionLabelKey: "settings.items.backgroundImage.action",
        skipConfirm: true,
        availability: async () => {
            const { getInterface } = await import("@/lib/app/bridge");
            const result = await getInterface().app.countWorkspaceWindows();
            const enabled = result.success && result.data.count > 0;
            return enabled
                ? { enabled: true }
                : { enabled: false, reasonKey: "settings.items.backgroundImage.needsWorkspace" };
        },
        onInvoke: async () => {
            const { getInterface } = await import("@/lib/app/bridge");
            const result = await getInterface().app.requestWorkspaceView("backgroundImage");
            // Only step aside once the workspace has actually been handed the request; if none was
            // open, closing would leave the user with nothing to show for the click.
            if (result.success && result.data.delivered) {
                window.close();
            }
        },
    },
    {
        // The keyboard-shortcut table, rendered inline by `SETTING_PANELS.keybindings`. Nothing is
        // written here by the settings layer - the panel reads and writes this key itself, as one
        // `catalogId -> chord` map, and every open workspace picks the change up through the
        // global-state broadcast (see UIService's keybinding override sync).
        key: KEYBINDING_OVERRIDES_SETTINGS_KEY,
        category: "shortcuts",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "keybindings",
        label: "Keyboard shortcuts",
        labelKey: "settings.items.keybindings.label",
        description: "",
        defaultValue: null,
    },
    {
        // Read by the main process (downloadProxy) on every Studio download. Off is
        // direct, as today. On, those downloads follow the proxy set in the operating
        // system. There is no address to type: the operating system already has one.
        key: USE_SYSTEM_PROXY_KEY,
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Use system proxy settings",
        labelKey: "settings.items.useSystemProxy.label",
        description: "Studio downloads connect through the proxy set in the operating system.",
        descriptionKey: "settings.items.useSystemProxy.description",
        defaultValue: false,
    },
    {
        // Read by the main process (`storeSource.ts`) whenever the plugin store, the template store
        // or the dictionary panel reads its catalogue. GitHub and GitCode hold the same three
        // repositories; Automatic asks both and keeps the first to answer, and that host serves the
        // files with the other as the fallback. Custom reads the two addresses below. Shaped after
        // the update download source, which makes the same choice for Studio's own updates.
        //
        // Absent from GLOBAL_STATE_DEFAULTS on purpose (see `storeSourceMigration`); an absent
        // value reads as Automatic, which is this default.
        key: STORE_SOURCE_KEY,
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Enum,
        label: "Store download source",
        labelKey: "settings.items.storeSource.label",
        description: "Where the plugin store, the template store and spelling dictionaries are downloaded from. Automatic connects to GitHub and GitCode at once and uses the first to respond.",
        descriptionKey: "settings.items.storeSource.description",
        defaultValue: "auto",
        options: [...STORE_SOURCE_PREFERENCES],
        optionLabels: {
            auto: "Automatic",
            github: "GitHub",
            gitcode: "GitCode (mainland China)",
            custom: "Custom",
        },
        optionLabelKeys: {
            auto: "settings.items.storeSource.options.auto",
            gitcode: "settings.items.storeSource.options.gitcode",
            custom: "settings.items.storeSource.options.custom",
        },
    },
    {
        // Read by the main process (pluginRegistryClient.fetchPluginCatalogue) under the Custom
        // store source, when the launcher's Plugins store fetches the index or installs a plugin.
        // Empty = the official NarraLeaf/Plugins registry index.
        //
        // Note what this does NOT cover, and why the rewrite table below exists: the index
        // it fetches carries an absolute `release.download` URL per plugin, so pointing
        // this at a mirror mirrors the catalogue and leaves Install going to github.com.
        key: "plugins.registryUrl",
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Source,
        label: "Plugin registry URL",
        labelKey: "settings.items.pluginRegistryUrl.label",
        description: "Where the plugin store looks for its index.",
        descriptionKey: "settings.items.pluginRegistryUrl.description",
        defaultValue: "",
        // The official entry stores "", which is what makes it the default without this list
        // having to name the official address; see `OFFICIAL_SOURCE_VALUE`.
        options: [OFFICIAL_SOURCE_VALUE],
        optionLabelKeys: {
            [OFFICIAL_SOURCE_VALUE]: "settings.source.official",
        },
        availability: customStoreSourceAvailability,
    },
    {
        // Read by the main process (uiTemplateRegistryClient.fetchTemplateCatalogue) under the
        // Custom store source, when the UI editor's template store fetches the index or a template
        // bundle. Empty = the official NarraLeaf/UI-Templates registry index. This key reaches
        // further than the plugin one: a template's files resolve against the index's own
        // directory (registryBaseDir), so they follow it wherever it points.
        key: "uiTemplates.registryUrl",
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Source,
        label: "UI template registry URL",
        labelKey: "settings.items.uiTemplateRegistryUrl.label",
        description: "Where the template store looks for its index.",
        descriptionKey: "settings.items.uiTemplateRegistryUrl.description",
        defaultValue: "",
        options: [OFFICIAL_SOURCE_VALUE],
        optionLabelKeys: {
            [OFFICIAL_SOURCE_VALUE]: "settings.source.official",
        },
        availability: customStoreSourceAvailability,
    },
    {
        // Read by the main-process GameBuildManager (readElectronMirror) and
        // passed to electron-builder as electronDownload.mirror for cross-platform
        // game builds. Empty = official Electron download source.
        key: "build.electronMirror",
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Source,
        label: "Electron download mirror",
        labelKey: "settings.items.electronMirror.label",
        description: "Mirror for downloading Electron.",
        descriptionKey: "settings.items.electronMirror.description",
        defaultValue: "",
        // An address offered by name reads as endorsed, so each build mirror below names one only
        // where Studio can say why it is safe to - see the comment on each constant in
        // buildMirrors.ts. "No mirror" stays the default: the mirror is for the networks the
        // official host serves badly, not a better source for everyone.
        options: [OFFICIAL_SOURCE_VALUE, MIRROR_ELECTRON_URL],
        optionLabelKeys: {
            [OFFICIAL_SOURCE_VALUE]: "settings.source.noMirror",
            [MIRROR_ELECTRON_URL]: "settings.source.chinaMirror",
        },
    },
    {
        // Read by the build worker, ahead of the environment variables electron-builder honours:
        // Studio's own fetches go through winCodeSignCache.binariesMirror, and electron-builder's
        // (7-Zip, NSIS, the AppImage toolset) are pointed at it by withBinariesMirrorEnv around the
        // packaging loop. A second field rather than a mode of the one above because the URL
        // layouts differ - the comment in GameBuildManager spells out why one cannot be
        // synthesized from the other.
        key: "build.electronBuilderBinariesMirror",
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Source,
        label: "Build tooling mirror",
        labelKey: "settings.items.electronBuilderBinariesMirror.label",
        description: "Mirror for the installer tooling a build downloads (NSIS, AppImage, code-signing helpers).",
        descriptionKey: "settings.items.electronBuilderBinariesMirror.description",
        defaultValue: "",
        options: [OFFICIAL_SOURCE_VALUE, MIRROR_ELECTRON_BUILDER_BINARIES_URL],
        optionLabelKeys: {
            [OFFICIAL_SOURCE_VALUE]: "settings.source.noMirror",
            [MIRROR_ELECTRON_BUILDER_BINARIES_URL]: "settings.source.chinaMirror",
        },
    },
    {
        // Read by `zigToolchain.zigMirror`, and the only way to point that download
        // somewhere else. A third field for the reason the second one exists: the layout is
        // `<mirror><version>/<archive>`, which neither of the two above can be made to produce.
        key: "build.zigMirror",
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Source,
        label: "Compiler toolchain mirror",
        labelKey: "settings.items.zigMirror.label",
        description: "Mirror for the compiler toolchain a build downloads.",
        descriptionKey: "settings.items.zigMirror.description",
        defaultValue: "",
        options: [OFFICIAL_SOURCE_VALUE, MIRROR_ZIG_URL],
        optionLabelKeys: {
            [OFFICIAL_SOURCE_VALUE]: "settings.source.noMirror",
            [MIRROR_ZIG_URL]: "settings.source.chinaMirror",
        },
    },
    {
        // The rewrite table (see @shared/utils/downloadSource). Rendered by its own panel:
        // an ordered list of rules is not a value the generic control layer can edit, and
        // the panel owns reading and writing this key exactly as the keybindings panel does.
        key: DOWNLOAD_REWRITES_KEY,
        category: "network",
        scope: SettingScope.Global,
        type: SettingValueType.Custom,
        panel: "downloadSources",
        label: "Download address rewrites",
        labelKey: "settings.items.downloadRewrites.label",
        description: "",
        defaultValue: null,
    },
    {
        // Read by SceneHistoryService on every timer beat, so a change applies without a restart.
        // Automatic scene snapshots are local history under `.nlstudio/`, separate from version
        // control: they are taken only for scenes that changed, and never while the workspace is
        // frozen.
        key: "story.autoSnapshot.enabled",
        category: "editor",
        group: "snapshots",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Automatic scene snapshots",
        labelKey: "settings.items.autoSnapshotEnabled.label",
        description: "Keeps a copy of every changed scene at a regular interval, shown in the Scene History panel.",
        descriptionKey: "settings.items.autoSnapshotEnabled.description",
        defaultValue: true,
    },
    {
        key: "story.autoSnapshot.intervalMinutes",
        category: "editor",
        group: "snapshots",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Automatic snapshot interval",
        labelKey: "settings.items.autoSnapshotInterval.label",
        description: "How long after the first unrecorded change a snapshot is taken.",
        descriptionKey: "settings.items.autoSnapshotInterval.description",
        defaultValue: 10,
        min: 1,
        max: 240,
        step: 1,
        unit: "min",
    },
    {
        key: "story.autoSnapshot.keepRecent",
        category: "editor",
        group: "snapshots",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Recent automatic snapshots kept",
        labelKey: "settings.items.autoSnapshotKeep.label",
        description: "Per scene. Older automatic snapshots are thinned to one a day for two weeks; manual snapshots are never removed.",
        descriptionKey: "settings.items.autoSnapshotKeep.description",
        defaultValue: 20,
        min: 1,
        max: 200,
        step: 1,
    },
    {
        // Read by the renderer's CheckpointScheduler (VersionControlService) on every
        // beat, so a change here applies without a restart. 0 turns the timer off.
        // Only ever fires when a versioned file has actually been written - never by
        // asking the backend what changed, which is a scan and not a pure read.
        key: "versionControl.checkpointIntervalMinutes",
        category: "versionControl",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Automatic checkpoint interval",
        labelKey: "settings.items.checkpointInterval.label",
        description: "How long to wait before recording a checkpoint, and only when something changed. Set to 0 to turn them off.",
        descriptionKey: "settings.items.checkpointInterval.description",
        defaultValue: 15,
        min: 0,
        // A day. Past that the setting is indistinguishable from 0, which is the honest
        // way to say "do not do this".
        max: 1440,
        step: 5,
        unit: "min",
    },
    {
        // Directly under the interval because the pair is read together, and separate from it
        // because they answer different questions: the interval is how often to record WHILE
        // working, this is the one moment after which nothing is watching the working tree at
        // all. Read by the main process (App.checkpointBeforeClose) at close time, so a change
        // here applies to the next window closed without a restart.
        key: "versionControl.checkpointOnClose",
        category: "versionControl",
        scope: SettingScope.Global,
        type: SettingValueType.Boolean,
        label: "Record a checkpoint when a workspace closes",
        labelKey: "settings.items.checkpointOnClose.label",
        description: "Records on closing the window, independent of the interval above.",
        descriptionKey: "settings.items.checkpointOnClose.description",
        defaultValue: true,
    },
    {
        // Under the switch it depends on, because it is the same feature at the one moment it
        // cannot be given all the time it wants: quitting closes every open project at once, and
        // the checkpoints share the deadline that also has to close the version-control stores.
        // Read by the main process (App.checkpointOpenWorkspacesForShutdown) as the quit starts,
        // so a change here applies to the next quit without a restart.
        key: QUIT_CHECKPOINT_TIMEOUT_KEY,
        category: "versionControl",
        scope: SettingScope.Global,
        type: SettingValueType.Integer,
        label: "Checkpoint deadline when quitting",
        labelKey: "settings.items.quitCheckpointTimeout.label",
        description: "How long quitting waits for the checkpoints of every open project; a project that takes longer is left unrecorded. Set to 0 to record none when quitting.",
        descriptionKey: "settings.items.quitCheckpointTimeout.description",
        defaultValue: QUIT_CHECKPOINT_TIMEOUT_DEFAULT_SECONDS,
        min: QUIT_CHECKPOINT_TIMEOUT_MIN_SECONDS,
        max: QUIT_CHECKPOINT_TIMEOUT_MAX_SECONDS,
        step: QUIT_CHECKPOINT_TIMEOUT_STEP_SECONDS,
        unit: "s",
    },
    {
        // Read by the project wizard, which fills its author field with this only while that
        // field is empty (`useProjectWizard`, the same rule the source language follows). It is
        // therefore a starting point and never an override: a project that already names someone
        // keeps its name however often this changes.
        key: "project.defaultAuthor",
        category: "general",
        scope: SettingScope.Global,
        type: SettingValueType.String,
        label: "Default author for new projects",
        labelKey: "settings.items.projectDefaultAuthor.label",
        description: "Fills the author field when a project is created. Existing projects keep what they were given.",
        descriptionKey: "settings.items.projectDefaultAuthor.description",
        defaultValue: "",
    },
    {
        // Read by the main process (VcsManager.resolveIdentity) for every commit and
        // checkpoint. Empty records UNCONFIGURED_IDENTITY; deliberately not the OS
        // account name, which is not Studio's to publish on the author's behalf.
        key: "versionControl.authorName",
        category: "versionControl",
        scope: SettingScope.Global,
        type: SettingValueType.String,
        label: "Author name",
        labelKey: "settings.items.versionControlAuthor.label",
        // Always editable, and the description says which projects it reaches.
        // `VcsManager.resolveIdentity` picks a session by the project's OWN remote, so a
        // project connected to no server records this whatever else the machine is signed
        // in to. It was closed while ANY session existed, which made it unreachable on a
        // machine with one server and a shelf of offline projects - and said, of every one
        // of them, that their revisions carried a name from a server they never reach.
        description: "Recorded on projects that are not connected to a server. Leave empty to record NarraLeaf Studio instead.",
        descriptionKey: "settings.items.versionControlAuthor.description",
        defaultValue: "",
    },
    {
        // Folded into the name by `composeVcsIdentity` before it reaches Lore, which stores ONE
        // identity string - so this is not a field the repository keeps apart, it is the
        // `Name <email>` half every other version-control tool writes. Not validated: an address
        // that is wrong in a way a regex would catch is still the author's to fix, and refusing
        // to record because of it would block committing rather than help.
        key: "versionControl.authorEmail",
        category: "versionControl",
        scope: SettingScope.Global,
        type: SettingValueType.String,
        label: "Author email",
        labelKey: "settings.items.versionControlAuthorEmail.label",
        // Always editable, for the reason given on the author name above.
        description: "Recorded next to the author name, as \"Name <email>\", on projects that are not connected to a server. Leave empty to record no address.",
        descriptionKey: "settings.items.versionControlAuthorEmail.description",
        defaultValue: "",
    },
];
