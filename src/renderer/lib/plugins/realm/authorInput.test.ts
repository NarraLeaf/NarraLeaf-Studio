import { describe, expect, it, vi } from "vitest";
import { createAuthorInput } from "./authorInput";

describe("what the main process reports of the author's input", () => {
    it("passes a press and a key to whoever listens, and stops when they stop", () => {
        const input = createAuthorInput();
        const press = vi.fn();
        const key = vi.fn();
        const stopPress = input.onPress(press);
        const stopKey = input.onKey(key);

        input.tell({ kind: "press" });
        input.tell({ kind: "key", key: "f", code: "KeyF", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false });
        expect(press).toHaveBeenCalledTimes(1);
        // As a key crosses from a frame, so the two can be held against each other field by field.
        expect(key.mock.calls).toEqual([[{ key: "f", code: "KeyF", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false }]]);

        stopPress();
        stopKey();
        input.tell({ kind: "press" });
        input.tell({ kind: "key", key: "a", code: "KeyA", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false });
        expect(press).toHaveBeenCalledTimes(1);
        expect(key).toHaveBeenCalledTimes(1);
    });
});
