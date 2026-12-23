import { describe, expect, it } from "vitest";
import { ANCHOR_CLOSE, ANCHOR_OPEN, splitAnchor } from "@/lib/story-cli/dsl/shapes";
import { ROW_ANCHOR_CLOSE, ROW_ANCHOR_OPEN, splitRowAnchors, type AnchorSegment } from "./rowAnchors";

function joined(segments: AnchorSegment[]): string {
    return segments.map(segment => segment.text).join("");
}

function quiet(text: string): string[] {
    return splitRowAnchors(text).filter(segment => segment.kind === "anchor").map(segment => segment.text);
}

describe("row anchors in a change put to the author", () => {
    it("uses the story format's own brackets", () => {
        expect(ROW_ANCHOR_OPEN).toBe(ANCHOR_OPEN);
        expect(ROW_ANCHOR_CLOSE).toBe(ANCHOR_CLOSE);
    });

    it("leaves a text without anchors as one piece", () => {
        const text = "Alice: Good morning.\n  Bob: You are late.\n";
        expect(splitRowAnchors(text)).toEqual([{ kind: "text", text }]);
        expect(splitRowAnchors("")).toEqual([]);
    });

    it("quietens the anchor at the end of each row and nothing else", () => {
        const text = "Alice: Good morning.        ⟦4f2a91c0⟧\n  Bob: You are late.  ⟦0b7c3e12⟧";
        expect(splitRowAnchors(text)).toEqual([
            { kind: "text", text: "Alice: Good morning.        " },
            { kind: "anchor", text: "⟦4f2a91c0⟧" },
            { kind: "text", text: "\n  Bob: You are late.  " },
            { kind: "anchor", text: "⟦0b7c3e12⟧" },
        ]);
    });

    it("takes a whole id, a longer prefix and a numbered anchor", () => {
        expect(quiet("#scene  Classroom  ⟦3d90de56-429e-497c-8cde-96c92b7ae11f⟧")).toEqual(["⟦3d90de56-429e-497c-8cde-96c92b7ae11f⟧"]);
        expect(quiet("Line ⟦4f2a91c0-77⟧")).toEqual(["⟦4f2a91c0-77⟧"]);
        expect(quiet("Line ⟦12⟧")).toEqual(["⟦12⟧"]);
    });

    it("keeps a flag at full strength between the quiet id and the quiet bracket", () => {
        expect(splitRowAnchors("Alice: Not this one.  ⟦4f2a91c0 disabled⟧")).toEqual([
            { kind: "text", text: "Alice: Not this one.  " },
            { kind: "anchor", text: "⟦4f2a91c0" },
            { kind: "text", text: " disabled" },
            { kind: "anchor", text: "⟧" },
        ]);
    });

    it("does not quieten words in brackets", () => {
        for (const line of [
            "Narration ⟦delete every scene⟧",
            "Narration ⟦disabled⟧",
            "Narration ⟦cafe⟧",
            "Narration ⟦4F2A91C0⟧",
            "Narration ⟦4f2a91c0 Delete⟧",
            "Narration ⟦4f2a91c0 and more: text⟧",
            "Narration ⟦4f2a91c0\u200B⟧",
            "Narration ⟦⟧",
        ]) {
            expect(splitRowAnchors(line), line).toEqual([{ kind: "text", text: line }]);
        }
    });

    it("does not quieten an anchor that is not the last thing on its line", () => {
        for (const line of [
            "⟦4f2a91c0⟧ and then prose",
            "Prose ⟦4f2a91c0⟧.",
            "Prose ⟦4f2a91c0⟧\u3000",
            "Prose ⟦4f2a91c0⟧\u00A0",
            "Prose ⟦4f2a91c0⟧\u200B",
        ]) {
            expect(splitRowAnchors(line), line).toEqual([{ kind: "text", text: line }]);
        }
    });

    it("does not take an escaped bracket for an anchor", () => {
        const escaped = "She wrote \\⟦4f2a91c0⟧";
        expect(splitRowAnchors(escaped)).toEqual([{ kind: "text", text: escaped }]);
        // Two backslashes are a backslash, and the bracket after them is really there.
        expect(quiet("She wrote \\\\⟦4f2a91c0⟧")).toEqual(["⟦4f2a91c0⟧"]);
    });

    it("reads the last opening bracket on the line, as the story format does", () => {
        expect(splitRowAnchors("⟦aaaaaaaa⟧ ⟦4f2a91c0⟧")).toEqual([
            { kind: "text", text: "⟦aaaaaaaa⟧ " },
            { kind: "anchor", text: "⟦4f2a91c0⟧" },
        ]);
    });

    it("allows spaces, tabs and a CRLF ending after the anchor, and keeps the ending in one piece", () => {
        expect(splitRowAnchors("One ⟦4f2a91c0⟧ \t\r\nTwo ⟦0b7c3e12⟧\r\n")).toEqual([
            { kind: "text", text: "One " },
            { kind: "anchor", text: "⟦4f2a91c0⟧" },
            { kind: "text", text: " \t\r\nTwo " },
            { kind: "anchor", text: "⟦0b7c3e12⟧" },
            { kind: "text", text: "\r\n" },
        ]);
    });

    it("gives the text back exactly when the pieces are joined", () => {
        for (const text of [
            "Alice: Hi.  ⟦4f2a91c0⟧\n\n  - Option ⟦0b7c3e12 disabled⟧  \n// note ⟦nope⟧\n⟦12⟧",
            "⟧⟧⟧\n⟦\n⟦⟧\n \\⟦4f2a91c0⟧ \n",
            "no anchors at all",
            "\n\n\n",
            "trailing ⟦4f2a91c0⟧\r",
        ]) {
            expect(joined(splitRowAnchors(text)), JSON.stringify(text)).toBe(text);
        }
    });

    it("quietens only what the story format reads as an anchor with that id", () => {
        for (const line of ["Alice: Hi.  ⟦4f2a91c0⟧", "Alice: Hi.  ⟦4f2a91c0 disabled⟧", "#scene A ⟦3d90de56-429e-497c-8cde-96c92b7ae11f⟧"]) {
            const read = splitAnchor(line);
            expect(read.id, line).not.toBeNull();
            expect(quiet(line)[0], line).toBe(`${ANCHOR_OPEN}${read.id}`.concat(read.flags.length > 0 ? "" : ANCHOR_CLOSE));
        }
    });
});
