import { describe, expect, it } from "vitest";
import type { FrameInputNotice } from "@shared/types/frameInput";
import { watchFrameInput, type FrameInputContents } from "./frameInput";

function contents(focused: number | null | "gone" = null) {
    const listeners = new Map<string, (event: unknown, payload: never) => void>();
    const told: FrameInputNotice[] = [];
    const state = { focused };
    const fake = {
        on: (event: string, listener: (event: unknown, payload: never) => void) => void listeners.set(event, listener),
        get focusedFrame() {
            if (state.focused === "gone") {
                throw new Error("Render frame was disposed before WebFrameMain could be accessed");
            }
            return state.focused === null ? null : { frameTreeNodeId: state.focused };
        },
        mainFrame: { frameTreeNodeId: 1 },
    };
    watchFrameInput(fake as unknown as FrameInputContents, notice => void told.push(notice));
    const mouse = (type: string) => listeners.get("before-mouse-event")?.({}, { type } as never);
    const key = (input: Record<string, unknown>) => listeners.get("before-input-event")?.({}, input as never);
    return { told, state, mouse, key };
}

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
