import { describe, expect, it } from "vitest";
import { placeTutorialCard } from "./placement";

const viewport = { width: 800, height: 500 };
const card = { width: 320, height: 180 };

describe("placeTutorialCard", () => {
    it("centres the card when there is no target", () => {
        expect(placeTutorialCard(null, card, viewport)).toEqual({ left: 240, top: 160 });
    });

    it("prefers the space below the target", () => {
        expect(placeTutorialCard({ left: 100, top: 80, width: 240, height: 40 }, card, viewport))
            .toEqual({ left: 60, top: 134 });
    });

    it("flips above a target near the bottom", () => {
        expect(placeTutorialCard({ left: 100, top: 420, width: 240, height: 40 }, card, viewport))
            .toEqual({ left: 60, top: 226 });
    });

    it("places beside a target that fills the height", () => {
        expect(placeTutorialCard({ left: 30, top: 20, width: 500, height: 460 }, card, viewport))
            .toEqual({ left: 468, top: 160 });
    });

    it("clamps a small viewport instead of placing the card off-screen", () => {
        expect(placeTutorialCard({ left: 0, top: 0, width: 200, height: 100 }, card, { width: 300, height: 160 }))
            .toEqual({ left: 12, top: 12 });
    });

    it("keeps the card below the window titlebar", () => {
        expect(placeTutorialCard(null, card, viewport, 40)).toEqual({ left: 240, top: 180 });
        expect(placeTutorialCard({ left: 300, top: 5, width: 180, height: 30 }, card, viewport, 40))
            .toEqual({ left: 230, top: 52 });
    });
});
