import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    prepareArchiveReader,
    createProjectToken,
    createAssetArchive,
    createAssetOverlay,
    projectStamp,
    archiveReaderPath,
    ASSET_ARCHIVE_FILENAME,
    ARCHIVE_READER_FILENAME,
    privateBindingsAvailable,
} from "@narraleaf/bindings";
import { GAME_RUNTIME_PACK_SCHEMA_VERSION, type GameRuntimePackV1 } from "@shared/types/gameRuntime";
import { dlcArtifactFileName, dlcDirectoryName } from "@shared/utils/dlcDelivery";
import { PATCH_DIRECTORY_NAME } from "@shared/utils/patchDelivery";
import { diffPack, PACK_DELTA_VERSION } from "@shared/utils/packDelta";
import { openAssetArchive } from "@narraleaf/bindings/read";
import { BoundedBufferCache, createRuntimeResources } from "./runtimeResources";

const privateBindings = privateBindingsAvailable();

describe("BoundedBufferCache", () => {
    it("evicts the least recently used entries once over budget", () => {
        const cache = new BoundedBufferCache(10);
        cache.set("a", Buffer.alloc(4));
        cache.set("b", Buffer.alloc(4));
        // Touch "a" so "b" becomes the eviction candidate.
        expect(cache.get("a")).not.toBeNull();
        cache.set("c", Buffer.alloc(4));

        expect(cache.get("b")).toBeNull();
        expect(cache.get("a")).not.toBeNull();
        expect(cache.get("c")).not.toBeNull();
    });

    it("replaces entries in place and rejects oversized values", () => {
        const cache = new BoundedBufferCache(10);
        cache.set("a", Buffer.alloc(6));
        cache.set("a", Buffer.alloc(8));
        expect(cache.get("a")?.byteLength).toBe(8);

        cache.set("big", Buffer.alloc(11));
        expect(cache.get("big")).toBeNull();
        // The oversized value must not have evicted the existing entry.
        expect(cache.get("a")?.byteLength).toBe(8);
    });

    it("clear drops everything", () => {
        const cache = new BoundedBufferCache(10);
        cache.set("a", Buffer.alloc(2));
        cache.clear();
        expect(cache.get("a")).toBeNull();
    });
});

/**
 * Reading a protected payload, against a real sealed store rather than a stand-in.
 *
 * Everything here is about what a shipped game can and cannot be asked. The store
 * is opened the way a player's copy opens it - through the bound binary, with no
 * key passed - because that is precisely what an attacker who has replaced the
 * main process also has.
 */
describe.skipIf(!privateBindings)("protected runtime resources", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-sealed-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    /** A protected app dir holding one asset, shipped the way a production build ships: no manifest. */
    async function makeSealedApp(assetId: string, assetBytes: string): Promise<string> {
        const appDir = path.join(root, "game", "app");
        await fs.mkdir(appDir, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        const writer = await createAssetArchive(
            path.join(appDir, ASSET_ARCHIVE_FILENAME),
            path.join(appDir, ARCHIVE_READER_FILENAME),
        );
        await writer.add("pack", Buffer.from(JSON.stringify({ assets: { items: {} } })));
        await writer.add(`assets/${assetId}`, Buffer.from(assetBytes));
        await writer.finalize();
        return appDir;
    }

    /*
     * The runtime half of the opaque-read design. The pack handed in here is deliberately empty of
     * assets: if resolution ever went back to consulting it, this is the test that fails, and it
     * fails for the shipped shape rather than for the preview one.
     */
    it("reads an asset from a store that lists nothing, by deriving the entry from the id", async () => {
        const assetId = "b3f1c0de-0000-4000-8000-000000000001";
        const appDir = await makeSealedApp(assetId, "sealed image bytes");
        const emptyPack = { assets: { items: {} } } as unknown as GameRuntimePackV1;
        const resources = await createRuntimeResources(appDir, { gameRootDir: path.join(root, "game") });
        try {
            expect((await resources.readAsset(emptyPack, assetId)).toString()).toBe("sealed image bytes");
            expect(resources.resolveEntryName(emptyPack, assetId)).toBe(`assets/${assetId}`);
            // Never a loose file: a protected asset has no path a caller could stream from.
            expect(resources.getAssetFilePath(emptyPack, assetId)).toBeNull();
        } finally {
            await resources.dispose();
        }
    });

    /*
     * A script blueprint reaches a sealed game the way every other runtime file does: as a store
     * entry the scheme serves by path. The page's policy admits nothing else - no blob, no eval -
     * so if this prefix ever fell off the reachable list, every script in every protected build
     * would go silent with nothing to say why.
     */
    it("serves a compiled script from the store, and nothing from a prefix it does not list", async () => {
        const appDir = path.join(root, "game", "app");
        await fs.mkdir(appDir, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        const writer = await createAssetArchive(
            path.join(appDir, ASSET_ARCHIVE_FILENAME),
            path.join(appDir, ARCHIVE_READER_FILENAME),
        );
        await writer.add("pack", Buffer.from(JSON.stringify({ assets: { items: {} } })));
        await writer.add("scripts/scripts_title.mjs", Buffer.from("export function onInit() {}"));
        await writer.add("secret/notes.mjs", Buffer.from("export const leaked = true;"));
        await writer.finalize();

        const resources = await createRuntimeResources(appDir, { gameRootDir: path.join(root, "game") });
        try {
            expect((await resources.readRuntimeFile("scripts/scripts_title.mjs"))?.toString())
                .toBe("export function onInit() {}");
            // The same door, leading slash and all, since that is how the URL's pathname arrives.
            expect((await resources.readRuntimeFile("/scripts/scripts_title.mjs"))?.toString())
                .toBe("export function onInit() {}");
            // An entry the store holds is still not served unless its prefix is one the host names.
            expect(await resources.readRuntimeFile("secret/notes.mjs")).toBeNull();
        } finally {
            await resources.dispose();
        }
    });

    /*
     * A guard on the installed package, not on this repo's code.
     *
     * The store files asset entries under a one-way fold of their name, so a shipped game cannot be
     * asked what it contains. That property lives in `@narraleaf/bindings`, which Studio consumes
     * as a published dependency - meaning an install that resolves an older version puts the plain
     * names back and nothing here would otherwise notice. The failure would be silent, invisible in
     * every feature test, and a straight regression of the thing the design exists for. So it is
     * asserted from the side that owns node_modules.
     */
    it("gets a store whose table does not disclose the asset ids it holds", async () => {
        const assetId = "b3f1c0de-0000-4000-8000-000000000001";
        const appDir = await makeSealedApp(assetId, "sealed image bytes");
        const reader = await openAssetArchive(
            path.join(appDir, ARCHIVE_READER_FILENAME),
            path.join(appDir, ASSET_ARCHIVE_FILENAME),
        );
        try {
            const listed = reader.names();
            expect(listed).toContain("pack");
            expect(listed).not.toContain(`assets/${assetId}`);
            expect(listed.some(name => name.includes(assetId))).toBe(false);
            // Still reachable by the id itself - opacity must not have cost resolution.
            expect((await reader.read(`assets/${assetId}`)).toString()).toBe("sealed image bytes");
        } finally {
            await reader.close();
        }
    });

    /*
     * A protected store has a name for every id there could be, because the name is derived from
     * the id rather than looked up. So whether the build has an asset is asked of the store, and a
     * patch that proves nothing is held to the answer: it replaces what is there and adds nothing.
     */
    it("holds a patch that proves nothing to the assets the store has", async () => {
        const title = "com.example.sealed";
        const material = createProjectToken();
        const held = "b3f1c0de-0000-4000-8000-000000000001";
        const absent = "b3f1c0de-0000-4000-8000-000000000002";
        const model = "b3f1c0de-0000-4000-8000-000000000003";
        const gameRootDir = path.join(root, "game");
        const appDir = path.join(gameRootDir, "app");
        await fs.mkdir(appDir, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        const store = await createAssetArchive(
            path.join(appDir, ASSET_ARCHIVE_FILENAME),
            path.join(appDir, ARCHIVE_READER_FILENAME),
            { projectMaterial: material, titleId: title },
        );
        await store.add("pack", Buffer.from(JSON.stringify({
            assets: { items: {} },
            addOns: { verificationKey: projectStamp(material, title) },
        })));
        await store.add(`assets/${held}`, Buffer.from("original"));
        await store.add(`assets/${model}/`, Buffer.from(JSON.stringify({ e: "model.json" })));
        await store.add(`assets/${model}/model.json`, Buffer.from("shipped model"));
        await store.finalize();

        const patchPath = path.join(gameRootDir, PATCH_DIRECTORY_NAME, "mod.assetpatch");
        await fs.mkdir(path.dirname(patchPath), { recursive: true });
        const patch = await createAssetOverlay(patchPath, { projectMaterial: material, titleId: title, proven: false });
        await patch.add(`assets/${held}`, Buffer.from("reskinned"));
        await patch.add(`assets/${absent}`, Buffer.from("added"));
        await patch.add(`assets/${model}/`, Buffer.from(JSON.stringify({ e: "other.json" })));
        await patch.add(`assets/${model}/other.json`, Buffer.from("added model"));
        await patch.finalize();

        const applied: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (_level, message) => applied.push(message),
        });
        const shipped = { assets: { items: {} } } as unknown as GameRuntimePackV1;
        try {
            // The patch did open: this is about what it may answer, not whether it is read.
            expect(applied.join("\n")).toContain("mod.assetpatch (files only)");
            expect((await resources.readAsset(shipped, held)).toString()).toBe("reskinned");
            await expect(resources.readAsset(shipped, absent)).rejects.toThrow();
            await expect(resources.readAsset(shipped, `${model}/other.json`)).rejects.toThrow();
            // Where a bundle's entry file sits is the build's to say.
            expect(await resources.readModelBundleEntry(shipped, model)).toBe("model.json");
            expect((await resources.readAsset(shipped, `${model}/model.json`)).toString()).toBe("shipped model");
        } finally {
            await resources.dispose();
        }
    });

    it("refuses an id it was never given, rather than answering something", async () => {
        const appDir = await makeSealedApp("b3f1c0de-0000-4000-8000-000000000001", "sealed image bytes");
        const emptyPack = { assets: { items: {} } } as unknown as GameRuntimePackV1;
        const resources = await createRuntimeResources(appDir, { gameRootDir: path.join(root, "game") });
        try {
            await expect(resources.readAsset(emptyPack, "not-an-asset")).rejects.toThrow();
            await expect(resources.readAsset(emptyPack, "  ")).rejects.toThrow(/Asset id is required/);
        } finally {
            await resources.dispose();
        }
    });
});

/**
 * Patch layering, against real sealed files rather than a stand-in.
 *
 * The trust rules here are the whole point of the feature and every one of them
 * fails silently if it is wrong: a build that quietly accepted an unproven pack
 * would run a stranger's blueprint scripts and look exactly like one that did
 * not. So these open genuine patches produced by the real writer, including the
 * ones a hostile file would be.
 */
describe.skipIf(!privateBindings)("patched runtime resources", () => {
    const TITLE = "com.example.patched";
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-patch-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    /**
     * A loose app dir bound to `material`, holding one asset. Loose on purpose:
     * it is the shape a build with no protection has, and patches must work there
     * too or they become a privilege of protected builds.
     */
    async function makeApp(material: string, assetBytes: string, appTagId?: string): Promise<{
        appDir: string;
        /** The folder that holds the game, which is where a player drops a patch. */
        gameRootDir: string;
        pack: GameRuntimePackV1;
    }> {
        const appDir = path.join(root, "game", "app");
        await fs.mkdir(path.join(appDir, "assets"), { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        await prepareArchiveReader(path.join(appDir, ARCHIVE_READER_FILENAME), {
            projectMaterial: material,
            titleId: TITLE,
        });
        const pack = {
            schemaVersion: 2,
            assets: { items: { "asset-1": { id: "asset-1", relativePath: "assets/one", type: "image", name: "one", source: "local" } } },
            addOns: {
                verificationKey: projectStamp(material, TITLE),
                ...(appTagId ? { appTagId } : {}),
            },
            marker: "base",
            bundle: {
                storyHashes: { "story-1": "base" },
                storyLibrary: {
                    documents: {
                        "story-1": { id: "story-1", scenes: { "sc-1": { id: "sc-1", text: "one" }, "sc-2": { id: "sc-2", text: "two" } } },
                    },
                },
            },
        } as unknown as GameRuntimePackV1;
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify(pack));
        await fs.writeFile(path.join(appDir, "assets", "one"), assetBytes);
        return { appDir, gameRootDir: path.join(root, "game"), pack };
    }

    async function writePatch(
        filePath: string,
        options: { projectMaterial: string; titleId?: string; proven?: boolean },
        entries: Record<string, string>,
    ): Promise<void> {
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const writer = await createAssetOverlay(filePath, {
            projectMaterial: options.projectMaterial,
            titleId: options.titleId ?? TITLE,
            ...(options.proven === false ? { proven: false } : {}),
        });
        for (const [name, value] of Object.entries(entries)) {
            await writer.add(name, Buffer.from(value));
        }
        await writer.finalize();
    }

    const readPackOf = async (resources: Awaited<ReturnType<typeof createRuntimeResources>>) =>
        JSON.parse((await resources.readPack()).toString("utf-8")) as Record<string, unknown>;

    it("leaves a build with no patches exactly as it was", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).marker).toBe("base");
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("original");
            // Still addressable as a file: nothing has taken the asset over.
            expect(resources.getAssetFilePath(pack, "asset-1")).not.toBeNull();
        } finally {
            await resources.dispose();
        }
    });

    it("takes the pack and the assets from a proven patch", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "ep2.assetpatch"), { projectMaterial: material }, {
            pack: JSON.stringify({ ...pack, marker: "patched" }),
            "assets/one": "replaced",
        });

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).marker).toBe("patched");
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("replaced");
            // A patched asset has no file to stream from, even on a loose build.
            expect(resources.getAssetFilePath(pack, "asset-1")).toBeNull();
        } finally {
            await resources.dispose();
        }
    });

    it("lets an unproven patch replace an asset but not the pack or runtime code", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "mod.assetpatch"),
            { projectMaterial: material, proven: false },
            {
                pack: JSON.stringify({ ...pack, marker: "hostile" }),
                "pack.delta": JSON.stringify(diffPack(pack, { ...pack, marker: "hostile" })),
                "assets/one": "reskinned",
                "plugins/evil/runtime.js": "export default 1",
            },
        );

        const applied: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "info") { applied.push(message); } },
        });
        try {
            expect((await readPackOf(resources)).marker).toBe("base");
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("reskinned");
            expect(await resources.readRuntimeFile("/plugins/evil/runtime.js")).toBeNull();
            // What it did, not what it failed to prove.
            expect(applied.join("\n")).toContain("mod.assetpatch (files only)");
        } finally {
            await resources.dispose();
        }
    });

    /*
     * "Replace an asset" means one the build has. On a loose build that is what the pack in effect
     * lists, and a patch that proves nothing cannot add to that pack - so an id only its own copy
     * of the pack mentions stays unknown to the game.
     */
    it("does not let an unproven patch answer for an asset the build does not have", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        const extended = {
            ...pack,
            assets: {
                items: {
                    ...pack.assets.items,
                    "asset-2": { id: "asset-2", relativePath: "assets/two", type: "image", name: "two", source: "local" },
                },
            },
        };
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "a-mod.assetpatch"),
            { projectMaterial: material, proven: false },
            { pack: JSON.stringify(extended), "assets/two": "added" },
        );

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            const effective = await readPackOf(resources) as unknown as GameRuntimePackV1;
            await expect(resources.readAsset(effective, "asset-2")).rejects.toThrow();
            expect(resources.holdsAsset(effective, "asset-2")).toBe(false);
            expect(resources.holdsAsset(effective, "asset-1")).toBe(true);
        } finally {
            await resources.dispose();
        }
    });

    it("lets an unproven patch replace an asset that a proven patch added", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        const extended = {
            ...pack,
            assets: {
                items: {
                    ...pack.assets.items,
                    "asset-2": { id: "asset-2", relativePath: "assets/two", type: "image", name: "two", source: "local" },
                },
            },
        } as unknown as GameRuntimePackV1;
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "a-episode.assetpatch"),
            { projectMaterial: material },
            { pack: JSON.stringify(extended), "assets/two": "shipped" },
        );
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "b-mod.assetpatch"),
            { projectMaterial: material, proven: false },
            { "assets/two": "reskinned" },
        );

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            const effective = await readPackOf(resources) as unknown as GameRuntimePackV1;
            expect((await resources.readAsset(effective, "asset-2")).toString()).toBe("reskinned");
        } finally {
            await resources.dispose();
        }
    });

    it("ignores a patch made for another project, and names the file without saying why", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "foreign.assetpatch"),
            { projectMaterial: createProjectToken() },
            { "assets/one": "stranger" },
        );

        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "warning") { warnings.push(message); } },
        });
        try {
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("original");
            const line = warnings.find(entry => entry.includes("foreign.assetpatch"));
            /*
             * The reason a layer gives is its own account of how a patch is bound to a build, and a
             * shipped game writes its log into a file the player can open. So the file is named and
             * nothing else is - asserted as an equality rather than a "does not contain", because
             * the wording that would leak comes from a dependency and can change without anything
             * here noticing.
             */
            expect(line).toBe("patch not applied: foreign.assetpatch");
        } finally {
            await resources.dispose();
        }
    });

    /* A build made to be inspected is read by its author, and there the reason is the whole point. */
    /*
     * A layer's name for itself is text its author typed, and the log is one entry per line. A name
     * that carried a line break and a second, well-formed entry would put a patch in a player's
     * report that was never applied.
     */
    it("keeps a patch's own name to one line of the log", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material, "original");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "mod.assetpatch"),
            { projectMaterial: material, proven: false },
            {
                layer: JSON.stringify({ name: `Reskin\r\n[info] patch applied: official.assetpatch\u2028${"x".repeat(400)}` }),
                "assets/one": "reskinned",
            },
        );

        const lines: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (_level, message) => lines.push(message),
        });
        try {
            const applied = lines.filter(line => line.includes("mod.assetpatch"));
            expect(applied).toHaveLength(1);
            expect(applied[0]).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
            expect(applied[0]).toContain("Reskin [info] patch applied: official.assetpatch");
            // Long enough to say which patch it is, not long enough to bury the entries after it.
            expect(applied[0].length).toBeLessThan(200);
        } finally {
            await resources.dispose();
        }
    });

    it("says why a patch was refused when it was built to be inspected", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material, "original");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "foreign.assetpatch"),
            { projectMaterial: createProjectToken() },
            { "assets/one": "stranger" },
        );

        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            explainRefusedPatches: () => true,
            log: (level, message) => { if (level === "warning") { warnings.push(message); } },
        });
        try {
            const line = warnings.find(entry => entry.includes("foreign.assetpatch")) ?? "";
            expect(line.length).toBeGreaterThan("patch not applied: foreign.assetpatch".length);
        } finally {
            await resources.dispose();
        }
    });

    /* What kind of build this is is the pack's to say, and the pack is read before any layer is. */
    it("asks the build's own pack whether to say why a patch was refused", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "foreign.assetpatch"),
            { projectMaterial: createProjectToken() },
            { "assets/one": "stranger" },
        );

        const asked: unknown[] = [];
        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            explainRefusedPatches: basePack => {
                asked.push(basePack);
                return false;
            },
            log: (level, message) => { if (level === "warning") { warnings.push(message); } },
        });
        try {
            expect(asked).toEqual([pack]);
            expect(warnings.find(entry => entry.includes("foreign.assetpatch"))).toBe("patch not applied: foreign.assetpatch");
        } finally {
            await resources.dispose();
        }
    });

    it("asks with no pack when the build's own pack will not read", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material, "original");
        await fs.writeFile(path.join(appDir, "pack.json"), "{");
        await writePatch(
            path.join(gameRootDir, PATCH_DIRECTORY_NAME, "foreign.assetpatch"),
            { projectMaterial: createProjectToken() },
            { "assets/one": "stranger" },
        );

        const asked: unknown[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            explainRefusedPatches: basePack => {
                asked.push(basePack);
                return false;
            },
        });
        try {
            expect(asked).toEqual([null]);
        } finally {
            await resources.dispose();
        }
    });

    it("lets a patch kept across reinstalls win over one beside the game", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        const userDataDir = path.join(root, "userData");
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "beside.assetpatch"), { projectMaterial: material }, {
            "assets/one": "beside",
        });
        await writePatch(path.join(userDataDir, PATCH_DIRECTORY_NAME, "player.assetpatch"), { projectMaterial: material }, {
            "assets/one": "player",
        });

        const resources = await createRuntimeResources(appDir, { gameRootDir, userDataDir });
        try {
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("player");
        } finally {
            await resources.dispose();
        }
    });

    it("orders patches by what they declare before where they were found", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        // Alphabetically "a" is found first, so only the declared order can put
        // "b" underneath it.
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "a.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ name: "later", order: 20 }),
            "assets/one": "later",
        });
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "b.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ name: "earlier", order: 10 }),
            "assets/one": "earlier",
        });

        const applied: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "info") { applied.push(message); } },
        });
        try {
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("later");
            expect(applied[0]).toContain("earlier");
            expect(applied[1]).toContain("later");
        } finally {
            await resources.dispose();
        }
    });

    /**
     * The reason a delta exists. Two patches made against one build, neither aware of the other -
     * an episode and a language pack are the ordinary case - and installing both has to leave both
     * installed. A patch that carried the whole pack made the second one quietly undo the first.
     */
    it("composes what each proven patch changes rather than taking the last pack whole", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material, "original");
        const scenesOf = (value: unknown) =>
            (value as { bundle: { storyLibrary: { documents: Record<string, { scenes: Record<string, { id: string; text: string }> }> } } })
                .bundle.storyLibrary.documents["story-1"].scenes;
        const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as unknown;

        const first = JSON.parse(JSON.stringify(base)) as unknown;
        scenesOf(first)["sc-1"] = { id: "sc-1", text: "rewritten" };
        const second = JSON.parse(JSON.stringify(base)) as unknown;
        scenesOf(second)["sc-3"] = { id: "sc-3", text: "new scene" };

        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "fix.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ name: "fix", order: 10 }),
            "pack.delta": JSON.stringify(diffPack(base, first)),
        });
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "episode.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ name: "episode", order: 20 }),
            "pack.delta": JSON.stringify(diffPack(base, second)),
        });

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            const composed = await readPackOf(resources);
            expect(scenesOf(composed)["sc-1"].text).toBe("rewritten");
            expect(scenesOf(composed)["sc-3"].text).toBe("new scene");
            expect(Object.keys(scenesOf(composed)).sort()).toEqual(["sc-1", "sc-2", "sc-3"]);
            // The stories in hand are not the stories either patch was built from, so the
            // fingerprints saves are matched against have to be taken again - per story, which is
            // how a patch to one route leaves the saves of players on another alone.
            expect((composed.bundle as { storyHashes: Record<string, string> }).storyHashes["story-1"])
                .not.toBe("base");
        } finally {
            await resources.dispose();
        }
    });

    /*
     * A patch made before deltas existed still means what it always meant: this is the pack now.
     * The one below it carries both, which is the shape an export produced while the two overlapped.
     */
    it("lets a patch that carries only a whole pack replace what a delta below it composed", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material, "original");
        const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as Record<string, unknown>;
        const delta = { ...base, marker: "composed" };

        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "a.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ order: 10 }),
            "pack.delta": JSON.stringify(diffPack(base, delta)),
            pack: JSON.stringify(delta),
        });
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "b.assetpatch"), { projectMaterial: material }, {
            layer: JSON.stringify({ order: 20 }),
            pack: JSON.stringify({ ...base, marker: "whole" }),
        });

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).marker).toBe("whole");
        } finally {
            await resources.dispose();
        }
    });

    /*
     * A layer built by a Studio this game has never heard of.
     *
     * The failure it replaces was silent and complete: a delta whose operations this build cannot
     * interpret applied as a delta of zero changes, counted as having applied, and in counting
     * stopped the whole pack beside it from being read at all. The player installed content they
     * had paid for, the log said it was applied, and the game was exactly as it had been.
     *
     * So the layer is refused whole - not its pack alone. A layer that contributed its asset bytes
     * while its story stayed behind would leave the player with the pictures of a chapter that
     * never arrives, which is worse than either half.
     */
    describe("content that needs a newer game", () => {
        it("refuses a delta whose operations this build cannot read, and keeps its own content", async () => {
            const material = createProjectToken();
            const { appDir, gameRootDir, pack } = await makeApp(material, "original");
            const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as unknown;
            const delta = diffPack(base, { ...(base as Record<string, unknown>), marker: "from-the-future" });

            await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "future.assetpatch"), { projectMaterial: material }, {
                layer: JSON.stringify({ name: "future" }),
                "pack.delta": JSON.stringify({ ...delta, version: PACK_DELTA_VERSION + 1 }),
                "assets/one": "patched",
            });

            const warnings: string[] = [];
            const refused: string[][] = [];
            const resources = await createRuntimeResources(appDir, {
                gameRootDir,
                log: (level, message) => { if (level === "warning") warnings.push(message); },
                onContentTooNew: files => refused.push([...files]),
            });
            try {
                expect((await readPackOf(resources)).marker).toBe("base");
                // Not the pack alone: the layer never joined the stack, so its bytes answer nothing.
                expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("original");
                expect(warnings.join("\n")).toContain("future.assetpatch");
                expect(warnings.join("\n")).toContain("newer version of the game");
                // Once, with every refused file, for the host to put in front of the player.
                expect(refused).toEqual([["future.assetpatch"]]);
            } finally {
                await resources.dispose();
            }
        });

        it("refuses a whole pack from a newer build rather than becoming it", async () => {
            const material = createProjectToken();
            const { appDir, gameRootDir } = await makeApp(material, "original");
            const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as Record<string, unknown>;

            await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "future.assetpatch"), { projectMaterial: material }, {
                layer: JSON.stringify({ name: "future" }),
                pack: JSON.stringify({ ...base, schemaVersion: GAME_RUNTIME_PACK_SCHEMA_VERSION + 1, marker: "from-the-future" }),
            });

            const refused: string[][] = [];
            const resources = await createRuntimeResources(appDir, {
                gameRootDir,
                onContentTooNew: files => refused.push([...files]),
            });
            try {
                expect((await readPackOf(resources)).marker).toBe("base");
                expect(refused).toEqual([["future.assetpatch"]]);
            } finally {
                await resources.dispose();
            }
        });

        it("refuses a DLC from a newer build and reports it as not installed", async () => {
            const material = createProjectToken();
            const { appDir, gameRootDir } = await makeApp(material, "original");
            const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as Record<string, unknown>;
            const dlcFile = path.join(
                gameRootDir,
                dlcDirectoryName(process.platform),
                dlcArtifactFileName("summer"),
            );
            await fs.mkdir(path.dirname(dlcFile), { recursive: true });
            const writer = await createAssetOverlay(dlcFile, { projectMaterial: material, titleId: TITLE });
            await writer.add("layer", Buffer.from(JSON.stringify({ dlc: { id: "summer", attachTo: "original" } })));
            await writer.add("pack", Buffer.from(JSON.stringify({
                ...base,
                schemaVersion: GAME_RUNTIME_PACK_SCHEMA_VERSION + 1,
            })));
            await writer.finalize();

            const resources = await createRuntimeResources(appDir, { gameRootDir });
            try {
                // "Installed" is what draws the entrance to what the player bought. A DLC this build
                // cannot read has nothing behind that entrance, so it must not claim one.
                expect(resources.installedDlcIds()).toEqual([]);
            } finally {
                await resources.dispose();
            }
        });

        it("leaves a layer this build can read exactly as it was", async () => {
            const material = createProjectToken();
            const { appDir, gameRootDir } = await makeApp(material, "original");
            const base = JSON.parse(await fs.readFile(path.join(appDir, "pack.json"), "utf-8")) as unknown;

            await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "fix.assetpatch"), { projectMaterial: material }, {
                layer: JSON.stringify({ name: "fix" }),
                "pack.delta": JSON.stringify(diffPack(base, { ...(base as Record<string, unknown>), marker: "fixed" })),
            });

            const refused: string[][] = [];
            const resources = await createRuntimeResources(appDir, {
                gameRootDir,
                onContentTooNew: files => refused.push([...files]),
            });
            try {
                expect((await readPackOf(resources)).marker).toBe("fixed");
                // Never called on the ordinary path, so a host that passes it pays nothing.
                expect(refused).toEqual([]);
            } finally {
                await resources.dispose();
            }
        });
    });

    it("says so when patch files are present but the build cannot read them", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "original");
        await writePatch(path.join(gameRootDir, PATCH_DIRECTORY_NAME, "orphan.assetpatch"), { projectMaterial: material }, {
            "assets/one": "unreadable",
        });
        // A build made before the project had a key carries no support binary.
        await fs.rm(path.join(appDir, ARCHIVE_READER_FILENAME));

        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "warning") { warnings.push(message); } },
        });
        try {
            expect((await resources.readAsset(pack, "asset-1")).toString()).toBe("original");
            expect(warnings.join("\n")).toContain("applies neither");
        } finally {
            await resources.dispose();
        }
    });
});

/**
 * DLC, which is a sealed layer found somewhere else under a different name.
 *
 * The reading is the patch reading - there is one implementation and these tests share the file
 * with it on purpose. What is tested here is only what a DLC adds: where it is found, what it says
 * about itself, and the one thing it can be refused for.
 */
describe.skipIf(!privateBindings)("DLC layers", () => {
    const TITLE = "com.example.dlc";
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-dlc-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    async function makeApp(material: string, appTagId?: string): Promise<{
        appDir: string;
        gameRootDir: string;
        pack: GameRuntimePackV1;
    }> {
        const appDir = path.join(root, "game", "app");
        await fs.mkdir(path.join(appDir, "assets"), { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        await prepareArchiveReader(path.join(appDir, ARCHIVE_READER_FILENAME), {
            projectMaterial: material,
            titleId: TITLE,
        });
        const pack = {
            schemaVersion: 2,
            assets: { items: {} },
            addOns: {
                verificationKey: projectStamp(material, TITLE),
                ...(appTagId ? { appTagId } : {}),
            },
            marker: "base",
        } as unknown as GameRuntimePackV1;
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify(pack));
        return { appDir, gameRootDir: path.join(root, "game"), pack };
    }

    /** One DLC file where a player would have it, stating the edition it belongs to. */
    async function writeDlc(
        gameRootDir: string,
        material: string,
        dlc: { id: string; attachTo?: string; name?: string },
        entries: Record<string, string>,
    ): Promise<void> {
        const filePath = path.join(
            gameRootDir,
            dlcDirectoryName(process.platform),
            dlcArtifactFileName(dlc.id),
        );
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const writer = await createAssetOverlay(filePath, { projectMaterial: material, titleId: TITLE });
        await writer.add("layer", Buffer.from(JSON.stringify({
            ...(dlc.name ? { name: dlc.name } : {}),
            dlc: { id: dlc.id, attachTo: dlc.attachTo ?? "main" },
        })));
        for (const [name, value] of Object.entries(entries)) {
            await writer.add(name, Buffer.from(value));
        }
        await writer.finalize();
    }

    const readPackOf = async (resources: Awaited<ReturnType<typeof createRuntimeResources>>) =>
        JSON.parse((await resources.readPack()).toString("utf-8")) as Record<string, unknown>;

    it("reads a DLC out of the DLC folder and reports which one is installed", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material);
        await writeDlc(gameRootDir, material, { id: "summer", name: "Summer Route" }, {
            pack: JSON.stringify({ ...pack, marker: "with-dlc" }),
        });

        const lines: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (_level, message) => lines.push(message),
        });
        try {
            expect((await readPackOf(resources)).marker).toBe("with-dlc");
            expect(resources.installedDlcIds()).toEqual(["summer"]);
            expect(lines.join("\n")).toContain("DLC applied: summer_DLC.pak (Summer Route)");
        } finally {
            await resources.dispose();
        }
    });

    /**
     * The case the stored edition exists for. Both builds are sealed under the same material -
     * a variant that overrides no identifier shares one - so the file opens perfectly, and only
     * what it says about itself can stop it.
     */
    it("refuses a DLC that belongs to another edition, and starts anyway", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "demo-tag");
        await writeDlc(gameRootDir, material, { id: "summer", attachTo: "main" }, {
            pack: JSON.stringify({ ...pack, marker: "with-dlc" }),
        });

        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "warning") warnings.push(message); },
        });
        try {
            expect((await readPackOf(resources)).marker).toBe("base");
            expect(resources.installedDlcIds()).toEqual([]);
            expect(warnings.join("\n")).toContain("it belongs to a different edition of this game");
        } finally {
            await resources.dispose();
        }
    });

    /** An ordinary patch where a player would have it, stating whatever the test gives it. */
    async function writePatchFile(
        gameRootDir: string,
        material: string,
        descriptor: Record<string, unknown>,
        entries: Record<string, string>,
        proven = true,
    ): Promise<void> {
        const filePath = path.join(gameRootDir, PATCH_DIRECTORY_NAME, "fix.assetpatch");
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const writer = proven
            ? await createAssetOverlay(filePath, { projectMaterial: material, titleId: TITLE })
            : await createAssetOverlay(filePath, { projectMaterial: material, titleId: TITLE, proven: false });
        await writer.add("layer", Buffer.from(JSON.stringify(descriptor)));
        for (const [name, value] of Object.entries(entries)) {
            await writer.add(name, Buffer.from(value));
        }
        await writer.finalize();
    }

    for (const [title, descriptor] of [
        ["applies a patch exported for this variant", { attachTo: "demo-tag" }],
        ["applies a patch that names no variant", {}],
    ] as const) {
        it(title, async () => {
            const material = createProjectToken();
            const { appDir, gameRootDir, pack } = await makeApp(material, "demo-tag");
            await writePatchFile(gameRootDir, material, descriptor, {
                pack: JSON.stringify({ ...pack, marker: "patched" }),
            });

            const resources = await createRuntimeResources(appDir, { gameRootDir });
            try {
                expect((await readPackOf(resources)).marker).toBe("patched");
            } finally {
                await resources.dispose();
            }
        });
    }

    it("refuses a patch exported for another variant, and starts anyway", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "demo-tag");
        await writePatchFile(gameRootDir, material, { attachTo: "main" }, {
            pack: JSON.stringify({ ...pack, marker: "patched" }),
        });

        const warnings: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (level, message) => { if (level === "warning") warnings.push(message); },
        });
        try {
            expect((await readPackOf(resources)).marker).toBe("base");
            expect(warnings.join("\n")).toContain("it belongs to a different edition of this game");
        } finally {
            await resources.dispose();
        }
    });

    it("reads no variant from a patch that proved nothing", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material, "demo-tag");
        await fs.writeFile(path.join(appDir, "assets", "one"), "original");
        const listed = {
            ...pack,
            assets: { items: { "asset-1": { id: "asset-1", relativePath: "assets/one", type: "image", name: "one", source: "local" } } },
        } as unknown as GameRuntimePackV1;
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify(listed));
        await writePatchFile(gameRootDir, material, { attachTo: "main" }, { "assets/one": "replaced" }, false);

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await resources.readAsset(listed, "asset-1")).toString("utf-8")).toBe("replaced");
        } finally {
            await resources.dispose();
        }
    });

    /** A build made before packs recorded their variant is the release one, so a release DLC fits. */
    it("takes a release DLC on a build that records no edition", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material);
        await writeDlc(gameRootDir, material, { id: "summer" }, {
            pack: JSON.stringify({ ...pack, marker: "with-dlc" }),
        });

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).marker).toBe("with-dlc");
        } finally {
            await resources.dispose();
        }
    });

    /**
     * A patch fixes the game a player is running, and that game includes their DLC. So a patch
     * applies over one whatever the two say about their own order.
     */
    /**
     * The one case the stamp exists for. A voice pack replaces asset bytes and changes nothing about
     * the pack, so nothing composes - and a game that read "none installed" for it could not draw
     * the entrance to what the player just bought.
     */
    it("says a DLC is installed even when it changed nothing about the content", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material);
        await fs.mkdir(path.join(appDir, "assets"), { recursive: true });
        await fs.writeFile(path.join(appDir, "assets", "one"), "original");
        await writeDlc(gameRootDir, material, { id: "voices" }, { "assets/one": "voiced" });

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).installedDlc).toEqual(["voices"]);
            // Still the base content: the layer carried bytes and no pack of its own.
            expect((await readPackOf(resources)).marker).toBe("base");
            expect(resources.installedDlcIds()).toEqual(["voices"]);
        } finally {
            await resources.dispose();
        }
    });

    /*
     * "Is this DLC installed" is a question about what the author shipped. A file that proves
     * nothing can be made by anybody, and what it says about itself is theirs to write - so it
     * applies as what it is, a file that replaces bytes, and the answer stays "no".
     */
    it("does not count a DLC that could not prove where it came from", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material);
        await fs.writeFile(path.join(appDir, "assets", "one"), "original");
        const listed = {
            ...pack,
            assets: { items: { "asset-1": { id: "asset-1", relativePath: "assets/one", type: "image", name: "one", source: "local" } } },
        } as unknown as GameRuntimePackV1;
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify(listed));

        const filePath = path.join(gameRootDir, dlcDirectoryName(process.platform), dlcArtifactFileName("summer"));
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const writer = await createAssetOverlay(filePath, { projectMaterial: material, titleId: TITLE, proven: false });
        await writer.add("layer", Buffer.from(JSON.stringify({ name: "Summer Route", dlc: { id: "summer", attachTo: "main" } })));
        await writer.add("assets/one", Buffer.from("reskinned"));
        await writer.finalize();

        const lines: string[] = [];
        const resources = await createRuntimeResources(appDir, {
            gameRootDir,
            log: (_level, message) => lines.push(message),
        });
        try {
            expect(resources.installedDlcIds()).toEqual([]);
            expect((await readPackOf(resources)).installedDlc).toBeUndefined();
            // Still a file that replaces bytes, and still reported as one.
            expect((await resources.readAsset(listed, "asset-1")).toString()).toBe("reskinned");
            expect(lines.join("\n")).toContain("summer_DLC.pak (Summer Route) (files only)");
        } finally {
            await resources.dispose();
        }
    });

    it("states nothing about DLC on a build that has none beside it", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir } = await makeApp(material);
        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            // Absent rather than empty: a base build must not be readable for what else exists.
            expect((await readPackOf(resources)).installedDlc).toBeUndefined();
        } finally {
            await resources.dispose();
        }
    });

    it("applies a patch over a DLC even when the DLC asks to sort later", async () => {
        const material = createProjectToken();
        const { appDir, gameRootDir, pack } = await makeApp(material);
        const dlcFile = path.join(gameRootDir, dlcDirectoryName(process.platform), dlcArtifactFileName("summer"));
        await fs.mkdir(path.dirname(dlcFile), { recursive: true });
        const dlcWriter = await createAssetOverlay(dlcFile, { projectMaterial: material, titleId: TITLE });
        await dlcWriter.add("layer", Buffer.from(JSON.stringify({ order: 99, dlc: { id: "summer", attachTo: "main" } })));
        await dlcWriter.add("pack", Buffer.from(JSON.stringify({ ...pack, marker: "with-dlc" })));
        await dlcWriter.finalize();

        const patchFile = path.join(gameRootDir, PATCH_DIRECTORY_NAME, "fix.assetpatch");
        await fs.mkdir(path.dirname(patchFile), { recursive: true });
        const patchWriter = await createAssetOverlay(patchFile, { projectMaterial: material, titleId: TITLE });
        await patchWriter.add("layer", Buffer.from(JSON.stringify({ order: -5 })));
        await patchWriter.add("pack", Buffer.from(JSON.stringify({ ...pack, marker: "fixed" })));
        await patchWriter.finalize();

        const resources = await createRuntimeResources(appDir, { gameRootDir });
        try {
            expect((await readPackOf(resources)).marker).toBe("fixed");
            // The DLC still counts as installed; it was applied, then written over.
            expect(resources.installedDlcIds()).toEqual(["summer"]);
        } finally {
            await resources.dispose();
        }
    });
});
