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
                case "progress.write":
                    return { ok: true, result: { outcome: "written", error: null } };
                case "progress.read":
                    return { ok: true, result: { outcome: "missing", document: null, error: null } };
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

    it("keeps the public write result void and forwards all optional fields", async () => {
        await import("./player");
        const { save } = window[GAME_RUNTIME_BRIDGE_KEY]!;
        const compatibility = { protocol: 1, storyId: "story", storyHash: "hash", gameVersion: "1" };
        await expect(save.write("slot", {}, "", null, compatibility, 0)).resolves.toBeUndefined();
        expect(host.request).toHaveBeenCalledWith("saves.write", {
            id: "slot", savedGame: {}, capture: "", metadata: null, compatibility, playtimeSeconds: 0,
        });
    });

    it("hands ignored storage failures to the renderer once, even before it subscribes", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const request = host.request;
        const methods = ["saves.write", "saves.delete", "persistence.setValue", "persistence.removeValue"];
        host.request = async (method, params) => {
            if (methods.includes(method)) throw new Error("offline");
            return request(method, params);
        };
        await import("./player");
        const bridge = window[GAME_RUNTIME_BRIDGE_KEY]!;
        void bridge.save.write("", {});
        void bridge.save.delete("slot");
        void bridge.persistence.setValue("slot", false);
        void bridge.persistence.removeValue(" theme ");
        await new Promise(resolve => setTimeout(resolve, 0));

        const { runtimeSaveNotices } = await import("../runtimeSaveFailures");
        const notices = runtimeSaveNotices(bridge);
        expect(notices.snapshot()).toHaveLength(4);
        expect(notices.snapshot()).toEqual(expect.arrayContaining([
            { key: "slot:", kind: "save", target: "" },
            { key: "slot:slot", kind: "delete", target: "slot" },
            { key: "state:slot", kind: "set", target: "slot" },
            { key: "state: theme ", kind: "remove", target: " theme " },
        ]));
        host.request = request;
        await expect(bridge.save.delete("slot")).resolves.toEqual({ deleted: true });
        expect(notices.snapshot().map(item => item.key)).not.toContain("slot:slot");
        expect(notices.snapshot()).toHaveLength(3);
    });

    it("keeps the rejection and publishes one notice when the renderer also observes the write", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const failure = new Error("offline");
        const request = host.request;
        host.request = async (method, params) => {
            if (method === "saves.write") throw failure;
            return request(method, params);
        };
        await import("./player");
        const bridge = window[GAME_RUNTIME_BRIDGE_KEY]!;
        const { observeRuntimeMutation, runtimeSaveNotices } = await import("../runtimeSaveFailures");
        const notices = runtimeSaveNotices(bridge);
        const changed = vi.fn();
        const unsubscribe = notices.subscribe(changed);
        const write = observeRuntimeMutation("save", "slot", () => bridge.save.write(" slot ", {}), bridge);
        await expect(write).rejects.toBe(failure);
        expect(changed).toHaveBeenCalledTimes(1);
        expect(notices.snapshot()).toEqual([{ key: "slot:slot", kind: "save", target: " slot " }]);
        unsubscribe();
    });

    it("turns a synchronous write setup failure into the original observed rejection", async () => {
        await import("./player");
        const bridge = window[GAME_RUNTIME_BRIDGE_KEY]!;
        const failure = new Error("invalid slot");
        const id = { trim() { throw failure; }, toString: () => "slot" } as unknown as string;
        await expect(bridge.save.write(id, {})).rejects.toBe(failure);
        const { runtimeSaveNotices } = await import("../runtimeSaveFailures");
        expect(runtimeSaveNotices(bridge).snapshot()).toEqual([{ key: "slot:slot", kind: "save", target: "slot" }]);
        expect(host.request).not.toHaveBeenCalledWith("saves.write", expect.anything());
    });

    it("carries progress through the host", async () => {
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            progress: {
                write: (request: unknown) => Promise<unknown>;
                read: () => Promise<unknown>;
            };
        };
        const request = {
            storyId: "story-1",
            savedVariables: { points: 1 },
            persistentVariables: {},
            anchor: null,
            visitedSceneIds: ["scene-1"],
        };
        expect(await bridge.progress.write(request)).toEqual({ outcome: "written", error: null });
        expect(host.request).toHaveBeenCalledWith("progress.write", request);
        expect(await bridge.progress.read()).toEqual({ outcome: "missing", document: null, error: null });
        expect(host.request).toHaveBeenCalledWith("progress.read", undefined);
    });

    it("turns a host refusal into a failed progress result", async () => {
        host.request = vi.fn(async () => ({
            ok: false,
            error: { code: "unsupported", message: "no progress host" },
        })) as unknown as PlayerHostBridge["request"];
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            progress: {
                write: (request: unknown) => Promise<unknown>;
                read: () => Promise<unknown>;
            };
        };
        expect(await bridge.progress.write({})).toEqual({
            outcome: "failed",
            error: "no progress host",
        });
        expect(await bridge.progress.read()).toEqual({
            outcome: "failed",
            document: null,
            error: "no progress host",
        });
    });

    it("reports an allowed link as opened even though noopener returns no window", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            externalLink: {
                open: (request: unknown) => Promise<unknown>;
                openForPlugin: (pluginId: string, request: unknown) => Promise<unknown>;
            };
        };
        expect(await bridge.externalLink.open({ url: "https://example.com/" }))
            .toEqual({ outcome: "opened", error: null });
        expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    });

    it("still refuses a link the resolver rejects", async () => {
        const open = vi.fn(() => null);
        vi.stubGlobal("open", open);
        await import("./player");
        const bridge = (window as unknown as Record<string, unknown>)[GAME_RUNTIME_BRIDGE_KEY] as {
            externalLink: { open: (request: unknown) => Promise<unknown> };
        };
        const result = await bridge.externalLink.open({ url: "javascript:alert(1)" }) as {
            outcome: string;
            error: string | null;
        };
        expect(result.outcome).toBe("refused");
        expect(open).not.toHaveBeenCalled();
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
