import { describe, expect, it, vi } from "vitest";
import type { LiveStoryOp } from "@shared/live/ops";
import type { StoryNoteBlock, StoryScene } from "@shared/types/story";
import { HistoryService } from "../history/HistoryService";
import { Services } from "../services";
import { StoryService, type StoryOpSink } from "./StoryService";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

/**
 * A team project's story edits drawn the moment they are made.
 *
 * Handed to the server, an edit used to appear only when its effect came back: a row entered
 * vanished for a round trip, then showed. It is now drawn at once, the server's copy is kept apart,
 * and the server's answer settles it - its effect lands in the server's copy, its refusal takes the
 * row back off the screen. The disk only ever holds the server's copy.
 */

function note(id: string, value: string = id): StoryNoteBlock {
    return { id, kind: "note", parentId: null, childrenIds: [], payload: { text: { textId: `text-${id}`, value, role: "note" } } };
}

function createHarness() {
    const history = new HistoryService();
    const service = new StoryService();
    const files = new Map<string, string>();
    let nextId = 0;
    const uuid = () => `00000000-0000-4000-8000-${(++nextId).toString(16).padStart(12, "0")}`;
    const ok = async () => ({ ok: true as const, data: undefined });
    const fs = {
        writeFileNoFollowOrCreate: vi.fn(async (path: string, data: string) => {
            files.set(path, data);
            return { ok: true as const, data: undefined };
        }),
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
    const storyId = entry.id;
    const sceneId = service.getStoryDocument(storyId).chapters[0].sceneIds[0];
    service.insertBlock(storyId, sceneId, note("a", "first"), { parentId: null });

    /** A team server stand-in: every edit is sent under an id, and nothing comes back until told. */
    const sent: { clientId: string; op: LiveStoryOp }[] = [];
    let next = 0;
    const sink: StoryOpSink = {
        handle(_storyId, op, _derived, onSent) {
            const clientId = `c${++next}`;
            sent.push({ clientId, op: structuredClone(op) });
            onSent?.(clientId);
            return true;
        },
    };
    const rows = () => service.getStoryDocument(storyId).scenes[sceneId].rootBlockIds;
    const confirmedRows = () => service.getConfirmedStoryDocument(storyId).scenes[sceneId].rootBlockIds;
    const land = (index: number) => {
        const entry = sent[index];
        service.applyLiveOp(storyId, structuredClone(entry.op), entry.clientId);
    };
    return { service, files, storyId, sceneId, sink, sent, rows, confirmedRows, land };
}

describe("a story edit drawn before the team server answers", () => {
    it("shows an entered row at once, and keeps it when its effect comes back", () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);

        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });

        expect(h.rows()).toEqual(["a", "b"]);
        expect(h.confirmedRows()).toEqual(["a"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(true);
        h.land(0);
        expect(h.rows()).toEqual(["a", "b"]);
        expect(h.confirmedRows()).toEqual(["a", "b"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(false);
    });

    it("takes a refused row back off the screen", () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });

        expect(h.service.abandonPending(h.storyId, h.sent[0].clientId)).toBe(true);

        expect(h.rows()).toEqual(["a"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(false);
        expect(h.service.abandonPending(h.storyId, "nobody")).toBe(false);
    });

    it("lays another author's edit under the rows still waiting", () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });

        // Somebody else's edit, which the server applied before this window's row.
        h.service.applyLiveOp(h.storyId, { op: "update-block", sceneId: h.sceneId, blockId: "a", payload: note("a", "theirs").payload });

        const blocks = h.service.getStoryDocument(h.storyId).scenes[h.sceneId].blocks;
        expect(h.rows()).toEqual(["a", "b"]);
        expect((blocks.a as StoryNoteBlock).payload.text.value).toBe("theirs");
        h.land(0);
        expect(h.rows()).toEqual(["a", "b"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(false);
    });

    it("keeps every waiting row when the server answers them out of order", () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });
        h.service.insertBlock(h.storyId, h.sceneId, note("c"), { parentId: null });

        h.land(1);
        // Both still on screen, in the order the server will end up with: it applied "c" first, and
        // "b" says "at the end".
        expect(h.rows()).toEqual(["a", "c", "b"]);
        expect(h.confirmedRows()).toEqual(["a", "c"]);
        h.land(0);
        expect(h.confirmedRows()).toEqual(["a", "c", "b"]);
        expect(h.rows()).toEqual(["a", "c", "b"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(false);
    });

    it("keeps the scene record the editors hold, filling it in place", () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);
        const held: StoryScene = h.service.getStoryDocument(h.storyId).scenes[h.sceneId];
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });
        h.service.applyLiveOp(h.storyId, { op: "update-block", sceneId: h.sceneId, blockId: "a", payload: note("a", "theirs").payload });
        h.service.abandonPending(h.storyId, h.sent[0].clientId);

        expect(h.service.getStoryDocument(h.storyId).scenes[h.sceneId]).toBe(held);
        expect(held.rootBlockIds).toEqual(["a"]);
        expect((held.blocks.a as StoryNoteBlock).payload.text.value).toBe("theirs");
    });

    it("never writes a row still waiting to disk", async () => {
        const h = createHarness();
        h.service.setOperationSink(h.sink);
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });

        await h.service.saveStory(h.storyId);

        const written = [...h.files.values()].map(text => JSON.parse(text) as { scenes?: Record<string, StoryScene> })
            .find(document => document.scenes?.[h.sceneId]);
        expect(written?.scenes?.[h.sceneId].rootBlockIds).toEqual(["a"]);
    });

    it("draws nothing early for a sink that does not send (a live session, an area refused on the spot)", () => {
        const h = createHarness();
        h.service.setOperationSink({ handle: () => true });
        h.service.insertBlock(h.storyId, h.sceneId, note("b"), { parentId: null });
        expect(h.rows()).toEqual(["a"]);
        expect(h.service.hasPendingEdits(h.storyId)).toBe(false);
    });
});
