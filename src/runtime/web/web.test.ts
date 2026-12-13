// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAME_RUNTIME_BRIDGE_KEY } from "@shared/types/gameRuntime";

const pack = {
    project: { name: "Test", identifier: "test" },
    entry: { kind: "surface" },
    bundle: { bundleId: "test", revision: 1, ui: { uidoc: { surfaces: [] } } },
    assets: { items: {} },
    plugins: [{
        manifest: {
            id: "acme.itch",
            contributes: { externalLinks: ["https://itch.io/game/*"] },
        },
    }],
};

type ExternalLinkResult = { outcome: string; error: string | null };
type ExternalLinkBridge = {
    open: (request: { url: string }) => Promise<ExternalLinkResult>;
    openForPlugin: (pluginId: string, request: { url: string }) => Promise<ExternalLinkResult>;
};

async function loadBridge(): Promise<ExternalLinkBridge> {
    await import("./web");
    return ((window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
        externalLink: ExternalLinkBridge;
    }).externalLink;
}

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => ({
        ok: true,
        json: async () => pack,
    })));
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    delete (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("web.js external links", () => {
    it("reports an allowed link as opened even though noopener returns no window", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        const externalLink = await loadBridge();

        expect(await externalLink.open({ url: " https://example.com/ " }))
            .toEqual({ outcome: "opened", error: null });
        expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    });

    it("still refuses a link the resolver rejects", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        const externalLink = await loadBridge();

        expect((await externalLink.open({ url: "javascript:alert(1)" })).outcome).toBe("refused");
        expect(open).not.toHaveBeenCalled();
    });

    it("reports an allowed plugin link as opened", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        const externalLink = await loadBridge();

        expect(await externalLink.openForPlugin("acme.itch", { url: "https://itch.io/game/42" }))
            .toEqual({ outcome: "opened", error: null });
        expect(open).toHaveBeenCalledWith("https://itch.io/game/42", "_blank", "noopener,noreferrer");
    });

    it("refuses a plugin link its own declaration does not cover", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        const externalLink = await loadBridge();

        expect((await externalLink.openForPlugin("acme.itch", { url: "https://evil.test/" })).outcome)
            .toBe("refused");
        expect(open).not.toHaveBeenCalled();
    });
});
