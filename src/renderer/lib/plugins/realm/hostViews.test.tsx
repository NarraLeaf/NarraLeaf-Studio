// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAuthorInput } from "./authorInput";
import { DRAWN_FRAME_ATTRIBUTE, FRAME_FOCUS_AT_WILL } from "./frameFocus";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { PluginAmbientLayers, createPluginViewHost, sanitizeTip } from "./hostViews";
import { TOOLTIP_BUBBLE_CLASS, setTooltipDelay } from "@/lib/tooltip";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_AMBIENT_VIEW,
    REALM_STANDINS_PER_VIEW,
    REALM_WORDS_FIELDS_PER_VIEW,
    REALM_STANDIN_EVENT,
    REALM_STANDIN_HIDE,
    REALM_STANDIN_SHOW,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_FREEZE,
    REALM_VIEW_KEY,
    REALM_VIEW_MOUNT,
    REALM_TIP_MAX_LENGTH,
    REALM_VIEW_TIP,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmViewMount,
} from "./protocol";

const VIEW_URL = "app://pf-0123456789abcdef0123456789abcdef/view.html";

const open: RealmEndpoint[] = [];

/** What Studio's freeze hook answers where the view is drawn; a test changes it and renders again. */
let freeze = { frozen: false, reason: "" };

/** Studio's view host on one end, and on the other a stand-in for the plugin's frame that records what it is told. */
function connect(options: { refuseMount?: string } = {}) {
    const channel = new MessageChannel();
    const hostEndpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, { label: "host" });
    const frameEndpoint = createRealmEndpoint(channel.port2 as unknown as RealmPort, { label: "frame" });
    open.push(hostEndpoint, frameEndpoint);
    const told: Array<[string, ...unknown[]]> = [];
    frameEndpoint.expose({
        [REALM_VIEW_MOUNT]: (request: RealmViewMount) => {
            told.push(["mount", request]);
            if (options.refuseMount) {
                throw new Error(options.refuseMount);
            }
        },
        [REALM_VIEW_UPDATE]: (view: number, props: unknown) => void told.push(["update", view, props]),
        [REALM_VIEW_UNMOUNT]: (view: number) => void told.push(["unmount", view]),
        [REALM_VIEW_APPEARANCE]: (appearance: unknown) => void told.push(["appearance", appearance]),
        [REALM_STANDIN_EVENT]: (standIn: number, name: string, args: unknown[]) => void told.push(["event", standIn, name, args]),
        [REALM_VIEW_FREEZE]: (view: number, next: unknown) => void told.push(["freeze", view, next]),
    });
    // What the main process would report of the author's input, said here by the test.
    const input = createAuthorInput();
    const acts = { count: 0 };
    const views = createPluginViewHost(hostEndpoint, VIEW_URL, { useFreeze: () => freeze, input, onAuthorAct: () => void (acts.count += 1) });
    hostEndpoint.expose(views.methods);
    const heard = (kind: string) => told.filter(entry => entry[0] === kind);
    return { views, hostEndpoint, frameEndpoint, told, heard, input, acts };
}

/**
 * The stand-in as the workspace uses it: with whatever props a panel, a tab or a preview is given.
 */
function standIn(views: ReturnType<typeof createPluginViewHost>, ref: number, label: string, place = "panel:com.example.demo.panel") {
    return views.component(ref, label, place) as React.FunctionComponent<Record<string, unknown>>;
}

function frameOf(container: HTMLElement): HTMLIFrameElement {
    const frame = container.querySelector("iframe");
    if (!frame) {
        throw new Error("no view frame was rendered");
    }
    return frame;
}

afterEach(() => {
    cleanup();
    for (const endpoint of open.splice(0)) {
        endpoint.close("test over");
    }
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
    freeze = { frozen: false, reason: "" };
    vi.restoreAllMocks();
});

describe("the frame Studio puts where a framed plugin's component goes", () => {
    it("is on the plugin's origin, runs no script, and loads the document Studio serves", () => {
        const { views } = connect();
        const View = standIn(views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        // `allow-scripts` is absent: the document cannot run anything, whatever is put in it.
        expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
        expect(frame.getAttribute("src")).toBe(VIEW_URL);
        expect(frame.title).toBe("Achievements");
        expect(frame.name).toMatch(/^nls-plugin-view-/);
        // The plugin's code draws in it and can reach it: that code does not put the keyboard's
        // focus in it with the author's hands elsewhere. A frame of another origin cannot unless
        // its `allow` says it may.
        expect(frame.hasAttribute("allow")).toBe(false);
        // And put away with focus in it, the page can tell it from a frame that is on screen.
        expect(frame.hasAttribute(DRAWN_FRAME_ATTRIBUTE)).toBe(true);
    });

    it("tells the plugin's frame where to draw once the document has loaded, with the props and the window's look", async () => {
        const { views, heard } = connect();
        document.documentElement.className = "nl-studio";
        document.documentElement.style.setProperty("--nl-primary", "1 2 3");
        document.documentElement.lang = "zh-CN";
        const View = standIn(views, 3, "Achievements");
        const { container } = render(<View panelId="com.example.demo.panel" payload={{ tab: "all" }} />);
        const frame = frameOf(container);
        // Nothing is asked of the plugin before there is a document to draw in.
        expect(heard("mount")).toHaveLength(0);

        fireEvent.load(frame);
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const request = heard("mount")[0][1] as RealmViewMount;
        expect(request.frame).toBe(frame.name);
        expect(request.component).toBe(3);
        expect(request.props).toEqual({ panelId: "com.example.demo.panel", payload: { tab: "all" } });
        expect(request.appearance.className).toBe("nl-studio");
        expect(request.appearance.style).toContain("--nl-primary: 1 2 3");
        expect(request.appearance.lang).toBe("zh-CN");
    });

    it("sends new props, and only new ones", async () => {
        const { views, heard, frameEndpoint } = connect();
        const View = standIn(views, 1, "Tab");
        const { container, rerender } = render(<View tabId="t" active={true} />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const view = (heard("mount")[0][1] as RealmViewMount).view;

        rerender(<View tabId="t" active={true} />);
        rerender(<View tabId="t" active={false} />);
        await vi.waitFor(() => expect(heard("update")).toHaveLength(1));
        expect(heard("update")[0]).toEqual(["update", view, { tabId: "t", active: false }]);
        // A round trip, so anything else on its way has arrived.
        await frameEndpoint.call(REALM_VIEW_TIP, -1, null);
        expect(heard("update")).toHaveLength(1);
    });

    it("mounts again, under the same number, when the frame loads again", async () => {
        const { views, heard } = connect();
        const View = standIn(views, 1, "Tab");
        const { container } = render(<View tabId="t" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        // What moving the frame in the document does: it loads its document afresh.
        fireEvent.load(frame);
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(2));
        const [first, second] = heard("mount").map(entry => (entry[1] as RealmViewMount).view);
        expect(second).toBe(first);
    });

    it("tells the plugin when the view is gone", async () => {
        const { views, heard } = connect();
        const View = standIn(views, 1, "Tab");
        const { container, unmount } = render(<View tabId="t" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        unmount();
        await vi.waitFor(() => expect(heard("unmount")).toHaveLength(1));
        expect(heard("unmount")[0][1]).toBe((heard("mount")[0][1] as RealmViewMount).view);
    });

    it("shows Studio's own failure notice in place of a view whose component threw", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { views, heard, frameEndpoint } = connect();
        const View = standIn(views, 1, "Achievements");
        const { container } = render(<View panelId="p" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const view = (heard("mount")[0][1] as RealmViewMount).view;

        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_FAILED, view, "Cannot read properties of undefined");
        });
        expect(container.querySelector("iframe")).toBeNull();
        // Named by what the author knows it as; the plugin's own message is not put on screen.
        expect(container.textContent).toContain("Achievements");
        expect(container.textContent).not.toContain("Cannot read properties");
        expect(container.querySelector("button")).not.toBeNull();
    });

    it("shows the same notice when the plugin's frame cannot draw the view at all", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { views } = connect({ refuseMount: "The view's frame cannot be reached from the plugin's frame" });
        const View = standIn(views, 1, "Achievements");
        const { container } = render(<View panelId="p" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(container.querySelector("iframe")).toBeNull());
        expect(container.textContent).toContain("Achievements");
    });

    /** jsdom has no pointer: which frame it is in, is said here. */
    const pointerIn = (frame: Element | null) => {
        vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
            return selector === ":hover" ? this === frame : false;
        });
    };

    it("repeats a press inside a view on the frame, so what closes on a press elsewhere closes", async () => {
        const { views, heard, input } = connect();
        const View = standIn(views, 1, "Tab");
        const { container } = render(<View tabId="t" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const presses: EventTarget[] = [];
        const onPress = (event: Event): void => void presses.push(event.target as EventTarget);
        document.addEventListener("mousedown", onPress);
        try {
            pointerIn(frameOf(container));
            input.tell({ kind: "press" });
            expect(presses).toEqual([frameOf(container)]);
            // A press with the pointer somewhere else in the window is not one in this view.
            pointerIn(document.body);
            input.tell({ kind: "press" });
            expect(presses).toHaveLength(1);
        } finally {
            document.removeEventListener("mousedown", onPress);
        }
    });

    it("counts a press inside a view as a click on it, so the panel around it becomes the one in focus", async () => {
        const { views, heard, frameEndpoint, input } = connect();
        const View = standIn(views, 1, "Panel");
        const clicked = vi.fn();
        // As a dock does: it learns the author is working in a panel from a click inside it.
        const { container } = render(<div onClick={clicked}><View panelId="p" /></div>);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const view = (heard("mount")[0]![1] as RealmViewMount).view;
        pointerIn(frameOf(container));
        act(() => input.tell({ kind: "press" }));
        expect(clicked).toHaveBeenCalledTimes(1);
        // A press inside a dialog's contents is not a click on the panel underneath.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 9, kind: "dialog", rect: null, props: { title: "Edit" } });
        });
        const contents = document.querySelector<HTMLIFrameElement>("iframe[name^='nls-plugin-dialog-']");
        expect(contents).not.toBeNull();
        const pressedInDialog = vi.fn();
        contents!.addEventListener("mousedown", pressedInDialog);
        pointerIn(contents);
        act(() => input.tell({ kind: "press" }));
        expect(pressedInDialog).toHaveBeenCalledTimes(1);
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it("follows the window's look after the view is up", async () => {
        const { views, heard } = connect();
        const View = standIn(views, 1, "Tab");
        const { container } = render(<View tabId="t" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        document.documentElement.classList.add("nl-reduce-motion");
        await vi.waitFor(() => expect(heard("appearance").length).toBeGreaterThan(0));
        expect((heard("appearance").at(-1)?.[1] as { className: string }).className).toContain("nl-reduce-motion");
    });

    it("tells the view how long a tooltip waits, and again when the author changes it", async () => {
        const { views, heard } = connect();
        setTooltipDelay(350);
        const View = standIn(views, 1, "Tab");
        const { container } = render(<View tabId="t" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        expect((heard("mount")[0]![1] as RealmViewMount).appearance.tipDelay).toBe(350);
        setTooltipDelay(100);
        await vi.waitFor(() => expect(heard("appearance").length).toBeGreaterThan(0));
        expect((heard("appearance").at(-1)?.[1] as { tipDelay: number }).tipDelay).toBe(100);
        // Not after the plugin is gone.
        views.dispose();
        const before = heard("appearance").length;
        setTooltipDelay(200);
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(heard("appearance")).toHaveLength(before);
    });

    it("keeps one stand-in per component and place, and refuses a view that names no component", () => {
        const { views } = connect();
        expect(views.component(2, "Tab", "tab:a")).toBe(views.component(2, "Tab", "tab:a"));
        // One component may be a panel and any number of tabs: each place is a view of its own.
        expect(views.component(2, "Tab", "tab:a")).not.toBe(views.component(2, "Tab", "tab:b"));
        expect(views.component(2, "Tab", "tab:a")).not.toBe(views.component(2, "Tab", "panel:a"));
        expect(views.component(2, "Tab", "tab:a")).not.toBe(views.component(3, "Tab", "tab:a"));
        // What it is called is not what it is.
        expect(views.component(2, "Tab", "tab:a")).toBe(views.component(2, "Other words", "tab:a"));
        for (const bad of [undefined, null, "2", 0, -1, 1.5, {}, () => null]) {
            expect(() => views.component(bad, "x", "tab:a")).toThrow(/must name the component/);
        }
    });

    it("renames a view that is up where it stands, without taking it down", async () => {
        // A panel's title follows the editor language: the plugin registers the panel again with
        // the new words. The view on screen is the same view - the frame the author was reading
        // and had scrolled in - under a new name.
        const { views, heard } = connect();
        const View = standIn(views, 3, "Achievements", "panel:com.example.demo.panel");
        const Other = standIn(views, 3, "Achievements", "tab:com.example.demo.tab");
        const { container } = render(<><div id="panel"><View panelId="p" /></div><div id="tab"><Other /></div></>);
        const [panelFrame, tabFrame] = [...container.querySelectorAll("iframe")];
        fireEvent.load(panelFrame);
        fireEvent.load(tabFrame);
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(2));

        let Again!: typeof View;
        act(() => {
            Again = standIn(views, 3, "成就", "panel:com.example.demo.panel");
        });
        expect(Again).toBe(View);
        // The same frame, still in the document, called by the new words.
        expect(container.querySelector("#panel iframe")).toBe(panelFrame);
        expect(panelFrame.title).toBe("成就");
        expect(panelFrame.name).toBe((heard("mount")[0][1] as RealmViewMount).frame);
        // The tab drawn from the same component was not the one renamed.
        expect(tabFrame.title).toBe("Achievements");
        // And the plugin was asked to draw nothing again, and to take nothing down.
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(heard("mount")).toHaveLength(2);
        expect(heard("unmount")).toHaveLength(0);
    });

    it("draws nothing once the plugin is gone", () => {
        const { views } = connect();
        const View = standIn(views, 1, "Tab");
        views.dispose();
        const { container } = render(<View tabId="t" />);
        expect(container.innerHTML).toBe("");
    });
});

describe("whether a view's writing controls are off", () => {
    it("is told with the view, and again when it changes - and only then", async () => {
        freeze = { frozen: true, reason: "The project is frozen." };
        const { views, heard } = connect();
        const View = standIn(views, 3, "Achievements");
        const { container, rerender } = render(<View panelId="p" />);
        fireEvent.load(frameOf(container));
        await waitFor(() => expect(heard("mount")).toHaveLength(1));
        const mount = heard("mount")[0]![1] as RealmViewMount;
        expect(mount.freeze).toEqual({ frozen: true, reason: "The project is frozen." });

        rerender(<View panelId="p" />);
        freeze = { frozen: false, reason: "The project is frozen." };
        rerender(<View panelId="p" />);
        await waitFor(() => expect(heard("freeze")).toEqual([["freeze", mount.view, { frozen: false, reason: "The project is frozen." }]]));
    });
});

describe("what a plugin's view asks Studio to draw over it", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        // A list is asked for because the author pressed the plugin's own control for it.
        connection.views.authorActed();
        return { ...connection, container, frame, view };
    }
    const select = (view: number, standInId: number, label = "Beta") => ({
        view,
        standIn: standInId,
        kind: "select",
        rect: { x: 0, y: 0, width: 100, height: 28 },
        props: { value: "a", options: [{ value: "a", label: "Alpha" }, { value: "b", label }] },
    });

    it("draws Studio's own select beside the view's frame, and tells the plugin what was chosen", async () => {
        const { frameEndpoint, heard, frame, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 11));
        });
        const option = screen.getByText("Beta");
        // In Studio's page - the view's document has nothing of it.
        expect(option.ownerDocument).toBe(document);
        expect(frame.parentElement?.querySelector("div[style*='absolute']")).not.toBeNull();
        fireEvent.click(option);
        await waitFor(() => expect(heard("event")).toEqual([
            ["event", 11, "change", ["b"]],
            ["event", 11, "close", []],
        ]));
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_HIDE, view, 11);
        });
        expect(frame.parentElement?.querySelector("div[style*='absolute']")).toBeNull();
    });

    it("takes its own list down the moment it closes, and is not talked into showing it again", async () => {
        const { frameEndpoint, heard, frame, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 11));
        });
        fireEvent.click(screen.getByText("Beta"));
        // Gone without the plugin having said anything: a closed select of Studio's is not left
        // lying over the plugin's own control.
        expect(frame.parentElement?.querySelector("div[style*='absolute']")).toBeNull();
        await waitFor(() => expect(heard("event")).toHaveLength(2));
        // What the plugin sent before it heard: the same opening, with the new value.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { ...select(view, 11), props: { value: "b", options: [{ value: "b", label: "Late" }] } });
        });
        expect(screen.queryByText("Late")).toBeNull();
        expect(frame.parentElement?.querySelector("div[style*='absolute']")).toBeNull();
        // A new opening is a new number, and is shown.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 12, "Again"));
        });
        expect(screen.getByText("Again")).toBeTruthy();
    });

    it("closes a dialog when the author closes it, whatever the plugin asked for or does next", async () => {
        const { frameEndpoint, heard, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, {
                view,
                standIn: 5,
                kind: "dialog",
                rect: null,
                // A dialog that asks to have no way out.
                props: { title: "Stay", closeOnEscape: false, showCloseButton: false, closeOnOverlayClick: false },
            });
        });
        // Asked for from inside a dialog that is not up, there is no frame to say where it goes.
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, {
            view, standIn: 60, kind: "select", within: 77, rect: { x: 0, y: 0, width: 80, height: 28 },
            props: { options: [{ value: "x", label: "Nowhere" }] },
        })).rejects.toThrow(/only while that dialog is up/);
        expect(screen.queryByText("Nowhere")).toBeNull();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, {
                view,
                standIn: 6,
                kind: "select",
                within: 5,
                rect: { x: 0, y: 0, width: 80, height: 28 },
                props: { options: [{ value: "x", label: "Inside" }] },
            });
        });
        const dialog = screen.getByRole("dialog");
        expect(screen.getByText("Inside")).toBeTruthy();
        // The close button is there all the same, and it closes - now, without the plugin's say.
        const close = dialog.querySelector("button");
        expect(close).not.toBeNull();
        fireEvent.click(close!);
        expect(screen.queryByRole("dialog")).toBeNull();
        // What was open inside it went with it.
        expect(screen.queryByText("Inside")).toBeNull();
        await waitFor(() => expect(heard("event")).toContainEqual(["event", 5, "close", []]));
        // The plugin goes on asking for it: it does not come back.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 5, kind: "dialog", rect: null, props: { title: "Stay" } });
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 6, kind: "select", within: 5, rect: null, props: { options: [] } });
        });
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("still takes down what the author closes when the plugin can no longer be told", async () => {
        const { frameEndpoint, hostEndpoint, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 11));
        });
        expect(screen.getByText("Beta")).toBeTruthy();
        act(() => hostEndpoint.close("the plugin was turned off"));
        const option = screen.queryByText("Beta");
        if (option) {
            fireEvent.click(option);
        }
        expect(screen.queryByText("Alpha")).toBeNull();
        expect(screen.queryByText("Beta")).toBeNull();
    });

    it("closes a question on Escape, and tells the plugin it was not answered", async () => {
        const { frameEndpoint, heard, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 5, kind: "confirm", rect: null, props: { message: "Sure?", isLoading: true } });
        });
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
        expect(screen.queryByText("Sure?")).toBeNull();
        await waitFor(() => expect(heard("event")).toEqual([["event", 5, "close", []]]));
    });

    it("shows the same stand-in again with what changed, and takes no more than it draws for one view", async () => {
        const { frameEndpoint, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 1, "Beta"));
            await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, 1, "Gamma"));
        });
        expect(screen.queryByText("Beta")).toBeNull();
        expect(screen.getByText("Gamma")).toBeTruthy();
        // As many as one thing the author did can open: the dialogs, and the lists.
        await act(async () => {
            for (let id = 2; id <= 5; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: id, kind: "alert", rect: null, props: { message: `m${id}` } });
            }
            for (let id = 6; id <= REALM_STANDINS_PER_VIEW; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, id, `List ${id}`));
            }
        });
        expect(screen.getByText("m5")).toBeTruthy();
        expect(screen.getByText(`List ${REALM_STANDINS_PER_VIEW}`)).toBeTruthy();
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 99, kind: "alert", rect: null, props: { message: "one too many" } }))
            .rejects.toThrow(/more components open/);
        // For a view that is not there, nothing is drawn and nothing is wrong.
        await frameEndpoint.call(REALM_STANDIN_SHOW, select(view + 50, 1, "Nowhere"));
        expect(screen.queryByText("Nowhere")).toBeNull();
    });

    const words = (view: number, standIn: number, textValue: string, more: Record<string, unknown> = {}) => ({
        view,
        standIn,
        kind: "wordsField",
        rect: { x: 8, y: 40, width: 200, height: 68 },
        props: { text: textValue, key: null, draftResetKey: "row" },
        ...more,
    });

    it("hands over what is being typed in a words field before the field goes", async () => {
        const { frameEndpoint, heard, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, words(view, 4, "File"));
        });
        const input = screen.getByDisplayValue("File") as HTMLInputElement;
        input.focus();
        fireEvent.change(input, { target: { value: "Datei" } });
        expect(heard("event").filter(entry => entry[2] === "change")).toEqual([]);
        // The view stopped showing it - scrolled away, its row folded - with the words unfinished.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_HIDE, view, 4);
        });
        expect(screen.queryByDisplayValue("Datei")).toBeNull();
        await waitFor(() => expect(heard("event").filter(entry => entry[2] === "change"))
            .toEqual([["event", 4, "change", [{ text: "Datei", key: null }]]]));
    });

    it("keeps a words field where the view says it is, and holds what is drawn of it to the frame", async () => {
        const { frameEndpoint, frame, view } = await mounted();
        Object.defineProperty(frame, "clientWidth", { value: 320 });
        Object.defineProperty(frame, "clientHeight", { value: 400 });
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, words(view, 4, "File", {
                // Scrolled half out of the top of the view, and claiming more room than there is.
                rect: { x: 8, y: -30, width: 200, height: 68 },
                clip: { x: -500, y: -500, width: 5000, height: 5000 },
            }));
        });
        const box = screen.getByDisplayValue("File").closest<HTMLElement>("div[style*='absolute']")!;
        expect(box.style.top).toBe("-30px");
        expect(box.style.left).toBe("8px");
        // Nothing above the frame's top edge is drawn, whatever was asked for.
        expect(box.style.clipPath).toBe("inset(30px 0px 0px 0px)");
    });

    it("counts words fields apart from what opens over the window", async () => {
        const { frameEndpoint, view } = await mounted();
        await act(async () => {
            for (let id = 1; id <= 4; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: id, kind: "alert", rect: null, props: { message: `m${id}` } });
            }
            for (let id = 5; id <= REALM_STANDINS_PER_VIEW; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, select(view, id, `List ${id}`));
            }
            // A list of rows, each with its words: more of them than anything opens at once.
            for (let id = 100; id < 100 + REALM_WORDS_FIELDS_PER_VIEW; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, words(view, id, `row ${id}`));
            }
        });
        expect(screen.getByDisplayValue("row 100")).toBeTruthy();
        expect(screen.getByDisplayValue(`row ${99 + REALM_WORDS_FIELDS_PER_VIEW}`)).toBeTruthy();
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, words(view, 999, "one too many"))).rejects.toThrow(/more components open/);
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 998, kind: "alert", rect: null, props: { message: "x" } }))
            .rejects.toThrow(/more components open/);
    });

    it("says so in the view's place when it is put in a window of its own, where the plugin cannot reach it", async () => {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const other = document.implementation.createHTMLDocument("detached");
        const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
        render(<>{createPortal(<View panelId="p" />, other.body)}</>);
        // What Studio shows for a view that failed, named by what the author knows it as.
        await waitFor(() => expect(other.body.textContent).toContain("Achievements"));
        expect(other.body.querySelector("iframe")).toBeNull();
        expect(other.body.querySelector("button")).not.toBeNull();
        quiet.mockRestore();
        // The plugin was never asked to draw into a frame it could not have found.
        expect(connection.heard("mount")).toEqual([]);
    });

    describe("from no view of the plugin's", () => {
        const ambient = (kind: string, standInId: number, props: Record<string, unknown>) => ({ view: REALM_AMBIENT_VIEW, standIn: standInId, kind, rect: null, props });

        it("draws a dialog an action opened, once the workspace has somewhere for it, and tells the plugin how it ended", async () => {
            const { frameEndpoint, heard, views } = connect();
            // The author used an action of the plugin's, in Studio's own page.
            views.authorActed();
            // Nowhere to draw yet: asked for and not shown, and nothing is wrong.
            await frameEndpoint.call(REALM_STANDIN_SHOW, ambient("confirm", 1, { title: "Early", message: "Too early" }));
            expect(screen.queryByText("Too early")).toBeNull();

            render(<PluginAmbientLayers />);
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, ambient("confirm", 2, { title: "Reset", message: "Reset the key?", confirmText: "Reset" }));
            });
            expect(screen.getByText("Reset the key?")).toBeTruthy();
            fireEvent.click(screen.getByRole("button", { name: "Reset" }));
            await waitFor(() => expect(heard("event").some(entry => entry[1] === 2 && entry[2] === "confirm")).toBe(true));
        });

        it("draws nothing else from there: no list, no menu, no field has a place in the window", async () => {
            const { frameEndpoint } = connect();
            render(<PluginAmbientLayers />);
            await expect(frameEndpoint.call(REALM_STANDIN_SHOW, {
                view: REALM_AMBIENT_VIEW,
                standIn: 3,
                kind: "select",
                rect: { x: 0, y: 0, width: 100, height: 28 },
                props: { value: "a", options: [{ value: "a", label: "Alpha" }] },
            })).rejects.toThrow(/only open a dialog/);
        });

        it("leaves out one plugin's dialogs when drawing them fails, and keeps every other plugin's", async () => {
            const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
            const broken = new MessageChannel();
            const brokenEndpoint = createRealmEndpoint(broken.port1 as unknown as RealmPort, { label: "host" });
            open.push(brokenEndpoint);
            const brokenViews = createPluginViewHost(brokenEndpoint, VIEW_URL, {
                useFreeze: () => {
                    throw new Error("could not be drawn");
                },
            });
            const { frameEndpoint, views } = connect();
            views.authorActed();
            // Not the crash screen: the layers around the one that failed are drawn.
            expect(() => render(<PluginAmbientLayers />)).not.toThrow();
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, ambient("alert", 4, { message: "Still here." }));
            });
            expect(screen.getByText("Still here.")).toBeTruthy();
            // And the failure is on record rather than swallowed.
            expect(quiet.mock.calls.some(call => String(call[0]).includes("plugin dialogs"))).toBe(true);
            act(() => brokenViews.dispose());
            quiet.mockRestore();
        });

        it("tells the plugin of a freeze there, and goes with the plugin", async () => {
            const { views, heard } = connect();
            render(<PluginAmbientLayers />);
            await waitFor(() => expect(heard("freeze").some(entry => entry[1] === REALM_AMBIENT_VIEW)).toBe(true));
            const frames = document.querySelectorAll("iframe[hidden]").length;
            expect(frames).toBeGreaterThan(0);
            act(() => views.dispose());
            expect(document.querySelectorAll("iframe[hidden]").length).toBe(frames - 1);
        });
    });

    it("takes a view's stand-ins down with the view", async () => {
        const { frameEndpoint, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 5, kind: "alert", rect: null, props: { message: "Saved." } });
        });
        expect(screen.getByText("Saved.")).toBeTruthy();
        cleanup();
        expect(screen.queryByText("Saved.")).toBeNull();
        await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 6, kind: "alert", rect: null, props: { message: "After." } });
        expect(screen.queryByText("After.")).toBeNull();
    });
});

describe("the tooltip of a control inside a view", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        return { ...connection, frame, view };
    }
    const TIP = { rect: { x: 10, y: 20, width: 80, height: 24 }, text: "Unavailable while the project is frozen", side: "bottom", shortcut: "Ctrl+S" };
    /** jsdom lays nothing out, so whether the frame has a box is said here. */
    const onScreen = (frame: HTMLIFrameElement, yes = true) => {
        vi.spyOn(frame, "getClientRects").mockReturnValue((yes ? [{}] : []) as unknown as DOMRectList);
    };
    /** Where the pointer is, which jsdom has no way to say: only Studio's page can ask it of a frame. */
    const pointerIn = (frame: HTMLIFrameElement | null) => {
        vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
            return selector === ":hover" ? this === frame : false;
        });
    };
    const authorIsIn = (frame: HTMLIFrameElement) => {
        onScreen(frame);
        pointerIn(frame);
    };
    const bubble = () => document.querySelector<HTMLElement>(".nl-guest-layer > [role='tooltip']");

    it("is drawn by Studio, in Studio's page, as its own tooltips are", async () => {
        const { frameEndpoint, frame, view } = await mounted();
        authorIsIn(frame);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
        });
        const shown = bubble();
        expect(shown).not.toBeNull();
        expect(shown!.textContent).toBe("Unavailable while the project is frozenCtrl+S");
        expect(shown!.className).toBe(TOOLTIP_BUBBLE_CLASS);
        expect(frame.contentDocument?.querySelector("[role='tooltip']") ?? null).toBeNull();
        // Taken down when the view says the pointer has gone.
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, null);
        });
        expect(bubble()).toBeNull();
    });

    it("is not drawn for a view that is not on screen, or one Studio never made", async () => {
        const { frameEndpoint, frame, view } = await mounted();
        onScreen(frame, false);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
            await frameEndpoint.call(REALM_VIEW_TIP, view + 50, TIP);
        });
        expect(bubble()).toBeNull();
    });

    it("is drawn only for the view the pointer is really in, in the layer a plugin's menus are", async () => {
        const { frameEndpoint, frame, view } = await mounted();
        // On screen, and the pointer nowhere near it: the view asking is not the author hovering.
        onScreen(frame);
        pointerIn(null);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
        });
        expect(document.querySelector("[role='tooltip']")).toBeNull();

        pointerIn(frame);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
        });
        const shown = bubble();
        expect(shown).not.toBeNull();
        // Under Studio's dialogs and title bar, which the body is above.
        expect(document.querySelector("body > [role='tooltip']")).toBeNull();
        expect(Number(shown!.parentElement!.style.zIndex)).toBeLessThan(50);
        // And to a height: what does not fit is cut.
        expect(shown!.style.maxHeight).not.toBe("");
        expect(shown!.style.overflow).toBe("hidden");
    });

    it("goes when the pointer moves over Studio's own page, whatever the view goes on saying", async () => {
        const { frameEndpoint, frame, view } = await mounted();
        authorIsIn(frame);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
        });
        expect(bubble()).not.toBeNull();
        act(() => {
            document.body.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
        });
        expect(bubble()).toBeNull();
    });

    it("goes on a key pressed in Studio's page, and with the dialog whose contents it was in", async () => {
        const { frameEndpoint, frame, view, views } = await mounted();
        authorIsIn(frame);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP);
        });
        expect(bubble()).not.toBeNull();
        act(() => {
            document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
        });
        expect(bubble()).toBeNull();

        views.authorActed();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 5, kind: "dialog", rect: null, props: { title: "Edit" } });
        });
        const contents = document.querySelector<HTMLIFrameElement>("iframe[name^='nls-plugin-dialog-']");
        expect(contents).not.toBeNull();
        authorIsIn(contents!);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, TIP, 5);
        });
        expect(bubble()).not.toBeNull();
        // The dialog goes - and nothing is left in it to say the pointer has moved on.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_HIDE, view, 5);
        });
        expect(bubble()).toBeNull();
    });

    it("goes with the view, and with the plugin", async () => {
        const first = await mounted();
        authorIsIn(first.frame);
        await act(async () => {
            await first.frameEndpoint.call(REALM_VIEW_TIP, first.view, TIP);
        });
        expect(bubble()).not.toBeNull();
        act(() => first.views.dispose());
        expect(bubble()).toBeNull();
    });

    it("draws words and nothing else, cut to a sensible length, and ignores what is not a tooltip", async () => {
        expect(sanitizeTip(null)).toBeNull();
        expect(sanitizeTip("Save")).toBeNull();
        expect(sanitizeTip({ ...TIP, text: "   " })).toBeNull();
        expect(sanitizeTip({ ...TIP, text: 5 })).toBeNull();
        expect(sanitizeTip({ ...TIP, rect: { x: 0, y: 0, width: Number.NaN, height: 1 } })).toBeNull();
        expect(sanitizeTip({ ...TIP, rect: null })).toBeNull();
        // One paragraph, however many lines were sent.
        expect(sanitizeTip({ ...TIP, text: "  Save\n\n\nthe\r\n\tproject  " })?.text).toBe("Save the project");
        expect(sanitizeTip({ ...TIP, text: "\n".repeat(400) })).toBeNull();
        expect(sanitizeTip({ ...TIP, text: "a\n".repeat(400) })?.text).not.toContain("\n");
        const long = sanitizeTip({ ...TIP, text: "x".repeat(5000), side: "sideways", shortcut: "k".repeat(500), extra: "<img>" });
        expect(long).toEqual({ rect: TIP.rect, text: "x".repeat(REALM_TIP_MAX_LENGTH), side: "top", shortcut: "k".repeat(40) });
        expect(sanitizeTip({ ...TIP, rect: { x: 1, y: 2, width: -5, height: -5 }, shortcut: undefined }))
            .toEqual({ rect: { x: 1, y: 2, width: 0, height: 0 }, text: TIP.text, side: "bottom" });

        const { frameEndpoint, frame, view } = await mounted();
        authorIsIn(frame);
        await act(async () => {
            await frameEndpoint.call(REALM_VIEW_TIP, view, { ...TIP, text: "<b>Bold</b>" });
        });
        expect(bubble()!.querySelector("b")).toBeNull();
        expect(bubble()!.textContent).toContain("<b>Bold</b>");
    });
});

describe("when Studio opens a list or a menu over its window for a plugin", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        return { ...connection, frame, view };
    }
    const menu = (view: number, id: number, label = "Rename") => ({
        view, standIn: id, kind: "contextMenu", rect: null,
        props: { position: { x: 5, y: 5 }, items: [{ id: "a", label }] },
    });
    const list = (view: number, id: number, label = "Beta") => ({
        view, standIn: id, kind: "select", rect: { x: 0, y: 0, width: 100, height: 28 },
        props: { value: "a", options: [{ value: "a", label: "Alpha" }, { value: "b", label }] },
    });
    const pointerIn = (frame: HTMLIFrameElement | null) => {
        vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
            return selector === ":hover" ? this === frame : false;
        });
    };
    const closed = (heard: (kind: string) => unknown[][], id: number) =>
        heard("event").some(entry => entry[1] === id && entry[2] === "close");

    it("opens none with nobody having pressed or typed anything of the plugin's, and tells the plugin it closed", async () => {
        const { frameEndpoint, heard, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, 1));
            await frameEndpoint.call(REALM_STANDIN_SHOW, list(view, 2));
        });
        // Held for a moment, in case the press that asked for it is still on its way.
        expect(screen.queryByText("Rename")).toBeNull();
        expect(screen.queryByText("Beta")).toBeNull();
        // The plugin's own control is not left thinking its list is open.
        await waitFor(() => expect(closed(heard, 1) && closed(heard, 2)).toBe(true), { timeout: 2000 });
        expect(screen.queryByText("Rename")).toBeNull();
        expect(screen.queryByText("Beta")).toBeNull();
        // And that opening is over: the same request again draws nothing.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, 1));
        });
        expect(screen.queryByText("Rename")).toBeNull();
    });

    it("opens one the author's press asked for, whichever of the two is heard of first", async () => {
        const { frameEndpoint, input, frame, view } = await mounted();
        pointerIn(frame);
        // The press first, as it nearly always is.
        act(() => input.tell({ kind: "press" }));
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, 1));
        });
        expect(screen.getByText("Rename")).toBeTruthy();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_HIDE, view, 1);
        });
        // The asking first: it waits, and the press that arrives lets it through.
        vi.useFakeTimers({ toFake: ["Date"] });
        try {
            // Long after that first press: it no longer speaks for anything.
            vi.setSystemTime(Date.now() + 60_000);
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, 2, "Remove"));
            });
            expect(screen.queryByText("Remove")).toBeNull();
            act(() => input.tell({ kind: "press" }));
            expect(screen.getByText("Remove")).toBeTruthy();
        } finally {
            vi.useRealTimers();
        }
    });

    it("opens a few for one thing the author did, so a menu that comes back each time it is closed stops", async () => {
        const { frameEndpoint, heard, views, view } = await mounted();
        // An action of the plugin's, used in Studio's own page, counts as a press in its view does.
        views.authorActed();
        let id = 0;
        const reopen = async () => {
            id += 1;
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, id, `Menu ${id}`)).catch(() => undefined);
            });
            const up = screen.queryByText(`Menu ${id}`) !== null;
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_HIDE, view, id);
            });
            return up;
        };
        const opened: boolean[] = [];
        for (let attempt = 0; attempt < 6; attempt += 1) {
            opened.push(await reopen());
        }
        expect(opened).toEqual([true, true, true, true, false, false]);
        // Left asking, it is told the list is not up.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, menu(view, 50, "Once more")).catch(() => undefined);
        });
        await waitFor(() => expect(closed(heard, 50)).toBe(true), { timeout: 2000 });
        expect(screen.queryByText("Once more")).toBeNull();
        // They do something else of the plugin's: it may answer that too.
        views.authorActed();
        expect(await reopen()).toBe(true);
    });

    it("does not let something drawn as one kind become another", async () => {
        const { frameEndpoint, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 4, kind: "wordsField", rect: { x: 0, y: 0, width: 100, height: 28 }, props: { text: "File", key: null } });
        });
        // A words field is part of the view and counted as one; a dialog is not, and is not
        // opened under a field's number.
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 4, kind: "alert", rect: null, props: { message: "Unasked" } }))
            .rejects.toThrow(/cannot become another kind/);
        expect(screen.queryByText("Unasked")).toBeNull();
    });
});

describe("when a plugin opens a dialog over Studio's window", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        fireEvent.load(frameOf(container));
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        return { ...connection, view };
    }
    const alert = (view: number, id: number, message: string) => ({ view, standIn: id, kind: "alert", rect: null, props: { message, confirmText: `OK ${id}` } });
    const closed = (heard: (kind: string) => unknown[][], id: number) =>
        heard("event").some(entry => entry[1] === id && entry[2] === "close");

    const contents = () => document.querySelector<HTMLIFrameElement>("iframe[name^='nls-plugin-dialog-']");
    // What a plugin's frame sends: it can say anything of itself, `asked` included.
    const dialog = (view: number, id: number, title: string) => ({ view, standIn: id, kind: "dialog", rect: null, props: { title }, asked: true });

    it("lets the contents of a dialog the author asked for put focus where the plugin wants it", async () => {
        const { frameEndpoint, views, view } = await mounted();
        views.authorActed();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, dialog(view, 1, "Edit achievement"));
        });
        // New when it opens: nobody has pressed in it yet, and a field the plugin focuses in it
        // would otherwise stay unfocused until somebody had.
        expect(contents()?.getAttribute("allow")).toBe(FRAME_FOCUS_AT_WILL);
    });

    it("does not let the contents of a dialog nobody asked for take focus, whatever the plugin says of it", async () => {
        const { frameEndpoint, view } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, dialog(view, 1, "Rate this plugin"));
        });
        expect(await screen.findByText("Rate this plugin", {}, { timeout: 2000 })).toBeTruthy();
        // Up, as the plugin's own idea - and what the author is typing stays where they type it.
        expect(contents()).not.toBeNull();
        expect(contents()?.hasAttribute("allow")).toBe(false);
    });

    it("opens what the author asked for at once", async () => {
        const { frameEndpoint, views, view } = await mounted();
        views.authorActed();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 1, "Saved."));
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 2, "And exported."));
        });
        expect(screen.getByText("Saved.")).toBeTruthy();
        expect(screen.getByText("And exported.")).toBeTruthy();
    });

    it("opens what nobody asked for one at a time, and later each time the author closes one", async () => {
        const { frameEndpoint, heard, view } = await mounted();
        // Nobody pressed anything: it waits a moment for a press that may be on its way, then
        // opens as the plugin's own idea.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 1, "Steam is not running."));
        });
        expect(screen.queryByText("Steam is not running.")).toBeNull();
        expect(await screen.findByText("Steam is not running.", {}, { timeout: 2000 })).toBeTruthy();
        // A second while the first is up is not drawn, and the plugin is told so.
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 2, "And another thing."));
        });
        await waitFor(() => expect(closed(heard, 2)).toBe(true), { timeout: 2000 });
        expect(screen.queryByText("And another thing.")).toBeNull();

        // The author closes it. One that comes straight back is turned away...
        fireEvent.click(screen.getByRole("button", { name: "OK 1" }));
        await waitFor(() => expect(closed(heard, 1)).toBe(true));
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 3, "Steam is still not running."));
        });
        await waitFor(() => expect(closed(heard, 3)).toBe(true), { timeout: 2000 });
        expect(screen.queryByText("Steam is still not running.")).toBeNull();

        // ...and one that comes back after the wait is shown.
        vi.useFakeTimers({ toFake: ["Date"] });
        try {
            vi.setSystemTime(Date.now() + 2500);
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 4, "Steam is running again."));
            });
            expect(await screen.findByText("Steam is running again.", {}, { timeout: 2000 })).toBeTruthy();
            // Closed again: the wait is longer now, and what was long enough before is not.
            fireEvent.click(screen.getByRole("button", { name: "OK 4" }));
            await waitFor(() => expect(closed(heard, 4)).toBe(true));
            vi.setSystemTime(Date.now() + 2500);
            await act(async () => {
                await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, 5, "Too soon."));
            });
            await waitFor(() => expect(closed(heard, 5)).toBe(true), { timeout: 2000 });
            expect(screen.queryByText("Too soon.")).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("has no more than a few dialogs of one plugin up at once, whichever views they were opened from", async () => {
        const { frameEndpoint, views, view } = await mounted();
        render(<PluginAmbientLayers />);
        views.authorActed();
        await act(async () => {
            for (let id = 1; id <= 3; id++) {
                await frameEndpoint.call(REALM_STANDIN_SHOW, alert(view, id, `In the view ${id}`));
            }
            await frameEndpoint.call(REALM_STANDIN_SHOW, alert(REALM_AMBIENT_VIEW, 4, "From no view"));
        });
        expect(screen.getByText("From no view")).toBeTruthy();
        // The author does something else of the plugin's: that buys no fifth.
        views.authorActed();
        await expect(frameEndpoint.call(REALM_STANDIN_SHOW, alert(REALM_AMBIENT_VIEW, 5, "One too many")))
            .rejects.toThrow(/more dialogs open/);
        expect(screen.queryByText("One too many")).toBeNull();
    });
});

describe("whether the author did something in what a plugin shows", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        const seen: string[] = [];
        for (const name of ["pointerdown", "mousedown", "click"]) {
            frame.addEventListener(name, () => void seen.push(name));
        }
        return { ...connection, frame, view, seen };
    }
    /** jsdom has no pointer: where it is, is said here. Only Studio's page can ask this of a frame. */
    const pointerIn = (frame: HTMLIFrameElement | null) => {
        vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
            return selector === ":hover" ? this === frame : false;
        });
    };
    const focusIn = (frame: HTMLIFrameElement | null) => {
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        vi.spyOn(document, "activeElement", "get").mockReturnValue(frame ?? document.body);
    };
    const KEY = { kind: "key" as const, key: "c", code: "KeyC", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false };

    it("takes a press for the author's when the main process saw one and the pointer is in the view", async () => {
        const { input, acts, frame, seen } = await mounted();
        // A press somewhere else in the window: not in this plugin's view, nothing of its.
        pointerIn(null);
        input.tell({ kind: "press" });
        expect(acts.count).toBe(0);
        expect(seen).toEqual([]);

        pointerIn(frame);
        input.tell({ kind: "press" });
        expect(acts.count).toBe(1);
        // Repeated on the frame, where what closes on a press elsewhere is listening.
        expect(seen).toEqual(["pointerdown", "mousedown", "click"]);
    });

    it("takes nothing the plugin's frame says for a press", async () => {
        const { frameEndpoint, acts, frame, view, seen } = await mounted();
        pointerIn(frame);
        focusIn(frame);
        // What a frame used to send to say the author had pressed in it. Nobody is listening.
        await expect(frameEndpoint.call("ui.views.pressed", view)).rejects.toThrow();
        // And a key it says was pressed is, at most, a key: not the author using the plugin.
        await frameEndpoint.call(REALM_VIEW_KEY, view, { key: "c", code: "KeyC", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false });
        expect(acts.count).toBe(0);
        expect(seen).toEqual([]);
    });

    it("takes a key for the author's only in a frame they put focus in themselves", async () => {
        const { input, acts, frame } = await mounted();
        // Focus is in the view, and nobody pressed there: a frame can take focus for itself.
        focusIn(frame);
        pointerIn(null);
        input.tell(KEY);
        expect(acts.count).toBe(0);

        // They pressed in it: what is typed there now is typed at the plugin.
        pointerIn(frame);
        input.tell({ kind: "press" });
        expect(acts.count).toBe(1);
        input.tell(KEY);
        expect(acts.count).toBe(2);

        // They pressed somewhere else in Studio; the frame has focus again, by its own doing.
        pointerIn(null);
        input.tell({ kind: "press" });
        input.tell(KEY);
        expect(acts.count).toBe(2);

        // Tab brought them in: the keyboard's way of doing what a press does.
        input.tabbed();
        input.tell(KEY);
        expect(acts.count).toBe(3);

        // A key typed while focus is in Studio's own page is not told at all; one told while it
        // is in none of this plugin's frames is somebody else's.
        focusIn(null);
        input.tell(KEY);
        expect(acts.count).toBe(3);
    });

    it("keeps the frame the author's while they choose from what Studio drew for it, and gives nothing back unasked", async () => {
        const { frameEndpoint, input, acts, frame, view, views } = await mounted();
        const list = (id: number) => ({
            view, standIn: id, kind: "select", rect: { x: 0, y: 0, width: 100, height: 28 },
            props: { value: "a", options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }] },
        });
        // An action of the plugin's opens a list and the plugin takes it away again; Studio puts
        // focus back in the view. Nobody pressed or typed in the view: a key typed there now is
        // not the author using the plugin.
        views.authorActed();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, list(1));
        });
        // The list held focus and went with it: the window is left with focus on nothing.
        focusIn(null);
        const handedBack = vi.spyOn(frame, "focus");
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_HIDE, view, 1);
        });
        expect(handedBack).toHaveBeenCalled();
        focusIn(frame);
        input.tell(KEY);
        expect(acts.count).toBe(0);

        // They press in the view, the list opens, and they press an option in it: in Studio's
        // page, and still theirs. Focus goes back to the view, and a key there counts.
        pointerIn(frame);
        input.tell({ kind: "press" });
        expect(acts.count).toBe(1);
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, list(2));
        });
        const drawn = screen.getByText("Beta").closest<HTMLElement>("[data-nl-drawn-for]");
        expect(drawn).not.toBeNull();
        vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
            return selector === ":hover" ? this === drawn : false;
        });
        input.tell({ kind: "press" });
        input.tell(KEY);
        expect(acts.count).toBe(2);
    });

    it("never takes what is shown from no view for something the author pressed", async () => {
        const { input, acts } = connect();
        render(<PluginAmbientLayers />);
        const hidden = document.querySelector<HTMLIFrameElement>("iframe[hidden]");
        expect(hidden).not.toBeNull();
        pointerIn(hidden);
        focusIn(hidden);
        input.tell({ kind: "press" });
        input.tabbed();
        input.tell(KEY);
        expect(acts.count).toBe(0);
    });

    it("takes a choice in what Studio drew for the plugin, and not its closing", async () => {
        const { frameEndpoint, acts, view, heard, views } = await mounted();
        const ask = (id: number) => act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: id, kind: "confirm", rect: null, props: { message: `Delete ${id}?`, confirmText: `Delete ${id}` } });
        });
        // The author used something of the plugin's, and it asks them a question.
        views.authorActed();
        await ask(5);
        // Closed with nothing chosen - which a plugin can bring about by itself.
        fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
        await waitFor(() => expect(heard("event").some(entry => entry[1] === 5 && entry[2] === "close")).toBe(true));
        expect(acts.count).toBe(0);

        await ask(6);
        fireEvent.click(screen.getByRole("button", { name: "Delete 6" }));
        await waitFor(() => expect(heard("event").some(entry => entry[1] === 6 && entry[2] === "confirm")).toBe(true));
        expect(acts.count).toBe(1);
    });

    it("takes nothing chosen in a dialog nobody asked for", async () => {
        // It opens under whatever the author was doing - a key meant for something else lands on
        // its button - so answering it is not the author using the plugin.
        const { frameEndpoint, acts, view, heard } = await mounted();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, { view, standIn: 5, kind: "confirm", rect: null, props: { message: "Delete it?", confirmText: "Delete" } });
        });
        fireEvent.click(await screen.findByRole("button", { name: "Delete" }, { timeout: 2000 }));
        await waitFor(() => expect(heard("event").some(entry => entry[1] === 5 && entry[2] === "confirm")).toBe(true));
        expect(acts.count).toBe(0);
    });

    it("stops listening when the plugin is gone", async () => {
        const { input, acts, frame, views } = await mounted();
        pointerIn(frame);
        act(() => views.dispose());
        input.tell({ kind: "press" });
        expect(acts.count).toBe(0);
    });
});

describe("a key pressed inside a plugin's view", () => {
    async function mounted() {
        const connection = connect();
        const View = standIn(connection.views, 3, "Achievements");
        const { container } = render(<View panelId="p" />);
        const frame = frameOf(container);
        fireEvent.load(frame);
        await waitFor(() => expect(connection.heard("mount")).toHaveLength(1));
        const view = (connection.heard("mount")[0]![1] as RealmViewMount).view;
        const keys: KeyboardEvent[] = [];
        const listener = (event: KeyboardEvent) => void keys.push(event);
        window.addEventListener("keydown", listener);
        return { ...connection, frame, view, keys, stop: () => window.removeEventListener("keydown", listener) };
    }
    const KEY = { key: "p", code: "KeyP", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false };
    const focusOn = (frame: HTMLIFrameElement) => {
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
    };

    const SEEN = { kind: "key" as const, ...KEY };

    it("is repeated in Studio's page as a key typed into a text field, when the main process saw it pressed there", async () => {
        const { frameEndpoint, input, frame, view, keys, stop } = await mounted();
        focusOn(frame);
        input.tell(SEEN);
        // Seen, and not asked for: the plugin may have answered the key itself.
        expect(keys).toHaveLength(0);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        stop();
        expect(keys).toHaveLength(1);
        const [event] = keys;
        expect(event).toMatchObject({ key: "p", code: "KeyP", ctrlKey: true, shiftKey: false });
        // What Studio's shortcuts go by to tell typing from a command: only the ones allowed
        // while typing can fire, whatever the plugin says about where the key was pressed.
        const target = event!.target as HTMLElement;
        expect(target.closest("[contenteditable='true']")).not.toBeNull();
        expect(frame.parentElement?.contains(target)).toBe(true);
    });

    it("is not repeated on the frame's word alone, and not twice for one press", async () => {
        const { frameEndpoint, input, frame, view, keys, stop } = await mounted();
        focusOn(frame);
        // Nobody pressed anything: a plugin cannot press Studio's shortcuts by saying one was.
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, key: "F5", code: "F5", ctrlKey: false });
        expect(keys).toHaveLength(0);

        // One press is one key in Studio's page, however often the frame asks.
        input.tell(SEEN);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        expect(keys).toHaveLength(1);

        // And it is the key that was pressed, not another the frame would rather have had.
        input.tell({ ...SEEN, key: "a", code: "KeyA", ctrlKey: false });
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, key: "F5", code: "F5", ctrlKey: false });
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, shiftKey: true });
        stop();
        expect(keys).toHaveLength(1);
    });

    it("is repeated when the frame's asking arrives before the main process's word, and not long after either", async () => {
        const { frameEndpoint, input, frame, view, keys, stop } = await mounted();
        focusOn(frame);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        expect(keys).toHaveLength(0);
        input.tell(SEEN);
        expect(keys).toHaveLength(1);

        vi.useFakeTimers({ toFake: ["Date"] });
        try {
            // Asked for, and nothing seen in time: the asking is forgotten.
            await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
            vi.setSystemTime(Date.now() + 2000);
            input.tell(SEEN);
            expect(keys).toHaveLength(1);
            // Seen (just now), and asked for long after: that press is over.
            vi.setSystemTime(Date.now() + 5000);
            await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
            expect(keys).toHaveLength(1);
        } finally {
            vi.useRealTimers();
            stop();
        }
    });

    it("is dropped when it is no key of Studio's, when focus is elsewhere, and when it is not a key at all", async () => {
        const { frameEndpoint, input, frame, view, keys, stop } = await mounted();
        focusOn(frame);
        // Plain typing stays in the view, whether or not the frame's own filter was run.
        input.tell({ ...SEEN, key: "a", code: "KeyA", ctrlKey: false });
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, key: "a", code: "KeyA", ctrlKey: false });
        // The keys that walk a menu cross only while a menu of the plugin's is up.
        input.tell({ ...SEEN, key: "Enter", code: "Enter", ctrlKey: false });
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, key: "Enter", code: "Enter", ctrlKey: false });
        expect(keys).toHaveLength(0);

        input.tell(SEEN);
        await frameEndpoint.call(REALM_VIEW_KEY, view, { ...KEY, key: 7 });
        await frameEndpoint.call(REALM_VIEW_KEY, view, "Escape");
        await frameEndpoint.call(REALM_VIEW_KEY, view + 50, KEY);
        // What is shown from no view has no frame a key could have been pressed in.
        await frameEndpoint.call(REALM_VIEW_KEY, REALM_AMBIENT_VIEW, KEY);
        expect(keys).toHaveLength(0);

        // Seen in the view; by the time the frame asks, focus is somewhere else in Studio.
        vi.spyOn(document, "activeElement", "get").mockReturnValue(document.body);
        await frameEndpoint.call(REALM_VIEW_KEY, view, KEY);
        stop();
        expect(keys).toHaveLength(0);
    });

    it("lets the keys that walk a menu through while a menu of the plugin's is up", async () => {
        const { frameEndpoint, input, frame, view, keys, stop, views } = await mounted();
        focusOn(frame);
        views.authorActed();
        await act(async () => {
            await frameEndpoint.call(REALM_STANDIN_SHOW, {
                view, standIn: 4, kind: "contextMenu", rect: null,
                props: { items: [{ id: "a", label: "Alpha" }], position: { x: 5, y: 5 } },
            });
        });
        // The menu takes the key for itself before anything else in the page hears it, so it is
        // listened for on the way down.
        const walked: string[] = [];
        const onWay = (event: KeyboardEvent) => void walked.push(event.key);
        window.addEventListener("keydown", onWay, true);
        const down = { ...KEY, key: "ArrowDown", code: "ArrowDown", ctrlKey: false };
        input.tell({ kind: "key", ...down });
        await frameEndpoint.call(REALM_VIEW_KEY, view, down);
        window.removeEventListener("keydown", onWay, true);
        stop();
        expect(walked).toEqual(["ArrowDown"]);
        expect(keys).toHaveLength(0);
    });
});

describe("an icon a framed plugin sent", () => {
    const style = (node: React.ReactNode): CSSStyleDeclaration => {
        const { container } = render(<>{node}</>);
        return (container.firstElementChild as HTMLElement).style;
    };

    it("is drawn as an image, in the colour of the text around it - never inserted as markup", () => {
        const { views } = connect();
        const svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M0 0h24\"/><script>alert(1)</script></svg>";
        const { container } = render(<>{views.icon({ svg })}</>);
        const drawn = container.firstElementChild as HTMLElement;
        // One empty element: nothing of the plugin's markup became part of Studio's page.
        expect(container.querySelector("svg, script, path")).toBeNull();
        expect(drawn.childElementCount).toBe(0);
        expect(drawn.style.backgroundColor.toLowerCase()).toBe("currentcolor");
        const mask = String((drawn.style as unknown as Record<string, string>).maskImage || drawn.getAttribute("style"));
        expect(mask).toContain("data:image/svg+xml");
        expect(mask).toContain(encodeURIComponent("<path d=\"M0 0h24\"/>"));
        expect(mask).not.toContain("<");
    });

    it("refuses anything that is not one svg of a sensible size", () => {
        const { views } = connect();
        for (const bad of [
            undefined,
            null,
            "<svg></svg>",
            {},
            { svg: 7 },
            { svg: "<img src=x onerror=alert(1)>" },
            { svg: " <svg></svg>" },
            { svg: "<svgx></svgx>" },
            { svg: `<svg>${"x".repeat(REALM_ICON_MAX_LENGTH)}</svg>` },
        ]) {
            expect(views.icon(bad)).toBeUndefined();
        }
        expect(views.icon({ svg: "<svg></svg>" })).toBeTruthy();
        expect(style(views.fallbackIcon())).toBeDefined();
    });

    it("refuses text that cannot be written as an address, where it is accepted and not where it is drawn", () => {
        const { views } = connect();
        // A string, short enough, starting as an svg does - and not encodable.
        for (const svg of ["<svg>\uD800</svg>", "<svg>\uDC00</svg>", "<svg><title>\uDBFF</title></svg>"]) {
            expect(views.icon({ svg })).toBeUndefined();
        }
        // A whole pair is ordinary text.
        const whole = views.icon({ svg: "<svg><title>\uD83D\uDE00</title></svg>" });
        expect(whole).toBeTruthy();
        expect(() => render(<>{whole}</>)).not.toThrow();
    });
});
