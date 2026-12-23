import { generateKeyPairSync, sign, type KeyObject } from "crypto";

/**
 * A key pair made for one test run, for the tests that need signed update manifests. Nothing here
 * is a key Studio trusts: a test puts `publicKey` in the list it hands to the check, or in place
 * of `updateManifestKeys.ts`, and the private half never leaves the process.
 */
export interface TestManifestSigner {
    /** The public half as `updateManifestKeys.ts` lists keys: 32 raw bytes in base64. */
    publicKey: string;
    privateKey: KeyObject;
    /** The content of the `.sig` file for a manifest: one signature line. */
    sign(manifest: string | Uint8Array): string;
}

export function createTestManifestSigner(): TestManifestSigner {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    return {
        publicKey: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
        privateKey,
        sign: manifest => `${sign(null, typeof manifest === "string" ? Buffer.from(manifest, "utf8") : manifest, privateKey).toString("base64")}\n`,
    };
}
