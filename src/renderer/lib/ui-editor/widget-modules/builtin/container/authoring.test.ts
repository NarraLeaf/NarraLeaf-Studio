// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomFieldDefinition, FieldDefinition } from "@/apps/workspace/modules/properties/framework/types";
import { i18nStore, translate } from "@/lib/i18n";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement, type UILayout } from "@shared/types/ui-editor/document";
import { defaultContainerWidgetProps } from "@shared/types/ui-editor/container";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { createContainerDockerBarItems } from "./dockerBar";
import { createContainerInspector } from "./inspector";
import { ContainerAutoLayoutPanel } from "./ContainerAutoLayoutPanel";

vi.mock("@/apps/workspace/components/ui/freezeGuard", () => ({
    useFreezeGuard: () => ({ frozen: false, reason: "" }),
}));

beforeEach(() => {
    i18nStore.setLocale("en");
});

afterEach(() => {
    cleanup();
    window.document.body.innerHTML = "";
});

function mountLayoutNodes(parentId: string, childId: string) {
    const shell = window.document.createElement("div");
    shell.dataset.uiSurfaceId = "surface";
    const parentNode = window.document.createElement("div");
    const childNode = window.document.createElement("div");
    parentNode.dataset.uiElementId = parentId;
    childNode.dataset.uiElementId = childId;
    Object.defineProperty(parentNode, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(parentNode, "offsetHeight", { configurable: true, value: 100 });
    Object.defineProperty(childNode, "offsetWidth", { configurable: true, value: 40 });
    Object.defineProperty(childNode, "offsetHeight", { configurable: true, value: 20 });
    Object.defineProperty(childNode, "offsetLeft", { configurable: true, value: 12 });
    Object.defineProperty(childNode, "offsetTop", { configurable: true, value: 8 });
    Object.defineProperty(childNode, "offsetParent", { configurable: true, value: parentNode });
    parentNode.append(childNode);
    shell.append(parentNode);
    window.document.body.append(shell);
}

function panel(data: UIInspectorData) {
    return React.createElement(ContainerAutoLayoutPanel, { data, onChange: () => {} });
}

function authoring() {
    const container: UIElement = {
        id: "container",
        type: "nl.container",
        parentId: "root",
        childrenIds: ["child"],
        layout: { x: 0, y: 0, width: 200, height: 100 },
        props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackGap: 8 },
    };
    const child: UIElement = {
        id: "child",
        type: "nl.image",
        parentId: "container",
        childrenIds: [],
        layout: { x: 0, y: 0, width: 40, height: 20 },
    };
    const root: UIElement = {
        id: "root",
        type: "nl.root",
        parentId: null,
        childrenIds: ["container"],
        layout: { x: 0, y: 0, width: 640, height: 480 },
    };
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
    const updateElementProps = (id: string, patch: Record<string, unknown>) => {
        const live = document.elements[id];
        if (!live) return;
        live.props = { ...live.props, ...patch };
    };
    const updateElementLayout = (id: string, patch: Partial<UILayout>) => {
        const live = document.elements[id];
        if (!live) return;
        live.layout = { ...live.layout, ...patch };
    };
    const updateElementLayouts = (patches: Record<string, Partial<UILayout>>) => {
        for (const [id, patch] of Object.entries(patches)) {
            updateElementLayout(id, patch);
        }
    };
    const documentService = {
        getDocument: () => document,
        updateElementProps,
        updateElementLayout,
        updateElementLayouts,
        runSurfaceHistoryTransaction: (_surfaceId: string, action: () => void) => action(),
    } as unknown as UIInspectorData["documentService"];
    const data: UIInspectorData = {
        element: container,
        elements: [container],
        documentService,
        surfaceId: "surface",
    };
    return { document, element: container, child, documentService, data };
}

describe("container auto layout authoring", () => {
    it("declares the auto layout section as a custom control, with new properties preserved on edits", () => {
        const { document, element, documentService } = authoring();
        const schema = createContainerInspector({ element, documentService });
        const field = schema.tabs![0]!.fields.find(item => item.id === "section.containerLayout") as CustomFieldDefinition<UIInspectorData>;
        expect(field.component).toBe(ContainerAutoLayoutPanel);

        const { rerender } = render(panel(dataFor(document, documentService, element)));
        // Turning auto layout on must keep unrelated props.
        document.elements.container = { ...element, props: { ...element.props, stackGap: 12, stackDirection: "horizontal", layoutKind: "free" } };
        rerender(panel(dataFor(document, documentService, document.elements.container!)));
        fireEvent.click(screen.getByRole("button", { name: translate("widgets.container.enableAutoLayout") }));
        expect(document.elements.container.props).toMatchObject({
            layoutKind: "stack",
            stackGap: 12,
            stackDirection: "horizontal",
        });
    });

    it("edits flow, wrap, alignment, gap, padding and clipping through the Figma-style panel", () => {
        const { document, element, documentService } = authoring();
        const { container, rerender } = render(panel(dataFor(document, documentService, element)));

        fireEvent.click(screen.getByRole("button", { name: translate("widgets.horizontal") }));
        expect(document.elements.container.props).toMatchObject({ stackDirection: "horizontal" });

        fireEvent.click(screen.getByRole("button", { name: translate("widgets.wrap") }));
        expect(document.elements.container.props).toMatchObject({ stackWrap: true });
        rerender(panel(dataFor(document, documentService, document.elements.container!)));

        const alignmentButton = container.querySelector<HTMLButtonElement>('[data-align-row="1"][data-align-col="2"]');
        expect(alignmentButton).not.toBeNull();
        fireEvent.click(alignmentButton!);
        expect(document.elements.container.props).toMatchObject({
            stackJustifyContent: "end",
            stackAlignItems: "center",
        });

        const gap = screen.getByLabelText(translate("widgets.container.gapHint"));
        fireEvent.change(gap, { target: { value: "16" } });
        fireEvent.blur(gap);
        expect(document.elements.container.props).toMatchObject({ stackGap: 16 });

        const horizontalPadding = screen.getByLabelText(translate("widgets.container.horizontalPadding"));
        fireEvent.change(horizontalPadding, { target: { value: "24" } });
        fireEvent.blur(horizontalPadding);
        expect(document.elements.container.props).toMatchObject({
            stackPaddingLeft: 24,
            stackPaddingRight: 24,
        });

        const verticalPadding = screen.getByLabelText(translate("widgets.container.verticalPadding"));
        fireEvent.change(verticalPadding, { target: { value: "12" } });
        fireEvent.blur(verticalPadding);
        expect(document.elements.container.props).toMatchObject({
            stackPaddingTop: 12,
            stackPaddingBottom: 12,
        });

        fireEvent.click(screen.getByRole("switch", { name: translate("widgets.container.clipContent") }));
        expect(document.elements.container.props).toMatchObject({ clipContent: false });
        expect(element.layout.width).toBe(200);
    });

    it("switches off auto layout from the header and preserves the toolbar spacing edit", () => {
        const { document, data, element, documentService } = authoring();
        mountLayoutNodes("container", "child");
        render(panel(data));
        fireEvent.click(screen.getByRole("button", { name: translate("widgets.container.disableAutoLayout") }));
        expect(document.elements.container.props).toMatchObject({ layoutKind: "free" });
        expect(document.elements.child.layout).toMatchObject({ x: 12, y: 8 });

        // The old docker bar remains compatible and writes only the requested props.
        document.elements.container = {
            ...element,
            props: { ...element.props, layoutKind: "stack", stackDirection: "horizontal" },
        };
        const gap = createContainerDockerBarItems({ element: document.elements.container, documentService, surfaceId: "surface" })
            .find(item => item.id === "docker-container-stack-gap");
        if (!gap || gap.kind !== "number") throw new Error("Missing container spacing control");
        gap.onChange(10);
        expect(document.elements.container.props).toMatchObject({ stackGap: 10, stackDirection: "horizontal" });
    });
});

function dataFor(
    document: UIDocument,
    documentService: UIInspectorData["documentService"],
    element: UIElement,
): UIInspectorData {
    return {
        element,
        elements: [element],
        documentService,
        surfaceId: document.surfaces[0]!.id,
    };
}
