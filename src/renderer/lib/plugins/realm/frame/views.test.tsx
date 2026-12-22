// @vitest-environment jsdom
import { act } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "../endpoint";
import {
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_FREEZE,
    REALM_VIEW_KEY,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_TIP,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmViewMount,
} from "../protocol";
import { useFreezeGuard } from "./freeze";
import { ContextMenu } from "./standIns";
import { createRealmViews } from "./views";

// React, in a test, wants to be told that updates outside `act` are expected.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const open: RealmEndpoint[] = [];
const APPEARANCE = { className: "nl-studio", style: "--nl-primary: 1 2 3;", lang: "ja", tipDelay: 0 };

/** A view frame as the plugin's frame sees it: a window with a document that has a root and no script. */
function viewFrame() {
    const doc = document.implementation.createHTMLDocument("view");
    doc.body.innerHTML = "<div id=\"root\"></div>";
    return { window: { document: doc } as unknown as Window, doc };
}

function connect() {
    const channel = new MessageChannel();
    const frameEndpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, { label: "frame" });
    const hostEndpoint = createRealmEndpoint(channel.port2 as unknown as RealmPort, { label: "host" });
    open.push(frameEndpoint, hostEndpoint);
    const heard: Array<[string, ...unknown[]]> = [];
    hostEndpoint.expose({
        [REALM_VIEW_FAILED]: (view: number, message: string) => void heard.push(["failed", view, message]),
        [REALM_VIEW_PRESSED]: (view: number) => void heard.push(["pressed", view]),
        [REALM_VIEW_KEY]: (view: number, key: unknown) => void heard.push(["key", view, key]),
        [REALM_VIEW_TIP]: (view: number, tip: unknown) => void heard.push(["tip", view, tip]),
    });
    const frames = new Map<string, Window>();
    const registry = createRealmViews(frameEndpoint, { findFrame: name => frames.get(name) ?? null, document });
    const mount = (request: Partial<RealmViewMount> & { view: number; frame: string; component: number }) =>
        act(async () => {
            await hostEndpoint.call(REALM_VIEW_MOUNT, { props: {}, appearance: APPEARANCE, freeze: { frozen: false, reason: "" }, ...request });
        });
    return { registry, hostEndpoint, frames, heard, mount };
}

afterEach(() => {
    for (const endpoint of open.splice(0)) {
        endpoint.close("test over");
    }
    vi.restoreAllMocks();
});

describe("drawing a plugin's component into a view", () => {
    const Greeting = (props: { name?: string }) => <p id="greeting">Hello {props.name ?? "nobody"}</p>;

    it("renders the component Studio named into the view's document, dressed as the window is", async () => {
        const { registry, frames, mount } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        const ref = registry.component(Greeting);
        await mount({ view: 1, frame: "v1", component: ref, props: { name: "Ada" } });
        expect(view.doc.getElementById("greeting")?.textContent).toBe("Hello Ada");
        // Nothing was drawn in the plugin's own, hidden, document.
        expect(document.getElementById("greeting")).toBeNull();
        expect(view.doc.documentElement.className).toBe("nl-studio");
        expect(view.doc.documentElement.style.getPropertyValue("--nl-primary")).toBe("1 2 3");
        expect(view.doc.documentElement.lang).toBe("ja");
    });

    it("renders again with new props, and takes the view down when told", async () => {
        const { registry, frames, mount, hostEndpoint } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 1, frame: "v1", component: registry.component(Greeting), props: { name: "Ada" } });
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UPDATE, 1, { name: "Grace" });
        });
        expect(view.doc.getElementById("greeting")?.textContent).toBe("Hello Grace");
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UNMOUNT, 1);
        });
        expect(view.doc.getElementById("root")?.innerHTML).toBe("");
        // An update for a view that is gone is nothing.
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UPDATE, 1, { name: "late" });
        });
        expect(view.doc.getElementById("root")?.innerHTML).toBe("");
    });

    it("keeps the component's state across updates, and starts afresh when the frame was loaded again", async () => {
        const { registry, frames, mount, hostEndpoint } = connect();
        const Counter = (props: { label?: string }) => {
            const [count, setCount] = React.useState(0);
            return <button id="count" onClick={() => setCount(value => value + 1)}>{props.label}:{count}</button>;
        };
        const first = viewFrame();
        frames.set("v1", first.window);
        const ref = registry.component(Counter);
        await mount({ view: 1, frame: "v1", component: ref, props: { label: "a" } });
        // A press in the view's document runs the plugin's handler, which lives in this frame.
        await act(async () => {
            first.doc.getElementById("count")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UPDATE, 1, { label: "b" });
        });
        expect(first.doc.getElementById("count")?.textContent).toBe("b:1");

        // The same view number over a new document: the old root is let go.
        const second = viewFrame();
        frames.set("v1", second.window);
        await mount({ view: 1, frame: "v1", component: ref, props: { label: "c" } });
        expect(second.doc.getElementById("count")?.textContent).toBe("c:0");
    });

    it("refuses a view it cannot reach or a component it does not hold", async () => {
        const { registry, hostEndpoint, frames } = connect();
        const ref = registry.component(Greeting);
        await expect(hostEndpoint.call(REALM_VIEW_MOUNT, { view: 1, frame: "elsewhere", component: ref, props: {}, appearance: APPEARANCE }))
            .rejects.toThrow(/cannot be reached/);
        frames.set("v1", viewFrame().window);
        await expect(hostEndpoint.call(REALM_VIEW_MOUNT, { view: 1, frame: "v1", component: ref + 40, props: {}, appearance: APPEARANCE }))
            .rejects.toThrow(/did not register/);
    });

    it("tells Studio when the component throws, and leaves the view empty", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { registry, frames, mount, heard } = connect();
        const Broken = (): React.ReactElement => {
            throw new Error("achievements.json is not valid");
        };
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 4, frame: "v1", component: registry.component(Broken) });
        await vi.waitFor(() => expect(heard).toContainEqual(["failed", 4, "achievements.json is not valid"]));
        expect(view.doc.getElementById("root")?.innerHTML).toBe("");
    });

    it("tells Studio about a press inside the view", async () => {
        const { registry, frames, mount, heard, hostEndpoint } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 2, frame: "v1", component: registry.component(Greeting) });
        view.doc.getElementById("greeting")?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await vi.waitFor(() => expect(heard).toContainEqual(["pressed", 2]));
        // Not after the view is gone.
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UNMOUNT, 2);
        });
        heard.length = 0;
        view.doc.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(heard).toEqual([]);
    });

    it("applies a change of the window's look to every view that is up", async () => {
        const { registry, frames, mount, hostEndpoint } = connect();
        const a = viewFrame();
        const b = viewFrame();
        frames.set("a", a.window);
        frames.set("b", b.window);
        const ref = registry.component(Greeting);
        await mount({ view: 1, frame: "a", component: ref });
        await mount({ view: 2, frame: "b", component: ref });
        await hostEndpoint.call(REALM_VIEW_APPEARANCE, { className: "nl-studio nl-reduce-motion", style: "--nl-primary: 9 9 9;", lang: "en", tipDelay: 0 });
        for (const view of [a, b]) {
            expect(view.doc.documentElement.className).toBe("nl-studio nl-reduce-motion");
            expect(view.doc.documentElement.style.getPropertyValue("--nl-primary")).toBe("9 9 9");
            expect(view.doc.documentElement.lang).toBe("en");
        }
    });
});

describe("a view whose writing controls Studio switched off", () => {
    const Save = () => {
        const guard = useFreezeGuard();
        return <button id="save" {...guard.writes()}>Save</button>;
    };

    it("greys them with Studio's sentence, and brings them back when Studio says so", async () => {
        const { registry, frames, mount, hostEndpoint } = connect();
        const first = viewFrame();
        const second = viewFrame();
        frames.set("v1", first.window);
        frames.set("v2", second.window);
        const ref = registry.component(Save);
        await mount({ view: 1, frame: "v1", component: ref, freeze: { frozen: true, reason: "The project is frozen." } });
        await mount({ view: 2, frame: "v2", component: ref });
        const button = (doc: Document) => doc.getElementById("save") as HTMLButtonElement;
        expect(button(first.doc).disabled).toBe(true);
        expect(button(first.doc).getAttribute("data-tip")).toBe("The project is frozen.");
        // Per view: the same component elsewhere in the window is not switched off with it.
        expect(button(second.doc).disabled).toBe(false);

        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_FREEZE, 1, { frozen: false, reason: "" });
        });
        expect(button(first.doc).disabled).toBe(false);
        expect(button(first.doc).hasAttribute("data-tip")).toBe(false);
    });
});

describe("keys pressed inside a view", () => {
    const Field = () => (
        <input
            id="field"
            onKeyDown={event => {
                if (event.key === "F2") {
                    event.preventDefault();
                }
            }}
        />
    );
    const press = (doc: Document, init: KeyboardEventInit) => {
        const field = doc.getElementById("field");
        act(() => {
            field?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
        });
    };
    const settle = () => act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });

    it("tells Studio about the keys a shortcut or a dismissal is made of, and keeps typing to itself", async () => {
        const { registry, frames, mount, heard } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 4, frame: "v1", component: registry.component(Field) });

        press(view.doc, { key: "a", code: "KeyA" });
        press(view.doc, { key: "Enter", code: "Enter" });
        press(view.doc, { key: "Shift", code: "ShiftLeft", shiftKey: true });
        press(view.doc, { key: "Control", code: "ControlLeft", ctrlKey: true });
        // Answered by the plugin's own handler: not Studio's to act on as well.
        press(view.doc, { key: "F2", code: "F2" });
        // Part of typing with an input method.
        press(view.doc, { key: "Process", code: "KeyA", isComposing: true, ctrlKey: true });
        await settle();
        expect(heard.filter(entry => entry[0] === "key")).toEqual([]);

        press(view.doc, { key: "Escape", code: "Escape" });
        press(view.doc, { key: "p", code: "KeyP", ctrlKey: true });
        press(view.doc, { key: "F5", code: "F5", shiftKey: true });
        await settle();
        expect(heard.filter(entry => entry[0] === "key")).toEqual([
            ["key", 4, { key: "Escape", code: "Escape", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false }],
            ["key", 4, { key: "p", code: "KeyP", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false }],
            ["key", 4, { key: "F5", code: "F5", ctrlKey: false, shiftKey: true, altKey: false, metaKey: false, repeat: false }],
        ]);
    });

    it("hands the arrows and Enter to a context menu that is up, and to nothing else meanwhile", async () => {
        const { registry, frames, mount, heard } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        const WithMenu = () => (
            <>
                <Field />
                <ContextMenu visible position={{ x: 1, y: 1 }} onClose={() => undefined} items={[{ id: "a", label: "A" }]} />
            </>
        );
        await mount({ view: 4, frame: "v1", component: registry.component(WithMenu) });
        await settle();
        const field = view.doc.getElementById("field")!;
        const arrow = new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
        act(() => void field.dispatchEvent(arrow));
        press(view.doc, { key: "a", code: "KeyA" });
        await settle();
        expect(arrow.defaultPrevented).toBe(true);
        expect(heard.filter(entry => entry[0] === "key").map(entry => (entry[2] as { key: string }).key)).toEqual(["ArrowDown"]);
    });

    it("stops listening when the view is taken down", async () => {
        const { registry, frames, mount, heard, hostEndpoint } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 4, frame: "v1", component: registry.component(Field) });
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UNMOUNT, 4);
        });
        act(() => {
            view.doc.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        await settle();
        expect(heard.filter(entry => entry[0] === "key")).toEqual([]);
    });
});

describe("a control in a view that has a tooltip", () => {
    const Toolbar = () => (
        <div>
            <button id="save" data-tip="Save the list" data-tip-shortcut="Ctrl+S" data-tip-side="bottom">Save</button>
            <button id="plain">Plain</button>
        </div>
    );
    const over = (element: Element | null | undefined): void => {
        element?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 }));
    };
    const tips = (heard: Array<[string, ...unknown[]]>) => heard.filter(entry => entry[0] === "tip");
    const settle = () => new Promise(resolve => setTimeout(resolve, 30));

    it("asks Studio for the bubble once the pointer has rested on it, and to take it down after", async () => {
        const { registry, frames, mount, heard } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 6, frame: "v1", component: registry.component(Toolbar) });
        over(view.doc.getElementById("save"));
        await vi.waitFor(() => expect(tips(heard)).toHaveLength(1));
        expect(tips(heard)[0]).toEqual(["tip", 6, {
            rect: { x: 0, y: 0, width: 0, height: 0 },
            text: "Save the list",
            side: "bottom",
            shortcut: "Ctrl+S",
        }]);
        // Nothing is drawn in the view itself: it would be cut off at the view's edge.
        expect(view.doc.querySelector("[role='tooltip']")).toBeNull();
        view.doc.getElementById("save")?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await vi.waitFor(() => expect(tips(heard).at(-1)).toEqual(["tip", 6, null]));
    });

    it("says nothing for a control without one, or once the view is gone", async () => {
        const { registry, frames, mount, heard, hostEndpoint } = connect();
        const view = viewFrame();
        frames.set("v1", view.window);
        await mount({ view: 6, frame: "v1", component: registry.component(Toolbar) });
        over(view.doc.getElementById("plain"));
        await settle();
        expect(tips(heard)).toEqual([]);
        const save = view.doc.getElementById("save");
        await act(async () => {
            await hostEndpoint.call(REALM_VIEW_UNMOUNT, 6);
        });
        over(save);
        over(view.doc.body);
        await settle();
        expect(tips(heard)).toEqual([]);
    });
});

describe("what crosses in place of a component or an icon", () => {
    it("is one number per component, however often it is registered", () => {
        const { registry } = connect();
        const A = (): null => null;
        const B = React.memo(() => null);
        expect(registry.component(A)).toBe(registry.component(A));
        expect(registry.component(B)).toBe(registry.component(B));
        expect(registry.component(A)).not.toBe(registry.component(B));
        for (const bad of [undefined, null, "Panel", 3]) {
            expect(() => registry.component(bad)).toThrow(/must be a React component/);
        }
    });

    it("is the markup of the svg an icon draws, and nothing for anything else", () => {
        const { registry } = connect();
        const Icon = () => (
            <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor"><path d="M1 1h22" /></svg>
        );
        const icon = registry.icon(<Icon />);
        expect(icon?.svg).toMatch(/^<svg[\s>]/);
        expect(icon?.svg).toContain("xmlns=\"http://www.w3.org/2000/svg\"");
        expect(icon?.svg).toContain("M1 1h22");
        // Well-formed, so it can be read as an image.
        expect(new DOMParser().parseFromString(icon?.svg ?? "", "image/svg+xml").querySelector("parsererror")).toBeNull();

        expect(registry.icon(undefined)).toBeUndefined();
        expect(registry.icon("star")).toBeUndefined();
        expect(registry.icon(<span>text</span>)).toBeUndefined();
        // Nothing is left behind in the plugin's document.
        expect(document.querySelector("svg")).toBeNull();
    });
});
