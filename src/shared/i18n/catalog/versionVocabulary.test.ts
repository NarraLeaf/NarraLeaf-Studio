import { describe, expect, it } from "vitest";
import { flattenCatalog } from "../flatten";
import { createTranslator } from "../translator";
import type { Locale } from "../locales";
import { CATALOGS } from "./index";

/**
 * One word for one act, across the version surfaces.
 *
 * The rail's button, the tab it opens and the help beside it were translated at different times, so
 * the same comparison was 「比较」 on the button and 「对比」 in the heading it led to, and a version
 * restored with 「復元」 was recorded as one gone back to. An author reads two words as two things.
 */

const text = (locale: Locale, namespace = ""): Array<[string, string]> =>
    [...flattenCatalog(CATALOGS[locale]).entries()]
        .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0].startsWith(namespace));

describe("the words for comparing versions", () => {
    it.each([
        // 对比度 is contrast, the picture's property, and nothing is compared in it.
        ["zh", "", /对比(?!度)/],
        ["zh-Hant", "", /對比(?!度)/],
        // Japanese prose elsewhere may still use the plain verb; the comparison names itself one way.
        ["ja", "documentDiff.", /比べ/],
    ] as const)("are one word in %s", (locale, namespace, other) => {
        const strings = text(locale, namespace);

        expect(strings.length).toBeGreaterThan(50);
        expect(strings.filter(([, value]) => other.test(value)).map(([key]) => key)).toEqual([]);
    });
});

describe("the words for restoring a version", () => {
    it("are the button's own in the row a restore leaves behind, in Japanese", () => {
        const { t } = createTranslator("ja");

        expect(t("workspace.shell.versionControl.restore")).toContain("復元");
        expect(t("workspace.shell.versionControl.systemMessage.restored", { version: "#3" })).toContain("復元");
    });

    /**
     * The undo stacks are dropped by a restore, so Ctrl+Z does not take it back. What does is the
     * checkpoint recorded before it, and that is what the help has to send the author to.
     */
    it.each([
        ["en", /undo/i, /checkpoint/],
        ["zh", /撤销/, /检查点/],
        ["zh-Hant", /復原|撤銷/, /檢查點/],
        ["ja", /取り消|元に戻/, /チェックポイント/],
    ] as const)("do not promise an undo in %s", (locale, undo, checkpoint) => {
        const body = createTranslator(locale).t("help.topics.versionRestore.body");

        expect(body).not.toMatch(undo);
        expect(body).toMatch(checkpoint);
    });
});
