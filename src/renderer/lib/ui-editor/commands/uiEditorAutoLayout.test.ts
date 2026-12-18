import { describe, expect, it, vi } from "vitest";
import {
    UI_DOCUMENT_SCHEMA_VERSION,
    type UIDocument,
    type UILayout,
    type UIElement,
} from "@shared/types/ui-editor/document";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import { Services } from "@/lib/workspace/services/services";
import { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { UIEditorHistoryService } from "@/lib/workspace/services/ui-editor/UIEditorHistoryService";
import type { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { SelectionState } from "@/lib/workspace/services/ui/UIStore";
import {
    canAutoLayoutSelection,
    uiEditorAutoLayoutSelection,
} from "./uiEditorAutoLayout";

type Box = Pick<UILayout, "x" | "y" | "width" | "height">;

function element(
    id: string,
    type: string,
    parentId: string | null,
    layout: Box,
    options: {
        childrenIds?: string[];
        props?: Record<string, unknown>;
        extra?: Record<string, unknown>;
    } = {},
): UIElement {
    return {
        id,
        type,
        name: id,
        parentId,
        childrenIds: options.childrenIds ?? [],
        layout: { ...layout, opacity: 1, visible: true },
        ...(options.props ? { props: options.props } : {}),
        ...(options.extra ? { extra: options.extra } : {}),
    };
}

function makeDocument(): UIDocument {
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
        elements: {
            root: element("root", "nl.root", null, { x: 0, y: 0, width: 800, height: 600 }, {
                childrenIds: [
                    "freePanel",
                    "stackPanel",
                    "scrollPanel",
                    "label",
                    "rowA",
                    "rowB",
                    "colA",
                    "colB",
                    "flowPanel",
                    "linked",
                    "slider",
                ],
            }),
            freePanel: element("freePanel", "nl.container", "root", { x: 20, y: 30, width: 300, height: 200 }, {
                childrenIds: ["freeChild"],
                props: {
                    layoutKind: "free",
                    stackDirection: "horizontal",
                    stackGap: 40,
                    stackPaddingTop: 12,
                    stackPaddingBottom: 4,
                    stackAlignItems: "center",
                    clipContent: false,
                    backgroundColor: "#123456",
                },
            }),
            freeChild: element("freeChild", "nl.text", "freePanel", { x: 15, y: 25, width: 100, height: 30 }),
            stackPanel: element("stackPanel", "nl.container", "root", { x: 360, y: 30, width: 140, height: 90 }, {
                childrenIds: ["stackChild"],
                props: { layoutKind: "stack", stackDirection: "horizontal", stackGap: 10 },
            }),
            stackChild: element("stackChild", "nl.text", "stackPanel", { x: 0, y: 0, width: 60, height: 30 }),
            scrollPanel: element("scrollPanel", "nl.container", "root", { x: 520, y: 30, width: 140, height: 90 }, {
                childrenIds: ["scrollChild"],
                props: { layoutKind: "scroll", stackDirection: "vertical", stackGap: 6 },
            }),
            scrollChild: element("scrollChild", "nl.text", "scrollPanel", { x: 0, y: 0, width: 60, height: 30 }),
            label: element("label", "nl.text", "root", { x: 40, y: 50, width: 180, height: 32 }),
            rowA: element("rowA", "nl.text", "root", { x: 10, y: 10, width: 100, height: 40 }),
            rowB: element("rowB", "nl.text", "root", { x: 130, y: 10, width: 100, height: 40 }),
            colA: element("colA", "nl.text", "root", { x: 10, y: 10, width: 100, height: 40 }),
            colB: element("colB", "nl.text", "root", { x: 10, y: 70, width: 100, height: 40 }),
            flowPanel: element("flowPanel", "nl.container", "root", { x: 20, y: 300, width: 400, height: 80 }, {
                childrenIds: ["flowA", "flowB", "flowC"],
                props: {
                    layoutKind: "stack",
                    stackDirection: "horizontal",
                    stackGap: 12,
                    stackAlignItems: "center",
                    stackJustifyContent: "start",
                    stackWrap: false,
                },
            }),
            flowA: element("flowA", "nl.text", "flowPanel", { x: 0, y: 0, width: 80, height: 24 }),
            flowB: element("flowB", "nl.text", "flowPanel", { x: 0, y: 0, width: 90, height: 24 }),
            flowC: element("flowC", "nl.text", "flowPanel", { x: 0, y: 0, width: 70, height: 24 }),
            linked: element("linked", "nl.container", "root", { x: 500, y: 300, width: 120, height: 60 }, {
                props: { layoutKind: "free" },
                extra: { componentLink: { componentId: "card", linked: true } },
            }),
            slider: element("slider", "nl.slider", "root", { x: 20, y: 420, width: 300, height: 40 }, {
                childrenIds: ["track"],
                props: { trackElementId: "track" },
            }),
            track: element("track", "nl.container", "slider", { x: 0, y: 18, width: 300, height: 4 }, {
                props: { layoutKind: "free" },
                extra: { sliderSlot: "track" },
            }),
        },
    };
}

function selection(ids: string[], primaryId = ids[ids.length - 1]): UIElementSelection {
    return {
        editor: "ui",
        surfaceId: "surface",
        elementIds: ids,
        primaryId,
    };
}

function services(initial: UIDocument) {
    const document = new UIDocumentService();
    const editorHistory = new UIEditorHistoryService();
    const history = new HistoryService();
    const graphDocument = {
        blueprintDocument: { schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION, blueprints: {}, ownerRecords: {} },
    };
    let nextGroupId = 0;
    const context = {
        project: {} as never,
        services: {
            get(id: Services) {
                switch (id) {
                    case Services.UIDocument:
                        return document;
                    case Services.UIEditorHistory:
                        return editorHistory;
                    case Services.History:
                        return history;
                    case Services.UIGraph:
                        return {
                            getDocument: () => graphDocument,
                            applyGraphMutation: (mutate: (doc: typeof graphDocument) => void) => mutate(graphDocument),
                        };
                    case Services.UIBlueprintLifecycle:
                        return { syncFromUidoc: () => undefined };
                    case Services.Uuid:
                        return { generate: () => `auto-group-${++nextGroupId}` };
                    default:
                        throw new Error(`Unexpected service ${id}`);
                }
            },
        } as never,
        commandLineRun: false,
    };
    document.setContext(context);
    editorHistory.setContext(context);
    history.setContext(context);
    (document as unknown as { document: UIDocument }).document = initial;

    const setUIElementSelection = vi.fn();
    const stateService = { setUIElementSelection } as unknown as UIEditorStateService;
    return { document, editorHistory, stateService, setUIElementSelection };
}

function newGroupId(document: UIDocumentService, previousIds: readonly string[]): string {
    const known = new Set(previousIds);
    const group = Object.keys(document.getDocument().elements).find(id => !known.has(id));
    if (!group) {
        throw new Error("Expected the command to create a group");
    }
    return group;
}

describe("uiEditorAutoLayoutSelection", () => {
    it("converts a free container to a vertical stack in place, preserving its other props", () => {
        const doc = makeDocument();
        const { document, editorHistory, stateService, setUIElementSelection } = services(doc);
        const sel = selection(["freePanel"]);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(canAutoLayoutSelection(document.getDocument(), "surface", sel)).toBe(true);
        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", sel)).toBe(true);

        const panel = document.getDocument().elements.freePanel;
        expect(panel.props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: 8,
            stackPaddingTop: 12,
            stackPaddingBottom: 4,
            stackAlignItems: "center",
            clipContent: false,
            backgroundColor: "#123456",
        });
        expect(panel.layout).toMatchObject({ x: 20, y: 30, width: 300, height: 200 });
        expect(panel.layout.widthSizing).toBeUndefined();
        expect(panel.layout.heightSizing).toBeUndefined();
        expect(document.getDocument().elements.freeChild.layout).toMatchObject({ x: 0, y: 0 });
        expect(Object.keys(document.getDocument().elements).sort()).toEqual([...beforeElements].sort());
        expect(setUIElementSelection).not.toHaveBeenCalled();

        expect(editorHistory.undo("surface")).toBe(true);
        const restored = document.getDocument().elements;
        expect(restored.freePanel.props).toMatchObject({
            layoutKind: "free",
            stackDirection: "horizontal",
            stackGap: 40,
        });
        expect(restored.freeChild.layout).toMatchObject({ x: 15, y: 25 });
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it.each(["stackPanel", "scrollPanel"])("leaves an existing %s container alone", elementId => {
        const doc = makeDocument();
        const { document, editorHistory, stateService } = services(doc);
        const sel = selection([elementId]);

        expect(canAutoLayoutSelection(document.getDocument(), "surface", sel)).toBe(false);
        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", sel)).toBe(false);
        expect(document.getDocument().elements[elementId].props?.layoutKind).toBe(
            elementId === "stackPanel" ? "stack" : "scroll",
        );
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it("wraps a single non-container in a hugging stack and selects the new container", () => {
        const doc = makeDocument();
        const { document, editorHistory, stateService, setUIElementSelection } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);
        const sel = selection(["label"]);

        expect(canAutoLayoutSelection(document.getDocument(), "surface", sel)).toBe(true);
        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", sel)).toBe(true);

        const groupId = newGroupId(document, beforeElements);
        const group = document.getDocument().elements[groupId];
        expect(group.type).toBe("nl.container");
        expect(group.parentId).toBe("root");
        expect(group.childrenIds).toEqual(["label"]);
        expect(group.layout).toMatchObject({
            x: 40,
            y: 50,
            width: 180,
            height: 32,
            widthSizing: "hug",
            heightSizing: "hug",
        });
        expect(group.props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: 8,
        });
        expect(document.getDocument().elements.label.parentId).toBe(groupId);
        expect(document.getDocument().elements.label.layout).toMatchObject({ x: 0, y: 0 });
        expect(setUIElementSelection).toHaveBeenCalledWith({
            editor: "ui",
            surfaceId: "surface",
            elementIds: [groupId],
            primaryId: groupId,
        });

        expect(editorHistory.undo("surface")).toBe(true);
        expect(document.getDocument().elements[groupId]).toBeUndefined();
        expect(document.getDocument().elements.label.parentId).toBe("root");
        expect(document.getDocument().elements.label.layout).toMatchObject({ x: 40, y: 50 });
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it("infers a horizontal row from side-by-side boxes in a free parent", () => {
        const doc = makeDocument();
        const { document, stateService } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", selection(["rowA", "rowB"]))).toBe(true);
        const groupId = newGroupId(document, beforeElements);
        expect(document.getDocument().elements[groupId].props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "horizontal",
            stackGap: 8,
        });
        expect(document.getDocument().elements[groupId].layout).toMatchObject({
            widthSizing: "hug",
            heightSizing: "hug",
        });
    });

    it("infers a vertical column from stacked boxes in a free parent", () => {
        const doc = makeDocument();
        const { document, stateService } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", selection(["colA", "colB"]))).toBe(true);
        const groupId = newGroupId(document, beforeElements);
        expect(document.getDocument().elements[groupId].props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: 8,
        });
    });

    it("keeps the stack inherited from a flow parent while still hugging content", () => {
        const doc = makeDocument();
        const { document, editorHistory, stateService } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", selection(["flowA", "flowB"]))).toBe(
            true,
        );
        const groupId = newGroupId(document, beforeElements);
        const group = document.getDocument().elements[groupId];
        expect(document.getDocument().elements.flowPanel.childrenIds).toContain(groupId);
        expect(group.childrenIds).toEqual(["flowA", "flowB"]);
        expect(group.props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "horizontal",
            stackGap: 12,
            stackAlignItems: "center",
        });
        expect(group.layout).toMatchObject({ widthSizing: "hug", heightSizing: "hug" });

        expect(editorHistory.undo("surface")).toBe(true);
        expect(document.getDocument().elements.flowPanel.childrenIds).toEqual(["flowA", "flowB", "flowC"]);
        expect(document.getDocument().elements[groupId]).toBeUndefined();
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it("wraps absolute children of an auto layout parent in an absolute hugging stack", () => {
        const doc = makeDocument();
        doc.elements.flowPanel!.childrenIds = ["flowA", "absA", "absB"];
        doc.elements.absA = {
            ...doc.elements.flowA!,
            id: "absA",
            name: "absA",
            parentId: "flowPanel",
            layout: { x: 10, y: 10, width: 100, height: 40, positioning: "absolute" },
        };
        doc.elements.absB = {
            ...doc.elements.flowA!,
            id: "absB",
            name: "absB",
            parentId: "flowPanel",
            layout: { x: 10, y: 70, width: 100, height: 40, positioning: "absolute" },
        };
        const { document, editorHistory, stateService } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", selection(["absA", "absB"]))).toBe(true);
        const groupId = newGroupId(document, beforeElements);
        const group = document.getDocument().elements[groupId];
        expect(group.layout).toMatchObject({
            x: 10,
            y: 10,
            width: 100,
            height: 100,
            positioning: "absolute",
            widthSizing: "hug",
            heightSizing: "hug",
        });
        expect(group.props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: 8,
        });
        expect(document.getDocument().elements.absA.layout).toMatchObject({
            x: 0,
            y: 0,
            positioning: "auto",
        });
        expect(document.getDocument().elements.absB.layout).toMatchObject({
            x: 0,
            y: 0,
            positioning: "auto",
        });

        expect(editorHistory.undo("surface")).toBe(true);
        expect(document.getDocument().elements.flowPanel!.childrenIds).toEqual(["flowA", "absA", "absB"]);
        expect(document.getDocument().elements.absA.layout).toMatchObject({
            x: 10,
            y: 10,
            positioning: "absolute",
        });
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it("wraps a linked free container without mutating the linked instance's props", () => {
        const doc = makeDocument();
        const { document, stateService } = services(doc);
        const beforeElements = Object.keys(document.getDocument().elements);

        expect(canAutoLayoutSelection(document.getDocument(), "surface", selection(["linked"]))).toBe(true);
        expect(uiEditorAutoLayoutSelection(document, stateService, "surface", selection(["linked"]))).toBe(true);

        const groupId = newGroupId(document, beforeElements);
        expect(document.getDocument().elements[groupId].childrenIds).toEqual(["linked"]);
        expect(document.getDocument().elements.linked.props).toMatchObject({ layoutKind: "free" });
        expect(document.getDocument().elements[groupId].props).toMatchObject({
            layoutKind: "stack",
            stackDirection: "vertical",
            stackGap: 8,
        });
    });

    it("refuses surface roots, structural widget parts and ungroupable selections", () => {
        const doc = makeDocument();
        const { document, editorHistory, stateService } = services(doc);

        for (const sel of [
            selection(["root"]),
            selection(["track"]),
            null,
            { ...selection(["label"]), surfaceId: "other-surface" },
            selection(["freeChild", "label"]),
        ]) {
            expect(canAutoLayoutSelection(document.getDocument(), "surface", sel)).toBe(false);
            expect(uiEditorAutoLayoutSelection(document, stateService, "surface", sel)).toBe(false);
        }
        expect(editorHistory.canUndo("surface")).toBe(false);
    });

    it("refuses the component editor's root frame", () => {
        const doc = makeDocument();
        doc.surfaces.push({
            id: "component-editor:card",
            name: "Card",
            host: "app",
            kind: "appSurface",
            designSize: { width: 200, height: 100 },
            rootElementId: "component-editor-root:card",
        });
        doc.elements["component-editor-root:card"] = element(
            "component-editor-root:card",
            "nl.root",
            null,
            { x: 0, y: 0, width: 200, height: 100 },
            { childrenIds: ["frame"] },
        );
        doc.elements.frame = element(
            "frame",
            "nl.container",
            "component-editor-root:card",
            { x: 0, y: 0, width: 200, height: 100 },
            { props: { layoutKind: "free" } },
        );
        const { document, stateService } = services(doc);
        const frameSelection: UIElementSelection = {
            editor: "ui",
            surfaceId: "component-editor:card",
            elementIds: ["frame"],
            primaryId: "frame",
        };

        expect(canAutoLayoutSelection(document.getDocument(), "component-editor:card", frameSelection)).toBe(false);
        expect(
            uiEditorAutoLayoutSelection(document, stateService, "component-editor:card", frameSelection),
        ).toBe(false);
        expect(document.getDocument().elements.frame.props).toMatchObject({ layoutKind: "free" });
    });

    it("accepts the store's element selection state through isUIElementSelection", () => {
        const doc = makeDocument();
        const elementState: SelectionState = { type: "element", data: selection(["label"]) };
        const sceneState: SelectionState = { type: "scene", data: "surface" };

        expect(canAutoLayoutSelection(doc, "surface", elementState)).toBe(true);
        expect(canAutoLayoutSelection(doc, "surface", sceneState)).toBe(false);
    });
});
