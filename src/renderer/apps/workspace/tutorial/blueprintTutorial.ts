import type { BlueprintDocument, BlueprintLayer } from "@shared/types/blueprint/document";
import type { BlueprintGraphIr } from "@shared/types/blueprint/document";
import {
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK,
    BLUEPRINT_NODE_TYPE_GAME_START_STORY,
} from "@shared/types/blueprint/graph";

/** The slice of LocalBlueprintService the tutorial needs, kept small so detection is testable. */
export interface TutorialBlueprintPort {
    getWidgetMainBlueprintId(surfaceId: string, elementId: string): string | undefined;
    listEventGraphIds(blueprintId: string): string[];
    getBlueprintDocument(): BlueprintDocument;
    updateEventGraphIr(
        blueprintId: string,
        eventId: string,
        updater: (ir: BlueprintGraphIr) => void,
    ): void;
    applyBlueprintMutation(mutator: (blueprintDocument: BlueprintDocument) => void): void;
}

export type TutorialBlueprintSnapshot = {
    blueprintId: string;
    eventId: string;
    layer: BlueprintLayer;
};

function cloneValue<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function eventGraph(document: BlueprintDocument, snapshot: Pick<TutorialBlueprintSnapshot, "blueprintId" | "eventId">) {
    return document.blueprints?.[snapshot.blueprintId]?.graphs?.events?.[snapshot.eventId]?.graph;
}

/**
 * Remember the widget-main graph of the given surface element, then clear only its nodes and wires.
 *
 * The event layer itself stays in place. The blueprint editor decides whether to show a template
 * chooser by the presence of the layer, so removing it would leave the tutorial nowhere to add nodes.
 */
export function captureAndClearTutorialBlueprint(
    port: TutorialBlueprintPort,
    surfaceId: string,
    elementId: string,
): TutorialBlueprintSnapshot | null {
    const blueprintId = port.getWidgetMainBlueprintId(surfaceId, elementId);
    if (!blueprintId) return null;
    const eventId = port.listEventGraphIds(blueprintId)[0];
    if (!eventId) return null;
    const layer = port.getBlueprintDocument().blueprints?.[blueprintId]?.graphs?.events?.[eventId];
    if (!layer) return null;

    const snapshot: TutorialBlueprintSnapshot = {
        blueprintId,
        eventId,
        layer: cloneValue(layer),
    };
    port.updateEventGraphIr(blueprintId, eventId, ir => {
        ir.nodes = {};
        ir.edges = [];
    });
    return snapshot;
}

/** Put the remembered layer back, including its graph, when the author asks to restore the project. */
export function restoreTutorialBlueprint(port: TutorialBlueprintPort, snapshot: TutorialBlueprintSnapshot): void {
    port.applyBlueprintMutation(document => {
        const blueprint = document.blueprints?.[snapshot.blueprintId];
        const events = blueprint?.graphs?.events;
        if (!blueprint || !events || !events[snapshot.eventId]) return;
        events[snapshot.eventId] = cloneValue(snapshot.layer);
    });
}

export function tutorialBlueprintHasNode(
    port: TutorialBlueprintPort,
    snapshot: TutorialBlueprintSnapshot,
    nodeType: string,
): boolean {
    const graph = eventGraph(port.getBlueprintDocument(), snapshot);
    return Object.values(graph?.nodes ?? {}).some(node => node.type === nodeType);
}

/** True once Mouse Click's `then` output is wired to Start Game's `in` input. */
export function tutorialBlueprintHasStartConnection(
    port: TutorialBlueprintPort,
    snapshot: TutorialBlueprintSnapshot,
): boolean {
    const graph = eventGraph(port.getBlueprintDocument(), snapshot);
    if (!graph) return false;
    const clickIds = new Set(
        Object.values(graph.nodes ?? {})
            .filter(node => node.type === BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK)
            .map(node => node.id),
    );
    const startIds = new Set(
        Object.values(graph.nodes ?? {})
            .filter(node => node.type === BLUEPRINT_NODE_TYPE_GAME_START_STORY)
            .map(node => node.id),
    );
    if (clickIds.size === 0 || startIds.size === 0) return false;
    return (graph.edges ?? []).some(edge =>
        clickIds.has(edge.from.nodeId)
        && edge.from.port === "then"
        && startIds.has(edge.to.nodeId)
        && edge.to.port === "in",
    );
}

export type TutorialStartStoryTarget = {
    nodeId: string;
    storyId: string;
    sceneId: string;
};

/** Read the Start Game node's picked story and starting scene, trimmed and type-checked. */
export function tutorialBlueprintStartStoryTarget(
    port: TutorialBlueprintPort,
    snapshot: TutorialBlueprintSnapshot,
): TutorialStartStoryTarget | null {
    const graph = eventGraph(port.getBlueprintDocument(), snapshot);
    const node = Object.values(graph?.nodes ?? {})
        .find(candidate => candidate.type === BLUEPRINT_NODE_TYPE_GAME_START_STORY);
    if (!node) return null;

    const read = (key: "storyId" | "sceneId") => {
        const value = node.params?.[key];
        return typeof value === "string" ? value.trim() : "";
    };

    return {
        nodeId: node.id,
        storyId: read("storyId"),
        sceneId: read("sceneId"),
    };
}
