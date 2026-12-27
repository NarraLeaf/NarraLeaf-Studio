// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlueprintGraphIr } from "@shared/types/blueprint/document";
import { BlueprintReadonlyGraphView } from "./BlueprintReadonlyGraphView";

const ir = {
    id: "graph",
    nodes: { log: { id: "log", type: "test.unlisted" } },
    edges: [],
} as unknown as BlueprintGraphIr;

beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class {
        observe() { return undefined; }
        unobserve() { return undefined; }
        disconnect() { return undefined; }
    });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("BlueprintReadonlyGraphView", () => {
    it("lets a right-click reach a node, which is how a breakpoint is set from the running game", () => {
        const onNodeContextMenu = vi.fn();
        render(
            <BlueprintReadonlyGraphView
                ir={ir}
                blueprintId="blueprint"
                graphId="graph"
                breakpointsByKey={new Map()}
                pausable
                onNodeContextMenu={onNodeContextMenu}
            />,
        );
        const node = screen.getByText("test.unlisted").closest<HTMLElement>(".react-flow__node");
        // An event sent straight to the element arrives whatever its style says, so the style is
        // the half that decides whether a real pointer can.
        expect(node?.style.pointerEvents).toBe("all");

        fireEvent.contextMenu(screen.getByText("test.unlisted"));
        expect(onNodeContextMenu).toHaveBeenCalledTimes(1);
        expect(onNodeContextMenu.mock.calls[0][1]).toBe("log");
    });
});
