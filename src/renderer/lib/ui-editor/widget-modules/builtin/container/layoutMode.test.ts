// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement, type UILayout } from "@shared/types/ui-editor/document";
import { defaultContainerWidgetProps } from "@shared/types/ui-editor/container";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { switchContainerLayoutKind } from "./layoutMode";

afterEach(() => {
    document.body.innerHTML = "";
});

function createService(container: UIElement, child: UIElement, root: UIElement) {
    const document: UIDocument = {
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
        elements: { root, container, child },
    };
    const updateElementProps = vi.fn((id: string, patch: Record<string, unknown>) => {
        const live = document.elements[id]!;
        live.props = { ...live.props, ...patch };
    });
    const updateElementLayout = vi.fn((id: string, patch: Partial<UILayout>) => {
        const live = document.elements[id]!;
        live.layout = { ...live.layout, ...patch };
    });
    const updateElementLayouts = vi.fn((patches: Record<string, Partial<UILayout>>) => {
        for (const [id, patch] of Object.entries(patches)) updateElementLayout(id, patch);
    });
    const runSurfaceHistoryTransaction = vi.fn((_surfaceId: string, action: () => void) => action());
    const service = {
        getDocument: () => document,
        updateElementProps,
        updateElementLayout,
        updateElementLayouts,
        runSurfaceHistoryTransaction,
    } as unknown as UIDocumentService;
    return { document, service, updateElementProps, updateElementLayout, updateElementLayouts, runSurfaceHistoryTransaction };
}

function setup() {
    const root: UIElement = {
        id: "root",
        type: "nl.root",
        parentId: null,
        childrenIds: ["container"],
        layout: { x: 0, y: 0, width: 640, height: 480 },
    };
    const container: UIElement = {
        id: "container",
        type: "nl.container",
        parentId: "root",
        childrenIds: ["child"],
        layout: { x: 0, y: 0, width: 200, height: 100 },
        props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackDirection: "vertical" },
    };
    const child: UIElement = {
        id: "child",
        type: "nl.image",
        parentId: "container",
        childrenIds: [],
        layout: { x: 0, y: 0, width: 80, height: 30, widthSizing: "fill", heightSizing: "fill" },
    };
    return { root, container, child, ...createService(container, child, root) };
}

function mountSurfaceParentChild(options: {
    parentWidth: number;
    parentHeight: number;
    childWidth: number;
    childHeight: number;
    childLeft: number;
    childTop: number;
    scrollTop?: number;
}) {
    const shell = document.createElement("div");
    shell.dataset.uiSurfaceId = "surface";
    const parentNode = document.createElement("div");
    const viewport = document.createElement("div");
    const childNode = document.createElement("div");
    parentNode.dataset.uiElementId = "container";
    childNode.dataset.uiElementId = "child";
    Object.defineProperty(parentNode, "offsetWidth", { configurable: true, value: options.parentWidth });
    Object.defineProperty(parentNode, "offsetHeight", { configurable: true, value: options.parentHeight });
    Object.defineProperty(childNode, "offsetWidth", { configurable: true, value: options.childWidth });
    Object.defineProperty(childNode, "offsetHeight", { configurable: true, value: options.childHeight });
    Object.defineProperty(childNode, "offsetLeft", { configurable: true, value: options.childLeft });
    Object.defineProperty(childNode, "offsetTop", { configurable: true, value: options.childTop });
    Object.defineProperty(viewport, "offsetLeft", { configurable: true, value: 0 });
    Object.defineProperty(viewport, "offsetTop", { configurable: true, value: 0 });
    Object.defineProperty(childNode, "offsetParent", { configurable: true, value: viewport });
    Object.defineProperty(viewport, "offsetParent", { configurable: true, value: parentNode });
    Object.defineProperty(viewport, "scrollTop", { configurable: true, value: options.scrollTop ?? 0 });
    viewport.append(childNode);
    parentNode.append(viewport);
    shell.append(parentNode);
    document.body.append(shell);
    return { parentNode, childNode };
}

describe("switchContainerLayoutKind", () => {
    it("turns auto layout off while keeping the child's drawn position and freezing Fill axes", () => {
        const { service, container, child } = setup();
        mountSurfaceParentChild({
            parentWidth: 200,
            parentHeight: 100,
            childWidth: 80,
            childHeight: 30,
            childLeft: 24,
            childTop: 40,
            scrollTop: 16,
        });

        switchContainerLayoutKind(service, container, "free", "surface");

        expect(container.props).toMatchObject({ layoutKind: "free" });
        expect(child.layout).toMatchObject({
            x: 24,
            y: 24,
            width: 80,
            height: 30,
            widthSizing: "fixed",
            heightSizing: "fixed",
        });
    });

    it("uses one history step when leaving auto layout", () => {
        const { service, container, runSurfaceHistoryTransaction } = setup();
        mountSurfaceParentChild({
            parentWidth: 200,
            parentHeight: 100,
            childWidth: 80,
            childHeight: 30,
            childLeft: 0,
            childTop: 0,
        });
        switchContainerLayoutKind(service, container, "free", "surface");
        expect(runSurfaceHistoryTransaction).toHaveBeenCalledTimes(1);
        expect(container.props).toMatchObject({ layoutKind: "free" });
    });

    it("switches back to stack without touching child positions", () => {
        const { service, container, child } = setup();
        container.props = { ...container.props, layoutKind: "free" };
        child.layout = { x: 24, y: 24, width: 80, height: 30 };

        switchContainerLayoutKind(service, container, "stack", "surface");

        expect(container.props).toMatchObject({ layoutKind: "stack" });
        expect(child.layout).toMatchObject({ x: 24, y: 24 });
    });

    it("leaves the container in auto layout when a child cannot be measured", () => {
        const { service, container, runSurfaceHistoryTransaction } = setup();

        switchContainerLayoutKind(service, container, "free", "surface");

        expect(container.props).toMatchObject({ layoutKind: "stack" });
        expect(runSurfaceHistoryTransaction).not.toHaveBeenCalled();
    });

    it("freezes only the scroll axis when a stack becomes a scroll view, regardless of flex direction", () => {
        const { service, container, child, runSurfaceHistoryTransaction } = setup();
        container.props = {
            ...container.props,
            layoutKind: "stack",
            stackDirection: "horizontal",
            scrollAxis: "y",
        };
        child.layout = {
            x: 0,
            y: 0,
            width: 80,
            height: 30,
            widthSizing: "fill",
            heightSizing: "fill",
        };
        mountSurfaceParentChild({
            parentWidth: 200,
            parentHeight: 100,
            childWidth: 120,
            childHeight: 30,
            childLeft: 12,
            childTop: 8,
        });

        switchContainerLayoutKind(service, container, "scroll", "surface");

        expect(runSurfaceHistoryTransaction).toHaveBeenCalledTimes(1);
        expect(container.props).toMatchObject({ layoutKind: "scroll", stackDirection: "horizontal" });
        expect(child.layout).toMatchObject({
            width: 80,
            height: 30,
            widthSizing: "fill",
            heightSizing: "fixed",
        });
    });
});
