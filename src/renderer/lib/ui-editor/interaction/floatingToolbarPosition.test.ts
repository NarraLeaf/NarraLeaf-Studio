import { describe, expect, it } from "vitest";
import { resolveFloatingToolbarPosition } from "./floatingToolbarPosition";

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
const surfaceRect = rect(100, 50, 800, 600);
const toolbar = { width: 56, height: 28 };

describe("where a selected element's bar goes", () => {
    it("sits over the top-left corner, kept on the canvas", () => {
        expect(resolveFloatingToolbarPosition({ targetRect: rect(300, 250, 80, 20), surfaceRect })).toEqual({ left: 200, top: 192 });
        expect(resolveFloatingToolbarPosition({ targetRect: rect(60, 60, 80, 20), surfaceRect })).toEqual({ left: 4, top: 34 });
    });

    it("moves beside a small element rather than over the ones stacked above it", () => {
        const targetRect = rect(110, 300, 4, 16);
        const neighbours = [rect(120, 260, 60, 14), rect(120, 278, 60, 14)];
        expect(resolveFloatingToolbarPosition({ targetRect, surfaceRect, toolbar, neighbours }))
            .toEqual({ left: 38, top: 272 });
    });

    it("stays where it was when every side is taken, and ignores what the element lies on", () => {
        const targetRect = rect(300, 250, 80, 20);
        const backdrop = rect(100, 50, 800, 600);
        expect(resolveFloatingToolbarPosition({ targetRect, surfaceRect, toolbar, neighbours: [backdrop] })).toEqual({ left: 200, top: 192 });
        const everywhere = [rect(300, 200, 80, 45), rect(400, 250, 80, 20), rect(300, 280, 80, 60)];
        expect(resolveFloatingToolbarPosition({ targetRect, surfaceRect, toolbar, neighbours: everywhere })).toEqual({ left: 200, top: 192 });
    });
});
