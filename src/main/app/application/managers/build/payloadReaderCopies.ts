import os from "os";
import path from "path";

/**
 * Where the native readers sealed payloads carry are copied to before they are loaded.
 *
 * Studio's own folder rather than the payload's, because loading a module pins the file it came from
 * until the process exits (see the top of `patchPayload.ts`). Under the system temp folder because a
 * copy is only needed by the process that loaded it, and outlives that one only until a later one
 * sweeps it.
 *
 * A module of its own so that the cache inventory, which lists and clears this folder, and the build
 * worker, which must not load Electron, read the one same path.
 *
 * One folder per account. Windows and macOS give each account its own temp folder; where the temp
 * folder is one for the machine, the account's id is part of the name, and the folder is this
 * account's alone ({@link requireOwnFolder}).
 */
export function payloadReaderCopiesRoot(
    tempDir: string = os.tmpdir(),
    uid: number | null = typeof process.getuid === "function" ? process.getuid() : null,
): string {
    return path.join(tempDir, uid === null ? "narraleaf-payload-readers" : `narraleaf-payload-readers-${uid}`);
}

/** What {@link requireOwnFolder} reads of a folder; `fs.Stats` is one. */
export type FolderStats = {
    isDirectory(): boolean;
    uid: number;
    mode: number;
};

/**
 * Refuses a folder that is not this account's own to write: one that is not a real directory, that
 * another account owns, or that group or others may write into. `stats` is the folder's `lstat`,
 * so a link is not a directory. Nothing is checked where the platform has no account id.
 */
export function requireOwnFolder(
    folder: string,
    stats: FolderStats,
    uid: number | null = typeof process.getuid === "function" ? process.getuid() : null,
): void {
    if (uid === null) {
        return;
    }
    if (!stats.isDirectory() || stats.uid !== uid || (stats.mode & 0o022) !== 0) {
        throw new Error(
            `${folder} is not a folder only this account can write to, so nothing is loaded from it. `
            + "Remove it and try again.",
        );
    }
}
