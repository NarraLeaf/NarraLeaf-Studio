import { describe, expect, it } from "vitest";
import { KEYBINDING_CATALOG } from "./keybindingCatalog";
import { findKeybindingConflicts } from "./keybindingConflicts";

/** The settings table's rows, with the given overrides in force. */
function rowsWith(overrides: Record<string, string> = {}) {
    return KEYBINDING_CATALOG.map(entry => ({ id: entry.id, effectiveKey: overrides[entry.id] ?? entry.key }));
}

/** Each conflicting id with the ids it conflicts with. */
function conflictsWith(overrides: Record<string, string> = {}): Record<string, string[]> {
    return Object.fromEntries(
        [...findKeybindingConflicts(rowsWith(overrides))].map(([id, others]) => [id, others.map(other => other.id)]),
    );
}

describe("findKeybindingConflicts", () => {
    it("finds none among the defaults", () => {
        // The audio and video previews share their keys on purpose, and so do the motion editor and
        // the motion library. Compared by group, every one of those rows warned about its own twin.
        expect(conflictsWith()).toEqual({});
    });

    it("flags two commands of one editor on the same chord, and only those", () => {
        // `i` marks the start in the audio preview. The video preview's `r` is not involved.
        expect(conflictsWith({ "assets.audio.loop": "i" })).toEqual({
            "assets.audio.loop": ["assets.audio.mark-in"],
            "assets.audio.mark-in": ["assets.audio.loop"],
        });
    });

    it("leaves a chord alone when the other command listens somewhere else in the group", () => {
        expect(conflictsWith({ "assets.rename": "space" })).toEqual({});
        expect(conflictsWith({ "story-motion.library.rename": "space" })).toEqual({});
    });

    it("compares chords whatever order their modifiers are written in", () => {
        expect(conflictsWith({ "story.duplicate": "Shift+Mod+Z" })).toEqual({
            "story.duplicate": ["story.redo"],
            "story.redo": ["story.duplicate"],
        });
    });

    it("compares the bindings the catalog does not know with each other", () => {
        const rows = [
            { id: "plugin.one", effectiveKey: "mod+z" },
            { id: "plugin.two", effectiveKey: "mod+z" },
            ...rowsWith(),
        ];
        expect([...findKeybindingConflicts(rows).keys()]).toEqual(["plugin.one", "plugin.two"]);
    });
});
