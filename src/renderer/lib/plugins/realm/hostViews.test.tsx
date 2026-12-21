// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { createPluginViewHost } from "./hostViews";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmViewMount,
} from "./protocol";

const VIEW_URL = "app://pf-0123456789abcdef0123456789abcdef/view.html";

const open: RealmEndpoint[] = [];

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
    });
    const views = createPluginViewHost(hostEndpoint, VIEW_URL);
    hostEndpoint.expose(views.methods);
    const heard = (kind: string) => told.filter(entry => entry[0] === kind);
    return { views, hostEndpoint, frameEndpoint, told, heard };
}

/**
 * The stand-in as the workspace uses it: with whatever props a panel, a tab or a preview is given.
 */
function standIn(views: ReturnType<typeof createPluginViewHost>, ref: number, label: string) {
    return views.component(ref, label) as React.FunctionComponent<Record<string, unknown>>;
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
        await frameEndpoint.call(REALM_VIEW_PRESSED, -1);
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

    it("repeats a press inside a view on the frame, so what closes on a press elsewhere closes", async () => {
        const { views, heard, frameEndpoint } = connect();
        const View = standIn(views, 1, "Tab");
        const { container } = render(<View tabId="t" />);
        fireEvent.load(frameOf(container));
        await vi.waitFor(() => expect(heard("mount")).toHaveLength(1));
        const view = (heard("mount")[0][1] as RealmViewMount).view;
        const presses: EventTarget[] = [];
        const onPress = (event: Event): void => void presses.push(event.target as EventTarget);
        document.addEventListener("mousedown", onPress);
        try {
            await frameEndpoint.call(REALM_VIEW_PRESSED, view);
            expect(presses).toEqual([frameOf(container)]);
            // A number that names no view of this plugin does nothing.
            await frameEndpoint.call(REALM_VIEW_PRESSED, view + 100);
            expect(presses).toHaveLength(1);
        } finally {
            document.removeEventListener("mousedown", onPress);
        }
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

    it("keeps one stand-in per component and name, and refuses a view that names no component", () => {
        const { views } = connect();
        expect(views.component(2, "Tab")).toBe(views.component(2, "Tab"));
        expect(views.component(2, "Tab")).not.toBe(views.component(2, "Other tab"));
        expect(views.component(2, "Tab")).not.toBe(views.component(3, "Tab"));
        for (const bad of [undefined, null, "2", 0, -1, 1.5, {}, () => null]) {
            expect(() => views.component(bad, "x")).toThrow(/must name the component/);
        }
    });

    it("draws nothing once the plugin is gone", () => {
        const { views } = connect();
        const View = standIn(views, 1, "Tab");
        views.dispose();
        const { container } = render(<View tabId="t" />);
        expect(container.innerHTML).toBe("");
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
});
