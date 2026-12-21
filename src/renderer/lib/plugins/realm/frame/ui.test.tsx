// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { pluginUi } from "@/plugin/ui";
import { REALM_REFUSALS } from "../protocol";
import { FRAME_UI_COMPONENTS, frameUi } from "./ui";

describe("`ui` in a plugin frame", () => {
    it("is Studio's own components, the very same ones, for every name it has", () => {
        const studio = pluginUi as unknown as Record<string, unknown>;
        const frame = frameUi as unknown as Record<string, unknown>;
        expect(FRAME_UI_COMPONENTS.length).toBeGreaterThan(10);
        for (const name of FRAME_UI_COMPONENTS) {
            if (name === "Panel") {
                expect(frame.Panel).toEqual(studio.Panel);
            } else {
                expect(frame[name], name).toBe(studio[name]);
            }
        }
    });

    it("says which component is missing, by name, instead of answering undefined", () => {
        const frame = frameUi as unknown as Record<string, unknown>;
        const missing = Object.keys(pluginUi).filter(name => !FRAME_UI_COMPONENTS.includes(name));
        // The ones that open something over the window, which a view cannot do from inside.
        expect(missing).toEqual(expect.arrayContaining(["Select", "Modal", "ContextMenu", "AssetSelector"]));
        for (const name of missing) {
            expect(() => frame[name], name).toThrow(`${REALM_REFUSALS.ui} (ui.${name})`);
        }
        expect(() => frame.NoSuchThing).toThrow(/ui\.NoSuchThing/);
        // Asking what it is does not throw.
        expect(String(frameUi)).toBe("[object Object]");
    });
});
