import { describe, expect, it, vi } from "vitest";
import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { patchButtonAuthoringProps } from "@/lib/ui-editor/widget-modules/builtin/button/authoring";
import { defaultButtonWidgetProps } from "@/lib/ui-editor/widget-modules/builtin/button/types";
import { patchSliderProps } from "@/lib/ui-editor/widget-modules/builtin/slider/helpers";
import { updateRowValueForModuleEditOrEnsure } from "@/lib/ui-editor/widget-modules/shared/appearance/compact/appearanceModuleState";
import { createInitialButtonAppearance, ensureButtonAppearanceHasAllKeys } from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { createMultiElementDocumentService } from "./multiElementDocumentService";
import { createSelectionTouch } from "./selectionWrite";

/** The writes an inspector makes, merging as the real service does, over a plain document. */
function mount(elements: UIElement[]) {
    const document = { elements: Object.fromEntries(elements.map(element => [element.id, element])) } as unknown as UIDocument;
    const merge = (field: "props" | "extra") => (id: string, patch: Record<string, unknown>) => {
        const element = document.elements[id];
        document.elements[id] = { ...element, [field]: { ...(element[field] ?? {}), ...structuredClone(patch) } };
    };
    const transaction = vi.fn((_surface: string, action: () => void) => action());
    const base = {
        getDocument: () => document,
        updateElementProps: merge("props"),
        updateElementExtra: merge("extra"),
        updateElementAnimation: (id: string, animation: UIElement["animation"] | null) => {
            document.elements[id] = { ...document.elements[id], animation: animation ?? undefined };
        },
        updateElementNavigation: (id: string, navigation: UIElement["navigation"] | null) => {
            document.elements[id] = { ...document.elements[id], navigation: navigation ?? undefined };
        },
        runSurfaceHistoryTransaction: transaction,
    } as unknown as UIDocumentService;
    const ids = elements.filter(element => element.parentId === null).map(element => element.id);
    const touch = createSelectionTouch();
    return { document, transaction, touch, service: createMultiElementDocumentService(base, ids, ids[0], "page", touch) };
}

const element = (id: string, props: Record<string, unknown>, rest: Partial<UIElement> = {}): UIElement => ({
    id, type: "nl.button", parentId: null, childrenIds: [], layout: { x: 0, y: 0, width: 10, height: 10 }, props, ...rest,
});

function button(id: string, props: Partial<typeof defaultButtonWidgetProps>): UIElement {
    const flat = { ...defaultButtonWidgetProps, ...props };
    return element(id, { ...flat, appearance: createInitialButtonAppearance(flat) });
}

const model = (document: UIDocument, id: string) => document.elements[id].props!.appearance as AppearanceModel;
const rows = (document: UIDocument, id: string, key: string, variant = 0) =>
    model(document, id).variants[variant].propertyGroups.find(group => group.key === key)!.rows.map(row => row.value);

describe("one inspector writing to a whole selection", () => {
    it("changes the field that was edited and leaves each element the rest of its look", () => {
        const { document, service, transaction } = mount([
            button("a", { fontSize: 20, color: "#111111", backgroundColor: "#aaaaaa", label: "Start" }),
            button("b", { fontSize: 30, color: "#222222", backgroundColor: "#bbbbbb", label: "Load" }),
        ]);
        service.updateElementProps("a", patchButtonAuthoringProps(document.elements.a, { fontSize: 24 }));

        for (const id of ["a", "b"]) {
            expect(document.elements[id].props!.fontSize).toBe(24);
            expect(rows(document, id, "fontSize")).toEqual([24]);
        }
        expect(document.elements.b.props).toMatchObject({ color: "#222222", backgroundColor: "#bbbbbb", label: "Load" });
        expect(rows(document, "b", "color")).toEqual(["#222222"]);
        expect(rows(document, "b", "backgroundColor")).toEqual(["#bbbbbb"]);
        expect(transaction).toHaveBeenCalledTimes(1);
    });

    it("writes nothing to the others when an inspector fills in what the first one lacks", () => {
        const { document, service } = mount([button("a", { color: "#111111" }), button("b", { color: "#222222" })]);
        const old = model(document, "a");
        old.variants[0].propertyGroups = old.variants[0].propertyGroups.filter(group => group.key !== "color");
        const before = structuredClone(document.elements.b);
        const filled = ensureButtonAppearanceHasAllKeys(old, { ...defaultButtonWidgetProps, color: "#111111" });
        service.updateElementProps("a", { appearance: filled }, { skipHistory: true });

        expect(rows(document, "a", "color")).toEqual(["#111111"]);
        expect(document.elements.b).toEqual(before);
    });

    it("adds a hover state to each element from that element's own look", () => {
        const { document, service } = mount([
            button("a", { color: "#111111", fontSize: 20 }),
            button("b", { color: "#222222", fontSize: 30 }),
        ]);
        const current = model(document, "a");
        const variant = updateRowValueForModuleEditOrEnsure(current.variants[0], ["color", "fontSize"], "color", "hovered", "#ff0000");
        service.updateElementProps("a", { appearance: { ...current, variants: [variant] } });

        expect(rows(document, "a", "color")).toEqual(["#111111", "#ff0000"]);
        expect(rows(document, "b", "color")).toEqual(["#222222", "#ff0000"]);
        expect(rows(document, "b", "fontSize")).toEqual([30, 30]);
    });

    it("keeps the states the others have of their own", () => {
        const { document, service } = mount([button("a", {}), button("b", { color: "#222222" })]);
        const own = model(document, "b");
        own.variants.push({ ...structuredClone(own.variants[0]), id: "picked", name: "Picked" });
        service.updateElementProps("a", patchButtonAuthoringProps(document.elements.a, { color: "#333333" }));

        expect(model(document, "b").variants.map(item => item.id)).toEqual([own.variants[0].id, "picked"]);
        expect(rows(document, "b", "color")).toEqual(["#333333"]);
        expect(rows(document, "b", "color", 1)).toEqual(["#222222"]);
    });

    it("reaches an element that has no appearance through its props", () => {
        const { document, service } = mount([button("a", {}), element("b", { label: "Old" })]);
        const current = structuredClone(model(document, "a"));
        current.variants[0].propertyGroups.find(group => group.key === "borderRadius")!.rows[0].value = 12;
        service.updateElementProps("a", { appearance: current });

        expect(document.elements.b.props).toEqual({ label: "Old", borderRadius: 12 });
    });

    it("sends a slider's edit without the rest of its props, or the ids of its parts", () => {
        const { document, service } = mount([
            element("a", { min: 0, max: 10 }, { type: "nl.slider", childrenIds: ["track-a"] }),
            element("b", { min: 5, max: 90, trackElementId: "track-b" }, { type: "nl.slider", childrenIds: ["track-b"] }),
            element("track-a", {}, { parentId: "a" }),
            element("track-b", {}, { parentId: "b" }),
        ]);
        service.updateElementProps("a", patchSliderProps(document.elements.a, { max: 50 }));
        service.updateElementProps("a", patchSliderProps(document.elements.a, { trackElementId: "track-a" }));

        expect(document.elements.a.props).toEqual({ min: 0, max: 50, trackElementId: "track-a" });
        expect(document.elements.b.props).toEqual({ min: 5, max: 50, trackElementId: "track-b" });
    });

    it("changes one part of an animation or of the way a focus moves", () => {
        const { document, service } = mount([
            element("a", {}, { navigation: { focusable: "always", neighbors: { up: "x" } } }),
            element("b", {}, { navigation: { focusable: "never", neighbors: { down: "y" } } }),
        ]);
        service.updateElementNavigation("a", { focusable: "always", neighbors: { up: "z" } });
        expect(document.elements.b.navigation).toEqual({ focusable: "never", neighbors: { down: "y", up: "z" } });
    });

    it("writes to one element when asked about one that is not the first", () => {
        const { document, service } = mount([button("a", {}), button("b", {})]);
        service.updateElementProps("b", { label: "Only b" });
        expect(document.elements.a.props!.label).toBe(defaultButtonWidgetProps.label);
    });
});

describe("choosing the value the first element already has", () => {
    const two = () => mount([
        button("a", { fontSize: 20, color: "#111111", label: "Start" }),
        button("b", { fontSize: 30, color: "#222222", label: "Load" }),
    ]);

    it("gives it to the others, in the prop and in the row it is painted from", () => {
        const { document, service, touch } = two();
        touch.set({ kind: "value", read: element => element.props!.fontSize });
        service.updateElementProps("a", patchButtonAuthoringProps(document.elements.a, { fontSize: 20 }));

        expect(document.elements.b.props).toMatchObject({ fontSize: 20, color: "#222222", label: "Load" });
        expect(rows(document, "b", "fontSize")).toEqual([20]);
        expect(rows(document, "b", "color")).toEqual(["#222222"]);
        expect(rows(document, "a", "fontSize")).toEqual([20]);
    });

    it("changes nothing on the others when no field said they differ", () => {
        const { document, service } = two();
        const before = structuredClone(document.elements.b);
        service.updateElementProps("a", patchButtonAuthoringProps(document.elements.a, { fontSize: 20 }));
        expect(document.elements.b).toEqual(before);
    });

    it("gives a row of the appearance to the others, and leaves the rest of theirs", () => {
        const { document, service, touch } = two();
        const own = model(document, "a");
        touch.set({ kind: "rows", variantId: own.defaultVariantId, keys: ["color"], state: null });
        service.updateElementProps("a", { appearance: structuredClone(own) });

        expect(rows(document, "a", "color")).toEqual(["#111111"]);
        expect(rows(document, "b", "color")).toEqual(["#111111"]);
        expect(rows(document, "b", "fontSize")).toEqual([30]);
    });

    it("gives the row of one state to the others and leaves their default", () => {
        const { document, service, touch } = two();
        const hover = (id: string, value: string) => {
            const own = structuredClone(model(document, id));
            own.variants[0] = updateRowValueForModuleEditOrEnsure(own.variants[0], ["color"], "color", "hovered", value);
            document.elements[id] = { ...document.elements[id], props: { ...document.elements[id].props, appearance: own } };
        };
        hover("a", "#aaaaaa");
        hover("b", "#bbbbbb");
        const own = model(document, "a");
        touch.set({ kind: "rows", variantId: own.defaultVariantId, keys: ["color"], state: "hovered" });
        service.updateElementProps("a", { appearance: structuredClone(own) });

        expect(rows(document, "b", "color")).toEqual(["#222222", "#aaaaaa"]);
    });

    it("is about that one write: a later one carries what it moved", async () => {
        const { document, service, touch } = two();
        touch.set({ kind: "value", read: element => element.props!.fontSize });
        await Promise.resolve();
        service.updateElementProps("a", patchButtonAuthoringProps(document.elements.a, { color: "#333333" }));
        expect(document.elements.b.props).toMatchObject({ fontSize: 30, color: "#333333" });
    });
});
