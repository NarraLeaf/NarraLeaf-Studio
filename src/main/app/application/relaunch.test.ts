import { describe, expect, it } from "vitest";
import { studioRelaunchOptions } from "./relaunch";

describe("studioRelaunchOptions", () => {
    it("restarts the AppImage file rather than its disappearing mount", () => {
        expect(studioRelaunchOptions({ APPIMAGE: "/home/me/NarraLeaf-Studio.AppImage" }, "linux"))
            .toEqual({ execPath: "/home/me/NarraLeaf-Studio.AppImage" });
    });

    it("uses Electron's default relaunch outside an AppImage", () => {
        expect(studioRelaunchOptions({}, "linux")).toBeUndefined();
        expect(studioRelaunchOptions({ APPIMAGE: "/tmp/app.AppImage" }, "darwin")).toBeUndefined();
        expect(studioRelaunchOptions({ APPIMAGE: "/tmp/app.AppImage" }, "win32")).toBeUndefined();
    });
});
