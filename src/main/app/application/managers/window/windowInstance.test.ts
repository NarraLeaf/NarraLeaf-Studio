import { describe, expect, it, vi } from "vitest";

const created: Array<Record<string, unknown>> = [];

vi.mock("electron", () => ({
    BrowserWindow: class {
        constructor(options: Record<string, unknown>) {
            created.push(options);
        }
        setWindowButtonVisibility(): void {}
        setWindowButtonPosition(): void {}
    },
}));

const { WindowInstance, windowWebPreferences } = await import("./windowInstance");

describe("how a Studio window's page is run", () => {
    it("says outright what keeps the preload and Node out of a frame inside the page", () => {
        const preferences = windowWebPreferences({ isolated: true, preload: "C:/Studio/dist/preload.js" });
        // Electron's defaults today - which is why they are pinned here and not left unsaid.
        expect(preferences.nodeIntegrationInSubFrames).toBe(false);
        expect(preferences.nodeIntegration).toBe(false);
        expect(preferences.sandbox).toBe(true);
        expect(preferences.contextIsolation).toBe(true);
        expect(preferences.preload).toBe("C:/Studio/dist/preload.js");
    });

    it("lets no window's own options say otherwise", () => {
        new WindowInstance({
            isolated: true,
            preload: "C:/Studio/dist/preload.js",
            options: {
                width: 800,
                webPreferences: { nodeIntegrationInSubFrames: true, nodeIntegration: true, sandbox: false, contextIsolation: false, zoomFactor: 1.25 },
            },
        });
        const options = created.at(-1) as { width: number; webPreferences: Record<string, unknown> };
        expect(options.width).toBe(800);
        expect(options.webPreferences).toMatchObject({
            nodeIntegrationInSubFrames: false,
            nodeIntegration: false,
            sandbox: true,
            contextIsolation: true,
            preload: "C:/Studio/dist/preload.js",
            // What a window may still say about its page.
            zoomFactor: 1.25,
        });
    });
});
