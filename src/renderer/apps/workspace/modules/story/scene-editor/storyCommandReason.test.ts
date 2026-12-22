import { afterEach, describe, expect, it } from "vitest";
import { commandI18nStore, i18nStore } from "@/lib/i18n";
import { LOCALIZED_COMMANDS_DEFAULT } from "@/lib/settings/commandLanguageOptions";
import { storyExpr as en } from "@shared/i18n/catalog/en/storyExpr";
import { createTranslator } from "@shared/i18n";
import type { TranslationKey } from "@shared/i18n";
import { getCommandLineDraftReason, getCommandLineReason, storyCommandReasonParams } from "./storyCommandReason";
import type { StoryCommandContext } from "./storyCommandResolution";
import { EMPTY_STORY_COMMAND_CONTEXT, EMPTY_STORY_COMMAND_STAGE_OBJECTS } from "./storyCommandResolution";

/**
 * Why a line will not commit.
 *
 * The behaviour this replaces: every failure — a name collision, a typo'd command, an unbalanced
 * paren — showed the same "won't build" badge. An author who typed `/local met 1` where `met` was
 * already taken had no way to find that out from the editor, which is exactly how it was reported.
 */
const CONTEXT: StoryCommandContext = {
    ...EMPTY_STORY_COMMAND_CONTEXT,
    images: [{ id: "i1", name: "forest" }, { id: "i2", name: "twin" }, { id: "i3", name: "twin" }],
    characters: [{ id: "c1", name: "Alice" }],
    variables: [
        { name: "gold", ref: { scope: "saved", variableId: "v1" }, valueType: "number" },
        { name: "met", ref: { scope: "scene", variableId: "v2" }, valueType: "boolean" },
    ],
    appearanceByCharacterId: { c1: [{ id: "t1", name: "smile" }] },
    puppetCharacterIds: [],
    // A layer and an ambience overlay on stage: the two kinds a displayable slot resolves in order to
    // refuse, and the pair that made one shared message impossible to keep true.
    stageObjects: { ...EMPTY_STORY_COMMAND_STAGE_OBJECTS, layer: ["overlay"], vfx: ["petals"] },
};

/** The catalog entry a line resolves to, so a test failure names the message rather than a key. */
function reasonFor(source: string): string | null {
    const reason = getCommandLineReason(source, CONTEXT);
    if (!reason) {
        return null;
    }
    const path = reason.key.replace(/^storyExpr\./, "").split(".");
    const text = path.reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    expect(typeof text, `no catalog entry for ${reason.key}`).toBe("string");
    return text as string;
}

describe("getCommandLineReason", () => {
    it("names a variable already taken, which is what the generic badge could never say", () => {
        // `met` is the SCENE variable in the context, and scene is the only scope a story row still
        // declares — a name taken at project scope (`gold`, saved) is not this collision and is not
        // refused here, which is why the assertion moved off it when `/save` was retired.
        expect(reasonFor("/local met 1")).toBe(en.reason.duplicateVariable);
        expect(reasonFor("/local gold 1")).toBe(null);
    });

    it("stays silent on a line that is fine", () => {
        expect(reasonFor("/local fresh 1")).toBe(null);
        expect(reasonFor("/set gold gold + 1")).toBe(null);
        expect(reasonFor("/bg forest")).toBe(null);
        // An unfilled command still commits, so it is not a problem to report.
        expect(reasonFor("/bg")).toBe(null);
    });

    it("stays silent on prose and on a half-typed command token", () => {
        // Reporting "there is no /v command" on the first keystroke after the slash would put a red
        // line under every command the author ever types.
        expect(reasonFor("just narration")).toBe(null);
        expect(reasonFor("/va")).toBe(null);
        expect(reasonFor("/")).toBe(null);
        // ...but once they have moved past the token, the verdict is real - and `nope` is one edit
        // from `note`, so the verdict names it rather than stopping at "no such command".
        expect(reasonFor("/nope ")).toBe(en.reason.unknownCommandNear);
        expect(reasonFor("/xqjzzy ")).toBe(en.reason.unknownCommand);
    });

    it("distinguishes the ways a name can fail", () => {
        // `/bg`'s image slot takes a set as well as a file, and says so: an author sent to look for
        // an image row that was never going to be there is an author told the wrong thing.
        expect(reasonFor("/bg nothere")).toBe(en.reason.unknownAssetOrSet);
        // The rule image is the slot that does NOT take one - it writes into the transition ref,
        // which assembly never resolves a set for - so its message stays the narrow one.
        expect(reasonFor("/bg forest rule=nothere")).toBe(en.reason.unknownAsset);
        expect(reasonFor("/bg twin")).toBe(en.reason.ambiguousName);
        expect(reasonFor("/show Zoe")).toBe(en.reason.unknownTarget);
        expect(reasonFor("/face Zoe smile")).toBe(en.reason.unknownCharacter);
        expect(reasonFor("/show Alice frown")).toBe(en.reason.unknownForm);
        expect(reasonFor("/set nothere 1")).toBe(en.reason.unknownVariable);
    });

    /**
     * One code, several verbs, and the message has to hold for each of them.
     *
     * `/transform` and `/reset` refuse a video and an ambience overlay; `/front` refuses those and a
     * layer as well. The message they all shared was written for `/transform` alone - so `/front
     * overlay` read "overlay is a layer, which has no transform. Use show, hide, play or rate", and
     * both halves were false: a layer HAS a transform, and none of those four verbs is what puts one
     * layer in front of another. Now the sentence quotes the verb off the line and picks its advice
     * from what the name resolved to.
     */
    it("answers for the verb the author wrote, not the one the message was written for", () => {
        const cases = [
            { source: "/transform petals", key: "storyExpr.reason.unsupportedTarget" },
            { source: "/front petals", key: "storyExpr.reason.unsupportedTarget" },
            { source: "/front overlay", key: "storyExpr.reason.unsupportedTargetLayer" },
        ] as const;
        for (const { source, key } of cases) {
            const reason = getCommandLineReason(source, CONTEXT);
            expect(reason?.key, source).toBe(key as TranslationKey);
            const text = reason ? createTranslator("en").t(reason.key, reason.params) : "";
            // The verb on this line, never another one.
            expect(text, source).toContain(source.split(" ")[0]);
        }

        const layer = getCommandLineReason("/front overlay", CONTEXT);
        const text = layer ? createTranslator("en").t(layer.key, layer.params) : "";
        // Nothing that is only true of `/transform`: not the word, not its four alternatives.
        expect(text).not.toMatch(/transform/i);
        expect(text).not.toMatch(/play or rate/i);
        expect(text).toContain("/layer z=");
    });

    it("reports the expression's own mistake, not a generic wrapper", () => {
        // An unknown name and an unbalanced paren are different problems with different fixes.
        expect(reasonFor("/set gold nothere + 1")).toBe(en.issue.unknownVariable);
        expect(reasonFor("/set gold (1")).toBe(en.issue.unbalancedParen);
        expect(reasonFor("/set gold nosuchfn(1)")).toBe(en.issue.unknownFunction);
        expect(reasonFor("/set gold abs(1, 2)")).toBe(en.issue.badArity);
    });

    it("reports a value the variable cannot hold, and a condition that is not a test", () => {
        expect(reasonFor("/set gold \"rich\"")).toBe(en.reason.expressionTypeMismatch);
        expect(reasonFor("/if gold")).toBe(en.reason.expressionNotBoolean);
    });

    /**
     * The subject of "holds" is the VARIABLE.
     *
     * The message used to fill that role with the expression source and read
     * `This produces string, but "upper("a")" holds number.` - `upper("a")` is the side that produces
     * a string, and `gold` is the side that holds a number, so the sentence contradicted itself. The
     * assertion is written on the rendered text in both locales rather than on the params, because
     * the defect was in the wording and a params-only check would have passed throughout.
     *
     * Reachable only since `inferStoryExpressionType` gained a per-function result table: while every
     * call inferred as `number`, a function result always fitted a number variable and this branch
     * could not be hit.
     */
    it("names the variable, not the expression, as the thing that holds a type", () => {
        const reason = getCommandLineReason("/set gold upper(\"a\")", CONTEXT);

        expect(reason?.key).toBe("storyExpr.reason.expressionTypeMismatch" as TranslationKey);
        if (!reason) {
            return;
        }
        // The types are written as the variables panel writes them: English keeps the type ids, the
        // other languages their words.
        const typeWords = { en: ["number", "string"], zh: ["数字", "字符串"], ja: ["数値", "文字列"] } as const;
        for (const locale of ["en", "zh", "ja"] as const) {
            const { t } = createTranslator(locale);
            const text = t(reason.key, storyCommandReasonParams(reason, t));
            expect(text, locale).toContain("gold");
            for (const word of typeWords[locale]) {
                expect(text, locale).toContain(word);
            }
            // The expression source must not appear at all: there is no role left for it to fill.
            expect(text, locale).not.toContain("upper");
        }
    });

    it("reports a malformed line", () => {
        expect(reasonFor("/bg forest nosuchparam=1")).toBe(en.reason.unknownParam);
        expect(reasonFor("/bg \"unclosed")).toBe(en.reason.unterminatedQuote);
    });

    /**
     * The kind of asset is a word of the sentence. It used to be the raw type id, so a Chinese author
     * typing toward a background read 「没有名为「room」的 image 资产或资产集」.
     */
    it("names the kind of asset in the sentence's own language", () => {
        const reason = getCommandLineReason("/bg nothere", CONTEXT);
        expect(reason?.key).toBe("storyExpr.reason.unknownAssetOrSet" as TranslationKey);
        if (!reason) {
            return;
        }
        const expected = {
            en: "No image or asset set named \"nothere\".",
            zh: "没有名为「nothere」的图片资产或资产集",
            ja: "\"nothere\" という画像もアセットセットもない",
        } as const;
        for (const locale of ["en", "zh", "ja"] as const) {
            const { t } = createTranslator(locale);
            expect(t(reason.key, storyCommandReasonParams(reason, t)), locale).toBe(expected[locale]);
        }
    });

    /**
     * A look is a pose on a drawn character and a tag on a layered one, and the refusal called every
     * one of them an expression: 「美绪 没有名为「蓝」的表情」 for an outfit tag.
     */
    it("calls a character's look an appearance, whatever kind it is", () => {
        const reason = getCommandLineReason("/show Alice frown", CONTEXT);
        expect(reason?.key).toBe("storyExpr.reason.unknownForm" as TranslationKey);
        const expected = {
            en: "Alice has no appearance named \"frown\".",
            zh: "Alice 没有名为「frown」的外观",
            ja: "Alice に \"frown\" という見た目はない",
        } as const;
        for (const locale of ["en", "zh", "ja"] as const) {
            const { t } = createTranslator(locale);
            expect(t(reason!.key, storyCommandReasonParams(reason!, t)), locale).toBe(expected[locale]);
            expect(t("story.paramHint.form" as TranslationKey), locale).toBe({ en: "Appearance", zh: "外观", ja: "見た目" }[locale]);
        }
        // The slot's old name still reads as its key.
        i18nStore.setLocale("zh");
        try {
            expect(getCommandLineReason("/显示 Alice 表情=smile", CONTEXT)).toBeNull();
            expect(getCommandLineReason("/显示 Alice 外观=smile", CONTEXT)).toBeNull();
        } finally {
            i18nStore.setLocale("en");
        }
    });

    /**
     * The command word's rule, applied to the name after it: a word at the end of the line with
     * nothing after it is still being typed, and a space is the decision. `/show N` used to say
     * "Nothing on stage is named N" while the candidate list was already offering Narra.
     */
    it("waits for a name being typed to be finished, as it does for the command word", () => {
        const typing = (source: string) => getCommandLineReason(source, CONTEXT, { typing: true })?.key ?? null;
        expect(typing("/show Al")).toBeNull();
        expect(typing("/show Zoe")).toBeNull();
        expect(typing("/bg fore")).toBeNull();
        expect(typing("/show Alice fr")).toBeNull();
        // A space after it is the decision.
        expect(typing("/show Zoe ")).toBe("storyExpr.reason.unknownTarget");
        expect(typing("/bg fore ")).toBe("storyExpr.reason.unknownAssetOrSet");
        // A name with more of the line after it is finished.
        expect(typing("/bg fore t=fade")).toBe("storyExpr.reason.unknownAssetOrSet");
        // Not a name lookup: reported at once, as before.
        expect(typing("/bg twin")).toBe("storyExpr.reason.ambiguousName");
        // A committed line (a draft row's reason) is reported whatever its end looks like.
        expect(getCommandLineReason("/show Zoe", CONTEXT)?.key).toBe("storyExpr.reason.unknownTarget");
    });

    it("waits for a value or a key being typed at the end of the line", () => {
        // 「「淡」不适用于此位置」 sat under the slot while 淡 was on its way to 淡入 and the menu
        // was already lighting it; `t` the same, on its way to `t=`.
        const typing = (source: string) => getCommandLineReason(source, CONTEXT, { typing: true })?.key ?? null;
        expect(typing("/bg forest t=fa")).toBeNull();
        expect(typing("/char Alice smile t")).toBeNull();
        // A space after it is the decision, and a committed line is reported.
        expect(typing("/bg forest t=fa ")).toBe("storyExpr.reason.badValue");
        expect(typing("/char Alice smile t ")).toBe("storyExpr.reason.extraPositional");
        expect(getCommandLineReason("/bg forest t=fa", CONTEXT)?.key).toBe("storyExpr.reason.badValue");
        // Whatever else the line says still shows while the last word is typed.
        expect(typing("/bg nowhere t=fa")).toBe("storyExpr.reason.unknownAssetOrSet");
        i18nStore.setLocale("zh");
        try {
            expect(typing("/外观 Alice smile 转场=淡")).toBeNull();
        } finally {
            i18nStore.setLocale("en");
        }
    });

    /**
     * `/char` on a Live2D model with no expressions offered an empty list and, on Enter, said only
     * that the slot was empty. Its model was asked and listed none, so the line says that.
     */
    it("says a model has no expressions where an appearance is still to be named", () => {
        const withModels: StoryCommandContext = {
            ...CONTEXT,
            characters: [...CONTEXT.characters, { id: "c2", name: "Hiyori" }, { id: "c3", name: "Mao" }, { id: "c4", name: "Rice" }],
            puppetCharacterIds: ["c2", "c3", "c4"],
            puppetByCharacterId: {
                c2: { motions: ["Idle_0"], expressions: [], skins: [], params: [] },
                c3: { motions: [], expressions: ["smile"], skins: [], params: [] },
                // c4's model has not answered.
            },
        };
        const typing = (source: string) => getCommandLineReason(source, withModels, { typing: true });
        const reason = getCommandLineReason("/char Hiyori", withModels);
        expect(reason?.key).toBe("storyExpr.reason.puppetNoExpressions");
        expect(reason?.params).toEqual({ value: "Hiyori" });
        // In the slot, once the name is finished.
        expect(typing("/char Hiyori ")?.key).toBe("storyExpr.reason.puppetNoExpressions");
        expect(typing("/char Hiyori")).toBeNull();
        // A name typed into it is the author's to vouch for, and is checked once committed.
        expect(getCommandLineReason("/char Hiyori smile", withModels)).toBeNull();
        // A model that has expressions, or one that has not answered, says nothing of the kind.
        expect(getCommandLineReason("/char Mao", withModels)).toBeNull();
        expect(getCommandLineReason("/char Rice", withModels)).toBeNull();
        // `/motion` names no core slot: a bare one means "back to rest".
        expect(getCommandLineReason("/motion Hiyori", withModels)).toBeNull();
    });
});

/**
 * The command a word that did not parse was reaching for.
 *
 * A word an author types is not always a word that ever parsed: `/face` became `/char` and its
 * Chinese label went from 表情 to 外观 with it, so a Chinese author's fingers produce a token nothing
 * answers to and the row said only that no such command exists. What it says now is which command
 * the catalogue thinks was meant - and it says it WITHOUT a table of retired words, because a second,
 * historical vocabulary is a list nobody maintains and every rename has to remember to grow.
 *
 * It comes out of the catalogue as it stands: the word is looked for among today's spellings, and
 * then in what each command's own entry says it does - which is what catches the rename, since the
 * thing /char does has not changed and its description still says 表情 among the appearances it
 * switches. The assertions below are written to fail if that ever becomes a word list: 差分 is
 * another word out of the same sentence and has to answer the same way, and 見た目 - which appears in
 * no Chinese or English string at all - has to answer from the Japanese catalogue.
 */
describe("a committed draft's reason", () => {
    it("names the unknown command without waiting for a space after it", () => {
        expect(getCommandLineReason("/xqjzzy", CONTEXT, { typing: true })).toBeNull();
        expect(getCommandLineDraftReason("/xqjzzy", CONTEXT)?.key).toBe("storyExpr.reason.unknownCommand");
    });

    it("has none for a line that has become complete", () => {
        expect(getCommandLineDraftReason("/bg forest", CONTEXT)).toBeNull();
    });
});

describe("the nearest match to a word that names no command", () => {
    afterEach(() => {
        commandI18nStore.setPreference(LOCALIZED_COMMANDS_DEFAULT);
        i18nStore.setLocale("en");
    });

    /** The reason, with its params filled - the suggestion is a param and the message is the key. */
    function suggestionFor(source: string): string | null {
        const reason = getCommandLineReason(source, CONTEXT);
        if (!reason || reason.key !== ("storyExpr.reason.unknownCommandNear" as TranslationKey)) {
            return null;
        }
        return String(reason.params.suggestion);
    }

    it("names the command in Chinese for the Chinese word the rename took away", () => {
        i18nStore.setLocale("zh");

        // The whole point: 表情 was /char's label until the rename, and it is still what the command
        // does - so the hint reaches it through the description, in the word an author would type.
        expect(suggestionFor("/表情 ")).toBe("外观");
        // Another word out of the same sentence, which a table of former labels would not hold.
        expect(suggestionFor("/差分 ")).toBe("外观");
    });

    it("reads every locale, not the active one", () => {
        // 見た目 is the Japanese label and appears in no English or Chinese string. Reaching it from
        // an English interface is what shows the table is the catalogue rather than one language of it
        // - and the answer is spelled in the language the author would have to type.
        expect(suggestionFor("/見た目 ")).toBe("char");
    });

    it("names the spelling a typo or an abbreviation is close to", () => {
        expect(suggestionFor("/bgg ")).toBe("bg");
        expect(suggestionFor("/backgroun ")).toBe("bg");
    });

    it("says nothing when nothing in the catalogue is close", () => {
        expect(suggestionFor("/xqjzzy ")).toBe(null);
    });
});
