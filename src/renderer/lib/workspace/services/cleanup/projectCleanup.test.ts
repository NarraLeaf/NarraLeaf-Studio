/**
 * Project clean-up: which blueprint nodes count as debris, that formatting settles, and which
 * comments and translations count as orphaned.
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
    withFormattedLayout,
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

describe("formatting every blueprint", () => {
    it("moves stacked cards apart, and is settled after one pass", () => {
        const formatted = withFormattedLayout(blueprint(graph()));
        expect(formatted).not.toBeNull();
        const nodes = formatted!.graphs.events.layer.graph!.nodes!;
        expect(nodes.print.meta?.editorLayout).not.toEqual(nodes.head.meta?.editorLayout);
        expect(withFormattedLayout(formatted!)).toBeNull();
    });

    it("leaves a blueprint with only comments untouched", () => {
        const ir: BlueprintGraphIr = { nodes: { note: { id: "note", type: "blueprint.flow.comment", meta: at(5, 5) } }, edges: [] };
        expect(withFormattedLayout(blueprint(ir))).toBeNull();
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
            [Services.Character]: { listCharacter: () => [] },
            [Services.Build]: { isBuilding: () => false },
            [Services.Preview]: { getStatus: () => "idle" },
            [Services.FileSystem]: { isDirExists: async () => ({ ok: true, data: false }) },
        };
        const ctx = {
            project: { resolve: (path: unknown) => String(path) },
            services: { get: (id: Services) => services[id] },
        } as unknown as WorkspaceContext;
        return { ctx, applyUnitEdits, deleteThreads };
    }

    const selection = { tasks: new Set(["orphanComments", "orphanTranslations"] as const), overwriteAvatars: false };
    const detect = async () => null;

    it("says which story it is, and deletes neither translations nor comments", async () => {
        const { ctx, applyUnitEdits, deleteThreads } = mount(true);
        expect((await scanProjectCleanup(ctx)).unreadableStories).toEqual(["Side"]);
        await expect(runProjectCleanup(ctx, selection, detect as never)).rejects.toThrow("Side");
        expect(applyUnitEdits).not.toHaveBeenCalled();
        expect(deleteThreads).not.toHaveBeenCalled();
    });

    it("deletes only what no story has once every story opens", async () => {
        const { ctx, applyUnitEdits, deleteThreads } = mount(false);
        expect((await scanProjectCleanup(ctx)).unreadableStories).toEqual([]);
        await runProjectCleanup(ctx, selection, detect as never);
        expect(applyUnitEdits).toHaveBeenCalledWith("ja", { set: {}, remove: ["gone"] });
        expect(deleteThreads).toHaveBeenCalledWith(["t2"]);
    });
});
