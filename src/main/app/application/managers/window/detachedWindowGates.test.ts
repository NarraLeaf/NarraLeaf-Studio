import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * A plugin's view is not drawn in an editor window that was moved out of the workspace: the page
 * refuses, and says so where the view would have been. That refusal is all that stands between a
 * plugin's frame and a window the main process never made ready for one. This reads the three
 * places involved and fails the day one of them moves without the others.
 */
const SRC = path.resolve(__dirname, "../../../../..");
const read = (file: string): string => fs.readFileSync(path.join(SRC, file), "utf-8");

/** What the main process gives a window that holds plugins' frames, each by the call that gives it. */
const GATES = ["confine(", "guardPluginFrames(", "holdBackWebRtc(", "watchFrameInput("] as const;

/** The part of `appWindow.ts` that sets a detached window up. */
function detachedWindowSetup(): string {
    const source = read("main/app/application/managers/window/appWindow.ts");
    const from = source.indexOf('webContents.on("did-create-window"');
    const to = source.indexOf('webContents.on("will-attach-webview"', from);
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    return source.slice(from, to)
        // What it says about the gates is not having them.
        .replace(/\/\/.*$/gm, "");
}

describe("a plugin's view and an editor window of its own", () => {
    it("names gates that the workspace window is in fact given", () => {
        // Keeps the list honest: a gate that was renamed fails here, not by quietly passing below.
        const launch = read("main/app/app.ts");
        for (const gate of GATES) {
            expect(launch.includes(gate), `app.ts no longer calls ${gate}`).toBe(true);
        }
        expect(launch.includes("withFrameFocusHeld("), "app.ts no longer holds frames' scripts back from taking focus").toBe(true);
    });

    it("is refused in the page for as long as that window has not been given every gate", () => {
        const views = read("renderer/lib/plugins/realm/hostViews.tsx");
        const refused = views.includes("frame.ownerDocument !== document")
            && views.includes("A plugin's view cannot be drawn in a window of its own");
        if (refused) {
            return;
        }
        const setup = detachedWindowSetup();
        const missing = GATES.filter(gate => !setup.includes(gate));
        expect(
            missing,
            "A plugin's view is no longer refused in a detached window, and that window is not given these. "
            + "Give it every gate the workspace window gets in app.ts - and check that its preferences carry the focus rule in frameFocus.ts - before a view is drawn there.",
        ).toEqual([]);
    });
});
