import { describe, expect, it } from "vitest";
import { describeCallChange } from "./callSummary";

/**
 * What the window lists under a tool's title. It is read by a person deciding whether a change may
 * be made, and the call then runs with exactly these arguments - so the property that matters is
 * that nothing the call carries is missing from the list or shortened in it.
 */

describe("the arguments of one call, as the window lists them", () => {
    it("lists every argument in the order the call gave them", () => {
        expect(describeCallChange({ scene: "hallway", baseRevision: 12, dryRun: false, reason: "because" })).toEqual([
            { name: "scene", value: "hallway" },
            { name: "baseRevision", value: "12" },
            { name: "dryRun", value: "false" },
            { name: "reason", value: "because" },
        ]);
    });

    it("keeps a long value whole, and everything after it", () => {
        const source = `# ${"x".repeat(50_000)}\nHIDDEN-PAYLOAD`;
        const change = describeCallChange({ source, after: "LAST-ARGUMENT" });
        expect(change[0]).toEqual({ name: "source", value: source });
        expect(change[0]!.value.endsWith("HIDDEN-PAYLOAD")).toBe(true);
        expect(change[1]).toEqual({ name: "after", value: "LAST-ARGUMENT" });
    });

    it("lists more arguments than anyone would name on one line", () => {
        const args = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`argument${index}`, index]));
        expect(describeCallChange(args)).toHaveLength(40);
    });

    it("keeps a string as it was given, line breaks and anchors included", () => {
        const source = "#scene 走廊 ⟦f306e2d5-70c0-421b-ba8a-c7b2d3ce9d33⟧\nNarra: 你迟到了。 ⟦4f2a91c0⟧\n\n<b>bold</b>";
        expect(describeCallChange({ source })).toEqual([{ name: "source", value: source }]);
    });

    it("hands over characters that draw nothing, for the window to make visible", () => {
        const value = "safe\u202Eevil\u200B";
        expect(describeCallChange({ name: value })[0]!.value).toBe(value);
    });

    it("writes a structured value as indented JSON, whole", () => {
        expect(describeCallChange({ options: { replace: true, assets: ["a.png", "b.png"] }, none: null })).toEqual([
            { name: "options", value: '{\n  "replace": true,\n  "assets": [\n    "a.png",\n    "b.png"\n  ]\n}' },
            { name: "none", value: "null" },
        ]);
    });

    it("lists an empty string, and leaves out only what is not sent", () => {
        expect(describeCallChange({ name: "", missing: undefined })).toEqual([{ name: "name", value: "" }]);
    });

    it("leaves out the arguments the window shows in a form of its own, and no others", () => {
        expect(describeCallChange({ project: "/somewhere/else", path: "/elsewhere/game" }, ["project"])).toEqual([
            { name: "path", value: "/elsewhere/game" },
        ]);
        expect(describeCallChange({ project: "/somewhere/else" })).toEqual([{ name: "project", value: "/somewhere/else" }]);
    });

    it("is empty for a call that carries nothing", () => {
        expect(describeCallChange({})).toEqual([]);
        expect(describeCallChange(undefined)).toEqual([]);
    });

    it("lists a value that cannot be serialised instead of dropping it", () => {
        const loop: Record<string, unknown> = {};
        loop.self = loop;
        expect(describeCallChange({ loop })).toEqual([{ name: "loop", value: "[object Object]" }]);
    });
});
