import { describe, expect, it } from "vitest";
import { findFace } from "./faceCascade";
import { NARRA_GREY, NARRA_PX } from "./faceCascade.fixture";
import { findHead } from "./headDetection";

const narra = Uint8Array.from(Buffer.from(NARRA_GREY, "base64"));

/** Narra as a sprite's pixels, on a larger transparent canvas, or on a grey background. */
function sprite(width: number, height: number, left: number, top: number, background?: number): Uint8Array {
    const rgba = new Uint8Array(width * height * 4);
    if (background !== undefined) {
        for (let index = 0; index < width * height; index++) rgba.set([background, background, background, 255], index * 4);
    }
    for (let y = 0; y < NARRA_PX; y++) {
        for (let x = 0; x < NARRA_PX; x++) {
            const grey = narra[y * NARRA_PX + x];
            if (grey !== 255) rgba.set([grey, grey, grey, 255], ((y + top) * width + x + left) * 4);
        }
    }
    return rgba;
}

function turned(degrees: number): Uint8Array {
    const out = new Uint8Array(narra.length).fill(255);
    const cos = Math.cos((degrees * Math.PI) / 180), sin = Math.sin((degrees * Math.PI) / 180), c = (NARRA_PX - 1) / 2;
    for (let y = 0; y < NARRA_PX; y++) {
        for (let x = 0; x < NARRA_PX; x++) {
            const fx = Math.round(c + (x - c) * cos + (y - c) * sin), fy = Math.round(c - (x - c) * sin + (y - c) * cos);
            if (fx >= 0 && fy >= 0 && fx < NARRA_PX && fy < NARRA_PX) out[y * NARRA_PX + x] = narra[fy * NARRA_PX + fx];
        }
    }
    return out;
}

describe("findFace", () => {
    it("finds a drawn face", () => {
        const face = findFace(narra, NARRA_PX, NARRA_PX)!;
        expect(face).not.toBeNull();
        expect(face.x + face.size / 2).toBeGreaterThan(NARRA_PX * 0.35);
        expect(face.x + face.size / 2).toBeLessThan(NARRA_PX * 0.65);
        expect(face.size).toBeGreaterThan(NARRA_PX * 0.2);
        expect(face.size).toBeLessThan(NARRA_PX * 0.6);
    });

    it.each([-25, 25])("finds it tilted by %i degrees, where it is in the tilted picture", degrees => {
        const upright = findFace(narra, NARRA_PX, NARRA_PX)!;
        const face = findFace(turned(degrees), NARRA_PX, NARRA_PX)!;
        expect(face).not.toBeNull();
        const c = (NARRA_PX - 1) / 2, a = (degrees * Math.PI) / 180;
        const dx = upright.x + upright.size / 2 - c, dy = upright.y + upright.size / 2 - c;
        expect(Math.abs(face.x + face.size / 2 - (c + dx * Math.cos(a) - dy * Math.sin(a)))).toBeLessThan(upright.size * 0.35);
        expect(Math.abs(face.y + face.size / 2 - (c + dx * Math.sin(a) + dy * Math.cos(a)))).toBeLessThan(upright.size * 0.35);
    });

    it("finds none in an even picture, in stripes, or in one too small to hold a face", () => {
        expect(findFace(new Uint8Array(80 * 80).fill(200), 80, 80)).toBeNull();
        expect(findFace(Uint8Array.from({ length: 6400 }, (_, index) => (index % 80 < 40 ? 20 : 230)), 80, 80)).toBeNull();
        expect(findFace(new Uint8Array(100), 10, 10)).toBeNull();
    });
});

describe("findHead on a sprite", () => {
    it("takes the head up to where the figure ends, wherever it stands on the canvas", () => {
        let first = 0;
        while (narra.subarray(first * NARRA_PX, (first + 1) * NARRA_PX).every(value => value === 255)) first++;
        const head = findHead(sprite(160, 200, 40, 70), 160, 200)!;
        expect(head.y0).toBeGreaterThan(70 + first - 2);
        expect(head.y0).toBeLessThan(70 + first + 20);
        expect((head.x0 + head.x1) / 2).toBeGreaterThan(40 + NARRA_PX * 0.35);
        expect((head.x0 + head.x1) / 2).toBeLessThan(40 + NARRA_PX * 0.65);
        expect(head.x1 - head.x0).toBeCloseTo(head.y1 - head.y0);
    });

    it("uses a usual proportion when the picture has a background", () => {
        const face = findHead(sprite(160, 200, 40, 70, 180), 160, 200)!;
        expect(face).not.toBeNull();
        expect(face.y0).toBeGreaterThan(40);
        expect(face.y1).toBeLessThan(170);
    });

    it("answers null for a sprite with no face", () => {
        expect(findHead(new Uint8Array(100 * 100 * 4), 100, 100)).toBeNull();
    });
});
