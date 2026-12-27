import { describe, expect, it } from "vitest";
import { describeSealedPatch, describeUnreadSaveStory } from "./patchReport";

describe("the line that says what a patch came to", () => {
    it("counts the content changes, which are the whole of most patches", () => {
        // A rewritten line of dialogue changes no file. Counting files alone said "0 changed, 0 B".
        expect(describeSealedPatch({ contentChanges: 8, carried: 0, skipped: 57, bytes: 6 * 1024 }))
            .toBe("8 content change(s), 0 file(s) changed, 57 unchanged, 6.0 KB");
    });

    it("says nothing about content changes for a file that carries the content whole", () => {
        expect(describeSealedPatch({ contentChanges: null, carried: 1, skipped: 56, bytes: 512 }))
            .toBe("1 file(s) changed, 56 unchanged, 512 B");
    });

    it("counts entries when there was no build to compare against", () => {
        expect(describeSealedPatch({ contentChanges: null, carried: 1, skipped: null, bytes: 512 })).toBe("1 entry, 512 B");
        expect(describeSealedPatch({ contentChanges: null, carried: 58, skipped: null, bytes: 512 })).toBe("58 entries, 512 B");
    });
});

describe("a story the save check could not read", () => {
    it("is named, with the build it came from and the reason", () => {
        const line = describeUnreadSaveStory({ story: "Side story", message: "Scene not found: x", build: "previous" });
        expect(line).toContain('"Side story"');
        expect(line).toContain("the build being updated");
        expect(line).toContain("Scene not found: x");
        // Nothing stands above it to point at: the losses each have a line of their own, or none.
        expect(line).not.toContain("above");
        expect(describeUnreadSaveStory({ story: "Side story", message: "m", build: "new" })).toContain("the new build");
    });
});
