import { isProjectDocumentPath, isTeamFilePath, isWholeFilePath } from "@shared/authority/project";
import { STORY_COMMENTS_DOCUMENT_PATH } from "@shared/documents/specs/storyComments";
import { foldPath, isPortableVersionedPath, isVersioned } from "@shared/vcs/workingSet";

/**
 * Why a file of the project folder is not kept in step with the team, in a form an author can be told.
 *
 * Whether a file is shared is the kernel's to say and nobody else's (`isTeamFilePath`): the server
 * asks the same question of the same path, and the two have to agree. The kernel answers yes or no.
 * A file it answers no for stays on this machine, and until this module the author was told nothing:
 * the window said it was live, teammates never received the file, and nothing anywhere named it.
 *
 * ⚠ **This explains the kernel's answer and never makes it.** The shapes below are read off the
 * same rules (`isPortableVersionedPath`), written again here because the kernel is bundled into the
 * Team server and is not changed for the sake of a sentence. Where the two drift apart the file is
 * still reported - {@link unsharedName} begins by asking the kernel - with the general reason.
 */
export type TeamUnsharedReason =
    /** A part of the path has the shape of an NTFS short name (`NOTES~1.TS`). */
    | "short-name"
    /** A part of the path is a name Windows keeps for a device (`aux.ts`, `NUL`). */
    | "device-name"
    /** A part of the path ends in a dot or a space, which Windows drops. */
    | "trailing"
    /** A part of the path holds a colon, a backslash or a control character. */
    | "characters"
    /** The path is one the project keeps for something else on a disk that ignores case (`Dist/x`, `Editor/UI/uidoc.json`). */
    | "reserved"
    /** No file of its own on every disk, for a reason none of the above names. */
    | "name"
    /** Another spelling of a file the project already shares. See `surveySince`. */
    | "respelled"
    /**
     * The server would not take the file for where it is: the project has a folder at its path, a
     * file where one of its folders would be, or another spelling of it that this window has not
     * been told of. Only the server knows every path the project has, so this one is its answer.
     */
    | "taken";

/** One file that is not kept in step, and why. */
export type TeamUnsharedFile = {
    path: string;
    reason: TeamUnsharedReason;
    /** The part of the path the reason is about, when it is about one. */
    part?: string;
    /** For `respelled`: the spelling the project shares the file under. */
    sharedAs?: string;
};

/** The shape of an NTFS short name. As `isShortNameShape` in the working set's rules. */
function isShortNameShape(part: string): boolean {
    const dot = part.indexOf(".");
    const base = dot < 0 ? part : part.slice(0, dot);
    const extension = dot < 0 ? "" : part.slice(dot + 1);
    return base.length <= 8 && /^[^~]+~\d+$/.test(base) && extension.length <= 3 && !extension.includes(".");
}

/** Reserved on Windows whatever follows the first dot. As `WINDOWS_DEVICE_NAME` in the working set's rules. */
const DEVICE_NAME = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9\u00b9\u00b2\u00b3])$/i;

// eslint-disable-next-line no-control-regex
const NO_PART_OF_A_NAME = /[\u0000-\u001f\u007f-\u009f:\\]/;

/**
 * Whether a path the kernel does not share is carried some other way, or is each machine's own: a
 * story and the story library travel as row operations, the comments' offline copy stands for the
 * server's threads, and every machine writes its own ignore file. None of them is a file the author
 * expects to send and cannot.
 */
function isCarriedOtherwise(path: string): boolean {
    return path === ".loreignore" || path === STORY_COMMENTS_DOCUMENT_PATH || isProjectDocumentPath(path);
}

/**
 * Why a file found in the project folder is not shared because of what it is called, or null when it
 * is shared, or is not shared for a reason that has nothing to do with its name.
 *
 * Asked of a path as the disk lists it: versioned, forward slashes.
 */
export function unsharedName(path: string): { reason: Exclude<TeamUnsharedReason, "respelled" | "taken">; part?: string } | null {
    if (isTeamFilePath(path)) {
        return null;
    }
    if (isPortableVersionedPath(path)) {
        // The same file on every disk, and still not sent whole: carried another way, or a path
        // that a disk which ignores case reads as one of the project's documents.
        return isCarriedOtherwise(path) ? null : { reason: "reserved" };
    }
    for (const part of path.split("/")) {
        if (NO_PART_OF_A_NAME.test(part)) return { reason: "characters", part };
        if (/[. ]$/.test(part)) return { reason: "trailing", part };
        if (isShortNameShape(part)) return { reason: "short-name", part };
        if (DEVICE_NAME.test(part.split(".")[0].replace(/ +$/, ""))) return { reason: "device-name", part };
    }
    // Every part is a name of its own, and the path is still not one file everywhere: as a disk
    // that ignores case compares it, it is inside a folder the project leaves out (`Dist`, `.Git`).
    return { reason: isVersioned(foldPath(path)) ? "name" : "reserved" };
}

/**
 * Whether a write to `path` changes what a look for whole files finds: a file that is sent whole,
 * or one the look reports as not sent for what it is called.
 *
 * ❗ **Asked of the working set first, as the walk of the folder is.** {@link unsharedName} explains
 * a path the walk listed, and the walk lists nothing outside the working set. Asked of any path at
 * all it has a reason for every one of them - Studio's own state under `.nlstudio/` is "reserved" -
 * and the state a window saves into the project folder was read as a file to look at. A look saves
 * the state, so every look scheduled the next: an idle window walked and read the whole folder
 * every half second.
 */
export function showsInALook(path: string): boolean {
    return isVersioned(path) && (isWholeFilePath(path) || unsharedName(path) !== null);
}
