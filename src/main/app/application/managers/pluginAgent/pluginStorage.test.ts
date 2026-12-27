import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";
import { PluginStorage } from "./pluginStorage";

const PLUGIN = "narraleaf.sidechat";
const OTHER = "narraleaf.other";

let root = "";
let userData = "";
let projectA = "";
let projectB = "";

function makeWindow(projectPath: string, app: App): AppWindow {
    return { getProps: () => ({ projectPath }), getApp: () => app } as unknown as AppWindow;
}

beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "plugin-storage-"));
    userData = path.join(root, "user-data");
    projectA = path.join(root, "project-a");
    projectB = path.join(root, "project-b");
    await fs.mkdir(projectA, { recursive: true });
    await fs.mkdir(projectB, { recursive: true });
});

afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

function harness(projectPath = projectA) {
    const app = { getUserDataDir: () => userData } as unknown as App;
    return { app, window: makeWindow(projectPath, app), storage: new PluginStorage(app) };
}

describe("what a plugin keeps", () => {
    it("comes back exactly, and a stored null is told apart from a missing key", async () => {
        const { window, storage } = harness();
        const ref = { namespace: "conversation", key: "current" };
        expect(await storage.read(window, PLUGIN, ref)).toEqual({ found: false });
        const value = { version: 1, entries: [], nested: { at: [1, "two"] } };
        await storage.write(window, PLUGIN, ref, value);
        expect(await storage.read(window, PLUGIN, ref)).toEqual({ found: true, value });
        await storage.write(window, PLUGIN, ref, null);
        expect(await storage.read(window, PLUGIN, ref)).toEqual({ found: true, value: null });
    });

    it("lists the keys of one namespace and no others", async () => {
        const { window, storage } = harness();
        await storage.write(window, PLUGIN, { namespace: "a", key: "one" }, 1);
        await storage.write(window, PLUGIN, { namespace: "a", key: "two" }, 2);
        await storage.write(window, PLUGIN, { namespace: "b", key: "three" }, 3);
        expect(await storage.list(window, PLUGIN, "a")).toEqual({ keys: ["one", "two"] });
        expect(await storage.list(window, PLUGIN, "b")).toEqual({ keys: ["three"] });
        expect(await storage.list(window, PLUGIN, "empty")).toEqual({ keys: [] });
    });

    it("removes one key and answers whether there was one", async () => {
        const { window, storage } = harness();
        const ref = { namespace: "a", key: "one" };
        await storage.write(window, PLUGIN, ref, 1);
        expect(await storage.remove(window, PLUGIN, ref)).toEqual({ removed: true });
        expect(await storage.read(window, PLUGIN, ref)).toEqual({ found: false });
        expect(await storage.remove(window, PLUGIN, ref)).toEqual({ removed: false });
    });

    it("keeps two plugins and two projects apart", async () => {
        const first = harness(projectA);
        const second = harness(projectB);
        const ref = { namespace: "conversation", key: "current" };
        await first.storage.write(first.window, PLUGIN, ref, "mine");
        expect(await first.storage.read(first.window, OTHER, ref)).toEqual({ found: false });
        expect(await second.storage.read(second.window, PLUGIN, ref)).toEqual({ found: false });
    });
});

describe("what it refuses", () => {
    it("is a namespace or key that is not a plain name", async () => {
        const { window, storage } = harness();
        for (const ref of [
            { namespace: "../escape", key: "a" },
            { namespace: "a/b", key: "a" },
            { namespace: ".hidden", key: "a" },
            { namespace: "a", key: ".." },
            { namespace: "a", key: "x".repeat(129) },
            { namespace: "", key: "a" },
        ]) {
            await expect(storage.write(window, PLUGIN, ref, 1)).rejects.toThrow(/storage (namespace|key)/);
        }
    });

    it("is a value that is not JSON, or is larger than 4 MB", async () => {
        const { window, storage } = harness();
        const ref = { namespace: "a", key: "big" };
        await expect(storage.write(window, PLUGIN, ref, undefined)).rejects.toThrow(/JSON value/);
        await expect(storage.write(window, PLUGIN, ref, "x".repeat(4 * 1024 * 1024 + 1))).rejects.toThrow(/4 MB/);
    });
});

describe("what it protects", () => {
    it("does not lose one write when two land at once", async () => {
        const { window, storage } = harness();
        await Promise.all([
            storage.write(window, PLUGIN, { namespace: "a", key: "one" }, 1),
            storage.write(window, PLUGIN, { namespace: "a", key: "two" }, 2),
        ]);
        expect((await storage.list(window, PLUGIN, "a")).keys.sort()).toEqual(["one", "two"]);
    });

    it("reports a file it cannot read instead of answering an empty store", async () => {
        const { window, storage } = harness();
        await storage.write(window, PLUGIN, { namespace: "a", key: "one" }, 1);
        const storageRoot = path.join(userData, "plugin-storage");
        const [projectDirectory] = await fs.readdir(storageRoot);
        await fs.writeFile(path.join(storageRoot, projectDirectory, PLUGIN, "a.json"), "{ not json");
        await expect(storage.read(window, PLUGIN, { namespace: "a", key: "one" })).rejects.toThrow(/could not be read/);
    });

    it("keeps a damaged file under another name, and works again after saying so once", async () => {
        const { window, storage } = harness();
        const ref = { namespace: "a", key: "one" };
        await storage.write(window, PLUGIN, ref, 1);
        const storageRoot = path.join(userData, "plugin-storage");
        const [projectDirectory] = await fs.readdir(storageRoot);
        const directory = path.join(storageRoot, projectDirectory, PLUGIN);
        await fs.writeFile(path.join(directory, "a.json"), "{ not json");
        await expect(storage.write(window, PLUGIN, ref, 2)).rejects.toThrow(/kept as/);
        await storage.write(window, PLUGIN, ref, 2);
        expect(await storage.read(window, PLUGIN, ref)).toEqual({ found: true, value: 2 });
        const kept = (await fs.readdir(directory)).filter(name => name.startsWith("a.json.unreadable-"));
        expect(kept).toHaveLength(1);
        expect(await fs.readFile(path.join(directory, kept[0]), "utf8")).toBe("{ not json");
    });

    it("leaves a file from a newer Studio where it is", async () => {
        const { window, storage } = harness();
        const ref = { namespace: "a", key: "one" };
        await storage.write(window, PLUGIN, ref, 1);
        const storageRoot = path.join(userData, "plugin-storage");
        const [projectDirectory] = await fs.readdir(storageRoot);
        const file = path.join(storageRoot, projectDirectory, PLUGIN, "a.json");
        await fs.writeFile(file, '{"version":2,"values":[]}');
        await expect(storage.write(window, PLUGIN, ref, 2)).rejects.toThrow(/newer Studio/);
        await expect(storage.write(window, PLUGIN, ref, 2)).rejects.toThrow(/newer Studio/);
        expect(await fs.readFile(file, "utf8")).toBe('{"version":2,"values":[]}');
    });
});
