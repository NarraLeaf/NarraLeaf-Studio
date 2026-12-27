import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";
import { SIDECHAT_MESSAGES } from "./messages";

/**
 * What a reply is drawn as, and the words the panel puts around it.
 *
 * The reply is a model's output, so the properties that matter are the ones that keep it inert:
 * nothing in it becomes markup, and nothing in it becomes a link the author can follow.
 */

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe("a reply", () => {
    it("is empty for an empty reply", () => {
        expect(html("")).toBe("");
        expect(html("   \n  ")).toBe("");
    });

    it("draws paragraphs, and keeps the line breaks inside one", () => {
        const markup = html("First line\nsecond line\n\nA second paragraph.");
        expect(markup).toContain("First line\nsecond line");
        expect(markup.match(/<p/g)).toHaveLength(2);
    });

    it("draws ATX headings from level 1 to 6 with inline formatting", () => {
        const markup = html([
            "# Title",
            "",
            "## **Section**",
            "",
            "### Details",
            "",
            "#### Four",
            "",
            "##### Five",
            "",
            "###### Six",
        ].join("\n"));
        expect(markup).toContain("<h1");
        expect(markup).toContain("<h2");
        expect(markup).toContain("<h3");
        expect(markup).toContain("<h4");
        expect(markup).toContain("<h5");
        expect(markup).toContain("<h6");
        expect(markup).toContain("<strong");
        expect(markup.match(/<h[1-6][\s>]/g)).toHaveLength(6);
        expect(markup).not.toContain("######");
    });

    it("requires a space after the heading marker and strips optional closing hashes", () => {
        const markup = html("## Title ##\n\n#tag");
        expect(markup).toContain("<h2");
        expect(markup).toContain("Title");
        expect(markup).not.toContain("Title ##");
        expect(markup).toContain("#tag");
        expect(markup.match(/<h[1-6][\s>]/g)).toHaveLength(1);
    });

    it("draws a list", () => {
        const markup = html("- one\n- two\n* three\n1. four");
        expect(markup).toContain("<ul");
        expect(markup.match(/<li/g)).toHaveLength(4);
        expect(markup).toContain("one");
        expect(markup).toContain("four");
    });

    it("draws a fenced code block with its language, and leaves its contents alone", () => {
        const markup = html("Before.\n\n```story\n@bg hallway\n<b>not bold</b>\n```\n\nAfter.");
        expect(markup).toContain("<pre");
        expect(markup).toContain("story");
        expect(markup).toContain("@bg hallway");
        expect(markup).toContain("&lt;b&gt;not bold&lt;/b&gt;");
        expect(markup).toContain("Before.");
        expect(markup).toContain("After.");
    });

    it("draws inline code, strong and emphasis", () => {
        const markup = html("Use `story_show`, **first**, then *read*.");
        expect(markup).toContain("<code");
        expect(markup).toContain("story_show");
        expect(markup).toContain("<strong");
        expect(markup).toContain("first");
        expect(markup).toContain("<em");
        expect(markup).toContain("read");
    });

    it("writes a link out as text and address, never as something to follow", () => {
        const markup = html("See [the guide](https://example.com/guide).");
        expect(markup).not.toContain("<a");
        expect(markup).not.toContain("href");
        expect(markup).toContain("the guide");
        expect(markup).toContain("https://example.com/guide");
    });

    it("draws a quote as a quote, with its inline pieces", () => {
        const markup = html("Before.\n\n> 雨夜，街灯在积水里碎成一片金色。\n> 第二行\n\nAfter.");
        expect(markup).toContain("<blockquote");
        expect(markup).toContain("雨夜，街灯在积水里碎成一片金色。\n第二行");
        expect(markup).toContain("Before.");
        expect(markup).toContain("After.");
    });

    it("does not take a quote's marker for the start of a quote in a fenced block", () => {
        const markup = html("```\n> quoted code\n```");
        expect(markup).not.toContain("<blockquote");
        expect(markup).toContain("&gt; quoted code");
    });

    it("draws a GFM pipe table with inline formatting in its cells", () => {
        const markup = html([
            "具体到 8 个蓝图，每个都只有一个事件、一个节点：",
            "",
            "| 蓝图（挂在故事行上的 `storyAction`） | 触发场景 | 解锁的成就 ID |",
            "| --- | --- | --- |",
            "| 成就：NEW_1_3 | 第一章 · 1 | `NEW_ACHIEVEMENT_1_3` |",
            "| **成就：NEW_1_5** | 第一章 · 1 | `NEW_ACHIEVEMENT_1_5` |",
        ].join("\n"));
        expect(markup).toContain("<table");
        expect(markup).toContain("<thead");
        expect(markup.match(/<tr/g)).toHaveLength(3);
        expect(markup.match(/<th[\s>]/g)).toHaveLength(3);
        expect(markup.match(/<td[\s>]/g)).toHaveLength(6);
        expect(markup).toContain("<code");
        expect(markup).toContain("NEW_ACHIEVEMENT_1_3");
        expect(markup).toContain("<strong");
        expect(markup).not.toContain("| --- | --- | --- |");
    });

    it("honours table alignment and escaped or inline-code pipes", () => {
        const markup = html([
            "| Left | Center | Right |",
            "| :--- | :---: | ---: |",
            "| `x|y` | **mid** | a \\| b |",
        ].join("\n"));
        expect(markup).toContain("text-left");
        expect(markup).toContain("text-center");
        expect(markup).toContain("text-right");
        expect(markup).toContain("x|y");
        expect(markup).toContain("<strong");
        expect(markup).toContain("a | b");
        expect(markup.match(/<td[\s>]/g)).toHaveLength(3);
    });

    it("leaves a pipe paragraph alone when it is not followed by a separator row", () => {
        const markup = html("a | b\nc | d");
        expect(markup).not.toContain("<table");
        expect(markup).toContain("a | b\nc | d");
    });

    it("does not turn markup a model wrote into elements", () => {
        const markup = html('<img src="https://example.com/x.png" onerror="alert(1)"> <b>bold</b> <script>alert(1)</script>');
        // No element is made of any of it: the tags are escaped, so the words inside them are text.
        expect(markup).not.toContain("<img");
        expect(markup).not.toContain("<b>");
        expect(markup).not.toContain("<script");
        expect(markup).toContain("&lt;img");
        expect(markup).toContain("onerror=&quot;alert(1)&quot;");
        expect(markup).toContain("&lt;script&gt;");
    });

    it("shows an address that is not a web address as the text it was written as", () => {
        const markup = html("[click](javascript:alert(1))");
        expect(markup).not.toContain("href");
        expect(markup).toContain("javascript:alert(1)");
    });

    it("leaves an unfinished fence as text rather than swallowing the rest", () => {
        const markup = html("```\nno closing fence");
        expect(markup).toContain("no closing fence");
    });

    it("leaves a lone asterisk as text", () => {
        expect(html("2 * 3 = 6")).toContain("2 * 3 = 6");
    });
});

describe("the panel's words", () => {
    const { en, zh, "zh-Hant": zhHant, ja } = SIDECHAT_MESSAGES.messages;
    type WordKey = keyof typeof en;
    const keys = Object.keys(en) as WordKey[];

    it("say the same things in every language Studio ships", () => {
        expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
        expect(Object.keys(zhHant).sort()).toEqual(Object.keys(en).sort());
        expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
    });

    it("are written in their own language, not copied between tables", () => {
        const sameAsEnglish = keys.filter(key => zh[key] === en[key] || zhHant[key] === en[key] || ja[key] === en[key]);
        // Only a name that is the same word everywhere may be identical.
        expect(sameAsEnglish.filter(key => !["protocolAnthropic", "protocolOpenai", "credentialLabel"].includes(key))).toEqual([]);
    });

    it("use no em dash in any language", () => {
        for (const table of [en, zh, zhHant, ja]) {
            for (const value of Object.values(table)) {
                expect(value).not.toMatch(/[—―]/);
            }
        }
    });

    it("end no Chinese or Japanese string with a full stop", () => {
        for (const table of [zh, zhHant, ja]) {
            for (const value of Object.values(table)) {
                expect(value.trimEnd()).not.toMatch(/[。.]$/);
            }
        }
    });

    it("put every placeholder the English table uses into each translation", () => {
        const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
        for (const key of keys) {
            for (const table of [zh, zhHant, ja]) {
                expect(placeholders(table[key]), `${key} in ${table === zh ? "zh" : table === zhHant ? "zh-Hant" : "ja"}`).toEqual(placeholders(en[key]));
            }
        }
    });

    it("have a sentence for every kind of failure a provider can be read as", () => {
        const failures: WordKey[] = ["errorAuth", "errorNotFound", "errorRateLimit", "errorNetwork", "errorNoTools", "errorContextLength", "errorGeneric", "errorHost", "errorStopped"];
        for (const key of failures) {
            expect(en[key]).toBeTruthy();
            expect(zh[key]).toBeTruthy();
            expect(ja[key]).toBeTruthy();
        }
    });
});
