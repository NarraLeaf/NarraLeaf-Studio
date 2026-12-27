import { formatBytes } from "@shared/utils/formatBytes";

/** The sentences a patch or DLC export puts on the build console about what it made. */

/** What went into one sealed patch or DLC file. */
export type SealedPatchTally = {
    /**
     * Content changes the file carries: lines, pages, translations. Null when the file carries the
     * game's content as an ordinary file instead, which is what a build that cannot compose changes
     * is given, and what a file made against no build at all is.
     */
    contentChanges: number | null;
    /** Files sealed into it. */
    carried: number;
    /** Files left out because the build being updated already has them. Null when there is no such build. */
    skipped: number | null;
    /** The sealed file's size on disk, which is the figure an author can check it against. */
    bytes: number;
};

/**
 * What the file came to, for the line that says it was written.
 *
 * The content changes come first, because for most patches they are the patch: one that rewrites a
 * line of dialogue changes no file at all, and a line that counted files alone said "0 changed, 0 B"
 * about it.
 */
export function describeSealedPatch(tally: SealedPatchTally): string {
    const { contentChanges, carried, skipped, bytes } = tally;
    if (skipped === null) {
        return `${carried} entr${carried === 1 ? "y" : "ies"}, ${formatBytes(bytes)}`;
    }
    return [
        ...(contentChanges === null ? [] : [`${contentChanges} content change(s)`]),
        `${carried} file(s) changed`,
        `${skipped} unchanged`,
        formatBytes(bytes),
    ].join(", ");
}

/**
 * A story the save check could not answer for: which one, in which of the two builds, and why.
 *
 * It is the story that was not checked and nothing else, so the sentence says that much. The losses
 * found in the other stories are stated in lines of their own and are whole.
 */
export function describeUnreadSaveStory(unread: {
    story: string;
    message: string;
    build: "previous" | "new";
}): string {
    const which = unread.build === "previous" ? "the build being updated" : "the new build";
    return `saves made in the story "${unread.story}" were not checked: `
        + `it could not be compiled from ${which} (${unread.message})`;
}
