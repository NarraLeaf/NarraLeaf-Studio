import { spawnSync } from "node:child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_MANIFEST_PUBLIC_KEYS } from "./updateManifestKeys";
import {
    UpdateSignatureError,
    updateKeyFingerprint,
    updatePublicKey,
    verifyUpdateManifest,
    type UpdateSignatureFailure,
} from "./updateManifestSignature";
import { createTestManifestSigner } from "./updateManifestTestSigner";

const SCRIPT = path.resolve(__dirname, "../../../../../scripts/sign-update-manifest.mjs");
const KEYS_FILE = path.resolve(__dirname, "updateManifestKeys.ts");
const URL_OF_MANIFEST = "https://gitcode.com/NarraLeaf/NarraLeaf-Studio/releases/download/v2.1.0/latest.yml";

const MANIFEST = [
    "version: 2.1.0",
    "files:",
    "  - url: NarraLeaf-Studio-Setup-2.1.0-x64.exe",
    "    sha512: abc==",
    "    size: 338145602",
    "path: NarraLeaf-Studio-Setup-2.1.0-x64.exe",
    "sha512: abc==",
    "",
].join("\n");

const release = createTestManifestSigner();
const stranger = createTestManifestSigner();

function reasonOf(run: () => unknown): UpdateSignatureFailure | null {
    try {
        run();
        return null;
    } catch (error) {
        if (error instanceof UpdateSignatureError) {
            return error.reason;
        }
        throw error;
    }
}

describe("verifyUpdateManifest", () => {
    const check = (manifest: string | Uint8Array, signature: string | null, keys: readonly string[] = [release.publicKey]) =>
        reasonOf(() => verifyUpdateManifest(manifest, signature, URL_OF_MANIFEST, keys));

    it("accepts a manifest signed by a trusted key, and says which key", () => {
        expect(verifyUpdateManifest(MANIFEST, release.sign(MANIFEST), URL_OF_MANIFEST, [release.publicKey]))
            .toBe(updateKeyFingerprint(release.publicKey));
        // As text or as the bytes that were served: the same bytes are checked.
        expect(check(Buffer.from(MANIFEST, "utf8"), release.sign(MANIFEST))).toBeNull();
    });

    it("refuses a manifest that differs from the signed one by a single byte", () => {
        expect(check(MANIFEST.replace("abc==", "abd=="), release.sign(MANIFEST))).toBe("mismatch");
        expect(check(`${MANIFEST}\n`, release.sign(MANIFEST))).toBe("mismatch");
        expect(check(MANIFEST.replace(/\n/g, "\r\n"), release.sign(MANIFEST))).toBe("mismatch");
    });

    it("refuses a signature that was changed, and one made by a key that is not trusted", () => {
        const signature = release.sign(MANIFEST);
        const flipped = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
        expect(check(MANIFEST, flipped)).toBe("mismatch");
        expect(check(MANIFEST, stranger.sign(MANIFEST))).toBe("mismatch");
    });

    it("refuses a manifest with no signature, whatever it says", () => {
        expect(check(MANIFEST, null)).toBe("missing");
    });

    it("refuses a signature file that is anything but signature lines", () => {
        const good = release.sign(MANIFEST).trim();
        for (const malformed of [
            "",
            "\n\n",
            "not a signature",
            "<!DOCTYPE html><html><body>Not Found</body></html>",
            good.slice(0, -4),
            `${good}AAAA`,
            // One good line does not excuse a line that is not one.
            `${good}\nnot a signature\n`,
            Array.from({ length: 9 }, () => good).join("\n"),
        ]) {
            expect(check(MANIFEST, malformed), JSON.stringify(malformed.slice(0, 40))).toBe("malformed");
        }
    });

    it("reads signature lines however the file ends them", () => {
        const good = release.sign(MANIFEST).trim();
        expect(check(MANIFEST, good)).toBeNull();
        expect(check(MANIFEST, `${good}\r\n`)).toBeNull();
        expect(check(MANIFEST, `\n  ${good}  \n\n`)).toBeNull();
    });

    it("accepts any one line under any one trusted key, which is what lets a key be replaced", () => {
        const next = createTestManifestSigner();
        const both = `${release.sign(MANIFEST)}${next.sign(MANIFEST)}`;
        // A release signed with both is read by a build that knows only the old key, only the new, or both.
        expect(check(MANIFEST, both, [release.publicKey])).toBeNull();
        expect(check(MANIFEST, both, [next.publicKey])).toBeNull();
        expect(check(MANIFEST, both, [release.publicKey, next.publicKey])).toBeNull();
        // A build that trusts both reads a release signed with either alone.
        expect(check(MANIFEST, release.sign(MANIFEST), [release.publicKey, next.publicKey])).toBeNull();
        expect(check(MANIFEST, next.sign(MANIFEST), [release.publicKey, next.publicKey])).toBeNull();
        // And a build from before the new key refuses a release signed with the new key alone.
        expect(check(MANIFEST, next.sign(MANIFEST), [release.publicKey])).toBe("mismatch");
    });

    it("refuses everything when the build has no key", () => {
        expect(check(MANIFEST, release.sign(MANIFEST), [])).toBe("no-keys");
        expect(check(MANIFEST, null, [])).toBe("no-keys");
    });

    it("names the manifest and its host in the refusal", () => {
        try {
            verifyUpdateManifest(MANIFEST, null, URL_OF_MANIFEST, [release.publicKey]);
            expect.unreachable();
        } catch (error) {
            expect(error).toBeInstanceOf(UpdateSignatureError);
            expect((error as UpdateSignatureError).host).toBe("gitcode.com");
            expect((error as UpdateSignatureError).message).toContain(URL_OF_MANIFEST);
        }
    });
});

describe("the update keys compiled into Studio", () => {
    it("are each a 32-byte Ed25519 key, listed once, and few", () => {
        for (const key of UPDATE_MANIFEST_PUBLIC_KEYS) {
            expect(() => updatePublicKey(key), key).not.toThrow();
        }
        expect(new Set(UPDATE_MANIFEST_PUBLIC_KEYS).size).toBe(UPDATE_MANIFEST_PUBLIC_KEYS.length);
        // The current key and, while one is being replaced, its successor.
        expect(UPDATE_MANIFEST_PUBLIC_KEYS.length).toBeLessThanOrEqual(3);
    });

    it("refuses a list entry that is not a key", () => {
        expect(() => updatePublicKey("not a key")).toThrow(TypeError);
        expect(() => updatePublicKey(Buffer.alloc(31).toString("base64"))).toThrow(TypeError);
    });

    it("are the keys the signing tool reads out of the same file", async () => {
        // A computed specifier: the script is plain JavaScript outside the TypeScript projects.
        const script = await import(pathToFileURL(SCRIPT).href) as { parseTrustedKeys: (source: string) => string[] };
        expect(script.parseTrustedKeys(fs.readFileSync(KEYS_FILE, "utf8"))).toEqual([...UPDATE_MANIFEST_PUBLIC_KEYS]);

        const listed = [
            "export const UPDATE_MANIFEST_PUBLIC_KEYS: readonly string[] = [",
            `    "${release.publicKey}", // the current key`,
            "    // being introduced:",
            `    '${stranger.publicKey}'`,
            "];",
        ].join("\r\n");
        expect(script.parseTrustedKeys(listed)).toEqual([release.publicKey, stranger.publicKey]);
        expect(() => script.parseTrustedKeys(listed.replace(release.publicKey, "AAAA"))).toThrow();
        expect(() => script.parseTrustedKeys("export const SOMETHING_ELSE = [];")).toThrow();
    });
});

describe("scripts/sign-update-manifest.mjs", () => {
    let dir = "";
    let keyFile = "";
    let manifestFile = "";

    /** Run the script as the owner would, with no terminal attached. */
    function run(...args: string[]) {
        const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
        return { status: result.status, stdout: result.stdout, stderr: result.stderr, output: `${result.stdout}${result.stderr}` };
    }

    const pem = (signer: typeof release, passphrase?: string) => signer.privateKey.export(
        passphrase === undefined
            ? { type: "pkcs8", format: "pem" }
            : { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase },
    ) as string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "nls-sign-manifest-"));
        keyFile = path.join(dir, "release-key.pem");
        manifestFile = path.join(dir, "latest.yml");
        fs.writeFileSync(keyFile, pem(release));
        fs.writeFileSync(manifestFile, MANIFEST);
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it("prints the line for updateManifestKeys.ts, and nothing of the private key", () => {
        const result = run("public-key", "--key", keyFile);
        expect(result.status).toBe(0);
        expect(result.stdout.trim()).toBe(`"${release.publicKey}", // ${updateKeyFingerprint(release.publicKey)}`);
    });

    it("writes a signature Studio accepts, beside the manifest and nowhere else", () => {
        const macManifest = path.join(dir, "latest-mac.yml");
        fs.writeFileSync(macManifest, MANIFEST.replace(/Setup-2\.1\.0-x64\.exe/g, "2.1.0-arm64-mac.zip"));
        const result = run("sign", "--key", keyFile, "--public-key", release.publicKey, manifestFile, macManifest);

        expect(result.status, result.output).toBe(0);
        expect(fs.readdirSync(dir).sort()).toEqual(["latest-mac.yml", "latest-mac.yml.sig", "latest.yml", "latest.yml.sig", "release-key.pem"]);
        for (const file of [manifestFile, macManifest]) {
            const signature = fs.readFileSync(`${file}.sig`, "utf8");
            expect(reasonOf(() => verifyUpdateManifest(fs.readFileSync(file), signature, URL_OF_MANIFEST, [release.publicKey]))).toBeNull();
        }
        // One manifest's signature is not the other's.
        expect(reasonOf(() => verifyUpdateManifest(fs.readFileSync(macManifest), fs.readFileSync(`${manifestFile}.sig`, "utf8"), URL_OF_MANIFEST, [release.publicKey]))).toBe("mismatch");
        // The key is where it was, as it was, and none of it reached the output.
        expect(fs.readFileSync(keyFile, "utf8")).toBe(pem(release));
        const secret = pem(release).split("\n")[1];
        expect(result.output).not.toContain(secret);
        expect(fs.readFileSync(`${manifestFile}.sig`, "utf8")).not.toContain(secret);
    });

    it("signs with two keys at once, for the release that carries a key over to its successor", () => {
        const nextKeyFile = path.join(dir, "next-key.pem");
        fs.writeFileSync(nextKeyFile, pem(stranger));
        const result = run("sign", "--key", keyFile, "--key", nextKeyFile, "--public-key", release.publicKey, manifestFile);

        expect(result.status, result.output).toBe(0);
        const signature = fs.readFileSync(`${manifestFile}.sig`, "utf8");
        expect(signature.trim().split("\n")).toHaveLength(2);
        expect(reasonOf(() => verifyUpdateManifest(MANIFEST, signature, URL_OF_MANIFEST, [release.publicKey]))).toBeNull();
        expect(reasonOf(() => verifyUpdateManifest(MANIFEST, signature, URL_OF_MANIFEST, [stranger.publicKey]))).toBeNull();
    });

    it("refuses to sign with a key Studio does not trust, and writes nothing", () => {
        const result = run("sign", "--key", keyFile, "--public-key", stranger.publicKey, manifestFile);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("Studio does not trust this key");
        expect(fs.existsSync(`${manifestFile}.sig`)).toBe(false);
    });

    it("verifies as Studio does: yes to what it signed, no once the manifest or the signature changes", () => {
        fs.writeFileSync(`${manifestFile}.sig`, release.sign(MANIFEST));
        const good = run("verify", "--public-key", release.publicKey, manifestFile);
        expect(good.status, good.output).toBe(0);
        expect(good.stdout).toContain(`signed by ${updateKeyFingerprint(release.publicKey)}`);

        expect(run("verify", "--public-key", stranger.publicKey, manifestFile).status).toBe(1);

        fs.writeFileSync(manifestFile, MANIFEST.replace("abc==", "abd=="));
        const tampered = run("verify", "--public-key", release.publicKey, manifestFile);
        expect(tampered.status).toBe(1);
        expect(tampered.stderr).toContain("REFUSED");

        fs.rmSync(`${manifestFile}.sig`);
        expect(run("verify", "--public-key", release.publicKey, manifestFile).stderr).toContain("no signature file");
    });

    it("asks for a passphrase only on a terminal, and says so when there is none", () => {
        fs.writeFileSync(keyFile, pem(release, "correct horse"));
        const result = run("sign", "--key", keyFile, "--public-key", release.publicKey, manifestFile);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("no terminal to ask for its passphrase");
        expect(fs.existsSync(`${manifestFile}.sig`)).toBe(false);
    });

    it("refuses a key that is not Ed25519, and a file that is not a key, without echoing either", () => {
        // Shaped like a key file and holding none: the body is the text "not a key". Put together
        // here so that nothing in this repository reads as a key to a secret scanner.
        const label = "PRIVATE KEY";
        const body = Buffer.from("not a key").toString("base64");
        fs.writeFileSync(keyFile, `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`);
        const result = run("public-key", "--key", keyFile);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("is not a private key this can read");
        expect(result.output).not.toContain(body);
    });

    it("lists the trusted keys, and with --require fails when there are none", () => {
        const listed = run("keys", "--public-key", release.publicKey, "--require");
        expect(listed.status).toBe(0);
        expect(listed.stdout.trim()).toBe(`${updateKeyFingerprint(release.publicKey)}  ${release.publicKey}`);

        // Against this checkout's own list: the gate release.yml runs before it builds a release.
        const own = run("keys", "--require");
        expect(own.status).toBe(UPDATE_MANIFEST_PUBLIC_KEYS.length === 0 ? 1 : 0);
        expect(own.stdout.trim().split("\n").filter(Boolean)).toHaveLength(UPDATE_MANIFEST_PUBLIC_KEYS.length);
    });
});
