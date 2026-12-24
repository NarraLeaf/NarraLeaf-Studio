import { powerMonitor } from "electron";

/** Stop preview/test runtimes after the desktop has been untouched for this long. */
export const RUNTIME_RUNNER_IDLE_STOP_MS = 30 * 60_000;
/** How often the idle clock is checked while a runtime session is alive. */
export const RUNTIME_RUNNER_IDLE_POLL_MS = 60_000;

export type SystemIdleSeconds = () => number | null;

/** Electron's idle clock; null when running outside Electron or before the app is ready. */
export function electronSystemIdleSeconds(): number | null {
    try {
        return typeof powerMonitor?.getSystemIdleTime === "function" ? powerMonitor.getSystemIdleTime() : null;
    } catch {
        return null;
    }
}

/**
 * Poll the machine's idle clock while a runtime session is active. The caller supplies the
 * active predicate so an idle app with no preview/test open does not do any work.
 */
export function watchRuntimeIdle(options: {
    isActive: () => boolean;
    onIdle: () => void;
    getSystemIdleSeconds?: SystemIdleSeconds;
    idleMs?: number;
    pollMs?: number;
}): () => void {
    const readIdle = options.getSystemIdleSeconds ?? electronSystemIdleSeconds;
    const idleMs = options.idleMs ?? RUNTIME_RUNNER_IDLE_STOP_MS;
    const timer = setInterval(() => {
        if (!options.isActive()) {
            return;
        }
        const seconds = readIdle();
        if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
            return;
        }
        if (seconds * 1000 >= idleMs) {
            options.onIdle();
        }
    }, options.pollMs ?? RUNTIME_RUNNER_IDLE_POLL_MS);
    timer.unref?.();
    return () => clearInterval(timer);
}
