import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "@/lib/workspace/services/ui/EventEmitter";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import type { FramedPlugin, FramedPluginOptions } from "./realm/framedPlugin";

const reportLoadError = vi.hoisted(() => vi.fn(async () => ({ success: true })));
const loadFramedPlugin = vi.hoisted(() => vi.fn());

vi.mock("./realm/framedPlugin", () => ({ loadFramedPlugin }));
vi.mock("@/lib/app/privilegedFacade", () => ({ createPluginPrivilegedFacade: () => ({ app: {}, revoke: () => undefined }) }));
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        plugins: {
            reportLoadError,
            getWorkspacePlugins: async () => ({
                success: true,
                data: {
                    plugins: [{
                        plugin: { id: "com.example.slow", version: "1.0.0" },
                        manifest: { id: "com.example.slow", name: "Slow", version: "1.0.0", entries: { studio: "main.js" }, contributes: {}, permissions: [] },
                        entryUrl: "app://plugins/com.example.slow/main.js",
                        frameUrl: "app://pf-0123456789abcdef0123456789abcdef/frame.html",
                    }],
                },
            }),
        },
    }),
}));

const { loadWorkspacePlugins, deactivateWorkspacePlugin } = await import("./pluginRuntime");
const { workspacePluginSession } = await import("./workspacePluginSession");

const ID = "com.example.slow";

function workspace() {
    const assetEvents = new EventEmitter<Record<"updated" | "deleted" | "imported" | "groupsUpdated", unknown>>();
    const services = new Map<Services, unknown>([
        [Services.UI, { getStore: () => ({ getEditorTabs: () => [], closeEditorTab: () => undefined }) }],
        [Services.Assets, { getEvents: () => assetEvents }],
        [Services.ProjectDependency, { getSuppressedPluginIds: () => [] }],
    ]);
    const ctx = { services: { get: (service: Services) => services.get(service) } } as unknown as WorkspaceContext;
    return { ctx, assetEvents };
}

/** A plugin whose `setup` is still waiting when the load goes on without it. */
function slowPlugin() {
    let finish: () => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const starting = new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
    });
    const dispose = vi.fn(async () => undefined);
    const options: FramedPluginOptions[] = [];
    loadFramedPlugin.mockImplementation(async (given: FramedPluginOptions): Promise<FramedPlugin> => {
        options.push(given);
        return { host: {} as never, starting, dispose };
    });
    return { finish, fail, dispose, options };
}

beforeEach(() => {
    reportLoadError.mockClear();
    loadFramedPlugin.mockReset();
});

describe("a plugin whose setup outlasts the load", () => {
    it("counts as running and is not recorded as failed, and is said to have finished when it has", async () => {
        const { ctx } = workspace();
        const plugin = slowPlugin();
        const [result] = await loadWorkspacePlugins(ctx);
        expect(result.ok).toBe(true);
        expect(reportLoadError.mock.calls).toEqual([[ID, null]]);
        expect(workspacePluginSession(ctx).getActivity()).toEqual({ running: [ID], starting: [ID], failed: {} });

        plugin.finish();
        await expect(result.ok && result.late).resolves.toMatchObject({ pluginId: ID, ok: true });
        expect(workspacePluginSession(ctx).getActivity()).toEqual({ running: [ID], starting: [], failed: {} });
    });

    it("is taken back and recorded with its own reason when setup fails after all", async () => {
        const { ctx } = workspace();
        const plugin = slowPlugin();
        const [result] = await loadWorkspacePlugins(ctx);
        plugin.fail(new Error("the service said no"));
        await expect(result.ok && result.late).resolves.toMatchObject({ pluginId: ID, ok: false, error: "the service said no" });
        expect(plugin.dispose).toHaveBeenCalledTimes(1);
        expect(reportLoadError).toHaveBeenLastCalledWith(ID, "the service said no");
        expect(workspacePluginSession(ctx).getActivity()).toEqual({ running: [], starting: [], failed: { [ID]: "the service said no" } });
    });

    it("can be switched off while it waits, and what its setup comes to is then nobody's failure", async () => {
        const { ctx } = workspace();
        const plugin = slowPlugin();
        const [result] = await loadWorkspacePlugins(ctx);
        await expect(deactivateWorkspacePlugin(ctx, ID)).resolves.toBe(true);
        plugin.fail(new Error("the channel closed"));
        await expect(result.ok && result.late).resolves.toBeNull();
        expect(reportLoadError.mock.calls).toEqual([[ID, null]]);
        expect(workspacePluginSession(ctx).getActivity()).toEqual({ running: [], starting: [], failed: {} });
    });

    it("hears of every way the asset library changes, the whole of it being read again among them", async () => {
        const { ctx, assetEvents } = workspace();
        const plugin = slowPlugin();
        await loadWorkspacePlugins(ctx);
        const changed = vi.fn();
        const stop = plugin.options[0].followAssets!(changed);
        for (const event of ["updated", "deleted", "imported", "groupsUpdated"] as const) {
            assetEvents.emit(event, {});
        }
        expect(changed).toHaveBeenCalledTimes(4);
        stop();
        assetEvents.emit("groupsUpdated", {});
        expect(changed).toHaveBeenCalledTimes(4);
    });
});
