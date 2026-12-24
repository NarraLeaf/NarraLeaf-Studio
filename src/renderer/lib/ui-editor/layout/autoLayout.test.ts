import { describe, expect, it } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, isUIElementFlowLayoutChild, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import { defaultContainerWidgetProps } from "@shared/types/ui-editor/container";
import {
    canFillAutoLayoutAxis,
    getAutoLayoutParentContext,
    getAutoLayoutSizingSelection,
    getAvailableAutoLayoutSizings,
    getEffectiveElementSizing,
    hasDynamicAutoLayoutSizing,
    isAutoLayoutFlowChild,
    normalizeUILayoutPositioning,
    normalizeUILayoutSizing,
    resolveAutoLayoutNodeSizing,
    supportsContentHug,
} from "./autoLayout";
import { COMPONENT_EDITOR_VIRTUAL_ROOT_PREFIX } from "@/lib/ui-editor/componentEditorRoot";

function element(overrides: Partial<UIElement> & Pick<UIElement, "id" | "type">): UIElement {
    return {
        parentId: null,
        childrenIds: [],
        layout: { x: 0, y: 0, width: 100, height: 40 },
        ...overrides,
    };
}

function createDocument(): UIDocument {
    const root = element({ id: "root", type: "nl.root", layout: { x: 0, y: 0, width: 640, height: 480 } });
    const parent = element({
        id: "parent",
        type: "nl.container",
        parentId: "root",
        childrenIds: ["flowChild", "absoluteChild", "hugChild"],
        layout: { x: 0, y: 0, width: 300, height: 200 },
        props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackDirection: "horizontal" },
    });
    const flowChild = element({ id: "flowChild", type: "nl.image", parentId: "parent" });
    const absoluteChild = element({
        id: "absoluteChild",
        type: "nl.image",
        parentId: "parent",
        layout: { x: 20, y: 30, width: 100, height: 40, positioning: "absolute" },
    });
    const hugChild = element({
        id: "hugChild",
        type: "nl.text",
        parentId: "parent",
        layout: { x: 0, y: 0, width: 100, height: 40, widthSizing: "hug", heightSizing: "hug" },
    });
    const hugParent = element({
        id: "hugParent",
        type: "nl.container",
        parentId: "root",
        childrenIds: ["imageInHugParent"],
        layout: { x: 0, y: 0, width: 300, height: 200, widthSizing: "hug", heightSizing: "hug" },
        props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackDirection: "vertical" },
    });
    const imageInHugParent = element({
        id: "imageInHugParent",
        type: "nl.image",
        parentId: "hugParent",
        layout: { x: 0, y: 0, width: 80, height: 30, widthSizing: "fill", heightSizing: "fill" },
    });
    root.childrenIds = ["parent", "hugParent"];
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
                designSize: { width: 640, height: 480 },
                rootElementId: "root",
            },
        ],
        elements: {
            root,
            parent,
            flowChild,
            absoluteChild,
            hugChild,
            hugParent,
            imageInHugParent,
        },
    };
}

describe("auto layout sizing rules", () => {
    it("normalizes missing or unknown sizing and positioning values", () => {
        expect(normalizeUILayoutSizing(undefined)).toBe("fixed");
        expect(normalizeUILayoutSizing("hug")).toBe("hug");
        expect(normalizeUILayoutSizing("fill")).toBe("fill");
        expect(normalizeUILayoutSizing("stretch")).toBe("fixed");
        expect(normalizeUILayoutPositioning(undefined)).toBe("auto");
        expect(normalizeUILayoutPositioning("absolute")).toBe("absolute");
        expect(normalizeUILayoutPositioning("fixed")).toBe("auto");
    });

    it("finds a direct auto layout parent and leaves free containers out", () => {
        const document = createDocument();

        expect(getAutoLayoutParentContext(document, document.elements.flowChild!)?.parent.id).toBe("parent");
        expect(getAutoLayoutParentContext(document, document.elements.root!)).toBeNull();
        document.elements.parent!.props = { ...document.elements.parent!.props, layoutKind: "free" };
        expect(getAutoLayoutParentContext(document, document.elements.flowChild!)).toBeNull();
    });

    it("treats an absolute child as positioned outside its parent's flow", () => {
        const document = createDocument();
        const parentContext = getAutoLayoutParentContext(document, document.elements.absoluteChild!);

        expect(parentContext?.parent.id).toBe("parent");
        expect(isAutoLayoutFlowChild(document.elements.absoluteChild!, parentContext)).toBe(false);
        expect(isUIElementFlowLayoutChild(document, document.elements.absoluteChild!)).toBe(false);
        expect(isUIElementFlowLayoutChild(document, document.elements.flowChild!)).toBe(true);
    });

    it("offers Hug only where content can measure itself", () => {
        const document = createDocument();
        const linkedInstance = element({
            id: "linked",
            type: "nl.button",
            parentId: "parent",
            extra: { componentLink: { componentId: "card", linked: true } },
        });
        const componentRoot = element({
            id: "component-root",
            type: "nl.container",
            parentId: `${COMPONENT_EDITOR_VIRTUAL_ROOT_PREFIX}card`,
            props: { ...defaultContainerWidgetProps, layoutKind: "stack" },
        });

        expect(supportsContentHug(document.elements.parent!)).toBe(true);
        expect(supportsContentHug(document.elements.hugChild!)).toBe(true);
        expect(supportsContentHug(element({ id: "button", type: "nl.button" }))).toBe(true);
        expect(supportsContentHug(linkedInstance)).toBe(false);
        expect(supportsContentHug(componentRoot)).toBe(false);
        expect(supportsContentHug(element({ id: "free", type: "nl.container", props: { layoutKind: "free" } }))).toBe(false);
        expect(supportsContentHug(document.elements.flowChild!)).toBe(false);
        expect(getAvailableAutoLayoutSizings(document, document.elements.hugChild!, "width")).toEqual([
            "fixed",
            "hug",
            "fill",
        ]);
        expect(getAvailableAutoLayoutSizings(document, document.elements.flowChild!, "width")).toEqual([
            "fixed",
            "fill",
        ]);
    });

    it("withholds Fill when the parent axis hugs its content or the child is absolute", () => {
        const document = createDocument();

        expect(canFillAutoLayoutAxis(document, document.elements.flowChild!, "width")).toBe(true);
        expect(canFillAutoLayoutAxis(document, document.elements.imageInHugParent!, "width")).toBe(false);
        expect(canFillAutoLayoutAxis(document, document.elements.absoluteChild!, "width")).toBe(false);
        expect(getEffectiveElementSizing(document, document.elements.imageInHugParent!, "width")).toBe("fixed");
    });

    it("offers Fill across a scroll viewport but not along its content-sized scroll axis", () => {
        const document = createDocument();
        const parent = document.elements.parent!;
        parent.props = {
            ...parent.props,
            layoutKind: "scroll",
            stackDirection: "horizontal",
            scrollAxis: "y",
        };
        // A stored Hug is invalid on a scroll container's fixed viewport and must not disable Fill.
        parent.layout = { ...parent.layout, widthSizing: "hug" };

        expect(canFillAutoLayoutAxis(document, document.elements.flowChild!, "width")).toBe(true);
        expect(canFillAutoLayoutAxis(document, document.elements.flowChild!, "height")).toBe(false);
        expect(getAvailableAutoLayoutSizings(document, document.elements.flowChild!, "width")).toEqual([
            "fixed",
            "fill",
        ]);
        expect(getAvailableAutoLayoutSizings(document, document.elements.flowChild!, "height")).toEqual([
            "fixed",
        ]);
    });

    it("intersects sizing options and reports a mixed mode for a multi-selection", () => {
        const document = createDocument();

        const selection = getAutoLayoutSizingSelection(
            document,
            [document.elements.hugChild!, document.elements.flowChild!],
            "width",
        );
        expect(selection.options).toEqual(["fixed", "fill"]);
        expect(selection.value).toBe("mixed");
    });

    it("resolves fill on the main and cross axes according to the parent direction", () => {
        const document = createDocument();
        const horizontal = resolveAutoLayoutNodeSizing({
            document,
            element: {
                ...document.elements.flowChild!,
                layout: { ...document.elements.flowChild!.layout, widthSizing: "fill", heightSizing: "fill" },
            },
            isRoot: false,
            isFlow: true,
            parentContext: getAutoLayoutParentContext(document, document.elements.flowChild!),
        });
        expect(horizontal).toMatchObject({
            width: "auto",
            height: "auto",
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: "0px",
            alignSelf: "stretch",
        });

        const verticalChild = {
            ...document.elements.flowChild!,
            layout: { ...document.elements.flowChild!.layout, widthSizing: "fixed" as const, heightSizing: "fill" as const },
        };
        const vertical = resolveAutoLayoutNodeSizing({
            document,
            element: verticalChild,
            isRoot: false,
            isFlow: true,
            parentContext: {
                parent: element({
                    id: "verticalParent",
                    type: "nl.container",
                    props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackDirection: "vertical" },
                }),
                layoutKind: "stack",
                direction: "vertical",
                widthSizing: "fixed",
                heightSizing: "fixed",
            },
        });
        expect(vertical).toMatchObject({
            width: 100,
            height: "auto",
            flexGrow: 1,
            flexBasis: "0px",
            alignSelf: "auto",
        });
    });

    it("renders Hug on a stack frame in a free parent and ignores Fill when it is invalid", () => {
        const document = createDocument();
        const freeParent = element({
            id: "freeParent",
            type: "nl.container",
            props: { ...defaultContainerWidgetProps, layoutKind: "free" },
        });
        const hugStack = element({
            id: "hugStack",
            type: "nl.container",
            parentId: freeParent.id,
            layout: { x: 10, y: 20, width: 200, height: 100, widthSizing: "hug", heightSizing: "hug" },
            props: { ...defaultContainerWidgetProps, layoutKind: "stack" },
        });
        document.elements.freeParent = freeParent;
        document.elements.hugStack = hugStack;

        expect(resolveAutoLayoutNodeSizing({
            document,
            element: hugStack,
            isRoot: false,
            isFlow: false,
            parentContext: null,
        })).toMatchObject({ width: "fit-content", height: "fit-content", minWidth: 1, minHeight: 1 });

        expect(resolveAutoLayoutNodeSizing({
            document,
            element: { ...hugStack, layout: { ...hugStack.layout, widthSizing: "fill", heightSizing: "fill" } },
            isRoot: false,
            isFlow: false,
            parentContext: null,
        })).toMatchObject({ width: 200, height: 100 });
    });

    it("leaves the page root untouched and detects dynamic size axes", () => {
        const document = createDocument();
        expect(resolveAutoLayoutNodeSizing({
            document,
            element: document.elements.root!,
            isRoot: true,
            isFlow: false,
            parentContext: null,
        })).toEqual({});
        expect(hasDynamicAutoLayoutSizing({ x: 0, y: 0, width: 1, height: 1, widthSizing: "hug" })).toBe(true);
        expect(hasDynamicAutoLayoutSizing({ x: 0, y: 0, width: 1, height: 1, widthSizing: "fixed" })).toBe(false);
    });
});
