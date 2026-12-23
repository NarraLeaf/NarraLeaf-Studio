import { describe, expect, it, vi } from "vitest";
import { PluginCapability } from "@shared/types/pluginCapabilities";
import type { AppWindow } from "../appWindow";
import { PluginStorageReadHandler } from "./pluginStorageAction";

vi.mock("electron", () => ({
    clipboard: { writeText: vi.fn() },
}));

const PLUGIN = { kind: "plugin" as const, pluginId: "narraleaf.sidechat", version: "1.0.0" };

function makeWindow(grants: string[]) {
    const storage = {
        read: vi.fn(async (_window: AppWindow, pluginId: string, ref: unknown) => ({ found: true as const, value: { pluginId, ref } })),
    };
    const window = {
        app: {
            pluginPermissionManager: {
                isPluginCapabilityAllowed: (_pluginId: string, _version: string | undefined, capability: string) =>
                    grants.includes(capability),
            },
        },
        getApp: () => ({
            getPluginStorage: () => storage,
            pluginManager: { listPlugins: async () => [{ pluginId: PLUGIN.pluginId, status: "enabled" }] },
        }),
    } as unknown as AppWindow;
    return { window, storage };
}

describe("the storage channels", () => {
    it("refuse a plugin the author did not grant storage.use", async () => {
        const { window, storage } = makeWindow([]);
        const result = await new PluginStorageReadHandler().handle(window, {
            actor: PLUGIN,
            ref: { namespace: "a", key: "b" },
        });
        expect(result.success).toBe(false);
        expect(storage.read).not.toHaveBeenCalled();
    });

    it("answer as the plugin id main resolved, never one the payload names", async () => {
        const { window } = makeWindow([PluginCapability.StorageUse]);
        const result = await new PluginStorageReadHandler().handle(window, {
            actor: PLUGIN,
            ref: { namespace: "a", key: "b" },
        });
        expect(result.success).toBe(true);
        expect(result.success && result.data).toEqual({
            found: true,
            value: { pluginId: PLUGIN.pluginId, ref: { namespace: "a", key: "b" } },
        });
    });
});
