// @vitest-environment jsdom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import { defaultContainerWidgetProps } from "@shared/types/ui-editor/container";
import { WidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import {
    WidgetRuntimeScopeProvider,
    WidgetRuntimeStateProvider,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { getAutoLayoutParentContext } from "@/lib/ui-editor/layout/autoLayout";
import { measureAutoLayoutElementSize } from "@/lib/ui-editor/layout/autoLayoutDom";
import { EditorNodeWrapper } from "./EditorNodeWrapper";

function makeDocument(childLayout: UIElement["layout"]): { document: UIDocument; child: UIElement } {
    const root: UIElement = {
        id: "root",
        type: "nl.root",
        parentId: null,
        childrenIds: ["parent"],
        layout: { x: 0, y: 0, width: 640, height: 480 },
    };
    const parent: UIElement = {
        id: "parent",
        type: "nl.container",
        parentId: "root",
        childrenIds: ["child"],
        layout: { x: 40, y: 50, width: 300, height: 200 },
        props: { ...defaultContainerWidgetProps, layoutKind: "stack", stackDirection: "horizontal" },
    };
    const child: UIElement = {
        id: "child",
        type: "nl.text",
        parentId: "parent",
        childrenIds: [],
        layout: childLayout,
        props: { text: "Hello" },
    };
    root.childrenIds = ["parent"];
    return {
        child,
        document: {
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
            elements: { root, parent, child },
        },
    };
}

function renderNode(element: UIElement, document: UIDocument, layoutMode: "flow" | "absolute") {
    const parentContext =
        layoutMode === "flow" ? getAutoLayoutParentContext(document, element) : null;
    return renderToStaticMarkup(
        <WidgetRuntimeStateProvider externalStore={new WidgetRuntimeStateStore()}>
            <WidgetRuntimeScopeProvider runtimeScopeId="scope">
                <EditorNodeWrapper
                    element={element}
                    layout={element.layout}
                    document={document}
                    autoLayoutParent={parentContext}
                    layoutMode={layoutMode}
                    interactive={false}
                />
            </WidgetRuntimeScopeProvider>
        </WidgetRuntimeStateProvider>,
    );
}

describe("EditorNodeWrapper auto layout sizing", () => {
    it("applies Fill on the main axis and stretch on the cross axis", () => {
        const { document, child } = makeDocument({
            x: 0,
            y: 0,
            width: 80,
            height: 30,
            widthSizing: "fill",
            heightSizing: "fill",
        });
        const markup = renderNode(child, document, "flow");

        expect(markup).toContain("width:auto");
        expect(markup).toContain("height:auto");
        expect(markup).toContain("flex-grow:1");
        expect(markup).toContain("flex-basis:0px");
        expect(markup).toContain("align-self:stretch");
    });

    it("keeps an absolute child out of flex distribution and keeps its authored position", () => {
        const { document, child } = makeDocument({
            x: 20,
            y: 30,
            width: 80,
            height: 30,
            positioning: "absolute",
            widthSizing: "fill",
        });
        const markup = renderNode(child, document, "absolute");

        expect(markup).toContain("position:absolute");
        expect(markup).toContain("left:20px");
        expect(markup).toContain("top:30px");
        expect(markup).not.toContain("flex-grow:1");
    });

    it("renders Hug with fit-content even when the parent is not an auto layout frame", () => {
        const { document, child } = makeDocument({
            x: 0,
            y: 0,
            width: 80,
            height: 30,
            widthSizing: "hug",
            heightSizing: "hug",
        });
        child.parentId = "root";
        const markup = renderNode(child, document, "absolute");

        expect(markup).toContain("width:fit-content");
        expect(markup).toContain("height:fit-content");
        expect(markup).toContain("min-width:1px");
        expect(markup).toContain("min-height:1px");
    });

    it("reads a dynamic element's resolved canvas size for the inspector", () => {
        const node = document.createElement("div");
        node.dataset.uiElementId = "dynamic-child";
        Object.defineProperty(node, "offsetWidth", { configurable: true, value: 296 });
        Object.defineProperty(node, "offsetHeight", { configurable: true, value: 48 });
        document.body.append(node);

        expect(measureAutoLayoutElementSize("dynamic-child")).toEqual({ width: 296, height: 48 });
        node.remove();
    });
});
