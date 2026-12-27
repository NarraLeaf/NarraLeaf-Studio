import { constants as bufferConstants } from "buffer";
import { execFileSync, spawnSync } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { isPackedPayload, packBuffer, privateBindingsAvailable, wrapPackKey } from "@narraleaf/bindings";
import { parseBinaryManifest } from "./axml";
import { parseArscPackageNames } from "./arsc";
import { verifyApkV2 } from "./apkSigningV2";
import { verifyJarSignature } from "./jarSigning";
import { validateMobileShellManifest, type MobileShellManifest } from "./mobileShellManifest";
import { MAX_PAYLOAD_BYTES, payloadExceedsLimit, runMobileRepack } from "./runMobileRepack";
import { generateSigningIdentity } from "./signingIdentity";
import {
    ANDROID_KEYSTORE_ALIAS,
    ANDROID_KEYSTORE_PASSWORD,
    ANDROID_RELEASE_JKS_SHA256,
    ANDROID_RELEASE_P12_SHA256,
    ANDROID_RELEASE_P12_SUBJECT,
    APPLE_IDENTITY_PASSWORD,
    APPLE_PROFILE_BUNDLE_ID,
    androidReleaseJks,
    androidReleaseP12,
    appleIdentityP12,
    appleProvisioningProfile,
} from "./signingFixtures";
import {
    findMisalignedStoredEntries,
    parseZipIndex,
    readEntryBytes,
    readLocalEntryDataSpan,
    ZIP_METHOD_STORE,
    type ZipIndexEntry,
} from "./zipModel";
import type { GameBuildWorkerMobileJob } from "../protocol";

/**
 * The golden test for the mobile repack: the real, CI-built shell templates -
 * not synthetic fixtures - carrying a real payload, with every claim read back
 * out of the produced package by an independent parser.
 *
 * The synthetic fixtures elsewhere pin the patchers' behaviour on inputs we
 * construct; this pins the one thing they cannot - that the templates the
 * shell repo actually ships satisfy the contract Studio enforces, end to end.
 */

const TEMPLATE_DIR = path.resolve(__dirname, "../../../../node_modules/@narraleaf/studio-shell");
const MTIME = new Date(Date.UTC(2020, 0, 1));

const tempDirs: string[] = [];

afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

async function readManifest(): Promise<MobileShellManifest> {
    return validateMobileShellManifest(JSON.parse(await fs.readFile(path.join(TEMPLATE_DIR, "manifest.json"), "utf8")));
}

/** A compiled-site stand-in: the files a real web export always has. */
async function makeSiteDir(): Promise<string> {
    const dir = await tempDir("nls-site-");
    await fs.writeFile(path.join(dir, "index.html"), "<!doctype html><title>web variant</title>");
    await fs.writeFile(path.join(dir, "web.js"), "/* bridge */");
    await fs.writeFile(path.join(dir, "renderer.js"), "/* renderer */");
    await fs.mkdir(path.join(dir, "assets"), { recursive: true });
    await fs.writeFile(path.join(dir, "assets", "bgm.ogg"), Buffer.alloc(4096, 7));
    await fs.mkdir(path.join(dir, "plugin-api"), { recursive: true });
    await fs.writeFile(path.join(dir, "plugin-api", "runtime.js"), "export const x = 1;");
    return dir;
}

/**
 * How long the sealed mobile entry document is. The override cannot be read back out of the
 * container here, but a sealed file is exactly as long as its plaintext plus the container's own
 * framing, and the mobile document is a different length from the web one it replaces - so the
 * length says which of the two went in.
 */
function sealedIndexLength(job: GameBuildWorkerMobileJob): number {
    return packBuffer(Buffer.from(job.indexHtmlOverride, "utf8"), job.contentKey).length;
}

async function makeJob(overrides: Partial<GameBuildWorkerMobileJob> = {}): Promise<GameBuildWorkerMobileJob> {
    const templateManifest = await readManifest();
    // A key of the kind the manager mints per build; its value is beside the point here. The
    // manager writes the same key into shell-config, mirrored below so the worker-level test
    // reflects the real job it is handed.
    const contentKey = wrapPackKey(Buffer.alloc(32, 1));
    return {
        sourceDir: await makeSiteDir(),
        contentKey,
        templateManifest,
        productName: "My Game",
        appDirBaseName: "My Game",
        orientation: "landscape",
        indexHtmlOverride: "<!doctype html><title>mobile variant</title>",
        shellConfigJson: JSON.stringify({ schemaVersion: 1, orientation: "landscape", backgroundColor: "#000000", contentKey }),
        android: {
            templateApkPath: path.join(TEMPLATE_DIR, templateManifest.android.template),
            outputs: { apk: "MyGame-1.2.3-android.apk", aab: "MyGame-1.2.3-android.aab" },
            applicationId: "com.example.mygame",
            versionName: "1.2.3",
            versionCode: 1_002_003,
            signingIdentity: generateSigningIdentity(),
        },
        ios: {
            templateAppZipPath: path.join(TEMPLATE_DIR, templateManifest.ios.template),
            outputName: "MyGame-1.2.3-ios.ipa",
            bundleId: "com.example.mygame",
            shortVersionString: "1.2.3",
            bundleVersion: "1.2.3",
        },
        ...overrides,
    };
}

const privateBindings = privateBindingsAvailable();
const logs: string[] = [];
const log = (level: string, message: string) => void logs.push(`${level}: ${message}`);

/**
 * The system's `unzip`, or null on a Windows machine that has none.
 *
 * Windows alone may go without: a PowerShell session does not have Git's tools on its PATH, so the
 * copy that comes with the Git in use is looked for beside it. Everywhere else, CI included, a missing
 * `unzip` fails the test that asks for it.
 */
function findUnzip(): string | null {
    if (process.platform !== "win32") {
        return "unzip";
    }
    const git = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout?.trim();
    const candidates = ["unzip", ...(git ? [path.resolve(git, "../../../usr/bin/unzip.exe")] : [])];
    return candidates.find(candidate => spawnSync(candidate, ["-v"]).status === 0) ?? null;
}

describe.skipIf(!privateBindings)("runMobileRepack against the real shell templates", () => {
    it("produces an installable APK carrying the game and the target identity", async () => {
        const job = await makeJob();
        const outputDir = await tempDir("nls-out-");

        const artifacts = await runMobileRepack(job, outputDir, log, MTIME);

        expect(artifacts).toContain(path.join(outputDir, "MyGame-1.2.3-android.apk"));
        const apk = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));

        // The signature is what makes it installable at all; verify with the
        // independent checker rather than trusting the signer's own word.
        expect(verifyApkV2(apk)).toEqual(expect.objectContaining({ verified: true }));

        // Identity, read back out of the binary manifest.
        const index = parseZipIndex(apk);
        const manifestEntry = index.entries.find(entry => entry.name === "AndroidManifest.xml");
        const axml = parseBinaryManifest(readEntryBytes(apk, manifestEntry!));
        expect(axml.packageName).toBe("com.example.mygame");
        expect(axml.label).toBe("My Game");
        expect(axml.versionCode).toBe(1_002_003);
        expect(axml.versionName).toBe("1.2.3");

        // The resource table's package must be renamed in lockstep, or the app
        // resolves resources against a package that no longer exists.
        const arscEntry = index.entries.find(entry => entry.name === "resources.arsc")!;
        expect(parseArscPackageNames(readEntryBytes(apk, arscEntry))).toEqual(["com.example.mygame"]);

        // API 30+ refuses to install unless resources.arsc is stored + aligned.
        expect(arscEntry.method).toBe(ZIP_METHOD_STORE);
        expect(findMisalignedStoredEntries(apk, 4)).toEqual([]);

        // The payload, under the manifest's declared root.
        const { wwwRoot, shellConfigPath } = job.templateManifest.android;
        const names = index.entries.map(entry => entry.name);
        expect(names).toContain(`${wwwRoot}assets/bgm.ogg`);
        expect(names).toContain(`${wwwRoot}plugin-api/runtime.js`);
        expect(names).toContain(shellConfigPath);

        // The whole payload is in the container (all-or-nothing, as the shell assumes), checked
        // with an independent parser reading the real entry bytes back out of the APK - and a known
        // plaintext file is not shipped as its plaintext.
        const wwwEntries = index.entries.filter(entry => entry.name.startsWith(wwwRoot) && !entry.name.endsWith("/"));
        expect(wwwEntries.length).toBeGreaterThan(0);
        for (const entry of wwwEntries) {
            expect(isPackedPayload(readEntryBytes(apk, entry)), entry.name).toBe(true);
        }
        const bgm = readEntryBytes(apk, index.entries.find(entry => entry.name === `${wwwRoot}assets/bgm.ogg`)!);
        expect(Buffer.compare(bgm, Buffer.alloc(4096, 7))).not.toBe(0);

        // The mobile entry document replaces the web one, inside the container like the rest.
        const indexEntry = index.entries.find(entry => entry.name === `${wwwRoot}index.html`)!;
        expect(readEntryBytes(apk, indexEntry).toString("utf8")).not.toContain("mobile variant");
        expect(readEntryBytes(apk, indexEntry).length).toBe(sealedIndexLength(job));

        // shell-config.json stays plain: it is the bootstrap the shell reads before it can decode,
        // and it carries the key it decodes with.
        const cfgBytes = readEntryBytes(apk, index.entries.find(entry => entry.name === shellConfigPath)!);
        expect(isPackedPayload(cfgBytes)).toBe(false);
        expect(JSON.parse(cfgBytes.toString("utf8")).contentKey).toBe(job.contentKey);
    });

    it("stores every payload entry uncompressed and 4-byte aligned, because the shell opens each with openFd", async () => {
        // The shell asks AssetManager.openFd for the length of every file it serves from wwwRoot,
        // and openFd throws on a deflated entry; the shell turns that into a 404, so one deflated
        // index.html is a game that never starts. The site deliberately has the text files the
        // extension table would otherwise deflate (.html, .js), at the real template's offsets.
        const job = await makeJob();
        job.android!.outputs = { apk: "MyGame-1.2.3-android.apk" };
        const outputDir = await tempDir("nls-out-");
        await runMobileRepack(job, outputDir, log, MTIME);
        const apk = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));

        const { wwwRoot } = job.templateManifest.android;
        const payload = parseZipIndex(apk).entries.filter(entry => entry.name.startsWith(wwwRoot) && !entry.isDirectory);
        expect(payload.map(entry => entry.name)).toEqual(expect.arrayContaining([
            `${wwwRoot}index.html`, `${wwwRoot}web.js`, `${wwwRoot}renderer.js`, `${wwwRoot}plugin-api/runtime.js`,
        ]));
        for (const entry of payload) {
            // Both headers: the central directory is what the platform indexes, the local header
            // is what a reader seeking to the data sees.
            expect(entry.method, entry.name).toBe(ZIP_METHOD_STORE);
            expect(apk.readUInt16LE(entry.localHeaderOffset + 8), entry.name).toBe(ZIP_METHOD_STORE);
            expect(entry.compressedSize, entry.name).toBe(entry.uncompressedSize);
            // Aligned as zipalign would, and still so after v2 signing moved nothing.
            expect(readLocalEntryDataSpan(apk, entry).start % 4, entry.name).toBe(0);
        }
        expect(verifyApkV2(apk).verified).toBe(true);
    });

    it("produces an AAB beside the APK, signed by the same identity", async () => {
        const job = await makeJob();
        const outputDir = await tempDir("nls-out-");

        const artifacts = await runMobileRepack(job, outputDir, log, MTIME);

        // Two packages out of one Android target - that is the shape the format
        // decision buys, and the thing a second target would have prevented.
        expect(artifacts).toContain(path.join(outputDir, "MyGame-1.2.3-android.apk"));
        expect(artifacts).toContain(path.join(outputDir, "MyGame-1.2.3-android.aab"));

        const aab = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.aab"));
        const apk = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));

        // The bundle layout: proto resources, no binary leftovers. bundletool
        // rejects a bundle carrying resources.arsc, and so should we.
        const names = parseZipIndex(aab).entries.map(entry => entry.name);
        expect(names).toContain("BundleConfig.pb");
        expect(names).toContain("base/manifest/AndroidManifest.xml");
        expect(names).toContain("base/resources.pb");
        expect(names).not.toContain("resources.arsc");
        expect(names).not.toContain("AndroidManifest.xml");

        // The payload lands under the bundle's assets root, not the APK's.
        const { wwwRoot, shellConfigPath } = job.templateManifest.android;
        expect(names).toContain(`base/${wwwRoot}assets/bgm.ogg`);
        expect(names).toContain(`base/${shellConfigPath}`);

        // Signed with the JAR scheme Play reads, by the same certificate that
        // v2-signed the APK: one keystore, two encodings.
        const jar = verifyJarSignature(aab);
        expect(jar.verified).toBe(true);
        expect(jar.certificateChainDer[0].toString("base64"))
            .toBe(job.android!.signingIdentity.certificateDerBase64);
        expect(verifyApkV2(apk).verified).toBe(true);
    });

    it("builds only the format that was asked for", async () => {
        const job = await makeJob();
        job.android!.outputs = { aab: "MyGame-1.2.3-android.aab" };
        const outputDir = await tempDir("nls-out-");

        const artifacts = await runMobileRepack(job, outputDir, log, MTIME);

        expect(artifacts).toContain(path.join(outputDir, "MyGame-1.2.3-android.aab"));
        expect(artifacts).not.toContain(path.join(outputDir, "MyGame-1.2.3-android.apk"));
        await expect(fs.access(path.join(outputDir, "MyGame-1.2.3-android.apk"))).rejects.toThrow();
    });

    it("an external unzip confirms the payload is in the container and shell-config is plain", async ctx => {
        // The judge is the system `unzip`, not Studio's own zip parser or its container detector: a
        // bug that made both the writer and the reader agree on plaintext would still be caught.
        const unzip = findUnzip();
        if (!unzip) {
            return ctx.skip("no unzip on PATH or beside Git: the external check did not run");
        }
        const marker = Buffer.alloc(4096, 7); // the bgm.ogg bytes makeSiteDir writes
        const { wwwRoot, shellConfigPath } = (await readManifest()).android;
        const job = await makeJob();
        const outputDir = await tempDir("nls-out-");
        await runMobileRepack(job, outputDir, log, MTIME);
        const apkPath = path.join(outputDir, "MyGame-1.2.3-android.apk");

        const unzipEntry = (entry: string): Buffer =>
            execFileSync(unzip, ["-p", apkPath, entry], { maxBuffer: 64 * 1024 * 1024 });

        const bgm = unzipEntry(`${wwwRoot}assets/bgm.ogg`);
        expect(bgm.length).toBeGreaterThan(0);
        expect(Buffer.compare(bgm, marker)).not.toBe(0);
        expect(bgm.includes(marker)).toBe(false);
        // The bootstrap file is plain JSON and it carries the key: the container is a format the
        // package opens for itself, which is why nothing calls it protection.
        expect(JSON.parse(unzipEntry(shellConfigPath).toString("utf8")).contentKey).toBe(job.contentKey);
    });

    it("produces an IPA laid out as iOS expects, with the executable still executable", async () => {
        const job = await makeJob();
        const outputDir = await tempDir("nls-out-");

        await runMobileRepack(job, outputDir, log, MTIME);
        const ipa = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-ios.ipa"));
        const index = parseZipIndex(ipa);
        const names = index.entries.map(entry => entry.name);
        const appPrefix = "Payload/My Game.app/";

        // The .app is renamed to the product; the executable inside keeps the
        // template's name (CFBundleExecutable is not rewritten).
        const executable = index.entries.find(
            entry => entry.name === `${appPrefix}${job.templateManifest.ios.executableName}`,
        );
        expect(executable).toBeDefined();
        // 0755: an .app whose binary is not executable will not launch.
        expect(executable!.unixMode & 0o777).toBe(0o755);

        const plistEntry = index.entries.find(entry => entry.name === `${appPrefix}Info.plist`)!;
        const plist = readEntryBytes(ipa, plistEntry).toString("utf8");
        expect(plist).toContain("<string>com.example.mygame</string>");
        expect(plist).toContain("<string>My Game</string>");
        expect(plist).toContain("UIInterfaceOrientationLandscapeLeft");

        const wwwPrefix = `${appPrefix}${job.templateManifest.ios.wwwRoot}`;
        expect(names).toContain(`${wwwPrefix}assets/bgm.ogg`);
        expect(names).toContain(`${appPrefix}${job.templateManifest.ios.shellConfigPath}`);
        // The mobile entry document must replace the web one here too - the
        // APK asserting it does not prove the iOS path injects it.
        const indexEntry = index.entries.find(entry => entry.name === `${wwwPrefix}index.html`)!;
        expect(isPackedPayload(readEntryBytes(ipa, indexEntry))).toBe(true);
        expect(readEntryBytes(ipa, indexEntry).length).toBe(sealedIndexLength(job));
        // Symlinks would break signing and are forbidden by the contract.
        expect(index.entries.every(entry => (entry.unixMode & 0o170000) !== 0o120000)).toBe(true);
    });

    it("injects the site in a deterministic order regardless of directory order", async () => {
        // Reproducibility across machines rests on this: two hosts whose readdir
        // returns a different order must still produce identical bytes, which
        // comparing two runs on one machine can never show.
        const job = await makeJob();
        const outputDir = await tempDir("nls-out-");
        await runMobileRepack(job, outputDir, log, MTIME);
        const apk = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));
        const wwwRoot = job.templateManifest.android.wwwRoot;
        const injected = parseZipIndex(apk).entries
            .map(entry => entry.name)
            .filter(name => name.startsWith(wwwRoot));
        expect(injected).toEqual([...injected].sort());
    });

    it("is reproducible up to the container's nonce: identical inputs differ only inside sealed payload bytes", async () => {
        // Guards the golden property the whole test rests on - if the layout drifted run to run, no
        // downstream assertion here would mean anything. The one thing that does differ is the
        // sealed payload: the container draws a fresh nonce per file, so the bytes inside those
        // entries are not the same twice, while their names, order, methods, times and lengths
        // are. Signature entries digest those bytes and follow them.
        const job = await makeJob();
        const [first, second] = [await tempDir("nls-out-"), await tempDir("nls-out-")];
        await runMobileRepack(job, first, log, MTIME);
        await runMobileRepack(job, second, log, MTIME);
        const shape = (entry: ZipIndexEntry) =>
            [entry.name, entry.method, entry.uncompressedSize, entry.dosTime, entry.dosDate, entry.unixMode];
        for (const name of ["MyGame-1.2.3-android.apk", "MyGame-1.2.3-android.aab", "MyGame-1.2.3-ios.ipa"]) {
            const a = await fs.readFile(path.join(first, name));
            const b = await fs.readFile(path.join(second, name));
            const [indexA, indexB] = [parseZipIndex(a), parseZipIndex(b)];
            expect(indexB.entries.map(shape), name).toEqual(indexA.entries.map(shape));
            for (const [at, entry] of indexA.entries.entries()) {
                if (entry.isDirectory) {
                    continue;
                }
                const [bytesA, bytesB] = [readEntryBytes(a, entry), readEntryBytes(b, indexB.entries[at])];
                if (isPackedPayload(bytesA) || entry.name.startsWith("META-INF/")) {
                    expect(bytesB.length, entry.name).toBe(bytesA.length);
                } else {
                    expect(bytesB.equals(bytesA), entry.name).toBe(true);
                }
            }
        }
        // Six real packages off the real templates; the default 5s holds when
        // this file runs alone and does not when the whole suite is loading the
        // machine, which reads as a flake rather than as the timeout it is.
    }, 60_000);

    it("packages one platform without the other", async () => {
        const job = await makeJob();
        delete job.ios;
        const outputDir = await tempDir("nls-out-");
        const artifacts = await runMobileRepack(job, outputDir, log, MTIME);
        expect(artifacts).toEqual([
            path.join(outputDir, "MyGame-1.2.3-android.apk"),
            path.join(outputDir, "MyGame-1.2.3-android.aab"),
        ]);
        await expect(fs.access(path.join(outputDir, "MyGame-1.2.3-ios.ipa"))).rejects.toThrow();
    });

    it("bounds the payload by what a Buffer can hold", () => {
        // The package is assembled in memory, so this is a real ceiling, not a
        // policy choice; a payload past it must be a clear error rather than an
        // allocation failure deep in the writer.
        expect(payloadExceedsLimit(MAX_PAYLOAD_BYTES)).toBe(false);
        expect(payloadExceedsLimit(MAX_PAYLOAD_BYTES + 1)).toBe(true);
        expect(MAX_PAYLOAD_BYTES).toBeLessThan(bufferConstants.MAX_LENGTH);
    });

    it("preserves an existing file beside the IPA when signing fails", async () => {
        const job = await makeJob();
        delete job.android;
        const outputDir = await tempDir("nls-out-");
        const existingPath = path.join(outputDir, `${job.ios!.outputName}.unsigned`);
        await fs.writeFile(existingPath, "existing author file");
        job.ios!.signing = {
            p12File: path.join(outputDir, "missing.p12"),
            p12Password: "",
            provisioningProfileFile: path.join(outputDir, "missing.mobileprovision"),
            toolPath: path.join(outputDir, "missing-zsign"),
        };

        await expect(runMobileRepack(job, outputDir, log, MTIME)).rejects.toThrow(/provisioning profile/i);
        expect(await fs.readFile(existingPath, "utf8")).toBe("existing author file");
        expect((await fs.readdir(outputDir)).sort()).toEqual([`${job.ios!.outputName}.unsigned`]);
    });

    it("refuses an icon slot the template does not have", async () => {
        // The manifest and the template disagreeing must fail, not silently
        // ship the placeholder icon the author tried to replace.
        const iconDir = await tempDir("nls-icon-");
        const iconPath = path.join(iconDir, "icon.png");
        await fs.writeFile(iconPath, Buffer.alloc(64));
        const job = await makeJob();
        job.android!.iconPngBySlot = { "res/mipmap-nonexistent/ic_launcher.png": iconPath };
        await expect(runMobileRepack(job, await tempDir("nls-out-"), log, MTIME))
            .rejects.toThrow(/not present in the template/);
    });
});

/**
 * The release-keystore fork. The question these answer is not "did signing
 * succeed" but "*whose* signature is on the package" - and the judge is
 * keytool's own SHA-256 of the certificate, recorded when the fixture keystore
 * was made, so a signature by anything else cannot pass.
 */
describe.skipIf(!privateBindings)("runMobileRepack with an author's release keystore", () => {
    /** The SHA-256 of the certificate the APK's v2 signature actually carries. */
    function signerFingerprint(apk: Buffer): string {
        const result = verifyApkV2(apk);
        expect(result.verified).toBe(true);
        return new crypto.X509Certificate(result.certificatesDer![0]).fingerprint256;
    }

    async function buildWithKeystore(keystore: Buffer, name: string): Promise<Buffer> {
        const materialDir = await tempDir("nls-keystore-");
        const keystoreFile = path.join(materialDir, name);
        await fs.writeFile(keystoreFile, keystore);

        const job = await makeJob();
        delete job.ios;
        job.android!.signing = {
            keystoreFile,
            alias: ANDROID_KEYSTORE_ALIAS,
            storePassword: ANDROID_KEYSTORE_PASSWORD,
            keyPassword: ANDROID_KEYSTORE_PASSWORD,
        };
        const outputDir = await tempDir("nls-out-");
        await runMobileRepack(job, outputDir, log, MTIME);
        return fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));
    }

    it("signs with the PKCS#12 keystore's key, not the machine identity", async () => {
        const apk = await buildWithKeystore(androidReleaseP12(), "release.p12");
        expect(signerFingerprint(apk)).toBe(ANDROID_RELEASE_P12_SHA256);
    });

    it("signs with a JKS keystore's key just as well", async () => {
        // Format is decided by the file's magic, not its extension - so the same
        // path has to work for the other container authors actually hold.
        const apk = await buildWithKeystore(androidReleaseJks(), "release.jks");
        expect(signerFingerprint(apk)).toBe(ANDROID_RELEASE_JKS_SHA256);
    });

    it("puts the release certificate's subject into the package", async () => {
        const apk = await buildWithKeystore(androidReleaseP12(), "release.p12");
        const certificate = new crypto.X509Certificate(verifyApkV2(apk).certificatesDer![0]);
        expect(certificate.subject).toContain(ANDROID_RELEASE_P12_SUBJECT);
    });

    it("uses the machine identity when no release keystore is configured", async () => {
        const job = await makeJob();
        delete job.ios;
        const outputDir = await tempDir("nls-out-");
        await runMobileRepack(job, outputDir, log, MTIME);
        const apk = await fs.readFile(path.join(outputDir, "MyGame-1.2.3-android.apk"));

        const expected = new crypto.X509Certificate(
            Buffer.from(job.android!.signingIdentity.certificateDerBase64, "base64"),
        ).fingerprint256;
        expect(signerFingerprint(apk)).toBe(expected);
        // ...and that is emphatically not the release key.
        expect(signerFingerprint(apk)).not.toBe(ANDROID_RELEASE_P12_SHA256);
    });

    it("warns that switching identity breaks installing over an existing copy", async () => {
        // Android keys an installed app on package name and signature together.
        // Nobody guesses that from "App not installed", so the build has to say
        // it - loudly enough to be a warning, not a line of noise.
        logs.length = 0;
        await buildWithKeystore(androidReleaseP12(), "release.p12");
        const warnings = logs.filter(line => line.startsWith("warning:"));
        expect(warnings.some(line => /uninstall/.test(line))).toBe(true);
        expect(warnings.some(line => line.includes("App not installed"))).toBe(true);
        expect(logs.some(line => line.includes(ANDROID_RELEASE_P12_SHA256))).toBe(true);
        expect(logs.some(line => line.includes(ANDROID_KEYSTORE_ALIAS))).toBe(true);
    });

    it("never writes a password or a key into the log", async () => {
        logs.length = 0;
        await buildWithKeystore(androidReleaseP12(), "release.p12");
        expect(logs.some(line => line.includes(ANDROID_KEYSTORE_PASSWORD))).toBe(false);
        expect(logs.some(line => line.includes("PRIVATE KEY"))).toBe(false);
    });

    it("still detects tampering after release signing", async () => {
        // The reverse control for every assertion above: if the signature did
        // not actually cover the payload, matching the fingerprint would mean
        // nothing.
        // The payload is sealed, so the entry is found by name rather than by its plaintext, and
        // one byte of what the signature covers is flipped inside it.
        const apk = await buildWithKeystore(androidReleaseP12(), "release.p12");
        const { wwwRoot } = (await readManifest()).android;
        const entry = parseZipIndex(apk).entries.find(candidate => candidate.name === `${wwwRoot}assets/bgm.ogg`);
        expect(entry, "payload entry not found in the APK").toBeDefined();
        const { start } = readLocalEntryDataSpan(apk, entry!);
        const tampered = Buffer.from(apk);
        tampered[start + 64] ^= 0xff;
        expect(verifyApkV2(tampered).verified).toBe(false);
    });

    it("says which key it could not open, rather than failing anonymously", async () => {
        const materialDir = await tempDir("nls-keystore-");
        const keystoreFile = path.join(materialDir, "release.p12");
        await fs.writeFile(keystoreFile, androidReleaseP12());
        const job = await makeJob();
        delete job.ios;
        job.android!.signing = {
            keystoreFile,
            alias: ANDROID_KEYSTORE_ALIAS,
            storePassword: "wrong",
            keyPassword: "wrong",
        };
        await expect(runMobileRepack(job, await tempDir("nls-out-"), log, MTIME))
            .rejects.toThrow(/keystore password is incorrect/);
    });
});


