import { describe, expect, it, vi } from "vitest";
import {
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK,
    BLUEPRINT_NODE_TYPE_GAME_START_STORY,
} from "@shared/types/blueprint/graph";
import type { BlueprintDocument, BlueprintGraphIr, BlueprintGraphNode, BlueprintLayer } from "@shared/types/blueprint/document";
import {
    captureAndClearTutorialBlueprint,
    restoreTutorialBlueprint,
    tutorialBlueprintHasNode,
    tutorialBlueprintHasStartConnection,
    tutorialBlueprintStartStoryTarget,
    type TutorialBlueprintPort,
} from "./blueprintTutorial";

function makeHarness() {
    const originalLayer: BlueprintLayer = {
        id: "event-1",
        name: "Click",
        graph: {
            nodes: {
                old: { id: "old", type: "blueprint.debug.log" },
            },
            edges: [],
        },
    };
    let document: BlueprintDocument = {
        schemaVersion: 1,
        blueprints: {
            "bp-1": {
                id: "bp-1",
                name: "Start button",
                graphs: { events: { "event-1": originalLayer }, functions: {} },
            },
        },
    } as unknown as BlueprintDocument;

    const originalLayerJson = JSON.parse(JSON.stringify(originalLayer)) as BlueprintLayer;

    const port: TutorialBlueprintPort = {
        getWidgetMainBlueprintId: vi.fn(() => "bp-1"),
        listEventGraphIds: vi.fn(() => ["event-1"]),
        getBlueprintDocument: () => document,
        updateEventGraphIr: vi.fn((blueprintId, eventId, updater) => {
            const graph = document.blueprints[blueprintId].graphs.events[eventId].graph as BlueprintGraphIr;
            updater(graph);
        }),
        applyBlueprintMutation: vi.fn(mutator => {
            mutator(document);
        }),
    };

    return {
        port,
        originalLayer: originalLayerJson,
        getDocument: () => document,
        setDocument: (next: BlueprintDocument) => { document = next; },
    };
}

describe("blueprint tutorial helpers", () => {
    it("remembers and clears only the event graph while preserving the event layer", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element");

        expect(snapshot).not.toBeNull();
        expect(snapshot?.layer).toEqual(harness.originalLayer);
        expect(snapshot?.layer).not.toBe(harness.originalLayer);
        expect(harness.port.updateEventGraphIr).toHaveBeenCalledOnce();

        const graph = harness.getDocument().blueprints["bp-1"].graphs.events["event-1"].graph!;
        expect(graph.nodes).toEqual({});
        expect(graph.edges).toEqual([]);
        expect(harness.getDocument().blueprints["bp-1"].graphs.events["event-1"].name).toBe("Click");
    });

    it("detects the two required node types independently", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element")!;
        const graph = harness.getDocument().blueprints["bp-1"].graphs.events["event-1"].graph!;
        graph.nodes = {
            click: { id: "click", type: BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK },
        };

        expect(tutorialBlueprintHasNode(harness.port, snapshot, BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK)).toBe(true);
        expect(tutorialBlueprintHasNode(harness.port, snapshot, BLUEPRINT_NODE_TYPE_GAME_START_STORY)).toBe(false);
    });

    it("requires an edge from Mouse Click then to Start Game in", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element")!;
        const graph = harness.getDocument().blueprints["bp-1"].graphs.events["event-1"].graph!;
        graph.nodes = {
            click: { id: "click", type: BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK },
            start: { id: "start", type: BLUEPRINT_NODE_TYPE_GAME_START_STORY },
        };
        graph.edges = [{ from: { nodeId: "click", port: "x" }, to: { nodeId: "start", port: "in" } }];
        expect(tutorialBlueprintHasStartConnection(harness.port, snapshot)).toBe(false);

        graph.edges = [{ from: { nodeId: "click", port: "then" }, to: { nodeId: "start", port: "in" } }];
        expect(tutorialBlueprintHasStartConnection(harness.port, snapshot)).toBe(true);
    });

    it("reads the Start Game node's picked story and scene", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element")!;
        const graph = harness.getDocument().blueprints["bp-1"].graphs.events["event-1"].graph!;
        const startNode: BlueprintGraphNode = { id: "start", type: BLUEPRINT_NODE_TYPE_GAME_START_STORY };
        graph.nodes = { start: startNode };

        expect(tutorialBlueprintStartStoryTarget(harness.port, snapshot)).toEqual({
            nodeId: "start",
            storyId: "",
            sceneId: "",
        });

        startNode.params = { storyId: "  story-1  ", sceneId: 42 };
        expect(tutorialBlueprintStartStoryTarget(harness.port, snapshot)).toEqual({
            nodeId: "start",
            storyId: "story-1",
            sceneId: "",
        });

        startNode.params = { storyId: "story-1", sceneId: "scene-1" };
        expect(tutorialBlueprintStartStoryTarget(harness.port, snapshot)).toEqual({
            nodeId: "start",
            storyId: "story-1",
            sceneId: "scene-1",
        });
    });

    it("returns no Start Game target when the graph has no Start Game node", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element")!;
        expect(tutorialBlueprintStartStoryTarget(harness.port, snapshot)).toBeNull();
    });

    it("restores the remembered layer without reusing the snapshot object", () => {
        const harness = makeHarness();
        const snapshot = captureAndClearTutorialBlueprint(harness.port, "surface", "element")!;
        restoreTutorialBlueprint(harness.port, snapshot);

        const restored = harness.getDocument().blueprints["bp-1"].graphs.events["event-1"];
        expect(restored).toEqual(harness.originalLayer);
        expect(restored).not.toBe(snapshot.layer);
        expect(restored.graph?.nodes).toHaveProperty("old");
    });
});
