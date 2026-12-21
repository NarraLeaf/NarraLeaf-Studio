import { describe, expect, it } from "vitest";
import { codePointLabel, splitHiddenCharacters, type TextSegment } from "./hiddenCharacters";

/** The text a list of segments stands for. */
function joined(segments: TextSegment[]): string {
    return segments
        .map(segment => segment.kind === "text" ? segment.text : String.fromCodePoint(segment.codePoint).repeat(segment.count))
        .join("");
}

describe("characters that draw nothing", () => {
    it("leaves ordinary text as one piece, line breaks, tabs and wide spaces included", () => {
        const text = "Narra: 你迟到了。\n\tこんにちは\u3000世界 \u00A0 👍🏽 葛\uDB40\uDD00";
        expect(splitHiddenCharacters(text)).toEqual([{ kind: "text", text }]);
    });

    it("marks a right-to-left override where it stands", () => {
        expect(splitHiddenCharacters("evil\u202Egnp.exe")).toEqual([
            { kind: "text", text: "evil" },
            { kind: "hidden", codePoint: 0x202E, count: 1 },
            { kind: "text", text: "gnp.exe" },
        ]);
    });

    it("marks every bidirectional control", () => {
        for (const codePoint of [0x061C, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069]) {
            expect(splitHiddenCharacters(`a${String.fromCodePoint(codePoint)}b`)[1]).toEqual({ kind: "hidden", codePoint, count: 1 });
        }
    });

    it("marks zero-width characters, controls, separators, fillers and tags", () => {
        for (const codePoint of [0x0000, 0x0007, 0x001B, 0x007F, 0x0085, 0x00AD, 0x034F, 0x115F, 0x180E, 0x200B, 0x200C, 0x200D, 0x2028, 0x2029, 0x2060, 0x2064, 0x3164, 0xFEFF, 0xFFA0, 0xFFF9, 0xE0001, 0xE0041, 0xE007F]) {
            expect(splitHiddenCharacters(`a${String.fromCodePoint(codePoint)}b`)[1]).toEqual({ kind: "hidden", codePoint, count: 1 });
        }
    });

    it("reads a carriage return before a line feed as a line ending, and alone as hidden", () => {
        expect(splitHiddenCharacters("one\r\ntwo")).toEqual([{ kind: "text", text: "one\r\ntwo" }]);
        expect(splitHiddenCharacters("one\rtwo")).toEqual([
            { kind: "text", text: "one" },
            { kind: "hidden", codePoint: 0x000D, count: 1 },
            { kind: "text", text: "two" },
        ]);
    });

    it("counts a run of one character instead of listing it", () => {
        const segments = splitHiddenCharacters(`a${"\u200B".repeat(100_000)}b\u200B\u200C`);
        expect(segments).toEqual([
            { kind: "text", text: "a" },
            { kind: "hidden", codePoint: 0x200B, count: 100_000 },
            { kind: "text", text: "b" },
            { kind: "hidden", codePoint: 0x200B, count: 1 },
            { kind: "hidden", codePoint: 0x200C, count: 1 },
        ]);
    });

    it("does not join two runs that text stands between", () => {
        expect(splitHiddenCharacters("\u200Bx\u200B")).toEqual([
            { kind: "hidden", codePoint: 0x200B, count: 1 },
            { kind: "text", text: "x" },
            { kind: "hidden", codePoint: 0x200B, count: 1 },
        ]);
    });

    it("gives back the text exactly when the pieces are joined", () => {
        for (const text of ["", "\u202E", "a\r\rb\r\n\u0000\u0000c\uFEFF", "x\u{E0041}\u{E0041}y\u200D"]) {
            expect(joined(splitHiddenCharacters(text))).toBe(text);
        }
    });

    it("is not thrown off by a call that came before it", () => {
        splitHiddenCharacters("a\u202Eb");
        expect(splitHiddenCharacters("\u202Eb")[0]).toEqual({ kind: "hidden", codePoint: 0x202E, count: 1 });
    });

    it("writes a code point the way Unicode does", () => {
        expect(codePointLabel(0x7)).toBe("U+0007");
        expect(codePointLabel(0x202E)).toBe("U+202E");
        expect(codePointLabel(0xE0041)).toBe("U+E0041");
    });
});
