import { createHash, createPublicKey, verify, type KeyObject } from "crypto";
import { UPDATE_MANIFEST_PUBLIC_KEYS } from "./updateManifestKeys";

/**
 * The signature every update manifest must carry before Studio reads a field of it.
 *
 * A manifest (`latest.yml`, `latest-mac.yml`) names the installer and its sha512, so whoever can
 * write the manifest decides what gets installed. It is served by the same host as the installer -
 * GitHub, or the GitCode copy - and the Windows installer carries no publisher signature, so the
 * checksum alone only proves that the host agrees with itself. The signature is what ties a
 * manifest to the people who release Studio rather than to whoever holds the host: it is made with
 * a private key that is kept offline, and checked here against the public keys compiled into this
 * build (`updateManifestKeys.ts`).
 *
 * The signature is detached: a file beside the manifest, `<manifest>.sig`, holding one Ed25519
 * signature over the manifest's exact bytes per line, each as base64. More than one line is how a
 * release is signed with an old key and its replacement at once. Any one line verifying under any
 * one trusted key is enough; a line that is not a signature at all refuses the whole file.
 *
 * Nothing here falls back. A manifest with no signature, an unreadable one or one that does not
 * verify is not an update, whichever host served it, and the check fails with the reason.
 *
 * What the signature does not cover is which release a manifest belongs to: an older signed
 * manifest served in a newer one's place still verifies. That offers nothing but a genuine release
 * - the updater installs only versions newer than the running one - which a host that withholds
 * the newest release could achieve anyway.
 */

/** What a manifest's signature is called beside it: `latest.yml.sig`. */
export const MANIFEST_SIGNATURE_SUFFIX = ".sig";

/**
 * Why a manifest was refused: no signature file beside it; a signature file that is not one; no
 * line of it verifying under a trusted key (the manifest or the signature was changed, or the key
 * is not one of ours); or a build with no key to check against.
 */
export type UpdateSignatureFailure = "missing" | "malformed" | "mismatch" | "no-keys";

export class UpdateSignatureError extends Error {
    readonly code = "ERR_UPDATE_MANIFEST_SIGNATURE";

    constructor(
        readonly reason: UpdateSignatureFailure,
        /** The manifest that was refused. */
        readonly manifestUrl: string,
    ) {
        super(`${REASONS[reason]}: ${manifestUrl}`);
        this.name = "UpdateSignatureError";
    }

    /** The host that served the refused manifest, for the message the author reads. */
    get host(): string {
        try {
            return new URL(this.manifestUrl).host;
        } catch {
            return this.manifestUrl;
        }
    }
}

const REASONS: Record<UpdateSignatureFailure, string> = {
    "missing": "The update manifest has no signature",
    "malformed": "The update manifest's signature file is not a signature",
    "mismatch": "The update manifest's signature does not verify under any trusted key",
    "no-keys": "This build has no key to verify update manifests with",
};

/** An Ed25519 signature is 64 bytes: 86 base64 characters and two of padding. */
const SIGNATURE_LINE = /^[A-Za-z0-9+/]{86}==$/;
/** An Ed25519 public key is 32 bytes: 43 base64 characters and one of padding. */
const PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
/** The fixed DER header that turns 32 raw key bytes into the SubjectPublicKeyInfo Node reads. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
/** A signature file is a handful of lines; anything longer is some other document. */
const MAX_SIGNATURES = 8;

/** The key object for one entry of `updateManifestKeys.ts`. Throws on anything but a 32-byte key. */
export function updatePublicKey(encoded: string): KeyObject {
    if (!PUBLIC_KEY.test(encoded)) {
        throw new TypeError("An update public key is 32 bytes in base64 (44 characters).");
    }
    return createPublicKey({
        key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(encoded, "base64")]),
        format: "der",
        type: "spki",
    });
}

/** A short name for a public key, for logs: the first eight hex digits of its sha256. */
export function updateKeyFingerprint(encoded: string): string {
    return createHash("sha256").update(Buffer.from(encoded, "base64")).digest("hex").slice(0, 8);
}

/** The signatures in a `.sig` file, or null when any part of it is not one. */
function parseSignatures(text: string): Buffer[] | null {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    if (lines.length === 0 || lines.length > MAX_SIGNATURES || !lines.every(line => SIGNATURE_LINE.test(line))) {
        return null;
    }
    return lines.map(line => Buffer.from(line, "base64"));
}

/**
 * Check a manifest against its signature file, or throw an {@link UpdateSignatureError}. Returns
 * the fingerprint of the key that signed it.
 *
 * `manifest` is what was served. Given as text it is the text about to be parsed, and the bytes
 * checked are its UTF-8 encoding: encoding is one-to-one, so what verifies is exactly what is then
 * read, and a manifest whose bytes were not valid UTF-8 (which decoding would have altered) simply
 * does not verify. `signature` is the content of the `.sig` file, or null when there is none.
 */
export function verifyUpdateManifest(
    manifest: string | Uint8Array,
    signature: string | null,
    manifestUrl: string,
    trustedKeys: readonly string[] = UPDATE_MANIFEST_PUBLIC_KEYS,
): string {
    if (trustedKeys.length === 0) {
        throw new UpdateSignatureError("no-keys", manifestUrl);
    }
    if (signature === null) {
        throw new UpdateSignatureError("missing", manifestUrl);
    }
    const signatures = parseSignatures(signature);
    if (!signatures) {
        throw new UpdateSignatureError("malformed", manifestUrl);
    }
    const bytes = typeof manifest === "string" ? Buffer.from(manifest, "utf8") : manifest;
    for (const encoded of trustedKeys) {
        const key = updatePublicKey(encoded);
        if (signatures.some(candidate => verify(null, bytes, key, candidate))) {
            return updateKeyFingerprint(encoded);
        }
    }
    throw new UpdateSignatureError("mismatch", manifestUrl);
}
