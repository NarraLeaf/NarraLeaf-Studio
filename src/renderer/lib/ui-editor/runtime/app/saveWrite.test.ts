import { describe, expect, it, vi } from "vitest";
import { DEFAULT_AUTO_SAVE_CONFIGURATION } from "@shared/types/saves";
import { AutoSaveScheduler } from "./autoSaveScheduler";
import { createMutationQueue } from "./mutationQueue";
import { serializeGameSave } from "./saveWrite";

describe("autosave snapshot ownership", () => {
    it("does not serialize a superseded playthrough after its requested screenshot finishes", async () => {
        let playthrough = 1;
        let releasePicture = () => undefined as void;
        let pictureStarted = () => undefined as void;
        const started = new Promise<void>(resolve => { pictureStarted = resolve; });
        const picture = new Promise<void>(resolve => { releasePicture = resolve; });
        const oldGame = { serialize: vi.fn(() => "old game") };
        const newGame = { serialize: vi.fn(() => "new game") };
        let game = oldGame;
        const written: string[] = [];
        const scheduler = new AutoSaveScheduler({
            getConfig: () => DEFAULT_AUTO_SAVE_CONFIGURATION,
            isPlaying: () => true,
            playthrough: () => playthrough,
            write: async (_id, reason, captured, isCurrent) => {
                const liveGame = game;
                if (reason === "requested") {
                    pictureStarted();
                    await picture;
                }
                written.push(serializeGameSave(liveGame, captured, isCurrent));
            },
            listStored: async () => [],
            log: () => undefined,
        });

        const saving = scheduler.writeNow();
        const result = saving.then(() => "written", () => "cancelled");
        await started;
        playthrough = 2;
        game = newGame;
        scheduler.markStoryAdvanced();
        releasePicture();

        expect(await result).toBe("cancelled");
        expect(oldGame.serialize).not.toHaveBeenCalled();
        expect(written).toEqual([]);
        await scheduler.tick();
        expect(written).toEqual(["new game"]);
    });
});

describe("slot mutations", () => {
    it("keeps a deletion behind a delayed capture, including a lost write reply", async () => {
        const enqueue = createMutationQueue();
        const frame = Promise.withResolvers<void>();
        const events: string[] = [];
        const write = enqueue("slot", async () => {
            await frame.promise;
            events.push("written");
            throw new Error("lost reply");
        });
        const remove = enqueue("slot", async () => { events.push("deleted"); });
        await enqueue("other", async () => { events.push("other"); });
        expect(events).toEqual(["other"]);
        frame.resolve();
        await expect(write).rejects.toThrow("lost reply");
        await remove;
        expect(events).toEqual(["other", "written", "deleted"]);
    });
});
