import type { RevisionId, VcsFileChange, VcsStatus } from "@shared/types/vcs";
import { differsInStampsOnly, specForDocumentPath } from "./documentDiff";

/** The two versions of one file that say whether anything in it is the author's change. */
export interface StampCheckSource {
    recorded(revision: RevisionId, repositoryRelativePath: string): Promise<Buffer>;
    working(repositoryRelativePath: string): Promise<Buffer>;
}

/**
 * Mark the changed files that hold no change of the author's.
 *
 * The story library is the case this exists for: it carries a copy of every story's save time, so
 * one edited line used to be counted as two changes, the second of them a list nobody had touched.
 * The comparison leaves such a file out ({@link differsInStampsOnly}); this is how the list of
 * uncommitted changes can agree with it.
 *
 * Costs one read per side, and only for a changed file whose format has declared which of its
 * fields are stamps - so a status that lists nothing but scenes and pictures reads nothing here.
 *
 * A read that fails leaves the file unmarked. It is then listed, which is what it was before anyone
 * asked, and a scan does not fail over a question about one row of it.
 */
export async function markStampOnlyChanges(status: VcsStatus, source: StampCheckSource): Promise<VcsStatus> {
    const head = status.head;
    if (head === undefined || !status.files.some(mayBeStampsOnly)) {
        return status;
    }
    const files: VcsFileChange[] = [];
    for (const file of status.files) {
        files.push(mayBeStampsOnly(file) && await isStampsOnly(file.path, head, source)
            ? { ...file, stampsOnly: true }
            : file);
    }
    return { ...status, files };
}

/** An unfinished conflict is never set aside, whatever its bytes say: it is what blocks a commit. */
function mayBeStampsOnly(file: VcsFileChange): boolean {
    return file.kind === "modified"
        && !file.directory
        && !file.conflicted
        && !file.conflictUnresolved
        && specForDocumentPath(file.path)?.sameToAuthor !== undefined;
}

async function isStampsOnly(path: string, head: RevisionId, source: StampCheckSource): Promise<boolean> {
    try {
        return differsInStampsOnly(path, await source.recorded(head, path), await source.working(path));
    } catch {
        return false;
    }
}
