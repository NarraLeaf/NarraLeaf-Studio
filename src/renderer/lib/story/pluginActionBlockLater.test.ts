import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoryBlock } from "@shared/types/story";
import { BlockLaterTimeout, blockLater, createBlockWait, isBlockLater } from "./pluginActionBlockLater";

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

describe("waiting for a plugin's block", () => {
    function request(actionId = "demo.a") {
        let arrive: (block: StoryBlock) => void = () => undefined;
        let refuse: (error: Error) => void = () => undefined;
        const block = new Promise<StoryBlock>((resolve, reject) => {
            arrive = resolve;
            refuse = reject;
        });
        const state = { wanted: true };
        return { actionId, block, arrive, refuse, state, stillWanted: () => state.wanted, place: vi.fn(), failed: vi.fn() };
    }

    afterEach(() => {
        vi.useRealTimers();
    });

    it("places the block where it was asked for", async () => {
        const wait = createBlockWait();
        const asked = request();
        wait.expect(asked);
        expect(wait.isExpecting("demo.a")).toBe(true);
        asked.arrive(BLOCK);
        await asked.block;
        expect(asked.place).toHaveBeenCalledWith(BLOCK);
        expect(wait.isExpecting("demo.a")).toBe(false);
    });

    it("places nothing once the author has left the slot, and takes a new request there", async () => {
        const wait = createBlockWait();
        const asked = request();
        wait.expect(asked);
        asked.state.wanted = false;
        // The same action again, somewhere else: not a second press of the first.
        expect(wait.isExpecting("demo.a")).toBe(false);
        asked.arrive(BLOCK);
        await asked.block;
        expect(asked.place).not.toHaveBeenCalled();
        expect(asked.failed).not.toHaveBeenCalled();
    });

    it("gives up on a plugin that does not answer, says so once, and drops what comes after", async () => {
        vi.useFakeTimers();
        const wait = createBlockWait();
        const asked = request();
        wait.expect(asked);
        vi.advanceTimersByTime(5000);
        expect(asked.failed).toHaveBeenCalledTimes(1);
        // Told apart from what a plugin throws: the author reads it in the editor's language.
        expect(asked.failed.mock.calls[0]![0]).toBeInstanceOf(BlockLaterTimeout);
        expect(wait.isExpecting("demo.a")).toBe(false);
        asked.arrive(BLOCK);
        await asked.block;
        expect(asked.place).not.toHaveBeenCalled();
        expect(asked.failed).toHaveBeenCalledTimes(1);
    });

    it("does not let one plugin's silence keep another's action from being used", async () => {
        const wait = createBlockWait();
        const silent = request("silent.a");
        const other = request("other.b");
        wait.expect(silent);
        expect(wait.isExpecting("other.b")).toBe(false);
        wait.expect(other);
        other.arrive(BLOCK);
        await other.block;
        expect(other.place).toHaveBeenCalledTimes(1);
        silent.arrive(BLOCK);
        await silent.block;
        expect(silent.place).not.toHaveBeenCalled();
    });

    it("reports what the plugin threw, and nothing at all once the editor is gone", async () => {
        const wait = createBlockWait();
        const asked = request();
        wait.expect(asked);
        asked.refuse(new Error("no such achievement"));
        await asked.block.catch(() => undefined);
        await Promise.resolve();
        expect(asked.failed).toHaveBeenCalledTimes(1);

        const after = request();
        wait.expect(after);
        wait.cancel();
        after.refuse(new Error("late"));
        await after.block.catch(() => undefined);
        await Promise.resolve();
        expect(after.failed).not.toHaveBeenCalled();
    });
});
