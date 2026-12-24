export type ReleasableSession = { release(): Promise<void> };

/**
 * A lazily created inference session that is released after an idle period.
 *
 * The head detector runs in bursts - Auto-frame all, adding or replacing art - and then not at all,
 * so keeping its WebAssembly session for the window's life pins memory nothing is using. A session
 * release is deferred while a call is in flight, and the next creation waits for a previous release
 * to finish, so neither can race the other.
 */
export function createIdleSessionCache<T extends ReleasableSession>(idleMs: number) {
    let loading: Promise<T> | null = null;
    let loaded: T | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = 0;
    let disposeAfterInFlight = false;
    let releasing: Promise<void> = Promise.resolve();

    function clearIdleTimer(): void {
        if (idleTimer !== null) {
            clearTimeout(idleTimer);
            idleTimer = null;
        }
    }

    function releaseLoaded(): void {
        const session = loaded;
        loaded = null;
        loading = null;
        if (!session) {
            return;
        }
        releasing = session.release().catch(() => undefined);
    }

    function acquire(load: () => Promise<T>): Promise<T> {
        if (loaded) {
            return Promise.resolve(loaded);
        }
        if (!loading) {
            const pending = (async () => {
                // A previous session's teardown finishes before the next session is created.
                await releasing;
                const session = await load();
                loaded = session;
                return session;
            })();
            loading = pending;
            pending.catch(() => {
                if (loading === pending) {
                    loading = null;
                }
            });
        }
        return loading;
    }

    function scheduleIdleRelease(): void {
        clearIdleTimer();
        if (!loaded) {
            return;
        }
        idleTimer = setTimeout(() => {
            idleTimer = null;
            if (inFlight === 0) {
                releaseLoaded();
            }
        }, idleMs);
    }

    return {
        /** Load the session if needed, run `work` against it, and start the idle clock when done. */
        async use<R>(load: () => Promise<T>, work: (session: T) => Promise<R>): Promise<R> {
            inFlight += 1;
            clearIdleTimer();
            try {
                const session = await acquire(load);
                return await work(session);
            } finally {
                inFlight -= 1;
                if (inFlight === 0) {
                    if (disposeAfterInFlight) {
                        disposeAfterInFlight = false;
                        releaseLoaded();
                    } else {
                        scheduleIdleRelease();
                    }
                }
            }
        },
        /** Release the session now, or as soon as every in-flight call has finished. */
        dispose(): void {
            clearIdleTimer();
            if (inFlight > 0) {
                disposeAfterInFlight = true;
                return;
            }
            disposeAfterInFlight = false;
            releaseLoaded();
        },
    };
}
