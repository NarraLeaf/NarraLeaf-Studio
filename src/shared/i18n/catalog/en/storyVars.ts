/**
 * `storyVars` - the Variables side panel.
 *
 * The section titles carry the ownership split the panel is built on: the two project scopes are
 * defined in the project (this panel writes them), the scene scope is declared in the story and only
 * mirrored here. `persistent` is the scope's name in the code and in the interface alike: the
 * blueprint editor, the help and Dev Mode all say "persistent", and "global" names the App logic
 * blueprint's own variables, so the two scopes cannot share it.
 *
 * There is no empty-state string, and there was one until the panel stopped being story-scoped: the
 * two project scopes always render, and the scene section is omitted rather than explained when no
 * scene is focused. The panel's title is `placeholders.moduleTitles.variables`, with the other
 * static modules', not here.
 */
export const storyVars = {
    // A boolean default reads as a value, in the words the snapshot panel uses for the same values.
    value: {
        true: "True",
        false: "False",
    },
    row: {
        nameAria: "Variable name",
        defaultName: "Variable",
        nameTaken: "A variable named \"{name}\" already exists. Saved and persistent variables cannot share a name",
        defaultPlaceholder: "default",
        defaultAria: "Default value",
        delete: "Delete variable",
        deleteConfirm: "Delete variable \"{name}\"?",
        deleteDetail: "Blueprint nodes that read or set it are cleared.",
        // Off in the sessions that cannot carry a removal - the ordinary one can. States what is
        // the case and what to do about it, and nothing about which documents are involved.
        deleteUnavailable: "The interface documents could not be read, so this variable cannot be removed for now.",
    },
    scene: {
        title: "Scene variables",
        hint: "Declared in the story with /local. Click a row to go to it.",
    },
    saved: {
        title: "Saved variables",
        hint: "Kept in each save file: loading a save brings back the value it was saved with.",
    },
    persistent: {
        title: "Persistent variables",
        hint: "Kept outside the save files: one value for every save, unchanged by loading.",
    },
} as const;
