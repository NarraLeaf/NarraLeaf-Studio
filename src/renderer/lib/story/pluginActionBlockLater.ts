import type { StoryBlock } from "@shared/types/story";

/**
 * A plugin story action's block that is on its way.
 *
 * A plugin written into Studio's page answers `createBlock` on the spot. One that runs in a frame
 * of its own cannot: Studio and the frame only ever talk in messages, so its answer is a message
 * away. The registration Studio keeps for such a plugin hands back one of these from `createBlock`,
 * and the scene editor - the only caller - puts the row in when it arrives.
 *
 * Internal to Studio. A plugin's own `createBlock` returns a block, as its type says.
 */
export function blockLater(block: Promise<StoryBlock>): StoryBlock {
    return block as unknown as StoryBlock;
}

export function isBlockLater(value: unknown): value is PromiseLike<StoryBlock> {
    return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}
