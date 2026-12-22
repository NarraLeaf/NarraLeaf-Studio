// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RealmStandInShow } from "../protocol";
import {
    AlertModal,
    AssetSelector,
    Combobox,
    ConfirmModal,
    ContextMenu,
    Modal,
    RealmViewContext,
    Select,
    WordsField,
    connectStandIns,
    useContextMenu,
    type DialogSurface,
} from "./standIns";

/** Studio, as the frame's components see it: records what is asked, and lets a test answer. */
function studio() {
    const shown: RealmStandInShow[] = [];
    const hidden: Array<[number, number]> = [];
    const listeners = new Map<number, (name: string, args: unknown[]) => void>();
    const surfaces: Array<DialogSurface & { released: boolean }> = [];
    let next = 1;
    connectStandIns({
        nextId: () => next++,
        show: request => void shown.push(request),
        hide: (view, standIn) => void hidden.push([view, standIn]),
        listen: (standIn, handler) => {
            listeners.set(standIn, handler);
            return () => void listeners.delete(standIn);
        },
        icon: node => (React.isValidElement(node) ? { svg: "<svg/>" } : undefined),
        adoptDialog: () => {
            const doc = document.implementation.createHTMLDocument("dialog");
            const root = doc.createElement("div");
            doc.body.append(root);
            const surface = { root, document: doc, released: false, release: () => void (surface.released = true) };
            surfaces.push(surface);
            return surface;
        },
    });
    const tell = (standIn: number, name: string, ...args: unknown[]) => act(() => listeners.get(standIn)?.(name, args));
    return { shown, hidden, listeners, surfaces, tell, last: () => shown[shown.length - 1] };
}

/** Lets what was queued behind React's pass run: a stand-in is sent once the pass is over. */
const settle = () => act(async () => {
    await Promise.resolve();
});

/** One view, as the frame's renderer provides it: the same object for as long as the view is up. */
const VIEW = { view: 3, document };

function inView(children: React.ReactNode) {
    return render(<RealmViewContext.Provider value={VIEW}>{children}</RealmViewContext.Provider>);
}

afterEach(() => {
    cleanup();
    connectStandIns(null);
});

const OPTIONS = [
    { value: "a", label: "Alpha", icon: <svg /> },
    { value: "b", label: "Beta", secondaryLabel: "second" },
];

describe("a select in a plugin's view", () => {
    it("draws its closed state itself, and asks Studio for the list while it is open", async () => {
        const host = studio();
        const onChange = vi.fn();
        inView(<Select options={OPTIONS} value="a" onChange={onChange} ariaLabel="Kind" className="fixed" />);
        const trigger = screen.getByRole("button", { name: "Kind" });
        expect(trigger.textContent).toContain("Alpha");
        expect(host.shown).toHaveLength(0);

        fireEvent.click(trigger);
        await settle();
        expect(host.shown).toHaveLength(1);
        expect(host.last()).toMatchObject({
            view: 3,
            standIn: 1,
            kind: "select",
            rect: { x: 0, y: 0, width: 0, height: 0 },
            props: {
                value: "a",
                size: "md",
                variant: "default",
                options: [
                    // The icon crossed as what it looks like; no element and no function did.
                    { value: "a", label: "Alpha", icon: { svg: "<svg/>" } },
                    { value: "b", label: "Beta", secondaryLabel: "second", icon: undefined },
                ],
            },
        });
        // Nothing that could carry code or styling of the plugin's choosing.
        expect(JSON.stringify(host.last())).not.toContain("fixed");
        expect(Object.values(host.last()!.props).some(value => typeof value === "function")).toBe(false);

        await host.tell(1, "change", "b");
        expect(onChange).toHaveBeenCalledWith("b");
        expect(host.hidden).toHaveLength(0);
        await host.tell(1, "close");
        expect(host.hidden).toEqual([[3, 1]]);
        expect(host.listeners.size).toBe(0);

        // Opened again, it is a new stand-in: Studio never mistakes it for the one it closed.
        fireEvent.click(trigger);
        await settle();
        expect(host.last()).toMatchObject({ standIn: 2, kind: "select", props: { value: "a" } });
    });

    it("sends the list again when it changes while open, and only then", async () => {
        const host = studio();
        const { rerender } = inView(<Select options={OPTIONS} value="a" />);
        fireEvent.click(screen.getByRole("button"));
        await settle();
        const again = (value: string, options = OPTIONS) =>
            rerender(<RealmViewContext.Provider value={VIEW}><Select options={options} value={value} /></RealmViewContext.Provider>);
        // A new array and new handlers with the same contents: what a component passes on every render.
        again("a", OPTIONS.map(option => ({ ...option })));
        await settle();
        expect(host.shown).toHaveLength(1);
        again("b");
        await settle();
        expect(host.shown).toHaveLength(2);
        expect(host.last()).toMatchObject({ standIn: 1, props: { value: "b" } });
    });

    it("takes focus back on its trigger when the list closes, so the keyboard can open it again", async () => {
        const host = studio();
        inView(<Select options={OPTIONS} value="a" ariaLabel="Kind" />);
        const trigger = screen.getByRole("button", { name: "Kind" });
        fireEvent.click(trigger);
        await settle();
        // Studio's list has focus while it is open; here that is: nothing in the view does.
        (document.activeElement as HTMLElement | null)?.blur();
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        await host.tell(1, "close");
        expect(document.activeElement).toBe(trigger);
        vi.restoreAllMocks();
    });

    it("leaves focus alone when the author has put it elsewhere in the view", async () => {
        const host = studio();
        inView(<><Select options={OPTIONS} value="a" ariaLabel="Kind" /><input aria-label="Other" /></>);
        fireEvent.click(screen.getByRole("button", { name: "Kind" }));
        await settle();
        const other = screen.getByRole("textbox", { name: "Other" });
        other.focus();
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        await host.tell(1, "close");
        expect(document.activeElement).toBe(other);
        vi.restoreAllMocks();
    });

    it("takes focus back when it returns to the view a moment later, and not when it returns long after", async () => {
        const host = studio();
        inView(<><Select options={OPTIONS} value="a" ariaLabel="Kind" /><Select options={OPTIONS} value="b" ariaLabel="Other kind" /></>);
        const [first, second] = [screen.getByRole("button", { name: "Kind" }), screen.getByRole("button", { name: "Other kind" })];
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        // Focus is in Studio's page, where the list is, for as long as this test closes lists.
        vi.spyOn(document, "hasFocus").mockReturnValue(false);
        try {
            // It is still there as the list closes, and comes back to the view after.
            fireEvent.click(first);
            await settle();
            (document.activeElement as HTMLElement | null)?.blur();
            await host.tell(1, "close");
            expect(document.activeElement).not.toBe(first);
            vi.advanceTimersByTime(200);
            act(() => void window.dispatchEvent(new Event("focus")));
            expect(document.activeElement).toBe(first);

            // The same, with the author back long after: that focus is for something else.
            fireEvent.click(second);
            await settle();
            (document.activeElement as HTMLElement | null)?.blur();
            await host.tell(2, "close");
            vi.advanceTimersByTime(5000);
            act(() => void window.dispatchEvent(new Event("focus")));
            expect(document.activeElement).not.toBe(second);
        } finally {
            vi.useRealTimers();
            vi.restoreAllMocks();
        }
    });

    it("leaves nothing waiting once the list is gone", async () => {
        // What waits outlives the view it waits for: a timer that fires after the view's window
        // was taken down has nothing left to speak to.
        const host = studio();
        inView(<Select options={OPTIONS} value="a" ariaLabel="Kind" />);
        fireEvent.click(screen.getByRole("button", { name: "Kind" }));
        await settle();
        (document.activeElement as HTMLElement | null)?.blur();
        vi.spyOn(document, "hasFocus").mockReturnValue(false);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        try {
            await host.tell(1, "close");
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
            vi.restoreAllMocks();
        }
    });

    it("closes when the view scrolls, which would move the trigger from under the list", async () => {
        const host = studio();
        inView(<Select options={OPTIONS} value="a" />);
        fireEvent.click(screen.getByRole("button"));
        await settle();
        act(() => {
            document.dispatchEvent(new Event("scroll"));
        });
        expect(host.hidden).toEqual([[3, 1]]);
    });

    it("does nothing where there is no view to draw over", async () => {
        const host = studio();
        render(<Select options={OPTIONS} value="a" />);
        fireEvent.click(screen.getByRole("button"));
        await settle();
        expect(host.shown).toHaveLength(0);
    });

    it("opens a combobox on a press or a key, and not on focus alone", async () => {
        const host = studio();
        inView(<Combobox options={OPTIONS} value="b" filterOptions={false} />);
        const field = screen.getByRole("textbox") as HTMLInputElement;
        expect(field.value).toBe("Beta");
        fireEvent.focus(field);
        await settle();
        expect(host.shown).toHaveLength(0);
        expect(field.className).not.toContain("opacity-0");
        fireEvent.keyDown(field, { key: "ArrowDown" });
        await settle();
        expect(host.last()).toMatchObject({ kind: "combobox", props: { value: "b", filterOptions: false } });
        // Studio's field is clear and lies over this one: what was chosen is not read through it.
        expect(field.className).toContain("opacity-0");
    });

    it("leaves a key an input method is using alone", async () => {
        const host = studio();
        inView(<Combobox options={OPTIONS} value="b" filterOptions={false} />);
        const field = screen.getByRole("textbox") as HTMLInputElement;
        // Enter confirming a conversion, as Chromium marks it both ways.
        fireEvent.keyDown(field, { key: "Enter", isComposing: true });
        fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
        await settle();
        expect(host.shown).toHaveLength(0);
        fireEvent.keyDown(field, { key: "Enter" });
        await settle();
        expect(host.last()).toMatchObject({ kind: "combobox" });
    });
});

describe("a context menu in a plugin's view", () => {
    function Rows({ onRename, onRemove }: { onRename(): void; onRemove(): void }) {
        const { menuState, showMenu, hideMenu } = useContextMenu();
        return (
            <div data-testid="row" onContextMenu={showMenu}>
                row
                <ContextMenu
                    visible={menuState.visible}
                    position={menuState.position}
                    onClose={hideMenu}
                    items={[
                        { id: "rename", label: "Rename", icon: <svg />, onClick: onRename },
                        { id: "sep", separator: true },
                        { id: "more", label: "More", submenu: [{ id: "remove", label: "Remove", onClick: onRemove }] },
                    ]}
                />
            </div>
        );
    }

    it("draws nothing itself: Studio is asked for the menu, and names the chosen row by its id", async () => {
        const host = studio();
        const onRename = vi.fn();
        const onRemove = vi.fn();
        const { container } = inView(<Rows onRename={onRename} onRemove={onRemove} />);
        fireEvent.contextMenu(screen.getByTestId("row"), { clientX: 40, clientY: 60 });
        await settle();
        expect(container.textContent).toBe("row");
        expect(host.last()).toMatchObject({
            kind: "contextMenu",
            rect: null,
            props: {
                position: { x: 40, y: 60 },
                items: [
                    { id: "rename", label: "Rename", icon: { svg: "<svg/>" } },
                    { separator: true, id: "sep" },
                    { id: "more", label: "More", submenu: [{ id: "remove", label: "Remove" }] },
                ],
            },
        });
        expect(JSON.stringify(host.last())).not.toContain("onClick");

        await host.tell(1, "item", "remove");
        expect(onRemove).toHaveBeenCalledTimes(1);
        expect(onRename).not.toHaveBeenCalled();
        // A row Studio made up is nobody's.
        await host.tell(1, "item", "no-such-row");
        await host.tell(1, "close");
        expect(host.hidden).toEqual([[3, 1]]);
    });
});

describe("dialogs asked for from a plugin's view", () => {
    it("has Studio ask a question and act on the answer", async () => {
        const host = studio();
        const onConfirm = vi.fn();
        const onClose = vi.fn();
        const { container } = inView(
            <ConfirmModal isOpen onClose={onClose} onConfirm={onConfirm} title="Remove" message="Sure?" confirmText="Remove" />,
        );
        await settle();
        expect(container.textContent).toBe("");
        expect(host.last()).toMatchObject({
            kind: "confirm",
            rect: null,
            props: { title: "Remove", message: "Sure?", confirmText: "Remove", variant: "danger", isLoading: false },
        });
        await host.tell(1, "confirm");
        expect(onConfirm).toHaveBeenCalledTimes(1);
        await host.tell(1, "close");
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("has Studio tell the author something", async () => {
        const host = studio();
        const onClose = vi.fn();
        inView(<AlertModal isOpen onClose={onClose} message="Saved." />);
        await settle();
        expect(host.last()).toMatchObject({ kind: "alert", props: { message: "Saved." } });
        await host.tell(1, "close");
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("draws a dialog's contents into the view Studio put inside its dialog", async () => {
        const host = studio();
        const onClose = vi.fn();
        const dialog = (isOpen: boolean) => (
            <RealmViewContext.Provider value={VIEW}>
                <Modal isOpen={isOpen} onClose={onClose} title="Edit" size="lg" footer={<button>Save</button>}>
                    <p>Fields</p>
                    <Select options={OPTIONS} value="a" ariaLabel="Inside" />
                </Modal>
            </RealmViewContext.Provider>
        );
        const { container, rerender } = render(dialog(true));
        await settle();
        expect(host.last()).toMatchObject({ kind: "dialog", rect: null, props: { title: "Edit", size: "lg", contentHeight: 0 } });
        // Nothing is drawn until Studio's dialog is up, and nothing ever in the panel's own view.
        expect(host.surfaces).toHaveLength(0);

        await host.tell(1, "ready", "nls-plugin-dialog-1");
        const surface = host.surfaces[0]!;
        expect(surface.root.textContent).toContain("Fields");
        expect(surface.root.textContent).toContain("Save");
        expect(container.textContent).toBe("");

        // A select inside the dialog says so, so Studio draws its list inside the dialog too.
        const inner = surface.root.querySelector<HTMLElement>("button[aria-label='Inside']");
        act(() => inner?.click());
        await settle();
        expect(host.last()).toMatchObject({ kind: "select", view: 3, within: 1 });

        // Studio closed it: what was drawn in it is let go at once, whether or not the plugin
        // goes on to say the dialog is closed.
        await host.tell(1, "close");
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(surface.released).toBe(true);
        expect(surface.root.textContent).toBe("");
        rerender(dialog(false));
        await settle();
        expect(host.hidden).toContainEqual([3, 1]);
    });

    it("draws again when the dialog's view was loaded again, in the document that is there now", async () => {
        const host = studio();
        inView(<Modal isOpen onClose={() => undefined} title="Edit"><p>Fields</p></Modal>);
        await settle();
        await host.tell(1, "ready", "f");
        await host.tell(1, "ready", "f");
        expect(host.surfaces).toHaveLength(2);
        expect(host.surfaces[0]!.released).toBe(true);
        expect(host.surfaces[1]!.root.textContent).toContain("Fields");
    });
});

describe("a dialog opened from no view at all", () => {
    // An action has nothing to draw in. What a plugin does today is make a root of its own and
    // render a dialog there; in a frame that root is in a document nobody sees.
    it("is asked of Studio from the view that stands for no view", async () => {
        const host = studio();
        const onClose = vi.fn();
        render(<Modal isOpen onClose={onClose} title="WakaTime">body</Modal>);
        await settle();
        expect(host.last()).toMatchObject({ view: 0, kind: "dialog", rect: null, props: { title: "WakaTime" } });
        const id = host.last().standIn;
        await host.tell(id, "ready", "nls-plugin-dialog-1");
        // Its contents are drawn in the view Studio put inside its dialog, as from a view.
        expect(host.surfaces[0].root.textContent).toBe("body");
        await host.tell(id, "close");
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("can ask a question too, and still cannot put a list or a menu anywhere", async () => {
        const host = studio();
        render(
            <>
                <ConfirmModal isOpen onClose={() => undefined} onConfirm={() => undefined} title="Sure?" message="Really" />
                <Select value="a" options={OPTIONS} onChange={() => undefined} />
            </>,
        );
        await settle();
        fireEvent.click(screen.getByRole("button"));
        await settle();
        expect(host.shown.map(request => [request.view, request.kind])).toEqual([[0, "confirm"]]);
    });
});

describe("the asset picker asked for from a plugin's view", () => {
    it("is Studio's, anchored where the plugin says, and answers with what the author picked", async () => {
        const host = studio();
        const onConfirm = vi.fn();
        const onClose = vi.fn();
        function Field() {
            const anchor = React.useRef<HTMLButtonElement | null>(null);
            return (
                <>
                    <button ref={anchor}>Icon</button>
                    <AssetSelector
                        visible
                        assetType={"image" as never}
                        selectedIds={["one"]}
                        anchorRef={anchor}
                        title="Locked icon"
                        onClose={onClose}
                        onConfirm={onConfirm}
                    />
                </>
            );
        }
        inView(<Field />);
        await settle();
        expect(host.last()).toMatchObject({
            kind: "assetSelector",
            rect: { x: 0, y: 0, width: 0, height: 0 },
            props: { assetType: "image", multiple: false, selectedIds: ["one"], title: "Locked icon" },
        });
        const picked = [{ id: "two", name: "badge.png" }];
        await host.tell(1, "confirm", picked);
        expect(onConfirm).toHaveBeenCalledWith(picked);
        await host.tell(1, "close");
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe("the words field in a plugin's view", () => {
    const field = (value: { text: string; key: string | null }, onChange: (next: unknown) => void, more: Record<string, unknown> = {}) => (
        <RealmViewContext.Provider value={VIEW}>
            <div id="scroller" style={{ overflowY: "auto" }}>
                <WordsField value={value} onChange={onChange} draftResetKey="row-1" {...more} />
            </div>
        </RealmViewContext.Provider>
    );
    const space = (container: HTMLElement) => container.querySelector<HTMLElement>("#scroller > div")!;

    it("keeps a space for Studio's field, and tells Studio what it says", async () => {
        const host = studio();
        const onChange = vi.fn();
        const { container, rerender, unmount } = render(field({ text: "File", key: null }, onChange));
        await settle();
        expect(host.last()).toMatchObject({
            view: 3,
            standIn: 1,
            kind: "wordsField",
            rect: { x: 0, y: 0, width: 0, height: 0 },
            clip: { x: 0, y: 0, width: 0, height: 0 },
            props: { text: "File", key: null, multiline: false, disabled: false, draftResetKey: "row-1" },
        });
        // The view draws none of it: no box to type in, nothing to press.
        expect(container.querySelector("input, textarea, button")).toBeNull();

        await host.tell(1, "change", { text: "Datei", key: null });
        await host.tell(1, "change", { text: "File", key: "menu.file" });
        expect(onChange.mock.calls).toEqual([[{ text: "Datei", key: null }], [{ text: "File", key: "menu.file" }]]);
        // What is not a value is not passed on.
        await host.tell(1, "change", { text: 5, key: null });
        await host.tell(1, "change", { text: "x" });
        await host.tell(1, "change", null);
        expect(onChange).toHaveBeenCalledTimes(2);

        // New words, the same field: Studio keeps what is being typed in it.
        rerender(field({ text: "Datei", key: null }, onChange, { disabled: true }));
        await settle();
        expect(host.last()).toMatchObject({ standIn: 1, props: { text: "Datei", disabled: true } });
        expect(host.hidden).toEqual([]);

        unmount();
        expect(host.hidden).toEqual([[3, 1]]);
    });

    it("is as tall as Studio says its field is", async () => {
        const host = studio();
        const { container } = render(field({ text: "File", key: "menu.file" }, vi.fn()));
        await settle();
        const before = space(container).style.height;
        expect(before).toMatch(/^\d+px$/);
        await host.tell(1, "size", 131.2);
        expect(space(container).style.height).toBe("132px");
        for (const bad of [0, -4, Number.NaN, "tall", null]) {
            await host.tell(1, "size", bad);
        }
        expect(space(container).style.height).toBe("132px");
        await host.tell(1, "size", 99_999);
        expect(space(container).style.height).toBe("600px");
    });

    it("says where it is again when it has moved, and how much of it the view shows", async () => {
        const host = studio();
        const { container } = render(field({ text: "File", key: null }, vi.fn()));
        await settle();
        const sent = host.shown.length;
        const scroller = container.querySelector<HTMLElement>("#scroller")!;
        const rect = (x: number, y: number, width: number, height: number) =>
            ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;
        vi.spyOn(space(container), "getBoundingClientRect").mockReturnValue(rect(16, -20, 200, 68));
        vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(rect(0, 0, 232, 300));
        await vi.waitFor(() => expect(host.shown.length).toBeGreaterThan(sent));
        expect(host.last()).toMatchObject({
            standIn: 1,
            rect: { x: 16, y: -20, width: 200, height: 68 },
            // Twenty pixels of it are above what the scrolling box shows.
            clip: { x: 16, y: 0, width: 200, height: 48 },
        });
        // Left where it is, nothing more is said.
        const settled = host.shown.length;
        await new Promise(resolve => setTimeout(resolve, 80));
        expect(host.shown.length).toBe(settled);
    });

    it("scrolls the view when the wheel is turned over Studio's field", async () => {
        const host = studio();
        const { container } = render(field({ text: "File", key: null }, vi.fn()));
        await settle();
        const scroller = container.querySelector<HTMLElement>("#scroller")!;
        Object.defineProperty(scroller, "scrollHeight", { value: 900 });
        Object.defineProperty(scroller, "clientHeight", { value: 300 });
        const scrollBy = vi.fn();
        (scroller as unknown as { scrollBy: unknown }).scrollBy = scrollBy;
        await host.tell(1, "wheel", 0, 40);
        expect(scrollBy).toHaveBeenCalledWith(0, 40);
        await host.tell(1, "wheel", "far", 40);
        expect(scrollBy).toHaveBeenCalledTimes(1);
    });
});
