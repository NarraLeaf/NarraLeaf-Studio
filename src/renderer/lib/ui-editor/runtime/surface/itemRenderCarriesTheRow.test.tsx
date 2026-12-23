// @vitest-environment jsdom
/**
 * Item Render is raised with the row it is drawing, as Item Click is raised with the row pressed.
 *
 * The one event a list has for per-row decoration used to be raised with the row's data in its
 * payload and nothing else: no row scope and no drawing key. So a handler could not read the row
 * with `Get Field` - it read nothing - and a write to the row's own label was addressed to the
 * label's template, which no row draws. Item Click, Item Hover and Selection Changed have always
 * carried both; this was the one that did not.
 *
 * Comments in English per project convention.
 */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement, type UISurface } from "@shared/types/ui-editor/document";
import { buildUIListItemInstanceKey } from "@shared/types/ui-editor/list";
import type { UIHostAdapter, UIHostAdapterElementEventOptions } from "@/lib/ui-editor/runtime/types";
import { ElementRendererRegistry } from "@/lib/ui-editor/runtime/ElementRendererRegistry";
import { WidgetRuntimeStateProvider } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { ListRenderer } from "@/lib/ui-editor/widget-modules/builtin/list/renderer";
import { SurfaceElementTree } from "./SurfaceElementTree";

const surface: UISurface = {
    id: "surface",
    name: "Surface",
    host: "app",
    kind: "appSurface",
    designSize: { width: 640, height: 480 },
    rootElementId: "root",
};

function element(id: string, type: string, parentId: string | null, childrenIds: string[], extra?: Record<string, unknown>, props?: Record<string, unknown>): UIElement {
    return {
        id,
        type,
        parentId,
        childrenIds,
        layout: { x: 0, y: 0, width: 100, height: 20 },
        ...(extra ? { extra } : {}),
        ...(props ? { props } : {}),
    };
}

const document: UIDocument = {
    schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
    id: "doc",
    name: "Doc",
    surfaces: [surface],
    structs: { entry: { id: "entry", fields: [{ id: "f-id", key: "id", type: "string" }] } },
    elements: {
        root: element("root", "nl.root", null, ["grid"]),
        grid: element("grid", "nl.list", "root", ["tile"], undefined, {
            items: [{ id: "cg-1" }, { id: "cg-2" }],
            itemStructId: "entry",
            itemKeyFieldId: "f-id",
        }),
        tile: element("tile", "nl.container", "grid", [], { listSlot: "itemTemplate" }),
    },
};

type Dispatched = { elementId: string; eventName: string; options?: UIHostAdapterElementEventOptions };

function mount(dispatched: Dispatched[]) {
    const hostAdapter = {
        host: "app",
        blueprintRuntime: {
            surfaceId: surface.id,
            setSurfaceState: () => undefined,
            getSurfaceState: () => undefined,
            emitDebug: () => undefined,
            dispatchElementBlueprintEvent: async (elementId: string, eventName: string, _payload?: unknown, options?: UIHostAdapterElementEventOptions) => {
                dispatched.push({ elementId, eventName, options });
            },
            hostApi: {},
        },
    } as unknown as UIHostAdapter;
    const rendererRegistry = new ElementRendererRegistry([
        { type: "nl.root", render: props => <>{props.children}</> },
        { type: "nl.container", render: () => <div /> },
        { type: "nl.list", render: props => <ListRenderer {...props} /> },
    ]);
    const tree = (currentDocument: UIDocument) => (
        <WidgetRuntimeStateProvider>
            <SurfaceElementTree
                document={currentDocument}
                surface={surface}
                rootElement={currentDocument.elements.root!}
                rendererRegistry={rendererRegistry}
                hostAdapter={hostAdapter}
                editorChrome={false}
            />
        </WidgetRuntimeStateProvider>
    );
    const view = render(tree(document));
    return {
        ...view,
        showItems: (items: { id: string }[]) => view.rerender(tree({
            ...document,
            elements: {
                ...document.elements,
                grid: { ...document.elements.grid!, props: { ...document.elements.grid!.props, items } },
            },
        })),
    };
}

beforeAll(() => {
    if (typeof globalThis.ResizeObserver === "undefined") {
        globalThis.ResizeObserver = class {
            public observe(): void {}
            public unobserve(): void {}
            public disconnect(): void {}
        } as unknown as typeof ResizeObserver;
    }
});

afterEach(() => cleanup());

describe("a list's Item Render", () => {
    it("is raised once per row with that row's scope and drawing", () => {
        const dispatched: Dispatched[] = [];
        mount(dispatched);

        const renders = dispatched.filter(entry => entry.elementId === "grid" && entry.eventName === "itemRender");
        expect(renders.map(entry => [entry.options?.listItemScope?.key, entry.options?.instanceKey])).toEqual([
            ["cg-1", buildUIListItemInstanceKey(undefined, "grid", "cg-1")],
            ["cg-2", buildUIListItemInstanceKey(undefined, "grid", "cg-2")],
        ]);
    });

    it("names the same drawing a click on that row does", () => {
        const dispatched: Dispatched[] = [];
        const { container } = mount(dispatched);

        fireEvent.click(container.querySelector<HTMLElement>("[data-ui-list-item-key='cg-2']")!);

        const click = dispatched.find(entry => entry.eventName === "itemClick");
        const render = dispatched.find(entry => entry.eventName === "itemRender" && entry.options?.listItemScope?.key === "cg-2");
        expect(render?.options?.instanceKey).toBeDefined();
        expect(render?.options?.instanceKey).toBe(click?.options?.instanceKey);
    });
});

describe("a list row's lifecycle", () => {
    it("sends Init again to a row whose place in the list, or whose list's length, has changed", async () => {
        const dispatched: Dispatched[] = [];
        const view = mount(dispatched);
        const inits = () => dispatched
            .filter(event => event.elementId === "tile" && event.eventName === "init")
            .map(event => [event.options?.listItemScope?.key, event.options?.listItemScope?.index, event.options?.listItemScope?.count]);
        await waitFor(() => expect(inits()).toEqual([["cg-1", 0, 2], ["cg-2", 1, 2]]));

        view.showItems([{ id: "cg-2" }, { id: "cg-1" }]);
        await waitFor(() => expect(inits().slice(2)).toEqual([["cg-2", 0, 2], ["cg-1", 1, 2]]));
        view.showItems([{ id: "cg-2" }]);
        await waitFor(() => expect(inits().slice(4)).toEqual([["cg-2", 0, 1]]));

        // The same rows drawn again are the same rows.
        view.showItems([{ id: "cg-2" }]);
        await Promise.resolve();
        expect(inits()).toHaveLength(5);
    });

    it("sends Unmount only for the row removed after a reorder", async () => {
        const dispatched: Dispatched[] = [];
        const view = mount(dispatched);
        await waitFor(() => expect(dispatched.filter(event => event.elementId === "tile" && event.eventName === "init")).toHaveLength(2));

        view.showItems([{ id: "cg-2" }, { id: "cg-1" }, { id: "cg-3" }]);
        expect(dispatched.filter(event => event.elementId === "tile" && event.eventName === "unmount")).toEqual([]);
        // Init goes to the new row and to the two whose place or count is no longer what it read.
        await waitFor(() => expect(dispatched.filter(event => event.elementId === "tile" && event.eventName === "init")).toHaveLength(5));

        view.showItems([{ id: "cg-2" }, { id: "cg-3" }]);
        const unmounts = dispatched.filter(event => event.elementId === "tile" && event.eventName === "unmount");
        expect(unmounts.map(event => [event.options?.listItemScope?.key, event.options?.listItemScope?.index])).toEqual([["cg-1", 1]]);
    });
});
