import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WindowAppType } from "@shared/types/window";
import { StorageManager } from "./storageManager";
import type { AppWindow } from "./window/appWindow";

vi.mock("electron", () => ({
    app: {
        startAccessingSecurityScopedResource: vi.fn(() => vi.fn()),
    },
}));

vi.mock("@shared/utils/persistentState", () => ({
    PersistentState: class<T extends Record<string, any>> {
        private store: T;

        constructor(config: { defaults: T }) {
            this.store = JSON.parse(JSON.stringify(config.defaults));
        }

        getItem<K extends keyof T>(key: K): T[K] {
            return this.store[key];
        }

        setItem<K extends keyof T>(key: K, value: T[K]): void {
            this.store[key] = value;
        }
    },
}));

describe("StorageManager filesystem policy", () => {
    let tempDir: string;

    beforeEach(async () => {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nls-storage-policy-"));
    });

    afterEach(async () => {
        await fs.rm(tempDir, { recursive: true, force: true });
    });

    it("authorizes missing deep descendants below a symlinked project root", async () => {
        const realProject = path.join(tempDir, "real-project");
        const linkedProject = path.join(tempDir, "linked-project");
        await fs.mkdir(realProject, { recursive: true });
        // A junction on Windows: a directory symlink there needs elevation or Developer Mode, a
        // junction needs neither, and `realpath` sees through both the same way.
        await fs.symlink(realProject, linkedProject, process.platform === "win32" ? "junction" : "dir");

        const manager = new StorageManager({
            getUserDataDir: () => path.join(tempDir, "user-data"),
            getBuiltInPluginsDir: () => path.join(tempDir, "app", "dist", "builtin-plugins"),
            logger: {
                error: vi.fn(),
                warn: vi.fn(),
            },
            hasExperimentalCondition: () => false,
        } as any);
        const window = {
            getWindowType: () => WindowAppType.Workspace,
            getProps: () => ({ projectPath: linkedProject }),
            getWebContents: () => ({ id: 1 }),
        } as unknown as AppWindow;

        await expect(manager.isPathAllowed(
            window,
            path.join(linkedProject, "editor", "story", "stories", "story-1", "storydoc.json"),
            "write",
        )).resolves.toBe(true);
    });

    /**
     * A Dev Mode window's page runs the game, and a game does not get the project directory. What a
     * preview reads by naming a path is the drawing runtimes the author installed; the rest of the
     * project reaches it as grants on single assets, and it writes nothing by path at all.
     */
    it("lets a preview read the project's drawing runtimes, and nothing else in the project", async () => {
        const project = path.join(tempDir, "project");
        await fs.mkdir(path.join(project, "runtimes", "puppet", "live2d"), { recursive: true });
        await fs.mkdir(path.join(project, "editor"), { recursive: true });

        const manager = new StorageManager({
            getUserDataDir: () => path.join(tempDir, "user-data"),
            getBuiltInPluginsDir: () => path.join(tempDir, "app", "dist", "builtin-plugins"),
            logger: { error: vi.fn(), warn: vi.fn() },
            hasExperimentalCondition: () => false,
        } as any);
        const windowOf = (kind: WindowAppType, id: number) => ({
            getWindowType: () => kind,
            getProps: () => ({ projectPath: project }),
            getWebContents: () => ({ id }),
        }) as unknown as AppWindow;
        const preview = windowOf(WindowAppType.DevMode, 1);
        const workspace = windowOf(WindowAppType.Workspace, 2);

        const runtimeEntry = path.join(project, "runtimes", "puppet", "live2d", "index.js");
        await expect(manager.isPathAllowed(preview, path.join(project, "runtimes", "puppet"), "read")).resolves.toBe(true);
        await expect(manager.isPathAllowed(preview, runtimeEntry, "read")).resolves.toBe(true);
        await expect(manager.isPathAllowed(preview, runtimeEntry, "write")).resolves.toBe(false);

        // The sources, the editor's state, the project file: the workspace's, not the game's.
        for (const elsewhere of [
            path.join(project, "editor", "story", "storydoc.json"),
            path.join(project, "game.nlproj"),
            path.join(project, "runtimes", "other", "index.js"),
            path.join(project, "runtimes", "puppet", "..", "..", "editor", "story", "storydoc.json"),
            project,
        ]) {
            await expect(manager.isPathAllowed(preview, elsewhere, "read"), elsewhere).resolves.toBe(false);
            await expect(manager.isPathAllowed(preview, elsewhere, "write"), elsewhere).resolves.toBe(false);
            await expect(manager.isPathAllowed(workspace, elsewhere, "read"), elsewhere).resolves.toBe(true);
        }
    });

    /**
     * The library pass: `requestReadMany` authorizes every file of a project's asset library, one
     * authorization each, and every one of those used to resolve the real path of the *grant* as
     * well as of the file. That is the same two or three directories, several thousand times.
     *
     * Counted rather than timed: a wall-clock assertion on filesystem work is a flake, and the
     * thing that must not come back is the repetition itself.
     */
    it("resolves a grant root once however many paths under it are authorized", async () => {
        const project = path.join(tempDir, "project");
        await fs.mkdir(path.join(project, "assets"), { recursive: true });
        const files = ["a", "b", "c", "d"].map(name => path.join(project, "assets", `${name}.png`));
        await Promise.all(files.map(file => fs.writeFile(file, "x")));

        const manager = new StorageManager({
            getUserDataDir: () => path.join(tempDir, "user-data"),
            getBuiltInPluginsDir: () => path.join(tempDir, "app", "dist", "builtin-plugins"),
            logger: { error: vi.fn(), warn: vi.fn() },
            hasExperimentalCondition: () => false,
        } as any);
        const window = {
            getWindowType: () => WindowAppType.Workspace,
            getProps: () => ({ projectPath: project }),
            getWebContents: () => ({ id: 1 }),
        } as unknown as AppWindow;

        const realpath = vi.spyOn(fs, "realpath");
        const grantRootCalls = () => realpath.mock.calls.filter(([target]) => target === project).length;

        for (const file of files) {
            await expect(manager.inspectWindowPathAccess(window, file, "read"))
                .resolves.toEqual({ protectedStorage: false, granted: true });
        }
        expect(grantRootCalls()).toBe(1);

        // Changing what the window is allowed to reach is what may introduce a root nothing has
        // resolved, so it is what drops the answer.
        manager.grantFileSystemAccess(window, path.join(tempDir, "elsewhere"), "read");
        await manager.inspectWindowPathAccess(window, files[0]!, "read");
        expect(grantRootCalls()).toBe(2);

        realpath.mockRestore();
    });

    it("gives the same two answers as asking the halves separately", async () => {
        const project = path.join(tempDir, "project");
        const userData = path.join(tempDir, "user-data");
        await fs.mkdir(path.join(project, "assets"), { recursive: true });
        await fs.mkdir(path.join(userData, "plugins"), { recursive: true });
        const inside = path.join(project, "assets", "a.png");
        const outside = path.join(tempDir, "stranger.png");
        const protectedFile = path.join(userData, "plugins", "main.js");
        await Promise.all([inside, outside, protectedFile].map(file => fs.writeFile(file, "x")));

        const manager = new StorageManager({
            getUserDataDir: () => userData,
            getBuiltInPluginsDir: () => path.join(tempDir, "app", "dist", "builtin-plugins"),
            logger: { error: vi.fn(), warn: vi.fn() },
            hasExperimentalCondition: () => false,
        } as any);
        const window = {
            getWindowType: () => WindowAppType.Workspace,
            getProps: () => ({ projectPath: project }),
            getWebContents: () => ({ id: 1 }),
        } as unknown as AppWindow;

        for (const file of [inside, outside, protectedFile]) {
            const combined = await manager.inspectWindowPathAccess(window, file, "read");
            expect(combined).toEqual({
                protectedStorage: await manager.isPathProtected(file),
                granted: combined.protectedStorage ? false : await manager.isPathAllowed(window, file, "read"),
            });
        }
    });

    it("protects installed and built-in plugin directories", async () => {
        const userData = path.join(tempDir, "user-data");
        const builtInPlugins = path.join(tempDir, "app", "dist", "builtin-plugins");
        const manager = new StorageManager({
            getUserDataDir: () => userData,
            getBuiltInPluginsDir: () => builtInPlugins,
            logger: {
                error: vi.fn(),
                warn: vi.fn(),
            },
            hasExperimentalCondition: () => false,
        } as any);

        await expect(manager.isPathProtected(
            path.join(userData, "plugins", "narraleaf.gallery", "main.js"),
        )).resolves.toBe(true);
        await expect(manager.isPathProtected(
            path.join(builtInPlugins, "gallery", "main.js"),
        )).resolves.toBe(true);
    });

    it("allows a directory-grant read of a file inside the folder, and refuses one outside it", async () => {
        const root = path.join(tempDir, "model");
        await fs.mkdir(root);
        const inside = path.join(root, "texture.png");
        const outside = path.join(tempDir, "beside.txt");
        await fs.writeFile(inside, "content");
        await fs.writeFile(outside, "content");
        const warn = vi.fn();
        const manager = new StorageManager({ logger: { warn } } as any);
        const hash = await manager.allocateDirectoryHash(root, 1);
        for (const [file, allowed] of [[inside, true], [outside, false]] as const) {
            const handle = await fs.open(file, "r");
            try {
                await expect(manager.isDirectoryGrantHandleAllowed(manager.get(hash)!, handle)).resolves.toBe(allowed);
            } finally {
                await handle.close();
            }
        }
        // Refused for where it is, not because the check could not be made.
        expect(warn).not.toHaveBeenCalled();
    });

    it.runIf(process.platform === "darwin" || process.platform === "linux")("refuses a directory-grant read when the Windows handle resolver is unavailable", async () => {
        const root = path.join(tempDir, "project");
        await fs.mkdir(root);
        const file = path.join(root, "file.txt");
        await fs.writeFile(file, "content");
        const manager = new StorageManager({ logger: { warn: vi.fn() } } as any);
        const hash = await manager.allocateDirectoryHash(root, 1);
        const handle = await fs.open(file, "r");
        const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;
        try {
            Object.defineProperty(process, "platform", { value: "win32" });
            await expect(manager.isDirectoryGrantHandleAllowed(manager.get(hash)!, handle)).resolves.toBe(false);
        } finally {
            Object.defineProperty(process, "platform", originalPlatform);
            await handle.close();
        }
    });
});

/**
 * The experimental `unscoped-file-access` condition, which is only interesting for what it does NOT
 * widen. It is the one flag in the registry that can make an acceptance run pass on a path the
 * shipped product would refuse, so the two things holding it in place - it never reaches protected
 * storage, and every path it does let through is named in the log - are worth a test each.
 */
describe("StorageManager under unscoped-file-access", () => {
    let tempDir: string;

    beforeEach(async () => {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nls-storage-unscoped-"));
    });

    afterEach(async () => {
        await fs.rm(tempDir, { recursive: true, force: true });
    });

    function makeManager(unscoped: boolean) {
        const warn = vi.fn();
        const manager = new StorageManager({
            getUserDataDir: () => path.join(tempDir, "user-data"),
            getBuiltInPluginsDir: () => path.join(tempDir, "app", "dist", "builtin-plugins"),
            logger: { error: vi.fn(), warn },
            hasExperimentalCondition: (id: string) => unscoped && id === "unscoped-file-access",
        } as any);
        const window = {
            getWindowType: () => WindowAppType.Workspace,
            getProps: () => ({ projectPath: path.join(tempDir, "project") }),
            getWebContents: () => ({ id: 1 }),
        } as unknown as AppWindow;
        return { manager, window, warn };
    }

    it("lets a window reach a path nothing granted, and says so once per path", async () => {
        const outside = path.join(tempDir, "elsewhere", "notes.txt");
        const off = makeManager(false);
        await expect(off.manager.isPathAllowed(off.window, outside, "write")).resolves.toBe(false);

        const on = makeManager(true);
        await expect(on.manager.isPathAllowed(on.window, outside, "write")).resolves.toBe(true);
        await expect(on.manager.isPathAllowed(on.window, outside, "write")).resolves.toBe(true);

        // Once, not once per call: the line is a record of which paths the run leaned on, and a
        // read loop would bury it under thousands of copies of itself.
        const lines = on.warn.mock.calls.filter(call => String(call[0]).includes("unscoped-file-access"));
        expect(lines).toHaveLength(1);
        expect(String(lines[0][0])).toContain(path.resolve(outside));
    });

    it("still refuses protected storage, which no permission ever opens", async () => {
        const { manager, window } = makeManager(true);
        const pluginFile = path.join(tempDir, "user-data", "plugins", "narraleaf.gallery", "main.js");
        await expect(manager.isPathAllowed(window, pluginFile, "write")).resolves.toBe(false);
    });
});
