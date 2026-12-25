import { describe, expect, it } from "vitest";
import type { StoryRichRun, StoryTextSegment } from "../types/story/document";
import {
    countSegmentInterpolations,
    hashSourceText,
    isSourceHashStale,
    parseTranslatedRuns,
    parseTranslatedText,
    segmentHasMarkup,
    serializeSegmentMarkupText,
    serializeSegmentSourceText,
    validateMarkupParity,
} from "./localizationText";
import {
    findLocaleFallbackConflict,
    matchSystemLocale,
    normalizeLocalizationConfiguration,
    normalizeLocalizationDocument,
    resolveLocaleChain,
} from "../types/localization";

function segment(partial: Partial<StoryTextSegment>): StoryTextSegment {
    return {
        textId: "text-1",
        value: "",
        role: "dialogue",
        ...partial,
    };
}

describe("serializeSegmentSourceText", () => {
    it("returns the plain value for segments without rich runs", () => {
        expect(serializeSegmentSourceText(segment({ value: "Hello" }))).toBe("Hello");
    });

    it("concatenates text runs and numbers interpolations, skipping pauses", () => {
        const source = segment({
            value: "ignored projection",
            rich: [
                { text: "Hi, " },
                { interpolation: { kind: "variable", target: { scope: "persistent", variableId: "name" } } },
                { pause: true },
                { text: "! Score: ", marks: { bold: true } },
                { interpolation: { kind: "blueprint", blueprintId: "bp-1" } },
            ],
        });
        expect(serializeSegmentSourceText(source)).toBe("Hi, {0}! Score: {1}");
        expect(countSegmentInterpolations(source)).toBe(2);
    });

    it("does not change when only marks change (styling must not invalidate translations)", () => {
        const plain = segment({ rich: [{ text: "Stop" }] });
        const bold = segment({ rich: [{ text: "Stop", marks: { bold: true } }] });
        expect(serializeSegmentSourceText(plain)).toBe(serializeSegmentSourceText(bold));
    });
});

describe("source hash staleness", () => {
    it("matches for identical text and differs after an edit", () => {
        const hash = hashSourceText("Hello");
        expect(isSourceHashStale(hash, "Hello")).toBe(false);
        expect(isSourceHashStale(hash, "Hello!")).toBe(true);
    });
});

describe("parseTranslatedText", () => {
    it("splits literal chunks and numbered placeholders", () => {
        expect(parseTranslatedText("你好，{0}！得分 {1}")).toEqual([
            { kind: "text", text: "你好，" },
            { kind: "placeholder", index: 0 },
            { kind: "text", text: "！得分 " },
            { kind: "placeholder", index: 1 },
        ]);
    });

    it("passes through text without placeholders", () => {
        expect(parseTranslatedText("plain")).toEqual([{ kind: "text", text: "plain" }]);
    });

    it("ignores non-numeric braces", () => {
        expect(parseTranslatedText("{name} {0}")).toEqual([
            { kind: "text", text: "{name} " },
            { kind: "placeholder", index: 0 },
        ]);
    });
});

describe("normalizeLocalizationConfiguration", () => {
    it("returns the disabled default for malformed input", () => {
        expect(normalizeLocalizationConfiguration(undefined)).toEqual({ sourceLocale: "", locales: [] });
        expect(normalizeLocalizationConfiguration("nope")).toEqual({ sourceLocale: "", locales: [] });
    });

    it("drops invalid codes, duplicates, and self-fallbacks; clears unknown source", () => {
        const normalized = normalizeLocalizationConfiguration({
            sourceLocale: "missing",
            locales: [
                { code: "zh-CN", displayName: "简体中文" },
                { code: "zh-CN", displayName: "dup" },
                { code: "bad code", displayName: "x" },
                { code: "en", displayName: "  ", fallback: "en" },
                { code: "ja", displayName: "日本語", fallback: "en" },
            ],
        });
        expect(normalized.sourceLocale).toBe("");
        expect(normalized.locales).toEqual([
            { code: "zh-CN", displayName: "简体中文" },
            { code: "en", displayName: "en" },
            { code: "ja", displayName: "日本語", fallback: "en" },
        ]);
    });

    it("keeps a valid source that exists in the locale list", () => {
        const normalized = normalizeLocalizationConfiguration({
            sourceLocale: "zh-CN",
            locales: [{ code: "zh-CN", displayName: "简体中文" }],
        });
        expect(normalized.sourceLocale).toBe("zh-CN");
    });
});

describe("normalizeLocalizationDocument", () => {
    it("degrades malformed input to an empty document", () => {
        const document = normalizeLocalizationDocument(null, "en");
        expect(document.locale).toBe("en");
        expect(document.units).toEqual({});
    });

    it("keeps valid units and drops malformed ones", () => {
        const document = normalizeLocalizationDocument({
            units: {
                a: { target: "Hello", sourceHash: "fnv1a:1", status: "translated", note: "n" },
                b: { target: 42 },
                c: { target: "Hi", status: "bogus" },
            },
        }, "en");
        expect(document.units).toEqual({
            a: { target: "Hello", sourceHash: "fnv1a:1", status: "translated", note: "n" },
            c: { target: "Hi", sourceHash: "", status: "untranslated" },
        });
    });
});

describe("matchSystemLocale", () => {
    const locales = [
        { code: "zh-CN", displayName: "简体中文" },
        { code: "en", displayName: "English" },
        { code: "pt-BR", displayName: "Português (Brasil)" },
    ];

    it("skips candidates the project cannot serve, and matches case-insensitively", () => {
        expect(matchSystemLocale(locales, ["fr-FR", "ZH-cn"])).toBe("zh-CN");
    });

    it("falls back to prefix matches in both directions", () => {
        expect(matchSystemLocale(locales, ["en-US"])).toBe("en");
        expect(matchSystemLocale(locales, ["pt"])).toBe("pt-BR");
    });

    it("prefers the player's first candidate even when a later one matches exactly", () => {
        // A Chinese player's `navigator.languages` on a project offering zh/en/ja: "zh-CN" only
        // matches `zh` by prefix, "ja" matches exactly. The prefix hit on the language they put
        // first has to win, or the game reads Japanese to a Chinese speaker.
        const project = [
            { code: "zh", displayName: "中文" },
            { code: "en", displayName: "English" },
            { code: "ja", displayName: "日本語" },
        ];
        expect(matchSystemLocale(project, ["zh-CN", "zh-Hans-CN", "en-US", "ja"])).toBe("zh");
    });

    it("returns null when nothing matches", () => {
        expect(matchSystemLocale(locales, ["ja-JP", "ko"])).toBeNull();
        expect(matchSystemLocale(locales, [])).toBeNull();
    });

    describe("Chinese named by script on one side and by region on the other", () => {
        // A project, and the system list on Windows and macOS, name Chinese by script; a Linux
        // locale, and the Chromium locale that leads `navigator.languages`, name it by region.
        const byScript = [
            { code: "en", displayName: "English" },
            { code: "zh-Hans", displayName: "简体中文" },
            { code: "zh-Hant", displayName: "繁體中文" },
        ];

        it.each([
            ["zh-CN", "zh-Hans"],
            ["zh-SG", "zh-Hans"],
            ["zh-MY", "zh-Hans"],
            ["zh_CN", "zh-Hans"],
            ["zh-TW", "zh-Hant"],
            ["zh-HK", "zh-Hant"],
            ["zh-MO", "zh-Hant"],
        ])("serves a system that says %s the project's %s", (system, expected) => {
            // What a Linux system's list is made of: region only, no script.
            expect(matchSystemLocale(byScript, [system, "en-US"])).toBe(expected);
        });

        it("serves a project that names Chinese by region to a system that names it by script", () => {
            const byRegion = [
                { code: "en", displayName: "English" },
                { code: "zh-CN", displayName: "简体中文" },
                { code: "zh-TW", displayName: "繁體中文" },
            ];
            expect(matchSystemLocale(byRegion, ["zh-Hans-CN", "en-US"])).toBe("zh-CN");
            expect(matchSystemLocale(byRegion, ["zh-Hant-HK", "en-US"])).toBe("zh-TW");
            expect(matchSystemLocale(byRegion, ["zh-Hant", "en-US"])).toBe("zh-TW");
        });

        it("does not hand a reader of one script the other", () => {
            // Two languages to a reader, as a project that lists them separately says.
            const simplifiedOnly = [{ code: "en", displayName: "English" }, { code: "zh-Hans", displayName: "简体中文" }];
            expect(matchSystemLocale(simplifiedOnly, ["zh-TW", "en-US"])).toBe("en");
            expect(matchSystemLocale(simplifiedOnly, ["zh-HK"])).toBeNull();
        });

        it("still keeps to the player's order: a script match on the first language beats an exact one on a later", () => {
            expect(matchSystemLocale(byScript, ["zh-CN", "en"])).toBe("zh-Hans");
        });

        it("still prefers the exact and the prefix match within one language", () => {
            const both = [{ code: "zh-Hant", displayName: "繁體中文" }, { code: "zh-TW", displayName: "台灣" }];
            expect(matchSystemLocale(both, ["zh-TW"])).toBe("zh-TW");
            const bare = [{ code: "zh-Hans", displayName: "简体中文" }, { code: "zh", displayName: "中文" }];
            expect(matchSystemLocale(bare, ["zh-HK"])).toBe("zh");
        });
    });
});

describe("resolveLocaleChain", () => {
    const config = {
        sourceLocale: "zh-CN",
        locales: [
            { code: "zh-CN", displayName: "简体中文" },
            { code: "zh-TW", displayName: "繁體中文", fallback: "zh-CN" },
            { code: "yue", displayName: "粵語", fallback: "zh-TW" },
            { code: "a", displayName: "a", fallback: "b" },
            { code: "b", displayName: "b", fallback: "a" },
        ],
    };

    it("walks fallbacks and stops before the source locale", () => {
        expect(resolveLocaleChain(config, "yue")).toEqual(["yue", "zh-TW"]);
    });

    it("is cycle-safe", () => {
        expect(resolveLocaleChain(config, "a")).toEqual(["a", "b"]);
    });

    it("returns empty for the source locale itself", () => {
        expect(resolveLocaleChain(config, "zh-CN")).toEqual([]);
    });
});

describe("findLocaleFallbackConflict", () => {
    // en is the source language. zh-TW -> zh-CN is the legitimate chain the guard must not touch.
    const config = {
        sourceLocale: "en",
        locales: [
            { code: "en", displayName: "English" },
            { code: "zh-CN", displayName: "简体中文" },
            { code: "zh-TW", displayName: "繁體中文", fallback: "zh-CN" },
            { code: "ja", displayName: "日本語" },
            { code: "ko", displayName: "한국어" },
        ],
    };

    it("allows clearing the fallback", () => {
        expect(findLocaleFallbackConflict(config, "ja", "")).toBeNull();
    });

    it("allows a fallback that ends at the source language", () => {
        expect(findLocaleFallbackConflict(config, "ja", "en")).toBeNull();
    });

    it("allows extending a legitimate chain (zh-TW -> zh-CN -> source)", () => {
        // zh-CN has no fallback of its own, so this is the chain the panel is meant to build.
        expect(findLocaleFallbackConflict(config, "zh-TW", "zh-CN")).toBeNull();
        // And one more hop onto it stays legitimate.
        expect(findLocaleFallbackConflict(config, "ja", "zh-TW")).toBeNull();
    });

    it("rejects self-reference", () => {
        expect(findLocaleFallbackConflict(config, "ja", "ja")).toBe("self");
    });

    it("rejects a language the project does not have", () => {
        expect(findLocaleFallbackConflict(config, "ja", "fr")).toBe("unknown");
    });

    it("rejects the edge that closes a 2-cycle", () => {
        // zh-TW already falls back to zh-CN, so zh-CN -> zh-TW would loop.
        expect(findLocaleFallbackConflict(config, "zh-CN", "zh-TW")).toBe("cycle");
    });

    it("rejects the edge that closes a 3-cycle", () => {
        const chained = {
            sourceLocale: "en",
            locales: [
                { code: "en", displayName: "English" },
                { code: "a", displayName: "a", fallback: "b" },
                { code: "b", displayName: "b", fallback: "c" },
                { code: "c", displayName: "c" },
            ],
        };
        expect(findLocaleFallbackConflict(chained, "c", "a")).toBe("cycle");
        expect(findLocaleFallbackConflict(chained, "c", "b")).toBe("cycle");
    });

    it("terminates on a cycle that does not involve the edited language", () => {
        // A loop hand-edited into the file elsewhere must not hang the walk, and must not be
        // reported against a language that is not part of it.
        const corrupt = {
            sourceLocale: "en",
            locales: [
                { code: "en", displayName: "English" },
                { code: "a", displayName: "a", fallback: "b" },
                { code: "b", displayName: "b", fallback: "a" },
                { code: "ja", displayName: "日本語" },
            ],
        };
        expect(findLocaleFallbackConflict(corrupt, "ja", "a")).toBeNull();
    });

    it("stops at the source language instead of following its fallback", () => {
        // The source text is the compiled default, so nothing past it is ever read - a fallback
        // stored on the source language cannot make a chain loop.
        const sourceWithFallback = {
            sourceLocale: "en",
            locales: [
                { code: "en", displayName: "English", fallback: "ja" },
                { code: "ja", displayName: "日本語" },
            ],
        };
        expect(findLocaleFallbackConflict(sourceWithFallback, "ja", "en")).toBeNull();
    });
});

/** A line with one styled span, one pause, one event and one interpolation - one of each shape. */
function markedSegment(): StoryTextSegment {
    return segment({
        value: "I decided last year.",
        rich: [
            { text: "I " },
            { text: "decided", marks: { emphasis: "dot", bold: true } },
            { pause: 400 },
            { text: " last " },
            { event: { sound: { assetId: "asset-se" } } },
            { text: "year, " },
            { interpolation: { kind: "variable", target: { scope: "saved", variableId: "name" } } },
            { text: "." },
        ],
    });
}

describe("serializeSegmentMarkupText", () => {
    it("tags every styled span and every zero-width token by run index", () => {
        expect(serializeSegmentMarkupText(markedSegment())).toBe("I ‹1›decided‹/1›‹2/› last ‹4/›year, {0}.");
    });

    it("is identical to the hashed serialization when there is nothing to tag", () => {
        const plain = segment({ value: "Hello {0}", rich: [{ text: "Hello " }, { interpolation: { kind: "blueprint", blueprintId: "bp" } }] });
        expect(serializeSegmentMarkupText(plain)).toBe(serializeSegmentSourceText(plain));
        expect(segmentHasMarkup(plain)).toBe(false);
        expect(segmentHasMarkup(markedSegment())).toBe(true);
    });

    it("leaves the hashed serialization alone, so tagging a line does not go stale", () => {
        const source = markedSegment();
        expect(serializeSegmentSourceText(source)).toBe("I decided last year, {0}.");
    });

    it("carries an inline image as a standalone zero-width tag, never as source text", () => {
        const source = segment({
            value: "AB",
            rich: [
                { text: "A" },
                { image: { assetId: "img-star", alt: "star" } },
                { text: "B" },
            ],
        });
        expect(serializeSegmentSourceText(source)).toBe("AB");
        expect(serializeSegmentMarkupText(source)).toBe("A‹1/›B");
        expect(segmentHasMarkup(source)).toBe(true);
        // A line that is only an image still needs a markup row; it has no plain text of its own.
        expect(serializeSegmentMarkupText(segment({
            value: "",
            rich: [{ image: { assetId: "img-star" } }],
        }))).toBe("‹0/›");
    });
});

describe("parseTranslatedRuns", () => {
    const runs = markedSegment().rich ?? [];

    it("carries a tagged span's marks onto the characters the translation put inside it", () => {
        expect(parseTranslatedRuns("私が‹1›去年‹/1›決めた。", runs)).toEqual([
            { kind: "text", text: "私が" },
            { kind: "text", text: "去年", runIndex: 1 },
            { kind: "text", text: "決めた。" },
        ]);
    });

    it("drops a zero-width run in wherever the translation names it", () => {
        expect(parseTranslatedRuns("‹2/›決めた", runs)).toEqual([
            { kind: "run", runIndex: 2 },
            { kind: "text", text: "決めた" },
        ]);
        expect(parseTranslatedRuns("決めた‹4/›", runs)).toEqual([
            { kind: "text", text: "決めた" },
            { kind: "run", runIndex: 4 },
        ]);
        // The bare spelling, from before the self-closing one existed, still lands on the same run.
        expect(parseTranslatedRuns("‹2›決めた", runs)).toEqual([
            { kind: "run", runIndex: 2 },
            { kind: "text", text: "決めた" },
        ]);
    });

    it("still reads interpolation placeholders, inside a span and out", () => {
        expect(parseTranslatedRuns("{0}は‹1›決めた‹/1›", runs)).toEqual([
            { kind: "placeholder", index: 0 },
            { kind: "text", text: "は" },
            { kind: "text", text: "決めた", runIndex: 1 },
        ]);
    });

    it("renders the characters plainly for every way a tag can be wrong", () => {
        // A run this line does not have.
        expect(parseTranslatedRuns("a‹9›b‹/9›c", runs)).toEqual([{ kind: "text", text: "abc" }]);
        // A closing tag with nothing open.
        expect(parseTranslatedRuns("a‹/1›b", runs)).toEqual([{ kind: "text", text: "ab" }]);
        // An unstyled run lends nothing, so a tag on it opens no span.
        expect(parseTranslatedRuns("a‹0›b‹/0›c", runs)).toEqual([{ kind: "text", text: "abc" }]);
    });

    it("styles the rest of the line when a span is never closed", () => {
        expect(parseTranslatedRuns("a‹1›b", runs)).toEqual([
            { kind: "text", text: "a" },
            { kind: "text", text: "b", runIndex: 1 },
        ]);
    });

    it("leaves prose that merely contains guillemets alone", () => {
        expect(parseTranslatedRuns("Er sagte ‹leise›.", runs)).toEqual([{ kind: "text", text: "Er sagte ‹leise›." }]);
    });

    it("reads a translation written before run tags existed exactly as before", () => {
        expect(parseTranslatedRuns("私が決めた、{0}。", runs)).toEqual([
            { kind: "text", text: "私が決めた、" },
            { kind: "placeholder", index: 0 },
            { kind: "text", text: "。" },
        ]);
    });
});

describe("parseTranslatedRuns with inline images", () => {
    const runs: StoryRichRun[] = [
        { text: "A" },
        { image: { assetId: "img-star", alt: "star" } },
        { text: "B" },
    ];

    it("places an image run wherever the translation moves its standalone tag", () => {
        expect(parseTranslatedRuns("乙‹1/›甲", runs)).toEqual([
            { kind: "text", text: "乙" },
            { kind: "run", runIndex: 1 },
            { kind: "text", text: "甲" },
        ]);
        // A translator who dropped the image from the line gets the words only.
        expect(parseTranslatedRuns("甲乙", runs)).toEqual([{ kind: "text", text: "甲乙" }]);
    });
});

describe("validateMarkupParity", () => {
    it("names the runs a translation dropped and the ones it invented", () => {
        const source = markedSegment();
        expect(validateMarkupParity("私が‹1›去年‹/1›決めた{0}。‹2/›‹4/›", source)).toEqual([]);
        expect(validateMarkupParity("私が決めた{0}。", source)).toEqual([
            { kind: "missingRun", index: 1 },
            { kind: "missingRun", index: 2 },
            { kind: "missingRun", index: 4 },
        ]);
        expect(validateMarkupParity("‹1›‹2/›‹4/›‹9/›", source)).toEqual([{ kind: "unknownRun", index: 9 }]);
    });
});
