import { GAME_RUNTIME_BRIDGE_KEY } from "@shared/types/gameRuntime";

type Operation = "save" | "delete" | "set" | "remove";
type Failure = { key: string; kind: Operation; target: string };

function createNotices() {
    const listeners = new Set<() => void>();
    const latest = new Map<string, symbol>();
    let notices: Failure[] = [];
    function replace(next: Failure[]) {
        notices = next;
        for (const listener of listeners) listener();
    }
    return {
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        snapshot: () => notices,
        dismiss(notice: Failure) {
            replace(notices.filter(item => item !== notice));
        },
        begin(kind: Operation, target: string) {
            const key = kind === "save" || kind === "delete" ? `slot:${target.trim()}` : `state:${target}`;
            const generation = Symbol();
            latest.set(key, generation);
            return (failed: boolean) => {
                if (latest.get(key) !== generation) return;
                latest.delete(key);
                const next = notices.filter(item => item.key !== key);
                if (failed) next.push({ key, kind, target });
                if (failed || next.length !== notices.length) replace(next);
            };
        },
    };
}

// The preload and renderer are separate bundles. Retain early failures until the shell mounts.
const registry = Symbol.for("NarraLeaf.runtime.saveFailures");
type Registry = WeakMap<object, ReturnType<typeof createNotices>>;
export function runtimeSaveNotices(game: object) {
    const root = globalThis as typeof globalThis & { [registry]?: Registry };
    const games = root[registry] ??= new WeakMap();
    let notices = games.get(game);
    if (!notices) {
        notices = createNotices();
        games.set(game, notices);
    }
    return notices;
}

/** Observe the actual public promise, including when an entry point throws synchronously. */
export function observeRuntimeMutation<T>(
    kind: Operation, target: string, start: () => Promise<T>, game: object = window[GAME_RUNTIME_BRIDGE_KEY] ?? window,
): Promise<T> {
    const finish = runtimeSaveNotices(game).begin(kind, String(target ?? ""));
    let result: Promise<T>;
    try {
        result = start();
    } catch (error) {
        result = Promise.reject(error);
    }
    void result.then(() => finish(false), () => finish(true));
    return result;
}
