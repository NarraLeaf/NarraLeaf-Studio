/**
 * What the desktop is asked to do when Studio shows a folder a project had a say in.
 *
 * A build writes where the project's stored build settings point, and the scripts folder is a name
 * inside the project. Neither may be handed to the desktop in a form the desktop might run, and "is
 * it a directory" does not settle that. On macOS an application bundle is a directory, what makes a
 * directory a bundle is its registered type or a bit on the folder that Node cannot read, and
 * opening a bundle starts it. A link is a directory too, as far as `stat` can tell, wherever it
 * leads.
 *
 * So the folder itself is opened as rarely as it can be:
 *
 *  - **Where the caller knows of something in the folder, that is shown selected in it.** Selecting
 *    an entry opens the folder that holds it and starts nothing, on every platform. For a build
 *    that is what the run produced, so the author lands on what they built. The entry is the
 *    top-level one on the way to it, so it is the folder asked about that opens even when the thing
 *    itself sits further down.
 *  - **Otherwise, on macOS, the folder is shown selected in its parent**, for the reason above:
 *    there is no way to tell from here that opening it would not launch it.
 *  - **Otherwise the folder is opened, as it always was, but only as the real directory it is.** A
 *    link at its name is refused rather than followed, and what the desktop is handed is where the
 *    folder really is.
 */
import path from "path";
import { unpatchedFsPromises as fs } from "../../../utils/unpatchedFs";

export type FolderReveal =
    /** Show this path selected in the folder that holds it (`shell.showItemInFolder`). Starts nothing. */
    | { how: "select"; path: string }
    /** Open this folder (`shell.openPath`). Only ever a real directory, and never on macOS. */
    | { how: "open"; path: string };

/**
 * How to show `folder`, or null when there is nothing there that may be shown.
 *
 * `inside` is what the caller knows to be in it, in the order it would rather land on them - the
 * artifacts of a build, from the pipeline's own record. `platform` is the host's, taken as an
 * argument so that each platform's rule can be checked on any of them.
 */
export async function planFolderReveal(
    folder: string,
    platform: NodeJS.Platform,
    inside: readonly string[] = [],
): Promise<FolderReveal | null> {
    const resolved = path.resolve(folder);
    if (!(await isDirectory(resolved))) {
        return null;
    }
    const entry = await entryHolding(resolved, inside);
    if (entry !== null) {
        return { how: "select", path: entry };
    }
    if (platform === "darwin") {
        return { how: "select", path: resolved };
    }
    try {
        if ((await fs.lstat(resolved)).isSymbolicLink()) {
            return null;
        }
        const real = await fs.realpath(resolved);
        return (await isDirectory(real)) ? { how: "open", path: real } : null;
    } catch {
        return null;
    }
}

async function isDirectory(target: string): Promise<boolean> {
    try {
        return (await fs.stat(target)).isDirectory();
    } catch {
        return false;
    }
}

/**
 * The entry of `folder` on the way to the first of `inside` that is still on disk, or null when
 * none is.
 *
 * Held to the folder by spelling alone, which is enough for something that is only ever selected:
 * selecting an entry reads nothing through it.
 */
async function entryHolding(folder: string, inside: readonly string[]): Promise<string | null> {
    for (const each of inside) {
        if (typeof each !== "string" || each.trim() === "") {
            continue;
        }
        const below = path.relative(folder, path.resolve(each));
        if (below === "" || below === ".." || below.startsWith(`..${path.sep}`) || path.isAbsolute(below)) {
            continue;
        }
        const entry = path.join(folder, below.split(path.sep)[0]!);
        try {
            await fs.lstat(entry);
            return entry;
        } catch {
            // Deleted or moved since: the next one may still be there.
        }
    }
    return null;
}
