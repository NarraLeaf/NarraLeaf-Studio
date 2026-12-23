import { once } from "node:events";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { finished } from "node:stream/promises";
import {
    encodePlayerPackageIndex,
    isSafePlayerPackagePath,
    playerTileExtension,
    PLAYER_PACKAGE_BODY_OFFSET,
    PLAYER_PACKAGE_FILE_MAX,
    PLAYER_PACKAGE_FORMAT,
    PLAYER_PACKAGE_FORMAT_VERSION,
    PLAYER_PACKAGE_INDEX_LENGTH_SIZE,
    PLAYER_PACKAGE_INDEX_MAX_BYTES,
    playerPackageMagic,
    type PlayerGameManifest,
    type PlayerPackageFileEntry,
    type PlayerPackageIndex,
    type PlayerTileImages,
} from "@shared/player/playerPackage";
import { loadPlayerPublisherKey, signPlayerPackageIndex, type PlayerPublisherKey } from "./playerSigning";

/**
 * Write a compiled Player game into a `.nlgame` container.
 *
 * The compiled site is the web export's directory, and the mobile packages' as well. What only a
 * Player package carries - `manifest.json`, `player.js` and the entry document that loads it, the
 * tile artwork - is overlaid rather than written there, so none of it ends up in the others.
 */
export interface PlayerPackageWriteResult {
    fileCount: number;
    byteLength: number;
    skippedCount: number;
    /** The publisher fingerprint the package was signed with, or null for an unsigned package. */
    fingerprint: string | null;
}

/**
 * Find the author's wide and large tile artwork for the package.
 *
 * Returns the package-relative paths for the manifest, plus one sentence per tile that could not be
 * used. The files stay where they are: the packager reads them from the project. A missing tile is not a failed export: the launcher generates that tile from the project
 * icon, which is the same fallback a project that never supplied one gets.
 */
export async function resolvePlayerTileImages(input: {
    projectRoot: string;
    tiles?: PlayerTileImages;
}): Promise<{
    icons: { wide?: string; large?: string };
    /** Package path to the file it is read from. */
    files: Record<string, string>;
    warnings: string[];
}> {
    const icons: { wide?: string; large?: string } = {};
    const files: Record<string, string> = {};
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
            await fs.access(absolute);
            icons[kind] = packagePath;
            files[packagePath] = absolute;
        } catch (error) {
            warnings.push(
                `the ${kind} Player tile image could not be read; the launcher will generate that tile `
                + `(${error instanceof Error ? error.message : String(error)})`,
            );
        }
    }
    return { icons, files, warnings };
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
    /** The Player bridge, which the compiled site does not carry. */
    playerScript: string;
    /** More files only this package carries: package path to the file it is read from. */
    extraFiles?: Readonly<Record<string, string>>;
    createdAt?: string;
    /** Absolute path of the PKCS#8 PEM publisher key to sign with; absent for an unsigned package. */
    signingKeyFile?: string;
}): Promise<PlayerPackageWriteResult> {
    // Loaded before anything is written: a key that will not open is a reason not to start, not a
    // reason to leave a half-written package behind.
    let signingKey: PlayerPublisherKey | null = null;
    if (input.signingKeyFile) {
        let pem: Buffer;
        try {
            pem = await fs.readFile(input.signingKeyFile);
        } catch {
            throw new Error("The Player publisher key file could not be read; import the key again");
        }
        signingKey = loadPlayerPublisherKey(pem);
    }
    const encode = (text: string): OverlayFile => ({ bytes: new TextEncoder().encode(text) });
    const overlay = new Map<string, OverlayFile>([
        [OVERLAY_MANIFEST, encode(JSON.stringify(input.manifest))],
        [OVERLAY_INDEX, encode(input.indexHtml)],
        [PLAYER_ADAPTER, encode(input.playerScript)],
        ...Object.entries(input.extraFiles ?? {}).map(([packagePath, absolutePath]): [string, OverlayFile] => [packagePath, { absolutePath }]),
    ]);
    const walked = await walkSource(input.sourceDir, overlay);
    const files = orderFiles(walked.files);
    // The Player reader refuses these shapes. Refusing at export names the problem while the
    // author can still act on it, instead of shipping a package that fails on every install.
    if (files.length > PLAYER_PACKAGE_FILE_MAX || walked.directories.length > PLAYER_PACKAGE_FILE_MAX) {
        throw new Error(`The build has more than ${PLAYER_PACKAGE_FILE_MAX} package entries`);
    }
    assertCaseInsensitiveUnique([...walked.directories, ...files.map(file => file.relativePath)]);
    const temporaryDir = await fs.mkdtemp(path.join(path.dirname(input.packagePath), ".nls-player-package-"));
    const temporaryPath = path.join(temporaryDir, "game.nlgame");
    const out = createWriteStream(temporaryPath, { flags: "wx" });
    const closed = new Promise<void>(resolve => out.once("close", resolve));
    const completed = finished(out, { cleanup: true });
    // The output stream can fail while the next source chunk is being read.
    void completed.catch(() => undefined);
    try {
        await once(out, "open");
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
        const unsigned: PlayerPackageIndex = {
            format: PLAYER_PACKAGE_FORMAT,
            version: PLAYER_PACKAGE_FORMAT_VERSION,
            gameId: input.manifest.gameId,
            createdAt: input.createdAt ?? new Date().toISOString(),
            directories: walked.directories,
            files: entries,
        };
        const index = signingKey ? signPlayerPackageIndex(unsigned, signingKey) : unsigned;
        const indexBytes = encodePlayerPackageIndex(index);
        if (indexBytes.byteLength > PLAYER_PACKAGE_INDEX_MAX_BYTES) {
            throw new Error(`The package index is larger than ${PLAYER_PACKAGE_INDEX_MAX_BYTES} bytes`);
        }
        await writeChunk(out, indexBytes);
        const trailer = Buffer.alloc(PLAYER_PACKAGE_INDEX_LENGTH_SIZE);
        trailer.writeUInt32LE(indexBytes.byteLength, 0);
        await writeChunk(out, trailer);
        byteLength += indexBytes.byteLength + PLAYER_PACKAGE_INDEX_LENGTH_SIZE;
        out.end();
        await completed;
        await closed;
        await fs.rename(temporaryPath, input.packagePath);
        return {
            fileCount: entries.length,
            byteLength,
            skippedCount: walked.skippedCount,
            fingerprint: signingKey?.fingerprint ?? null,
        };
    } finally {
        out.destroy();
        await closed;
        await fs.rm(temporaryDir, { recursive: true, force: true }).catch(() => undefined);
    }
}

/** Where a file's content comes from: one of the two. */
interface OverlayFile {
    absolutePath?: string;
    bytes?: Uint8Array;
}

interface WalkedFile extends OverlayFile {
    relativePath: string;
}

interface WalkedSource {
    directories: string[];
    files: WalkedFile[];
    skippedCount: number;
}

async function walkSource(sourceDir: string, overlay: Map<string, OverlayFile>): Promise<WalkedSource> {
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
            if (!overlay.has(relativePath)) {
                files.push({ relativePath, absolutePath });
            }
        }
    }
    await walk(sourceDir, "");
    for (const [relativePath, source] of overlay) {
        files.push({ relativePath, ...source });
        for (let slash = relativePath.indexOf("/"); slash > 0; slash = relativePath.indexOf("/", slash + 1)) {
            const directory = relativePath.slice(0, slash);
            if (!directories.includes(directory)) {
                directories.push(directory);
            }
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
    if (out.errored) {
        throw out.errored;
    }
    if (!out.write(chunk)) {
        await once(out, "drain");
    }
}
