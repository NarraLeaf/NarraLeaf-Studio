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
    ARCHIVE_READER_FILENAME,
    ASSET_ARCHIVE_FILENAME,
    privateBindingsAvailable,
} from "@narraleaf/bindings";
import { openAssetOverlay } from "@narraleaf/bindings/read";
import { resolvePatchDeliveryPath } from "@shared/utils/patchDelivery";
import {
    digestPayload,
    openPayload,
    patchCarriesEntry,
    payloadReaderCopy,
    resolvePayloadLocation,
    summarizePayload,
} from "./patchPayload";

const TITLE = "com.example.patched";
const privateBindings = privateBindingsAvailable();

/**
 * The pack a fixture app dir carries. Only the parts a payload reader looks at:
 * the manifest is how a loose payload learns which files are assets, and an
 * entry it does not name is not reachable in the shipped game either.
 */
function fixturePack(assets: Record<string, string>): Record<string, unknown> {
    return {
        schemaVersion: 2,
        assets: {
            items: Object.fromEntries(Object.entries(assets).map(([id, relativePath]) => [
                id,
                { id, relativePath, type: "image", name: id, source: "local" },
            ])),
        },
    };
}

describe("patch payload", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-payload-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    async function writeLooseApp(name: string, assets: Record<string, string>): Promise<string> {
        const appDir = path.join(root, name);
        await fs.mkdir(path.join(appDir, "assets"), { recursive: true });
        await fs.mkdir(path.join(appDir, "plugins", "acme.sample"), { recursive: true });
        await fs.writeFile(
            path.join(appDir, "pack.json"),
            JSON.stringify(fixturePack(Object.fromEntries(Object.keys(assets).map(id => [id, `assets/${id}.png`])))),
        );
        for (const [id, bytes] of Object.entries(assets)) {
            await fs.writeFile(path.join(appDir, "assets", `${id}.png`), bytes);
        }
        await fs.writeFile(path.join(appDir, "plugins", "acme.sample", "runtime.js"), "export default {};");
        // Not part of the payload: a static runtime file, which ships from the
        // build and is never a patch's to carry.
        await fs.writeFile(path.join(appDir, "renderer.js"), "// renderer");
        return appDir;
    }

    it("carries the fallback font licence only when the patch introduces it", async () => {
        const appDir = await writeLooseApp("with-font", {});
        await fs.writeFile(path.join(appDir, "OFL.txt"), "font licence");
        const before = await openPayload(appDir);
        expect(before.names).not.toContain("OFL.txt");
        const baseline = await digestPayload(before);
        await before.close();
        await fs.writeFile(path.join(appDir, "assets", "font.otf"), "font bytes");
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify({
            ...fixturePack({ font: "assets/font.otf" }), fallbackFontAssetId: "font",
        }));
        const after = await openPayload(appDir);
        const next = await digestPayload(after);
        await after.close();
        for (const name of ["OFL.txt", "assets/font.otf"]) {
            const digest = next.get(name)!;
            expect(digest).toBeDefined();
            expect(patchCarriesEntry(name, digest, baseline)).toBe(true);
            expect(patchCarriesEntry(name, digest, next)).toBe(false);
        }
    });

    it("reads a loose payload as the manifest names it, and nothing else", async () => {
        const appDir = await writeLooseApp("loose", { "asset-1": "one", "asset-2": "two" });
        const payload = await openPayload(appDir);
        try {
            expect(payload.names).toEqual([
                "assets/asset-1.png",
                "assets/asset-2.png",
                "pack",
                "plugins/acme.sample/runtime.js",
            ]);
            expect((await payload.read("assets/asset-1.png")).toString()).toBe("one");
            expect(JSON.parse((await payload.read("pack")).toString()).schemaVersion).toBe(2);
        } finally {
            await payload.close();
        }
    });

    /*
     * The author's compiled scripts are page code the runtime serves by path, like a plugin's. A
     * patch that left them out applied cleanly and left the installed game running the script it
     * shipped with - or with no module at all for a layer the patch added.
     */
    it("carries the author's compiled scripts in a loose payload", async () => {
        const appDir = await writeLooseApp("loose-scripts", { "asset-1": "one" });
        await fs.mkdir(path.join(appDir, "scripts"), { recursive: true });
        await fs.writeFile(path.join(appDir, "scripts", "scripts_boot.js"), "export function onAppBoot() {}");
        const payload = await openPayload(appDir);
        try {
            expect(payload.names).toContain("scripts/scripts_boot.js");
            expect((await payload.read("scripts/scripts_boot.js")).toString()).toContain("onAppBoot");
        } finally {
            await payload.close();
        }
    });

    it.skipIf(!privateBindings)("reads a sealed payload through its own item table", async () => {
        const material = createProjectToken();
        const appDir = path.join(root, "sealed");
        await fs.mkdir(appDir, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(appDir, ARCHIVE_READER_FILENAME));
        const writer = await createAssetArchive(
            path.join(appDir, ASSET_ARCHIVE_FILENAME),
            path.join(appDir, ARCHIVE_READER_FILENAME),
            { projectMaterial: material, titleId: TITLE },
        );
        // Sealed assets are keyed without an extension, which is exactly why the
        // patch's entry names have to come from the payload rather than be built
        // from an asset id by whoever is writing the patch.
        await writer.add("pack", Buffer.from(JSON.stringify(fixturePack({ "asset-1": "assets/asset-1" }))));
        await writer.add("assets/asset-1", Buffer.from("one"));
        await writer.add("plugins/acme.sample/runtime.js", Buffer.from("export default {};"));
        await writer.finalize();

        const payload = await openPayload(appDir);
        try {
            // A sealed payload does not list its asset entries by name - that is the
            // whole point of the store's item table - so what a differ gets back for
            // one is an opaque token. It still gets every entry, and the tokens are
            // stable across builds of a title, which is all that diffing needs.
            expect(payload.names).toHaveLength(3);
            expect(payload.names).toContain("pack");
            expect(payload.names).toContain("plugins/acme.sample/runtime.js");
            expect(payload.names).not.toContain("assets/asset-1");
            const token = payload.names.find(name => name !== "pack" && !name.startsWith("plugins/"))!;
            expect(token).not.toContain("asset-1");

            // Readable both ways: by the token a differ holds, and by the real name a
            // caller that knows the asset id can build.
            expect((await payload.read(token)).toString()).toBe("one");
            expect((await payload.read("assets/asset-1")).toString()).toBe("one");
        } finally {
            await payload.close();
        }
    });

    it("carries the descriptor always, and an asset only when it differs", async () => {
        const baselineDir = await writeLooseApp("before", { "asset-1": "one", "asset-2": "two" });
        const baselinePayload = await openPayload(baselineDir);
        let baseline: Map<string, string>;
        try {
            baseline = await digestPayload(baselinePayload);
        } finally {
            await baselinePayload.close();
        }

        const nextDir = await writeLooseApp("after", { "asset-1": "one", "asset-2": "changed", "asset-3": "new" });
        const payload = await openPayload(nextDir);
        try {
            const carried: string[] = [];
            for (const name of payload.names) {
                const digest = (await digestPayload({ ...payload, names: [name] })).get(name) as string;
                if (patchCarriesEntry(name, digest, baseline)) {
                    carried.push(name);
                }
            }
            expect(carried).toEqual([
                // Unchanged, so absent: "assets/asset-1.png".
                "assets/asset-2.png",
                "assets/asset-3.png",
                "pack",
                // The plugin entry is byte-identical between the two fixtures.
            ]);
        } finally {
            await payload.close();
        }
    });

    it("with no baseline carries everything", () => {
        expect(patchCarriesEntry("assets/asset-1.png", "digest", null)).toBe(true);
        expect(patchCarriesEntry("pack", "digest", new Map([["pack", "digest"]]))).toBe(true);
    });

    /**
     * The shape end to end: what a payload reader hands out is what a patch is
     * sealed from, and what the shipped game reads back has to be those bytes
     * under those names. A patch whose names came out differently would apply
     * cleanly and change nothing, which is the failure this pins.
     */
    it.skipIf(!privateBindings)("round-trips a payload through a patch the game can read", async () => {
        const material = createProjectToken();
        const appDir = await writeLooseApp("source", { "asset-1": "one" });
        // The installed build the patch is for: its binary is what opens the patch.
        const installed = path.join(root, "installed");
        await fs.mkdir(installed, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(installed, ARCHIVE_READER_FILENAME));
        await prepareArchiveReader(path.join(installed, ARCHIVE_READER_FILENAME), {
            projectMaterial: material,
            titleId: TITLE,
        });

        const patchPath = path.join(root, "episode.assetpatch");
        const payload = await openPayload(appDir);
        try {
            const writer = await createAssetOverlay(patchPath, { projectMaterial: material, titleId: TITLE });
            for (const name of payload.names) {
                await writer.add(name, await payload.read(name));
            }
            await writer.finalize();
        } finally {
            await payload.close();
        }

        const reader = await openAssetOverlay(path.join(installed, ARCHIVE_READER_FILENAME), patchPath, {
            verificationKey: projectStamp(material, TITLE),
        });
        try {
            expect(reader.proven).toBe(true);
            expect((await reader.read("assets/asset-1.png")).toString()).toBe("one");
            expect((await reader.read("plugins/acme.sample/runtime.js")).toString()).toBe("export default {};");
        } finally {
            await reader.close();
        }
    });
});

describe("finding a build's payload", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-locate-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    /**
     * A payload at `relative`, as the resolver meets one.
     *
     * An archive is written as a directory holding the descriptor, which is what
     * an archive looks like from inside Electron: it is mounted, and the only
     * thing that answers about it is a path that reaches inside. A plain file
     * named `app.asar` would be a fixture no real run ever sees.
     */
    async function place(relative: string): Promise<string> {
        const full = path.join(root, relative);
        await fs.mkdir(full, { recursive: true });
        await fs.writeFile(path.join(full, "pack.json"), '{"schemaVersion":2}');
        return full;
    }

    it("takes a desktop output folder", async () => {
        const asar = await place("win-unpacked/resources/app.asar");
        expect(await resolvePayloadLocation(path.join(root, "win-unpacked"))).toBe(asar);
    });

    /**
     * The contract is that what comes back reaches the payload, not that it spells
     * the path a particular way: `Contents/Resources` is capitalised on macOS and
     * answers to either spelling on a case-insensitive disk.
     */
    const reaches = async (answer: string, expected: string) => {
        expect((await fs.readFile(path.join(answer, "pack.json"))).toString())
            .toBe((await fs.readFile(path.join(expected, "pack.json"))).toString());
    };

    it("takes a macOS output folder without being told the product's name", async () => {
        const asar = await place("mac-arm64/Some Game.app/Contents/Resources/app.asar");
        await reaches(await resolvePayloadLocation(path.join(root, "mac-arm64")), asar);
    });

    it("takes an application bundle, and the archive itself", async () => {
        const asar = await place("Some Game.app/Contents/Resources/app.asar");
        await reaches(await resolvePayloadLocation(path.join(root, "Some Game.app")), asar);
        expect(await resolvePayloadLocation(asar)).toBe(asar);
    });

    it("takes a compiled app directory", async () => {
        await place("staging/app");
        expect(await resolvePayloadLocation(path.join(root, "staging", "app"))).toBe(path.join(root, "staging", "app"));
    });

    it("says what it looked for when the folder is not a build", async () => {
        await fs.mkdir(path.join(root, "elsewhere"), { recursive: true });
        await expect(resolvePayloadLocation(path.join(root, "elsewhere")))
            .rejects.toThrow(/does not look like a build/);
    });
});

/**
 * Reading a build leaves nothing of it held.
 *
 * The next thing an author does with a build that was read is build into the same folder again,
 * which deletes everything in it first. On Windows a file a process has loaded as a module cannot be
 * deleted, so a reader loaded from the folder would fail that build until Studio exited - and the
 * deletes below are that check on Windows.
 */
describe("what reading a build holds", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-payload-held-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    /** A sealed app dir whose store was written with a reader elsewhere, so the test loads nothing from it. */
    async function writeSealedApp(name: string): Promise<string> {
        const material = createProjectToken();
        const writerDir = path.join(root, `${name}-writer`);
        await fs.mkdir(writerDir, { recursive: true });
        await fs.copyFile(archiveReaderPath(), path.join(writerDir, ARCHIVE_READER_FILENAME));
        const writer = await createAssetArchive(
            path.join(writerDir, ASSET_ARCHIVE_FILENAME),
            path.join(writerDir, ARCHIVE_READER_FILENAME),
            { projectMaterial: material, titleId: TITLE },
        );
        await writer.add("pack", Buffer.from(JSON.stringify(fixturePack({ "asset-1": "assets/asset-1" }))));
        await writer.add("assets/asset-1", Buffer.from("one"));
        await writer.finalize();
        const appDir = path.join(root, name);
        await fs.cp(writerDir, appDir, { recursive: true });
        return appDir;
    }

    it.skipIf(!privateBindings)("loads a sealed payload's reader from Studio's own copy, so the app dir can be compiled into again", async () => {
        const appDir = await writeSealedApp("sealed");
        for (let read = 0; read < 2; read++) {
            // Twice, as the dialog reopened or the next export does: the same copy serves both.
            const payload = await openPayload(appDir);
            try {
                expect((await payload.read("assets/asset-1")).toString()).toBe("one");
            } finally {
                await payload.close();
            }
        }
        await fs.rm(appDir, { recursive: true });
    });

    it.skipIf(!privateBindings)("summarizes a build: the pack always, the digests only when asked", async () => {
        const appDir = await writeSealedApp("summary");
        const brief = await summarizePayload(appDir, { digests: false });
        expect(brief.pack.assets?.items["asset-1"]?.relativePath).toBe("assets/asset-1");
        expect(brief.digests).toBeUndefined();

        const full = await summarizePayload(appDir, { digests: true });
        const payload = await openPayload(appDir);
        try {
            expect(new Map(full.digests)).toEqual(await digestPayload(payload));
        } finally {
            await payload.close();
        }
        await fs.rm(appDir, { recursive: true });
    });

    /**
     * Studio's main process never looks inside a packaged build: one look through Electron's patch
     * keeps the archive open until Studio exits. It is refused before anything is read, and a
     * compiled app directory - all the main process reads - still opens.
     */
    it("refuses a packaged build in Studio's main process, and still opens an app dir there", async () => {
        const resources = path.join(root, "win-unpacked", "resources");
        await fs.mkdir(resources, { recursive: true });
        await fs.writeFile(path.join(resources, "app.asar"), "an archive, as far as the check is concerned");
        const appDir = path.join(root, "staging", "app");
        await fs.mkdir(appDir, { recursive: true });
        await fs.writeFile(path.join(appDir, "pack.json"), JSON.stringify(fixturePack({})));

        const processWithType = process as { type?: string };
        const previous = processWithType.type;
        processWithType.type = "browser";
        try {
            await expect(openPayload(path.join(root, "win-unpacked"))).rejects.toThrow(/readBuildPayloadInWorker/);
            const payload = await openPayload(appDir);
            expect(payload.names).toEqual(["pack"]);
            await payload.close();
        } finally {
            processWithType.type = previous;
        }
    });
});

describe("the reader copy", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-reader-copies-"));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    });

    it("is one file per reader, named by its bytes", async () => {
        const first = await payloadReaderCopy(Buffer.from("reader one"), root);
        expect(path.dirname(path.dirname(first))).toBe(root);
        expect(path.basename(first)).toBe(ARCHIVE_READER_FILENAME);
        expect((await fs.readFile(first)).toString()).toBe("reader one");
        expect(await payloadReaderCopy(Buffer.from("reader one"), root)).toBe(first);
        const second = await payloadReaderCopy(Buffer.from("reader two"), root);
        expect(second).not.toBe(first);
        expect(await fs.readdir(path.dirname(first))).toEqual([ARCHIVE_READER_FILENAME]);
    });

    it("sweeps copies nobody has used for an hour, and keeps the rest", async () => {
        const stale = path.join(root, "0".repeat(32));
        const recent = path.join(root, "1".repeat(32));
        for (const dir of [stale, recent]) {
            await fs.mkdir(dir, { recursive: true });
            await fs.writeFile(path.join(dir, ARCHIVE_READER_FILENAME), "an older reader");
        }
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
        await fs.utimes(path.join(stale, ARCHIVE_READER_FILENAME), twoHoursAgo, twoHoursAgo);

        await payloadReaderCopy(Buffer.from(`a reader first met at ${Date.now()}`), root);
        await expect(fs.access(stale)).rejects.toMatchObject({ code: "ENOENT" });
        await expect(fs.access(path.join(recent, ARCHIVE_READER_FILENAME))).resolves.toBeUndefined();
    });
});

describe("where a patch is written", () => {
    const j = (...parts: string[]) => parts.join("/");
    const dirname = (p: string) => p.split("/").slice(0, -1).join("/");
    const basename = (p: string) => p.split("/").slice(-1)[0];

    it("puts the file inside the folder that gets delivered", () => {
        expect(resolvePatchDeliveryPath("/out/ep2.assetpatch", j, dirname, basename))
            .toBe("/out/patch/ep2.assetpatch");
    });

    it("does not nest one inside another", () => {
        expect(resolvePatchDeliveryPath("/out/patch/ep2.assetpatch", j, dirname, basename))
            .toBe("/out/patch/ep2.assetpatch");
    });
});
