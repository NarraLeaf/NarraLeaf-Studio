import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRAMED_BUILT_IN_PLUGINS, PluginManager } from "./pluginManager";
import { pluginFrameHost, pluginFrameUrl } from "./protocol/pluginFrame";

vi.mock("@shared/utils/persistentState", async () => {
    const nodeFs = await import("fs");
    const nodePath = await import("path");
    return {
        PersistentState: class<T extends Record<string, unknown>> {
            private readonly file: string;

            constructor(config: { dbPath: string; defaults: T }) {
                const directory = nodePath.dirname(config.dbPath);
                const name = nodePath.basename(config.dbPath, nodePath.extname(config.dbPath));
                this.file = nodePath.join(directory, `${name}.json`);
                nodeFs.mkdirSync(directory, { recursive: true });
                const existing = nodeFs.existsSync(this.file) ? JSON.parse(nodeFs.readFileSync(this.file, "utf8")) : {};
                nodeFs.writeFileSync(this.file, JSON.stringify({ ...config.defaults, ...existing }));
            }

            getItem<K extends keyof T>(key: K): T[K] {
                return (JSON.parse(nodeFs.readFileSync(this.file, "utf8")) as T)[key];
            }

            setItem<K extends keyof T>(key: K, value: T[K]): void {
                const store = JSON.parse(nodeFs.readFileSync(this.file, "utf8")) as T;
                nodeFs.writeFileSync(this.file, JSON.stringify({ ...store, [key]: value }));
            }
        },
    };
});

const THIRD_PARTY = "com.example.demo";
const RUNTIME_ONLY = "com.example.runtime-only";
const BUILT_IN = "narraleaf.quick-save";

async function writePlugin(dir: string, id: string, entries: Record<string, string>): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
    for (const entry of Object.values(entries)) {
        await fs.writeFile(path.join(dir, entry), "export default {};\n", "utf-8");
    }
    await fs.writeFile(path.join(dir, "manifest.json"), JSON.stringify({
        manifestVersion: 2,
        id,
        name: id,
        version: "1.0.0",
        description: "Test plugin",
        entries,
        permissions: [],
    }), "utf-8");
}

/**
 * Which plugins run their Studio entry in a frame of their own, and which frame hosts serve
 * anything. A host that resolves here is one the protocol handler answers and the request guard
 * recognises, so every "no" below is a frame that cannot exist.
 */
describe("PluginManager, deciding which plugins run in a frame", () => {
    let userDataDir: string;
    let builtInPluginsDir: string;
    let sources: string;
    let framing: boolean;
    const permissionManager = { revokePluginPermissions: vi.fn(), grantPermission: vi.fn() };

    const launch = () => new PluginManager(userDataDir, permissionManager as never, {
        builtInPluginsDir,
        framesThirdPartyPlugins: () => framing,
    });

    beforeEach(async () => {
        framing = true;
        userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "nls-plugin-frames-"));
        builtInPluginsDir = `${userDataDir}-builtin`;
        sources = `${userDataDir}-sources`;
        await writePlugin(path.join(builtInPluginsDir, "quick-save"), BUILT_IN, { studio: "studio.js" });
        await writePlugin(path.join(sources, "demo"), THIRD_PARTY, { studio: "studio.js", runtime: "runtime.js" });
        await writePlugin(path.join(sources, "runtime-only"), RUNTIME_ONLY, { runtime: "runtime.js" });
    });

    afterEach(async () => {
        for (const dir of [userDataDir, builtInPluginsDir, sources]) {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    async function withInstalledPlugins(): Promise<PluginManager> {
        const manager = launch();
        for (const name of ["demo", "runtime-only"]) {
            const installed = await manager.installFromDirectory(path.join(sources, name));
            if (installed.canceled) {
                throw new Error("install was cancelled");
            }
            await manager.approvePlugin(installed.plugin.pluginId, { approved: true } as never);
        }
        return manager;
    }

    it("hands the workspace a frame for a third-party plugin and none for a built-in one", async () => {
        const manager = await withInstalledPlugins();
        const byId = Object.fromEntries((await manager.listWorkspacePlugins()).map(d => [d.plugin.id, d]));
        expect(byId[THIRD_PARTY].frameUrl).toBe(pluginFrameUrl(THIRD_PARTY));
        expect(byId[BUILT_IN]).toBeDefined();
        expect(byId[BUILT_IN].frameUrl).toBeUndefined();
    });

    it("frames the one built-in plugin that is the working example, under the same condition", async () => {
        const [menuBar] = [...FRAMED_BUILT_IN_PLUGINS];
        expect(menuBar).toBe("narraleaf.menu-bar");
        await writePlugin(path.join(builtInPluginsDir, "menu-bar"), menuBar!, { studio: "main.js", runtime: "runtime.js" });
        const manager = await withInstalledPlugins();
        // It ships switched off; a frame is only ever made for a plugin that is on.
        await expect(manager.resolvePluginFrame(pluginFrameHost(menuBar!))).resolves.toBeNull();
        await manager.setPluginEnabled(menuBar!, true);
        const byId = Object.fromEntries((await manager.listWorkspacePlugins()).map(d => [d.plugin.id, d]));
        expect(byId[menuBar!].frameUrl).toBe(pluginFrameUrl(menuBar!));
        expect(byId[BUILT_IN].frameUrl).toBeUndefined();
        await expect(manager.resolvePluginFrame(pluginFrameHost(menuBar!))).resolves.toBe(menuBar);
        // Its game entry is game code like any other.
        const runtime = (await manager.listRuntimePlugins()).find(d => d.plugin.id === menuBar);
        expect(runtime).toBeDefined();
        expect((runtime as { frameUrl?: string }).frameUrl).toBeUndefined();

        framing = false;
        const unframed = launch();
        const plain = (await unframed.listWorkspacePlugins()).find(d => d.plugin.id === menuBar);
        expect(plain).toBeDefined();
        expect(plain!.frameUrl).toBeUndefined();
        await expect(unframed.resolvePluginFrame(pluginFrameHost(menuBar!))).resolves.toBeNull();
    });

    it("never hands a frame to a game runtime entry", async () => {
        const manager = await withInstalledPlugins();
        const runtime = await manager.listRuntimePlugins();
        expect(runtime.map(d => d.plugin.id)).toContain(THIRD_PARTY);
        for (const descriptor of runtime) {
            expect((descriptor as { frameUrl?: string }).frameUrl).toBeUndefined();
        }
    });

    it("resolves a frame host only for an enabled third-party plugin with a Studio entry", async () => {
        const manager = await withInstalledPlugins();
        await expect(manager.resolvePluginFrame(pluginFrameHost(THIRD_PARTY))).resolves.toBe(THIRD_PARTY);
        expect(manager.resolvePluginFrameNow(pluginFrameHost(THIRD_PARTY))).toBe(THIRD_PARTY);

        await expect(manager.resolvePluginFrame(pluginFrameHost(BUILT_IN))).resolves.toBeNull();
        await expect(manager.resolvePluginFrame(pluginFrameHost(RUNTIME_ONLY))).resolves.toBeNull();
        await expect(manager.resolvePluginFrame(pluginFrameHost("com.example.absent"))).resolves.toBeNull();
        await expect(manager.resolvePluginFrame("windows")).resolves.toBeNull();
        await expect(manager.resolvePluginFrame(THIRD_PARTY)).resolves.toBeNull();

        await manager.setPluginEnabled(THIRD_PARTY, false);
        await expect(manager.resolvePluginFrame(pluginFrameHost(THIRD_PARTY))).resolves.toBeNull();
    });

    it("frames nothing, and serves no frame host, while framing is off", async () => {
        framing = false;
        const manager = await withInstalledPlugins();
        for (const descriptor of await manager.listWorkspacePlugins()) {
            expect(descriptor.frameUrl).toBeUndefined();
        }
        await expect(manager.resolvePluginFrame(pluginFrameHost(THIRD_PARTY))).resolves.toBeNull();
    });
});
