import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { FRAME_FOCUS_BLINK_FEATURE, withFrameFocusHeld } from "./frameFocus";

describe("the window that holds plugins' frames", () => {
    it("is run so that a frame's script does not move the keyboard's focus to it unbidden", () => {
        expect(FRAME_FOCUS_BLINK_FEATURE).toBe("BlockingFocusWithoutUserActivation");
        expect(withFrameFocusHeld()).toEqual({ enableBlinkFeatures: FRAME_FOCUS_BLINK_FEATURE });
    });

    it("keeps whatever else the window was to be opened with", () => {
        expect(withFrameFocusHeld({ spellcheck: false, enableBlinkFeatures: "CSSNesting, OverlayScrollbars" })).toEqual({
            spellcheck: false,
            enableBlinkFeatures: `CSSNesting,OverlayScrollbars,${FRAME_FOCUS_BLINK_FEATURE}`,
        });
        // Asked for twice, it is there once.
        expect(withFrameFocusHeld(withFrameFocusHeld()).enableBlinkFeatures).toBe(FRAME_FOCUS_BLINK_FEATURE);
    });

    it("is every workspace window, and what the window is given survives to its web preferences", () => {
        // The call sits where a workspace window's options are put together; this is what notices
        // it being dropped from there, which no test of the function above would.
        const app = readFileSync(path.resolve(__dirname, "../../../app.ts"), "utf-8");
        const made = app.indexOf("new AppWindow<WindowAppType.Workspace>(this, config, props)");
        expect(made).toBeGreaterThan(0);
        expect(app.slice(made - 700, made)).toContain("webPreferences: withFrameFocusHeld(options.webPreferences)");
        // And the window keeps what it was given: its own settings are laid over the caller's,
        // not put in their place.
        const instance = readFileSync(path.resolve(__dirname, "./windowInstance.ts"), "utf-8");
        expect(instance.replace(/\s+/g, " ")).toContain("{ ...options?.webPreferences, ...windowWebPreferences(config) }");
    });
});
