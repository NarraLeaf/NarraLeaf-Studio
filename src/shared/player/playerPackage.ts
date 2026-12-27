import { legacyAsciiName } from "@shared/utils/nlproj";

/**
 * The `.nlgame` container and manifest, as Studio writes them.
 *
 * The Player repository owns the spec and the reading implementation
 * (`packages/package-format`). This module is the writing half that ships inside Studio; it is kept
 * deliberately small and byte-compatible. Once `@narraleaf/player-format` is published, the writer
 * below should be replaced by it rather than maintained twice.
 *
 * Comments in English per project convention.
 */

export const PLAYER_PACKAGE_EXTENSION = ".nlgame" as const;
export const PLAYER_PACKAGE_FORMAT = "narraleaf-player.game-package" as const;
export const PLAYER_PACKAGE_FORMAT_VERSION = 1 as const;
export const PLAYER_PACKAGE_BODY_OFFSET = 8;
export const PLAYER_PACKAGE_INDEX_LENGTH_SIZE = 4;
/** Must match `packages/package-format`'s reader: a bigger index or file count is refused. */
export const PLAYER_PACKAGE_INDEX_MAX_BYTES = 16 * 1024 * 1024;
export const PLAYER_PACKAGE_FILE_MAX = 100_000;

const MAGIC_PREFIX = Uint8Array.from([0x4e, 0x4c, 0x47, 0x41, 0x4d, 0x45, 0x00]); // "NLGAME\0"
const SEGMENT_MAX = 63;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export type PlayerPackageFileEntry = {
    path: string;
    size: number;
    sha256: string;
};

export const PLAYER_PACKAGE_SIGNATURE_ALGORITHM = "ed25519" as const;

/**
 * The optional publisher signature. Both values are unpadded base64url: the raw 32-byte Ed25519
 * public key and the raw 64-byte signature over {@link playerPackageSignatureStatement}.
 */
export type PlayerPackageSignature = {
    algorithm: typeof PLAYER_PACKAGE_SIGNATURE_ALGORITHM;
    publicKey: string;
    value: string;
};

export type PlayerPackageIndex = {
    format: typeof PLAYER_PACKAGE_FORMAT;
    version: typeof PLAYER_PACKAGE_FORMAT_VERSION;
    gameId: string;
    createdAt: string;
    directories: string[];
    files: PlayerPackageFileEntry[];
    signature?: PlayerPackageSignature;
};

export type PlayerGameManifest = {
    schemaVersion: 1;
    gameId: string;
    title: string;
    author: string;
    version: string;
    hostApi: 1;
    capabilities: { quickStart: boolean };
    entry: "index.html";
    icons?: { tile?: string; wide?: string; large?: string };
    accentColor?: string;
};

export type PlayerProjectSettings = {
    /** Empty means "derive from the author line at export time". */
    publisherId: string;
    allowQuickStart: boolean;
    /** Project-relative paths under `resources/player/`; absent when the author supplied none. */
    tiles?: PlayerTileImages;
};

export type PlayerTileKind = "wide" | "large";

export type PlayerTileImages = Partial<Record<PlayerTileKind, string>>;

export const PLAYER_TILE_KINDS: readonly PlayerTileKind[] = ["wide", "large"];
export const PLAYER_TILE_PICKER_EXTENSIONS = ["png", "jpg", "jpeg", "webp"] as const;

const PLAYER_TILE_MEDIA_TYPES: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
};

export const DEFAULT_PLAYER_PROJECT_SETTINGS: PlayerProjectSettings = {
    publisherId: "",
    allowQuickStart: true,
};

export function playerPackageMagic(): Uint8Array {
    return Uint8Array.from([...MAGIC_PREFIX, PLAYER_PACKAGE_FORMAT_VERSION]);
}

/** Read `app.player` from a loose `.nlproj` app blob. */
export function readPlayerProjectSettings(app: unknown): PlayerProjectSettings {
    if (!app || typeof app !== "object" || Array.isArray(app)) {
        return { ...DEFAULT_PLAYER_PROJECT_SETTINGS };
    }
    const raw = (app as Record<string, unknown>).player;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { ...DEFAULT_PLAYER_PROJECT_SETTINGS };
    }
    const record = raw as Record<string, unknown>;
    const tiles = readPlayerTiles(record.tiles);
    return {
        publisherId: typeof record.publisherId === "string"
            ? record.publisherId.trim()
            : DEFAULT_PLAYER_PROJECT_SETTINGS.publisherId,
        allowQuickStart: typeof record.allowQuickStart === "boolean"
            ? record.allowQuickStart
            : DEFAULT_PLAYER_PROJECT_SETTINGS.allowQuickStart,
        ...(tiles ? { tiles } : {}),
    };
}

function readPlayerTiles(value: unknown): PlayerTileImages | undefined {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const raw = value as Record<string, unknown>;
    const tiles: PlayerTileImages = {};
    for (const kind of PLAYER_TILE_KINDS) {
        const path = raw[kind];
        if (typeof path === "string" && isSafePlayerPackagePath(path)) {
            tiles[kind] = path;
        }
    }
    return Object.keys(tiles).length > 0 ? tiles : undefined;
}

/** The image extension a tile path ends in, or null when it is not one the launcher can draw. */
export function playerTileExtension(path: string): string | null {
    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    return PLAYER_TILE_PICKER_EXTENSIONS.includes(extension as typeof PLAYER_TILE_PICKER_EXTENSIONS[number])
        ? extension
        : null;
}

export function playerImageMediaType(path: string): string | null {
    const extension = playerTileExtension(path);
    return extension ? PLAYER_TILE_MEDIA_TYPES[extension] ?? null : null;
}

/**
 * `@publisher/game`, both segments lower-case slugs.
 *
 * The publisher defaults to the author line, so a project that never opened the new setting still
 * exports something stable. The game segment follows the build identity's identifier, which is what
 * an App Tag overrides - so a demo gets its own gameId and its own save file for free.
 */
export function derivePlayerGameId(input: {
    publisherId: string;
    identifier: string | undefined;
    author: string;
    projectName: string;
}): string {
    const publisher = derivePlayerPublisher(input) || "narraleaf";
    const game = playerSlug(input.identifier, "")
        || playerSlug(input.projectName, "game");
    return `@${publisher}/${game}`;
}

/** The game id's publisher half as the project states it, or empty when it states neither. */
export function derivePlayerPublisher(input: { publisherId: string; author: string }): string {
    return playerSlug(input.publisherId, "") || playerSlug(input.author, "");
}

function playerSlug(value: string | undefined, fallback: string): string {
    const trimmed = String(value ?? "").trim();
    if (!trimmed) {
        return fallback;
    }
    const slug = legacyAsciiName(trimmed)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, SEGMENT_MAX)
        .replace(/-$/, "");
    return slug || fallback;
}

export function buildPlayerManifest(input: {
    gameId: string;
    title: string;
    author: string;
    version: string;
    allowQuickStart: boolean;
    icons?: { tile?: string; wide?: string; large?: string };
    accentColor?: string;
}): PlayerGameManifest {
    const icons = input.icons
        ? Object.fromEntries(Object.entries(input.icons).filter((entry): entry is [string, string] =>
            typeof entry[1] === "string" && isSafePlayerPackagePath(entry[1])))
        : {};
    return {
        schemaVersion: 1,
        gameId: input.gameId,
        title: (input.title.trim() || "NarraLeaf Game").slice(0, 200),
        author: (input.author.trim() || input.gameId.slice(1).split("/")[0] || "NarraLeaf").slice(0, 200),
        version: (input.version.trim() || "0.0.0").slice(0, 64),
        hostApi: 1,
        capabilities: { quickStart: input.allowQuickStart },
        entry: "index.html",
        ...(Object.keys(icons).length > 0 ? { icons } : {}),
        ...(input.accentColor && /^#[0-9a-fA-F]{6}$/.test(input.accentColor)
            ? { accentColor: input.accentColor }
            : {}),
    };
}

export function encodePlayerPackageIndex(index: PlayerPackageIndex): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(index));
}

/**
 * The bytes a publisher signs, byte-for-byte what the Player's reader rebuilds
 * (`packages/package-format`'s `playerPackageSignatureStatement`): one line per fact, in index
 * order, each ending in a newline. Paths, the gameId and createdAt carry no control characters, so
 * the lines cannot be confused for one another. The signature field is not part of it.
 */
export function playerPackageSignatureStatement(
    index: Pick<PlayerPackageIndex, "gameId" | "createdAt" | "directories" | "files">,
): Uint8Array {
    const lines = [
        `${PLAYER_PACKAGE_FORMAT}/${PLAYER_PACKAGE_FORMAT_VERSION} signature`,
        `gameId ${index.gameId}`,
        `createdAt ${index.createdAt}`,
        ...index.directories.map(directory => `directory ${directory}`),
        ...index.files.map(file => `file ${file.sha256} ${file.size} ${file.path}`),
    ];
    return new TextEncoder().encode(`${lines.join("\n")}\n`);
}

export function playerExportFileName(artifactBaseName: string, version: string): string {
    return `${artifactBaseName}-${version}${PLAYER_PACKAGE_EXTENSION}`;
}

/**
 * Point the web entry document at the Player adapter.
 *
 * String replacement rather than a second HTML generator: the web document already carries the
 * viewport, CSP, import map and pre-boot background, and a second copy would drift from it. The tag
 * is emitted by `webShell.ts`; a build that does not find it is refused rather than shipped booting
 * the IndexedDB shell.
 */
export function buildPlayerIndexHtml(webIndexHtml: string): string {
    if (!webIndexHtml.includes('<script src="./web.js"></script>')) {
        throw new Error("The web entry document does not load web.js; cannot build a Player entry");
    }
    return webIndexHtml.replace('<script src="./web.js"></script>', '<script src="./player.js"></script>');
}

const WINDOWS_RESERVED_NAMES = new Set([
    "con", "prn", "aux", "nul",
    "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
    "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

/**
 * A package-relative path that extracts the same way on Windows, macOS and Android.
 *
 * Same rules as the Player reader: no absolute paths, no `..`, no backslashes, no Windows device
 * names, no trailing dot or space. The build stage writes the files, so an unsafe name here is an
 * author's asset name rather than an attack - but it still has to be refused before a player's
 * install fails on one platform only.
 */
export function isSafePlayerPackagePath(value: unknown, maxLength = 512): value is string {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
        return false;
    }
    if (value.startsWith("/") || value.endsWith("/") || value.includes("\\") || value.includes("\0")) {
        return false;
    }
    if (/[\u0000-\u001f\u007f]/.test(value) || /^[A-Za-z]:/.test(value)) {
        return false;
    }
    return value.split("/").every(segment => {
        if (!segment || segment === "." || segment === ".." || segment.endsWith(".") || segment.endsWith(" ")) {
            return false;
        }
        const stem = segment.split(".")[0]?.toLowerCase() ?? "";
        return !WINDOWS_RESERVED_NAMES.has(stem);
    });
}

export function isPlayerPackageSha256(value: string): boolean {
    return SHA256_PATTERN.test(value);
}
