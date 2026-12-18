// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    TableEditorToolbar,
    TableEditorToolbarControls,
    TableEditorToolbarGroup,
    TableEditorToolbarIdentity,
} from "./TableEditorToolbar";

function renderToolbar() {
    return render(
        <TableEditorToolbar table="voice">
            <TableEditorToolbarIdentity icon={<span>icon</span>} name="Japanese" code="ja" />
            <TableEditorToolbarControls>
                <TableEditorToolbarGroup>
                    <button type="button">Search</button>
                    <button type="button">Scene</button>
                </TableEditorToolbarGroup>
                <TableEditorToolbarGroup>
                    <button type="button">Speaker</button>
                    <button type="button">Story</button>
                </TableEditorToolbarGroup>
            </TableEditorToolbarControls>
        </TableEditorToolbar>,
    );
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("TableEditorToolbar", () => {
    it("keeps the bar and its control groups on one line, with only the controls scrolling", () => {
        const { container } = renderToolbar();
        const toolbar = container.querySelector<HTMLElement>('[data-table-toolbar="voice"]')!;
        const controls = toolbar.lastElementChild as HTMLElement;
        const groups = [...controls.querySelectorAll<HTMLElement>("[data-table-toolbar-group]")];

        expect(toolbar.className).toContain("flex-nowrap");
        expect(toolbar.className).not.toContain("flex-wrap");
        expect(toolbar.className).toContain("gap-2");

        expect(controls.className).toContain("ml-auto");
        expect(controls.className).toContain("min-w-0");
        expect(controls.className).toContain("flex-nowrap");
        expect(controls.className).toContain("overflow-x-auto");
        expect(controls.className).toContain("nl-no-scrollbar");
        expect(controls.className).toContain("nl-edge-fade");
        expect(controls.className).toContain("gap-2");
        expect(controls.className).not.toContain("flex-wrap");
        expect(controls.className).not.toContain("justify-end");

        expect(groups).toHaveLength(2);
        for (const group of groups) {
            expect(group.className).toContain("shrink-0");
            expect(group.className).toContain("flex-nowrap");
            expect(group.className).toContain("gap-2");
            expect(group.className).not.toContain("flex-wrap");
        }
    });

    it("shows a fade only on the clipped side of overflowing controls", () => {
        vi.stubGlobal("ResizeObserver", class {
            observe() {}
            unobserve() {}
            disconnect() {}
        });
        const { container } = renderToolbar();
        const controls = container.querySelector<HTMLElement>(".nl-no-scrollbar")!;
        Object.defineProperty(controls, "clientWidth", { configurable: true, value: 400 });
        Object.defineProperty(controls, "scrollWidth", { configurable: true, value: 800 });

        act(() => {
            controls.dispatchEvent(new Event("scroll"));
        });
        expect(controls.hasAttribute("data-fade-start")).toBe(false);
        expect(controls.hasAttribute("data-fade-end")).toBe(true);

        act(() => {
            controls.scrollLeft = 200;
            controls.dispatchEvent(new Event("scroll"));
        });
        expect(controls.hasAttribute("data-fade-start")).toBe(true);
        expect(controls.hasAttribute("data-fade-end")).toBe(true);

        act(() => {
            controls.scrollLeft = 400;
            controls.dispatchEvent(new Event("scroll"));
        });
        expect(controls.hasAttribute("data-fade-start")).toBe(true);
        expect(controls.hasAttribute("data-fade-end")).toBe(false);
    });

    it("uses the wheel to move overflowing controls horizontally, and leaves a fitting bar alone", () => {
        const { container } = renderToolbar();
        const controls = container.querySelector<HTMLElement>(".nl-no-scrollbar")!;
        Object.defineProperty(controls, "clientWidth", { configurable: true, value: 400 });
        Object.defineProperty(controls, "scrollWidth", { configurable: true, value: 800 });

        fireEvent.wheel(controls, { deltaY: 120 });
        expect(controls.scrollLeft).toBe(120);

        controls.scrollLeft = 0;
        Object.defineProperty(controls, "scrollWidth", { configurable: true, value: 400 });
        fireEvent.wheel(controls, { deltaY: 120 });
        expect(controls.scrollLeft).toBe(0);
    });
});
