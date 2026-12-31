import {afterEach, describe, expect, it, vi} from "vitest";
import {
    getActiveProjectFontIds,
    getActiveProjectFonts,
    getActiveProjectFontsRevision,
    getActiveProjectLocale,
    needsFontFallback,
    resolveFontStackIds,
    resolveFontStackIdsForLocale,
    setActiveProjectFonts,
    setActiveProjectLocale,
    subscribeActiveProjectFonts,
    subscribeActiveProjectLocale,
    withFontFallback,
} from "./projectFonts";

afterEach(() => {
    setActiveProjectFonts([]);
    setActiveProjectLocale("");
});

describe("setActiveProjectFonts", () => {
    it("publishes what it was given, normalized", () => {
        setActiveProjectFonts([{assetId: " a "}, {assetId: "a"}, {assetId: "b"}]);
        expect(getActiveProjectFontIds()).toEqual(["a", "b"]);
        expect(getActiveProjectFonts()).toEqual([{assetId: "a"}, {assetId: "b"}]);
    });

    /**
     * The hosts push from a document-changed subscription that fires for every edit anywhere in the
     * project. Without the content comparison every keystroke in the story editor would bump the
     * revision and re-resolve the font of every text widget on the canvas.
     */
    it("changes nothing when the content matches", () => {
        setActiveProjectFonts([{assetId: "a"}]);
        const revision = getActiveProjectFontsRevision();
        const listener = vi.fn();
        const unsubscribe = subscribeActiveProjectFonts(listener);

        setActiveProjectFonts([{assetId: "a"}]);
        expect(listener).not.toHaveBeenCalled();
        expect(getActiveProjectFontsRevision()).toBe(revision);

        setActiveProjectFonts([{assetId: "a"}, {assetId: "b"}]);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(getActiveProjectFontsRevision()).toBe(revision + 1);
        unsubscribe();
    });

    /** The ids array is a `useSyncExternalStore` snapshot: a new one per read never settles. */
    it("hands back the same ids array until something is published", () => {
        setActiveProjectFonts([{assetId: "a"}]);
        expect(getActiveProjectFontIds()).toBe(getActiveProjectFontIds());
    });
});

describe("bundled font fallback", () => {
    const fallback = '"NarraLeaf Source Han Sans SC"';

    it("covers an empty default stack, including a widget with its own font", () => {
        expect(needsFontFallback([])).toBe(true);
        expect(needsFontFallback(["display"])).toBe(true);
        expect(withFontFallback(null)).toBe(`system-ui, ${fallback}, sans-serif`);
        expect(withFontFallback("display")).toBe(`display, ${fallback}`);
    });

    it("skips project assets alone but covers a built-in on the widget or the project", () => {
        setActiveProjectFonts([{assetId: "body"}]);
        expect(needsFontFallback(resolveFontStackIds("display"))).toBe(false);
        expect(needsFontFallback(resolveFontStackIds("builtin:font:consolas"))).toBe(true);
        setActiveProjectFonts([{assetId: "builtin:font:trebuchet"}]);
        expect(needsFontFallback(resolveFontStackIds(null))).toBe(true);
    });

    it("updates on language changes without treating a filtered stack as an unset project", () => {
        setActiveProjectFonts([{assetId: "builtin:font:arial", locales: ["en"]}]);
        setActiveProjectLocale("ja");
        const filtered = getActiveProjectFontIds();
        expect(needsFontFallback(filtered)).toBe(false);
        setActiveProjectLocale("en");
        expect(getActiveProjectFontIds()).not.toBe(filtered);
        expect(needsFontFallback(getActiveProjectFontIds())).toBe(true);
        setActiveProjectLocale("ja");
        const empty = getActiveProjectFontIds();
        setActiveProjectFonts([]);
        expect(getActiveProjectFontIds()).not.toBe(empty);
        expect(needsFontFallback(getActiveProjectFontIds())).toBe(true);
    });

    it("keeps named fonts ahead of the fallback and generic tails behind it", () => {
        expect(withFontFallback('Consolas, "Courier New", monospace, body')).toBe(
            `Consolas, "Courier New", body, ${fallback}, monospace`,
        );
        expect(withFontFallback('"Trebuchet MS", sans-serif')).toBe(`"Trebuchet MS", ${fallback}, sans-serif`);
        expect(withFontFallback("monospace")).toBe(`monospace, ${fallback}`);
    });
});

describe("resolveFontStackIds", () => {
    it("is the project's stack when nothing was chosen", () => {
        setActiveProjectFonts([{assetId: "a"}, {assetId: "b"}]);
        expect(resolveFontStackIds(null)).toEqual(["a", "b"]);
        expect(resolveFontStackIds("  ")).toEqual(["a", "b"]);
    });

    // The stack is a tail, not an alternative: a widget set in a display face still needs somewhere
    // to go for the characters that face has no glyph for.
    it("puts the chosen font in front of the project's stack", () => {
        setActiveProjectFonts([{assetId: "a"}, {assetId: "b"}]);
        expect(resolveFontStackIds("z")).toEqual(["z", "a", "b"]);
    });

    it("does not repeat a chosen font the stack already carries", () => {
        setActiveProjectFonts([{assetId: "a"}, {assetId: "b"}]);
        expect(resolveFontStackIds("b")).toEqual(["b", "a"]);
    });

    /** The bundled fallback never adds an id to the author's stack. */
    it("is the chosen font alone when the project has no stack", () => {
        expect(resolveFontStackIds("z")).toEqual(["z"]);
        expect(resolveFontStackIds(null)).toEqual([]);
    });
});

describe("setActiveProjectLocale", () => {
    const STACK = [
        {assetId: "jp", locales: ["ja"]},
        {assetId: "sc", locales: ["zh-Hans"]},
        {assetId: "serif"},
    ];

    it("narrows the published ids to the rungs that serve the language", () => {
        setActiveProjectFonts(STACK);
        expect(getActiveProjectFontIds()).toEqual(["jp", "sc", "serif"]);

        setActiveProjectLocale("ja");
        expect(getActiveProjectFontIds()).toEqual(["jp", "serif"]);

        setActiveProjectLocale("zh-Hans-CN");
        expect(getActiveProjectFontIds()).toEqual(["sc", "serif"]);

        setActiveProjectLocale("en");
        expect(getActiveProjectFontIds()).toEqual(["serif"]);
    });

    /**
     * The pre-existing behaviour, and what a project with no localization set up must see. A host
     * that has published no language cannot be shown a stack with rungs missing from it.
     */
    it("filters nothing when no language has been published", () => {
        setActiveProjectFonts(STACK);
        setActiveProjectLocale("ja");
        setActiveProjectLocale("");
        expect(getActiveProjectFontIds()).toEqual(["jp", "sc", "serif"]);
    });

    it("leaves the full list on `getActiveProjectFonts`, whatever the language", () => {
        setActiveProjectFonts(STACK);
        setActiveProjectLocale("ja");
        expect(getActiveProjectFonts().map(entry => entry.assetId)).toEqual(["jp", "sc", "serif"]);
        expect(getActiveProjectLocale()).toBe("ja");
    });

    it("does not repaint when the language resolves to the same fonts", () => {
        setActiveProjectFonts([{assetId: "a"}, {assetId: "b"}]);
        const listener = vi.fn();
        const unsubscribe = subscribeActiveProjectFonts(listener);

        // Nothing in this stack is restricted, so every language resolves to the same two fonts.
        setActiveProjectLocale("ja");
        setActiveProjectLocale("en");
        expect(listener).not.toHaveBeenCalled();

        // Restrict one rung and the two languages part company, so the switch does repaint.
        setActiveProjectFonts([{assetId: "a", locales: ["ja"]}, {assetId: "b"}]);
        expect(getActiveProjectFontIds()).toEqual(["b"]);
        listener.mockClear();
        setActiveProjectLocale("ja");
        expect(listener).toHaveBeenCalledTimes(1);
        expect(getActiveProjectFontIds()).toEqual(["a", "b"]);
        unsubscribe();
    });

    /**
     * The stacks resolve identically here, but what `getActiveProjectFonts` answers did change and
     * the Design surface is reading that.
     */
    it("announces a restriction that moved even when the active language sees no difference", () => {
        setActiveProjectFonts([{assetId: "a"}]);
        setActiveProjectLocale("ja");
        const listener = vi.fn();
        const unsubscribe = subscribeActiveProjectFonts(listener);

        setActiveProjectFonts([{assetId: "a", locales: ["ja"]}]);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(getActiveProjectFontIds()).toEqual(["a"]);
        unsubscribe();
    });

    it("notifies language readers after resolving the stack, including unchanged stacks", () => {
        setActiveProjectFonts([{assetId: "jp", locales: ["ja"]}, {assetId: "serif"}]);
        setActiveProjectLocale("ja");
        const snapshots: {kind: string; locale: string; ids: readonly string[]}[] = [];
        const capture = (kind: string) => snapshots.push({
            kind,
            locale: getActiveProjectLocale(),
            ids: getActiveProjectFontIds(),
        });
        const unsubscribeFonts = subscribeActiveProjectFonts(() => capture("fonts"));
        const unsubscribeLocale = subscribeActiveProjectLocale(() => capture("locale"));

        setActiveProjectLocale("en");
        setActiveProjectLocale("fr");
        setActiveProjectLocale(" fr ");
        expect(snapshots).toEqual([
            {kind: "fonts", locale: "en", ids: ["serif"]},
            {kind: "locale", locale: "en", ids: ["serif"]},
            {kind: "locale", locale: "fr", ids: ["serif"]},
        ]);

        unsubscribeFonts();
        unsubscribeLocale();
        setActiveProjectLocale("ja");
        expect(snapshots).toHaveLength(3);
    });
});

describe("resolveFontStackIds / language", () => {
    it("resolves a widget's stack in the active language", () => {
        setActiveProjectFonts([{assetId: "jp", locales: ["ja"]}, {assetId: "serif"}]);
        setActiveProjectLocale("en");
        expect(resolveFontStackIds(null)).toEqual(["serif"]);
        setActiveProjectLocale("ja");
        expect(resolveFontStackIds(null)).toEqual(["jp", "serif"]);
    });

    /**
     * A restriction says which language a *default* is for. The author naming a face on a widget has
     * already answered the question it would be filtering, so filtering it would delete their choice.
     */
    it("never drops the font the widget itself chose", () => {
        setActiveProjectFonts([{assetId: "jp", locales: ["ja"]}, {assetId: "serif"}]);
        setActiveProjectLocale("en");
        expect(resolveFontStackIds("jp")).toEqual(["jp", "serif"]);
    });

    it("answers for a language that is not the active one", () => {
        setActiveProjectFonts([{assetId: "jp", locales: ["ja"]}, {assetId: "serif"}]);
        setActiveProjectLocale("en");
        expect(resolveFontStackIdsForLocale(null, "ja")).toEqual(["jp", "serif"]);
        expect(resolveFontStackIdsForLocale(null, "")).toEqual(["jp", "serif"]);
        expect(resolveFontStackIdsForLocale("z", "en")).toEqual(["z", "serif"]);
    });
});
