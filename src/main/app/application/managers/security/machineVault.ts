import { safeStorage } from "electron";
import { SigningVault, type SecretSealer } from "./signingVault";

/**
 * The one machine vault every caller shares.
 *
 * A `SigningVault` serializes its own read-modify-write of the index, so two instances over the
 * same file each hold a queue of their own: the second to write replaces the first one's record
 * with what it read before that write. One instance per root is therefore not a cache but a
 * correctness rule, and this is where it is kept.
 *
 * Keyed by root so a relocated user-data directory, or a test with a temp one, gets its own.
 */

/** Electron's keyring, wrapped so the vault itself stays Electron-free and testable. */
const electronSealer: SecretSealer = {
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (plainText: string) => safeStorage.encryptString(plainText),
    decryptString: (encrypted: Buffer) => safeStorage.decryptString(encrypted),
};

let cached: { root: string; vault: SigningVault } | null = null;

/** The vault under `root` (`<userData>/signing`), for every caller that holds secrets there. */
export function machineVault(root: string): SigningVault {
    if (!cached || cached.root !== root) {
        cached = { root, vault: new SigningVault({ root, sealer: electronSealer }) };
    }
    return cached.vault;
}
