import { Services, type WorkspaceContext } from "../services";
import type { TeamDocumentsService } from "../teamDocs/TeamDocumentsService";

/**
 * Waiting for a team project's write to come back.
 *
 * In a team project an edit does not land when it is made: it is handed to the server, and the
 * document changes when the server's effect comes back. An agent tool that answered straight away
 * would report the document as it was - a revision the next write is refused against as stale, or a
 * record without the change just made. So the tools that write wait here, on the document's own
 * change event, until `landed` says the effect is in.
 */

/** How long a write may take to come back before the agent is told it has not. */
export const AGENT_WRITE_WAIT_MS = 10_000;

/**
 * Run `write` and wait for the team server to answer every edit. A timeout leaves both `landed`
 * and `refused` false. Outside a team project, the edits land immediately.
 *
 * The check that matters now that an edit is drawn the moment it is made: the document reads as
 * written straight away, so only the server's answer says whether it will stay that way.
 */
export async function writeForAgent<T>(ctx: WorkspaceContext, write: () => T): Promise<{ result: T; landed: boolean; refused: boolean }> {
    let team: TeamDocumentsService | null = null;
    try {
        team = ctx.services.get<TeamDocumentsService>(Services.TeamDocuments);
    } catch {
        team = null;
    }
    return team === null ? { result: write(), landed: true, refused: false } : team.sendAndAwait(write, AGENT_WRITE_WAIT_MS);
}

/**
 * Resolve true as soon as `landed()` holds - at once when it already does - re-checking whenever
 * `subscribe`'s event fires, or false after {@link AGENT_WRITE_WAIT_MS}. A refused write never lands,
 * so false is either a slow server or a refusal, which Studio shows the author.
 */
export function awaitLanded(landed: () => boolean, subscribe: (listener: () => void) => () => void): Promise<boolean> {
    if (landed()) {
        return Promise.resolve(true);
    }
    return new Promise(resolve => {
        const finish = (result: boolean) => {
            clearTimeout(timer);
            unsubscribe();
            resolve(result);
        };
        const timer = setTimeout(() => finish(false), AGENT_WRITE_WAIT_MS);
        const unsubscribe = subscribe(() => {
            if (landed()) {
                finish(true);
            }
        });
    });
}
