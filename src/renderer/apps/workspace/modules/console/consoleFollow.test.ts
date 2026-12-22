import { describe, expect, it } from "vitest";
import { followsConsoleTail } from "./consoleFollow";

const view = (scrollTop: number, scrollHeight: number) => ({ scrollTop, scrollHeight, clientHeight: 180 });

describe("whether the console keeps following", () => {
    it("goes on when its own jump is reported after more lines have come in", () => {
        // Recorded from a running Studio: jumped to 101 with 280 px of lines, reported at 320.
        expect(followsConsoleTail(true, 101, view(101, 320))).toBe(true);
    });

    it("stops when the author scrolls up", () => {
        expect(followsConsoleTail(true, 400, view(340, 580))).toBe(false);
    });

    it("stays stopped while they scroll about in the middle", () => {
        expect(followsConsoleTail(false, 100, view(200, 580))).toBe(false);
    });

    it("starts again at the end", () => {
        expect(followsConsoleTail(false, 200, view(390, 580))).toBe(true);
    });

    it("is still following when lines leave and the view is pushed up to the new end", () => {
        expect(followsConsoleTail(true, 400, view(120, 300))).toBe(true);
    });
});
