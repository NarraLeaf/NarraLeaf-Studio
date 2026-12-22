import { describe, expect, it } from "vitest";
import { headAround, headFrame } from "./headDetection";

/** A 100 x 200 picture, opaque from `top` down in the columns `from`..`to`. */
function figure(top: number, from = 0, to = 99): Uint8Array {
    const rgba = new Uint8Array(100 * 200 * 4);
    for (let y = top; y < 200; y++) {
        for (let x = from; x <= to; x++) rgba[(y * 100 + x) * 4 + 3] = 255;
    }
    return rgba;
}

describe("headAround", () => {
    const face = { x: 30, y: 60, size: 40, votes: 5 };

    it("reaches from the chin to where the figure ends above the face", () => {
        expect(headAround(face, figure(30), 100, 200)).toEqual({ x0: 17, y0: 30, x1: 83, y1: 96 });
    });

    it("reads the outline above the face only, not a hand raised beside it", () => {
        const rgba = figure(30);
        for (let y = 0; y < 30; y++) rgba[(y * 100 + 90) * 4 + 3] = 255;
        expect(headAround(face, rgba, 100, 200).y0).toBe(30);
    });

    it("uses the usual proportion where there is no outline to read, or an unlikely one", () => {
        const usual = 96 - 40 * 1.55;
        expect(headAround(face, figure(0), 100, 200).y0).toBeCloseTo(usual);
        expect(headAround(face, figure(75), 100, 200).y0).toBeCloseTo(usual);
    });
});

describe("headFrame", () => {
    it("is a padded square on the longer side, centred on the head", () => {
        const frame = headFrame({ x0: 400, y0: 100, x1: 600, y1: 300 }, 1000, 2000);
        const size = 200 * 1.12;
        expect(frame.w * 1000).toBeCloseTo(size);
        expect(frame.h * 2000).toBeCloseTo(size);
        expect(frame.x * 1000 + (frame.w * 1000) / 2).toBeCloseTo(500);
        expect(frame.y * 2000 + (frame.h * 2000) / 2).toBeCloseTo(200);
    });

    it("stays inside the picture", () => {
        const frame = headFrame({ x0: -20, y0: -30, x1: 180, y1: 170 }, 1000, 2000);
        expect(frame.x).toBe(0);
        expect(frame.y).toBe(0);
        const wide = headFrame({ x0: 0, y0: 0, x1: 900, y1: 900 }, 1000, 600);
        expect(wide.h).toBe(1);
        expect(wide.w * 1000).toBeCloseTo(600);
    });
});
