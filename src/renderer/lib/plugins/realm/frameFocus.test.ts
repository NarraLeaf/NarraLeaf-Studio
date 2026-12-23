import { describe, expect, it } from "vitest";
import { FRAME_FOCUS_AT_WILL, frameFocusIsHeld } from "./frameFocus";

describe("what a plugin's frame is told of moving the keyboard's focus", () => {
    it("lets one kind do so at any time, in the words Chromium reads: the frame at the address it was made for", () => {
        expect(FRAME_FOCUS_AT_WILL).toBe("focus-without-user-activation 'src'");
    });

    it("knows whether a frame of a plugin's origin, with nothing said for it, is held back in this window", () => {
        const ORIGIN = "app://pf-0123456789abcdef0123456789abcdef";
        const page = (features: string[], allowed: (origin: string) => boolean) => {
            const asked: Array<[string, string | undefined]> = [];
            const doc = { featurePolicy: { features: () => features, allowsFeature: (feature: string, origin?: string) => (asked.push([feature, origin]), allowed(String(origin))) } };
            return { doc: doc as unknown as Document, asked };
        };
        const held = page(["fullscreen", "focus-without-user-activation"], () => false);
        expect(frameFocusIsHeld(held.doc, ORIGIN)).toBe(true);
        // Asked of the plugin's origin, not of the page's own - which is always let.
        expect(held.asked).toEqual([["focus-without-user-activation", ORIGIN]]);
        // The window was started without the feature, or Chromium has none by this name any more:
        // it answers "not allowed" for a name it does not know, which must not read as held.
        expect(frameFocusIsHeld(page(["fullscreen"], () => false).doc, ORIGIN)).toBe(false);
        // Or it has the feature and lets any frame do as it likes unless told otherwise.
        expect(frameFocusIsHeld(page(["focus-without-user-activation"], () => true).doc, ORIGIN)).toBe(false);
        expect(frameFocusIsHeld({} as Document, ORIGIN)).toBe(false);
        expect(frameFocusIsHeld({ featurePolicy: { features: () => { throw new Error("gone"); } } } as unknown as Document, ORIGIN)).toBe(false);
    });
});
