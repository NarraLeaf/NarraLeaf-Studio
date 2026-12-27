import { describe, expect, it } from "vitest";
import type { StoryScene } from "@shared/types/story";
import type { EditorMode, InsertSlot } from "./storySceneEditorTypes";
import { committedSlot, slotStillStands } from "./storyInsertSlotStanding";

const row = (id: string, text: string) => ({ id, kind: "narration", parentId: null, childrenIds: [], payload: { text } });
const scene = (text = "typed before") => ({ blocks: { a: row("a", "above"), b: row("b", text) }, rootBlockIds: ["a", "b"] }) as unknown as StoryScene;
const slot: InsertSlot = { afterBlockId: "a", focusToken: 1, replaceBlockId: "b" };
const insert = (over: Partial<InsertSlot> = {}): EditorMode => ({ kind: "insert", slot: { ...slot, ...over }, initialValue: "" }) as EditorMode;

describe("a slot something was asked for", () => {
    const asked = committedSlot(slot, scene());

    it("still stands while it is open over the same row, however often it was made anew", () => {
        expect(slotStillStands(asked, insert(), scene())).toBe(true);
        expect(slotStillStands(asked, insert({ focusToken: 9 }), scene())).toBe(true);
    });

    it("does not once it was closed, which gives the covered row back", () => {
        expect(slotStillStands(asked, { kind: "idle" }, scene())).toBe(false);
        expect(slotStillStands(asked, { kind: "text", blockId: "b", value: "" }, scene())).toBe(false);
    });

    it("does not once it is somewhere else", () => {
        expect(slotStillStands(asked, insert({ afterBlockId: "b" }), scene())).toBe(false);
        expect(slotStillStands(asked, insert({ replaceBlockId: undefined }), scene())).toBe(false);
        expect(slotStillStands(asked, insert({ target: { parentId: "a", beforeBlockId: null } }), scene())).toBe(false);
    });

    it("does not once the row it covers was changed or taken away", () => {
        expect(slotStillStands(asked, insert(), scene("changed since"))).toBe(false);
        const without = scene();
        delete without.blocks.b;
        expect(slotStillStands(asked, insert(), without)).toBe(false);
    });
});
