/**
 * How the starter template's screens get out of the way of a running game.
 *
 * A screen opened over a playthrough is not a page in a menu tree — it is something covering the
 * story, and the way out of it is back to the story. `Go back` alone cannot say that: it removes
 * one page, so a player who reached Save through Config through the quick menu presses it three
 * times, watching two screens they did not ask for on the way. `Clear Page` is the node that says
 * "whatever this game is wearing, take it off", and does nothing at all when no game is running —
 * which is what lets the same pair be wired everywhere: over a game it returns to the story, and on
 * the title screen it degrades to exactly the `Go back` it is followed by.
 *
 * Both ways out have to agree, which is the half that was wrong: Escape cleared the overlay and the
 * Back button beside it removed one page, so the same intent got two different answers depending on
 * which the player reached for.
 *
 * The key itself is not written on the five screens: it is a binding of one entry of the project's
 * action vocabulary, and a screen only says which entries it answers. Which entry that is differs
 * by screen, and has to — bindings belong to the action, so a screen answering one gesture more
 * than the others carries its own entry to carry that gesture, and the log does (a wheel down, once
 * the entries are at the bottom). So the entry is resolved per screen from the key rather than
 * named here, and what is asserted of all five is what actually has to hold: exactly one of the
 * entries a screen answers is triggered by Escape, and the route out of it is the same everywhere.
 *
 * Swept from the surface list rather than named one page at a time — a screen added without a way
 * out reads, on its own, like a screen nobody had got to yet.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
    BLUEPRINT_NODE_PARAM_INPUT_ACTION_ID,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_ACTION,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK,
    BLUEPRINT_NODE_TYPE_FLOW_IF,
    BLUEPRINT_NODE_TYPE_PAGE_BACK,
    BLUEPRINT_NODE_TYPE_PAGE_CLEAR,
    BLUEPRINT_NODE_TYPE_SOUND_PLAY,
} from "@shared/types/blueprint/graph";
import type { UIInputActionDef, UISurfaceActionEnablement } from "@shared/types/ui-editor/inputAction";

type GraphNode = { id: string; type: string; params?: Record<string, unknown> };
type GraphEdge = { from: { nodeId: string; port: string }; to: { nodeId: string; port: string } };
type Graph = { nodes: Record<string, GraphNode>; edges: GraphEdge[] };
type Blueprint = {
    id: string;
    owner: { kind: string; surfaceId?: string; componentId?: string; elementId?: string };
    graphs: { events: Record<string, { graph: Graph }> };
};
type Element = {
    id: string;
    name: string;
    type: string;
    childrenIds?: string[];
    extra?: { componentLink?: { componentId: string; linked?: boolean } };
};
type Surface = { id: string; name: string; rootElementId: string; actions?: UISurfaceActionEnablement[] };
type Component = { id: string; name: string; rootElementId: string };
type UIDoc = {
    surfaces: Surface[];
    elements: Record<string, Element>;
    components: Component[];
    actions?: Record<string, UIInputActionDef>;
};

/** The key that takes a screen off, whichever vocabulary entry a given screen reaches it through. */
const ESCAPE = "Escape";

const TEMPLATE = path.join(process.cwd(), "resources/templates/skeleton/content");

function readTemplate(...segments: string[]): unknown {
    return JSON.parse(fs.readFileSync(path.join(TEMPLATE, ...segments), "utf-8"));
}

const document = readTemplate("editor", "ui", "uidoc.json") as UIDoc;
const blueprints = Object.values(
    (readTemplate("editor", "ui", "uigraphs.json") as {
        blueprintDocument: { blueprints: Record<string, Blueprint> };
    }).blueprintDocument.blueprints,
);

/**
 * The screens a player can be standing on with a game running underneath.
 *
 * Not the title (nothing is ever under it), and not the Game UI slot surfaces — a dialogue band or
 * a quick menu is drawn by the stage rather than opened over it, so there is no page to close.
 *
 * Extra is in the list although it is only ever reached from the title, where the pair degrades to
 * the `Go back` alone: what is asserted is that a screen has one way off it and that both routes
 * agree, which is as true of a screen with nothing underneath.
 */
const SCREENS = ["Log", "Config", "Load", "Save", "Extra"] as const;

function surfaceNamed(name: string): Surface {
    const surface = document.surfaces.find(candidate => candidate.name === name);
    expect(surface, `no surface named ${name}`).toBeDefined();
    return surface!;
}

/**
 * The vocabulary entry this screen leaves by.
 *
 * Exactly one of the entries a screen answers has to be triggered by the key: none leaves the
 * player holding a screen with no way off it, and two runs two routes out on one press.
 */
function escapeActionOf(surface: Surface): string {
    const answered = (surface.actions ?? []).map(entry => entry.actionId);
    const byEscape = answered.filter(actionId =>
        (document.actions?.[actionId]?.bindings ?? []).some(
            binding => binding.kind === "key" && binding.key === ESCAPE,
        ),
    );
    expect(
        byEscape,
        `${surface.name} answers ${answered.length} actions, ${byEscape.length} of them bound to ${ESCAPE}`,
    ).toHaveLength(1);
    return byEscape[0]!;
}

function buttonsOn(surfaceName: string, elementName: string): Element[] {
    const found: Element[] = [];
    const walk = (id: string): void => {
        const element = document.elements[id];
        if (!element) {
            return;
        }
        if (element.name === elementName && element.type === "nl.button") {
            found.push(element);
        }
        for (const child of element.childrenIds ?? []) {
            walk(child);
        }
    };
    walk(surfaceNamed(surfaceName).rootElementId);
    return found;
}

function graphsOf(owner: (blueprint: Blueprint) => boolean): Graph[] {
    return blueprints
        .filter(owner)
        .flatMap(blueprint => Object.values(blueprint.graphs.events).map(event => event.graph));
}

/**
 * The graphs that answer a click on a button. A button placed as an instance of a component has no
 * blueprint of its own: a press runs the definition's, written once on the definition's root and
 * run for whichever page placed it.
 */
function clickGraphsOf(button: Element): Graph[] {
    const link = button.extra?.componentLink;
    const component = link ? document.components.find(candidate => candidate.id === link.componentId) : undefined;
    if (link) {
        expect(component, `${button.name} places a component the document does not hold`).toBeDefined();
    }
    return graphsOf(blueprint =>
        component
            ? blueprint.owner.kind === "componentWidgetMain"
                && blueprint.owner.componentId === component.id
                && blueprint.owner.elementId === component.rootElementId
            : blueprint.owner.kind === "widgetMain" && blueprint.owner.elementId === button.id,
    ).filter(graph =>
        Object.values(graph.nodes).some(node => node.type === BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK),
    );
}

/**
 * The cues the project declares, by the reference a call names.
 *
 * A cue is a call to a global function that plays a clip, so "step over the cue" can no longer be a
 * node-type test - `Call Fn` is also how a save card refreshes itself, and stepping over that would
 * make this file walk past the thing it is checking.
 */
const CUE_FN_REFS: ReadonlySet<string> = new Set(
    blueprints.flatMap(blueprint =>
        Object.values(blueprint.graphs.events).flatMap(event => {
            const { nodes, edges } = event.graph;
            return Object.values(nodes)
                .filter(head => head.type === "blueprint.fn.head")
                .filter(head => {
                    const body = edges.find(edge => edge.from.nodeId === head.id && edge.from.port === "then");
                    return body ? nodes[body.to.nodeId]?.type === BLUEPRINT_NODE_TYPE_SOUND_PLAY : false;
                })
                .map(head => `fn:${blueprint.id}:${head.id}`);
        }),
    ),
);

/** The single node an exec output runs, stepping over a sound cue that decorates the route. */
function next(graph: Graph, fromId: string, port: string): GraphNode {
    const out = graph.edges.filter(edge => edge.from.nodeId === fromId && edge.from.port === port);
    expect(out, `${fromId}.${port} leads to ${out.length} nodes`).toHaveLength(1);
    const node = graph.nodes[out[0]!.to.nodeId]!;
    return CUE_FN_REFS.has(String(node.params?.fnRef ?? "")) ? next(graph, node.id, "next") : node;
}

function only(graph: Graph, type: string): GraphNode {
    const found = Object.values(graph.nodes).filter(node => node.type === type);
    expect(found, `expected one ${type}, found ${found.length}`).toHaveLength(1);
    return found[0]!;
}

/** `head → … → Clear Page → Go back`, which is the whole shape under test. */
function assertClearsThenSteps(graph: Graph, headId: string, port: string): void {
    const clear = next(graph, headId, port);
    expect(clear.type).toBe(BLUEPRINT_NODE_TYPE_PAGE_CLEAR);
    const back = next(graph, clear.id, "next");
    expect(back.type).toBe(BLUEPRINT_NODE_TYPE_PAGE_BACK);
}

/**
 * Every branch beneath a gate that reaches Clear Page, descending through any number of stacked
 * gates. An overlay that holds more than one layer open over its content closes them one at a time
 * and only reaches the way off the screen through the last gate's empty side.
 */
function routesToClear(graph: Graph, gateId: string): { gateId: string; port: "true" | "false" }[] {
    const found: { gateId: string; port: "true" | "false" }[] = [];
    for (const side of ["true", "false"] as const) {
        const out = graph.edges.find(edge => edge.from.nodeId === gateId && edge.from.port === side);
        if (!out) {
            continue;
        }
        const target = graph.nodes[out.to.nodeId];
        if (target?.type === BLUEPRINT_NODE_TYPE_PAGE_CLEAR) {
            found.push({ gateId, port: side });
        } else if (target?.type === BLUEPRINT_NODE_TYPE_FLOW_IF) {
            found.push(...routesToClear(graph, target.id));
        }
    }
    return found;
}

describe("every starter screen leaves a running game the same way", () => {
    it.each(SCREENS)("%s takes the overlay off when the key it answers is pressed", screenName => {
        const surface = surfaceNamed(screenName);
        const actionId = escapeActionOf(surface);

        const graphs = graphsOf(
            blueprint => blueprint.owner.kind === "surfaceMain" && blueprint.owner.surfaceId === surface.id,
        ).filter(graph =>
            Object.values(graph.nodes).some(
                node => node.type === BLUEPRINT_NODE_TYPE_EVENT_HEAD_ACTION
                    && node.params?.[BLUEPRINT_NODE_PARAM_INPUT_ACTION_ID] === actionId,
            ),
        );
        expect(graphs, `${screenName} has ${graphs.length} graphs answering ${actionId}`).toHaveLength(1);

        const graph = graphs[0]!;
        const head = only(graph, BLUEPRINT_NODE_TYPE_EVENT_HEAD_ACTION);
        const first = next(graph, head.id, "then");
        if (first.type === BLUEPRINT_NODE_TYPE_FLOW_IF) {
            // A screen that can hold layers over its own content closes them first, and only leaves
            // when nothing is open - Extra's CG viewer and track detail, the one case there is. The
            // way off the screen is then one branch beneath the gates, and it is the same pair.
            // Which side is "nothing is open" depends on what each gate reads, and that - with the
            // other sides closing their layers - is asserted where the layers are
            // (`starterExtraScreen.test.ts` and `starterMusicDetailPlays.test.ts`).
            expect(screenName).toBe("Extra");
            const leaving = routesToClear(graph, first.id);
            expect(leaving, "exactly one branch beneath Extra's gates leaves the screen").toHaveLength(1);
            assertClearsThenSteps(graph, leaving[0]!.gateId, leaving[0]!.port);
            return;
        }
        assertClearsThenSteps(graph, head.id, "then");
    });

    it.each(SCREENS)("%s answers its Back button the same way Escape does", screenName => {
        const buttons = buttonsOn(screenName, "Back");
        expect(buttons, `${screenName} has ${buttons.length} Back buttons`).toHaveLength(1);

        const graphs = clickGraphsOf(buttons[0]!);
        expect(graphs, `Back on ${screenName} has ${graphs.length} graphs answering a click`).toHaveLength(1);

        const graph = graphs[0]!;
        assertClearsThenSteps(graph, only(graph, BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK).id, "then");
    });

    it("places one Back button on every rail that can, rather than a copy per page", () => {
        // Back is the same press on every one of these pages, so the graph is written once, on a
        // component, and a change to what Back does cannot reach some pages and miss others.
        const placed = SCREENS.map(screenName =>
            buttonsOn(screenName, "Back")[0]?.extra?.componentLink?.componentId);
        const component = document.components.find(candidate => candidate.id === placed[0]);
        expect(component?.name).toBe("Back button");
        expect(placed).toEqual(placed.map(() => component!.id));
    });
});
