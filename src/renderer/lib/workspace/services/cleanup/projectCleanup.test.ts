/**
 * Project clean-up: which blueprint nodes count as debris, which comments and translations count as
 * orphaned, and which assets count as unused.
 *
 * Comments in English per project convention.
 */

import { describe, expect, it, vi } from "vitest";
import { registerCoreBlueprintNodes } from "@/lib/ui-editor/blueprint-nodes";
import type { Blueprint, BlueprintGraphIr } from "@shared/types/blueprint/document";
import type { StoryCommentThread } from "@shared/types/storyComments";
import {
    danglingBlueprintNodeIds,
    missingLineTranslationUnitIds,
    orphanCommentThreadIds,
    runProjectCleanup,
    scanProjectCleanup,
    withoutDanglingNodes,
} from "./projectCleanup";

import { Services, type WorkspaceContext } from "../services";

registerCoreBlueprintNodes();

const at = (x: number, y: number) => ({ editorLayout: { x, y } });

/** An app-boot head wired to a Print, plus whatever `extra` adds unwired. */
function graph(extra: BlueprintGraphIr["nodes"] = {}): BlueprintGraphIr {
    return {
        nodes: {
            head: { id: "head", type: "blueprint.event.head.appBoot", meta: at(0, 0) },
            print: { id: "print", type: "blueprint.log", meta: at(0, 0) },
            ...extra,
        },
        edges: [{ from: { nodeId: "head", port: "out" }, to: { nodeId: "print", port: "in" } }],
    };
}

function blueprint(ir: BlueprintGraphIr): Blueprint {
    return {
        id: "bp",
        name: "Main",
        owner: { kind: "globalMain" } as Blueprint["owner"],
        graphs: { eventIds: ["layer"], events: { layer: { id: "layer", graph: ir } }, functions: {} },
    };
}

describe("dangling blueprint nodes", () => {
    it("counts unwired literals and actions", () => {
        const ir = graph({
            literal: { id: "literal", type: "blueprint.data.stringLiteral" },
            orphan: { id: "orphan", type: "blueprint.log" },
        });
        expect(danglingBlueprintNodeIds(ir).sort()).toEqual(["literal", "orphan"]);
    });

    it("keeps heads, comments and declared locals even with no wire", () => {
        const ir = graph({
            secondHead: { id: "secondHead", type: "blueprint.event.head.gameReady" },
            note: { id: "note", type: "blueprint.flow.comment" },
            local: { id: "local", type: "blueprint.local.declareVar" },
        });
        expect(danglingBlueprintNodeIds(ir)).toEqual([]);
    });

    it("keeps a node whose type is not registered", () => {
        expect(danglingBlueprintNodeIds(graph({ plugin: { id: "plugin", type: "someplugin.missing" } }))).toEqual([]);
    });

    it("removes them on a copy and leaves the original alone", () => {
        const original = blueprint(graph({ orphan: { id: "orphan", type: "blueprint.log" } }));
        const result = withoutDanglingNodes(original);
        expect(result?.removed).toBe(1);
        expect(Object.keys(result!.blueprint.graphs.events.layer.graph!.nodes!)).toEqual(["head", "print"]);
        expect(original.graphs.events.layer.graph!.nodes!.orphan).toBeDefined();
        expect(withoutDanglingNodes(blueprint(graph()))).toBeNull();
    });
});

describe("orphaned comments and translations", () => {
    it("finds threads whose row is gone", () => {
        const thread = (id: string, blockId: string) => ({ id, blockId }) as StoryCommentThread;
        expect(orphanCommentThreadIds([thread("a", "row-1"), thread("b", "row-9")], new Set(["row-1"]))).toEqual(["b"]);
    });

    it("finds story-line units whose line is gone, and never a namespaced unit", () => {
        const units = { "line-1": {}, "line-2": {}, "key:save": {}, "char:narra": {} };
        expect(missingLineTranslationUnitIds(units, new Set(["line-1"]))).toEqual(["line-2"]);
    });
});

describe("a project with a story that will not open", () => {
    /** One language with a translation of a line in the story that opens, and one in the other. */
    function mount(broken: boolean) {
        const document = (textId: string) => ({
            id: `story-${textId}`,
            scenes: {
                scene: {
                    id: "scene",
                    name: "Scene",
                    rootBlockIds: [`row-${textId}`],
                    blocks: {
                        [`row-${textId}`]: {
                            id: `row-${textId}`,
                            kind: "nodeAction",
                            parentId: null,
                            childrenIds: [],
                            payload: { action: "narration", text: { textId, text: "Hello" } },
                        },
                    },
                },
            },
            sceneOrder: ["scene"],
        });
        const units = { kept: {}, elsewhere: {}, gone: {} };
        const applyUnitEdits = vi.fn();
        const deleteThreads = vi.fn((ids: string[]) => ids.length);
        const services: Partial<Record<Services, unknown>> = {
            [Services.Story]: {
                loadAllStories: async () => undefined,
                listStories: () => [{ id: "one", name: "Main" }, { id: "two", name: "Side" }],
                getLoadedStoryDocument: (id: string) => (id === "one" ? document("kept") : broken ? undefined : document("elsewhere")),
            },
            [Services.Localization]: { loadAllDocuments: async () => ["ja"], unitsOf: () => units, applyUnitEdits },
            [Services.StoryComments]: {
                listThreads: () => [{ id: "t1", blockId: "row-elsewhere" }, { id: "t2", blockId: "row-gone" }],
                deleteThreads,
            },
            [Services.UIGraph]: { getDocument: () => ({ blueprintDocument: { blueprints: {} } }) },
            [Services.Assets]: { getAssets: () => ({}) },
            [Services.Build]: { isBuilding: () => false },
            [Services.Preview]: { getStatus: () => "idle" },
            [Services.Project]: { getProjectConfig: () => ({}) },
            [Services.FileSystem]: {
                isDirExists: async () => ({ ok: true, data: false }),
                list: async () => ({ ok: true, data: [] }),
            },
        };
        const ctx = {
            project: { resolve: (path: unknown) => String(path) },
            services: { get: (id: Services) => services[id] },
        } as unknown as WorkspaceContext;
        return { ctx, applyUnitEdits, deleteThreads };
    }

    const selection = new Set(["orphanComments", "orphanTranslations"] as const);

    it("says which story it is, and deletes neither translations nor comments", async () => {
        const { ctx, applyUnitEdits, deleteThreads } = mount(true);
        expect((await scanProjectCleanup(ctx)).unreadableStories).toEqual(["Side"]);
        await expect(runProjectCleanup(ctx, selection, new Set())).rejects.toThrow("Side");
        expect(applyUnitEdits).not.toHaveBeenCalled();
        expect(deleteThreads).not.toHaveBeenCalled();
    });

    it("deletes only what no story has once every story opens", async () => {
        const { ctx, applyUnitEdits, deleteThreads } = mount(false);
        expect((await scanProjectCleanup(ctx)).unreadableStories).toEqual([]);
        await runProjectCleanup(ctx, selection, new Set());
        expect(applyUnitEdits).toHaveBeenCalledWith("ja", { set: {}, remove: ["gone"] });
        expect(deleteThreads).toHaveBeenCalledWith(["t2"]);
    });
});

describe("unused assets", () => {
    function mount() {
        const asset = (id: string, type: string) => ({ id, type, name: `${id}.file` });
        const deleteUnusedAssets = vi.fn(async (assets: readonly unknown[]) => assets.length);
        const services: Partial<Record<Services, unknown>> = {
            [Services.Story]: {
                loadAllStories: async () => undefined,
                listStories: () => [{ id: "one", name: "Main" }],
                // A field the usage index does not know: the id is written all the same.
                getLoadedStoryDocument: () => ({ id: "one", scenes: {}, sceneOrder: [], extra: { clip: "img-mentioned" } }),
            },
            [Services.Localization]: { loadAllDocuments: async () => [], unitsOf: () => ({}) },
            [Services.StoryComments]: { listThreads: () => [] },
            [Services.UIGraph]: { getDocument: () => ({ blueprintDocument: { blueprints: {} } }) },
            [Services.Assets]: {
                getAssets: () => ({
                    image: Object.fromEntries(["img-used", "img-mentioned", "img-avatar", "img-bars", "img-loose"].map(id => [id, asset(id, "image")])),
                    audio: { "aud-loose": asset("aud-loose", "audio") },
                    font: { "fnt-loose": asset("fnt-loose", "font") },
                }),
                // The sounds are in doubt: a blueprint picks one by a computed name. The typefaces are
                // not known at all: a story would not open.
                findAssetReferences: async (_ids: string[], [type]: string[]) => ({
                    checked: type === "image",
                    ...(type === "image" ? {} : { gaps: [{ reason: type === "audio" ? "computedAssetPin" : "documentUnreadable" }] }),
                    references: new Map(type === "image" ? [["img-used", [{}]]] : []),
                }),
                deleteUnusedAssets,
            },
            [Services.Build]: { isBuilding: () => false },
            [Services.Preview]: { getStatus: () => "idle" },
            [Services.Project]: { getProjectConfig: () => ({ app: { bars: "img-bars" } }) },
            [Services.FileSystem]: {
                isDirExists: async () => ({ ok: true, data: false }),
                list: async (path: string) => ({
                    ok: true,
                    data: path === "editor"
                        ? [{ type: "directory", fileName: "cache" }, { type: "directory", fileName: "services" }]
                        : [{ type: "file", fileName: "document.json" }],
                }),
                // The thumbnail cache names every asset there is.
                read: async (path: string) => ({ ok: true, data: path.includes("cache") ? '"img-loose"' : '{ "avatar": "img-avatar" }' }),
            },
        };
        const ctx = {
            project: { resolve: (path: string[]) => path.join("/") },
            services: { get: (id: Services) => services[id] },
        } as unknown as WorkspaceContext;
        return { ctx, deleteUnusedAssets };
    }

    it("are what the index and the stored text both leave out, the kinds in doubt marked", async () => {
        const { ctx, deleteUnusedAssets } = mount();
        expect((await scanProjectCleanup(ctx)).unusedAssets).toEqual({
            assets: [
                { id: "img-loose", name: "img-loose.file", inDoubt: false },
                { id: "aud-loose", name: "aud-loose.file", inDoubt: true },
            ],
            withheld: true,
        });

        expect(await runProjectCleanup(ctx, new Set(["unusedAssets"] as const), new Set(["img-loose"]))).toEqual({ unusedAssets: 1 });
        expect(deleteUnusedAssets.mock.calls[0][0]).toEqual([expect.objectContaining({ id: "img-loose" })]);
    });

    it("are never deleted beyond the ones that were ticked", async () => {
        const { ctx, deleteUnusedAssets } = mount();
        await runProjectCleanup(ctx, new Set(["unusedAssets"] as const), new Set());
        expect(deleteUnusedAssets).toHaveBeenCalledWith([]);
    });
});
