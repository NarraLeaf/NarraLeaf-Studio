import { describe, expect, it, vi } from "vitest";
import type { StoryNoteBlock, StoryScene } from "@shared/types/story";
import type { TranslationKey } from "@shared/i18n";
import { HistoryService } from "../history/HistoryService";
import { storySceneHistoryScope } from "../history/historyScopes";
import { Services } from "../services";
import { StoryService } from "../story/StoryService";
import { AgentFollowService, type AgentWriteTarget } from "./AgentFollowService";
import { waitForSceneToLand, writeSceneForAgent } from "./tools/storyTools";
import type { LiveStoryOp } from "@shared/live/ops";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

/**
 * An agent's whole-scene write: one step of undo on the scene's own stack (which needs no open
 * editor), a per-scene revision that only that scene's edits move, and a refused write when the
 * author changed the scene after the agent read it.
 */

const LABEL = { key: "workspace.history.entry.agentEdit" as TranslationKey };

function note(id: string, value: string = id): StoryNoteBlock {
    return { id, kind: "note", parentId: null, childrenIds: [], payload: { text: { textId: `text-${id}`, value, role: "note" } } };
}

function createHarness() {
    const history = new HistoryService();
    const service = new StoryService();
    let nextId = 0;
    const uuid = () => `00000000-0000-4000-8000-${(++nextId).toString(16).padStart(12, "0")}`;
    const ok = async () => ({ ok: true as const, data: undefined });
    const fs = {
        writeFileNoFollowOrCreate: vi.fn(ok),
        read: vi.fn(async () => ({ ok: false as const, error: { message: "missing", code: "ENOENT" } })),
        deleteFile: vi.fn(ok),
        deleteDir: vi.fn(ok),
        isFileExists: vi.fn(async () => ({ ok: true as const, data: false })),
        isDirExists: vi.fn(async () => ({ ok: true as const, data: true })),
        createDir: vi.fn(ok),
        mkdir: vi.fn(ok),
    };
    const context = {
        project: { resolve: (...parts: (string | string[])[]) => parts.flatMap(part => (Array.isArray(part) ? part : [part])).join("/") },
        services: {
            get(id: Services) {
                switch (id) {
                    case Services.History: return history;
                    case Services.FileSystem: return fs;
                    case Services.Uuid: return { generate: uuid };
                    case Services.Project: return {};
                    case Services.Story: return service;
                    default: throw new Error(`Unexpected service ${id}`);
                }
            },
        } as never,
    } as never;
    history.setContext(context);
    service.setContext(context);
    (service as never as { index: unknown }).index = { schemaVersion: 1, stories: [], meta: {} };
    (service as never as { animationIndex: unknown }).animationIndex = { schemaVersion: 1, animations: [], meta: {} };

    const entry = service.createStory("Tale");
    const sceneId = service.getStoryDocument(entry.id).chapters[0].sceneIds[0];
    const other = service.createScene(entry.id, { name: "Elsewhere" });
    service.insertBlock(entry.id, sceneId, note("a", "first"), { parentId: null });

    const follow = new AgentFollowService();
    const writes: AgentWriteTarget[] = [];
    follow.onWrote(target => writes.push(target));
    return { service, history, context, storyId: entry.id, sceneId, otherSceneId: other.id, follow, writes };
}

function withRows(scene: StoryScene, rows: StoryNoteBlock[]): StoryScene {
    return { ...JSON.parse(JSON.stringify(scene)), rootBlockIds: rows.map(row => row.id), blocks: Object.fromEntries(rows.map(row => [row.id, row])) };
}

describe("StoryService.getSceneContentRevision", () => {
    it("moves only when that scene's own content changes", () => {
        const { service, storyId, sceneId, otherSceneId } = createHarness();
        const first = service.getSceneContentRevision(storyId, sceneId);
        expect(service.getSceneContentRevision(storyId, sceneId)).toBe(first);
        service.insertBlock(storyId, otherSceneId, note("x"), { parentId: null });
        expect(service.getSceneContentRevision(storyId, sceneId)).toBe(first);
        service.updateBlock(storyId, sceneId, "a", note("a", "changed").payload);
        expect(service.getSceneContentRevision(storyId, sceneId)).toBe(first + 1);
    });
});

describe("writeSceneForAgent", () => {
    it("replaces the scene as one undo step on the scene's stack, and redo puts it back", () => {
        const { service, history, context, storyId, sceneId, follow, writes } = createHarness();
        const read = service.getSceneContentRevision(storyId, sceneId);
        const scene = service.getStoryDocument(storyId).scenes[sceneId];
        const next = withRows(scene, [note("b", "second"), note("c", "third")]);

        const revision = writeSceneForAgent({ ctx: context, follow }, { storyId, sceneId, scene: next, baseRevision: read });
        expect(revision).toBeGreaterThan(read);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["b", "c"]);
        expect(writes).toEqual([expect.objectContaining({ kind: "scene", storyId, sceneId })]);

        const scope = storySceneHistoryScope(storyId, sceneId);
        expect(history.describe().find(stack => stack.scopeId === scope)?.undo).toBe(1);
        expect(history.peekUndo(scope)).toEqual(LABEL);
        expect(history.undo(scope)).toBe(true);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["a"]);
        expect(history.redo(scope)).toBe(true);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["b", "c"]);
    });

    it("refuses a write against a scene the author changed since the agent read it", () => {
        const { service, context, storyId, sceneId, follow } = createHarness();
        const read = service.getSceneContentRevision(storyId, sceneId);
        const scene = service.getStoryDocument(storyId).scenes[sceneId];
        service.updateBlock(storyId, sceneId, "a", note("a", "typed by the author").payload);
        expect(() => writeSceneForAgent({ ctx: context, follow }, {
            storyId,
            sceneId,
            scene: withRows(scene, [note("z")]),
            baseRevision: read,
        })).toThrow(expect.objectContaining({ code: "stale_revision" }));
        expect(service.getStoryDocument(storyId).scenes[sceneId].blocks.a).toBeDefined();
    });
});

describe("whole-scene edit commits", () => {
    it("keeps undo when an editor registered its scope but cannot capture yet", () => {
        const { service, history, storyId, sceneId } = createHarness();
        const scope = storySceneHistoryScope(storyId, sceneId);
        history.clearScope(scope);
        history.registerScope({ id: scope, label: LABEL, capture: () => null, apply: () => undefined });
        const next = withRows(service.getStoryDocument(storyId).scenes[sceneId], [note("new")]);
        expect(service.commitSceneReplacement(storyId, sceneId, next, { label: LABEL })).toBe(true);
        expect(history.undo(scope)).toBe(true);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["a"]);
    });

    it("captures the open editor's undo scope before replacing the scene", () => {
        const { service, history, storyId, sceneId } = createHarness();
        const scope = storySceneHistoryScope(storyId, sceneId);
        history.clearScope(scope);
        history.registerScope({
            id: scope,
            label: LABEL,
            capture: () => ({ scene: structuredClone(service.getStoryDocument(storyId).scenes[sceneId]), selected: "a" }),
            apply: snapshot => { service.replaceScene(storyId, sceneId, snapshot.scene); },
        });
        const next = withRows(service.getStoryDocument(storyId).scenes[sceneId], [note("new")]);
        expect(service.commitSceneReplacement(storyId, sceneId, next, { label: LABEL })).toBe(true);
        expect(history.describe().find(stack => stack.scopeId === scope)?.undo).toBe(1);
        history.undo(scope);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["a"]);
    });

    it("sends the edit to a session that owns edits, leaving document and undo for its effects", () => {
        const { service, history, storyId, sceneId } = createHarness();
        const scope = storySceneHistoryScope(storyId, sceneId);
        history.clearScope(scope);
        const before = structuredClone(service.getStoryDocument(storyId).scenes[sceneId]);
        const sent: string[] = [];
        service.setOperationSink({ handle: (_storyId, op) => (sent.push(op.op), true) });
        expect(service.commitSceneReplacement(storyId, sceneId, withRows(before, [note("a", "first"), note("new")]), { label: LABEL })).toBe(true);
        expect(sent).toEqual(["insert-block"]);
        expect(service.getStoryDocument(storyId).scenes[sceneId]).toEqual(before);
        expect(history.canUndo(scope)).toBe(false);
    });
});

describe("writeSceneForAgent in a team project", () => {
    it("sends only the rows the agent changed, and the scene lands when the server's effects come back", async () => {
        const { service, history, context, storyId, sceneId, follow, writes } = createHarness();
        service.insertBlock(storyId, sceneId, note("b", "kept"), { parentId: null });
        const read = service.getSceneContentRevision(storyId, sceneId);
        const sent: LiveStoryOp[] = [];
        service.setOperationSink({ handle: (_storyId, op) => { sent.push(structuredClone(op)); return true; } });

        const scene = service.getStoryDocument(storyId).scenes[sceneId];
        const next = withRows(scene, [note("a", "rewritten"), note("b", "kept"), note("c", "added")]);
        const revision = writeSceneForAgent({ ctx: context, follow }, { storyId, sceneId, scene: next, baseRevision: read });

        expect(revision).toBeNull();
        expect(sent.map(op => op.op).sort()).toEqual(["insert-block", "update-block"]);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["a", "b"]);
        expect(history.canUndo(storySceneHistoryScope(storyId, sceneId))).toBe(false);
        expect(writes).toEqual([expect.objectContaining({ kind: "scene", storyId, sceneId })]);

        const landed = waitForSceneToLand(context, storyId, sceneId, next);
        for (const op of sent) {
            service.applyLiveOp(storyId, op);
        }
        await expect(landed).resolves.toBe(true);
        expect(service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds).toEqual(["a", "b", "c"]);
        expect(service.getSceneContentRevision(storyId, sceneId)).toBeGreaterThan(read);
    });

    it("answers false when the effects never come back", async () => {
        vi.useFakeTimers();
        try {
            const { service, context, storyId, sceneId, follow } = createHarness();
            service.setOperationSink({ handle: () => true });
            const next = withRows(service.getStoryDocument(storyId).scenes[sceneId], [note("z")]);
            writeSceneForAgent({ ctx: context, follow }, { storyId, sceneId, scene: next });
            const landed = waitForSceneToLand(context, storyId, sceneId, next);
            await vi.advanceTimersByTimeAsync(10_000);
            await expect(landed).resolves.toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});
