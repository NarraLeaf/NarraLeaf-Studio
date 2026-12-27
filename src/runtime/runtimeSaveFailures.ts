import { GAME_RUNTIME_BRIDGE_KEY } from "@shared/types/gameRuntime";

type Operation = "save" | "delete" | "set" | "remove";
export type ReviewState = {
    phase: "checked" | "unknownResult" | "pending" | "unseen" | "unsupported" | "readFailed" | "ackFailed" | "checkFailed";
    history?: "firstComplete" | "firstAborted" | "historyUnknown" | "closed" | "refused";
    current?: "present" | "missing" | "storedNull";
    close?: Review;
};
type Review = () => Promise<ReviewState | "checked" | "unknown">;
export type RuntimeSaveFeedback = { offer: (review: Review, id?: string, state?: ReviewState) => void; resolve: () => void };
type Failure = Omit<Partial<ReviewState>, "phase"> & {
    key: string;
    kind: Operation | "scan";
    target: string;
    review?: Review;
    phase?: ReviewState["phase"] | "checking";
    number?: number;
    hidden?: boolean;
};

/** One card in the shell's review stack. */
export type RuntimeSaveNotice = Failure;

function createNotices() {
    const listeners = new Set<() => void>();
    const latest = new Map<string, symbol>();
    let notices: Failure[] = [];
    let sequence = 0;
    function replace(next: Failure[]) {
        notices = next;
        for (const listener of listeners) listener();
    }
    function publish(kind: Failure["kind"], target: string, key: string, review: Review, state?: ReviewState) {
        const previous = notices.find(item => item.key === key);
        if (previous?.phase === "checking") return;
        const next = { kind, target, key, review, number: previous?.number ?? ++sequence, ...state };
        replace(previous ? notices.map(item => item === previous ? next : item) : [...notices, next]);
    }
    return {
        publish,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        snapshot: () => notices,
        dismiss(notice: Failure) {
            if (notice.review && notice.phase !== "checked") {
                replace(notices.map(item => item === notice ? { ...item, hidden: true } : item));
            } else replace(notices.filter(item => item !== notice));
        },
        restore() {
            replace(notices.map(item => item.hidden ? { ...item, hidden: false } : item));
        },
        async check(notice: Failure, stop = false) {
            const action = stop ? notice.close : notice.review;
            if (!action || notice.phase === "checking" || notice.phase === "checked" || !notices.includes(notice)) return;
            const checking = { ...notice, phase: "checking" as const };
            replace(notices.map(item => item === notice ? checking : item));
            const result = await action().catch(() => ({ phase: "checkFailed" as const }));
            const state: ReviewState = typeof result === "string" ? { phase: result === "checked" ? "checked" : "unknownResult" } : result;
            replace(notices.map(item => item === checking ? { ...item, close: undefined, history: undefined, current: undefined, ...state } : item));
        },
        begin(kind: Operation, target: string) {
            const key = kind === "save" || kind === "delete" ? `slot:${target.trim()}` : `state:${target}`;
            const generation = Symbol();
            latest.set(key, generation);
            let review: Review | undefined;
            let operationKey: string | undefined;
            let state: ReviewState | undefined;
            let resolved = false;
            const feedback: RuntimeSaveFeedback = {
                offer(check, id, initial) { review = check; operationKey = id; state = initial; },
                resolve() {
                    resolved = true;
                    if (review) replace(notices.filter(item => operationKey ? item.key !== operationKey : item.review !== review));
                },
            };
            const finish = (failed: boolean) => {
                if (latest.get(key) !== generation) return;
                latest.delete(key);
                if (failed && !resolved && operationKey && review) {
                    publish(kind, target, operationKey, review, state);
                    return;
                }
                const next = notices.filter(item => item.key !== key && !(item.target === target && item.phase === "checked" &&
                    (kind === "save" || kind === "delete") === (item.kind === "save" || item.kind === "delete")));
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

/** What the shell reads and acts on: one stack per game. */
export type RuntimeSaveNotices = ReturnType<typeof createNotices>;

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
