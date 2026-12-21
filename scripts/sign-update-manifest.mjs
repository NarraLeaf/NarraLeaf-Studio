#!/usr/bin/env node
/**
 * Sign the update manifests of a release, on the machine that holds the private key.
 *
 *   node scripts/sign-update-manifest.mjs sign --key <private key> latest.yml latest-mac.yml
 *   node scripts/sign-update-manifest.mjs verify latest.yml latest-mac.yml
 *   node scripts/sign-update-manifest.mjs public-key --key <private key>
 *   node scripts/sign-update-manifest.mjs keys [--require]
 *
 * An installed Studio reads nothing from a release whose manifest is not signed by a key compiled
 * into it (src/main/app/application/managers/updateManifestSignature.ts says why). This is the
 * other half: it writes `<manifest>.sig` beside each manifest, and those files are attached to the
 * release with the manifests.
 *
 * `sign` writes one Ed25519 signature over the manifest's exact bytes, in base64, per `--key`.
 * Giving `--key` twice signs with both, which is how a release is made readable both by versions
 * that know only the old key and by versions that know only the new one. It refuses to sign when
 * none of the keys given is one Studio trusts, since no installed copy would accept the result,
 * and it checks what it wrote before it says so.
 *
 * `verify` checks each manifest against the `.sig` beside it, exactly as Studio will.
 *
 * `public-key` prints the line that goes into updateManifestKeys.ts for a private key.
 *
 * `keys` prints the keys this checkout's Studio trusts; with `--require` it fails when there are
 * none, which is what release.yml asks before it builds a release.
 *
 * "The keys Studio trusts" are read from updateManifestKeys.ts in this checkout. `--public-key
 * <base64>` (repeatable) names them instead, for checking a key that is not in the file yet.
 *
 * The private key is a PKCS#8 PEM file, as `openssl genpkey -algorithm ed25519` writes it, and may
 * be encrypted with a passphrase, which is then asked for on the terminal. It is read from the path
 * given and used in memory. This script never prints it, never copies it and never writes it
 * anywhere; it has no command that creates one. It needs nothing but Node: no packages, no network.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEYS_FILE = path.join(ROOT, "src/main/app/application/managers/updateManifestKeys.ts");

/** The same shapes updateManifestSignature.ts accepts; a test holds the two files to each other. */
export const SIGNATURE_SUFFIX = ".sig";
const SIGNATURE_LINE = /^[A-Za-z0-9+/]{86}==$/;
const PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MAX_SIGNATURES = 8;

/** The public keys listed in the text of updateManifestKeys.ts. */
export function parseTrustedKeys(source) {
    const list = /UPDATE_MANIFEST_PUBLIC_KEYS[^=]*=\s*\[([\s\S]*?)\]/.exec(source);
    if (!list) {
        throw new Error("updateManifestKeys.ts no longer declares UPDATE_MANIFEST_PUBLIC_KEYS as a bracketed list.");
    }
    const keys = [];
    for (const line of list[1].split(/\r?\n/)) {
        const code = line.replace(/\/\/.*$/, "").trim();
        if (!code) {
            continue;
        }
        const entry = /^(["'])([^"']*)\1,?$/.exec(code);
        if (!entry || !PUBLIC_KEY.test(entry[2])) {
            throw new Error(`updateManifestKeys.ts has an entry that is not a 32-byte base64 key on a line of its own: ${code}`);
        }
        keys.push(entry[2]);
    }
    return keys;
}

function fingerprint(encodedPublicKey) {
    return crypto.createHash("sha256").update(Buffer.from(encodedPublicKey, "base64")).digest("hex").slice(0, 8);
}

function publicKeyObject(encodedPublicKey) {
    return crypto.createPublicKey({
        key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(encodedPublicKey, "base64")]),
        format: "der",
        type: "spki",
    });
}

/** The 32 raw bytes of a private key's public half, in base64. */
function encodedPublicKeyOf(privateKey) {
    return crypto.createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
}

/** Read a passphrase from the terminal without showing it. */
function askPassphrase(question) {
    return new Promise((resolve, reject) => {
        const input = process.stdin;
        if (!input.isTTY) {
            reject(new Error("The private key is encrypted and there is no terminal to ask for its passphrase on."));
            return;
        }
        process.stderr.write(question);
        input.setRawMode(true);
        input.resume();
        input.setEncoding("utf8");
        let typed = "";
        const finish = error => {
            input.setRawMode(false);
            input.pause();
            input.off("data", onData);
            process.stderr.write("\n");
            if (error) {
                reject(error);
            } else {
                resolve(typed);
            }
        };
        const onData = chunk => {
            for (const character of chunk) {
                if (character === "\r" || character === "\n" || character === "\u0004") {
                    finish(null);
                    return;
                }
                if (character === "\u0003") {
                    finish(new Error("Cancelled."));
                    return;
                }
                typed = character === "\u007f" || character === "\b" ? typed.slice(0, -1) : typed + character;
            }
        };
        input.on("data", onData);
    });
}

/** The private key in `file`. Errors name the file and the reason, never anything read from it. */
async function loadPrivateKey(file) {
    let pem;
    try {
        pem = fs.readFileSync(file);
    } catch (error) {
        throw new Error(`Cannot read the private key at ${file}: ${error.code ?? "unreadable"}`);
    }
    let key;
    // Told from the PEM header, which says so in the clear: what Node reports for an encrypted key
    // opened without a passphrase differs from one version to the next.
    if (/-----BEGIN ENCRYPTED PRIVATE KEY-----|Proc-Type:\s*4,ENCRYPTED/.test(pem.toString("latin1"))) {
        const passphrase = await askPassphrase(`Passphrase for ${path.basename(file)}: `);
        try {
            key = crypto.createPrivateKey({ key: pem, passphrase });
        } catch {
            throw new Error(`${file} could not be opened with that passphrase.`);
        }
    } else {
        try {
            key = crypto.createPrivateKey(pem);
        } catch {
            throw new Error(`${file} is not a private key this can read (expected a PKCS#8 PEM file).`);
        }
    }
    if (key.asymmetricKeyType !== "ed25519") {
        throw new Error(`${file} is a ${key.asymmetricKeyType ?? "non-asymmetric"} key; update manifests are signed with Ed25519.`);
    }
    return key;
}

/** The signatures in a `.sig` file's text, or null when any part of it is not one. */
function parseSignatures(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    if (lines.length === 0 || lines.length > MAX_SIGNATURES || !lines.every(line => SIGNATURE_LINE.test(line))) {
        return null;
    }
    return lines.map(line => Buffer.from(line, "base64"));
}

/** The trusted key a manifest's signature file verifies under, or the reason it does not. */
function check(manifestBytes, signatureText, trustedKeys) {
    if (trustedKeys.length === 0) {
        return { ok: false, reason: "Studio has no update key to check against" };
    }
    if (signatureText === null) {
        return { ok: false, reason: "there is no signature file beside it" };
    }
    const signatures = parseSignatures(signatureText);
    if (!signatures) {
        return { ok: false, reason: "its signature file is not a list of Ed25519 signatures" };
    }
    for (const encoded of trustedKeys) {
        const key = publicKeyObject(encoded);
        if (signatures.some(signature => crypto.verify(null, manifestBytes, key, signature))) {
            return { ok: true, key: encoded };
        }
    }
    return { ok: false, reason: "no signature in the file verifies under a key Studio trusts" };
}

function parseArgs(argv) {
    const [command, ...rest] = argv;
    const options = { command, keys: [], publicKeys: [], files: [], require: false };
    for (let index = 0; index < rest.length; index += 1) {
        const arg = rest[index];
        if (arg === "--key" || arg === "--public-key") {
            const value = rest[index + 1];
            if (value === undefined) {
                throw new Error(`${arg} needs a value.`);
            }
            (arg === "--key" ? options.keys : options.publicKeys).push(value);
            index += 1;
        } else if (arg === "--require") {
            options.require = true;
        } else if (arg.startsWith("--")) {
            throw new Error(`Unknown option ${arg}.`);
        } else {
            options.files.push(arg);
        }
    }
    return options;
}

function trustedKeysFor(options) {
    if (options.publicKeys.length > 0) {
        const bad = options.publicKeys.find(key => !PUBLIC_KEY.test(key));
        if (bad !== undefined) {
            throw new Error(`--public-key takes a 32-byte key in base64 (44 characters), not ${bad}`);
        }
        return options.publicKeys;
    }
    return parseTrustedKeys(fs.readFileSync(KEYS_FILE, "utf8"));
}

const USAGE = [
    "Usage:",
    "  sign --key <private key> [--key <another>] <manifest>...   write <manifest>.sig beside each",
    "  verify <manifest>...                                      check each against its .sig, as Studio will",
    "  public-key --key <private key>                            print the line for updateManifestKeys.ts",
    "  keys [--require]                                          print the keys this checkout's Studio trusts",
    "Options: --public-key <base64> (repeatable) names the trusted keys instead of updateManifestKeys.ts.",
].join("\n");

async function sign(options) {
    if (options.keys.length === 0 || options.files.length === 0) {
        throw new Error(USAGE);
    }
    const trusted = trustedKeysFor(options);
    const signers = [];
    for (const file of options.keys) {
        const privateKey = await loadPrivateKey(file);
        signers.push({ privateKey, publicKey: encodedPublicKeyOf(privateKey) });
    }
    if (!signers.some(signer => trusted.includes(signer.publicKey))) {
        throw new Error(
            `Studio does not trust ${signers.length === 1 ? "this key" : "any of these keys"} ` +
            `(${signers.map(signer => fingerprint(signer.publicKey)).join(", ")}), so no installed copy would accept the signature. ` +
            "Add the line `public-key` prints to updateManifestKeys.ts first, or name the trusted keys with --public-key.",
        );
    }
    for (const file of options.files) {
        const bytes = fs.readFileSync(file);
        const lines = signers.map(signer => crypto.sign(null, bytes, signer.privateKey).toString("base64"));
        const text = `${lines.join("\n")}\n`;
        const verdict = check(bytes, text, trusted);
        if (!verdict.ok) {
            throw new Error(`The signature made for ${file} does not verify: ${verdict.reason}. Nothing was written.`);
        }
        fs.writeFileSync(`${file}${SIGNATURE_SUFFIX}`, text);
        console.log(`${file}${SIGNATURE_SUFFIX}: signed with ${signers.map(signer => fingerprint(signer.publicKey)).join(" and ")}`);
    }
}

function verifyFiles(options) {
    if (options.files.length === 0) {
        throw new Error(USAGE);
    }
    const trusted = trustedKeysFor(options);
    let failed = false;
    for (const file of options.files) {
        const bytes = fs.readFileSync(file);
        const signatureFile = `${file}${SIGNATURE_SUFFIX}`;
        const signatureText = fs.existsSync(signatureFile) ? fs.readFileSync(signatureFile, "utf8") : null;
        const verdict = check(bytes, signatureText, trusted);
        if (verdict.ok) {
            console.log(`${file}: signed by ${fingerprint(verdict.key)}`);
        } else {
            failed = true;
            console.error(`${file}: REFUSED - ${verdict.reason}`);
        }
    }
    if (failed) {
        process.exitCode = 1;
    }
}

async function printPublicKey(options) {
    if (options.keys.length !== 1) {
        throw new Error(USAGE);
    }
    const encoded = encodedPublicKeyOf(await loadPrivateKey(options.keys[0]));
    console.log(`    "${encoded}", // ${fingerprint(encoded)}`);
}

function printKeys(options) {
    const trusted = trustedKeysFor(options);
    for (const key of trusted) {
        console.log(`${fingerprint(key)}  ${key}`);
    }
    if (trusted.length === 0) {
        console.error("updateManifestKeys.ts lists no update key: a Studio built from this checkout refuses every update.");
        if (options.require) {
            process.exitCode = 1;
        }
    }
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    switch (options.command) {
        case "sign":
            return sign(options);
        case "verify":
            return verifyFiles(options);
        case "public-key":
            return printPublicKey(options);
        case "keys":
            return printKeys(options);
        default:
            throw new Error(USAGE);
    }
}

/** Whether this file is the script node was started with, however its path was spelled. */
function startedAsScript() {
    if (!process.argv[1]) {
        return false;
    }
    try {
        const started = fs.realpathSync(process.argv[1]);
        const self = fs.realpathSync(fileURLToPath(import.meta.url));
        return process.platform === "win32" ? started.toLowerCase() === self.toLowerCase() : started === self;
    } catch {
        return false;
    }
}

// Run only as a script, so a test can import the parser above without running a command.
if (startedAsScript()) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
