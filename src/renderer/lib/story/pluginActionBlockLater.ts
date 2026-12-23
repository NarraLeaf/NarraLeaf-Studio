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

/** How long the editor waits for such a block before it says the action failed. */
export const BLOCK_LATER_WAIT_MS = 5000;

/** What a request fails with when the plugin has not answered in that time. */
export class BlockLaterTimeout extends Error {}

export type BlockRequest = {
    actionId: string;
    /** The block as `createBlock` answered it: on its way. */
    block: PromiseLike<StoryBlock>;
    /**
     * Whether what the author asked for still stands: the slot they committed is still open, over
     * the row it covered then. Asked when the block arrives - they may have pressed Escape, moved
     * on, or gone back to working on that row, and a row written over any of those is not theirs.
     */
    stillWanted(): boolean;
    place(block: StoryBlock): void;
    failed(error: unknown): void;
};

export type BlockWait = {
    /**
     * Whether this action's block is already on its way to a place that still stands. A second
     * Enter while it is would otherwise write the row twice.
     */
    isExpecting(actionId: string): boolean;
    /** Wait for a block. Takes the place of one that is being waited for: that one is not placed. */
    expect(request: BlockRequest): void;
    /** Stop waiting; what arrives after this is dropped. */
    cancel(): void;
};

/**
 * Waiting for the block of a plugin that answers later, one at a time.
 *
 * The plugin decides when it answers and whether it does, and none of that may be the editor's
 * trouble: a block is placed only where it was asked for and only while that is still what the
 * author wants, a plugin that never answers is given up on and said to have failed, and nothing it
 * does keeps another plugin's action from being used.
 */
export function createBlockWait(waitMs: number = BLOCK_LATER_WAIT_MS): BlockWait {
    let waiting: { request: BlockRequest; timer: ReturnType<typeof setTimeout> } | null = null;
    const cancel = (): void => {
        if (waiting) {
            clearTimeout(waiting.timer);
            waiting = null;
        }
    };
    return {
        isExpecting: actionId => waiting !== null && waiting.request.actionId === actionId && waiting.request.stillWanted(),
        expect: request => {
            cancel();
            /** Whether this is still the request being waited for; it is not from here on. */
            const settle = (): boolean => {
                if (waiting?.request !== request) {
                    return false;
                }
                cancel();
                return true;
            };
            waiting = {
                request,
                timer: setTimeout(() => {
                    if (settle()) {
                        request.failed(new BlockLaterTimeout("The plugin did not answer"));
                    }
                }, waitMs),
            };
            request.block.then(
                block => {
                    if (!settle() || !request.stillWanted()) {
                        return;
                    }
                    try {
                        request.place(block);
                    } catch (error) {
                        request.failed(error);
                    }
                },
                error => {
                    if (settle()) {
                        request.failed(error);
                    }
                },
            );
        },
        cancel,
    };
}
