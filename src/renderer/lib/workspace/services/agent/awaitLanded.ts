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
