import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import fsSync from "fs";
import { createRequire } from "module";
import os from "os";
import path from "path";
import { archiveReaderPathFor, privateBindingsAvailable } from "@narraleaf/bindings";
import { GAME_BUILD_ARCHS_BY_PLATFORM } from "@shared/types/gameBuild";
import {
    codecArchiveDir,
    codecPlacementsFor,
    codecTargetFor,
    hostCodecTarget,
    placeCodecBinary,
    UNIVERSAL_CODEC_SLICES,
    UNIVERSAL_CODEC_TARGET,
    writeSupportBinary,
} from "./codecBinary";

const require_ = createRequire(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const privateBindings = privateBindingsAvailable();

describe("codecTargetFor", () => {
    it("translates every desktop target a build can ask for", () => {
        expect(codecTargetFor("windows-x64")).toBe("win32-x64");
        expect(codecTargetFor("windows-arm64")).toBe("win32-arm64");
        expect(codecTargetFor("macos-x64")).toBe("darwin-x64");
        expect(codecTargetFor("macos-arm64")).toBe("darwin-arm64");
        expect(codecTargetFor("linux-x64")).toBe("linux-x64");
        expect(codecTargetFor("linux-arm64")).toBe("linux-arm64");
    });

    it("answers the universal target with the one image that serves both slices", () => {
        expect(codecTargetFor("macos-universal")).toBe(UNIVERSAL_CODEC_TARGET);
    });

    // The point of a table: a key it does not know is answered with null and the
    // caller fails by name, rather than a plausible directory that holds nothing.
    it("does not invent a name for a target it has no image for", () => {
        expect(codecTargetFor("android-arm64")).toBeNull();
        expect(codecTargetFor("windows-universal")).toBeNull();
        expect(codecTargetFor("windows")).toBeNull();
        expect(codecTargetFor("")).toBeNull();
    });

    it("names this machine the way the package names its directories", () => {
        expect(hostCodecTarget()).toBe(`${process.platform}-${process.arch}`);
    });

    /*
     * Driven off the list the build dialog offers rather than a list written
     * here, because the two drifting apart is the failure: the codec package
     * shipped four images while Studio offered six desktop targets, and a
     * protected build for either arm64 desktop had nothing to ship. Nothing said
     * so - the compiler asked for the host's image and got it.
     */
    it.skipIf(!privateBindings)("has a real image for every desktop target a build can be asked for", async () => {
        for (const [platform, archs] of Object.entries(GAME_BUILD_ARCHS_BY_PLATFORM)) {
            for (const arch of archs) {
                const key = `${platform}-${arch}`;
                const target = codecTargetFor(key);
                expect(target, `no codec target for ${key}`).not.toBeNull();
                if (target === UNIVERSAL_CODEC_TARGET) {
                    for (const slice of UNIVERSAL_CODEC_SLICES) {
                        await expect(fs.access(archiveReaderPathFor(slice))).resolves.toBeUndefined();
                    }
                } else {
                    await expect(fs.access(archiveReaderPathFor(target as string))).resolves.toBeUndefined();
                }
            }
        }
    });
});

describe("codecPlacementsFor", () => {
    it("gives each target one copy, made of one image", () => {
        expect(codecPlacementsFor(["windows-x64", "linux-arm64"], key => `/out/${key}/bindings.node`)).toEqual([
            { platformKey: "windows-x64", destination: "/out/windows-x64/bindings.node", slices: ["win32-x64"] },
            { platformKey: "linux-arm64", destination: "/out/linux-arm64/bindings.node", slices: ["linux-arm64"] },
        ]);
    });

    // The reason placements exist at all: compiling happens per image, and a
    // universal package is one copy made of two.
    it("gives a universal package one copy made of two images", () => {
        const [placement] = codecPlacementsFor(["macos-universal"], () => "/out/bindings.node");
        expect(placement.slices).toEqual([...UNIVERSAL_CODEC_SLICES]);
    });

    it("refuses by name rather than inventing a directory", () => {
        expect(() => codecPlacementsFor(["android-arm64"], () => "/out")).toThrow(/android-arm64/);
    });
});

describe("placeCodecBinary", () => {
    it.skipIf(!privateBindings)("assembles a universal copy from the images produced for it", async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codec-place-"));
        try {
            const images: Record<string, string> = {};
            for (const slice of UNIVERSAL_CODEC_SLICES) {
                images[slice] = path.join(dir, slice);
                await fs.copyFile(archiveReaderPathFor(slice), images[slice]);
            }
            const destination = path.join(dir, "shipped", "bindings.node");
            await placeCodecBinary(
                { platformKey: "macos-universal", destination, slices: [...UNIVERSAL_CODEC_SLICES] },
                images,
            );
            const image = await fs.readFile(destination);
            expect(image.readUInt32BE(0)).toBe(0xcafebabe);
            expect(image.readUInt32BE(4)).toBe(2);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    /*
     * A protected build compiles each image for the title, so an image is only
     * as right as the compiler was asked to make it. One for the wrong Mac packs,
     * merges and signs without complaint and then fails on one kind of Mac only;
     * the placement is the last point that can still say which image it was.
     */
    it.skipIf(!privateBindings)("refuses a macOS image built for the other Mac, alone or as half of a universal copy", async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codec-arch-"));
        try {
            const swapped = {
                "darwin-x64": archiveReaderPathFor("darwin-arm64"),
                "darwin-arm64": archiveReaderPathFor("darwin-x64"),
            };
            const universal = path.join(dir, "universal", "bindings.node");
            await expect(placeCodecBinary(
                { platformKey: "macos-universal", destination: universal, slices: [...UNIVERSAL_CODEC_SLICES] },
                swapped,
            )).rejects.toThrow("the darwin-x64 codec image should be an x64 image, but it is built for arm64");

            const intel = path.join(dir, "intel", "bindings.node");
            await expect(placeCodecBinary(
                { platformKey: "macos-x64", destination: intel, slices: ["darwin-x64"] },
                swapped,
            )).rejects.toThrow(/darwin-x64 codec image should be an x64 image/);

            // Refused before anything was written, directories included.
            await expect(fs.access(path.dirname(universal))).rejects.toThrow();
            await expect(fs.access(path.dirname(intel))).rejects.toThrow();
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    it.skipIf(!privateBindings)("places a macOS image that is the architecture it is named for", async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codec-arch-"));
        try {
            const destination = path.join(dir, "bindings.node");
            await placeCodecBinary(
                { platformKey: "macos-arm64", destination, slices: ["darwin-arm64"] },
                { "darwin-arm64": archiveReaderPathFor("darwin-arm64") },
            );
            expect((await fs.readFile(destination)).equals(await fs.readFile(archiveReaderPathFor("darwin-arm64"))))
                .toBe(true);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    // The failure this replaces would have been a package shipping whatever
    // happened to be at that path, which is how the original defect looked.
    it("refuses when an image it needs was not produced", async () => {
        await expect(placeCodecBinary(
            { platformKey: "windows-x64", destination: "/out/bindings.node", slices: ["win32-x64"] },
            {},
        )).rejects.toThrow(/win32-x64/);
    });
});

describe("writeSupportBinary", () => {
    it.skipIf(!privateBindings)("copies the image for a target that has one", async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codec-"));
        try {
            const destination = path.join(dir, "bindings.node");
            await writeSupportBinary("linux-x64", destination);
            const written = await fs.readFile(destination);
            const source = await fs.readFile(archiveReaderPathFor("linux-x64"));
            expect(written.equals(source)).toBe(true);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    /*
     * The universal image, checked as a container rather than by loading it -
     * only a macOS machine could load it, and this has to hold everywhere the
     * build runs. Each slice going in unchanged is the property that matters:
     * a Mach-O signature covers its own slice, and the arm64 one is ad-hoc
     * signed at build time.
     */
    it.skipIf(!privateBindings)("assembles a fat image whose slices are the thin ones, byte for byte", async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codec-fat-"));
        try {
            const destination = path.join(dir, "bindings.node");
            await writeSupportBinary(UNIVERSAL_CODEC_TARGET, destination);
            const image = await fs.readFile(destination);

            expect(image.readUInt32BE(0)).toBe(0xcafebabe);
            expect(image.readUInt32BE(4)).toBe(UNIVERSAL_CODEC_SLICES.length);

            for (const [index, slice] of UNIVERSAL_CODEC_SLICES.entries()) {
                const thin = await fs.readFile(archiveReaderPathFor(slice));
                const at = 8 + 20 * index;
                const cputype = image.readUInt32BE(at);
                const offset = image.readUInt32BE(at + 8);
                const size = image.readUInt32BE(at + 12);
                const align = image.readUInt32BE(at + 16);

                expect(cputype).toBe(thin.readUInt32LE(4));
                expect(size).toBe(thin.length);
                expect(offset % (1 << align)).toBe(0);
                expect(image.subarray(offset, offset + size).equals(thin)).toBe(true);
            }

            // The two slices are for different machines, which is the whole point.
            expect(image.readUInt32BE(8)).not.toBe(image.readUInt32BE(28));
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });
});

/*
 * The archive a codec build links against, and the two things that have to be
 * true for a *packaged* Studio to find it. Both are invisible to every other
 * check: tsc and the rest of this suite read the module out of the maintainer
 * install, where nothing has been dropped and no path names an archive.
 *
 * This is the failure they let through, on a shipped 0.8.0:
 *
 *   [Build] build failed: Error: no precompiled archive for win32-x64
 *
 * on the first protected build an author asked a packaged Studio for.
 */
describe.skipIf(!privateBindings)("the archive a codec build links against", () => {
    const desktopTargets = ["win32-x64", "win32-arm64", "darwin-x64", "darwin-arm64", "linux-x64", "linux-arm64"];

    it("is where codecArchiveDir says, for every desktop target a build can produce", async () => {
        for (const target of desktopTargets) {
            const archive = path.join(codecArchiveDir(), target, "core.a");
            await expect(fs.access(archive), archive).resolves.toBeUndefined();
        }
    });

    it("is staged under resources/private-bindings for electron-builder", async () => {
        const { stagePrivateBindings } = require_(path.join(REPO_ROOT, "project", "app", "pack-electron.js")) as {
            stagePrivateBindings(rootDir: string): void;
        };
        const root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-pack-private-"));
        try {
            stagePrivateBindings(root);
            for (const target of desktopTargets) {
                const archive = path.join(root, "resources", "private-bindings", "prebuilds", target, "core.a");
                await expect(fs.access(archive), archive).resolves.toBeUndefined();
            }

            // extraResources copies the staged tree verbatim, unlike the node_modules walker below.
            const config = fsSync.readFileSync(path.join(REPO_ROOT, "electron-builder.yml"), "utf8").replaceAll("\r\n", "\n");
            expect(config).toMatch(/^extraResources:\n\s+- from: \.\/resources\n\s+to: resources\n\s+filter:\n\s+- ['"]?\*\*\/\*['"]?\n/m);
            expect(config).not.toMatch(/^[ \t]*-[ \t]*['"]?!.*private-bindings/m);
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    });

    /*
     * The private package is staged outside node_modules now, but electron-builder still drops
     * every `*.a` under node_modules (`excludedExts` in app-builder-lib) for any copy it collects
     * from there. No `files` pattern can put those back, so the hook remains the guard for that
     * layout, and this asserts the config still pulls it and that it answers for the archives.
     */
    it("is also kept by the node_modules packaging hook electron-builder.yml names", () => {
        const config = fsSync.readFileSync(path.join(REPO_ROOT, "electron-builder.yml"), "utf8");
        const named = /^onNodeModuleFile:\s*(\S+)\s*$/m.exec(config);
        expect(named, "electron-builder.yml must name an onNodeModuleFile hook").not.toBeNull();

        const { onNodeModuleFile } = require_(path.resolve(REPO_ROOT, named![1])) as {
            onNodeModuleFile?: (file: string) => boolean;
        };
        expect(typeof onNodeModuleFile, "the hook must export onNodeModuleFile").toBe("function");

        for (const target of desktopTargets) {
            const archive = path.join(REPO_ROOT, "node_modules", "@narraleaf", "bindings", "prebuilds", target, "core.a");
            expect(onNodeModuleFile!(archive), archive).toBe(true);
        }
        // And only those: the defaults it overrides are worth keeping everywhere else.
        expect(onNodeModuleFile!(path.join(REPO_ROOT, "node_modules", "koffi", "build", "x.a"))).toBe(false);
    });
});
