/**
 * Every widget of the starter template that answers a press can be pressed wherever it is seen.
 *
 * A press lands on the widget drawn last under the pointer, and then on its parents - never on a
 * sibling drawn beneath it. The save card is one clear layer, `Hit area`, laid over what the card
 * shows. The date and the play time were once drawn after it, so a press on either did nothing on
 * the Load page, wrote nothing on the Save page and deleted nothing on a right-click, while the rest
 * of the card worked.
 *
 * Swept over every widget rather than written about the save card: a card made the same way later
 * is held to the same.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_ITEM_CLICK,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK,
} from "@shared/types/blueprint/graph";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import type { UIGraphDocument } from "@shared/types/ui-editor/graph";

const ROOT = path.join(process.cwd(), "resources/templates/skeleton");
const TREES = ["content", "content.zh", "content.ja"];
const PRESS_HEADS = new Set<string>([BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK, BLUEPRINT_NODE_TYPE_EVENT_HEAD_ITEM_CLICK]);

function read<T>(tree: string, file: string): T {
    return JSON.parse(fs.readFileSync(path.join(ROOT, tree, "editor/ui", file), "utf-8")) as T;
}

/** The widgets whose own blueprint hears a press. */
function pressedWidgets(tree: string): Set<string> {
    const ids = new Set<string>();
    for (const blueprint of Object.values(read<UIGraphDocument>(tree, "uigraphs.json").blueprintDocument.blueprints)) {
        const { owner } = blueprint;
        if (owner.kind !== "widgetMain" && owner.kind !== "componentWidgetMain") {
            continue;
        }
        const hears = Object.values(blueprint.graphs.events).some(event =>
            Object.values(event.graph?.nodes ?? {}).some(node => PRESS_HEADS.has(node.type)));
        if (hears) {
            ids.add(owner.elementId);
        }
    }
    return ids;
}

function overlap(a: UIElement["layout"], b: UIElement["layout"]): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe.each(TREES)("presses in the skeleton's %s", tree => {
    const document = read<UIDocument>(tree, "uidoc.json");
    const pressed = pressedWidgets(tree);
    const pools = [document.elements, ...(document.components ?? []).map(component => component.elements)];

    it("reach every widget that answers one, past whatever is drawn after it", () => {
        const covered: string[] = [];
        for (const elements of pools) {
            for (const parent of Object.values(elements)) {
                const children = parent.childrenIds.map(id => elements[id]).filter(child => child !== undefined);
                children.forEach((child, index) => {
                    if (!pressed.has(child.id)) {
                        return;
                    }
                    for (const later of children.slice(index + 1)) {
                        // One hidden until something shows it takes the page over on purpose, as the
                        // picture viewer does; one that hears presses answers them itself.
                        if (later.layout.visible !== false && !pressed.has(later.id) && overlap(child.layout, later.layout)) {
                            covered.push(`${parent.name}: "${later.name}" is drawn over "${child.name}"`);
                        }
                    }
                });
            }
        }
        expect(covered).toEqual([]);
    });

    it("include the save card's, which is a layer over what the card shows", () => {
        // Non-vacuous: the sweep has a component to look at whose press is heard by one child.
        const cards = (document.components ?? []).filter(component =>
            component.elements[component.rootElementId].childrenIds.some(id => pressed.has(id)));
        expect(cards.length).toBeGreaterThan(0);
    });
});
