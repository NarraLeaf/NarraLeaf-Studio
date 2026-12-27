import { getAllAppSettings } from "@/lib/settings/registry";
import { SettingValueType } from "@/lib/settings/types";
import type { AppSettingDefinition } from "@/lib/settings/models";
import {
    isProtectedStateKey,
    isWorkspaceLayoutKey,
    NON_REGISTRY_PREFERENCE_KEYS,
    SERVER_WITHHELD_PREFERENCE_KEYS,
    UNEXPORTED_PREFERENCE_KEYS,
} from "@shared/constants/settingsScopes";
import type { SettingsValueSpec } from "@shared/utils/settingsDocument";

/**
 * Which keys "my settings" means, resolved against the live registry.
 *
 * The scope has to be computed here rather than listed in `@shared`: the registry is what knows
 * which settings this build actually has, and it is a renderer module (its entries carry preview
 * callbacks and i18n keys). What `@shared` holds is the parts the registry cannot know - the keys
 * that are preferences without having a row, and the keys that are not preferences at all.
 */

/** Entries that store a value. Actions and panels own their storage or have none. */
function isStored(setting: AppSettingDefinition): boolean {
    return setting.type !== SettingValueType.Action && setting.type !== SettingValueType.Custom;
}

/**
 * Every preference key: the registry's, plus the ones set by a gesture rather than a field.
 *
 * Panel-backed entries are included by key even though the panel owns the storage - the key is
 * still a preference, and a reset that skipped the keybinding overrides because their editor is a
 * table would be surprising in exactly the way a reset must not be.
 */
export function preferenceKeys(): string[] {
    const keys = new Set<string>();
    for (const setting of getAllAppSettings()) {
        if (setting.type === SettingValueType.Action) {
            continue;
        }
        keys.add(setting.key);
    }
    for (const key of NON_REGISTRY_PREFERENCE_KEYS) {
        keys.add(key);
    }
    // Belt and braces with the host's own refusal: nothing here should be protected, and if a
    // future key is both, the host's list wins and this keeps the UI from offering it.
    return [...keys].filter(key => !isProtectedStateKey(key));
}

/**
 * The preference keys an export writes: all of them, minus the two groups a settings file has no
 * business carrying. See `UNEXPORTED_PREFERENCE_KEYS` for which and why.
 *
 * Not parameterised. An exported file is a plain JSON document; a little configuration surface
 * governing what goes into it would be a second settings system serving one question.
 */
export function exportablePreferenceKeys(): string[] {
    const excluded = new Set(UNEXPORTED_PREFERENCE_KEYS);
    return preferenceKeys().filter(key => !excluded.has(key));
}

/**
 * Where a settings document came from, which decides how far it is believed.
 *
 * `file` is one the author picked from their own disk. `server` is one a Team server handed
 * back: written by whoever runs that server, and applied with one press.
 */
export type SettingsDocumentSource = "file" | "server";

/** The settings pane whose every row says where Studio downloads from, or through what. */
const NETWORK_CATEGORY = "network";

/**
 * The preference keys an import from this source reports and does not write.
 *
 * From anywhere: the keys an export leaves out. A document carrying one was not written by an
 * export, and what they hold - this machine's wallpaper, the name on the author's commits, the
 * id a server tells this installation from another by - is not a document's to set.
 *
 * From a server, also where downloads come from. See `SERVER_WITHHELD_PREFERENCE_KEYS` for why;
 * the registry is read as well as that list, so that a mirror added to the network pane later
 * is held back without anybody remembering to name it.
 */
export function importWithheldKeys(source: SettingsDocumentSource): string[] {
    const keys = new Set<string>(UNEXPORTED_PREFERENCE_KEYS);
    if (source === "server") {
        for (const key of SERVER_WITHHELD_PREFERENCE_KEYS) {
            keys.add(key);
        }
        for (const setting of getAllAppSettings()) {
            if (setting.category === NETWORK_CATEGORY || setting.type === SettingValueType.Source) {
                keys.add(setting.key);
            }
        }
    }
    return [...keys];
}

/** Preference keys in one settings category, for the per-category reset. */
export function preferenceKeysInCategory(category: string): string[] {
    return getAllAppSettings()
        .filter(setting => setting.category === category && setting.type !== SettingValueType.Action)
        .map(setting => setting.key)
        .filter(key => !isProtectedStateKey(key));
}

/**
 * The workspace's shape, as stored keys.
 *
 * Read out of the live store rather than declared, because these are per-project
 * (`ui.editor.session.project.<id>`) and there is no list of them anywhere but the store itself.
 */
export function workspaceLayoutKeys(stored: Record<string, unknown>): string[] {
    return Object.keys(stored).filter(key => isWorkspaceLayoutKey(key) && !isProtectedStateKey(key));
}

/** Map a registry entry's type onto what an import can check a value against. */
function specForSetting(setting: AppSettingDefinition): SettingsValueSpec {
    const base = { key: setting.key };
    switch (setting.type) {
        case SettingValueType.Boolean:
            return { ...base, kind: "boolean" };
        case SettingValueType.Number:
        case SettingValueType.Integer:
        case SettingValueType.Slider:
            return {
                ...base,
                kind: "number",
                ...(setting.min !== undefined ? { min: setting.min } : {}),
                ...(setting.max !== undefined ? { max: setting.max } : {}),
            };
        case SettingValueType.Enum:
            return { ...base, kind: "enum", ...(setting.options ? { options: setting.options } : {}) };
        case SettingValueType.Color:
            // Not `enum`: the presets are ids, but `allowCustomColor` stores a hex that is in no
            // option list, so checking membership would reject a value the picker itself wrote.
            return { ...base, kind: "string" };
        case SettingValueType.Font:
            // Same reason, one step further: the option list holds only the presets, and the
            // families beside them are whatever the EXPORTING machine had installed. Membership
            // would reject every one of them, which is most of what this setting can hold.
            return { ...base, kind: "string" };
        case SettingValueType.Source:
            // Same reason again: the options are the addresses Studio offers, and the whole point of
            // the type is that an author may store one it does not. `string` is the check that fits -
            // dropping to the `json` default below would let an import write a number where a URL
            // belongs, which is looser than these keys were before they became a `Source`.
            return { ...base, kind: "string" };
        case SettingValueType.String:
            return { ...base, kind: "string" };
        default:
            return { ...base, kind: "json" };
    }
}

/**
 * What an import is allowed to write, and how each value is checked.
 *
 * Keys outside this list are reported and skipped - see `planSettingsImport`.
 */
export function settingsValueSpecs(): SettingsValueSpec[] {
    const specs = getAllAppSettings()
        .filter(isStored)
        .map(specForSetting);
    // The panel-backed and gesture-set keys hold shapes the registry does not describe. Their own
    // readers normalize whatever they find (`normalizeRewriteRules`, `sanitizeKeybindingOverrides`,
    // `readBackgroundSettings`), which is what makes accepting them safe.
    const described = new Set(specs.map(spec => spec.key));
    for (const key of preferenceKeys()) {
        if (!described.has(key)) {
            specs.push({ key, kind: "json" });
        }
    }
    return specs;
}

