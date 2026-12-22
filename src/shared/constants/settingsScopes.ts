/**
 * Which global-state keys are preferences, and which are something else living in the same file.
 *
 * `global.json` is one store holding four different kinds of thing: preferences, the project
 * history, per-project editor sessions, and per-project statistics. A real profile here measured
 * 96 keys, of which only about 30 are preferences. So "reset my settings" and "export my settings"
 * cannot be expressed as "everything in the store" - they need a declared scope, which is this
 * file.
 *
 * Patterns are prefixes, matched with `startsWith`, plus exact ids. Deliberately not globs: every
 * grouping here is a literal namespace the writer chose, and a pattern language would invite
 * cleverness where a list is clearer.
 */

/**
 * Never deletable, whatever a caller asks for. Enforced in the main process, so a renderer bug
 * cannot take these with it.
 *
 * - `app.recentProjects` is the project history. Losing it is not a preference reset; on macOS it
 *   also carries the security-scoped bookmarks that make those projects openable at all.
 * - `stats.project.*` is the writing history, active time and build history of every project.
 *   There is already a deliberate, separately-confirmed action for erasing it
 *   (`dashboard.clearAllStats`), which is where that decision belongs.
 */
export const PROTECTED_STATE_KEYS: readonly string[] = [
    "app.recentProjects",
];

export const PROTECTED_STATE_KEY_PREFIXES: readonly string[] = [
    "stats.project.",
];

export function isProtectedStateKey(key: string): boolean {
    return (
        PROTECTED_STATE_KEYS.includes(key) ||
        PROTECTED_STATE_KEY_PREFIXES.some(prefix => key.startsWith(prefix))
    );
}

/**
 * Keys only the main process writes. A renderer may neither set nor delete them.
 *
 * Not preferences and not history: each one decides whose credential a request carries or where
 * it is sent. The server sign-ins hold the address a stored token is presented to, and a renderer
 * able to rewrite that address could have the token sent anywhere; the session uses decide which
 * project acts as which account, and a renderer able to write a row would be answering the
 * question the author is asked. The sealed tokens are ciphertext, but a renderer that could replace
 * one could swap in a token of its own choosing.
 *
 * Enforced by the host's global-state handlers, which refuse these by name. The main process
 * writes them through its own store and is not affected.
 */
export const MAIN_OWNED_STATE_KEYS: readonly string[] = [
    "versionControl.serverSessions",
    "versionControl.serverTokens",
    "versionControl.serverRefreshTokens",
    "versionControl.serverSessionProjects",
];

/**
 * Keys whose value never crosses to a renderer at all.
 *
 * Sealed tokens are ciphertext, and still nothing outside the main process has a use for them:
 * the one reader is the process that can unseal them. Reads answer as though the key were unset.
 */
export const MAIN_ONLY_STATE_KEYS: readonly string[] = [
    "versionControl.serverTokens",
    "versionControl.serverRefreshTokens",
];

/**
 * The settings a Dev Mode window is told: how Studio's frame around the game is drawn and worded.
 *
 * A preview's page runs the game as well as that frame, so it is told these and no others (see
 * `windowStateReach.ts` in the main process, which also lets it at its own project's breakpoints).
 * Each one has a reader in the Dev Mode bundle: the language and the command language
 * (`i18n/bootstrap`), developer mode (`developer/developerMode`), the zoom (`zoom`), and the
 * accent, interface font, reduced motion and tooltip delay (`appearance`).
 */
export const PREVIEW_READABLE_STATE_KEYS: readonly string[] = [
    "app.language",
    "app.developerMode",
    "editor.localizedCommands",
    "ui.zoomPercent",
    "ui.accentColor",
    "ui.fontFamily",
    "ui.reduceMotion",
    "ui.tooltipDelay",
];

export function isMainOwnedStateKey(key: string): boolean {
    return MAIN_OWNED_STATE_KEYS.includes(key);
}

export function isMainOnlyStateKey(key: string): boolean {
    return MAIN_ONLY_STATE_KEYS.includes(key);
}

/**
 * Where the workspace keeps its shape: dock visibility and widths, panel order, which editor tabs
 * were open per project, the UI editor's viewport and outline state.
 *
 * Its own reset scope rather than part of the preferences one, because "my panels went weird" and
 * "put my preferences back" are different requests and answering one with the other is how a
 * reset button becomes something people are afraid of.
 *
 * `debug.breakpoints.*` sits here for the same reason `ui.editor.session` does: it is per-project
 * editor session state, not a preference and not something the author would miss the way they
 * would miss their project history.
 */
export const WORKSPACE_LAYOUT_KEY_PREFIXES: readonly string[] = [
    "ui.leftSidebar.",
    "ui.rightSidebar.",
    "ui.bottomPanel.",
    // The widths of the sidebars inside editors (the UI outline, the blueprint layer panel...).
    "ui.editorSidebar.",
    "ui.editor.session",
    "ui.versionRail.",
    "uiEditor.",
    "debug.breakpoints.",
];

export const WORKSPACE_LAYOUT_KEYS: readonly string[] = [
    "ui.compactMode",
];

export function isWorkspaceLayoutKey(key: string): boolean {
    return (
        WORKSPACE_LAYOUT_KEYS.includes(key) ||
        WORKSPACE_LAYOUT_KEY_PREFIXES.some(prefix => key.startsWith(prefix))
    );
}

/**
 * Preferences with no row in the settings registry, which therefore have to be named here for
 * reset and export to see them.
 *
 * Each is a real preference the product reads - they are absent from the registry because they
 * are set by a gesture rather than by a field (the Run button's dropdown, the background dialog,
 * the star on an action), not because they are internal state.
 */
export const NON_REGISTRY_PREFERENCE_KEYS: readonly string[] = [
    "ui.runMode",
    "ui.backgroundImage",
    "ui.backgroundOpacity",
    "ui.backgroundFill",
    "ui.backgroundAnchor",
    "ui.backgroundBlur",
    "ui.backgroundEditorFill",
    "ui.backgroundEditorOpacity",
    "ui.backgroundSidebarFill",
    "ui.backgroundSidebarOpacity",
    "ui.backgroundFrameFill",
    "ui.backgroundFrameOpacity",
    "story.actionCreator.starredActionIds",
];

/**
 * Preferences an export leaves out. Two groups, two reasons, no option to include them.
 *
 * There is deliberately no toggle: an exported settings file is a plain JSON document, and a
 * second little configuration surface governing what goes into it is more machinery than the
 * question deserves. Both groups are things the receiving machine is better off without.
 *
 * - **The wallpaper.** `ui.backgroundImage` is a file NAME inside this profile's background cache,
 *   never a path, so on another machine it names a file that does not exist; the other keys
 *   only describe how that missing picture would be painted. Carrying the picture itself would
 *   mean putting megabytes of base64 in a settings file, which is not what a settings file is.
 * - **The identity.** The name and address recorded on commits are the author's, not the
 *   installation's, and an exported file is the kind of thing that gets attached to an issue.
 */
export const UNEXPORTED_PREFERENCE_KEYS: readonly string[] = [
    "ui.backgroundImage",
    "ui.backgroundOpacity",
    "ui.backgroundFill",
    "ui.backgroundAnchor",
    "ui.backgroundBlur",
    "ui.backgroundEditorFill",
    "ui.backgroundEditorOpacity",
    "ui.backgroundSidebarFill",
    "ui.backgroundSidebarOpacity",
    "ui.backgroundFrameFill",
    "ui.backgroundFrameOpacity",
    "versionControl.authorName",
    "versionControl.authorEmail",
    // Also the identity, for the same reason and one more of its own. The label is what
    // collaborators see this machine called, which is as personal as a host name; the id
    // is what a Team server tells one installation from another by, and two machines
    // sharing one would be two windows claiming to be the same window.
    "team.machineLabel",
    "team.installationId",
];

/**
 * Preferences a document that came from a server is never allowed to write.
 *
 * Every one of these says where this installation downloads from, or through what: the plugin
 * and template registries, the mirrors a build fetches Electron, the installer tooling and the
 * compiler from, the table that rewrites download addresses, the proxy switch, and the two
 * choices of source. What is fetched from those addresses is then run - a plugin, a toolchain,
 * Studio's own update - so whoever writes them chooses what runs on this machine.
 *
 * A settings document kept on a server is written by whoever runs that server, or has got into
 * it, and restoring one is a single press. That is a fine way to move a theme and a bad way to
 * be told where to download executables, so a restore leaves these as they are on this machine
 * and says so beside each. A file the author picked from their own disk still carries them: it
 * is theirs, and moving a mirror to a second machine is what it is for.
 *
 * Literals rather than the constants each key is declared under, so that this file goes on
 * importing nothing; `settingsScope.test.ts` holds them equal. The renderer adds to this list
 * whatever else its registry files under the network pane or types as a download source, which
 * is what covers a mirror added after this was written.
 */
export const SERVER_WITHHELD_PREFERENCE_KEYS: readonly string[] = [
    "network.useSystemProxy",
    "network.storeSource",
    "network.downloadRewrites",
    "plugins.registryUrl",
    "uiTemplates.registryUrl",
    "build.electronMirror",
    "build.electronBuilderBinariesMirror",
    "build.zigMirror",
    "app.updateSource",
];
