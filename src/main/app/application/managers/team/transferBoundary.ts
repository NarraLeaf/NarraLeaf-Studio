/**
 * Where a file that travels between a project and a Team server may be, and how one is opened.
 *
 * A transfer reads or writes one file in the main process, on behalf of a window that named it.
 * Two places are allowed: the project's asset content store, and the transfer's own copy in the
 * project's state folder. The window's request is held to them where it arrives (`teamAction.ts`).
 *
 * ❗ **That is one look at a name, and a transfer goes back to the name for as long as it runs.**
 * Each attempt opened the file by its path again: after a wait that backs off, after the server
 * came back, after Studio was closed and started again from a journal that kept the path and not
 * the project it had been checked against. A name is good for the moment it was looked at. A link
 * put at it, or at a folder above it, between two attempts took the next read to whatever it
 * pointed at - sent to the server - and the next write wherever it led.
 *
 * So a transfer keeps the project folder its file was allowed for ({@link TransferFile.root}), and
 * every time it is about to touch the file it asks again ({@link transferFileStands}) and opens
 * through {@link openTransferFile}: once, proved to be the file that was asked about, and read or
 * written by the handle from then on.
 */
import { constants as fsConstants } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";

import type { TeamTransferRequest } from "@shared/types/teamTransfer";

import { unpatchedFsPromises as fs } from "../../../../utils/unpatchedFs";

/** Where a file being collected is written until every byte of it is there. */
export function partial(destination: string): string {
    return `${destination}.nlpart`;
}

function isStrictlyBelow(directory: string, file: string): boolean {
    return file.startsWith(directory.endsWith(path.sep) ? directory : directory + path.sep);
}

/** A path with its longest existing prefix replaced by where that prefix really is. */
async function realpathOfExisting(target: string): Promise<string> {
    let existing = path.resolve(target);
    const rest: string[] = [];
    for (;;) {
        try {
            return path.join(await fs.realpath(existing), ...rest);
        } catch {
            const parent = path.dirname(existing);
            if (parent === existing) {
                return path.resolve(target);
            }
            rest.unshift(path.basename(existing));
            existing = parent;
        }
    }
}

/**
 * Whether a path names a file below a project's asset content store (`assets/content`).
 *
 * ⚠ **Resolved on both sides before comparing, and compared at a separator.** `…/lantern-house`
 * must not read as inside `…/lantern`, and `…/content/../../scripts` must not read as inside the
 * store either - this is the only check standing between a window and a file the main process
 * would otherwise happily read or write on its behalf.
 *
 * ⚠ **And compared again through the links on disk.** A project is a folder somebody else may
 * have made, and a link inside it - `assets`, the store itself, a shard directory, or the file -
 * would take the read or the write wherever it points while the path still spells the store. So the
 * part of each path that exists is resolved to where it really is before the second comparison; the
 * part that does not exist yet is created fresh by the transfer and cannot be a link.
 *
 * ⚠ **The second comparison starts at the project folder, not at the store.** Resolving the store
 * and comparing against that follows a link at `assets` or `assets/content` on both sides at once,
 * and every file below it then reads as inside. An author may keep a project behind a link of their
 * own; below the project, the store has to be where it is spelled.
 *
 * The store itself is not a file in it. Undefined for a window with no project: a launcher has no
 * store to be inside, so nothing is.
 */
export async function fileIsInAssetContent(projectPath: string | undefined, file: string): Promise<boolean> {
    if (projectPath === undefined || projectPath === "") {
        return false;
    }
    const store = path.resolve(projectPath, "assets", "content");
    if (!isStrictlyBelow(store, path.resolve(file))) {
        return false;
    }
    const [realProject, realFile] = await Promise.all([realpathOfExisting(projectPath), realpathOfExisting(file)]);
    return isStrictlyBelow(path.join(realProject, "assets", "content"), realFile);
}

/** What a transfer's own copy may be called: its id, a UUID as `crypto.randomUUID()` spells one. */
const SCRATCH_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Whether the file a request names is its own copy in the project's scratch folder: exactly
 * `.nlstudio/team/outbox/<transfer id>` for a file going up, and `.nlstudio/team/inbox/<transfer id>`
 * for one coming down.
 *
 * One file per request rather than a folder to be inside of, so nothing else under `.nlstudio` is
 * reachable, nor a second transfer's file. Compared letter for letter, on a disk that folds case as
 * on one that does not: the renderer spells these names itself, so another spelling is not its own.
 * And compared again through the links on disk, for {@link fileIsInAssetContent}'s reason: for a
 * file coming down, the name its bytes are written under until all of them are there as well.
 */
export async function fileIsOwnScratch(projectPath: string | undefined, request: TeamTransferRequest): Promise<boolean> {
    if (projectPath === undefined || projectPath === "" || (request.action !== "offer" && request.action !== "collect")) {
        return false;
    }
    if (!SCRATCH_NAME.test(request.transferId)) {
        return false;
    }
    const own = [".nlstudio", "team", request.action === "offer" ? "outbox" : "inbox", request.transferId];
    const file = request.action === "offer" ? request.source : request.destination;
    if (!path.isAbsolute(file) || path.resolve(file) !== path.resolve(projectPath, ...own)) {
        return false;
    }
    const realProject = await realpathOfExisting(projectPath);
    const written = path.join(realProject, ...own);
    return await realpathOfExisting(written) === written
        && (request.action === "offer" || await realpathOfExisting(partial(written)) === partial(written));
}

/** What a transfer keeps of the file it moves: enough to ask, at any later moment, whether it still may. */
export interface TransferFile {
    /**
     * The project folder the file was allowed for, as the window that asked had it open. Empty
     * for a transfer written down by a Studio from before this was kept, which is then allowed
     * for nothing until a window says which project it is in.
     */
    readonly root: string;
    readonly direction: "in" | "out";
    readonly transferId: string;
    /** The file on this disk: what is being sent, or where what is arriving belongs. */
    readonly localPath: string;
}

/** Whether two folders are the same one, as their names are compared on this platform. */
export function sameFolder(left: string, right: string): boolean {
    const [a, b] = [path.resolve(left), path.resolve(right)];
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Whether a transfer's file is, as the disk stands now, where its project lets a transfer keep one:
 * in the asset content store, or the transfer's own copy. For a file coming down, the name its
 * bytes are written under meanwhile is held to the same place.
 */
export async function transferFileStands(file: TransferFile): Promise<boolean> {
    if (file.root === "") {
        return false;
    }
    const arriving = file.direction === "in";
    if (
        (await fileIsInAssetContent(file.root, file.localPath))
        && (!arriving || (await fileIsInAssetContent(file.root, partial(file.localPath))))
    ) {
        return true;
    }
    const named = { remoteOrigin: "", project: "", transferId: file.transferId, label: "" };
    return fileIsOwnScratch(file.root, arriving
        ? { action: "collect", ...named, destination: file.localPath, size: 0, digest: "" }
        : { action: "offer", ...named, source: file.localPath });
}

/** Where one of a transfer's two names really is, links followed, or null when the transfer may not use it. */
async function placeOf(file: TransferFile, which: "file" | "partial"): Promise<string | null> {
    if (!(await transferFileStands(file))) {
        return null;
    }
    return realpathOfExisting(which === "file" ? file.localPath : partial(file.localPath));
}

/** A link at the name is not followed, and something that is not a file does not hold the open up. */
const HELD_BACK = (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
const OPEN_FOR = {
    read: fsConstants.O_RDONLY | HELD_BACK,
    append: fsConstants.O_WRONLY | fsConstants.O_APPEND | fsConstants.O_CREAT | HELD_BACK,
};

/**
 * Open one of a transfer's two names - its file, or the name bytes arriving are written under -
 * and answer the handle only when what is held is that file. Null when it is not, with nothing
 * left open. A file that is not there to be read throws, as opening it always did.
 *
 * ⚠ **Opened once, and everything after goes by the handle.** As {@link transferFileStands} is
 * asked of a name, the answer is about the name at that moment. So the name is asked about, the
 * file is opened where the name really led, and then - with the file held, where nothing done to
 * the name changes what is held - it is proved to be the one that was asked about:
 *
 *   - what is held is a regular file;
 *   - asked again, the name is still allowed and still leads to the same place;
 *   - the file at that place, the link itself and not what it leads to, is the held one: same
 *     device, same file number, compared as whole numbers because a file number on Windows does
 *     not fit the kind JavaScript rounds;
 *   - for a file that is written to, it has no second name. A hard link is one file under two
 *     names and no path tells them apart: bytes appended to the name in the store would land in
 *     whatever the other name is.
 */
export async function openTransferFile(file: TransferFile, which: "file" | "partial", how: "read" | "append"): Promise<FileHandle | null> {
    const checked = await placeOf(file, which);
    if (checked === null) {
        return null;
    }
    const handle = await fs.open(checked, OPEN_FOR[how]);
    try {
        const held = await handle.stat({ bigint: true });
        if (held.isFile() && (how === "read" || held.nlink === 1n) && (await placeOf(file, which)) === checked) {
            const named = await fs.lstat(checked, { bigint: true });
            if (named.isFile() && named.dev === held.dev && named.ino === held.ino) {
                return handle;
            }
        }
    } catch {
        // Whatever could not be read could not be proved either: refused below.
    }
    await handle.close().catch(() => undefined);
    return null;
}
