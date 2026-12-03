import { describe, expect, it } from "vitest";
import type { LiveDictionaryOp, LiveDocument } from "@shared/live/ops";
import type { ProjectOp } from "@shared/authority/project";
import { drawsEarly, TeamEarlyEdits } from "./teamEarly";
import type { TeamBefore } from "./teamUndo";

const DOC: LiveDocument = { doc: "dictionary" };
const set = (term: string, reading: string | null): LiveDictionaryOp => ({ op: "set-dictionary-entry", term, entry: reading === null ? null : { term, reading } });

/** A dictionary as a map of term to reading, with an inverse that puts the reading back. */
function harness(options: { noInverse?: boolean } = {}) {
    const terms = new Map<string, string>();
    const applied: string[] = [];
    const diverged: string[] = [];
    const early = new TeamEarlyEdits({
        apply: (_document, op) => {
            const entry = op as Extract<LiveDictionaryOp, { op: "set-dictionary-entry" }>;
            applied.push(`${entry.term}=${entry.entry?.reading ?? "-"}`);
            if (entry.entry === null) terms.delete(entry.term);
            else terms.set(entry.term, entry.entry.reading ?? "");
        },
        before: (_document, op) => {
            const term = (op as { term: string }).term;
            return { kind: "live", before: { op: "set-dictionary-entry", entry: terms.has(term) ? { term, reading: terms.get(term) } : null } } as TeamBefore;
        },
        takeBack: (_document, op, _derived, before) => {
            if (options.noInverse) return null;
            const was = (before as { before: { entry: { reading?: string } | null } }).before.entry;
            return { op: set((op as { term: string }).term, was === null ? null : was.reading ?? "") };
        },
        diverged: detail => diverged.push(detail),
    });
    return { terms, applied, diverged, early };
}

describe("edits drawn before the server answers", () => {
    it("draws in a microtask, not inside the call that sent it", async () => {
        const { early, terms } = harness();
        early.show(DOC, set("a", "1"), undefined, "c1");
        expect(terms.get("a")).toBeUndefined();
        await Promise.resolve();
        expect(terms.get("a")).toBe("1");
    });

    it("lands this window's own effects out of order on the server's copy, redrawing what is still on its way", async () => {
        const { early, terms, applied } = harness();
        early.show(DOC, set("a", "1"), undefined, "c1");
        early.show(DOC, set("a", "2"), undefined, "c2");
        await Promise.resolve();
        expect(terms.get("a")).toBe("2");

        // The server applied the second first: the screen ends on what it will hold, "1".
        early.land(DOC, "c2", set("a", "2"), undefined, drawn => {
            expect(drawn).toBeUndefined();
            terms.set("a", "2");
        });
        expect(terms.get("a")).toBe("1");
        early.land(DOC, "c1", set("a", "1"), undefined, drawn => {
            expect(drawn).toBeDefined();
        });
        expect(terms.get("a")).toBe("1");
        expect(early.has(DOC)).toBe(false);
        expect(applied).toEqual(["a=1", "a=2", "a=1", "a=-", "a=1"]);
    });

    it("takes back only the refused edit, keeping the one after it", async () => {
        const { early, terms } = harness();
        early.show(DOC, set("a", "1"), undefined, "c1");
        early.show(DOC, set("b", "2"), undefined, "c2");
        await Promise.resolve();
        expect(early.refuse(DOC, "c1")).toBe(true);
        expect([...terms]).toEqual([["b", "2"]]);
        expect(early.refuse(DOC, "c1")).toBe(false);
    });

    it("reports a divergence when an edit with no inverse has to come off the screen", async () => {
        const { early, diverged } = harness({ noInverse: true });
        early.show(DOC, set("a", "1"), undefined, "c1");
        await Promise.resolve();
        early.refuse(DOC, "c1");
        expect(diverged).toHaveLength(1);
        expect(early.has(DOC)).toBe(false);
    });

    it("leaves the story, asset files, asset deletion and character deletion to the server's answer", () => {
        expect(drawsEarly({ doc: "story", storyId: "s" }, { op: "rename-story", name: "x" } as ProjectOp)).toBe(false);
        expect(drawsEarly({ doc: "characters" }, { op: "delete-character", characterId: "c" } as ProjectOp)).toBe(false);
        expect(drawsEarly({ doc: "assets", assetType: "image" }, { op: "delete-assets", assetType: "image", assetIds: ["x"] } as ProjectOp)).toBe(false);
        expect(drawsEarly(DOC, set("a", "1"))).toBe(true);
        const { early } = harness();
        expect(early.show({ doc: "story", storyId: "s" }, { op: "rename-story", name: "x" } as ProjectOp, undefined, "c")).toBe(false);
    });
});
