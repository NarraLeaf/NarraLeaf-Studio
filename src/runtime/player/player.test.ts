// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAME_RUNTIME_BRIDGE_KEY } from "@shared/types/gameRuntime";
import { PLAYER_HOST_GLOBAL, type PlayerHostBridge } from "@shared/types/playerHost";

const pack = {
    project: { name: "Test", identifier: "test" },
    entry: { kind: "surface" },
    bundle: { bundleId: "test", revision: 1, ui: { uidoc: { surfaces: [] } } },
    assets: { items: {} },
    plugins: [],
};

let host: PlayerHostBridge;

beforeEach(() => {
    vi.resetModules();
    host = {
        protocol: 1,
        capabilities: ["saves.file", "window.fullscreen"],
        launchOptions: { mode: "continue", saveId: "@autosave.1" },
        request: vi.fn(async (method: string) => {
            switch (method) {
                case "saves.write":
                    return { ok: true, result: { written: true } };
                case "saves.read":
                    return { ok: true, result: null };
                case "saves.list":
                    return {
                        ok: true,
                        result: [{
                            id: "@autosave.1",
                            createdAt: "2026-12-02T00:00:00.000Z",
                            updatedAt: "2026-12-02T00:01:00.000Z",
                        }],
                    };
                case "saves.readPreview":
                    return { ok: true, result: null };
                case "saves.delete":
                    return { ok: true, result: { deleted: true } };
                case "persistence.getAll":
                    return { ok: true, result: { textRead: true } };
                case "window.getFullscreen":
                    return { ok: true, result: true };
                case "window.setFullscreen":
                    return { ok: true, result: null };
                case "log.write":
                    return { ok: true, result: null };
                default:
                    return { ok: false, error: { code: "unsupported", message: "not implemented" } };
            }
        }) as unknown as PlayerHostBridge["request"],
    };
    (window as unknown as Record<string, unknown>)[PLAYER_HOST_GLOBAL] = host;
    vi.stubGlobal("fetch", vi.fn(async () => ({
        ok: true,
        json: async () => pack,
    })));
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    delete (window as unknown as Record<string, unknown>)[PLAYER_HOST_GLOBAL];
    delete (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("player.js", () => {
    it("installs the runtime bridge with the host's launch options", async () => {
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            launchOptions?: unknown;
            capabilities: { windowScale: boolean; screenshot: boolean };
        };
        expect(bridge.launchOptions).toEqual({ mode: "continue", saveId: "@autosave.1" });
        expect(bridge.capabilities.windowScale).toBe(false);
    });

    it("routes saves and persistence through the host", async () => {
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            save: {
                write: (id: string, game: unknown, capture?: string, metadata?: unknown, compatibility?: unknown, playtime?: number) => Promise<void>;
                listIds: () => Promise<string[]>;
                delete: (id: string) => Promise<{ deleted: boolean }>;
            };
            persistence: { getAll: () => Promise<Record<string, unknown>> };
            getFullscreen: () => Promise<boolean>;
            log: (level: string, message: string) => void;
        };
        await bridge.save.write("@autosave.1", { state: 1 }, "data:image/png;base64,AA", { a: 1 }, undefined, 12);
        expect(host.request).toHaveBeenCalledWith("saves.write", {
            id: "@autosave.1",
            savedGame: { state: 1 },
            capture: "data:image/png;base64,AA",
            metadata: { a: 1 },
            playtimeSeconds: 12,
        });
        expect(await bridge.save.listIds()).toEqual(["@autosave.1"]);
        expect(await bridge.persistence.getAll()).toEqual({ textRead: true });
        expect(await bridge.getFullscreen()).toBe(true);
        expect(await bridge.save.delete("@autosave.1")).toEqual({ deleted: true });
        bridge.log("info", "hello");
        expect(host.request).toHaveBeenCalledWith("log.write", { level: "info", message: "hello" });
    });

    it("reads the pack from the package root", async () => {
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            readPack: () => Promise<unknown>;
        };
        expect(await bridge.readPack()).toEqual(pack);
        expect(fetch).toHaveBeenCalledWith("./pack.json", { cache: "no-cache" });
    });
});
