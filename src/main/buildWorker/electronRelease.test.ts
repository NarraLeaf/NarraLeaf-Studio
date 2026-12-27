import { createHash } from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import type { Downloader } from "@electron/get";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    electronDistFromReleases,
    fetchElectronRelease,
    requirePinnedSha256,
    transferAgent,
    type FetchElectronReleaseInput,
} from "./electronRelease";
import { OFFICIAL_ELECTRON_RELEASES } from "./electronReleaseSource";

/*
 * `fetchElectronRelease` run for real - `@electron/get`, its cache, its validation - with only the
 * network replaced: a downloader that answers from a table of files and records what it was asked
 * for.
 */

const VERSION = "99.1.2";
const FILE = `electron-v${VERSION}-linux-x64.zip`;
const URL_OF_FILE = `${OFFICIAL_ELECTRON_RELEASES}v${VERSION}/${FILE}`;
const RELEASED = Buffer.from("the archive Electron released");
const OTHER = Buffer.from("an archive with the same name and other bytes");

function sha256(bytes: Buffer): string {
    return createHash("sha256").update(bytes).digest("hex");
}

/** The table Studio would carry for the release: its archive's real sha256. */
const CHECKSUMS = { [FILE]: sha256(RELEASED), [`electron-v${VERSION}-win32-x64.zip`]: "0".repeat(64) };

type Server = { downloader: Downloader<unknown>; requested: string[] };

/** A server holding `archive` under every archive name, and a checksum file for it. */
function serving(archive: Buffer, fail: (attempt: number) => Error | null = () => null): Server {
    const requested: string[] = [];
    return {
        requested,
        downloader: {
            async download(url: string, targetFilePath: string, options: unknown): Promise<void> {
                requested.push(url);
                const failure = fail(requested.length);
                if (failure) {
                    throw failure;
                }
                const name = url.slice(url.lastIndexOf("/") + 1);
                const body = name === "SHASUMS256.txt" ? Buffer.from(`${sha256(archive)} *${FILE}\n`) : archive;
                await fs.mkdir(path.dirname(targetFilePath), { recursive: true });
                await fs.writeFile(targetFilePath, body);
                // As the real downloader does for every transfer: this is how a fetch tells one
                // from a cache hit.
                await (options as { getProgressCallback?: (progress: { transferred: number; total: number }) => Promise<void> })
                    .getProgressCallback?.({ transferred: body.length, total: body.length });
            },
        },
    };
}

let cacheRoot: string;
let lines: string[];

beforeEach(async () => {
    cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nl-electron-release-"));
    lines = [];
});

afterEach(async () => {
    await fs.rm(cacheRoot, { recursive: true, force: true });
});

function fetchFrom(server: Server, overrides: Partial<FetchElectronReleaseInput> = {}): Promise<string> {
    return fetchElectronRelease({
        version: VERSION,
        platform: "linux",
        arch: "x64",
        env: {},
        checksums: CHECKSUMS,
        downloader: server.downloader,
        cacheRoot,
        retryDelayMs: 1,
        log: (level, message) => lines.push(`${level}: ${message}`),
        ...overrides,
    });
}

/** Every file under the cache, by name. */
async function cachedFiles(): Promise<string[]> {
    const entries = await fs.readdir(cacheRoot, { recursive: true, withFileTypes: true });
    return entries.filter(entry => entry.isFile()).map(entry => entry.name);
}

describe("fetchElectronRelease", () => {
    it("accepts the archive whose sha256 is the one Studio carries", async () => {
        const server = serving(RELEASED);

        const archive = await fetchFrom(server);

        expect(path.basename(archive)).toBe(FILE);
        expect((await fs.readFile(archive)).equals(RELEASED)).toBe(true);
        // Asked for the archive and nothing else.
        expect(server.requested).toEqual([URL_OF_FILE]);
    });

    it("refuses an archive whose sha256 is not the one Studio carries", async () => {
        const server = serving(OTHER);

        await expect(fetchFrom(server)).rejects.toThrow(
            `${FILE} from ${URL_OF_FILE} was refused: it does not have the sha256 Studio carries for it, ${sha256(RELEASED)}`,
        );
        // Asked once, for the archive only, and nothing kept.
        expect(server.requested).toEqual([URL_OF_FILE]);
        expect(await cachedFiles()).toEqual([]);
    });

    it("refuses an archive Studio carries no checksum for, without asking for it", async () => {
        const server = serving(RELEASED);

        await expect(fetchFrom(server, { arch: "arm64" })).rejects.toThrow(
            new RegExp(`electron-v${VERSION}-linux-arm64\\.zip is not downloaded from https://.*carries no checksum`),
        );
        await expect(fetchFrom(server, { version: "98.0.0" })).rejects.toThrow(/carries no checksum/);
        expect(server.requested).toEqual([]);
    });

    it("refuses a mirror that is not https, without asking it for anything", async () => {
        const server = serving(RELEASED);

        await expect(fetchFrom(server, { mirror: "http://mirror.example/electron/" }))
            .rejects.toThrow(/http:\/\/mirror\.example\/electron\/ .* is not an https address/);
        expect(server.requested).toEqual([]);
    });

    it("asks the address it names in the log, whether the setting or the environment chose it", async () => {
        const mirrored = serving(RELEASED);
        await fetchFrom(mirrored, { mirror: "https://mirror.example/electron/" });
        const fromEnvironment = serving(RELEASED);
        await fetchFrom(fromEnvironment, { env: { ELECTRON_MIRROR: "https://env.example/electron/" } });

        const settingUrl = `https://mirror.example/electron/v${VERSION}/${FILE}`;
        const environmentUrl = `https://env.example/electron/v${VERSION}/${FILE}`;
        expect(mirrored.requested).toEqual([settingUrl]);
        expect(fromEnvironment.requested).toEqual([environmentUrl]);
        expect(lines).toContain(`info: downloading ${FILE} from ${settingUrl} (the Electron download mirror setting)`);
        expect(lines).toContain(`info: downloading ${FILE} from ${environmentUrl} (the ELECTRON_MIRROR environment variable)`);
    });

    it("uses a cached archive without a transfer, and still checks it", async () => {
        const first = serving(RELEASED);
        const archive = await fetchFrom(first);
        const second = serving(OTHER);

        expect(await fetchFrom(second)).toBe(archive);
        expect(second.requested).toEqual([]);
        expect(lines.at(-1)).toBe(
            `info: using ${FILE} from the download cache for ${URL_OF_FILE}; `
            + `it has the sha256 Studio carries for Electron ${VERSION}`,
        );
    });

    it("checks a cached archive, and fetches it again when its sha256 differs", async () => {
        // In the cache as an earlier build left it, under a table that listed those bytes.
        const stale = await fetchFrom(serving(OTHER), { checksums: { [FILE]: sha256(OTHER) } });
        expect((await fs.readFile(stale)).equals(OTHER)).toBe(true);

        const server = serving(RELEASED);
        const archive = await fetchFrom(server);

        expect(server.requested).toEqual([URL_OF_FILE]);
        expect((await fs.readFile(archive)).equals(RELEASED)).toBe(true);
    });

    it("starts a transfer that was cut off again, from the same address", async () => {
        const server = serving(RELEASED, attempt => (attempt === 1
            ? Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })
            : null));

        const archive = await fetchFrom(server);

        expect(server.requested).toEqual([URL_OF_FILE, URL_OF_FILE]);
        expect((await fs.readFile(archive)).equals(RELEASED)).toBe(true);
        expect(lines.some(line => line.startsWith(`warning: the download of ${FILE} was interrupted (socket hang up)`))).toBe(true);
    });

    it("reports a transfer that failed as a download failure, naming the address", async () => {
        const server = serving(RELEASED, () => new Error("Response code 404 (Not Found)"));

        await expect(fetchFrom(server)).rejects.toThrow(`could not download ${URL_OF_FILE} (Response code 404 (Not Found))`);
        expect(server.requested).toEqual([URL_OF_FILE]);
    });
});

describe("requirePinnedSha256", () => {
    it("passes a file with the planned sha256 and refuses any other, saying what it found", async () => {
        const file = path.join(cacheRoot, FILE);
        await fs.writeFile(file, RELEASED);
        const plan = { fileName: FILE, url: URL_OF_FILE, sha256: sha256(RELEASED) };

        await expect(requirePinnedSha256(file, plan)).resolves.toBeUndefined();

        await fs.writeFile(file, OTHER);
        await expect(requirePinnedSha256(file, plan)).rejects.toThrow(
            `${FILE} from ${URL_OF_FILE} has sha256 ${sha256(OTHER)}, not the ${sha256(RELEASED)} Studio carries for it`,
        );
    });
});

/*
 * What electron-builder is given in place of a download. A single archive is the archive; a
 * universal app needs both halves, which electron-builder finds by name in one folder.
 */
describe("electronDistFromReleases", () => {
    const cached = (request: FetchElectronReleaseInput) =>
        Promise.resolve(path.join(cacheRoot, "release", `electron-v${request.version}-${request.platform}-${request.arch}.zip`));

    it("is the verified archive for a single architecture", async () => {
        const requests: FetchElectronReleaseInput[] = [];
        const dist = await electronDistFromReleases({
            version: VERSION,
            platform: "windows",
            arch: "arm64",
            mirror: "https://mirror.example/electron/",
            fetch: request => {
                requests.push(request);
                return cached(request);
            },
        });

        expect(dist).toBe(path.join(cacheRoot, "release", `electron-v${VERSION}-win32-arm64.zip`));
        expect(requests).toEqual([
            { version: VERSION, platform: "win32", arch: "arm64", mirror: "https://mirror.example/electron/" },
        ]);
    });

    it("is the folder holding both halves for a universal macOS app", async () => {
        const dist = await electronDistFromReleases({ version: VERSION, platform: "macos", arch: "universal", fetch: cached });

        expect(dist).toBe(path.join(cacheRoot, "release"));
    });

    it("refuses halves that are not in one folder, which electron-builder would copy as an unpacked Electron", async () => {
        await expect(electronDistFromReleases({
            version: VERSION,
            platform: "macos",
            arch: "universal",
            fetch: request => Promise.resolve(path.join(cacheRoot, request.arch, "electron.zip")),
        })).rejects.toThrow(/different folders/);
    });

    it("passes on a refusal instead of naming a runtime", async () => {
        await expect(electronDistFromReleases({
            version: VERSION,
            platform: "linux",
            arch: "x64",
            fetch: () => Promise.reject(new Error("refused")),
        })).rejects.toThrow("refused");
    });
});

describe("transferAgent", () => {
    it("goes through the http(s) proxy the environment names", () => {
        expect(transferAgent(URL_OF_FILE, { HTTPS_PROXY: "http://127.0.0.1:7890" })?.https.proxy.href)
            .toBe("http://127.0.0.1:7890/");
        expect(transferAgent(URL_OF_FILE, { https_proxy: " https://proxy.example:8443 " })?.https.proxy.href)
            .toBe("https://proxy.example:8443/");
    });

    it("goes direct without one, and for a proxy it does not speak", () => {
        expect(transferAgent(URL_OF_FILE, {})).toBeUndefined();
        expect(transferAgent(URL_OF_FILE, { HTTPS_PROXY: "   " })).toBeUndefined();
        expect(transferAgent(URL_OF_FILE, { HTTPS_PROXY: "socks5://127.0.0.1:1080" })).toBeUndefined();
    });

    it("never proxies a loopback mirror", () => {
        expect(transferAgent("http://127.0.0.1:8080/electron/v1/electron.zip", { HTTPS_PROXY: "http://127.0.0.1:7890" }))
            .toBeUndefined();
    });
});
