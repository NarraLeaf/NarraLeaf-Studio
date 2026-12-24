// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import {
    applyGroupElements,
    applyPlannedMove,
    applyUngroupContainer,
    canUngroupContainer,
    filterToTopLevelMovers,
    normalizeFlowChildLayouts,
    planGroupElements,
    planMoveElementsInSurface,
} from "./uiDocumentTreeMove";
import { COMPONENT_EDITOR_VIRTUAL_ROOT_PREFIX } from "@/lib/ui-editor/componentEditorRoot";

afterEach(() => {
    document.body.innerHTML = "";
});

function element(
    id: string,
    type: string,
    parentId: string | null,
    childrenIds: string[] = [],
    patch: Partial<UIElement> = {},
): UIElement {
    return {
        id,
        type,
        parentId,
        childrenIds,
        layout: { x: 24, y: 36, width: 100, height: 50 },
        ...patch,
    };
}

function makeDocument(elements: Record<string, UIElement>): UIDocument {
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "doc",
        name: "Doc",
        surfaces: [
            {
                id: "surface",
                name: "Surface",
                host: "app",
                kind: "appSurface",
                designSize: { width: 800, height: 600 },
                rootElementId: "root",
            },
        ],
        elements,
    };
}

describe("uiDocumentTreeMove flow layout normalization", () => {
    it("drops selected descendants when their ancestor is also selected", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["panel", "sibling"]),
            panel: element("panel", "nl.container", "root", ["child"]),
            child: element("child", "nl.text", "panel"),
            sibling: element("sibling", "nl.text", "root"),
        });

        expect(filterToTopLevelMovers(document, ["panel", "child", "sibling"])).toEqual(["panel", "sibling"]);
    });

    it("neutralizes direct flow-child coordinates without changing authored size or rotation", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["stack", "free"]),
            stack: element("stack", "nl.container", "root", ["flow"], {
                props: { layoutKind: "stack" },
            }),
            flow: element("flow", "nl.text", "stack", [], {
                layout: { x: 18, y: 22, width: 140, height: 32, rotation: 15 },
            }),
            free: element("free", "nl.container", "root", ["absolute"], {
                props: { layoutKind: "free" },
            }),
            absolute: element("absolute", "nl.text", "free", [], {
                layout: { x: 9, y: 11, width: 80, height: 20 },
            }),
        });

        expect(normalizeFlowChildLayouts(document)).toBe(true);

        expect(document.elements.flow.layout).toMatchObject({
            x: 0,
            y: 0,
            width: 140,
            height: 32,
            rotation: 15,
        });
        expect(document.elements.absolute.layout).toMatchObject({ x: 9, y: 11 });
    });

    it("keeps list scrollbar parts out of flow-child coordinate normalization", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["list"]),
            list: element("list", "nl.list", "root", ["item", "track"]),
            item: element("item", "nl.text", "list", [], {
                extra: { listSlot: "itemTemplate" },
                layout: { x: 40, y: 50, width: 100, height: 24 },
            }),
            track: element("track", "nl.container", "list", [], {
                extra: { listSlot: "scrollbarTrack" },
                layout: { x: 7, y: 8, width: 12, height: 100 },
            }),
        });

        normalizeFlowChildLayouts(document);

        expect(document.elements.item.layout).toMatchObject({ x: 0, y: 0 });
        expect(document.elements.track.layout).toMatchObject({ x: 7, y: 8 });
    });

    it("normalizes stale coordinates when reordering inside the same flow parent", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["stack"]),
            stack: element("stack", "nl.container", "root", ["a", "b"], {
                props: { layoutKind: "stack" },
            }),
            a: element("a", "nl.text", "stack", [], {
                layout: { x: 10, y: 20, width: 80, height: 20 },
            }),
            b: element("b", "nl.text", "stack", [], {
                layout: { x: 30, y: 40, width: 80, height: 20 },
            }),
        });

        applyPlannedMove(document, {
            movers: ["b"],
            targetParentId: "stack",
            beforeChildId: "a",
        });

        expect(document.elements.stack.childrenIds).toEqual(["b", "a"]);
        expect(document.elements.b.layout).toMatchObject({ x: 0, y: 0 });
    });
});

describe("uiDocumentTreeMove ungroup", () => {
    it("lifts children into the group's slot among its siblings, keeping their place on screen", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["before", "group", "after"]),
            before: element("before", "nl.text", "root"),
            group: element("group", "nl.container", "root", ["a", "b"], {
                layout: { x: 100, y: 50, width: 200, height: 200 },
            }),
            a: element("a", "nl.text", "group", [], { layout: { x: 10, y: 20, width: 80, height: 20 } }),
            b: element("b", "nl.image", "group", [], { layout: { x: 30, y: 40, width: 80, height: 20 } }),
            after: element("after", "nl.text", "root"),
        });

        expect(applyUngroupContainer(document, "surface", "group")).toEqual(["a", "b"]);
        expect(document.elements.root.childrenIds).toEqual(["before", "a", "b", "after"]);
        expect(document.elements.group).toBeUndefined();
        expect(document.elements.a.parentId).toBe("root");
        // The group sat at (100, 50), so its children land at their own offsets plus that.
        expect(document.elements.a.layout).toMatchObject({ x: 110, y: 70 });
        expect(document.elements.b.layout).toMatchObject({ x: 130, y: 90 });
    });

    it("removes an empty group outright", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["group"]),
            group: element("group", "nl.container", "root"),
        });

        expect(applyUngroupContainer(document, "surface", "group")).toEqual([]);
        expect(document.elements.root.childrenIds).toEqual([]);
        expect(document.elements.group).toBeUndefined();
    });

    it("dissolves nested groups whichever order they are handed over in", () => {
        const build = () =>
            makeDocument({
                root: element("root", "nl.root", null, ["outer"]),
                outer: element("outer", "nl.container", "root", ["inner", "loose"]),
                inner: element("inner", "nl.container", "outer", ["deep"]),
                deep: element("deep", "nl.text", "inner"),
                loose: element("loose", "nl.text", "outer"),
            });

        for (const order of [["outer", "inner"], ["inner", "outer"]]) {
            const document = build();
            for (const id of order) {
                applyUngroupContainer(document, "surface", id);
            }
            expect(document.elements.root.childrenIds).toEqual(["deep", "loose"]);
            expect(document.elements.outer).toBeUndefined();
            expect(document.elements.inner).toBeUndefined();
        }
    });

    it("refuses anything that is not a user's group", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["button", "linked", "plain"]),
            button: element("button", "nl.button", "root", ["label"]),
            label: element("label", "nl.text", "button"),
            linked: element("linked", "nl.container", "root", [], {
                extra: { componentLink: { componentId: "c1", linked: true } },
            }),
            plain: element("plain", "nl.container", "root", []),
        });

        expect(canUngroupContainer(document, "surface", "root")).toBe(false);
        expect(canUngroupContainer(document, "surface", "button")).toBe(false);
        expect(canUngroupContainer(document, "surface", "linked")).toBe(false);
        expect(canUngroupContainer(document, "surface", "missing")).toBe(false);
        expect(canUngroupContainer(document, "surface", "plain")).toBe(true);
        expect(applyUngroupContainer(document, "surface", "button")).toBeNull();
        expect(document.elements.button.childrenIds).toEqual(["label"]);
    });

    it("refuses a component's frame in its own editor, whatever the frame is called", () => {
        // The editor puts a made-up root above the definition; the definition's own root, directly
        // under it, is the frame. Its name is not what decides that.
        const virtualRootId = `${COMPONENT_EDITOR_VIRTUAL_ROOT_PREFIX}card`;
        for (const name of ["Root", "根节点", "ルート", "Save slot"]) {
            const document: UIDocument = {
                ...makeDocument({}),
                surfaces: [
                    {
                        id: "component-editor:card",
                        name: "Card",
                        host: "app",
                        kind: "appSurface",
                        designSize: { width: 100, height: 50 },
                        rootElementId: virtualRootId,
                    },
                ],
                elements: {
                    [virtualRootId]: element(virtualRootId, "nl.root", null, ["frame"]),
                    frame: element("frame", "nl.container", virtualRootId, ["group"], { name }),
                    group: element("group", "nl.container", "frame", ["label"]),
                    label: element("label", "nl.text", "group"),
                },
            };

            expect(canUngroupContainer(document, "component-editor:card", "frame")).toBe(false);
            expect(canUngroupContainer(document, "component-editor:card", "group")).toBe(true);
        }
    });

    it("keeps a non-empty group whose parent takes no user children", () => {
        // A slider owns its parts; lifting a group's children in would leave the slider holding
        // elements it was never built to place.
        const document = makeDocument({
            root: element("root", "nl.root", null, ["slider"]),
            slider: element("slider", "nl.slider", "root", ["group"]),
            group: element("group", "nl.container", "slider", ["knob"]),
            knob: element("knob", "nl.image", "group"),
        });

        expect(canUngroupContainer(document, "surface", "group")).toBe(false);
        expect(applyUngroupContainer(document, "surface", "group")).toBeNull();

        document.elements.group.childrenIds = [];
        expect(canUngroupContainer(document, "surface", "group")).toBe(true);
    });

    it("makes children lifted into a list its item templates", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["list"]),
            list: element("list", "nl.list", "root", ["group"]),
            group: element("group", "nl.container", "list", ["row"], {
                extra: { listSlot: "itemTemplate" },
            }),
            row: element("row", "nl.text", "group"),
        });

        expect(applyUngroupContainer(document, "surface", "group")).toEqual(["row"]);
        expect(document.elements.row.extra?.listSlot).toBe("itemTemplate");
    });
});

/**
 * A widget's own parts cannot be dragged out of it.
 *
 * The asymmetry is the point: moving something *into* a slider or switch was already refused
 * (`uiElementTypeAcceptsUserChildren`), so a part moved out could never be moved back by the same
 * gesture. The widget would render its fallback chrome while an orphan carrying a dead slot marker
 * sat elsewhere on the canvas - and a switch's part takes the `on` appearance variant with it, so
 * the authored travel and transition leave too.
 */
describe("uiDocumentTreeMove structural parts", () => {
    function sliderDocument() {
        return makeDocument({
            root: element("root", "nl.root", null, ["slider", "panel"]),
            slider: element("slider", "nl.slider", "root", ["track", "handle"]),
            track: element("track", "nl.container", "slider", [], { extra: { sliderSlot: "track" } }),
            handle: element("handle", "nl.container", "slider", [], { extra: { sliderSlot: "handle" } }),
            panel: element("panel", "nl.container", "root", []),
        });
    }

    function switchDocument() {
        return makeDocument({
            root: element("root", "nl.root", null, ["toggle", "panel"]),
            toggle: element("toggle", "nl.switch", "root", ["track", "thumb"]),
            track: element("track", "nl.container", "toggle", [], { extra: { switchSlot: "track" } }),
            thumb: element("thumb", "nl.container", "toggle", [], { extra: { switchSlot: "thumb" } }),
            panel: element("panel", "nl.container", "root", []),
        });
    }

    it("refuses to move a slider's track or handle out of the slider", () => {
        const document = sliderDocument();

        expect(planMoveElementsInSurface(document, "surface", ["track"], "panel", null))
            .toEqual({ ok: false, reason: "invalid_movers" });
        expect(planMoveElementsInSurface(document, "surface", ["handle"], "root", null))
            .toEqual({ ok: false, reason: "invalid_movers" });
    });

    it("refuses to move a switch's track or thumb out of the switch", () => {
        const document = switchDocument();

        expect(planMoveElementsInSurface(document, "surface", ["thumb"], "panel", null))
            .toEqual({ ok: false, reason: "invalid_movers" });
        expect(planMoveElementsInSurface(document, "surface", ["track"], "root", null))
            .toEqual({ ok: false, reason: "invalid_movers" });
    });

    it("moves the rest of a mixed selection and leaves the part where it is", () => {
        const document = switchDocument();
        // A second ordinary element so the move has something legitimate to carry.
        document.elements.stray = element("stray", "nl.text", "root");
        document.elements.root.childrenIds.push("stray");

        const planned = planMoveElementsInSurface(document, "surface", ["thumb", "stray"], "panel", null);

        expect(planned.ok).toBe(true);
        expect(planned.ok && planned.plan.movers).toEqual(["stray"]);
        expect(document.elements.thumb.parentId).toBe("toggle");
    });

    it("still lets an element with no slot marker out of a part-owning widget", () => {
        // The escape hatch: only a child that actually claims a slot is sealed in. Without this a
        // stray that somehow ended up under a slider would be stuck there with no way to recover it.
        const document = sliderDocument();
        document.elements.orphan = element("orphan", "nl.text", "slider");
        document.elements.slider.childrenIds.push("orphan");

        const planned = planMoveElementsInSurface(document, "surface", ["orphan"], "panel", null);

        expect(planned.ok).toBe(true);
        expect(planned.ok && planned.plan.movers).toEqual(["orphan"]);
    });

    it("leaves a list's item template movable, because a list can take it back", () => {
        // Deliberately not covered by the guard - `nl.list` accepts user children, so lifting a
        // template out is undone by the same drag that did it.
        const document = makeDocument({
            root: element("root", "nl.root", null, ["list", "panel"]),
            list: element("list", "nl.list", "root", ["tpl"]),
            tpl: element("tpl", "nl.container", "list", [], { extra: { listSlot: "itemTemplate" } }),
            panel: element("panel", "nl.container", "root", []),
        });

        const planned = planMoveElementsInSurface(document, "surface", ["tpl"], "panel", null);

        expect(planned.ok).toBe(true);
        expect(planned.ok && planned.plan.movers).toEqual(["tpl"]);
    });
});

describe("uiDocumentTreeMove group", () => {
    const placed = (x: number, y: number, width: number, height: number): Partial<UIElement> => ({
        layout: { x, y, width, height },
    });

    function freePage(): UIDocument {
        return makeDocument({
            root: element("root", "nl.root", null, ["a", "other", "b", "c"]),
            a: element("a", "nl.text", "root", [], placed(100, 50, 200, 40)),
            other: element("other", "nl.container", "root", [], placed(0, 0, 10, 10)),
            b: element("b", "nl.button", "root", [], placed(150, 120, 100, 60)),
            c: element("c", "nl.image", "root", [], placed(600, 400, 50, 50)),
        });
    }

    function group(id: string): UIElement {
        return element(id, "nl.container", null, [], placed(0, 0, 0, 0));
    }

    it("wraps whatever is selected, a text first included, in a new container that takes their place", () => {
        const document = freePage();
        const plan = planGroupElements(document, "surface", ["a", "b"]);

        expect(plan).not.toBeNull();
        applyGroupElements(document, plan!, group("g"));

        // In front of what the front-most wrapped element was in front of; their own order kept inside.
        expect(document.elements.root.childrenIds).toEqual(["other", "g", "c"]);
        expect(document.elements.g.childrenIds).toEqual(["a", "b"]);
        expect(document.elements.a.parentId).toBe("g");
    });

    it("covers exactly the wrapped boxes and leaves every element where it was on screen", () => {
        const document = freePage();
        applyGroupElements(document, planGroupElements(document, "surface", ["a", "b"])!, group("g"));

        expect(document.elements.g.layout).toMatchObject({ x: 100, y: 50, width: 200, height: 130 });
        expect(document.elements.a.layout).toMatchObject({ x: 0, y: 0, width: 200, height: 40 });
        expect(document.elements.b.layout).toMatchObject({ x: 50, y: 70, width: 100, height: 60 });
    });

    it("wraps a single element", () => {
        const document = freePage();
        applyGroupElements(document, planGroupElements(document, "surface", ["c"])!, group("g"));

        expect(document.elements.root.childrenIds).toEqual(["a", "other", "b", "g"]);
        expect(document.elements.g.layout).toMatchObject({ x: 600, y: 400, width: 50, height: 50 });
        expect(document.elements.c.layout).toMatchObject({ x: 0, y: 0 });
    });

    it("comes back out with Ungroup to the same places", () => {
        const document = freePage();
        applyGroupElements(document, planGroupElements(document, "surface", ["a", "b"])!, group("g"));
        applyUngroupContainer(document, "surface", "g");

        expect(document.elements.root.childrenIds).toEqual(["other", "a", "b", "c"]);
        expect(document.elements.a.layout).toMatchObject({ x: 100, y: 50 });
        expect(document.elements.b.layout).toMatchObject({ x: 150, y: 120 });
    });

    it("makes a group in a stack a stack of its own, in the first wrapped element's place", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["menu"]),
            menu: element("menu", "nl.container", "root", ["start", "load", "quit"], {
                layout: { x: 1480, y: 420, width: 300, height: 440 },
                props: { layoutKind: "stack", stackDirection: "vertical", stackGap: 16, stackAlignItems: "stretch" },
            }),
            start: element("start", "nl.button", "menu", [], placed(0, 0, 300, 60)),
            load: element("load", "nl.button", "menu", [], placed(0, 0, 280, 60)),
            quit: element("quit", "nl.button", "menu", [], placed(0, 0, 300, 60)),
        });
        const plan = planGroupElements(document, "surface", ["quit", "load"]);

        expect(plan?.flow).toEqual({ stackDirection: "vertical", stackGap: 16, stackAlignItems: "start" });
        applyGroupElements(document, plan!, group("g"));
        expect(document.elements.menu.childrenIds).toEqual(["start", "g"]);
        expect(document.elements.g.childrenIds).toEqual(["load", "quit"]);
        // Two 60-high buttons and one 16 gap, as wide as the wider one.
        expect(document.elements.g.layout).toMatchObject({ x: 0, y: 0, width: 300, height: 136 });
    });

    it("uses rendered flow sizes and keeps Fill/Hug on a group inside an auto layout parent", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["menu"]),
            menu: element("menu", "nl.container", "root", ["a", "b", "tail"], {
                layout: { x: 0, y: 0, width: 500, height: 200 },
                props: {
                    layoutKind: "stack",
                    stackDirection: "horizontal",
                    stackGap: 10,
                },
            }),
            a: element("a", "nl.text", "menu", [], {
                layout: { x: 0, y: 0, width: 40, height: 20, widthSizing: "fill", heightSizing: "hug" },
            }),
            b: element("b", "nl.text", "menu", [], {
                layout: { x: 0, y: 0, width: 40, height: 20, widthSizing: "fill", heightSizing: "hug" },
            }),
            tail: element("tail", "nl.text", "menu", [], {
                layout: { x: 0, y: 0, width: 40, height: 20 },
            }),
        });
        const shell = window.document.createElement("div");
        shell.dataset.uiSurfaceId = "surface";
        for (const [id, width] of [["a", 196], ["b", 196]] as const) {
            const node = window.document.createElement("div");
            node.dataset.uiElementId = id;
            Object.defineProperty(node, "offsetWidth", { configurable: true, value: width });
            Object.defineProperty(node, "offsetHeight", { configurable: true, value: 44 });
            shell.append(node);
        }
        window.document.body.append(shell);

        const plan = planGroupElements(document, "surface", ["a", "b"]);

        expect(plan?.groupLayout).toMatchObject({
            width: 402,
            height: 44,
            widthSizing: "fill",
            heightSizing: "hug",
        });
    });

    it("keeps absolute children in place by making their group an absolute free container", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["menu"]),
            menu: element("menu", "nl.container", "root", ["start", "badge", "note"], {
                layout: { x: 0, y: 0, width: 300, height: 200 },
                props: { layoutKind: "stack", stackDirection: "vertical", stackGap: 16 },
            }),
            start: element("start", "nl.button", "menu", [], {
                layout: { x: 0, y: 0, width: 300, height: 60 },
            }),
            badge: element("badge", "nl.text", "menu", [], {
                layout: { x: 20, y: 30, width: 40, height: 20, positioning: "absolute" },
            }),
            note: element("note", "nl.text", "menu", [], {
                layout: { x: 70, y: 40, width: 50, height: 10, positioning: "absolute" },
            }),
        });
        const plan = planGroupElements(document, "surface", ["badge", "note"]);

        expect(plan?.flow).toBeNull();
        applyGroupElements(document, plan!, group("g"));
        expect(document.elements.menu.childrenIds).toEqual(["start", "g"]);
        expect(document.elements.g.layout).toMatchObject({
            x: 20,
            y: 30,
            width: 100,
            height: 20,
            positioning: "absolute",
        });
        expect(document.elements.badge.layout).toMatchObject({ x: 0, y: 0, positioning: "absolute" });
        expect(document.elements.note.layout).toMatchObject({ x: 50, y: 10, positioning: "absolute" });
    });

    it("refuses to group an absolute child with in-flow siblings", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["menu"]),
            menu: element("menu", "nl.container", "root", ["start", "badge"], {
                layout: { x: 0, y: 0, width: 300, height: 200 },
                props: { layoutKind: "stack", stackDirection: "vertical", stackGap: 16 },
            }),
            start: element("start", "nl.button", "menu", [], {
                layout: { x: 0, y: 0, width: 300, height: 60 },
            }),
            badge: element("badge", "nl.text", "menu", [], {
                layout: { x: 20, y: 30, width: 40, height: 20, positioning: "absolute" },
            }),
        });

        expect(planGroupElements(document, "surface", ["start", "badge"])).toBeNull();
        expect(document.elements.badge.layout).toMatchObject({ x: 20, y: 30, positioning: "absolute" });
    });

    it("keeps a flow child's rendered position and freezes Fill when moved to a free parent", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["stack", "free"]),
            stack: element("stack", "nl.container", "root", ["child"], {
                layout: { x: 0, y: 0, width: 300, height: 200 },
                props: { layoutKind: "stack", stackDirection: "vertical" },
            }),
            child: element("child", "nl.text", "stack", [], {
                layout: { x: 0, y: 0, width: 40, height: 20, widthSizing: "fill", heightSizing: "fill" },
            }),
            free: element("free", "nl.container", "root", [], {
                layout: { x: 100, y: 50, width: 260, height: 180 },
                props: { layoutKind: "free" },
            }),
        });
        const shell = window.document.createElement("div");
        shell.dataset.uiSurfaceId = "surface";
        const stackNode = window.document.createElement("div");
        const childNode = window.document.createElement("div");
        const freeNode = window.document.createElement("div");
        stackNode.dataset.uiElementId = "stack";
        childNode.dataset.uiElementId = "child";
        freeNode.dataset.uiElementId = "free";
        for (const [node, left, top, width, height, parent] of [
            [stackNode, 100, 50, 300, 200, shell],
            [childNode, 24, 36, 120, 30, stackNode],
            [freeNode, 100, 50, 260, 180, shell],
        ] as const) {
            Object.defineProperty(node, "offsetLeft", { configurable: true, value: left });
            Object.defineProperty(node, "offsetTop", { configurable: true, value: top });
            Object.defineProperty(node, "offsetWidth", { configurable: true, value: width });
            Object.defineProperty(node, "offsetHeight", { configurable: true, value: height });
            Object.defineProperty(node, "offsetParent", { configurable: true, value: parent === shell ? shell : parent });
        }
        stackNode.append(childNode);
        shell.append(stackNode, freeNode);
        window.document.body.append(shell);

        const planned = planMoveElementsInSurface(document, "surface", ["child"], "free", null);
        if (!planned.ok) {
            throw new Error(`expected move to plan, got ${planned.reason}`);
        }
        applyPlannedMove(document, planned.plan, "surface");

        expect(document.elements.child.parentId).toBe("free");
        expect(document.elements.child.layout).toMatchObject({
            x: 24,
            y: 36,
            width: 120,
            height: 30,
            widthSizing: "fixed",
            heightSizing: "fixed",
        });
    });

    it("ungroups an absolute child without losing the flow group's rendered offset", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["stack"]),
            stack: element("stack", "nl.container", "root", ["group"], {
                layout: { x: 0, y: 0, width: 300, height: 200 },
                props: { layoutKind: "stack", stackDirection: "vertical" },
            }),
            group: element("group", "nl.container", "stack", ["badge"], {
                layout: { x: 0, y: 0, width: 80, height: 40 },
                props: { layoutKind: "stack", stackDirection: "vertical" },
            }),
            badge: element("badge", "nl.text", "group", [], {
                layout: { x: 5, y: 7, width: 30, height: 20, positioning: "absolute" },
            }),
        });
        const shell = window.document.createElement("div");
        shell.dataset.uiSurfaceId = "surface";
        const stackNode = window.document.createElement("div");
        const groupNode = window.document.createElement("div");
        const badgeNode = window.document.createElement("div");
        stackNode.dataset.uiElementId = "stack";
        groupNode.dataset.uiElementId = "group";
        badgeNode.dataset.uiElementId = "badge";
        Object.defineProperty(stackNode, "offsetLeft", { configurable: true, value: 0 });
        Object.defineProperty(stackNode, "offsetTop", { configurable: true, value: 0 });
        Object.defineProperty(groupNode, "offsetLeft", { configurable: true, value: 10 });
        Object.defineProperty(groupNode, "offsetTop", { configurable: true, value: 20 });
        Object.defineProperty(badgeNode, "offsetLeft", { configurable: true, value: 5 });
        Object.defineProperty(badgeNode, "offsetTop", { configurable: true, value: 7 });
        for (const node of [stackNode, groupNode, badgeNode]) {
            Object.defineProperty(node, "offsetWidth", { configurable: true, value: 30 });
            Object.defineProperty(node, "offsetHeight", { configurable: true, value: 20 });
        }
        Object.defineProperty(stackNode, "offsetParent", { configurable: true, value: shell });
        Object.defineProperty(groupNode, "offsetParent", { configurable: true, value: stackNode });
        Object.defineProperty(badgeNode, "offsetParent", { configurable: true, value: groupNode });
        groupNode.append(badgeNode);
        stackNode.append(groupNode);
        shell.append(stackNode);
        window.document.body.append(shell);

        expect(applyUngroupContainer(document, "surface", "group")).toEqual(["badge"]);
        expect(document.elements.badge.parentId).toBe("stack");
        expect(document.elements.badge.layout).toMatchObject({
            x: 15,
            y: 27,
            positioning: "absolute",
        });
    });

    it("does not wrap elements that do not share a parent, a surface root, or a list's template", () => {
        const document = makeDocument({
            root: element("root", "nl.root", null, ["panel", "loose", "list"]),
            panel: element("panel", "nl.container", "root", ["inner"]),
            inner: element("inner", "nl.text", "panel"),
            loose: element("loose", "nl.text", "root"),
            list: element("list", "nl.list", "root", ["row"]),
            row: element("row", "nl.container", "list", [], { extra: { listSlot: "itemTemplate" } }),
        });

        expect(planGroupElements(document, "surface", ["inner", "loose"])).toBeNull();
        expect(planGroupElements(document, "surface", ["root"])).toBeNull();
        expect(planGroupElements(document, "surface", ["row"])).toBeNull();
        expect(planGroupElements(document, "surface", [])).toBeNull();
        // A selected ancestor takes its selected descendants with it.
        expect(planGroupElements(document, "surface", ["panel", "inner", "loose"])?.movers).toEqual(["panel", "loose"]);
    });
});
