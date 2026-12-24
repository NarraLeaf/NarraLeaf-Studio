// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Combobox, Select } from "./Select";

afterEach(cleanup);

const OPTIONS = [
    { value: "a", label: "Alpha" },
    { value: "b", label: "Beta" },
];

function openMenu(): void {
    fireEvent.click(screen.getAllByRole("button")[0]!);
}

/**
 * The one behaviour here that cannot be read off the component.
 *
 * A `Select` inside a `<label>` re-opened its menu the moment you picked something: the pick closed
 * the menu, the label's activation behavior then forwarded the same click to its labeled control -
 * the select's own trigger - and the trigger toggled the menu it believed was closed back open. The
 * HTML guard that should have stopped the forward (do nothing for clicks on interactive content
 * inside the label) walks up from the click target looking for the label, and by the time it runs the
 * row it started from has already been unmounted, so the walk never reaches the label.
 *
 * Cancelling the click skips activation behavior outright, which is what makes an ancestor `<label>`
 * harmless. It is asserted here rather than through a rendered `<label>` because jsdom does not model
 * that forwarding at all - a test that mounted one would pass with the fix reverted, which is worse
 * than no test. The cancel IS the fix, so the cancel is what this pins.
 */
describe("Select option activation", () => {
    it("cancels the click, so an ancestor <label> cannot re-open the menu", () => {
        render(<Select options={OPTIONS} value="a" onChange={() => undefined} />);
        openMenu();

        // Attached after the trigger click, so the only event it sees is the pick. The listener sits
        // on `document`, above React's root, which is the same position a `<label>` ancestor would
        // read the canceled flag from.
        const onDocumentClick = vi.fn();
        document.addEventListener("click", onDocumentClick);
        fireEvent.click(screen.getByText("Beta"));
        document.removeEventListener("click", onDocumentClick);

        expect(onDocumentClick).toHaveBeenCalledTimes(1);
        expect(onDocumentClick.mock.calls[0]![0].defaultPrevented).toBe(true);
    });

    it("still reports the pick and closes", () => {
        const onChange = vi.fn();
        render(<Select options={OPTIONS} value="a" onChange={onChange} />);
        openMenu();
        expect(screen.getAllByText("Beta")).toHaveLength(1);

        fireEvent.click(screen.getByText("Beta"));

        expect(onChange).toHaveBeenCalledWith("b");
        expect(screen.queryByText("Beta")).toBeNull();
    });

    it("withholds the pick while read-only, and closes anyway", () => {
        const onChange = vi.fn();
        render(<Select options={OPTIONS} value="a" readOnly onChange={onChange} />);
        openMenu();
        // The menu opens so the options can be READ - that is the whole point of the read-only mode.
        expect(screen.getAllByText("Beta")).toHaveLength(1);

        fireEvent.click(screen.getByText("Beta"));

        expect(onChange).not.toHaveBeenCalled();
        expect(screen.queryByText("Beta")).toBeNull();
    });
});

const MULTIPLE_OPTIONS = [
    ...OPTIONS,
    { value: "c", label: "Gamma" },
    { value: "d", label: "Delta", disabled: true },
];

function MultipleSelect({
    onValuesChange,
    portalMenu = false,
}: {
    onValuesChange?: (values: Array<string | number>) => void;
    portalMenu?: boolean;
}) {
    const [values, setValues] = React.useState<string[]>([]);
    return (
        <Select
            multiple
            ariaLabel="People"
            options={MULTIPLE_OPTIONS}
            values={values}
            onValuesChange={next => {
                const nextStrings = next.map(String);
                setValues(nextStrings);
                onValuesChange?.(nextStrings);
            }}
            allLabel="All people"
            selectAllLabel="Select all"
            deselectAllLabel="Deselect all"
            portalMenu={portalMenu}
        />
    );
}

describe("Select multiple", () => {
    it("toggles options without closing the menu and summarizes the selection on the trigger", () => {
        const onValuesChange = vi.fn();
        render(<MultipleSelect onValuesChange={onValuesChange} portalMenu />);
        const trigger = screen.getByRole("button", { name: "People" });
        expect(trigger.textContent).toContain("All people");

        fireEvent.click(trigger);
        expect(screen.getByRole("listbox").getAttribute("aria-multiselectable")).toBe("true");

        fireEvent.click(screen.getByRole("option", { name: "Alpha" }));
        expect(onValuesChange).toHaveBeenLastCalledWith(["a"]);
        expect(screen.getByRole("listbox")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Deselect all" })).toBeTruthy();
        expect(trigger.textContent).toContain("Alpha");

        fireEvent.click(screen.getByRole("option", { name: "Beta" }));
        expect(onValuesChange).toHaveBeenLastCalledWith(["a", "b"]);
        expect(screen.getByRole("listbox")).toBeTruthy();
        expect(trigger.textContent).toContain("Alpha");
        expect(trigger.textContent).toContain("Beta");
        expect(screen.getByRole("option", { name: "Alpha" }).getAttribute("aria-selected")).toBe("true");

        fireEvent.click(screen.getByRole("option", { name: "Alpha" }));
        expect(onValuesChange).toHaveBeenLastCalledWith(["b"]);
        expect(screen.getByRole("option", { name: "Alpha" }).getAttribute("aria-selected")).toBe("false");
    });

    it("selects every enabled option and switches the top action between select all and deselect all", () => {
        const onValuesChange = vi.fn();
        render(<MultipleSelect onValuesChange={onValuesChange} />);
        const trigger = screen.getByRole("button", { name: "People" });
        fireEvent.click(trigger);

        fireEvent.click(screen.getByRole("button", { name: "Select all" }));
        expect(onValuesChange).toHaveBeenLastCalledWith(["a", "b", "c"]);
        expect(screen.getByRole("listbox")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Deselect all" })).toBeTruthy();
        expect(trigger.textContent).toContain("All people");

        fireEvent.click(screen.getByRole("option", { name: "Alpha" }));
        expect(onValuesChange).toHaveBeenLastCalledWith(["b", "c"]);
        fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));
        expect(onValuesChange).toHaveBeenLastCalledWith([]);
        expect(screen.getByRole("listbox")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Select all" })).toBeTruthy();
        expect(trigger.textContent).toContain("All people");
    });
});

/**
 * The menu is a floating layer (`useFloatingLayer`). These are the parts of that contract a select is
 * most often caught out by: it sits in an inspector or a dialog that answers Escape itself, and its
 * menu is portalled out of that panel while React still bubbles the menu's keys back into it.
 */
describe("Select keyboard", () => {
    const THREE = [...OPTIONS, { value: "c", label: "Gamma" }];

    it("opens on the current option and walks the list with the arrows", () => {
        render(<Select options={THREE} value="b" onChange={() => undefined} portalMenu />);
        openMenu();
        expect(document.activeElement?.textContent).toBe("Beta");

        fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
        expect(document.activeElement?.textContent).toBe("Gamma");
        fireEvent.keyDown(document.activeElement!, { key: "Home" });
        expect(document.activeElement?.textContent).toBe("Alpha");
    });

    it("closes on Escape without the inspector it sits in hearing it, and focus returns", () => {
        const inspectorEscape = vi.fn();
        render(
            <div onKeyDown={event => event.key === "Escape" && inspectorEscape()}>
                <Select options={THREE} value="a" onChange={() => undefined} portalMenu />
            </div>,
        );
        const trigger = screen.getAllByRole("button")[0]!;
        trigger.focus();
        fireEvent.click(trigger);
        expect(screen.getByRole("listbox")).toBeTruthy();

        fireEvent.keyDown(document.activeElement!, { key: "Escape" });

        expect(screen.queryByRole("listbox")).toBeNull();
        expect(inspectorEscape).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(trigger);
    });

    it("opens from the trigger on ArrowDown", () => {
        render(<Select options={THREE} value="c" onChange={() => undefined} />);
        const trigger = screen.getAllByRole("button")[0]!;
        trigger.focus();
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        expect(screen.getByRole("listbox")).toBeTruthy();
        expect(document.activeElement?.textContent).toBe("Gamma");
    });
});

/**
 * A menu portalled out of a blueprint node stayed where it opened when the canvas panned: the wheel
 * moves the node by a transform, which fires no scroll event for the menu to follow. It closes now,
 * on the wheel and on a press its `mousedown` never arrives for (a Ctrl+drag pan cancels it).
 */
describe("Select closing on outside input", () => {
    it("closes when the wheel turns outside it, and stays open while its own list scrolls", () => {
        render(
            <>
                <Select options={OPTIONS} value="a" onChange={() => undefined} portalMenu />
                <div data-testid="canvas" />
            </>,
        );
        openMenu();

        fireEvent.wheel(screen.getByText("Beta"), { deltaY: 40 });
        expect(screen.queryByText("Beta")).not.toBeNull();

        fireEvent.wheel(screen.getByTestId("canvas"), { deltaY: 40 });
        expect(screen.queryByText("Beta")).toBeNull();
    });

    it("closes on a pointer press outside it that never becomes a mousedown", () => {
        render(
            <>
                <Select options={OPTIONS} value="a" onChange={() => undefined} portalMenu />
                <div data-testid="canvas" />
            </>,
        );
        openMenu();

        fireEvent.pointerDown(screen.getByTestId("canvas"));
        expect(screen.queryByText("Beta")).toBeNull();
    });
});

/**
 * A select that is put on screen because its list was asked for: the one Studio draws over a
 * plugin's view, in place of the closed select the plugin drew there.
 */
describe("Select that starts open", () => {
    it("shows its list at once, and says when it closes - but not that it started open", () => {
        const onOpenChange = vi.fn();
        const onChange = vi.fn();
        render(<Select options={OPTIONS} value="a" defaultOpen onOpenChange={onOpenChange} onChange={onChange} />);
        expect(screen.getByText("Beta")).toBeTruthy();
        expect(onOpenChange).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("Beta"));
        expect(onChange).toHaveBeenCalledWith("b");
        expect(onOpenChange).toHaveBeenCalledTimes(1);
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("says when an ordinary select opens and closes", () => {
        const onOpenChange = vi.fn();
        render(<Select options={OPTIONS} value="a" onOpenChange={onOpenChange} />);
        openMenu();
        expect(onOpenChange).toHaveBeenLastCalledWith(true);
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });
});

describe("Combobox whose list is portaled", () => {
    it("draws the list outside the box the field sits in, takes a pick from it, and closes on a press elsewhere", () => {
        const onChange = vi.fn();
        const { container } = render(
            <div style={{ overflow: "hidden", height: 20 }}>
                <Combobox options={OPTIONS} value="a" onChange={onChange} portalMenu />
            </div>,
        );
        const input = container.querySelector("input")!;
        fireEvent.focus(input);
        const row = screen.getByText("Beta");
        expect(container.contains(row)).toBe(false);
        // The press that picks lands in the list: it is not a press somewhere else.
        fireEvent.mouseDown(row);
        fireEvent.click(row);
        expect(onChange).toHaveBeenCalledWith("b");

        fireEvent.focus(input);
        fireEvent.change(input, { target: { value: "zzz" } });
        expect(screen.queryByText("Beta")).toBeNull();
        fireEvent.mouseDown(document.body);
        expect(input.value).toBe("Alpha");
    });
});
