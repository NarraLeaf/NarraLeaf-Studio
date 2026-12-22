// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StandInLayer, clampToFrame, sanitizeStandIn, standInTitle, type StandInState } from "./hostStandIns";
import { REALM_STANDIN_MAX_ITEMS } from "./protocol";

afterEach(cleanup);

const noIcon = () => undefined;
const VIEW_URL = "app://pf-0123456789abcdef0123456789abcdef/view.html";

function ask(kind: string, props: Record<string, unknown>, more: Record<string, unknown> = {}) {
    return { view: 1, standIn: 7, kind, rect: { x: 10, y: 20, width: 120, height: 28 }, props, ...more };
}

describe("what a plugin asks Studio to draw, checked", () => {
    it("keeps a select's options as plain values and drops everything else", () => {
        const { view, state } = sanitizeStandIn(ask("select", {
            value: "b",
            size: "sm",
            variant: "no-such-variant",
            className: "fixed inset-0",
            onChange: "alert(1)",
            options: [
                { value: "a", label: "Alpha", icon: { svg: "<svg/>" }, className: "x", onClick: 1 },
                { value: 2, label: "Two", disabled: true, secondaryLabel: "second" },
            ],
        }), raw => (raw ? "ICON" : undefined));
        expect(view).toBe(1);
        expect(state).toMatchObject({ id: 7, kind: "select", rect: { x: 10, y: 20, width: 120, height: 28 } });
        expect(state.props).toEqual({
            options: [
                { value: "a", label: "Alpha", labelKey: undefined, secondaryLabel: undefined, disabled: false, icon: "ICON" },
                { value: 2, label: "Two", labelKey: undefined, secondaryLabel: "second", disabled: true, icon: undefined },
            ],
            value: "b",
            placeholder: undefined,
            disabled: false,
            size: "sm",
            // Not a variant Studio has: the default, not whatever was sent.
            variant: "default",
            multiple: false,
            menuPlacement: "auto",
            ariaLabel: undefined,
            inspectOnly: false,
            readOnly: false,
            filterOptions: true,
        });
    });

    it("refuses a component Studio does not draw for plugins, and input of the wrong shape", () => {
        expect(() => sanitizeStandIn(ask("tooltip", {}), noIcon)).toThrow(/no such component/);
        expect(() => sanitizeStandIn(ask("select", { options: "all of them" }), noIcon)).toThrow(/must be a list/);
        expect(() => sanitizeStandIn(ask("select", { options: [{ value: {} }] }), noIcon)).toThrow(/string or a number/);
        expect(() => sanitizeStandIn({ ...ask("select", { options: [] }), standIn: "7" }, noIcon)).toThrow(/name itself/);
        expect(() => sanitizeStandIn(ask("assetSelector", { assetType: "everything" }), noIcon)).toThrow(/kind of asset/);
        expect(() => sanitizeStandIn(ask("contextMenu", { position: { x: 1, y: 1 }, items: [{ label: "no id" }] }), noIcon)).toThrow(/needs an id/);
    });

    it("keeps a words field to its words, its key and where the view shows it", () => {
        const { state } = sanitizeStandIn(ask("wordsField", {
            text: "File",
            key: "",
            multiline: "yes",
            disabled: true,
            draftResetKey: "row-1",
            className: "fixed inset-0",
            onChange: "alert(1)",
        }, { clip: { x: 10, y: 20, width: 120, height: -3 } }), noIcon);
        expect(state.props).toEqual({ text: "File", key: null, multiline: false, disabled: true, draftResetKey: "row-1" });
        expect(state.clip).toEqual({ x: 10, y: 20, width: 120, height: 0 });
        const long = sanitizeStandIn(ask("wordsField", { text: "x".repeat(50_000), key: "menu.file" }), noIcon).state;
        expect((long.props as { text: string }).text).toHaveLength(10_000);
        expect((long.props as { key: string | null }).key).toBe("menu.file");
        expect(long.clip).toBeUndefined();
        expect(sanitizeStandIn(ask("wordsField", { text: 5, key: 7 }), noIcon).state.props).toMatchObject({ text: "", key: null });
        // Only the words field is cut to a part of its box.
        expect(sanitizeStandIn(ask("select", { options: [] }, { clip: { x: 0, y: 0, width: 1, height: 1 } }), noIcon).state.clip).toBeUndefined();
        expect(() => sanitizeStandIn(ask("wordsField", {}, { clip: "all of it" }), noIcon)).toThrow(/visible part/);
    });

    it("caps how much it will draw", () => {
        const many = Array.from({ length: REALM_STANDIN_MAX_ITEMS + 1 }, (_, index) => ({ value: index, label: String(index) }));
        expect(() => sanitizeStandIn(ask("select", { options: many }), noIcon)).toThrow(/more entries/);
        // Rows are counted across submenus, so nesting is no way around the cap.
        const rows = (prefix: string) => Array.from({ length: 1500 }, (_, index) => ({ id: `${prefix}${index}`, label: "row" }));
        expect(() => sanitizeStandIn(ask("contextMenu", {
            position: { x: 0, y: 0 },
            items: [{ id: "a", label: "A", submenu: rows("a") }, { id: "b", label: "B", submenu: rows("b") }],
        }), noIcon)).toThrow(/more rows/);
        let nested: Record<string, unknown> = { id: "leaf", label: "leaf" };
        for (let depth = 0; depth < 6; depth++) {
            nested = { id: `level${depth}`, label: "level", submenu: [nested] };
        }
        expect(() => sanitizeStandIn(ask("contextMenu", { position: { x: 0, y: 0 }, items: [nested] }), noIcon)).toThrow(/nests deeper/);
        // Words are cut to a length, and a place to a number Studio can lay out.
        const { state } = sanitizeStandIn(
            { ...ask("confirm", { message: "m".repeat(100_000), title: "t".repeat(5000) }), rect: { x: Infinity, y: NaN, width: -5, height: 1e12 } },
            noIcon,
        );
        const props = state.props as { message: string; title: string };
        expect(props.message.length).toBeLessThan(100_000);
        expect(props.title).toHaveLength(500);
        expect(state.rect).toEqual({ x: 0, y: 0, width: 0, height: 100_000 });
    });

    it("keeps a stand-in's place inside the frame it is anchored in", () => {
        const frame = { clientWidth: 300, clientHeight: 200 } as HTMLElement;
        expect(clampToFrame({ x: 250, y: 190, width: 120, height: 28 }, frame)).toEqual({ x: 250, y: 190, width: 50, height: 10 });
        expect(clampToFrame({ x: -40, y: 900, width: 120, height: 28 }, frame)).toEqual({ x: 0, y: 200, width: 120, height: 0 });
        expect(clampToFrame(null, frame)).toBeNull();
    });
});

describe("Studio's own components, drawn for a plugin", () => {
    function layer(standIns: StandInState[], emit = vi.fn(), pluginName?: string) {
        const origin = { current: document.createElement("iframe") };
        const registerDialog = vi.fn();
        const utils = render(
            <div style={{ position: "relative" }}>
                <StandInLayer standIns={standIns} origin={origin} emit={emit} viewUrl={VIEW_URL} pluginName={pluginName} registerDialog={registerDialog} />
            </div>,
        );
        return { emit, registerDialog, ...utils };
    }
    const state = (kind: string, props: Record<string, unknown>, more: Record<string, unknown> = {}) =>
        sanitizeStandIn(ask(kind, props, more), noIcon).state;

    it("opens a select's list over the place the plugin named, and reports the choice by name", () => {
        const { emit, container } = layer([state("select", {
            value: "a",
            options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }],
        })]);
        const box = container.querySelector<HTMLElement>("div[style*='absolute']");
        expect(box?.style.left).toBe("10px");
        expect(box?.style.top).toBe("20px");
        expect(box?.style.width).toBe("120px");
        // Open from the start: the plugin's own closed select is what the author pressed.
        fireEvent.click(screen.getByText("Beta"));
        expect(emit).toHaveBeenCalledWith(7, "change", "b");
        expect(emit).toHaveBeenCalledWith(7, "close");
    });

    it("draws Studio's words field over the space the view keeps for it, cut to what the view shows", () => {
        const { emit, container } = layer([state("wordsField", { text: "File", key: null, draftResetKey: "row-1" }, {
            rect: { x: 10, y: 100, width: 200, height: 68 },
            clip: { x: 10, y: 120, width: 200, height: 48 },
        })]);
        const box = container.querySelector<HTMLElement>("div[style*='absolute']")!;
        expect(box.style.left).toBe("10px");
        expect(box.style.top).toBe("100px");
        expect(box.style.width).toBe("200px");
        // The top 20 pixels are scrolled out of the panel: they are not drawn over what is above it.
        expect(box.style.clipPath).toBe("inset(20px 0px 0px 0px)");
        // Studio's own field: the choice of where the words come from, and the box for them.
        const input = screen.getByDisplayValue("File");
        expect(input.ownerDocument).toBe(document);
        expect(box.querySelectorAll("button").length).toBeGreaterThanOrEqual(2);
        fireEvent.change(input, { target: { value: "Datei" } });
        fireEvent.blur(input);
        expect(emit).toHaveBeenCalledWith(7, "change", { text: "Datei", key: null });
        // The wheel over it belongs to the view underneath.
        fireEvent.wheel(input, { deltaX: 0, deltaY: 40 });
        expect(emit).toHaveBeenCalledWith(7, "wheel", 0, 40);
    });

    it("keeps the words field in the page, unseen, while the view shows none of it", () => {
        const { container } = layer([state("wordsField", { text: "File", key: null }, {
            rect: { x: 10, y: -400, width: 200, height: 68 },
            clip: { x: 10, y: 0, width: 200, height: 0 },
        })]);
        const box = container.querySelector<HTMLElement>("div[style*='absolute']")!;
        expect(box.style.visibility).toBe("hidden");
        expect(screen.getByDisplayValue("File")).toBeTruthy();
    });

    it("draws a context menu and reports the chosen row by its id, submenus included", () => {
        const { emit } = layer([state("contextMenu", {
            position: { x: 5, y: 5 },
            items: [
                { id: "rename", label: "Rename" },
                { id: "sep", separator: true },
                { id: "gone", label: "Remove", disabled: true },
            ],
        })]);
        fireEvent.click(screen.getByText("Rename"));
        expect(emit).toHaveBeenCalledWith(7, "item", "rename");
        // Once each: the plugin is told of one choice and one closing.
        expect(emit.mock.calls).toEqual([[7, "item", "rename"], [7, "close"]]);
    });

    it("asks a question in Studio's own dialog and reports the answer", () => {
        const { emit } = layer([state("confirm", {
            title: "Remove achievement",
            message: "This cannot be undone.",
            confirmText: "Remove",
            cancelText: "Keep",
        })]);
        expect(screen.getByText("This cannot be undone.")).toBeTruthy();
        fireEvent.click(screen.getByText("Remove"));
        expect(emit).toHaveBeenCalledWith(7, "confirm");
        fireEvent.click(screen.getByText("Keep"));
        expect(emit).toHaveBeenCalledWith(7, "close");
    });

    it("puts a view inside a dialog for the plugin's contents, and says when it is ready to draw in", () => {
        const { emit, registerDialog } = layer([state("dialog", { title: "Edit achievement", size: "lg", contentHeight: 240 })]);
        expect(screen.getByText("Edit achievement")).toBeTruthy();
        const frame = document.querySelector("iframe");
        if (!frame) {
            throw new Error("the dialog has no view");
        }
        // The same kind of frame as a panel's view: the plugin's origin, and no script.
        expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
        expect(frame.getAttribute("src")).toBe(VIEW_URL);
        expect(frame.parentElement?.style.height).toBe("240px");
        expect(registerDialog).toHaveBeenCalledWith(7, expect.objectContaining({ frame }));
        expect(emit).not.toHaveBeenCalled();
        fireEvent.load(frame);
        expect(emit).toHaveBeenCalledWith(7, "ready", frame.name);
    });

    it("says whose dialog it is, in the frame the plugin cannot draw over", () => {
        expect(standInTitle("Edit achievement", "Steam Achievements")).toBe("Edit achievement \u2014 Steam Achievements");
        // No title of the plugin's: the name alone, rather than a dialog that says nothing.
        expect(standInTitle(undefined, "Steam Achievements")).toBe("Steam Achievements");
        expect(standInTitle("Edit achievement", undefined)).toBe("Edit achievement");
        expect(standInTitle("Edit", "  ")).toBe("Edit");
        // Its own name as the title is the name, once.
        expect(standInTitle("WakaTime", "WakaTime")).toBe("WakaTime");
        expect(standInTitle("Edit", "n".repeat(500))).toHaveLength("Edit \u2014 ".length + 80);

        layer([
            state("dialog", { title: "Edit achievement", contentHeight: 100 }),
            { ...state("confirm", { message: "Sure?" }), id: 8 },
        ], vi.fn(), "Steam Achievements");
        expect(screen.getByText("Edit achievement \u2014 Steam Achievements")).toBeTruthy();
        expect(screen.getByText("Steam Achievements")).toBeTruthy();
    });

    it("draws what was opened from a dialog's contents inside that dialog, not under it", () => {
        const { container } = layer([
            state("dialog", { title: "Edit achievement", contentHeight: 100 }),
            { ...state("select", { options: [{ value: "x", label: "Inside the dialog" }] }, { within: 7 }), id: 8 },
        ]);
        expect(screen.getAllByText("Inside the dialog")).toHaveLength(1);
        // Its place is measured against the dialog's view, so that is where its box is - and
        // there is none at the level of the panel's view.
        const dialogView = document.querySelector("iframe")?.parentElement;
        expect(dialogView?.querySelector("div[style*='absolute']")).not.toBeNull();
        expect(container.querySelector("div[style*='absolute']")).toBeNull();
    });
});
