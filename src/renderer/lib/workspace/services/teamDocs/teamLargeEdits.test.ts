import { describe, expect, it } from "vitest";
import { applyProjectOp, type KernelProjectView } from "@shared/authority/project";
import type { LiveDocument } from "@shared/live/ops";
import { createEmptyStoryDocument } from "@shared/story/storyModel";
import { applyStoryOpToDocument } from "@shared/story/applyStoryOp";
import type { StoryBlock, StoryDocument } from "@shared/types/story";
import { batchRows, documentPieces, fitsOneEdit, splitEdit, splitStoryOp, type EditPiece } from "./teamLargeEdits";

const STORY = "00000000-0000-4000-8000-000000000001";
const NOW = "2026-12-21T00:00:00.000Z";
const words = (seed: string, size = 900) => `${seed} "quoted"\n`.repeat(Math.ceil(size / (seed.length + 10)));

function row(id: string, parentId: string | null = null, childrenIds: string[] = []): StoryBlock {
    return { id, kind: "nodeAction", parentId, childrenIds, payload: { action: "narration", text: { textId: `t-${id}`, role: "narration", value: words(id) } } } as StoryBlock;
}

function story(rows: number): StoryDocument {
    let next = 100;
    const document = createEmptyStoryDocument({ id: STORY, name: "Story", now: NOW, generateId: () => `00000000-0000-4000-8000-${(++next).toString(16).padStart(12, "0")}` });
    const scene = Object.values(document.scenes)[0]!;
    scene.rootBlockIds = Array.from({ length: rows }, (_, at) => `r${at}`);
    scene.blocks = Object.fromEntries(scene.rootBlockIds.map(id => [id, row(id)]));
    return document;
}

/** What the server holds at `path` once every piece has been applied, by its own appliers. */
function applied(path: string, before: unknown, pieces: readonly EditPiece[]): unknown {
    const held = new Map<string, unknown>(before === undefined ? [] : [[path, structuredClone(before)]]);
    const view: KernelProjectView = { get: at => held.get(at), set: (at, value) => void held.set(at, value), delete: at => void held.delete(at) };
    for (const piece of pieces) applyProjectOp(view, piece.document, structuredClone(piece.op), { now: NOW });
    return held.get(path);
}

function expectPieces(path: string, before: unknown, after: unknown): EditPiece[] {
    const pieces = documentPieces(path, before, after);
    expect(pieces).not.toBeNull();
    expect(pieces!.every(piece => fitsOneEdit(piece.document, piece.op))).toBe(true);
    expect(applied(path, before, pieces!)).toEqual(after);
    return pieces!;
}

describe("a story made offline", () => {
    it("is made empty first, and its rows follow in order", () => {
        const mine = story(300);
        const pieces = splitStoryOp(STORY, { op: "create-story", entry: { id: STORY, name: "Story" } as never, document: mine })!;
        expect(pieces[0]!.op).toBe("create-story");
        expect(pieces.length).toBeLessThan(8);
        expect(pieces.every(op => fitsOneEdit({ doc: "story", storyId: STORY }, op))).toBe(true);
        const built = structuredClone((pieces[0] as { document: StoryDocument }).document);
        for (const op of pieces.slice(1)) applyStoryOpToDocument(built, structuredClone(op) as never, { now: NOW });
        expect(built.scenes).toEqual(mine.scenes);
    });

    it("is not sent in part when one of its rows is too large by itself", () => {
        const mine = story(2);
        const scene = Object.values(mine.scenes)[0]!;
        (scene.blocks.r1!.payload as unknown as { text: { value: string } }).text.value = "x".repeat(100 * 1024);
        expect(splitStoryOp(STORY, { op: "create-story", entry: { id: STORY, name: "Story" } as never, document: mine })).toBeNull();
    });

    it("sends a few rows one by one, and many together", () => {
        const inserts = (count: number) => Array.from({ length: count }, (_, at) => ({ op: "insert-block" as const, sceneId: "s", block: row(`r${at}`), target: { parentId: null } }));
        expect(batchRows(STORY, inserts(3)).map(op => op.op)).toEqual(["insert-block", "insert-block", "insert-block"]);
        const many = batchRows(STORY, inserts(200));
        expect(many.length).toBeLessThan(5);
        expect(many.flatMap(op => (op.op === "insert-blocks" ? op.inserts.map(insert => insert.block.id) : []))).toEqual(inserts(200).map(op => op.block.id));
    });
});

describe("a document changed offline", () => {
    const element = (id: string, size?: number) => ({ id, type: "nl.text", name: words(id, size), childrenIds: [] });
    const elements = (ids: readonly string[], size?: number) => Object.fromEntries(ids.map(id => [id, element(id, size)]));
    const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, at) => `${prefix}${at}`);
    const ui = (over: Record<string, unknown> = {}) => ({ schemaVersion: 7, id: "ui", name: "UI", surfaces: [{ id: "s1", rootElementId: "e0" }], elements: elements(ids("e", 200)), ...over });

    it("is one small edit when one element of a large interface changed", () => {
        const before = ui();
        const after = ui({ elements: { ...before.elements, e4: { ...element("e4"), name: "renamed" } } });
        const pieces = expectPieces("editor/ui/uidoc.json", before, after);
        expect(pieces).toHaveLength(1);
        expect(Object.keys((pieces[0]!.op as unknown as { parts: { elements: object } }).parts.elements)).toEqual(["e4"]);
    });

    it("is several when a page, a component and what they hold were made", () => {
        const before = ui({ components: [] });
        const after = ui({
            name: "Interface",
            surfaces: [{ id: "s2", rootElementId: "n0" }],
            elements: elements(ids("n", 200)),
            components: [{ id: "c1", name: "Card", rootElementId: "p0", elements: elements(ids("p", 150)) }],
            structs: { t1: { id: "t1", name: "Entry", fields: [] } },
        });
        expect(expectPieces("editor/ui/uidoc.json", before, after).length).toBeGreaterThan(3);
    });

    it("carries a blueprint graph larger than one edit", () => {
        const graph = (count: number) => ({
            id: "g1",
            name: "On click",
            graph: {
                nodes: Object.fromEntries(ids("n", count).map(id => [id, { id, type: "log", params: { text: words(id) } }])),
                edges: ids("n", count - 1).map((id, at) => ({ from: { nodeId: id, port: "out" }, to: { nodeId: `n${at + 1}`, port: "in" } })),
                variables: {},
                meta: {},
            },
        });
        const graphs = (count: number | null) => ({
            schemaVersion: 2,
            blueprintDocument: {
                schemaVersion: 3,
                ownerRecords: {},
                blueprints: count === null ? {} : { b1: { id: "b1", name: "Button", graphs: { events: { g1: graph(count) }, functions: {} } } },
            },
        });
        expect(expectPieces("editor/ui/uigraphs.json", graphs(null), graphs(200)).length).toBeGreaterThan(2);
    });

    it("says what was added, changed and removed in a library of records", () => {
        const image = (id: string, name = words(id)) => ({ id, name, type: "image" });
        const shard = (names: string[], changed: Record<string, unknown> = {}) => ({ ...Object.fromEntries(names.map(id => [id, image(id)])), ...changed });
        const all = ids("a", 150);
        const pieces = expectPieces("assets/assets.metadata.image.json", shard(all), shard(all.slice(1), { a5: image("a5", "renamed"), z: image("z") }));
        expect(pieces.map(piece => piece.op.op)).toEqual(["create-assets", "update-asset", "delete-assets"]);
    });

    it("starts a library the server does not hold, and fills it", () => {
        const units = Object.fromEntries(ids("u", 200).map(id => [id, { source: id, target: words(id), status: "translated" }]));
        const after = { schemaVersion: 1, locale: "ja", units };
        const pieces = expectPieces("editor/localization/ja.json", undefined, after);
        expect(pieces[0]!.document).toEqual({ doc: "file", path: "editor/localization/ja.json" });
        expect(pieces.length).toBeGreaterThan(2);
    });

    it("is not guessed at when something changed that no operation says", () => {
        expect(documentPieces("editor/ui/uidoc.json", ui(), ui({ somethingNew: { a: 1 } }))).toBeNull();
        expect(documentPieces("editor/brand.json", { colors: [] }, { colors: [{ id: "c" }] })).toBeNull();
        expect(documentPieces("editor/ui/uidoc.json", ui(), ui({ elements: { ...ui().elements, big: element("big", 100 * 1024) } }))).toBeNull();
    });

    it("is nothing to send when only its save stamp moved", () => {
        const at = (updatedAt: string) => ({ schemaVersion: 2, meta: { updatedAt }, blueprintDocument: { schemaVersion: 3, blueprints: {}, ownerRecords: {}, meta: { updatedAt } } });
        expect(documentPieces("editor/ui/uigraphs.json", at("1"), at("2"))).toEqual([]);
    });
});

describe("a paste with translations", () => {
    it("sends the translations as edits of their libraries when they do not fit beside the rows", () => {
        const document: LiveDocument = { doc: "story", storyId: STORY };
        const units = Object.fromEntries(Array.from({ length: 200 }, (_, at) => [`t-${at}`, { source: "", target: words(`t${at}`), status: "translated" }]));
        const pieces = splitEdit(document, { op: "insert-block", sceneId: "s", block: row("a"), target: { parentId: null } }, { translations: { ja: units } } as never)!;
        expect(pieces[0]!.op.op).toBe("insert-block");
        expect(pieces.slice(1).every(piece => piece.op.op === "set-translations")).toBe(true);
        expect(pieces.every(piece => fitsOneEdit(piece.document, piece.op))).toBe(true);
    });
});
