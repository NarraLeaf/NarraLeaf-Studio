import { createHash, randomBytes } from "crypto";
import fs from "fs";
import http from "http";
import { createRequire } from "module";
import type { AddressInfo } from "net";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NsisUpdater } from "electron-updater";
import { releaseDirectoryFeed } from "./releaseDirectoryProvider";
import { UPDATE_MANIFEST_PUBLIC_KEYS } from "./updateManifestKeys";
import { UpdateSignatureError } from "./updateManifestSignature";
import { createTestManifestSigner } from "./updateManifestTestSigner";

/**
 * The whole check, with nothing of electron-updater's replaced but the socket: its real updater,
 * pointed through Studio's provider at a release directory served on this machine, with a log of
 * every file the server was asked for.
 *
 * What these hold is the order of things. A manifest that is not signed by a trusted key ends the
 * check on the two small files - the manifest and its signature - and the installer is never
 * requested; a signed one goes on to a download that is held to the manifest's sha512.
 */

// The keys this build trusts are generated here: `release` is one, `stranger` is not.
vi.mock("./updateManifestKeys", () => ({ UPDATE_MANIFEST_PUBLIC_KEYS: [] as string[] }));
const release = createTestManifestSigner();
const stranger = createTestManifestSigner();
(UPDATE_MANIFEST_PUBLIC_KEYS as string[]).push(release.publicKey);

const VERSION = "9.9.9";
const INSTALLER = `NarraLeaf-Studio-Setup-${VERSION}-x64.exe`;
const MAC_ZIP = `NarraLeaf-Studio-${VERSION}-arm64-mac.zip`;
const DIRECTORY = `/NarraLeaf/NarraLeaf-Studio/releases/download/v${VERSION}`;

function manifestFor(file: string, bytes: Buffer): string {
    const sha512 = createHash("sha512").update(bytes).digest("base64");
    return [
        `version: ${VERSION}`,
        "files:",
        `  - url: ${file}`,
        `    sha512: ${sha512}`,
        `    size: ${bytes.length}`,
        `path: ${file}`,
        `sha512: ${sha512}`,
        "releaseDate: '2026-12-21T00:00:00.000Z'",
        "",
    ].join("\n");
}

/** The release directory the server holds, and every file name it has been asked for. */
let files = new Map<string, string | Buffer>();
let asked: string[] = [];
let server: http.Server;
let origin = "";

beforeAll(async () => {
    server = http.createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        const name = decodeURIComponent(url.pathname.slice(DIRECTORY.length + 1));
        const body = url.pathname.startsWith(`${DIRECTORY}/`) ? files.get(name) : undefined;
        asked.push(url.pathname.startsWith(`${DIRECTORY}/`) ? name : url.pathname);
        if (body === undefined) {
            response.writeHead(404, { "Content-Type": "text/plain" }).end("Not Found");
            return;
        }
        response.writeHead(200, { "Content-Length": Buffer.byteLength(body) }).end(body);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    await new Promise(resolve => server.close(resolve));
});

/**
 * electron-updater's HTTP client over Node's sockets instead of Electron's. Everything that
 * matters is the base class's - following redirects, turning a 404 into an error, checking a
 * download against its sha512 - and the base class is the one electron-updater itself extends.
 */
function nodeExecutor() {
    const runtime = createRequire(require.resolve("electron-updater"))("builder-util-runtime") as typeof import("builder-util-runtime");
    class NodeHttpExecutor extends runtime.HttpExecutor<http.ClientRequest> {
        createRequest(options: http.RequestOptions, callback: (response: http.IncomingMessage) => void): http.ClientRequest {
            // One socket per request: the client's timeout listeners pile up on a kept-alive one.
            return http.request({ ...options, agent: false }, callback);
        }

        download(url: URL, destination: string, options: import("builder-util-runtime").DownloadOptions): Promise<string> {
            return options.cancellationToken.createPromise<string>((resolve, reject, onCancel) => {
                const requestOptions = { headers: options.headers || undefined, redirect: "manual" };
                runtime.configureRequestUrl(url, requestOptions);
                runtime.configureRequestOptions(requestOptions);
                this.doDownload(requestOptions, {
                    destination,
                    options,
                    onCancel,
                    callback: error => (error == null ? resolve(destination) : reject(error)),
                    responseHandler: null,
                }, 0);
            });
        }
    }
    return new NodeHttpExecutor();
}

let scratch = "";

beforeEach(() => {
    files = new Map();
    asked = [];
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), "nls-signed-feed-"));
    // What a packaged Studio carries in resources/; only the cache folder's name is read from it.
    fs.writeFileSync(path.join(scratch, "app-update.yml"), "provider: generic\nurl: http://127.0.0.1:9/\nupdaterCacheDirName: nls-signed-feed-test\n");
});

afterEach(() => {
    fs.rmSync(scratch, { recursive: true, force: true });
});

/** A real updater for an installed 1.0.0, reading the served directory the way Studio's does. */
function updaterOn(platform: "win32" | "darwin" = "win32") {
    const updater = new NsisUpdater(undefined, {
        version: "1.0.0",
        name: "nls-signed-feed-test",
        isPackaged: true,
        appUpdateConfigPath: path.join(scratch, "app-update.yml"),
        userDataPath: scratch,
        baseCachePath: path.join(scratch, "cache"),
        whenReady: () => Promise.resolve(),
        relaunch: () => undefined,
        quit: () => undefined,
        onQuit: () => undefined,
    } as never);
    const internals = updater as unknown as { httpExecutor: unknown; _testOnlyOptions: unknown };
    internals.httpExecutor = nodeExecutor();
    // The platform decides which manifest is read; no old installer exists to download a delta against.
    internals._testOnlyOptions = { platform, isUseDifferentialDownload: false };
    updater.logger = null;
    // As in Studio: the updater downloads only when told to.
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    const found: string[] = [];
    updater.on("update-available", info => found.push(info.version));
    // The rejected check is what the cases read; an unlistened "error" event would throw instead.
    updater.on("error", () => undefined);
    updater.setFeedURL(releaseDirectoryFeed(`${origin}${DIRECTORY}`));
    return { updater, found };
}

/** Why a check was refused, or null when it was not. */
async function refusalOf(run: Promise<unknown>): Promise<UpdateSignatureError | null> {
    try {
        await run;
        return null;
    } catch (error) {
        if (error instanceof UpdateSignatureError) {
            return error;
        }
        throw error;
    }
}

describe("an update from a release directory", () => {
    const installer = randomBytes(96 * 1024);
    const manifest = manifestFor(INSTALLER, installer);

    it("is found and downloaded when its manifest is signed by a trusted key", async () => {
        files.set("latest.yml", manifest).set("latest.yml.sig", release.sign(manifest)).set(INSTALLER, installer);
        const { updater, found } = updaterOn();

        const check = await updater.checkForUpdates();
        expect(check?.isUpdateAvailable).toBe(true);
        expect(found).toEqual([VERSION]);
        // The check itself reads the manifest and its signature, and nothing else.
        expect(asked).toEqual(["latest.yml", "latest.yml.sig"]);

        const [downloaded] = await updater.downloadUpdate();
        expect(fs.readFileSync(downloaded).equals(installer)).toBe(true);
        expect(asked).toContain(INSTALLER);
    });

    it("is accepted under either key while two are trusted, and from a file signed with both", async () => {
        const next = createTestManifestSigner();
        const trusted = UPDATE_MANIFEST_PUBLIC_KEYS as string[];
        trusted.push(next.publicKey);
        try {
            for (const signature of [release.sign(manifest), next.sign(manifest), `${stranger.sign(manifest)}${next.sign(manifest)}`]) {
                files = new Map<string, string | Buffer>([["latest.yml", manifest], ["latest.yml.sig", signature]]);
                const check = await updaterOn().updater.checkForUpdates();
                expect(check?.isUpdateAvailable).toBe(true);
            }
        } finally {
            trusted.pop();
        }
    });

    it("reads and checks the macOS manifest on macOS", async () => {
        const zip = randomBytes(1024);
        const macManifest = manifestFor(MAC_ZIP, zip);
        files.set("latest-mac.yml", macManifest).set("latest-mac.yml.sig", release.sign(macManifest)).set(MAC_ZIP, zip);
        // The Windows manifest beside it is deliberately unsigned: it is not the one this host reads.
        files.set("latest.yml", manifest);

        const check = await updaterOn("darwin").updater.checkForUpdates();
        expect(check?.isUpdateAvailable).toBe(true);
        expect(asked).toEqual(["latest-mac.yml", "latest-mac.yml.sig"]);

        files.set("latest-mac.yml.sig", stranger.sign(macManifest));
        const refusal = await refusalOf(updaterOn("darwin").updater.checkForUpdates());
        expect(refusal?.reason).toBe("mismatch");
    });

    const forged = manifest.replace(/sha512: .+/g, `sha512: ${createHash("sha512").update("another installer").digest("base64")}`);
    const refused: Array<{ name: string; manifest: string; signature: string | null; reason: UpdateSignatureError["reason"] }> = [
        { name: "a manifest changed after it was signed", manifest: forged, signature: release.sign(manifest), reason: "mismatch" },
        { name: "a signature changed after it was made", manifest, signature: release.sign(manifest).replace(/^./, first => (first === "A" ? "B" : "A")), reason: "mismatch" },
        { name: "a signature by a key this build does not trust", manifest: forged, signature: stranger.sign(forged), reason: "mismatch" },
        { name: "no signature", manifest: forged, signature: null, reason: "missing" },
        { name: "a signature file that is not a signature", manifest, signature: "<html><body>Not Found</body></html>", reason: "malformed" },
        // electron-updater reads an empty answer as no answer, so this is the same as no file.
        { name: "an empty signature file", manifest, signature: "", reason: "missing" },
    ];

    for (const scenario of refused) {
        it(`is refused before any download: ${scenario.name}`, async () => {
            files.set("latest.yml", scenario.manifest).set(INSTALLER, installer);
            if (scenario.signature !== null) {
                files.set("latest.yml.sig", scenario.signature);
            }
            const { updater, found } = updaterOn();

            const refusal = await refusalOf(updater.checkForUpdates());
            expect(refusal?.reason).toBe(scenario.reason);
            expect(refusal?.manifestUrl).toBe(`${origin}${DIRECTORY}/latest.yml`);
            // No version was announced, and asking for the download anyway has nothing to download.
            expect(found).toEqual([]);
            await expect(updater.downloadUpdate()).rejects.toThrow();
            expect(asked).toEqual(["latest.yml", "latest.yml.sig"]);
        });
    }

    it("is refused by a build that trusts no key at all", async () => {
        files.set("latest.yml", manifest).set("latest.yml.sig", release.sign(manifest)).set(INSTALLER, installer);
        const trusted = UPDATE_MANIFEST_PUBLIC_KEYS as string[];
        const kept = trusted.splice(0);
        try {
            const refusal = await refusalOf(updaterOn().updater.checkForUpdates());
            expect(refusal?.reason).toBe("no-keys");
            expect(asked).not.toContain(INSTALLER);
        } finally {
            trusted.push(...kept);
        }
    });

    it("reports a signature the server failed to serve as that failure, not as a missing signature", async () => {
        files.set("latest.yml", manifest).set(INSTALLER, installer);
        const { updater } = updaterOn();
        const executor = (updater as unknown as { httpExecutor: { request: (options: { path?: string }, ...rest: unknown[]) => Promise<string | null> } }).httpExecutor;
        const request = executor.request.bind(executor);
        executor.request = (options, ...rest) => options.path?.endsWith(".sig")
            ? Promise.reject(Object.assign(new Error("HTTP error: 502"), { statusCode: 502 }))
            : request(options, ...rest);

        await expect(updater.checkForUpdates()).rejects.toThrow("502");
        expect(asked).not.toContain(INSTALLER);
    });
});
