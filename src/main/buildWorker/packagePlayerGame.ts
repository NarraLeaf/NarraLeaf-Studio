import { once } from "node:events";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
    encodePlayerPackageIndex,
    isSafePlayerPackagePath,
    playerTileExtension,
    PLAYER_PACKAGE_BODY_OFFSET,
    PLAYER_PACKAGE_FORMAT,
    PLAYER_PACKAGE_FORMAT_VERSION,
    PLAYER_PACKAGE_INDEX_LENGTH_SIZE,
    playerPackageMagic,
    type PlayerGameManifest,
    type PlayerPackageFileEntry,
    type PlayerPackageIndex,
    type PlayerTileImages,
} from "@shared/player/playerPackage";

/**
 * Write a compiled Player game into a `.nlgame` container.
 *
 * The compiled site is the web export's directory. Two files are overlaid rather than edited in
 * place - `manifest.json` is new, and `index.html` swaps `web.js` for `player.js` - so selecting
 * web and player in one build still leaves the web export untouched.
 */
export interface PlayerPackageWriteResult {
    fileCount: number;
    byteLength: number;
    skippedCount: number;
}

/**
 * Copy the author's wide and large tile artwork into the package staging directory.
 *
 * Returns the package-relative paths for the manifest, plus one sentence per tile that could not be
 * used. A missing tile is not a failed export: the launcher generates that tile from the project
 * icon, which is the same fallback a project that never supplied one gets.
 */
export async function copyPlayerTileImages(input: {
    projectRoot: string;
    appDir: string;
    tiles?: PlayerTileImages;
}): Promise<{ icons: { wide?: string; large?: string }; warnings: string[] }> {
    const icons: { wide?: string; large?: string } = {};
    const warnings: string[] = [];
    const projectRoot = path.resolve(input.projectRoot);
    for (const kind of ["wide", "large"] as const) {
        const relative = input.tiles?.[kind];
        if (!relative) {
            continue;
        }
        const extension = playerTileExtension(relative);
        const absolute = path.resolve(projectRoot, relative);
        if (!extension || !absolute.startsWith(`${projectRoot}${path.sep}`)) {
            warnings.push(`the ${kind} Player tile image is not a usable project file; the launcher will generate that tile`);
            continue;
        }
        const packagePath = `player/${kind}.${extension}`;
        try {
            await fs.mkdir(path.join(input.appDir, "player"), { recursive: true });
            await fs.copyFile(absolute, path.join(input.appDir, packagePath));
            icons[kind] = packagePath;
        } catch (error) {
            warnings.push(
                `the ${kind} Player tile image could not be copied; the launcher will generate that tile `
                + `(${error instanceof Error ? error.message : String(error)})`,
            );
        }
    }
    return { icons, warnings };
}

const SKIPPED_NAMES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
/** The web bridge is not loaded by the Player entry document; only `player.js` is. */
const WEB_ADAPTER = "web.js";
const OVERLAY_INDEX = "index.html";
const OVERLAY_MANIFEST = "manifest.json";
const PLAYER_ADAPTER = "player.js";

export async function packagePlayerGame(input: {
    sourceDir: string;
    packagePath: string;
    manifest: PlayerGameManifest;
    /** The web entry document, already re-pointed at `player.js`. */
    indexHtml: string;
    createdAt?: string;
}): Promise<PlayerPackageWriteResult> {
    const overlay = new Map<string, Uint8Array>([
        [OVERLAY_MANIFEST, new TextEncoder().encode(JSON.stringify(input.manifest))],
        [OVERLAY_INDEX, new TextEncoder().encode(input.indexHtml)],
    ]);
    const walked = await walkSource(input.sourceDir, overlay);
    if (!walked.files.some(file => file.relativePath === PLAYER_ADAPTER)) {
        throw new Error("The compiled web payload has no player.js; rebuild the runtime");
    }
    const files = orderFiles(walked.files);
    assertCaseInsensitiveUnique([...walked.directories, ...files.map(file => file.relativePath)]);
    const out = createWriteStream(input.packagePath, { flags: "wx" });
    await once(out, "open");
    try {
        const entries: PlayerPackageFileEntry[] = [];
        let byteLength = PLAYER_PACKAGE_BODY_OFFSET;
        await writeChunk(out, playerPackageMagic());
        for (const file of files) {
            const hash = createHash("sha256");
            let size = 0;
            if (file.bytes) {
                hash.update(file.bytes);
                size = file.bytes.byteLength;
                await writeChunk(out, file.bytes);
            } else {
                for await (const chunk of createReadStream(file.absolutePath as string)) {
                    const bytes = chunk as Buffer;
                    hash.update(bytes);
                    size += bytes.byteLength;
                    await writeChunk(out, bytes);
                }
            }
            entries.push({ path: file.relativePath, size, sha256: hash.digest("hex") });
            byteLength += size;
        }
        const index: PlayerPackageIndex = {
            format: PLAYER_PACKAGE_FORMAT,
            version: PLAYER_PACKAGE_FORMAT_VERSION,
            gameId: input.manifest.gameId,
            createdAt: input.createdAt ?? new Date().toISOString(),
            directories: walked.directories,
            files: entries,
        };
        const indexBytes = encodePlayerPackageIndex(index);
        await writeChunk(out, indexBytes);
        const trailer = Buffer.alloc(PLAYER_PACKAGE_INDEX_LENGTH_SIZE);
        trailer.writeUInt32LE(indexBytes.byteLength, 0);
        await writeChunk(out, trailer);
        byteLength += indexBytes.byteLength + PLAYER_PACKAGE_INDEX_LENGTH_SIZE;
        out.end();
        await once(out, "finish");
        return { fileCount: entries.length, byteLength, skippedCount: walked.skippedCount };
    } catch (error) {
        out.destroy();
        await once(out, "close").catch(() => undefined);
        await fs.rm(input.packagePath, { force: true }).catch(() => undefined);
        throw error;
    }
}

interface WalkedFile {
    relativePath: string;
    absolutePath?: string;
    bytes?: Uint8Array;
}

interface WalkedSource {
    directories: string[];
    files: WalkedFile[];
    skippedCount: number;
}

async function walkSource(sourceDir: string, overlay: Map<string, Uint8Array>): Promise<WalkedSource> {
    const directories: string[] = [];
    const files: WalkedFile[] = [];
    let skippedCount = 0;
    async function walk(directory: string, relativeDir: string): Promise<void> {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name));
        for (const entry of entries) {
            if (SKIPPED_NAMES.has(entry.name)) {
                skippedCount += 1;
                continue;
            }
            const absolutePath = path.join(directory, entry.name);
            const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
            if (!relativeDir && entry.name === WEB_ADAPTER) {
                skippedCount += 1;
                continue;
            }
            if (!isSafePlayerPackagePath(relativePath)) {
                throw new Error(`The build contains a path a game package cannot carry: "${relativePath}"`);
            }
            if (entry.isSymbolicLink()) {
                throw new Error(`The build contains a symbolic link: "${relativePath}"`);
            }
            if (entry.isDirectory()) {
                directories.push(relativePath);
                await walk(absolutePath, relativePath);
                continue;
            }
            if (!entry.isFile()) {
                throw new Error(`The build contains something that is not a file or directory: "${relativePath}"`);
            }
            const replacement = overlay.get(relativePath);
            if (replacement) {
                files.push({ relativePath, bytes: replacement });
            } else {
                files.push({ relativePath, absolutePath });
            }
        }
    }
    await walk(sourceDir, "");
    for (const [relativePath, bytes] of overlay) {
        if (!files.some(file => file.relativePath === relativePath)) {
            files.push({ relativePath, bytes });
        }
    }
    directories.sort();
    return { directories, files, skippedCount };
}

function orderFiles(files: WalkedFile[]): WalkedFile[] {
    return [...files].sort((left, right) => {
        if (left.relativePath === OVERLAY_MANIFEST) {
            return -1;
        }
        if (right.relativePath === OVERLAY_MANIFEST) {
            return 1;
        }
        return left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0;
    });
}

/**
 * macOS and Windows fold case, so two paths that differ only by case are one file after extraction.
 * The package index cannot carry both; refusing here names the author's mistake while they can still
 * fix it, rather than failing the install on the player's machine.
 */
function assertCaseInsensitiveUnique(paths: readonly string[]): void {
    const seen = new Map<string, string>();
    for (const path of paths) {
        const folded = path.toLowerCase();
        const previous = seen.get(folded);
        if (previous !== undefined) {
            throw new Error(`The build has two paths that differ only by case: "${previous}" and "${path}"`);
        }
        seen.set(folded, path);
    }
}

async function writeChunk(out: WriteStream, chunk: Uint8Array): Promise<void> {
    if (!out.write(chunk)) {
        await once(out, "drain");
    }
}
