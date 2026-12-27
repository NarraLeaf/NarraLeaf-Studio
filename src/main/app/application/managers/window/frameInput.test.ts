import { describe, expect, it } from "vitest";
import type { FrameInputNotice } from "@shared/types/frameInput";
import { watchFrameInput, type FrameInputContents } from "./frameInput";

/** A frame as the main process sees one: where it is in the tree, and what it shows. */
type Frame = { frameTreeNodeId: number; url?: string; parent?: Frame | null };

function contents(focused: number | Frame | null | "gone" = null) {
    const listeners = new Map<string, (event: unknown, payload: never) => void>();
    const told: FrameInputNotice[] = [];
    const state = { focused };
    /** How many keys were stopped before any frame was handed them. */
    const kept = { count: 0 };
    const fake = {
        on: (event: string, listener: (event: unknown, payload: never) => void) => void listeners.set(event, listener),
        get focusedFrame() {
            if (state.focused === "gone") {
                throw new Error("Render frame was disposed before WebFrameMain could be accessed");
            }
            return typeof state.focused === "number" ? { frameTreeNodeId: state.focused } : state.focused;
        },
        mainFrame: { frameTreeNodeId: 1 },
    };
    watchFrameInput(fake as unknown as FrameInputContents, notice => void told.push(notice));
    const mouse = (type: string) => listeners.get("before-mouse-event")?.({}, { type } as never);
    const key = (input: Record<string, unknown>) => listeners.get("before-input-event")?.({ preventDefault: () => void (kept.count += 1) }, input as never);
    return { told, state, mouse, key, kept };
}

const PAGE: Frame = { frameTreeNodeId: 1, url: "file:///studio/windows/workspace/index.html", parent: null };
const CODE: Frame = { frameTreeNodeId: 5, url: "app://pf-0123456789abcdef0123456789abcdef/frame.html", parent: PAGE };
const VIEW: Frame = { frameTreeNodeId: 6, url: "app://pf-0123456789abcdef0123456789abcdef/view.html", parent: PAGE };

describe("what the main process tells a window's page of the input it cannot see", () => {
    it("tells of a button going down, and of nothing else the pointer does", () => {
        const { told, mouse } = contents();
        for (const type of ["mouseMove", "mouseEnter", "mouseLeave", "mouseUp", "mouseWheel", "contextMenu"]) {
            mouse(type);
        }
        expect(told).toEqual([]);
        mouse("mouseDown");
        expect(told).toEqual([{ kind: "press" }]);
    });

    it("tells of a key pressed with focus inside a frame, as the page would have heard it", () => {
        const { told, key } = contents(7);
        key({ type: "keyDown", key: "f", code: "KeyF", control: true, shift: false, alt: false, meta: false, isAutoRepeat: false });
        key({ type: "keyUp", key: "f", code: "KeyF", control: true });
        key({ type: "keyDown", key: "Escape", code: "Escape", isAutoRepeat: true });
        expect(told).toEqual([
            { kind: "key", key: "f", code: "KeyF", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false },
            { kind: "key", key: "Escape", code: "Escape", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: true },
        ]);
    });

    it("delivers no key to the frame a plugin's code runs in, and tells the page there was one", () => {
        // Nothing of that frame is on screen: a key headed there is one the author meant for
        // something else, in the moment before Studio's page has taken the focus back.
        const { told, kept, key } = contents(CODE);
        key({ type: "keyDown", key: "p", code: "KeyP" });
        key({ type: "char", key: "p", code: "KeyP" });
        key({ type: "keyUp", key: "p", code: "KeyP" });
        // Down, the character and up: none arrives.
        expect(kept.count).toBe(3);
        // Told once for the key, and with nothing of which key it was.
        expect(told).toEqual([{ kind: "withheld" }]);
    });

    it("keeps keys from whatever that frame nests inside itself, wherever it loaded it from", () => {
        const nested: Frame = { frameTreeNodeId: 9, url: "https://example.com/", parent: { frameTreeNodeId: 8, url: "about:blank", parent: CODE } };
        const { told, kept, key } = contents(nested);
        key({ type: "keyDown", key: "p", code: "KeyP" });
        expect(kept.count).toBe(1);
        expect(told).toEqual([{ kind: "withheld" }]);
    });

    it("delivers keys to a view the plugin draws in, and to every frame that is not a plugin's code", () => {
        const pressed = { type: "keyDown", key: "p", code: "KeyP" };
        const asTold = { kind: "key", key: "p", code: "KeyP", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false };
        for (const frame of [
            VIEW,
            // The same document's name on a host that is not a plugin's.
            { frameTreeNodeId: 7, url: "app://plugins/frame.html", parent: PAGE },
            { frameTreeNodeId: 7, url: "https://example.com/frame.html", parent: PAGE },
            // A view is not made the plugin's code by what is nested in it or what it is called.
            { frameTreeNodeId: 9, url: "app://pf-0123456789abcdef0123456789abcdef/frame.html", parent: VIEW },
            { frameTreeNodeId: 7, url: "not an address", parent: PAGE },
            { frameTreeNodeId: 7, parent: PAGE },
        ] satisfies Frame[]) {
            const { told, kept, key } = contents(frame);
            key(pressed);
            expect(kept.count, String(frame.url)).toBe(0);
            expect(told, String(frame.url)).toEqual([asTold]);
        }
        // And to the page itself.
        const { told, kept, key } = contents(PAGE);
        key(pressed);
        expect(kept.count).toBe(0);
        expect(told).toEqual([]);
    });

    it("says nothing of a key typed into the page itself, or into nothing", () => {
        // What the author types in Studio's own page is the page's to hear and nobody else's.
        const { told, state, key } = contents(1);
        key({ type: "keyDown", key: "a", code: "KeyA" });
        state.focused = null;
        key({ type: "keyDown", key: "a", code: "KeyA" });
        state.focused = "gone";
        key({ type: "keyDown", key: "a", code: "KeyA" });
        expect(told).toEqual([]);
    });
});
