// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BLUEPRINT_COMMENT_COLORS } from "@/lib/ui-editor/blueprint-comment-colors";
import {
    BLUEPRINT_IMAGE_MAX_PIXELS,
    BLUEPRINT_IMAGE_MAX_SIDE,
    measureBlueprintImageBounds,
    planBlueprintImage,
    prepareBlueprintImageStage,
} from "./blueprintImageCopy";

afterEach(() => {
    document.body.innerHTML = "";
    document.head.innerHTML = "";
});

function svgElement<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
    return document.createElementNS("http://www.w3.org/2000/svg", tag);
}

function fakeReactFlowRoot(): HTMLElement {
    const style = document.createElement("style");
    style.textContent = ":root { --nl-surface: 24 24 27; } .react-flow { position: relative; }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    root.className = "react-flow narraleaf-blueprint-flow bg-surface";
    root.style.width = "800px";
    root.style.height = "600px";
    root.innerHTML = "";
    document.body.appendChild(root);

    const renderer = document.createElement("div");
    renderer.className = "react-flow__renderer";
    const viewport = document.createElement("div");
    viewport.className = "react-flow__viewport";
    viewport.style.transform = "translate(10px, 20px) scale(0.5)";
    renderer.appendChild(viewport);

    const edges = document.createElement("div");
    edges.className = "react-flow__edges";
    const markers = svgElement("svg");
    markers.setAttribute("class", "react-flow__marker");
    const defs = svgElement("defs");
    const marker = svgElement("marker");
    marker.id = "arrow";
    defs.appendChild(marker);
    markers.appendChild(defs);
    edges.appendChild(markers);

    const edge = (id: string, selected: boolean) => {
        const svg = svgElement("svg");
        const group = svgElement("g");
        group.setAttribute("class", selected ? "react-flow__edge selected" : "react-flow__edge");
        group.setAttribute("data-id", id);
        const path = svgElement("path");
        path.setAttribute("class", "react-flow__edge-path");
        const interaction = svgElement("path");
        interaction.setAttribute("class", "react-flow__edge-interaction");
        group.append(path, interaction);
        svg.appendChild(group);
        edges.appendChild(svg);
    };
    edge("edge-keep", true);
    edge("edge-drop", false);
    viewport.appendChild(edges);

    const nodes = document.createElement("div");
    nodes.className = "react-flow__nodes";
    const node = (id: string, selected: boolean) => {
        const element = document.createElement("div");
        element.setAttribute("class", selected ? "react-flow__node selected" : "react-flow__node");
        element.setAttribute("data-id", id);
        const card = document.createElement("div");
        card.className = selected
            ? "rounded-md border border-primary/80 ring-1 ring-primary/40 border-l-2 border-l-primary/70"
            : "rounded-md border border-edge";
        const input = document.createElement("input");
        input.value = `value-${id}`;
        element.appendChild(card);
        element.appendChild(input);
        nodes.appendChild(element);
    };
    node("node-keep", true);
    node("node-drop", false);

    const commentNode = document.createElement("div");
    commentNode.setAttribute("class", "react-flow__node selected");
    commentNode.setAttribute("data-id", "node-comment");
    const comment = document.createElement("div");
    comment.setAttribute("data-blueprint-comment-color", "amber");
    comment.style.borderColor = BLUEPRINT_COMMENT_COLORS.amber!.selectedBorder;
    comment.style.boxShadow = `0 0 0 1px ${BLUEPRINT_COMMENT_COLORS.amber!.selectedBorder}`;
    commentNode.appendChild(comment);
    nodes.appendChild(commentNode);
    viewport.appendChild(nodes);

    const portal = document.createElement("div");
    portal.className = "react-flow__viewport-portal";
    portal.textContent = "drop preview";
    viewport.appendChild(portal);

    root.appendChild(renderer);

    const toolbar = document.createElement("div");
    toolbar.setAttribute("data-blueprint-canvas-toolbar", "");
    toolbar.textContent = "toolbar";
    const panel = document.createElement("div");
    panel.className = "react-flow__panel";
    panel.textContent = "zoom controls";
    const minimap = document.createElement("div");
    minimap.className = "react-flow__minimap";
    const background = svgElement("svg");
    background.setAttribute("class", "react-flow__background");
    const selection = document.createElement("div");
    selection.className = "react-flow__nodesselection";
    root.append(toolbar, panel, minimap, background, selection);
    return root;
}

describe("measureBlueprintImageBounds", () => {
    it("unions positive boxes, including negative graph coordinates, and ignores empty ones", () => {
        expect(
            measureBlueprintImageBounds([
                { x: -120, y: 40, width: 300, height: 180 },
                { x: 100, y: -20, width: 260, height: 120 },
                { x: 0, y: 0, width: 0, height: 50 },
                { x: Number.NaN, y: 0, width: 10, height: 10 },
            ]),
        ).toEqual({ x: -120, y: -20, width: 480, height: 240 });
        expect(measureBlueprintImageBounds([])).toBeNull();
    });
});

describe("planBlueprintImage", () => {
    it("pads a normal selection and renders at 2x", () => {
        expect(planBlueprintImage({ x: 0, y: 0, width: 300, height: 200 })).toEqual({
            width: 364,
            height: 264,
            padding: 32,
            scale: 2,
            outputWidth: 728,
            outputHeight: 528,
        });
    });

    it("shrinks a very large graph to fit both canvas limits while keeping its aspect ratio", () => {
        const plan = planBlueprintImage({ x: 0, y: 0, width: 10_000, height: 5_000 });
        expect(plan.outputWidth).toBeLessThanOrEqual(BLUEPRINT_IMAGE_MAX_SIDE);
        expect(plan.outputHeight).toBeLessThanOrEqual(BLUEPRINT_IMAGE_MAX_SIDE);
        expect(plan.outputWidth * plan.outputHeight).toBeLessThanOrEqual(BLUEPRINT_IMAGE_MAX_PIXELS);
        expect(plan.outputWidth / plan.outputHeight).toBeCloseTo(plan.width / plan.height, 2);
    });
});

describe("prepareBlueprintImageStage", () => {
    it("clones only the selected nodes and their wires, strips chrome, and frames the bounds", () => {
        const root = fakeReactFlowRoot();
        const stage = prepareBlueprintImageStage({
            root,
            bounds: { x: -100, y: 50, width: 500, height: 200 },
            nodeIds: ["node-keep", "node-comment"],
            edgeIds: ["edge-keep"],
        });

        expect(stage.plan).toMatchObject({ width: 564, height: 264, padding: 32, scale: 2 });
        expect(stage.stage.getAttribute("data-blueprint-image-stage")).toBe("");
        expect(stage.stage.style.width).toBe("564px");
        expect(stage.stage.style.height).toBe("264px");
        expect(stage.stage.style.backgroundColor).toBe("transparent");
        expect(stage.stage.querySelector("style[data-blueprint-image-styles]")?.textContent).toContain(".react-flow");

        expect(stage.root.querySelector("[data-blueprint-canvas-toolbar]")).toBeNull();
        expect(stage.root.querySelector(".react-flow__panel")).toBeNull();
        expect(stage.root.querySelector(".react-flow__minimap")).toBeNull();
        expect(stage.root.querySelector(".react-flow__background")).toBeNull();
        expect(stage.root.querySelector(".react-flow__nodesselection")).toBeNull();
        expect(stage.root.querySelector(".react-flow__viewport-portal")).toBeNull();

        const keptNode = stage.root.querySelector<HTMLElement>('.react-flow__node[data-id="node-keep"]')!;
        expect(keptNode).not.toBeNull();
        expect(keptNode.classList.contains("selected")).toBe(false);
        const keptCard = keptNode.querySelector<HTMLElement>("div")!;
        expect(keptCard.classList.contains("border-edge")).toBe(true);
        expect(keptCard.classList.contains("border-primary/80")).toBe(false);
        expect(keptCard.classList.contains("ring-1")).toBe(false);
        expect(keptCard.classList.contains("border-l-primary/70")).toBe(true);

        const keptComment = stage.root.querySelector<HTMLElement>(
            '.react-flow__node[data-id="node-comment"] [data-blueprint-comment-color]',
        )!;
        expect(keptComment.style.borderColor).toBe(BLUEPRINT_COMMENT_COLORS.amber!.border);
        expect(keptComment.style.boxShadow).toBe("");

        expect(stage.root.querySelector('.react-flow__node[data-id="node-drop"]')).toBeNull();
        expect(stage.root.querySelector('.react-flow__edge[data-id="edge-keep"]')).not.toBeNull();
        expect(stage.root.querySelector('.react-flow__edge[data-id="edge-drop"]')).toBeNull();
        expect(stage.root.querySelector(".react-flow__marker")).not.toBeNull();

        const keptEdge = stage.root.querySelector('.react-flow__edge[data-id="edge-keep"]')!;
        expect(keptEdge.classList.contains("selected")).toBe(false);
        expect(keptEdge.querySelector(".react-flow__edge-interaction")).toBeNull();

        const viewport = stage.root.querySelector<HTMLElement>(".react-flow__viewport")!;
        expect(viewport.style.transform).toBe("translate(132px, -18px) scale(1)");
        expect(stage.root.style.backgroundColor).toBe("transparent");
        expect(stage.root.style.backgroundImage).toBe("none");
        expect(stage.root.querySelector<HTMLInputElement>('input')?.getAttribute("value")).toBe("value-node-keep");

        // The live canvas is untouched: copying is a read-only gesture.
        expect(root.querySelector('.react-flow__node[data-id="node-drop"]')).not.toBeNull();
        expect(root.querySelector('.react-flow__node[data-id="node-keep"]')?.classList.contains("selected")).toBe(true);
        expect(root.querySelector("[data-blueprint-canvas-toolbar]")).not.toBeNull();
        expect(root.querySelector(".react-flow__panel")).not.toBeNull();
        expect(root.querySelector('.react-flow__edge[data-id="edge-keep"]')?.classList.contains("selected")).toBe(true);
    });
});
