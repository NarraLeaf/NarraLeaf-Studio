import {
    createHash,
    createPrivateKey,
    createPublicKey,
    generateKeyPairSync,
    sign,
    type KeyObject,
} from "node:crypto";
import {
    PLAYER_PACKAGE_SIGNATURE_ALGORITHM,
    playerPackageSignatureStatement,
    type PlayerPackageIndex,
} from "@shared/player/playerPackage";

/**
 * NarraLeaf Player publisher keys, on Node's built-in Ed25519.
 *
 * Mirrors `packages/package-format/src/signing.ts` in the Player repository, which owns the
 * format; the two are held together by a package Studio signs and the Player verifies. A key is a
 * PKCS#8 PEM private key; a package carries only the raw public key, and the fingerprint people
 * compare is the first 16 bytes of SHA-256 over it in groups of four hex digits.
 *
 * Comments in English per project convention.
 */

const PUBLIC_KEY_BYTES = 32;

export type PlayerPublisherKey = {
    privateKey: KeyObject;
    /** Unpadded base64url of the raw public key. */
    publicKey: string;
    fingerprint: string;
};

export function generatePlayerPublisherKeyPem(): string {
    const { privateKey } = generateKeyPairSync("ed25519");
    return privateKey.export({ type: "pkcs8", format: "pem" }).toString();
}

/** Load a PEM private key, refusing anything that is not Ed25519 with an author-facing message. */
export function loadPlayerPublisherKey(pem: string | Buffer): PlayerPublisherKey {
    let privateKey: KeyObject;
    try {
        privateKey = createPrivateKey(pem);
    } catch {
        throw new Error("The file is not a readable private key (expected a PEM file)");
    }
    if (privateKey.asymmetricKeyType !== "ed25519") {
        throw new Error("A Player publisher key must be an Ed25519 key");
    }
    const spki = createPublicKey(privateKey).export({ type: "spki", format: "der" });
    const publicKey = spki.subarray(spki.length - PUBLIC_KEY_BYTES).toString("base64url");
    return { privateKey, publicKey, fingerprint: playerPublisherFingerprint(publicKey) };
}

export function playerPublisherFingerprint(publicKey: string): string {
    const raw = Buffer.from(publicKey, "base64url");
    if (raw.length !== PUBLIC_KEY_BYTES) {
        throw new Error("A Player publisher public key is 32 bytes");
    }
    const hex = createHash("sha256").update(raw).digest("hex").slice(0, 32).toUpperCase();
    return hex.match(/.{4}/g)?.join(" ") ?? hex;
}

/** A copy of `index` carrying a signature by `key`; any earlier signature is replaced. */
export function signPlayerPackageIndex(index: PlayerPackageIndex, key: PlayerPublisherKey): PlayerPackageIndex {
    const { signature: _previous, ...unsigned } = index;
    const value = sign(null, playerPackageSignatureStatement(unsigned), key.privateKey);
    return {
        ...unsigned,
        signature: {
            algorithm: PLAYER_PACKAGE_SIGNATURE_ALGORITHM,
            publicKey: key.publicKey,
            value: value.toString("base64url"),
        },
    };
}
