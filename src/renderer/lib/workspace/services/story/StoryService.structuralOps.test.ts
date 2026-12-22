import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryBlock, StoryBlockId, StoryId, StorySceneId } from "@shared/types/story";
import { HistoryService } from "../history/HistoryService";
import { projectHistoryScope, storySceneHistoryScope } from "../history/historyScopes";
import { Services } from "../services";
import { StoryService } from "./StoryService";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

/**
 * A story service over an in-memory filesystem.
 *
 * Structural operations touch two scenes and the outline at once, so what these tests assert is the
 * whole document before and after - byte-identical after an undo is the only claim worth making
 * about an edit that spans several places at the same time.
 */
function createHarness() {
    const history = new HistoryService();
    const service = new StoryService();
    const files = new Map<string, string>();
    let nextId = 0;
    const uuid = () => {
        const n = (++nextId).toString(16).padStart(12, "0");
        return `00000000-0000-4000-8000-${n}`;
    };

    const fs = {
        writeFileNoFollowOrCreate: vi.fn(async (path: string, data: string) => {
            files.set(path, data);
            return { ok: true as const, data: undefined };
        }),
        read: vi.fn(async (path: string) => {
            const data = files.get(path);
            return data === undefined
                ? { ok: false as const, error: { message: "missing", code: "ENOENT" } }
                : { ok: true as const, data };
        }),
        deleteFile: vi.fn(async () => ({ ok: true as const, data: undefined })),
        deleteDir: vi.fn(async () => ({ ok: true as const, data: undefined })),
        isFileExists: vi.fn(async (path: string) => ({ ok: true as const, data: files.has(path) })),
        isDirExists: vi.fn(async () => ({ ok: true as const, data: true })),
        createDir: vi.fn(async () => ({ ok: true as const, data: undefined })),
        mkdir: vi.fn(async () => ({ ok: true as const, data: undefined })),
    };

    const context = {
        project: {
            resolve: (...parts: (string | string[])[]) =>
                parts.flatMap(part => (Array.isArray(part) ? part : [part])).join("/").replace(/\/+/g, "/"),
        },
        services: {
            get(id: Services) {
                switch (id) {
                    case Services.History: return history;
                    case Services.FileSystem: return fs;
                    case Services.Uuid: return { generate: uuid };
                    case Services.Project: return {};
                    default: throw new Error(`Unexpected service ${id}`);
                }
            },
        } as never,
    } as never;
    history.setContext(context);
    service.setContext(context);
    return { service, history };
}

async function seedStory(service: StoryService, history: HistoryService) {
    if (!(service as never as { index: unknown }).index) {
        (service as never as { index: unknown }).index = { schemaVersion: 1, stories: [], meta: {} };
        (service as never as { animationIndex: unknown }).animationIndex = { schemaVersion: 1, animations: [], meta: {} };
    }
    const entry = service.createStory("Tale");
    const seeded = service.getStoryDocument(entry.id).chapters[0];
    if (seeded) {
        service.deleteChapter(entry.id, seeded.id);
    }
    await service.saveStory(entry.id);
    history.clearScope(projectHistoryScope());
    return entry;
}

function narration(id: string, text: string): StoryBlock {
    return {
        id,
        parentId: null,
        childrenIds: [],
        kind: "nodeAction",
        payload: { action: "narration", text: { textId: `${id}-text`, role: "narration", value: text } },
    };
}

function addRows(service: StoryService, storyId: StoryId, sceneId: StorySceneId, ids: string[]): void {
    for (const id of ids) {
        service.insertBlock(storyId, sceneId, narration(id, id), { parentId: null, beforeBlockId: null });
    }
}

/**
 * The document as bytes, which is what "undo put it back" has to be measured against.
 *
 * Without its own `meta`: every write stamps `updatedAt`, so an undo is a write and the stamp is
 * expected to move. Everything the author can see - scene order, chapter membership, the entry
 * pointer, every row and every text id - is inside what is compared.
 */
function snapshot(service: StoryService, storyId: StoryId): string {
    const { meta: _stamp, ...document } = service.getStoryDocument(storyId);
    return JSON.stringify(document);
}

function rootIds(service: StoryService, storyId: StoryId, sceneId: StorySceneId): StoryBlockId[] {
    return [...service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds];
}

describe("StoryService structural operations", () => {
    let harness: ReturnType<typeof createHarness>;

    beforeEach(() => {
        harness = createHarness();
    });

    it("moves rows to another scene as one undo step on the source scene's stack", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        const b = service.createScene(story.id, { chapterId: chapter.id, name: "B" });
        addRows(service, story.id, a.id, ["r1", "r2", "r3"]);
        const scope = storySceneHistoryScope(story.id, a.id);
        history.clearScope(projectHistoryScope());
        history.clearScope(scope);
        const before = snapshot(service, story.id);

        expect(service.moveBlocksToScene(story.id, a.id, b.id, ["r2", "r3"], { parentId: null, beforeBlockId: null }, { scopeId: scope })).toBe(2);
        expect(rootIds(service, story.id, a.id)).toEqual(["r1"]);
        expect(rootIds(service, story.id, b.id)).toEqual(["r2", "r3"]);

        expect(history.undo(scope)).toBe(true);
        expect(snapshot(service, story.id)).toBe(before);
    });

    it("splits a scene, keeps the rows playing, and undoes the whole thing at once", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        addRows(service, story.id, a.id, ["r1", "r2", "r3"]);
        const scope = storySceneHistoryScope(story.id, a.id);
        history.clearScope(projectHistoryScope());
        const before = snapshot(service, story.id);

        const result = service.splitScene(story.id, a.id, "r2", "A 2", { scopeId: scope })!;
        expect(result.movedRowCount).toBe(2);
        // The scene would otherwise have stopped the game where the cut is, so the jump is written.
        expect(result.jumpAdded).toBe(true);

        const document = service.getStoryDocument(story.id);
        expect(document.scenes[result.sceneId].rootBlockIds).toEqual(["r2", "r3"]);
        const tail = document.scenes[a.id].blocks[rootIds(service, story.id, a.id)[1]];
        expect(tail.kind === "jump" && tail.payload.targetSceneId).toBe(result.sceneId);
        // Filed straight after the scene it came out of, in the same chapter.
        expect(document.chapters.find(item => item.id === chapter.id)!.sceneIds).toEqual([a.id, result.sceneId]);

        expect(history.undo(scope)).toBe(true);
        expect(snapshot(service, story.id)).toBe(before);
    });

    it("adds no jump when the first half already leaves the scene", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        const z = service.createScene(story.id, { chapterId: chapter.id, name: "Z" });
        addRows(service, story.id, a.id, ["r1"]);
        service.insertBlock(story.id, a.id, {
            id: "j1", parentId: null, childrenIds: [], kind: "jump", payload: { targetSceneId: z.id },
        }, { parentId: null, beforeBlockId: null });
        addRows(service, story.id, a.id, ["r2"]);

        const result = service.splitScene(story.id, a.id, "r2", "A 2")!;
        expect(result.jumpAdded).toBe(false);
        expect(rootIds(service, story.id, a.id)).toEqual(["r1", "j1"]);
    });

    it("merges two scenes back into one and undoes to the same bytes", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        addRows(service, story.id, a.id, ["r1", "r2", "r3"]);
        const scope = storySceneHistoryScope(story.id, a.id);
        const before = snapshot(service, story.id);

        const split = service.splitScene(story.id, a.id, "r2", "A 2", { scopeId: scope })!;
        const plan = service.mergeScenes(story.id, a.id, split.sceneId, [], { scopeId: scope })!;

        expect(plan.blockers).toHaveLength(0);
        expect(plan.droppedJumpBlockId).not.toBeNull();
        expect(rootIds(service, story.id, a.id)).toEqual(["r1", "r2", "r3"]);
        expect(service.getStoryDocument(story.id).scenes[split.sceneId]).toBeUndefined();

        // Two operations, two steps: the merge, then the split.
        expect(history.undo(scope)).toBe(true);
        expect(history.undo(scope)).toBe(true);
        expect(snapshot(service, story.id)).toBe(before);
    });

    it("writes nothing when the merge is refused", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        const b = service.createScene(story.id, { chapterId: chapter.id, name: "B" });
        addRows(service, story.id, a.id, ["r1"]);
        addRows(service, story.id, b.id, ["r2"]);
        const before = snapshot(service, story.id);

        const plan = service.mergeScenes(story.id, a.id, b.id, [{ kind: "blueprint", name: "Start" }])!;
        expect(plan.blockers).toHaveLength(1);
        expect(snapshot(service, story.id)).toBe(before);
    });

    it("sends every structural operation to a session that owns the story, writing nothing here and recording no step", async () => {
        const { service, history } = harness;
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        const b = service.createScene(story.id, { chapterId: chapter.id, name: "B" });
        addRows(service, story.id, a.id, ["r1", "r2"]);
        const before = snapshot(service, story.id);
        const undoBefore = history.canUndo(projectHistoryScope());
        const sent: string[] = [];
        service.setOperationSink({ handle: (_storyId, op) => (sent.push(op.op), true) });

        expect(service.moveBlocksToScene(story.id, a.id, b.id, ["r2"], { parentId: null, beforeBlockId: null })).toBe(1);
        expect([...sent].sort()).toEqual(["delete-block", "insert-block"]);
        expect(service.splitScene(story.id, a.id, "r2", "A 2")).not.toBeNull();
        expect(sent).toContain("create-scene");
        expect(service.mergeScenes(story.id, a.id, b.id)?.blockers).toEqual([]);
        expect(sent).toContain("delete-scene");
        // Nothing lands until the server's effects come back, and the team's undo records the step.
        expect(snapshot(service, story.id)).toBe(before);
        expect(history.canUndo(projectHistoryScope())).toBe(undoBefore);
    });
});

/**
 * The outline's undo runs from the project's stack while the author goes on writing in other scenes,
 * whose rows are on other stacks. Taking a deletion or a move back must not take that writing back.
 */
describe("undoing an outline edit after writing somewhere else", () => {
    async function seeded() {
        const { service, history } = createHarness();
        const story = await seedStory(service, history);
        const one = service.createChapter(story.id, "One");
        const two = service.createChapter(story.id, "Two");
        const a = service.createScene(story.id, { chapterId: one.id, name: "A" });
        const b = service.createScene(story.id, { chapterId: one.id, name: "B" });
        const c = service.createScene(story.id, { chapterId: two.id, name: "C" });
        addRows(service, story.id, a.id, ["a1", "a2"]);
        addRows(service, story.id, b.id, ["b1"]);
        addRows(service, story.id, c.id, ["c1"]);
        history.clearScope(projectHistoryScope());
        const outline = () => service.getStoryDocument(story.id).chapters.map(chapter => chapter.sceneIds);
        return { service, history, story, one, two, a, b, c, outline, project: projectHistoryScope() };
    }

    it("keeps rows written in another scene since a scene was deleted, both ways", async () => {
        const { service, history, story, a, b, c, outline, project } = await seeded();
        service.deleteScene(story.id, a.id);
        addRows(service, story.id, b.id, ["b2"]);

        expect(history.undo(project)).toBe(true);
        expect(rootIds(service, story.id, a.id)).toEqual(["a1", "a2"]);
        expect(rootIds(service, story.id, b.id)).toEqual(["b1", "b2"]);
        expect(outline()).toEqual([[a.id, b.id], [c.id]]);
        expect(service.getStoryDocument(story.id).entrySceneId).toBe(a.id);

        addRows(service, story.id, b.id, ["b3"]);
        addRows(service, story.id, a.id, ["a3"]);
        expect(history.redo(project)).toBe(true);
        expect(service.getStoryDocument(story.id).scenes[a.id]).toBeUndefined();
        expect(rootIds(service, story.id, b.id)).toEqual(["b1", "b2", "b3"]);
        // What was written into the scene between the two presses comes back with it.
        expect(history.undo(project)).toBe(true);
        expect(rootIds(service, story.id, a.id)).toEqual(["a1", "a2", "a3"]);
    });

    it("keeps rows and scenes made since a chapter was deleted", async () => {
        const { service, history, story, one, two, a, b, c, outline, project } = await seeded();
        service.deleteChapter(story.id, one.id);
        addRows(service, story.id, c.id, ["c2"]);
        const d = service.createScene(story.id, { chapterId: two.id, name: "D" });
        addRows(service, story.id, d.id, ["d1"]);

        expect(history.undo(project)).toBe(true);
        expect(outline()).toEqual([[a.id, b.id], [c.id, d.id]]);
        expect(rootIds(service, story.id, c.id)).toEqual(["c1", "c2"]);
        expect(rootIds(service, story.id, d.id)).toEqual(["d1"]);

        // Redo takes the chapter away again, and not a scene filed in it since.
        const e = service.createScene(story.id, { chapterId: one.id, name: "E" });
        expect(history.redo(project)).toBe(true);
        expect(outline()).toEqual([[e.id], [c.id, d.id]]);
        expect(service.getStoryDocument(story.id).scenes[e.id]).toBeDefined();
    });

    it("keeps rows written since a scene or a chapter was moved", async () => {
        const { service, history, story, one, two, a, b, c, outline, project } = await seeded();
        service.moveScene(story.id, a.id, { chapterId: two.id });
        service.moveChapter(story.id, two.id, one.id);
        addRows(service, story.id, a.id, ["a3"]);
        addRows(service, story.id, b.id, ["b2"]);
        const d = service.createScene(story.id, { chapterId: one.id, name: "D" });

        expect(history.undo(project)).toBe(true);
        expect(history.undo(project)).toBe(true);
        expect(outline()).toEqual([[a.id, b.id, d.id], [c.id]]);
        expect(rootIds(service, story.id, a.id)).toEqual(["a1", "a2", "a3"]);
        expect(rootIds(service, story.id, b.id)).toEqual(["b1", "b2"]);
        expect(history.redo(project)).toBe(true);
        expect(outline()).toEqual([[b.id, d.id], [c.id, a.id]]);
    });

    it("brings what was written into the second half back with a split", async () => {
        const { service, history, story, a, b } = await seeded();
        const scope = storySceneHistoryScope(story.id, a.id);
        const split = service.splitScene(story.id, a.id, "a2", "A 2", { scopeId: scope })!;
        addRows(service, story.id, split.sceneId, ["n1"]);
        service.updateBlock(story.id, split.sceneId, "a2", narration("a2", "rewritten").payload);
        addRows(service, story.id, b.id, ["b2"]);

        expect(history.undo(scope)).toBe(true);
        const document = service.getStoryDocument(story.id);
        expect(document.scenes[split.sceneId]).toBeUndefined();
        expect(rootIds(service, story.id, a.id)).toEqual(["a1", "a2", "n1"]);
        expect(document.scenes[a.id].blocks.a2.payload).toMatchObject({ text: { value: "rewritten" } });
        expect(rootIds(service, story.id, b.id)).toEqual(["b1", "b2"]);

        expect(history.redo(scope)).toBe(true);
        expect(rootIds(service, story.id, split.sceneId)).toEqual(["a2", "n1"]);
    });

    it("keeps rows added to the scene some rows were moved to", async () => {
        const { service, history, story, a, b } = await seeded();
        const scope = storySceneHistoryScope(story.id, a.id);
        service.moveBlocksToScene(story.id, a.id, b.id, ["a2"], { parentId: null, beforeBlockId: null }, { scopeId: scope });
        addRows(service, story.id, b.id, ["b2"]);

        expect(history.undo(scope)).toBe(true);
        expect(rootIds(service, story.id, a.id)).toEqual(["a1", "a2"]);
        expect(rootIds(service, story.id, b.id)).toEqual(["b1", "b2"]);
    });
});

/**
 * Steps recorded while a team project was offline, taken after it reconnected. The server owns the
 * stories by then: the step must go back as operations, through it - never as this window's own
 * write, and never as a structure snapshot that would also take back what other authors did since.
 */
describe("an offline structure step taken once a team server owns the story", () => {
    type Sent = { storyId: StoryId; op: unknown };

    function goOnline(service: StoryService): Sent[] {
        const sent: Sent[] = [];
        service.setOperationSink({
            handle: (storyId, op) => (sent.push({ storyId, op }), true),
            library: (storyId, op) => (sent.push({ storyId, op }), true),
        });
        return sent;
    }

    /** The server applying what was sent, as its effects would. */
    function deliver(service: StoryService, sent: Sent[]): void {
        for (const { storyId, op } of sent.splice(0)) {
            service.applyLiveOp(storyId, op as never);
        }
    }

    it("takes a split back through the server, and lands where it started", async () => {
        const { service, history } = createHarness();
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        addRows(service, story.id, a.id, ["r1", "r2", "r3"]);
        const scope = storySceneHistoryScope(story.id, a.id);
        const before = snapshot(service, story.id);
        service.splitScene(story.id, a.id, "r2", "A 2", { scopeId: scope });
        const split = snapshot(service, story.id);
        const sent = goOnline(service);

        expect(history.undo(scope)).toBe(true);
        // Sent, not written: the outline changes when the effects come back.
        expect(snapshot(service, story.id)).toBe(split);
        expect(sent.length).toBeGreaterThan(0);

        deliver(service, sent);
        expect(JSON.parse(snapshot(service, story.id))).toEqual(JSON.parse(before));
    });

    it("refuses, and keeps the step, once somebody has changed a scene it would put back", async () => {
        const { service, history } = createHarness();
        const story = await seedStory(service, history);
        const chapter = service.createChapter(story.id, "One");
        const a = service.createScene(story.id, { chapterId: chapter.id, name: "A" });
        addRows(service, story.id, a.id, ["r1", "r2", "r3"]);
        const scope = storySceneHistoryScope(story.id, a.id);
        const result = service.splitScene(story.id, a.id, "r2", "A 2", { scopeId: scope })!;
        const sent = goOnline(service);
        // Another author edits a row in the half the split made.
        service.applyLiveOp(story.id, { op: "update-block", sceneId: result.sceneId, blockId: "r3", payload: narration("r3", "theirs").payload });

        expect(history.undo(scope)).toBe(false);
        expect(sent).toEqual([]);
        expect(history.canUndo(scope)).toBe(true);
    });

    it("puts a story deleted offline back through the server", async () => {
        const { service, history } = createHarness();
        const story = await seedStory(service, history);
        await service.deleteStory(story.id);
        const sent = goOnline(service);

        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(sent).toHaveLength(1);
        expect(sent[0].op).toMatchObject({ op: "create-story", entry: { id: story.id } });
    });

    it("leaves an agent's outline edits to the team's undo rather than hiding them from it", async () => {
        const { service, history } = createHarness();
        const story = await seedStory(service, history);
        const sent = goOnline(service);
        let applyingInside = true;

        service.runAgentOutlineStep(story.id, { key: "x" } as never, () => {
            applyingInside = history.isRestoring();
            service.createChapter(story.id, "One");
        });

        expect(applyingInside).toBe(false);
        expect(sent.map(item => (item.op as { op: string }).op)).toContain("create-chapter");
        expect(history.canUndo(projectHistoryScope())).toBe(false);
    });
});

