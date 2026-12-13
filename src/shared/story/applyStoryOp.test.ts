import { describe, expect, it } from "vitest";
import type { LiveStoryOp } from "@shared/live/ops";
import type { StoryBlock, StoryDocument } from "@shared/types/story";
import { applyStoryOpToDocument, storyOpSceneReach } from "./applyStoryOp";
import { createEmptyStoryDocument } from "./storyModel";

const NOW = "2026-11-14T00:00:00.000Z";
const LATER = "2026-11-14T01:00:00.000Z";
const STORY_ID = "00000000-0000-4000-8000-000000000001";

function freshDocument(): { document: StoryDocument; chapterId: string; sceneId: string } {
    let next = 100;
    const document = createEmptyStoryDocument({
        id: STORY_ID,
        name: "Story",
        now: NOW,
        generateId: () => `00000000-0000-4000-8000-${(++next).toString(16).padStart(12, "0")}`,
    });
    return { document, chapterId: document.chapters[0].id, sceneId: document.chapters[0].sceneIds[0] };
}

function narration(id: string, value: string): StoryBlock {
    return {
        id,
        kind: "nodeAction",
        parentId: null,
        childrenIds: [],
        payload: { action: "narration", text: { textId: `t-${id}`, role: "narration", value } },
    };
}

function apply(document: StoryDocument, op: LiveStoryOp) {
    return applyStoryOpToDocument(document, op, { now: LATER });
}

describe("applyStoryOpToDocument", () => {
    describe("batch placement", () => {
        const condition = (): StoryBlock => ({
            id: "c", kind: "control", parentId: null, childrenIds: [], payload: { control: "condition" },
        });
        const branch = (): StoryBlock => ({
            id: "b", kind: "control", parentId: null, childrenIds: [], payload: { control: "conditionBranch", branch: "if" },
        });

        it("leaves the entire document intact if a narration follows a valid branch under a condition", () => {
            const { document, sceneId } = freshDocument();
            apply(document, { op: "insert-block", sceneId, block: condition(), target: { parentId: null } });
            const before = structuredClone(document);
            expect(() => apply(document, { op: "insert-blocks", sceneId, inserts: [
                { block: branch(), target: { parentId: "c" } },
                { block: narration("line", "Misplaced"), target: { parentId: "c" } },
            ] })).toThrow(/cannot accept/);
            expect(document).toStrictEqual(before);
        });

        it("rejects duplicate ids within the batch before inserting any roots", () => {
            const { document, sceneId } = freshDocument();
            const before = structuredClone(document);
            expect(() => apply(document, { op: "insert-blocks", sceneId, inserts: [
                { block: narration("same", "First"), target: { parentId: null } },
                { block: narration("same", "Second"), target: { parentId: null } },
            ] })).toThrow(/already exists/);
            expect(document).toStrictEqual(before);
        });

        it("accepts parents and sibling anchors from earlier in the batch", () => {
            const { document, sceneId } = freshDocument();
            apply(document, { op: "insert-blocks", sceneId, inserts: [
                { block: condition(), target: { parentId: null } },
                { block: branch(), target: { parentId: "c" } },
                { block: narration("last", "Last"), target: { parentId: "b" } },
                { block: narration("first", "First"), target: { parentId: "b", beforeBlockId: "last" } },
            ] });
            const scene = document.scenes[sceneId];
            expect(scene.rootBlockIds).toEqual(["c"]);
            expect(scene.blocks.c.childrenIds).toEqual(["b"]);
            expect(scene.blocks.b.childrenIds).toEqual(["first", "last"]);
            expect(scene.blocks.first.parentId).toBe("b");
        });
    });

    it("inserts, updates, moves, disables and deletes rows", () => {
        const { document, sceneId } = freshDocument();
        apply(document, { op: "insert-block", sceneId, block: narration("a", "one"), target: { parentId: null } });
        apply(document, { op: "insert-block", sceneId, block: narration("b", "two"), target: { parentId: null } });
        expect(document.scenes[sceneId].rootBlockIds).toEqual(["a", "b"]);

        apply(document, { op: "move-block", sceneId, blockId: "b", target: { parentId: null, beforeBlockId: "a" } });
        expect(document.scenes[sceneId].rootBlockIds).toEqual(["b", "a"]);

        apply(document, { op: "update-block", sceneId, blockId: "a", payload: narration("a", "uno").payload });
        expect(document.scenes[sceneId].blocks.a.payload).toEqual(narration("a", "uno").payload);

        apply(document, { op: "set-block-disabled", sceneId, blockId: "a", disabled: true });
        expect(document.scenes[sceneId].blocks.a.disabled).toBe(true);
        apply(document, { op: "set-block-disabled", sceneId, blockId: "a", disabled: false });
        expect("disabled" in document.scenes[sceneId].blocks.a).toBe(false);

        apply(document, { op: "delete-blocks", sceneId, blockIds: ["a", "b"] });
        expect(document.scenes[sceneId].rootBlockIds).toEqual([]);
        expect(document.scenes[sceneId].blocks).toEqual({});
    });

    it("refuses a row operation on a scene that is not there by throwing", () => {
        const { document } = freshDocument();
        expect(() => apply(document, { op: "delete-block", sceneId: "missing", blockId: "a" })).toThrow(/Scene not found/);
    });

    it("answers unchanged for a structural operation that names nothing", () => {
        const { document } = freshDocument();
        const before = structuredClone(document);
        expect(apply(document, { op: "rename-chapter", chapterId: "missing", name: "X" }).changed).toBe(false);
        expect(apply(document, { op: "delete-scene", sceneId: "missing" }).changed).toBe(false);
        expect(document).toEqual(before);
    });

    it("pins a scene's runtime name before renaming it", () => {
        const { document, sceneId } = freshDocument();
        document.scenes[sceneId].name = "Opening";
        document.scenes[sceneId].runtimeName = "";
        apply(document, { op: "rename-scene", sceneId, name: "Renamed" });
        expect(document.scenes[sceneId].name).toBe("Renamed");
        expect(document.scenes[sceneId].runtimeName).toBe("Opening");
        expect(document.scenes[sceneId].meta?.updatedAt).toBe(LATER);
        apply(document, { op: "rename-scene", sceneId, name: "Renamed again" });
        expect(document.scenes[sceneId].runtimeName).toBe("Opening");
    });

    it("creates, moves and deletes scenes, keeping the entry pointer on a scene that exists", () => {
        const { document, chapterId, sceneId } = freshDocument();
        const second = { ...structuredClone(document.scenes[sceneId]), id: "s2", name: "Two", runtimeName: "two" };
        apply(document, { op: "create-scene", scene: second, chapterId, beforeSceneId: sceneId });
        expect(document.chapters[0].sceneIds).toEqual(["s2", sceneId]);

        apply(document, { op: "move-scene", sceneId: "s2", chapterId, beforeSceneId: null });
        expect(document.chapters[0].sceneIds).toEqual([sceneId, "s2"]);

        apply(document, { op: "delete-scene", sceneId });
        expect(document.scenes[sceneId]).toBeUndefined();
        expect(document.entrySceneId).toBe("s2");
    });

    it("deletes a chapter with its scenes and keeps omitted chapters when reordering", () => {
        const { document, chapterId } = freshDocument();
        const other = { id: "c2", name: "Two", sceneIds: [], meta: { createdAt: NOW, updatedAt: NOW } };
        apply(document, { op: "create-chapter", chapter: other, beforeChapterId: chapterId });
        expect(document.chapters.map(c => c.id)).toEqual(["c2", chapterId]);

        apply(document, { op: "reorder-chapters", chapterIds: [chapterId] });
        expect(document.chapters.map(c => c.id)).toEqual([chapterId, "c2"]);

        apply(document, { op: "delete-chapter", chapterId });
        expect(document.chapters.map(c => c.id)).toEqual(["c2"]);
        expect(Object.keys(document.scenes)).toEqual([]);
        expect(document.entrySceneId).toBeUndefined();
    });

    it("replays the same operations deterministically across independent documents", () => {
        const a = freshDocument();
        const b = freshDocument();
        const ops: LiveStoryOp[] = [
            { op: "insert-block", sceneId: a.sceneId, block: narration("x", "hello"), target: { parentId: null } },
            { op: "rename-story", name: "Renamed" },
            { op: "update-scene", sceneId: a.sceneId, fields: { name: "S", runtimeName: "s", description: "d" } },
        ];
        for (const op of ops) {
            apply(a.document, structuredClone(op));
            apply(b.document, structuredClone(op));
        }
        expect(a.document).toEqual(b.document);
        expect(a.document.name).toBe("Renamed");
        expect(a.document.scenes[a.sceneId].blocks.x.payload).toEqual(narration("x", "hello").payload);
        expect(a.document.scenes[a.sceneId]).toMatchObject({ name: "S", runtimeName: "s", description: "d" });
    });

    it("updates rows in several scenes and names every scene for serialisation", () => {
        const { document, chapterId, sceneId } = freshDocument();
        const second = { ...structuredClone(document.scenes[sceneId]), id: "s2", name: "Two", runtimeName: "two" };
        apply(document, { op: "create-scene", scene: second, chapterId, beforeSceneId: null });
        apply(document, { op: "insert-block", sceneId, block: narration("a", "one"), target: { parentId: null } });
        apply(document, { op: "insert-block", sceneId: "s2", block: narration("b", "two"), target: { parentId: null } });

        const op: LiveStoryOp = {
            op: "update-blocks",
            edits: [
                { sceneId, blockId: "a", payload: narration("a", "uno").payload },
                { sceneId: "s2", blockId: "b", payload: narration("b", "dos").payload },
            ],
        };
        expect(storyOpSceneReach(op)).toEqual([sceneId, "s2"]);
        expect(apply(document, op)).toEqual({ changed: true });
        expect(document.scenes[sceneId].blocks.a.payload).toEqual(narration("a", "uno").payload);
        expect(document.scenes.s2.blocks.b.payload).toEqual(narration("b", "dos").payload);
    });

    it("names the scene a row operation reaches, and nothing for a structural one", () => {
        expect(storyOpSceneReach({ op: "delete-block", sceneId: "s", blockId: "b" })).toEqual(["s"]);
        expect(storyOpSceneReach({ op: "delete-scene", sceneId: "s" })).toBeUndefined();
    });
});
