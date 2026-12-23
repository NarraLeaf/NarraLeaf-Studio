/**
 * Single source of truth for how groups are shown where a character is picked
 * (`editor.characterListGrouping`).
 *
 * Shared between the settings registry (`appSettings.ts`) and everything that offers the cast for
 * picking - the story editor's candidate menus and the voice table's speaker filter - so the key, its
 * values and its default never drift apart.
 *
 * Comments in English per project convention.
 */

/**
 * How a list of characters is arranged where one is picked.
 *
 *  - `"grouped"` — the ungrouped cast first, then each cast group under its name, in the order the
 *    Characters panel files them. One filing, wherever a character is looked for.
 *  - `"all"` — every character in one flat list, in the order the project holds them. What a small
 *    cast wants, and what a search-as-you-type reaches for: nothing between the names.
 */
export type CharacterListGrouping = "grouped" | "all";

/**
 * What the author chooses: the two arrangements above, or `"submenus"` - grouped, and in a menu each
 * cast group and asset folder is one entry whose contents open in a column beside it. A list that is
 * not a menu shows `"submenus"` as `"grouped"`.
 */
export type CharacterListLayout = "submenus" | CharacterListGrouping;

/** Global-state key the preference is stored under. */
export const CHARACTER_LIST_GROUPING_KEY = "editor.characterListGrouping" as const;

/** The values, in the order the settings page offers them. */
export const CHARACTER_LIST_LAYOUT_OPTIONS: readonly CharacterListLayout[] = ["submenus", "grouped", "all"];

/**
 * Submenus by default.
 *
 * A menu is opened to take one name, and a cast or an asset library large enough to be filed is a long
 * list to scroll past for it. One entry per group or folder says where everything is; the arrow onto
 * it shows what, and typing reaches anything directly. A project that files nothing sees no
 * difference between the three.
 */
export const CHARACTER_LIST_LAYOUT_DEFAULT: CharacterListLayout = "submenus";

/** Narrow an unknown stored value to a layout, falling back to the default. */
export function resolveCharacterListLayout(stored: unknown): CharacterListLayout {
    return CHARACTER_LIST_LAYOUT_OPTIONS.includes(stored as CharacterListLayout)
        ? stored as CharacterListLayout
        : CHARACTER_LIST_LAYOUT_DEFAULT;
}

/** The arrangement a stored value asks for, for a list that has no submenus. */
export function resolveCharacterListGrouping(stored: unknown): CharacterListGrouping {
    return resolveCharacterListLayout(stored) === "all" ? "all" : "grouped";
}

/** Whether a stored value asks candidate menus to open groups and folders beside them. */
export function resolveGroupSubmenus(stored: unknown): boolean {
    return resolveCharacterListLayout(stored) === "submenus";
}
