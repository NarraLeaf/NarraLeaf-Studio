import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
    type AssetCompressionConfiguration,
} from "@shared/types/assetCompression";
import { splitAssetStorageId } from "@shared/utils/assetStorageId";
import { characterAvatarAssetId } from "@shared/utils/characterAvatar";
import { imageEncodeMemoryBudget, optimizeProjectImages } from "./optimizeAssetImages";
import type { WebImageCodec, WebImageEncodeRequest, WebImageEncodeResult } from "./webImageCodec";

const ASSET_A = "3f2a1c04-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const ASSET_B = "7c8d9e0f-1a2b-4c3d-8e5f-6a7b8c9d0e1f";

function be32(value: number): number[] {
    return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function chunkBytes(type: string, payload: number[] = []): number[] {
    return [...be32(payload.length), ...[...type].map(c => c.charCodeAt(0)), ...payload, 0, 0, 0, 0];
}

/** A PNG large enough that the "worth keeping" floor is a real test rather than noise. */
function pngBytes(padding = 40_000): Buffer {
    return Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        ...chunkBytes("IHDR", [...be32(64), ...be32(64), 8, 6, 0, 0, 0]),
        ...chunkBytes("IDAT", new Array(padding).fill(7)),
        ...chunkBytes("IEND"),
    ]);
}

function ascii(value: string): number[] {
    return [...value].map(character => character.charCodeAt(0));
}

/**
 * A PNG no transcode will touch: its ICC profile makes it colour-managed, which
 * the transcode plan skips. That is what makes it the interesting case here -
 * an image in this state ships exactly as the artist saved it, metadata and all.
 */
function colourManagedPngBytes(extraChunks: number[][] = []): Buffer {
    return Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        ...chunkBytes("IHDR", [...be32(64), ...be32(64), 8, 6, 0, 0, 0]),
        ...chunkBytes("iCCP", [...ascii("sRGB"), 0, 0, 1, 2, 3]),
        ...extraChunks.flat(),
        ...chunkBytes("IDAT", new Array(4_000).fill(7)),
        ...chunkBytes("IEND"),
    ]);
}
function jpegBytes(): Buffer {
    return Buffer.from([
        0xff, 0xd8,
        0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x40, 0x00, 0x40, 0x03,
        ...new Array(40_000).fill(0x5a),
        0xff, 0xd9,
    ]);
}

function orientedJpegBytes(): Buffer {
    const artist = Buffer.from("Private Artist\0");
    const tiff = Buffer.from([
        ...ascii("MM"), 0, 42, 0, 0, 0, 8, 0, 2,
        1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0,
        1, 0x3b, 0, 2, 0, 0, 0, artist.length, 0, 0, 0, 38,
        0, 0, 0, 0, ...artist,
    ]);
    const exif = Buffer.concat([Buffer.from("Exif\0\0"), tiff]);
    const app1 = Buffer.alloc(4);
    app1.set([0xff, 0xe1]);
    app1.writeUInt16BE(exif.length + 2, 2);
    const jpeg = jpegBytes();
    return Buffer.concat([jpeg.subarray(0, 2), app1, exif, jpeg.subarray(2)]);
}

function jpegOrientation(jpeg: Buffer): number | null {
    const marker = jpeg.indexOf(Buffer.from("Exif\0\0"));
    if (marker < 0) return null;
    const start = marker + 6;
    const little = jpeg.toString("ascii", start, start + 2) === "II";
    const u16 = (offset: number) => little ? jpeg.readUInt16LE(offset) : jpeg.readUInt16BE(offset);
    const u32 = (offset: number) => little ? jpeg.readUInt32LE(offset) : jpeg.readUInt32BE(offset);
    const ifd = start + u32(start + 4);
    for (let i = 0; i < u16(ifd); i += 1) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === 0x0112) return u16(entry + 8);
    }
    return null;
}

type FakeCodecOptions = {
    /** Size of the encoded result as a fraction of the input. */
    ratio?: number;
    verifiedLossless?: boolean;
    /** Return null (encode failed) instead of bytes. */
    fail?: boolean;
};

function fakeCodec(options: FakeCodecOptions = {}) {
    const requests: WebImageEncodeRequest[] = [];
    let opened = 0;
    let closed = 0;
    const codec: WebImageCodec = {
        async encode(request): Promise<WebImageEncodeResult | null> {
            requests.push(request);
            if (options.fail) {
                return null;
            }
            const size = Math.max(1, Math.round(request.bytes.length * (options.ratio ?? 0.5)));
            return {
                bytes: Buffer.alloc(size, 0x77),
                verifiedLossless: options.verifiedLossless ?? true,
            };
        },
        async close() {
            closed += 1;
        },
    };
    return {
        requests,
        openCodec: async () => {
            opened += 1;
            return codec;
        },
        get opened() {
            return opened;
        },
        get closed() {
            return closed;
        },
    };
}

/** A codec the test asserts is never needed: opening one is the failure. */
const refuseCodec = async (): Promise<WebImageCodec> => {
    throw new Error("the codec was opened");
};

let projectPath: string;
let cacheDir: string;
const log = vi.fn();

/** Where the compiler reads an asset's bytes from, mirrored so the test writes them there. */
function contentPath(id: string): string {
    const [a, b, rest] = splitAssetStorageId(id);
    return path.join(projectPath, "assets", "content", a, b, rest);
}

async function seedCache(source: Buffer, suffix: string, result: Buffer): Promise<string> {
    const digest = crypto.createHash("sha256").update(source).digest("hex");
    const target = path.join(cacheDir, digest.slice(0, 2), `${digest}-${suffix}`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, result);
    return target;
}

async function writeLibrary(assets: Record<string, { name?: string; bytes: Buffer }>): Promise<void> {
    const metadata: Record<string, unknown> = {};
    for (const [id, asset] of Object.entries(assets)) {
        metadata[id] = { id, name: asset.name ?? id, source: "local", ext: "png" };
        const target = contentPath(id);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, asset.bytes);
    }
    await fs.mkdir(path.join(projectPath, "assets"), { recursive: true });
    await fs.writeFile(
        path.join(projectPath, "assets", "assets.metadata.image.json"),
        JSON.stringify(metadata),
        "utf-8",
    );
}

beforeEach(async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-asset-opt-"));
    projectPath = path.join(root, "project");
    cacheDir = path.join(root, "cache");
    await fs.mkdir(projectPath, { recursive: true });
    log.mockClear();
});

afterEach(async () => {
    await fs.rm(path.dirname(projectPath), { recursive: true, force: true });
});

describe("optimizeProjectImages", () => {
    it("answers with a cached file for an image that came out smaller", async () => {
        await writeLibrary({ [ASSET_A]: { name: "Sprite", bytes: pngBytes() } });
        const codec = fakeCodec({ ratio: 0.5 });
        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
        });

        expect(result.converted).toBe(1);
        expect(result.afterBytes).toBeLessThan(result.beforeBytes);
        const image = result.images[ASSET_A];
        expect(image).toMatchObject({ ext: "webp", mimeType: "image/webp" });
        expect(image.path.startsWith(cacheDir)).toBe(true);
        await expect(fs.stat(image.path)).resolves.toBeTruthy();
        // The author's file is read and never written: the project is not where
        // any of this lands.
        await expect(fs.readFile(contentPath(ASSET_A))).resolves.toEqual(pngBytes());
        expect(codec.closed).toBe(1);
    });

    it("leaves an image out when the conversion is not smaller", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        const codec = fakeCodec({ ratio: 1.4 });
        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
        });

        expect(result).toMatchObject({ converted: 0, keptOriginal: 1 });
        expect(result.images).toEqual({});
    });

    it("discards a lossless conversion that failed its pixel comparison", async () => {
        await writeLibrary({ [ASSET_A]: { name: "Sprite", bytes: pngBytes() } });
        // Half the size, and therefore very tempting - but it does not decode
        // back to the source pixels, so it must not ship.
        const codec = fakeCodec({ ratio: 0.5, verifiedLossless: false });
        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
        });

        expect(result).toMatchObject({ converted: 0, keptOriginal: 1 });
        expect(result.images).toEqual({});
        expect(log).toHaveBeenCalledWith("warning", expect.stringContaining("Sprite"));
    });

    it("does not ask for a verdict it cannot use in lossy mode", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        const lossy: AssetCompressionConfiguration = { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true, imageQuality: 70 };
        // A lossy encode is not expected to round trip, so an unverified result
        // is the normal case and must still be kept.
        const codec = fakeCodec({ ratio: 0.2, verifiedLossless: false });
        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: lossy, openCodec: codec.openCodec, log,
        });

        expect(result.converted).toBe(1);
        expect(codec.requests[0]).toMatchObject({ lossless: false, quality: 70 });
    });

    it("hands the codec a size to decode to, and keys the cache by it", async () => {
        // The fixture is 64x64. A cap is an advanced setting, so auto is asked
        // first and must not resize anything.
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        const auto = fakeCodec({ ratio: 0.2 });
        await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true },
            openCodec: auto.openCodec,
            log,
        });
        expect(auto.requests[0].resizeTo).toBeUndefined();

        const capped = fakeCodec({ ratio: 0.2 });
        await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: {
                ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                compressImages: true,
                imageMode: "advanced",
                imageMaxDimension: 32,
            },
            openCodec: capped.openCodec,
            resizableImageIds: new Set([ASSET_A]),
            log,
        });
        // Encoded again rather than answered from the entry the first build
        // wrote: the two settings produce different pictures, so a cache that
        // could not tell them apart would ship the wrong one.
        expect(capped.requests).toHaveLength(1);
        expect(capped.requests[0].resizeTo).toEqual({ width: 32, height: 32 });
    });

    it("keeps an image drawn at its own pixels at its size under a cap, and says which", async () => {
        // ASSET_A is a background the build found drawn at the stage's width; ASSET_B stands for a
        // character sprite, which the engine draws at its file's own size. Both are 64x64 and the
        // cap is 32: the background shrinks, the sprite is compressed at its size and counted.
        await writeLibrary({
            [ASSET_A]: { name: "Kitchen", bytes: pngBytes() },
            [ASSET_B]: { name: "Heroine smiling", bytes: pngBytes() },
        });
        const codec = fakeCodec({ ratio: 0.2 });
        const result = await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: {
                ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                compressImages: true,
                imageMode: "advanced",
                imageMaxDimension: 32,
            },
            openCodec: codec.openCodec,
            resizableImageIds: new Set([ASSET_A]),
            log,
            lanes: 1,
        });

        const sizes = codec.requests.map(request => request.resizeTo ?? null);
        expect(sizes).toHaveLength(2);
        expect(sizes).toContainEqual({ width: 32, height: 32 });
        expect(sizes).toContainEqual(null);
        expect(result.converted).toBe(2);
        expect(result).toMatchObject({ keptAtSize: 1, keptAtSizeNames: ["Heroine smiling"] });
    });

    it("counts nothing as kept at its size when no cap is set", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        const codec = fakeCodec({ ratio: 0.2 });
        const result = await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true, imageMode: "advanced" },
            openCodec: codec.openCodec,
            log,
        });
        expect(result).toMatchObject({ converted: 1, keptAtSize: 0, keptAtSizeNames: [] });
    });

    it("leaves a JPEG alone by default and takes it once lossy is on", async () => {
        await writeLibrary({ [ASSET_B]: { bytes: jpegBytes() } });

        const lossless = fakeCodec();
        await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: lossless.openCodec, log,
        });
        expect(lossless.requests).toHaveLength(0);
        // Nothing to encode is nothing to open a browser engine for.
        expect(lossless.opened).toBe(0);

        const lossy = fakeCodec({ ratio: 0.3 });
        const result = await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true },
            openCodec: lossy.openCodec,
            log,
        });
        expect(lossy.requests[0]).toMatchObject({ sourceType: "image/jpeg" });
        expect(result.images[ASSET_B]).toMatchObject({ ext: "webp" });
    });

    it("survives a record whose file is not on disk", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        await fs.rm(contentPath(ASSET_A));
        await expect(optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
        })).resolves.toMatchObject({ converted: 0, images: {} });
    });

    it("keeps the original when the codec cannot encode the image at all", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
        const codec = fakeCodec({ fail: true });
        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
        });

        expect(result).toMatchObject({ converted: 0, keptOriginal: 1, images: {} });
    });

    it("stops when the build is cancelled", async () => {
        await writeLibrary({ [ASSET_A]: { bytes: pngBytes() }, [ASSET_B]: { bytes: pngBytes(41_000) } });
        let seen = 0;
        const codec = fakeCodec({ ratio: 0.4 });
        const result = await optimizeProjectImages({
            projectPath,
            cacheDir,
            config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
            openCodec: codec.openCodec,
            log,
            cancelled: () => seen++ > 0,
        });

        expect(result.converted).toBe(1);
        expect(codec.closed).toBe(1);
    });

    it("covers the baked avatars, which the asset library does not list", async () => {
        const avatarDir = path.join(projectPath, "resources", "characters", "avatars", "yuki");
        await fs.mkdir(avatarDir, { recursive: true });
        await fs.writeFile(path.join(avatarDir, "smile.png"), pngBytes());
        const codec = fakeCodec({ ratio: 0.5 });

        const result = await optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
        });

        // Keyed by the synthetic id the compiler derives, or the compile looks up
        // an override that is not there and ships the PNG.
        expect(Object.keys(result.images)).toEqual([characterAvatarAssetId("yuki", "smile")]);
    });

    it("does nothing at all for a project with no images", async () => {
        await expect(optimizeProjectImages({
            projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
        })).resolves.toMatchObject({ converted: 0, images: {} });
    });

    describe("embedded metadata", () => {
        const AUTHOR = chunkBytes("tEXt", ascii("Author a person who is not the player"));

        it("rebuilds an older stripped image with its orientation and retires the unused cache", async () => {
            const source = orientedJpegBytes();
            await writeLibrary({ [ASSET_A]: { bytes: source } });
            const old = await seedCache(source, "s-v2.stripped", jpegBytes());
            const options = {
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            };

            const rebuilt = await optimizeProjectImages(options);
            expect(rebuilt.stripped).toBe(1);
            expect(rebuilt.images[ASSET_A].path).not.toBe(old);
            const shipped = await fs.readFile(rebuilt.images[ASSET_A].path);
            expect(jpegOrientation(shipped)).toBe(6);
            expect(shipped.includes(Buffer.from("Private Artist"))).toBe(false);
            await expect(fs.readFile(contentPath(ASSET_A))).resolves.toEqual(source);
            await expect(fs.stat(old)).resolves.toBeTruthy();

            const stale = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
            await fs.utimes(old, stale, stale);
            await fs.utimes(rebuilt.images[ASSET_A].path, stale, stale);
            const warm = await optimizeProjectImages(options);
            expect(warm.images[ASSET_A].path).toBe(rebuilt.images[ASSET_A].path);
            await expect(fs.stat(rebuilt.images[ASSET_A].path)).resolves.toBeTruthy();
            await expect(fs.stat(old)).rejects.toThrow();
        });

        it("strips an image the transcode refuses, without opening a codec", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: colourManagedPngBytes([AUTHOR]) } });

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            expect(result.stripped).toBe(1);
            expect(result.metadataBytes).toBeGreaterThan(0);
            const shipped = await fs.readFile(result.images[ASSET_A].path);
            expect(shipped.includes(Buffer.from("Author"))).toBe(false);
        });

        it("says nothing about the format, because it did not change one", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: colourManagedPngBytes([AUTHOR]) } });

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            // A stripped PNG is still a PNG, and the compiler reads an absent ext
            // as "keep what the manifest already says".
            expect(result.images[ASSET_A].ext).toBeUndefined();
            expect(result.images[ASSET_A].mimeType).toBeUndefined();
        });

        it("keeps the colour profile it was skipped for", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: colourManagedPngBytes([AUTHOR]) } });

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            // Removing this would not take away anything about the author, it
            // would shift the colours - the exact failure the transcode plan
            // refuses to risk.
            const shipped = await fs.readFile(result.images[ASSET_A].path);
            expect(shipped.includes(Buffer.from("iCCP"))).toBe(true);
        });

        it("leaves an image carrying nothing exactly where it is", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: colourManagedPngBytes() } });

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            expect(result.stripped).toBe(0);
            expect(result.images).toEqual({});
        });

        it("reuses a stripped result on the next build", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: colourManagedPngBytes([AUTHOR]) } });
            const options = {
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            };

            const first = await optimizeProjectImages(options);
            const second = await optimizeProjectImages(options);

            expect(second.stripped).toBe(1);
            expect(second.images[ASSET_A].path).toBe(first.images[ASSET_A].path);
            expect(second.metadataBytes).toBe(first.metadataBytes);
        });

        it("does not strip a converted image a second time", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            const codec = fakeCodec({ ratio: 0.5 });

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: codec.openCodec, log,
            });

            // What a conversion saved is already in afterBytes; counting it here
            // as well would report the same bytes twice.
            expect(result).toMatchObject({ converted: 1, stripped: 0, metadataBytes: 0 });
        });
    });
    describe("the cache", () => {
        it("keeps using existing version 2 lossless and lossy encodes", async () => {
            const source = pngBytes();
            await writeLibrary({ [ASSET_A]: { bytes: source } });
            for (const { suffix, config } of [
                { suffix: "l-v2.webp", config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION },
                {
                    suffix: "q40-v2.webp",
                    config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true, imageQuality: 40 },
                },
            ]) {
                const old = await seedCache(source, suffix, Buffer.alloc(100, 0x77));
                const result = await optimizeProjectImages({ projectPath, cacheDir, config, openCodec: refuseCodec, log });
                expect(result).toMatchObject({ converted: 1, reused: 1 });
                expect(result.images[ASSET_A].path).toBe(old);
            }
        });

        it("keeps using an existing version 2 lossless rejection", async () => {
            const source = pngBytes();
            await writeLibrary({ [ASSET_A]: { bytes: source } });
            await seedCache(source, "l-v2.rejected", Buffer.alloc(0));

            const result = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });
            expect(result).toMatchObject({ converted: 0, keptOriginal: 1, images: {} });
        });

        it("reuses a kept result without encoding again", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            const first = await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                openCodec: fakeCodec({ ratio: 0.5 }).openCodec,
                log,
            });

            // A second build with no codec available at all: if this needs one,
            // the cache is not doing its job.
            const second = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            expect(second).toMatchObject({ converted: 1, reused: 1 });
            expect(second.images[ASSET_A].path).toBe(first.images[ASSET_A].path);
            expect(second.beforeBytes).toBe(first.beforeBytes);
            expect(second.afterBytes).toBe(first.afterBytes);
        });

        it("remembers that an image was not worth converting", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                openCodec: fakeCodec({ ratio: 1.4 }).openCodec,
                log,
            });

            // Real artwork contains images that come out larger. Without a record
            // of that, every build re-encodes and re-compares every one of them
            // forever to reach the same answer.
            const second = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            expect(second).toMatchObject({ converted: 0, keptOriginal: 1 });
        });

        it("forgets an entry nothing has asked for in a long time", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            const first = await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                openCodec: fakeCodec({ ratio: 0.5 }).openCodec,
                log,
            });
            // The key is the source bytes, so an edited image never replaces its
            // own entry - it adds one. Age is what keeps this directory finite.
            const stale = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
            await fs.utimes(first.images[ASSET_A].path, stale, stale);

            // A later build of a project that no longer has that image: nothing
            // asks for the entry, so nothing keeps it.
            await writeLibrary({});
            await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            await expect(fs.stat(first.images[ASSET_A].path)).rejects.toThrow();
        });

        it("keeps an old entry a build still asks for", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            const first = await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION,
                openCodec: fakeCodec({ ratio: 0.5 }).openCodec,
                log,
            });
            const stale = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
            await fs.utimes(first.images[ASSET_A].path, stale, stale);

            // Artwork that has not changed in a year is still artwork this build
            // ships; age must mean "unused", never "old".
            const second = await optimizeProjectImages({
                projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, openCodec: refuseCodec, log,
            });

            expect(second).toMatchObject({ converted: 1, reused: 1 });
            await expect(fs.stat(first.images[ASSET_A].path)).resolves.toBeTruthy();
        });

        it("does not hand a lowered quality the previous quality's result", async () => {
            await writeLibrary({ [ASSET_A]: { bytes: pngBytes() } });
            const at90 = await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true, imageQuality: 90 },
                openCodec: fakeCodec({ ratio: 0.5 }).openCodec,
                log,
            });
            const at40 = await optimizeProjectImages({
                projectPath,
                cacheDir,
                config: { ...DEFAULT_ASSET_COMPRESSION_CONFIGURATION, compressImages: true, imageQuality: 40 },
                openCodec: fakeCodec({ ratio: 0.2 }).openCodec,
                log,
            });

            expect(at40.images[ASSET_A].path).not.toBe(at90.images[ASSET_A].path);
            expect(at40.afterBytes).toBeLessThan(at90.afterBytes);
        });
    });
});

/** Ids for a library of several images, in the order they are written to it. */
const LIBRARY = [
    "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a50",
    "2c3d4e5f-6071-4829-9bac-1d2e3f4a5b61",
    "3d4e5f60-7182-493a-acbd-2e3f4a5b6c72",
    "4e5f6071-8293-4a4b-bdce-3f4a5b6c7d83",
];

/** The library above, each image with bytes of its own so that none share a cache entry. */
function distinctLibrary(): Record<string, { bytes: Buffer }> {
    return Object.fromEntries(LIBRARY.map((id, index) => [id, { bytes: pngBytes(40_000 + index * 100) }]));
}

/**
 * A codec that takes a while over each image and counts how many encodes it was given at once.
 *
 * `delayFor` decides how long each image takes, by its size, which is how a test makes the first
 * image in the library finish last.
 */
function timedCodec(delayFor: (bytes: Buffer) => number = () => 20) {
    let running = 0;
    const seen = { peak: 0, opened: 0, pagesAskedFor: [] as number[], closed: 0 };
    const codec: WebImageCodec = {
        async encode(request): Promise<WebImageEncodeResult | null> {
            running += 1;
            seen.peak = Math.max(seen.peak, running);
            await new Promise(resolve => setTimeout(resolve, delayFor(request.bytes)));
            running -= 1;
            return { bytes: Buffer.alloc(Math.round(request.bytes.length * 0.5), 0x77), verifiedLossless: true };
        },
        async close() {
            seen.closed += 1;
        },
    };
    return {
        seen,
        openCodec: async (pages: number) => {
            seen.opened += 1;
            seen.pagesAskedFor.push(pages);
            // Opening takes a moment, so lanes reaching their first encode together are all
            // waiting on it at once - the case where each could otherwise start one of its own.
            await new Promise(resolve => setTimeout(resolve, 10));
            return codec;
        },
    };
}

describe("optimizeProjectImages, several images at once", () => {
    const base = () => ({ projectPath, cacheDir, config: DEFAULT_ASSET_COMPRESSION_CONFIGURATION, log });

    it("encodes images side by side, from one codec opened for that many", async () => {
        await writeLibrary(distinctLibrary());
        const codec = timedCodec();
        const result = await optimizeProjectImages({ ...base(), openCodec: codec.openCodec, lanes: 4 });

        expect(result.converted).toBe(LIBRARY.length);
        expect(codec.seen.peak).toBeGreaterThan(1);
        expect(codec.seen.opened).toBe(1);
        expect(codec.seen.pagesAskedFor).toEqual([4]);
        expect(codec.seen.closed).toBe(1);
    });

    it("hands the compile its images in library order, whichever finishes first", async () => {
        await writeLibrary(distinctLibrary());
        const slowest = pngBytes(40_000).length;
        const codec = timedCodec(bytes => (bytes.length === slowest ? 80 : 5));
        const result = await optimizeProjectImages({ ...base(), openCodec: codec.openCodec, lanes: 4 });

        expect(Object.keys(result.images)).toEqual(LIBRARY);
    });

    it("encodes two entries with the same bytes once, and ships that encode for both", async () => {
        // An import made twice is one cache entry. Side by side, both would miss the cache and both
        // would write the same file; one at a time, the second finds the first one's result.
        await writeLibrary({ [LIBRARY[0]]: { bytes: pngBytes() }, [LIBRARY[1]]: { bytes: pngBytes() } });
        const codec = timedCodec();
        const result = await optimizeProjectImages({ ...base(), openCodec: codec.openCodec, lanes: 4 });

        expect(result).toMatchObject({ converted: 2, reused: 1, keptOriginal: 0 });
        expect(result.images[LIBRARY[0]].path).toBe(result.images[LIBRARY[1]].path);
    });

    it("runs one image at a time when each would take the whole memory budget", async () => {
        await writeLibrary(distinctLibrary());
        const codec = timedCodec();
        // Smaller than any one of these images is expected to hold, so each runs alone - which is
        // the answer for an image too large for the budget, rather than refusing to encode it.
        const result = await optimizeProjectImages({ ...base(), openCodec: codec.openCodec, lanes: 4, memoryBudget: 1 });

        expect(result.converted).toBe(LIBRARY.length);
        expect(codec.seen.peak).toBe(1);
    });

    it("closes the codec when an encode fails, and reports the failure", async () => {
        await writeLibrary(distinctLibrary());
        let closed = 0;
        const failing: WebImageCodec = {
            async encode() {
                await new Promise(resolve => setTimeout(resolve, 5));
                throw new Error("renderer gone");
            },
            async close() {
                closed += 1;
            },
        };
        await expect(optimizeProjectImages({ ...base(), openCodec: async () => failing, lanes: 4 }))
            .rejects.toThrow("renderer gone");
        expect(closed).toBe(1);
    });

    it("gives the same answer one image at a time as several at once", async () => {
        await writeLibrary(distinctLibrary());
        const serial = await optimizeProjectImages({
            ...base(), cacheDir: path.join(cacheDir, "serial"), openCodec: timedCodec().openCodec, lanes: 1,
        });
        const parallel = await optimizeProjectImages({
            ...base(), cacheDir: path.join(cacheDir, "parallel"), openCodec: timedCodec().openCodec, lanes: 4,
        });

        const shape = (result: typeof serial) => ({
            ...result,
            images: Object.fromEntries(Object.entries(result.images).map(([id, image]) => [id, { ...image, path: path.basename(image.path) }])),
        });
        expect(shape(parallel)).toEqual(shape(serial));
    });
});

describe("imageEncodeMemoryBudget", () => {
    const MiB = 1024 * 1024;
    const GiB = 1024 * MiB;

    it("scales down with free memory instead of pinning a gigabyte floor", () => {
        expect(imageEncodeMemoryBudget(2 * GiB)).toBe(512 * MiB);
        expect(imageEncodeMemoryBudget(512 * MiB)).toBe(256 * MiB);
        expect(imageEncodeMemoryBudget(0)).toBe(256 * MiB);
    });

    it("caps at three gigabytes when plenty is free", () => {
        expect(imageEncodeMemoryBudget(32 * GiB)).toBe(3 * GiB);
    });
});
