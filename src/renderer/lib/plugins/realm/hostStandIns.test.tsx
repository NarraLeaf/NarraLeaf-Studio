// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetWindowOverlayHostForTests } from "@/lib/components/layout/windowOverlayHost";
import { FRAME_FOCUS_AT_WILL } from "./frameFocus";
import { DRAWN_FOR_ATTRIBUTE, REALM_MENU_MAX_ROWS, REALM_STANDIN_ICONS_MAX_LENGTH, StandInLayer, clampToFrame, sanitizeStandIn, standInOwner, standInTitle, type StandInState } from "./hostStandIns";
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

    it("draws many rows of one icon from one image, and only so much of many different ones", () => {
        const icon = vi.fn((raw: unknown) => (raw as { svg: string }).svg.slice(0, 8));
        const folder = { svg: `<svg>${"x".repeat(16_000)}</svg>` };
        const same = sanitizeStandIn(ask("select", { options: Array.from({ length: 1000 }, (_, index) => ({ value: index, icon: { ...folder } })) }), icon).state;
        expect(icon).toHaveBeenCalledTimes(1);
        expect((same.props as { options: Array<{ icon: unknown }> }).options.every(option => option.icon !== undefined)).toBe(true);

        icon.mockClear();
        const each = (index: number) => ({ svg: `<svg>${index}${"x".repeat(16_000)}</svg>` });
        const different = sanitizeStandIn(ask("contextMenu", {
            position: { x: 0, y: 0 },
            items: Array.from({ length: 100 }, (_, index) => ({ id: `r${index}`, label: "row", icon: each(index) })),
        }), icon).state;
        const rows = (different.props as { items: Array<{ icon: unknown; label: string }> }).items;
        expect(icon.mock.calls.length).toBeLessThanOrEqual(REALM_STANDIN_ICONS_MAX_LENGTH / 16_000);
        // The rows are all there; what is past the limit goes without its icon.
        expect(rows).toHaveLength(100);
        expect(rows[0]!.icon).toBeDefined();
        expect(rows[99]!.icon).toBeUndefined();
        // And a select says so when what an option stands for is a document rather than a key.
        expect(() => sanitizeStandIn(ask("select", { options: [{ value: "x".repeat(5000) }] }), icon)).toThrow(/longer than/);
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
        // A menu is something to choose from at a glance: fewer rows than a list has options, and
        // rows of a length that fits one.
        const flat = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `r${index}`, label: "w".repeat(400) }));
        expect(() => sanitizeStandIn(ask("contextMenu", { position: { x: 0, y: 0 }, items: flat(REALM_MENU_MAX_ROWS + 1) }), noIcon)).toThrow(/more rows/);
        const menu = sanitizeStandIn(ask("contextMenu", { position: { x: 0, y: 0 }, items: flat(REALM_MENU_MAX_ROWS) }), noIcon).state;
        expect((menu.props as { items: Array<{ label: string }> }).items[0]!.label).toHaveLength(120);
        // A row's tooltip is one paragraph: Studio's tooltips keep the line breaks they are given.
        const tipped = sanitizeStandIn(ask("contextMenu", { position: { x: 0, y: 0 }, items: [{ id: "a", label: "A", tooltip: "one\n\n\ntwo\r\nthree" }] }), noIcon).state;
        expect((tipped.props as { items: Array<{ tooltip: string }> }).items[0]!.tooltip).toBe("one two three");
        const options = sanitizeStandIn(ask("select", { options: [{ value: 1, label: "w".repeat(400), secondaryLabel: "s".repeat(400) }] }), noIcon).state;
        expect((options.props as { options: Array<{ label: string; secondaryLabel: string }> }).options[0]).toMatchObject({ label: "w".repeat(120), secondaryLabel: "s".repeat(120) });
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
        // With no frame to hold it to, a rectangle is not passed on as it came.
        expect(clampToFrame({ x: 250, y: 190, width: 120, height: 28 }, undefined)).toBeNull();
        expect(clampToFrame({ x: 250, y: 190, width: 120, height: 28 }, null)).toBeNull();
    });

    it("tells the asset picker a family of model Studio has, or none", () => {
        const family = (value: unknown) =>
            (sanitizeStandIn(ask("assetSelector", { assetType: "image", modelFamily: value }), noIcon).state.props as { modelFamily?: string }).modelFamily;
        expect(family("live2d")).toBe("live2d");
        expect(family("spine")).toBe("spine");
        expect(family("anything at all")).toBeUndefined();
        expect(family({ toString: () => "live2d" })).toBeUndefined();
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
        const box = container.querySelector<HTMLElement>("div[style*='left:']");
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
        const box = container.querySelector<HTMLElement>("div[style*='left:']")!;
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
        const box = container.querySelector<HTMLElement>("div[style*='left:']")!;
        expect(box.style.visibility).toBe("hidden");
        expect(screen.getByDisplayValue("File")).toBeTruthy();
    });

    it("keeps what it draws in a box inside the frame's rectangle, and out of the frame's way", () => {
        // A field on the frame's last pixel: its place is inside the frame, and the field Studio
        // draws there is as tall as Studio's field is.
        const { container } = layer([
            state("wordsField", { text: "File", key: null }, { rect: { x: 10, y: 399, width: 200, height: 0 } }),
            { ...state("select", { value: "a", options: [{ value: "a", label: "Alpha" }] }, { rect: { x: 0, y: 399, width: 100, height: 0 } }), id: 8 },
            { ...state("alert", { message: "Saved." }), id: 9 },
        ]);
        const holder = container.querySelector<HTMLElement>("[data-nl-standin-boxes]")!;
        expect(holder.style.position).toBe("absolute");
        expect(holder.style.inset).toBe("0px");
        expect(holder.style.overflow).toBe("hidden");
        // Both boxes are inside it...
        expect(holder.contains(screen.getByDisplayValue("File"))).toBe(true);
        expect(holder.querySelectorAll(":scope > div")).toHaveLength(2);
        // ...and it takes no press meant for the view under it, while the boxes take their own.
        expect(holder.style.pointerEvents).toBe("none");
        for (const box of holder.querySelectorAll<HTMLElement>(":scope > div")) {
            expect(box.style.pointerEvents).toBe("auto");
        }
        // A dialog is not drawn in the view's rectangle, and is not held to it.
        expect(holder.contains(screen.getByText("Saved."))).toBe(false);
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

    it("takes whether a dialog was asked for from Studio alone, and settles it when the dialog opens", () => {
        const props = { title: "Edit achievement" };
        // Said by the plugin's frame, it is not in what Studio keeps of the request at all.
        expect(state("dialog", props, { asked: true })).not.toHaveProperty("asked");
        const asked: StandInState = { ...state("dialog", props), asked: true };
        // What the frame's `allow` said each time it was given an address: that is when it counts.
        const saidWhenAddressed: Array<string | null> = [];
        const address = vi.spyOn(HTMLIFrameElement.prototype, "src", "set").mockImplementation(function (this: HTMLIFrameElement, value: string) {
            saidWhenAddressed.push(this.getAttribute("allow"));
            this.setAttribute("src", value);
        });
        const again = (standIn: StandInState) => (
            <div style={{ position: "relative" }}>
                <StandInLayer standIns={[standIn]} origin={{ current: document.createElement("iframe") }} emit={vi.fn()} viewUrl={VIEW_URL} registerDialog={vi.fn()} />
            </div>
        );
        try {
            const first = layer([asked]);
            const frame = document.querySelector("iframe");
            // A dialog the author asked for is the plugin's to put focus in: its first field, say.
            expect(frame?.getAttribute("allow")).toBe(FRAME_FOCUS_AT_WILL);
            // What a later update of the dialog says of it changes neither the frame nor its word.
            first.rerender(again({ ...asked, asked: false }));
            expect(document.querySelector("iframe")).toBe(frame);
            expect(frame?.getAttribute("allow")).toBe(FRAME_FOCUS_AT_WILL);
            // Said before the address every time, never after: after, it does not take.
            expect(saidWhenAddressed.length).toBeGreaterThan(0);
            expect(new Set(saidWhenAddressed)).toEqual(new Set([FRAME_FOCUS_AT_WILL]));
            first.unmount();

            // And one nobody asked for does not become one that was by being shown again.
            saidWhenAddressed.length = 0;
            const second = layer([{ ...asked, asked: false }]);
            second.rerender(again(asked));
            expect(document.querySelector("iframe")?.hasAttribute("allow")).toBe(false);
            expect(new Set(saidWhenAddressed)).toEqual(new Set([null]));
        } finally {
            address.mockRestore();
        }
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
        // Nothing said it was asked for: the plugin's code does not put focus in it unbidden.
        expect(frame.hasAttribute("allow")).toBe(false);
        expect(frame.getAttribute("src")).toBe(VIEW_URL);
        expect(frame.parentElement?.style.height).toBe("240px");
        expect(registerDialog).toHaveBeenCalledWith(7, expect.objectContaining({ frame }));
        expect(emit).not.toHaveBeenCalled();
        fireEvent.load(frame);
        expect(emit).toHaveBeenCalledWith(7, "ready", frame.name);
    });

    it("says whose dialog it is, in the frame the plugin cannot draw over", () => {
        layer([
            state("dialog", { title: "Edit achievement", contentHeight: 100 }),
            { ...state("confirm", { message: "Sure?" }), id: 8 },
            { ...state("alert", { title: "Steam Achievements", message: "Saved." }), id: 9 },
        ], vi.fn(), "Steam Achievements");
        // Not part of the title, which is the plugin's words and could say anything: an element
        // of its own beside it, on every dialog.
        const owners = [...document.querySelectorAll("[data-dialog-owner]")];
        expect(owners.map(owner => owner.textContent)).toEqual(["Steam Achievements", "Steam Achievements", "Steam Achievements"]);
        const heading = screen.getByText("Edit achievement").closest("h2")!;
        expect(heading.querySelector("[data-dialog-owner]")).not.toBeNull();
        expect(screen.getByText("Edit achievement").hasAttribute("data-dialog-owner")).toBe(false);
        // Its own name as the title is the name, once.
        expect(screen.getAllByText("Steam Achievements")).toHaveLength(3);
        expect(standInTitle("WakaTime", "WakaTime")).toBeUndefined();
        expect(standInTitle("Edit", "WakaTime")).toBe("Edit");
        expect(standInTitle("Edit", undefined)).toBe("Edit");
    });

    it("does not take a plugin's name as written", () => {
        expect(standInOwner("Steam Achievements", "com.example.steam")).toBe("Steam Achievements");
        expect(standInOwner("  Steam\n Achievements ", "com.example.steam")).toBe("Steam Achievements");
        expect(standInOwner("n".repeat(500), "com.example.steam")).toHaveLength(80);
        expect(standInOwner(undefined, undefined)).toBeUndefined();
        // A name that draws nothing is no name: the id, which is not free text, stands in.
        expect(standInOwner("  ", "com.example.steam")).toBe("com.example.steam");
        expect(standInOwner("\u200B\u200B\uFEFF", "com.example.steam")).toBe("com.example.steam");
        // Nor one that turns itself around to read as something else.
        expect(standInOwner("\u202EoidutS faeLarraN", "com.example.steam")).toBe("oidutS faeLarraN");
        expect(standInOwner("Steam\u200B Achieve\u2066ments", "com.example.steam")).toBe("Steam Achievements");
        // And never Studio's own, however it is spelled out.
        for (const own of ["NarraLeaf Studio", "narraleaf  studio", "Narra\u200BLeaf Studio", "NarraLeaf-Studio", "\uFF2EarraLeaf Studio", "NarraLeaf", "Studio", "NarraLeaf Studio Update"]) {
            expect(standInOwner(own, "com.example.steam")).toBe("com.example.steam");
        }
        // The plugin's own words are its own, but they do not run backwards either.
        expect(standInTitle("\u202EevaS", "Steam Achievements")).toBe("evaS");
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

describe("where what floats over the window for a plugin is drawn", () => {
    afterEach(() => resetWindowOverlayHostForTests());

    /** A window: its root, a panel in it, and in the panel a plugin's view with what it asked for. */
    function windowed(standIns: StandInState[], size = { width: 300, height: 200 }) {
        const frame = document.createElement("iframe");
        Object.defineProperty(frame, "clientWidth", { value: size.width });
        Object.defineProperty(frame, "clientHeight", { value: size.height });
        const origin = { current: frame };
        const utils = render(
            <div data-nl-window-root="">
                <div data-testid="panel" style={{ position: "relative" }}>
                    <StandInLayer standIns={standIns} origin={origin} emit={vi.fn()} viewUrl={VIEW_URL} registerDialog={vi.fn()} drawnFor="plugin-7" />
                </div>
            </div>,
        );
        return { ...utils, root: utils.container.firstElementChild as HTMLElement };
    }
    const state = (kind: string, props: Record<string, unknown>, more: Record<string, unknown> = {}) =>
        sanitizeStandIn(ask(kind, props, more), noIcon).state;
    const MENU = { position: { x: 5, y: 5 }, items: [{ id: "rename", label: "Rename", submenu: [{ id: "deep", label: "Deeper" }] }] };

    it("puts a menu and a list in a layer inside the window, ranked under Studio's dialogs and title bar", () => {
        const { root } = windowed([
            state("contextMenu", MENU),
            { ...state("select", { value: "a", options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }] }), id: 8 },
        ]);
        const menu = document.querySelector<HTMLElement>("[data-context-menu='true']")!;
        const list = screen.getByText("Beta");
        for (const floating of [menu, list]) {
            const guest = floating.closest<HTMLElement>(".nl-guest-layer");
            // Not on the body, which is above everything in the window - title bar and dialogs
            // included - and is where Studio's own menus go.
            expect(guest).not.toBeNull();
            expect(guest!.parentElement).toBe(root);
            // A box of no size with a rank of its own: whatever z-index is inside stays inside.
            expect(guest!.style.position).toBe("fixed");
            expect(guest!.style.width).toBe("0px");
            expect(Number(guest!.style.zIndex)).toBeLessThan(50);
            expect(guest!.getAttribute(DRAWN_FOR_ATTRIBUTE)).toBe("plugin-7");
        }
        expect(document.querySelector("body > [data-context-menu='true']")).toBeNull();
        // A submenu is a menu like any other, and lands in the same place.
        fireEvent.mouseEnter(screen.getByText("Rename"));
        fireEvent.click(screen.getByText("Rename"));
        const deeper = screen.queryByText("Deeper");
        if (deeper) {
            expect(deeper.closest(".nl-guest-layer")).not.toBeNull();
        }
    });

    it("puts what was opened from inside a dialog straight after that dialog, at the dialog's rank", () => {
        windowed([
            state("dialog", { title: "Edit achievement", contentHeight: 100 }),
            { ...state("select", { options: [{ value: "x", label: "Inside the dialog" }] }, { within: 7 }), id: 8 },
        ]);
        const guest = screen.getByText("Inside the dialog").closest<HTMLElement>(".nl-guest-layer")!;
        const dialog = document.querySelector("iframe[name^='nls-plugin-dialog-']")!.closest(".nl-window-content-layer")!;
        // Above the dialog it belongs to; a dialog opened after this one is mounted after both.
        expect(guest.previousElementSibling).toBe(dialog);
        expect(guest.parentElement).toBe(dialog.parentElement);
        expect(guest.style.zIndex).toBe("50");
    });

    it("lets a combobox's list out of the box its field is drawn in, into that same layer", () => {
        const { root } = windowed([state("combobox", { value: "a", options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }] })]);
        const field = root.querySelector("input")!;
        fireEvent.focus(field);
        const guest = screen.getByText("Beta").closest<HTMLElement>(".nl-guest-layer");
        expect(guest?.parentElement).toBe(root);
        // Whose it is stays readable on it, as on every list drawn for a plugin.
        expect(guest!.getAttribute(DRAWN_FOR_ATTRIBUTE)).toBe("plugin-7");
        expect(guest!.contains(field)).toBe(false);
    });

    it("takes the layer away with what was drawn in it", () => {
        const { unmount } = windowed([state("contextMenu", MENU)]);
        expect(document.querySelectorAll(".nl-guest-layer")).toHaveLength(1);
        unmount();
        expect(document.querySelectorAll(".nl-guest-layer")).toHaveLength(0);
    });

    it("holds the rectangle a menu opens beside to the view, as it holds the point it opens at", () => {
        // A menu is placed against its anchor - to the anchor's left when there is no room on the
        // right - so an anchor anywhere in the window would be the menu anywhere in the window.
        windowed([state("contextMenu", { ...MENU, anchorRect: { left: 5000, top: 5000, width: 10, height: 10 } })]);
        const menu = document.querySelector<HTMLElement>("[data-context-menu='true']")!;
        expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(300);
        expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(200);
    });
});
