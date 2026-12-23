/**
 * Locale registry for NarraLeaf Studio.
 *
 * Adding a language:
 *   1. Append its code to {@link SUPPORTED_LOCALES}.
 *   2. Add an entry to {@link LOCALE_META} (native/English name, BCP-47 tag, dir).
 *   3. Create `src/shared/i18n/catalog/<code>/` - one file per namespace, each typed with
 *      `satisfies LocaleNamespace<"…">` - plus its `index.ts` (`satisfies LocaleMessages`).
 *   4. Register that catalog in `src/shared/i18n/catalog/index.ts`.
 * Everything else (settings picker, bootstrap, formatters) reads from here, so
 * no other file needs editing. `catalog/parity.test.ts` then requires the new
 * catalog to translate every English key, so step 3 is not optional in practice.
 */

import { matchPreferredLocale, type OfferedLocale } from "./preferredLocale";
import { getOverlayMeta, listOverlayLocales } from "./registry";

export const SUPPORTED_LOCALES = ["zh", "zh-Hant", "en", "ja"] as const;

/** The built-in locale union. Used for typed catalog authoring and the baseline maps. */
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/**
 * The dynamic public locale type. Any string may be an active locale at runtime
 * because plugins register additional locales (see {@link registry}). Use this
 * wherever an *active* / user-selected locale is handled; use {@link Locale}
 * only for the static built-in baseline.
 */
export type LocaleCode = string;

/** Source of truth: every key exists here. Other locales may be partial. */
export const SOURCE_LOCALE: Locale = "en";

/** Resolves any key missing from the active locale. */
export const FALLBACK_LOCALE: Locale = "en";

/** Applied when no preference is stored or the stored value is unknown. */
export const DEFAULT_LOCALE: Locale = "en";

export interface LocaleMeta {
    /** Endonym shown in language pickers. Never translated. */
    nativeName: string;
    /** English name, for docs and logs. */
    englishName: string;
    /** BCP-47 tag handed to the `Intl.*` APIs for this locale. */
    intl: string;
    /** Writing direction of the script. */
    dir: "ltr" | "rtl";
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
    zh: { nativeName: "简体中文", englishName: "Chinese (Simplified)", intl: "zh-CN", dir: "ltr" },
    "zh-Hant": { nativeName: "繁體中文", englishName: "Chinese (Traditional)", intl: "zh-TW", dir: "ltr" },
    en: { nativeName: "English", englishName: "English", intl: "en-US", dir: "ltr" },
    ja: { nativeName: "日本語", englishName: "Japanese", intl: "ja-JP", dir: "ltr" },
};

/** Whether `value` is one of the static built-in locales. */
export function isLocale(value: unknown): value is Locale {
    return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Every locale code available right now: the built-in baseline plus plugin overlays. */
export function getRegisteredLocales(): LocaleCode[] {
    const seen = new Set<string>(SUPPORTED_LOCALES);
    const all: LocaleCode[] = [...SUPPORTED_LOCALES];
    for (const code of listOverlayLocales()) {
        if (!seen.has(code)) {
            seen.add(code);
            all.push(code);
        }
    }
    return all;
}

/** Whether `value` is a currently registered locale (built-in or plugin-provided). */
export function isRegisteredLocale(value: unknown): value is LocaleCode {
    return typeof value === "string" && getRegisteredLocales().includes(value);
}

const DEFAULT_META_DIR: LocaleMeta["dir"] = "ltr";

/**
 * Resolve display/formatting metadata for any locale code. Built-in locales use
 * {@link LOCALE_META}; plugin locales use their registered overlay meta, filled
 * with safe defaults (endonym = code, `intl` tag = code, `ltr`). Never throws on
 * an unknown code, unlike direct `LOCALE_META[code]` indexing.
 */
export function getLocaleMeta(code: LocaleCode): LocaleMeta {
    if (isLocale(code)) {
        return LOCALE_META[code];
    }
    const overlay = getOverlayMeta(code);
    return {
        nativeName: overlay?.nativeName ?? code,
        englishName: overlay?.englishName ?? overlay?.nativeName ?? code,
        intl: overlay?.intl ?? code,
        dir: overlay?.dir ?? DEFAULT_META_DIR,
    };
}

/**
 * Coerce an arbitrary stored/env value to an available locale. A built-in code passes through
 * unchanged. Other tags are matched against the built-in catalogs first and plugin overlays second,
 * so a region or script tag reaches the built-in language that serves it ("zh-TW", "zh-HK" and
 * "zh-Hant" reach "zh-Hant"; "zh-CN", "zh-Hans" and bare "zh" reach "zh"). A plugin locale survives
 * only when no built-in catalog serves the tag. Unknown/garbage input falls back to
 * {@link DEFAULT_LOCALE}.
 */
export function normalizeLocale(value: unknown): LocaleCode {
    if (isLocale(value)) {
        return value;
    }
    if (typeof value === "string") {
        const matched = matchCatalogLocale([value]);
        if (matched) {
            return matched;
        }
        const primary = value.toLowerCase().split(/[-_]/)[0];
        if (isRegisteredLocale(primary)) {
            return primary;
        }
    }
    return DEFAULT_LOCALE;
}

/**
 * Pick a locale out of a machine's ORDERED language preferences — what to show someone who has
 * never chosen a language.
 *
 * Different from {@link normalizeLocale} in the one way that matters: a list is a preference
 * order, so this walks it and takes the first entry Studio actually has. Normalizing only the
 * head would answer {@link DEFAULT_LOCALE} for a machine that asked for French and then Chinese,
 * which throws away the second half of what it said.
 *
 * Shared because both processes need the same answer from different sources — the renderer reads
 * `navigator.languages`, the main process reads `app.getPreferredSystemLanguages()` — and two
 * implementations of "which language is this machine in" is two answers waiting to disagree.
 *
 * A language a plugin contributes is matched by BCP-47 fallback rather than as text, the way the
 * built-in ones always effectively were: a `zh-TW` machine finds a pack registered as `zh-Hant`, a
 * `zh-Hant` machine one registered as `zh-TW`, and an `fr-CA` one a pack registered as `fr-FR`. The
 * built-in catalogs are offered first and win whenever they can answer, because they are complete
 * and a pack may not be - a pack is picked only for a reader none of them serves in their own
 * script. The built-in `zh` is Simplified Chinese (`zh-CN`) and `zh-Hant` is Traditional
 * Chinese (`zh-TW`), so a `zh-TW` machine reaches the built-in Traditional catalog before any
 * plugin pack. See {@link matchPreferredLocale}.
 *
 * A shipped game's main process calls {@link pickPreferredLocale} directly against its own
 * four-language table: it needs the same answer for those four and must not pull the catalog
 * in to get it.
 */
export function resolvePreferredLocale(tags: readonly string[]): LocaleCode {
    return matchCatalogLocale(tags) ?? DEFAULT_LOCALE;
}

/**
 * The language Studio has a catalogue for that serves an ordered list of language tags, matched the
 * way {@link resolvePreferredLocale} matches them, or null when none does.
 *
 * For a question that has its own answer when Studio speaks none of the reader's languages - the
 * words a new widget is given in a project written in a language Studio has no catalogue for keep
 * the interface's language, rather than turning English.
 */
export function matchCatalogLocale(tags: readonly string[]): LocaleCode | null {
    const builtIn: OfferedLocale<LocaleCode>[] = SUPPORTED_LOCALES.map(code => ({
        code,
        tags: [code, LOCALE_META[code].intl],
    }));
    const contributed: OfferedLocale<LocaleCode>[] = listOverlayLocales()
        .filter(code => !isLocale(code))
        .map(code => {
            const intl = getOverlayMeta(code)?.intl;
            return { code, tags: intl ? [code, intl] : [code] };
        });
    const matched = matchPreferredLocale<LocaleCode>(tags, [builtIn, contributed], "");
    return matched || null;
}
