// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { pluginUi } from "@/plugin/ui";
import { REALM_REFUSALS } from "../protocol";
import { FRAME_UI_COMPONENTS, FRAME_UI_STAND_INS, frameUi } from "./ui";

/** Nothing: every name a plugin reads from `ui` in Studio's page it can read in a frame. */
const STILL_MISSING: string[] = [];

describe("`ui` in a plugin frame", () => {
    it("is Studio's own components, the very same ones, for every name that draws inside the view", () => {
        const studio = pluginUi as unknown as Record<string, unknown>;
        const frame = frameUi as unknown as Record<string, unknown>;
        expect(FRAME_UI_COMPONENTS.length).toBeGreaterThan(10);
        for (const name of FRAME_UI_COMPONENTS) {
            if (name === "Panel") {
                expect(frame.Panel).toEqual(studio.Panel);
            } else if (FRAME_UI_STAND_INS.includes(name)) {
                // Opens over the window, which only Studio may draw on: a stand-in, under the
                // name the plugin knows, and never Studio's own component.
                expect(typeof frame[name], name).toBe("function");
                expect(frame[name], name).not.toBe(studio[name]);
            } else {
                expect(frame[name], name).toBe(studio[name]);
            }
        }
    });

    it("says which component is missing, by name, instead of answering undefined", () => {
        const frame = frameUi as unknown as Record<string, unknown>;
        const missing = Object.keys(pluginUi).filter(name => !FRAME_UI_COMPONENTS.includes(name));
        // What is left out is written down here, so that adding to `ui` is a decision about frames too.
        expect(missing.sort()).toEqual(STILL_MISSING);
        for (const name of FRAME_UI_STAND_INS) {
            expect(FRAME_UI_COMPONENTS, name).toContain(name);
            expect(Object.keys(pluginUi), name).toContain(name);
        }
        for (const name of missing) {
            expect(() => frame[name], name).toThrow(`${REALM_REFUSALS.ui} (ui.${name})`);
        }
        expect(() => frame.NoSuchThing).toThrow(/ui\.NoSuchThing/);
        // Asking what it is does not throw.
        expect(String(frameUi)).toBe("[object Object]");
    });
});
