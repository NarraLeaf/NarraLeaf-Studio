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

    it("says a key was kept from a frame that shows nothing, as neither a press nor a key in a view", () => {
        const input = createAuthorInput();
        const press = vi.fn();
        const key = vi.fn();
        const withheld = vi.fn();
        input.onPress(press);
        input.onKey(key);
        const stop = input.onWithheld(withheld);

        input.tell({ kind: "withheld" });
        expect(withheld).toHaveBeenCalledTimes(1);
        // The author did nothing in the plugin's view by it: nothing that asks whether they did
        // is told a thing.
        expect(press).not.toHaveBeenCalled();
        expect(key).not.toHaveBeenCalled();

        stop();
        input.tell({ kind: "withheld" });
        expect(withheld).toHaveBeenCalledTimes(1);
    });
});
