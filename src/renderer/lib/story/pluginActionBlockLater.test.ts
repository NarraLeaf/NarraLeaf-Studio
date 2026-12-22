import { describe, expect, it } from "vitest";
import type { StoryBlock } from "@shared/types/story";
import { blockLater, isBlockLater } from "./pluginActionBlockLater";

const BLOCK = { id: "b1", kind: "action", parentId: null, childrenIds: [], payload: {} } as unknown as StoryBlock;

describe("a plugin story action's block that is on its way", () => {
    it("is told apart from a block that is already there", async () => {
        expect(isBlockLater(BLOCK)).toBe(false);
        expect(isBlockLater(null)).toBe(false);
        expect(isBlockLater("b1")).toBe(false);
        const later = blockLater(Promise.resolve(BLOCK));
        expect(isBlockLater(later)).toBe(true);
        await expect(later as unknown as Promise<StoryBlock>).resolves.toBe(BLOCK);
    });
});
