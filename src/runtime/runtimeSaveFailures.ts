import { GAME_RUNTIME_BRIDGE_KEY } from "@shared/types/gameRuntime";

type Operation = "save" | "delete" | "set" | "remove";
type Review = () => Promise<"checked" | "unknown">;
export type RuntimeSaveFeedback = { offer: (review: Review) => void; resolve: () => void };
type Failure = {
    key: string;
    kind: Operation;
    target: string;
    review?: Review;
    phase?: "checking" | "checked" | "unknownResult";
};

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
        async check(notice: Failure) {
            if (!notice.review || notice.phase === "checking" || notice.phase === "checked" || !notices.includes(notice)) return;
            const checking = { ...notice, phase: "checking" as const };
            replace(notices.map(item => item === notice ? checking : item));
            const result = await notice.review().catch(() => "unknown");
            if (!notices.includes(checking)) return;
            const phase = result === "checked" ? "checked" : "unknownResult";
            replace(notices.map(item => item === checking ? { ...item, phase } : item));
        },
        begin(kind: Operation, target: string) {
            const key = kind === "save" || kind === "delete" ? `slot:${target.trim()}` : `state:${target}`;
            const generation = Symbol();
            latest.set(key, generation);
            let review: Review | undefined;
            let resolved = false;
            const feedback: RuntimeSaveFeedback = {
                offer(check) { review = check; },
                resolve() {
                    resolved = true;
                    if (review && notices.some(item => item.review === review)) {
                        replace(notices.filter(item => item.review !== review));
                    }
                },
            };
            const finish = (failed: boolean) => {
                if (latest.get(key) !== generation) return;
                latest.delete(key);
                const next = notices.filter(item => item.key !== key);
                if (failed && !resolved) next.push({ key, kind, target, review });
                if (failed || next.length !== notices.length) replace(next);
            };
            return { finish, feedback };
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
    kind: Operation, target: string, start: (feedback: RuntimeSaveFeedback) => Promise<T>, game: object = window[GAME_RUNTIME_BRIDGE_KEY] ?? window,
): Promise<T> {
    const { finish, feedback } = runtimeSaveNotices(game).begin(kind, String(target ?? ""));
    let result: Promise<T>;
    try {
        result = start(feedback);
    } catch (error) {
        result = Promise.reject(error);
    }
    void result.then(() => finish(false), () => finish(true));
    return result;
}
