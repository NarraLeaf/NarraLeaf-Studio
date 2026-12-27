import { describeRuntimeError } from "./mainProcessErrors";

/**
 * What a failure to read the game's own content says, and to whom.
 *
 * A build has one of two readers. A preview, a test run and a build made to be inspected are read
 * by their author, who needs the error as it was raised: its message wherever the failure is
 * reported, and its stack in the log. A shipped game is read by its player. There the log states
 * what failed, the player is told in one sentence, and the error's own words are in neither - they
 * are the reader's account of how the content is kept, which is the position
 * `explainRefusedPatches` takes for a patch, held here for the game's own content.
 *
 * What a shipped game's log does keep is the operating system's code for a failure that was the file
 * system's (`ENOENT`, `EACCES`): it tells a missing file from a locked one, and it is the system's
 * word rather than the reader's.
 *
 * Which reader a build has is the caller's to say (`explain`); this only words the two answers, so
 * that both can be pinned by a test.
 *
 * Comments in English per project convention.
 */

/** How much of a request's address reaches one line of the log. */
export const REQUEST_LABEL_MAX_LENGTH = 200;

/** A launch that stopped because the game's content would not open, in the parts `refuseToStart` takes. */
export interface UnreadableContentRefusal {
    /** One line: what the log states and what standard error carries. */
    reason: string;
    /** More for the log alone. Only ever present on a build that explains. */
    detail?: string;
    /** What the player is shown, or null for the shell's own sentence about files that will not read. */
    headline: string | null;
}

/** Word a launch that stopped because the game's content could not be opened or read. */
export function describeUnreadableContent(error: unknown, explain: boolean): UnreadableContentRefusal {
    const reason = "could not start: the game's content could not be read";
    if (!explain) {
        return { reason: `${reason}${systemCodeSuffix(error)}`, headline: null };
    }
    const described = describeRuntimeError(error);
    return {
        reason: `${reason}: ${described.message}`,
        ...(described.stack ? { detail: described.stack } : {}),
        headline: described.message,
    };
}

/**
 * The log line for a request to the game's own protocol that could not be answered.
 *
 * A build that explains gives the error's message. Any other names the request - its host and path,
 * which is what the page asked for and so nothing the page did not already have - and stops there.
 * The query is left out: it only versions the address.
 */
export function describeFailedRequest(request: URL, error: unknown, explain: boolean): string {
    if (explain) {
        return `request failed: ${error instanceof Error ? error.message : String(error)}`;
    }
    const label = `${request.hostname}${request.pathname}`;
    return `request failed: ${label.length > REQUEST_LABEL_MAX_LENGTH
        ? `${label.slice(0, REQUEST_LABEL_MAX_LENGTH)}...`
        : label}${systemCodeSuffix(error)}`;
}

/**
 * ` (ENOENT)` for a failure that was the file system's, or nothing.
 *
 * Only an error that names the system call it failed in carries the system's code; anything else
 * has only its own words, and those are left out.
 */
function systemCodeSuffix(error: unknown): string {
    const { code, syscall } = (error ?? {}) as { code?: unknown; syscall?: unknown };
    return typeof syscall === "string" && typeof code === "string" && /^E[A-Z0-9]{2,15}$/.test(code)
        ? ` (${code})`
        : "";
}
