import fs from "fs/promises";
import os from "os";
import path from "path";
import msgpack from "msgpack-lite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    PROJECT_PACKAGE_BODY_OFFSET,
    PROJECT_PACKAGE_FORMAT,
    PROJECT_PACKAGE_FORMAT_VERSION,
    PROJECT_PACKAGE_LEGACY_VERSION,
    decodeProjectPackageIndex,
    readProjectPackageVersion,
} from "@shared/utils/projectPackage";
import { ProjectPackageExportErrorCode, ProjectPackageImportErrorCode } from "@shared/types/projectPackage";
import { unpatchedFs as nodeFs } from "../../../utils/unpatchedFs";
import { classifyPackFailure, classifyUnpackFailure, readProjectPackageInto, writeProjectPackage } from "./projectPackageFile";

const roots: string[] = [];

async function scratch(name: string): Promise<string> {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), `nlspkg-${name}-`));
    roots.push(root);
    return root;
}

afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })));
});

async function write(root: string, relativePath: string, data: string | Uint8Array): Promise<void> {
    const target = path.join(root, ...relativePath.split("/"));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
}

/** A project with one of everything the writer has to get right. */
async function sampleProject(): Promise<string> {
    const root = await scratch("project");
    await write(root, "Demo.nlproj", "config");
    await write(root, "editor/ui/uidoc.json", "{}");
    await write(root, "assets/content/big.bin", new Uint8Array(512 * 1024).fill(0xa7));
    await write(root, "assets/content/empty.bin", new Uint8Array(0));
    await fs.mkdir(path.join(root, "assets", "unused"), { recursive: true });
    // Left out by the walk, and the counts have to say so.
    await write(root, "dist/win-unpacked/resources/app.asar", "a build");
    await write(root, ".nlstudio/cache/state.json", "{}");
    return root;
}

async function exportSample(): Promise<{ projectRoot: string; packagePath: string; result: Awaited<ReturnType<typeof writeProjectPackage>> }> {
    const projectRoot = await sampleProject();
    const packagePath = path.join(await scratch("out"), "Demo.nlspkg");
    const result = await writeProjectPackage({
        projectRoot,
        packagePath,
        projectName: "Demo",
        projectIdentifier: "com.example.demo",
        createdAt: "2026-01-01T00:00:00.000Z",
    });
    return { projectRoot, packagePath, result };
}

async function listFiles(root: string): Promise<string[]> {
    const found: string[] = [];
    async function walk(dir: string): Promise<void> {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
            const absolute = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                await walk(absolute);
                continue;
            }
            found.push(path.relative(root, absolute).split(path.sep).join("/"));
        }
    }
    await walk(root);
    return found.sort();
}

describe("writing a project package", () => {
    it("carries the project's files and leaves out its caches and builds", async () => {
        const { result, packagePath } = await exportSample();

        expect(result.fileCount).toBe(4);
        expect(result.skippedCount).toBe(2);
        expect((await fs.stat(packagePath)).size).toBe(result.byteLength);
        expect(readProjectPackageVersion(await fs.readFile(packagePath))).toBe(PROJECT_PACKAGE_FORMAT_VERSION);
    });

    /**
     * The property the whole format exists for: a file's bytes sit in the package verbatim, at an
     * offset the index gives, so neither writing nor reading one has to hold the project in memory.
     */
    it("stores each file verbatim at the offset its index gives", async () => {
        const { projectRoot, packagePath } = await exportSample();
        const bytes = await fs.readFile(packagePath);

        const indexLength = bytes.readUInt32LE(bytes.length - 4);
        const indexAt = bytes.length - 4 - indexLength;
        const index = decodeProjectPackageIndex(
            bytes.subarray(indexAt, bytes.length - 4),
            indexAt - PROJECT_PACKAGE_BODY_OFFSET,
        );

        expect(index.projectIdentifier).toBe("com.example.demo");
        expect(index.directories).toContain("assets/unused");
        // The order the walk settled on, which is the order the offsets follow.
        expect(index.files.map(entry => entry.path)).toEqual([
            "assets/content/big.bin",
            "assets/content/empty.bin",
            "Demo.nlproj",
            "editor/ui/uidoc.json",
        ]);

        let offset = PROJECT_PACKAGE_BODY_OFFSET;
        for (const entry of index.files) {
            const onDisk = await fs.readFile(path.join(projectRoot, ...entry.path.split("/")));
            expect(entry.size).toBe(onDisk.length);
            expect(bytes.subarray(offset, offset + entry.size).equals(onDisk)).toBe(true);
            offset += entry.size;
        }
        expect(offset).toBe(indexAt);
    });

    it("never overwrites a package that is already there", async () => {
        const { packagePath } = await exportSample();
        const before = await fs.readFile(packagePath);
        const projectRoot = await sampleProject();

        await expect(writeProjectPackage({
            projectRoot,
            packagePath,
            projectName: "Demo",
            createdAt: "2026-01-01T00:00:00.000Z",
        })).rejects.toThrow();

        // The refusal must not take the earlier export with it - the cleanup only removes a file
        // this call created.
        expect((await fs.readFile(packagePath)).equals(before)).toBe(true);
    });

    // A file the walk found and the copy cannot open. POSIX only: Windows has no mode bit that
    // stops the owning process from reading its own file.
    it.skipIf(process.platform === "win32")("leaves nothing behind when a file cannot be read", async () => {
        const projectRoot = await sampleProject();
        const packagePath = path.join(await scratch("out"), "Demo.nlspkg");
        await fs.chmod(path.join(projectRoot, "editor", "ui", "uidoc.json"), 0o000);

        await expect(writeProjectPackage({
            projectRoot,
            packagePath,
            projectName: "Demo",
            createdAt: "2026-01-01T00:00:00.000Z",
        })).rejects.toThrow("editor/ui/uidoc.json");

        await expect(fs.stat(packagePath)).rejects.toThrow();
    });

    it.skipIf(process.platform === "win32")("closes pending output writes before rejecting an unreadable source", async () => {
        const projectRoot = await scratch("unreadable");
        const sourcePath = path.join(projectRoot, "unreadable.txt");
        await fs.writeFile(sourcePath, "content");
        await fs.chmod(sourcePath, 0o000);
        const packagePath = path.join(await scratch("out"), "Demo.nlspkg");
        const createStream = nodeFs.createWriteStream.bind(nodeFs);
        let output: ReturnType<typeof createStream> | undefined;
        const errors: unknown[] = [];
        const streams = vi.spyOn(nodeFs, "createWriteStream").mockImplementation((...args) => {
            output = createStream(...args);
            output.on("error", error => errors.push(error));
            return output;
        });
        const write = nodeFs.write;
        const writes = vi.spyOn(nodeFs, "write").mockImplementation((...args: unknown[]) => {
            const callback = args.pop() as (...values: unknown[]) => void;
            Reflect.apply(write, nodeFs, [...args, (...values: unknown[]) => {
                setTimeout(() => callback(...values), 30);
            }]);
        });
        try {
            await expect(writeProjectPackage({
                projectRoot,
                packagePath,
                projectName: "Demo",
                createdAt: "2026-01-01T00:00:00.000Z",
            })).rejects.toThrow("unreadable.txt");
            expect(output?.closed).toBe(true);
            await expect(fs.stat(packagePath)).rejects.toThrow();
            const errorCount = errors.length;
            await new Promise(resolve => setTimeout(resolve, 60));
            expect(errors).toHaveLength(errorCount);
            await fs.chmod(sourcePath, 0o600);
            const retried = await writeProjectPackage({
                projectRoot,
                packagePath,
                projectName: "Demo",
                createdAt: "2026-01-01T00:00:00.000Z",
            });
            expect(retried.fileCount).toBe(1);
            expect(output?.closed).toBe(true);
        } finally {
            if (output && !output.closed) {
                await new Promise<void>(resolve => output!.once("close", resolve));
            }
            writes.mockRestore();
            streams.mockRestore();
            await fs.chmod(sourcePath, 0o600);
        }
    });
});

describe("reading a project package", () => {
    it("puts the project back the way it was", async () => {
        const { projectRoot, packagePath } = await exportSample();
        const target = await scratch("import");

        const result = await readProjectPackageInto(packagePath, target);

        expect(result.projectName).toBe("Demo");
        expect(result.fileCount).toBe(4);
        expect(await listFiles(target)).toEqual([
            "Demo.nlproj",
            "assets/content/big.bin",
            "assets/content/empty.bin",
            "editor/ui/uidoc.json",
        ]);
        for (const relativePath of await listFiles(target)) {
            const expected = await fs.readFile(path.join(projectRoot, ...relativePath.split("/")));
            const actual = await fs.readFile(path.join(target, ...relativePath.split("/")));
            expect(actual.equals(expected)).toBe(true);
        }
        // An empty folder is part of a project's shape, so it comes back empty rather than missing.
        expect((await fs.stat(path.join(target, "assets", "unused"))).isDirectory()).toBe(true);
    });

    it("refuses a folder that already holds something", async () => {
        const { packagePath } = await exportSample();
        const target = await scratch("import");
        await fs.writeFile(path.join(target, "in-the-way.txt"), "x");

        await expect(readProjectPackageInto(packagePath, target)).rejects.toThrow("must be empty");
    });

    it("refuses a truncated package instead of reading past its end", async () => {
        const { packagePath } = await exportSample();
        const bytes = await fs.readFile(packagePath);
        const cut = path.join(await scratch("cut"), "Demo.nlspkg");
        await fs.writeFile(cut, bytes.subarray(0, bytes.length - 64));

        await expect(readProjectPackageInto(cut, await scratch("import"))).rejects.toThrow();
    });

    it("refuses a file that is not a package", async () => {
        const notAPackage = path.join(await scratch("junk"), "notes.txt");
        await fs.writeFile(notAPackage, "hello");

        await expect(readProjectPackageInto(notAPackage, await scratch("import")))
            .rejects.toThrow("not a NarraLeaf Studio project package");
    });

    /**
     * A package is an archive, and an archive can carry a path that points outside the folder it is
     * being unpacked into. Studio never writes one, so this is written by hand.
     */
    it("refuses an entry whose path escapes the import folder", async () => {
        const hostile = path.join(await scratch("hostile"), "Demo.nlspkg");
        const body = Buffer.from("owned");
        const index = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_FORMAT_VERSION,
            createdAt: "",
            projectName: "Hostile",
            directories: [],
            files: [{ path: "../escaped.txt", size: body.length }],
        });
        const trailer = Buffer.alloc(4);
        trailer.writeUInt32LE(index.length, 0);
        await fs.writeFile(hostile, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_FORMAT_VERSION]),
            body,
            Buffer.from(index),
            trailer,
        ]));

        await expect(readProjectPackageInto(hostile, await scratch("import"))).rejects.toThrow("unsafe segments");
    });

    /*
     * What an export leaves out, an import leaves out. A package Studio wrote never holds these
     * paths, so the two can only disagree about a package that was made some other way - and what
     * sits under them is Studio's own account of a project on one machine, which it reads back
     * without asking who wrote it.
     */
    it("leaves out the paths an export never carries, and says how many", async () => {
        const made = path.join(await scratch("made"), "Demo.nlspkg");
        const files = [
            { path: "Demo.nlproj", data: "config" },
            { path: "assets/content/one.bin", data: "one" },
            { path: ".nlstudio/build/app/pack.json", data: "{}" },
            { path: ".nlstudio/preview/userData/patch/a.assetpatch", data: "layer" },
            { path: ".NLStudio/session.lock", data: "lock" },
            { path: ".git/config", data: "[core]" },
            { path: ".git/hooks/post-checkout", data: "#!/bin/sh" },
            { path: ".lore/store", data: "store" },
            { path: "dist/win-unpacked/resources/app/bindings.node", data: "binary" },
            { path: "scripts/node_modules/left-pad/index.js", data: "module.exports = 1" },
            { path: "editor/cache/thumbs.bin", data: "cache" },
            { path: "nested/Other.nlspkg", data: "package" },
        ];
        const body = Buffer.concat(files.map(file => Buffer.from(file.data)));
        const index = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_FORMAT_VERSION,
            createdAt: "",
            projectName: "Demo",
            directories: ["assets/unused", ".nlstudio/build", ".git/hooks", "dist"],
            files: files.map(file => ({ path: file.path, size: Buffer.byteLength(file.data) })),
        });
        const trailer = Buffer.alloc(4);
        trailer.writeUInt32LE(index.length, 0);
        await fs.writeFile(made, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_FORMAT_VERSION]),
            body,
            Buffer.from(index),
            trailer,
        ]));

        const target = await scratch("import");
        const result = await readProjectPackageInto(made, target);

        expect(await listFiles(target)).toEqual(["Demo.nlproj", "assets/content/one.bin"]);
        // The second file sits after ten that were skipped: its bytes are still its own.
        expect(await fs.readFile(path.join(target, "assets", "content", "one.bin"), "utf-8")).toBe("one");
        expect(result.fileCount).toBe(2);
        expect(result.leftOutCount).toBe(10);
        // Not as empty folders either: the directory is Studio's to create.
        expect((await fs.readdir(target)).sort()).toEqual(["Demo.nlproj", "assets"]);
        expect((await fs.stat(path.join(target, "assets", "unused"))).isDirectory()).toBe(true);
    });

    it("leaves the same paths out of a version 1 package", async () => {
        const legacy = path.join(await scratch("legacy"), "Old.nlspkg");
        const body = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_LEGACY_VERSION,
            createdAt: "2026-01-01T00:00:00.000Z",
            projectName: "Old",
            directories: ["assets", ".nlstudio/build"],
            files: [
                { path: "Old.nlproj", data: Buffer.from("config") },
                { path: ".nlstudio/build/app/bindings.node", data: Buffer.from("binary") },
                { path: "dist/app.asar", data: Buffer.from("a build") },
            ],
        });
        await fs.writeFile(legacy, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_LEGACY_VERSION]),
            Buffer.from(body),
        ]));

        const target = await scratch("import");
        const result = await readProjectPackageInto(legacy, target);

        expect(await listFiles(target)).toEqual(["Old.nlproj"]);
        expect((await fs.readdir(target)).sort()).toEqual(["Old.nlproj", "assets"]);
        expect(result.fileCount).toBe(1);
        expect(result.leftOutCount).toBe(2);
    });

    it("still unpacks a version 1 package", async () => {
        const legacy = path.join(await scratch("legacy"), "Old.nlspkg");
        const body = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_LEGACY_VERSION,
            createdAt: "2026-01-01T00:00:00.000Z",
            projectName: "Old",
            directories: ["assets"],
            files: [
                { path: "Old.nlproj", data: Buffer.from("config") },
                { path: "assets/one.bin", data: Buffer.from([1, 2, 3]) },
            ],
        });
        await fs.writeFile(legacy, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_LEGACY_VERSION]),
            Buffer.from(body),
        ]));

        const target = await scratch("import");
        const result = await readProjectPackageInto(legacy, target);

        expect(result.projectName).toBe("Old");
        expect(result.fileCount).toBe(2);
        expect(await listFiles(target)).toEqual(["Old.nlproj", "assets/one.bin"]);
        expect(await fs.readFile(path.join(target, "Old.nlproj"), "utf-8")).toBe("config");
    });
});

/**
 * The code each unpack failure carries is what the wizard words it from; the message is the log's
 * and names paths. So every failure an author can act on has to arrive with one, and the right one.
 */
describe("the code an unpack failure carries", () => {
    async function codeOf(promise: Promise<unknown>): Promise<unknown> {
        try {
            await promise;
        } catch (error) {
            return (error as { code?: unknown }).code;
        }
        throw new Error("expected the unpack to fail");
    }

    it("codes a folder that already holds something", async () => {
        const { packagePath } = await exportSample();
        const target = await scratch("import");
        await fs.writeFile(path.join(target, "in-the-way.txt"), "x");

        expect(await codeOf(readProjectPackageInto(packagePath, target))).toBe(ProjectPackageImportErrorCode.FolderNotEmpty);
    });

    it("codes a truncated package, and one whose entry escapes the folder, as damaged", async () => {
        const { packagePath } = await exportSample();
        const bytes = await fs.readFile(packagePath);
        const cut = path.join(await scratch("cut"), "Demo.nlspkg");
        await fs.writeFile(cut, bytes.subarray(0, bytes.length - 64));
        expect(await codeOf(readProjectPackageInto(cut, await scratch("import")))).toBe(ProjectPackageImportErrorCode.Damaged);

        const hostile = path.join(await scratch("hostile"), "Demo.nlspkg");
        const body = Buffer.from("owned");
        const index = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_FORMAT_VERSION,
            createdAt: "",
            projectName: "Hostile",
            directories: [],
            files: [{ path: "../escaped.txt", size: body.length }],
        });
        const trailer = Buffer.alloc(4);
        trailer.writeUInt32LE(index.length, 0);
        await fs.writeFile(hostile, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_FORMAT_VERSION]),
            body,
            Buffer.from(index),
            trailer,
        ]));
        expect(await codeOf(readProjectPackageInto(hostile, await scratch("import")))).toBe(ProjectPackageImportErrorCode.Damaged);
    });

    it("tells a file that is not a package from a package made by a newer Studio", async () => {
        const junk = path.join(await scratch("junk"), "notes.txt");
        await fs.writeFile(junk, "hello there, not a package");
        expect(await codeOf(readProjectPackageInto(junk, await scratch("import")))).toBe(ProjectPackageImportErrorCode.NotAPackage);

        const newer = path.join(await scratch("newer"), "Future.nlspkg");
        await fs.writeFile(newer, Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_FORMAT_VERSION + 1, 1, 2, 3, 4]));
        expect(await codeOf(readProjectPackageInto(newer, await scratch("import")))).toBe(ProjectPackageImportErrorCode.NewerVersion);
    });

    it("codes a package that is no longer where it was picked", async () => {
        const gone = path.join(await scratch("gone"), "Demo.nlspkg");
        expect(await codeOf(readProjectPackageInto(gone, await scratch("import")))).toBe(ProjectPackageImportErrorCode.PackageMissing);
    });

    it("says which side a refused read or write was on, by the path the disk named", () => {
        const packagePath = path.resolve("pkg", "Demo.nlspkg");
        const denied = (on: string, code = "EACCES") => Object.assign(new Error(`${code}: ${on}`), { code, path: on });

        expect((classifyUnpackFailure(denied(packagePath), packagePath) as { code?: unknown }).code)
            .toBe(ProjectPackageImportErrorCode.PackageUnreadable);
        expect((classifyUnpackFailure(denied(path.resolve("folder", "a.png")), packagePath) as { code?: unknown }).code)
            .toBe(ProjectPackageImportErrorCode.FolderReadOnly);
        expect((classifyUnpackFailure(denied(path.resolve("folder", "a.png"), "ENOSPC"), packagePath) as { code?: unknown }).code)
            .toBe(ProjectPackageImportErrorCode.DiskFull);
        // A disk failure nobody can act on keeps its errno, which the wizard has no sentence for.
        expect((classifyUnpackFailure(denied(packagePath, "EIO"), packagePath) as { code?: unknown }).code).toBe("EIO");
    });
});

/** A version 2 package written by hand, entry by entry, so that it can say things Studio never writes. */
async function handMadePackage(entries: { path: string; data: string }[], directories: string[] = []): Promise<string> {
    const packagePath = path.join(await scratch("handmade"), "Handmade.nlspkg");
    const bodies = entries.map(entry => Buffer.from(entry.data));
    const index = msgpack.encode({
        format: PROJECT_PACKAGE_FORMAT,
        version: PROJECT_PACKAGE_FORMAT_VERSION,
        createdAt: "",
        projectName: "Handmade",
        directories,
        files: entries.map((entry, at) => ({ path: entry.path, size: bodies[at].length })),
    });
    const trailer = Buffer.alloc(4);
    trailer.writeUInt32LE(index.length, 0);
    await fs.writeFile(packagePath, Buffer.concat([
        Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_FORMAT_VERSION]),
        ...bodies,
        Buffer.from(index),
        trailer,
    ]));
    return packagePath;
}

/**
 * A package that holds together until its last entry, which names a file already written. It gets
 * part-way - folders made, files copied - before it fails, which is the case that used to leave a
 * half-unpacked folder behind.
 */
function failsPartWay(): Promise<string> {
    return handMadePackage([
        { path: "Demo.nlproj", data: "config" },
        { path: "assets/a.bin", data: "aaaa" },
        { path: "editor/ui/uidoc.json", data: "{}" },
        { path: "assets/a.bin", data: "again" },
    ], ["assets", "editor/ui", "empty"]);
}

async function exists(target: string): Promise<boolean> {
    return fs.stat(target).then(() => true, () => false);
}

describe("a failed unpack takes back what it wrote", () => {
    it("removes a folder the import created, and says the package does not hold together", async () => {
        const packagePath = await failsPartWay();
        const parent = await scratch("import");
        await fs.writeFile(path.join(parent, "neighbour.txt"), "mine");
        const target = path.join(parent, "Handmade");

        const error = await readProjectPackageInto(packagePath, target).then(() => null, (thrown: unknown) => thrown);

        expect((error as { code?: unknown }).code).toBe(ProjectPackageImportErrorCode.Damaged);
        expect(await exists(target)).toBe(false);
        // Only what the import made: the folder it was pointed into, and what else is there, stay.
        expect(await fs.readdir(parent)).toEqual(["neighbour.txt"]);
    });

    it("takes the parents it had to create along with the folder", async () => {
        const packagePath = await failsPartWay();
        const parent = await scratch("import");

        await expect(readProjectPackageInto(packagePath, path.join(parent, "new", "deeper", "Handmade"))).rejects.toThrow();

        expect(await fs.readdir(parent)).toEqual([]);
    });

    it("empties a folder that was already there without removing the folder itself", async () => {
        const packagePath = await failsPartWay();
        const target = await scratch("import");

        await expect(readProjectPackageInto(packagePath, target)).rejects.toThrow();

        expect(await exists(target)).toBe(true);
        expect(await fs.readdir(target)).toEqual([]);
    });

    it("leaves the folder usable, so the next attempt goes through", async () => {
        const target = path.join(await scratch("import"), "Demo");
        await expect(readProjectPackageInto(await failsPartWay(), target)).rejects.toThrow();

        const { packagePath } = await exportSample();
        const result = await readProjectPackageInto(packagePath, target);

        expect(result.fileCount).toBe(4);
        expect(await listFiles(target)).toContain("Demo.nlproj");
    });

    it("takes back a version 1 package that fails part-way too", async () => {
        const legacy = path.join(await scratch("legacy"), "Old.nlspkg");
        const body = msgpack.encode({
            format: PROJECT_PACKAGE_FORMAT,
            version: PROJECT_PACKAGE_LEGACY_VERSION,
            createdAt: "",
            projectName: "Old",
            directories: ["assets"],
            files: [
                { path: "Old.nlproj", data: Buffer.from("config") },
                { path: "assets/one.bin", data: Buffer.from([1, 2, 3]) },
                { path: "Old.nlproj/inside", data: Buffer.from([4]) },
            ],
        });
        await fs.writeFile(legacy, Buffer.concat([
            Buffer.from([0x4e, 0x4c, 0x53, 0x50, 0x4b, 0x47, 0x00, PROJECT_PACKAGE_LEGACY_VERSION]),
            Buffer.from(body),
        ]));
        const target = path.join(await scratch("import"), "Old");

        const error = await readProjectPackageInto(legacy, target).then(() => null, (thrown: unknown) => thrown);

        expect((error as { code?: unknown }).code).toBe(ProjectPackageImportErrorCode.Damaged);
        expect(await exists(target)).toBe(false);
    });

    it("touches nothing when the folder it was pointed at already held something", async () => {
        const { packagePath } = await exportSample();
        const target = await scratch("import");
        await fs.writeFile(path.join(target, "in-the-way.txt"), "x");

        await expect(readProjectPackageInto(packagePath, target)).rejects.toThrow("must be empty");

        expect(await fs.readdir(target)).toEqual(["in-the-way.txt"]);
    });

    /**
     * When the removal itself fails the folder keeps part of the import, and the next attempt will be
     * refused over it. The wizard learns that by looking at the folder; the log learns it from here.
     */
    it("keeps the reason and says in the log's sentence what could not be removed", async () => {
        const packagePath = await failsPartWay();
        const target = path.join(await scratch("import"), "Handmade");
        const rm = vi.spyOn(fs, "rm").mockRejectedValue(Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" }));

        try {
            const error = await readProjectPackageInto(packagePath, target).then(() => null, (thrown: unknown) => thrown);

            expect((error as { code?: unknown }).code).toBe(ProjectPackageImportErrorCode.Damaged);
            expect((error as Error).message).toMatch(/could not be removed: EBUSY/);
            expect(await exists(path.join(target, "Demo.nlproj"))).toBe(true);
            // The import made one folder, so there is one tree to remove, tried a bounded number of
            // times as a whole rather than at every level of it.
            expect(rm).toHaveBeenCalledTimes(3);
        } finally {
            rm.mockRestore();
        }
    });
});

describe("the code an export failure carries", () => {
    const projectRoot = path.resolve("projects", "Demo");
    const packagePath = path.resolve("exports", "Demo.nlspkg");
    const failure = (code: string, on?: string) => Object.assign(new Error(`${code}: ${on ?? "write"}`), { code, ...(on ? { path: on } : {}) });
    const codeOf = (error: Error, pkg: string | undefined = packagePath) =>
        (classifyPackFailure(error, projectRoot, pkg) as { code?: unknown }).code;

    it("says which side refused, by the path the disk named", () => {
        const projectFile = path.join(projectRoot, "editor", "ui", "uidoc.json");

        expect(codeOf(failure("EACCES", packagePath))).toBe(ProjectPackageExportErrorCode.FolderReadOnly);
        expect(codeOf(failure("EPERM", packagePath))).toBe(ProjectPackageExportErrorCode.FolderReadOnly);
        expect(codeOf(failure("ENOENT", packagePath))).toBe(ProjectPackageExportErrorCode.FolderMissing);
        expect(codeOf(failure("EACCES", projectFile))).toBe(ProjectPackageExportErrorCode.ProjectUnreadable);
        expect(codeOf(failure("EBUSY", projectFile))).toBe(ProjectPackageExportErrorCode.ProjectFileBusy);
        expect(codeOf(failure("ENOENT", projectFile))).toBe(ProjectPackageExportErrorCode.ProjectChanged);
        // Before the dialog there is no package yet; the project's own configuration is the project's.
        expect(codeOf(failure("EACCES", path.join(projectRoot, "Demo.nlproj")), undefined))
            .toBe(ProjectPackageExportErrorCode.ProjectUnreadable);
    });

    it("counts a write that names no path, and a package inside the project, as the folder's", () => {
        expect(codeOf(failure("ENOSPC"))).toBe(ProjectPackageExportErrorCode.DiskFull);
        const inside = path.join(projectRoot, "Demo.nlspkg");
        expect(codeOf(failure("EACCES", inside), inside)).toBe(ProjectPackageExportErrorCode.FolderReadOnly);
    });

    it("keeps an errno nobody can act on, and gives a failure that is not the disk's no code", () => {
        expect(codeOf(failure("EIO", packagePath))).toBe("EIO");
        expect(codeOf(new Error("Unexpected token in the project file"))).toBeUndefined();
    });

    it("codes an export into a folder that is no longer there", async () => {
        const projectRoot = await sampleProject();
        const gone = path.join(await scratch("out"), "removed", "Demo.nlspkg");

        const error = await writeProjectPackage({
            projectRoot,
            packagePath: gone,
            projectName: "Demo",
            createdAt: "2026-01-01T00:00:00.000Z",
        }).then(() => null, (thrown: unknown) => thrown);

        expect((error as { code?: unknown }).code).toBe(ProjectPackageExportErrorCode.FolderMissing);
    });
});
