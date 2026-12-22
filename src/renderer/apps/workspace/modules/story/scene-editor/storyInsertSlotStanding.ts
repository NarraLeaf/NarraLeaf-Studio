import type { StoryBlock, StoryScene } from "@shared/types/story";
import type { EditorMode, InsertSlot } from "./storySceneEditorTypes";

/** A slot as it was when something was asked for it that would only arrive later. */
export type CommittedSlot = {
    slot: InsertSlot;
    /** The row it stood in place of, as it read then; null when it covered none. */
    covered: string | null;
};

function coveredRow(slot: InsertSlot, scene: StoryScene | null | undefined): string | null {
    const row: StoryBlock | undefined = slot.replaceBlockId ? scene?.blocks[slot.replaceBlockId] : undefined;
    return row ? JSON.stringify(row) : null;
}

export function committedSlot(slot: InsertSlot, scene: StoryScene | null | undefined): CommittedSlot {
    return { slot, covered: coveredRow(slot, scene) };
}

/**
 * Whether the slot is still open where it was, over the row it covered.
 *
 * Not whether it is the same object: typing on in it, or focus coming back to it, makes it anew.
 * Escape closes it and gives the covered row back; opening another row, or another slot, moves it;
 * and the covered row may have been written by somebody else in the meantime - and what is put in
 * its place would take that with it.
 */
export function slotStillStands(asked: CommittedSlot, mode: EditorMode, scene: StoryScene | null | undefined): boolean {
    if (mode.kind !== "insert") {
        return false;
    }
    const { slot } = mode;
    return slot.afterBlockId === asked.slot.afterBlockId
        && slot.replaceBlockId === asked.slot.replaceBlockId
        && slot.target?.parentId === asked.slot.target?.parentId
        && slot.target?.beforeBlockId === asked.slot.target?.beforeBlockId
        && coveredRow(slot, scene) === asked.covered;
}
