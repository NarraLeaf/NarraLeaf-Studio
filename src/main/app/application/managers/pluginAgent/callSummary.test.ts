import { describe, expect, it } from "vitest";
import { CALL_DETAIL_MAX_CHARS, formatCallDetail, summarizeCallArgs } from "./callSummary";

/**
 * The one line the window shows under a tool's title. It is read by a person deciding whether a
 * change may be made, so it says what the call names and leaves the bookkeeping out.
 */

describe("the line for one call", () => {
    it("names the arguments that say what the call is about", () => {
        expect(summarizeCallArgs({ scene: "hallway", text: "Hello" })).toBe("scene: hallway · text: Hello");
    });

    it("leaves out the arguments that only say how to call the tool", () => {
        expect(summarizeCallArgs({
            project: "/Users/author/game",
            baseRevision: 12,
            dryRun: false,
            confirmSwitch: true,
            reason: "because",
            timeoutMs: 5000,
            name: "Aoi",
        })).toBe("name: Aoi");
    });

    it("leaves out what is empty", () => {
        expect(summarizeCallArgs({ scene: "", other: null, third: undefined, name: "Aoi" })).toBe("name: Aoi");
    });

    it("reads a number, a boolean and a list as a person would", () => {
        expect(summarizeCallArgs({ count: 3, replace: true, assets: ["a.png", "b.png"] })).toBe("count: 3 · replace: true · assets: 2 items");
    });

    it("names at most four arguments", () => {
        const line = summarizeCallArgs({ a: "1", b: "2", c: "3", d: "4", e: "5" });
        expect(line.split(" · ")).toHaveLength(4);
        expect(line).toBe("a: 1 · b: 2 · c: 3 · d: 4");
    });

    it("cuts a long value and keeps the line on one line", () => {
        const line = summarizeCallArgs({ text: "x".repeat(200) });
        expect(line.endsWith("…")).toBe(true);
        expect(line.length).toBeLessThan(70);
        expect(summarizeCallArgs({ text: "one\ntwo   three" })).toBe("text: one two three");
    });

    it("is empty for a call that names nothing", () => {
        expect(summarizeCallArgs({})).toBe("");
        expect(summarizeCallArgs(undefined)).toBe("");
        expect(summarizeCallArgs({ project: "/Users/author/game", dryRun: true })).toBe("");
    });

    it("shows a value as it was given, without interpreting it", () => {
        expect(summarizeCallArgs({ name: "<b>bold</b>" })).toBe("name: <b>bold</b>");
    });

    it("drops the row and scene anchors a story source carries, which name nothing a person reads", () => {
        const source = "#nlstory 1 #story 骨架 #scene 走廊 ⟦f306e2d5-70c0-421b-ba8a-c7b2d3ce9d33⟧\nNarra: 你迟到了。 ⟦4f2a91c0⟧";
        expect(summarizeCallArgs({ source })).toBe("source: #nlstory 1 #story 骨架 #scene 走廊 Narra: 你迟到了。");
    });
});

describe("the detail preview for one call", () => {
    it("keeps strings readable and pretty-prints structured values, without the project path", () => {
        const detail = formatCallDetail({
            project: "/Users/author/game",
            scene: "hallway",
            source: "line one\nline two",
            options: { replace: true },
        });
        expect(detail).toContain("scene:\nhallway");
        expect(detail).toContain("source:\nline one\nline two");
        expect(detail).toContain('options:\n{\n  "replace": true\n}');
        expect(detail).not.toContain("/Users/author/game");
    });

    it("shows an empty string as a value and skips undefined", () => {
        expect(formatCallDetail({ name: "", missing: undefined })).toBe('name:\n""');
        expect(formatCallDetail({})).toBe("");
        expect(formatCallDetail(undefined)).toBe("");
    });

    it("caps a very large preview", () => {
        const detail = formatCallDetail({ source: "x".repeat(CALL_DETAIL_MAX_CHARS * 2) });
        expect(detail.length).toBeLessThanOrEqual(CALL_DETAIL_MAX_CHARS);
        expect(detail.endsWith("…")).toBe(true);
    });
});
