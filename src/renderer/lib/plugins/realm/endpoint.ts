/**
 * One end of the channel between Studio's page and a plugin's own realm.
 *
 * Both ends are this same object: each exposes named methods the other may call, each may call a
 * function the other passed it, and nothing else is possible. In particular there is no way to
 * name a property, walk an object or reach a method that was not put in the table - the table is
 * the whole surface, which is what makes the host's end reviewable as a list.
 *
 * Loaded on both sides, so it imports nothing from Studio.
 */

import { decodeWire, encodeWire, RealmWireError, type WireExports, type WireImports } from "./wire";

/** The subset of `MessagePort` this needs; a test can pass anything shaped like it. */
export type RealmPort = {
    postMessage(message: unknown): void;
    onmessage: ((event: { data: unknown }) => void) | null;
    start?(): void;
    close?(): void;
};

export type RealmMethod = (...args: any[]) => unknown;

export type RealmEndpoint = {
    /** Call one of the other side's exposed methods and wait for its answer. */
    call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
    /** Call one of the other side's exposed methods without waiting; a failure is reported to `onError`. */
    send(method: string, ...args: unknown[]): void;
    /** Add methods the other side may call. A name already exposed is refused. */
    expose(methods: Record<string, RealmMethod>): void;
    /**
     * Run something just before this side delivers anything the other side's code will act on: a
     * call into one of its functions, or the answer to a call it made. Whatever the hook sends
     * therefore arrives first. Studio's side uses it to bring the mirror up to date, so a plugin
     * never runs against values older than the event it is reacting to.
     *
     * Told which of the two it is about to be. A call is this side's own doing and happens as often
     * as this side makes one; an answer goes out for every call the other side cares to make.
     */
    setBeforeDeliver(hook: ((what: RealmDelivery) => void) | null): void;
    /**
     * Take charge of the functions that came in with the call being handled, and get back what lets
     * them go: this side forgets its stubs for them, and tells the other side to forget the
     * functions behind them.
     *
     * A function that crosses is otherwise kept at both ends for as long as the channel is open,
     * because nothing here can tell when the last use of it was. A registration can: what came in
     * with it is called while it stands and never after. Asked from inside an exposed method,
     * before it first waits for anything - afterwards the call is no longer the one being handled.
     */
    holdArguments(): () => void;
    /** Stop: pending calls reject, later calls reject, the port is closed. */
    close(reason?: string): void;
    readonly closed: boolean;
};

/** What {@link RealmEndpoint.setBeforeDeliver} is run ahead of. */
export type RealmDelivery = "call" | "answer";

export type RealmEndpointOptions = {
    /** Which side this is, for error messages. */
    label: string;
    /** A call or callback that failed with nobody waiting on it. */
    onError?: (what: string, error: Error) => void;
    /**
     * How many values one message from the other side may hold; see `WIRE_DEFAULT_MAX_VALUES`.
     * Studio's end leaves it out. A plugin's frame raises it, because what it receives is
     * Studio's own - the asset catalogue of a large project among it.
     */
    maxIncomingValues?: number;
};

/** How many of the other side's functions one endpoint will hold stubs for. */
const MAX_IMPORTED_FUNCTIONS = 50_000;
/** How many of the other side's signals it will follow at once, and how many early aborts it remembers. */
const MAX_IMPORTED_SIGNALS = 10_000;
const MAX_EARLY_ABORTS = 1000;

/**
 * A function of this side's that the other side may call, and how many times it was handed over.
 *
 * The count is what makes letting go safe. "Forget function 7" can cross with a message that hands
 * 7 over again, and forgetting it then would leave the other side holding a stub for nothing. So
 * the other side says how many times it was handed it, and it goes only when that is every time.
 */
type ExportedFunction = { fn: (...args: unknown[]) => unknown; handedOver: number };

/** The other side's function, as this side holds it. */
type ImportedFunction = {
    stub: (...args: unknown[]) => unknown;
    /** How many times it has arrived. */
    arrived: number;
    /** How many registrations hold it; see `holdArguments`. */
    holders: number;
    /** It arrived with something nobody took charge of, so nobody can say when it is done with. */
    kept: boolean;
    released: boolean;
};

type Message =
    | { t: "call"; id: number; method: string; args: unknown[] }
    | { t: "send"; method: string; args: unknown[] }
    | { t: "invoke"; id: number; fn: number; args: unknown[] }
    | { t: "ok"; id: number; value: unknown }
    | { t: "err"; id: number; name: string; message: string }
    | { t: "abort"; signal: number }
    /** These functions of yours will not be called again: each by its id, and how often it arrived. */
    | { t: "release"; fns: Array<[id: number, arrived: number]> };

function asError(value: unknown): Error {
    return value instanceof Error ? value : new Error(String(value));
}

/**
 * A promise that can also be called.
 *
 * A function that lives in the other realm can only answer later, so its stub returns a promise.
 * Code written for a same-page host often takes a returned function and calls it at once -
 * `const stop = session.onEvent(listener); stop();` - and a bare promise there is a `TypeError`.
 * Calling this waits for the answer and calls *that*, which keeps the common shape working; a
 * value that is needed synchronously for anything else still has to be awaited.
 */
function callablePromise(promise: Promise<unknown>): (...args: unknown[]) => unknown {
    const callable = (...args: unknown[]): unknown => callablePromise(promise.then(value => {
        if (typeof value !== "function") {
            throw new TypeError("The other realm answered with a value that is not a function");
        }
        return (value as (...inner: unknown[]) => unknown)(...args);
    }));
    Object.defineProperties(callable, {
        then: { value: promise.then.bind(promise) },
        catch: { value: promise.catch.bind(promise) },
        finally: { value: promise.finally.bind(promise) },
    });
    return callable;
}

export function createRealmEndpoint(port: RealmPort, options: RealmEndpointOptions): RealmEndpoint {
    const methods = new Map<string, RealmMethod>();
    const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    const exportedFunctions = new Map<number, ExportedFunction>();
    const exportedFunctionIds = new WeakMap<object, number>();
    const exportedSignalIds = new WeakMap<AbortSignal, number>();
    const importedFunctions = new Map<number, ImportedFunction>();
    const importedSignals = new Map<number, AbortController>();
    /** Signals that aborted before the message that carries them was read. */
    const abortedEarly = new Set<number>();
    /** The functions that came in with the message being handled now; null between messages. */
    let arriving: Set<number> | null = null;
    let nextId = 1;
    let closed = false;
    let beforeDeliver: ((what: RealmDelivery) => void) | null = null;
    const incoming = { maxValues: options.maxIncomingValues };

    const runBeforeDeliver = (what: RealmDelivery): void => {
        if (!beforeDeliver || closed) {
            return;
        }
        try {
            beforeDeliver(what);
        } catch (error) {
            options.onError?.("before deliver", asError(error));
        }
    };

    const report = (what: string, error: unknown): void => {
        options.onError?.(what, asError(error));
    };

    const post = (message: Message): void => {
        if (closed) {
            return;
        }
        port.postMessage(message);
    };

    const exports: WireExports = {
        exportFunction: fn => {
            const known = exportedFunctionIds.get(fn);
            const held = known === undefined ? undefined : exportedFunctions.get(known);
            if (known !== undefined && held) {
                held.handedOver += 1;
                return known;
            }
            const id = nextId++;
            exportedFunctionIds.set(fn, id);
            exportedFunctions.set(id, { fn, handedOver: 1 });
            return id;
        },
        exportSignal: signal => {
            const known = exportedSignalIds.get(signal);
            if (known !== undefined) {
                return known;
            }
            const id = nextId++;
            exportedSignalIds.set(signal, id);
            if (!signal.aborted) {
                signal.addEventListener("abort", () => post({ t: "abort", signal: id }), { once: true });
            }
            return id;
        },
    };

    const request = (build: (id: number) => Message, what: string): Promise<unknown> => {
        if (closed) {
            return Promise.reject(new Error(`${options.label}: the plugin realm channel is closed (${what})`));
        }
        const id = nextId++;
        const result = new Promise<unknown>((resolve, reject) => {
            pending.set(id, { resolve, reject });
        });
        try {
            post(build(id));
        } catch (error) {
            pending.delete(id);
            return Promise.reject(asError(error));
        }
        return result;
    };

    const imports: WireImports = {
        importFunction: id => {
            let held = importedFunctions.get(id);
            if (!held) {
                if (importedFunctions.size >= MAX_IMPORTED_FUNCTIONS) {
                    throw new RealmWireError("The other realm passed more functions than one channel holds", "");
                }
                const fresh: ImportedFunction = {
                    arrived: 0,
                    holders: 0,
                    kept: false,
                    released: false,
                    stub: (...args) => {
                        if (fresh.released) {
                            const gone = Promise.reject(new Error(`${options.label}: a function was called after what it came with was taken back`));
                            gone.catch(error => report("callback", error));
                            return callablePromise(gone);
                        }
                        runBeforeDeliver("call");
                        const answer = request(
                            callId => ({ t: "invoke", id: callId, fn: id, args: encodeWire(args, exports, "arguments") as unknown[] }),
                            "callback",
                        );
                        // Observed here so a callback nobody awaits does not surface as an unhandled
                        // rejection; a caller that does await still receives the failure.
                        answer.catch(error => report("callback", error));
                        return callablePromise(answer);
                    },
                };
                held = fresh;
                importedFunctions.set(id, held);
            }
            held.arrived += 1;
            if (arriving) {
                arriving.add(id);
            } else {
                held.kept = true;
            }
            return held.stub;
        },
        importSignal: (id, aborted) => {
            const known = importedSignals.get(id);
            if (aborted || abortedEarly.has(id)) {
                // Nothing more will ever be said about it, so there is nothing to remember it for.
                abortedEarly.delete(id);
                importedSignals.delete(id);
                const controller = known ?? new AbortController();
                controller.abort();
                return controller.signal;
            }
            if (known) {
                return known.signal;
            }
            if (importedSignals.size >= MAX_IMPORTED_SIGNALS) {
                throw new RealmWireError("The other realm passed more signals than one channel follows", "");
            }
            const controller = new AbortController();
            importedSignals.set(id, controller);
            return controller.signal;
        },
    };

    /**
     * Read a message's arguments and hand them to what it is for, knowing which functions came with
     * them. Whatever nobody took charge of by the time the handler has returned - or thrown: it may
     * have put some of them to use first - is kept until the channel closes.
     */
    const handle = (args: unknown, run: (args: unknown[]) => unknown): unknown => {
        const mine = new Set<number>();
        arriving = mine;
        try {
            const decoded = decodeArgs(args);
            return run(decoded);
        } finally {
            arriving = null;
            for (const id of mine) {
                const held = importedFunctions.get(id);
                if (held && held.holders === 0) {
                    held.kept = true;
                }
            }
        }
    };
    const holdArguments = (): (() => void) => {
        const mine = arriving ? [...arriving].flatMap(id => {
            const held = importedFunctions.get(id);
            return held ? [{ id, held }] : [];
        }) : [];
        for (const { held } of mine) {
            held.holders += 1;
        }
        let done = false;
        return () => {
            if (done || closed) {
                return;
            }
            done = true;
            const gone: Array<[number, number]> = [];
            for (const { id, held } of mine) {
                held.holders -= 1;
                if (held.holders > 0 || held.kept) {
                    continue;
                }
                held.released = true;
                importedFunctions.delete(id);
                gone.push([id, held.arrived]);
            }
            if (gone.length > 0) {
                post({ t: "release", fns: gone });
            }
        };
    };

    const answer = (id: number, run: () => unknown): void => {
        // Deferred so a handler that throws synchronously is reported the same way as one that
        // rejects, and so the message handler itself never throws into the port.
        Promise.resolve()
            .then(run)
            .then(value => {
                const encoded = encodeWire(value, exports, "result");
                runBeforeDeliver("answer");
                post({ t: "ok", id, value: encoded });
            })
            .catch(error => {
                const failure = asError(error);
                try {
                    post({ t: "err", id, name: failure.name, message: failure.message });
                } catch (postError) {
                    report("reply", postError);
                }
            });
    };

    const decodeArgs = (args: unknown): unknown[] => {
        if (!Array.isArray(args)) {
            throw new RealmWireError("Arguments must arrive as a list", "");
        }
        return decodeWire(args, imports, incoming) as unknown[];
    };

    const receive = (data: unknown): void => {
        if (closed || typeof data !== "object" || data === null) {
            return;
        }
        const message = data as Partial<Message> & { t?: unknown };
        switch (message.t) {
            case "call": {
                const { id, method, args } = message as Extract<Message, { t: "call" }>;
                if (!Number.isSafeInteger(id)) {
                    return;
                }
                answer(id, () => {
                    const handler = typeof method === "string" ? methods.get(method) : undefined;
                    if (!handler) {
                        throw new Error(`${options.label}: no such method: ${String(method)}`);
                    }
                    return handle(args, decoded => handler(...decoded));
                });
                return;
            }
            case "send": {
                const { method, args } = message as Extract<Message, { t: "send" }>;
                Promise.resolve()
                    .then(() => {
                        const handler = typeof method === "string" ? methods.get(method) : undefined;
                        if (!handler) {
                            throw new Error(`${options.label}: no such method: ${String(method)}`);
                        }
                        return handle(args, decoded => handler(...decoded));
                    })
                    .catch(error => report(String(method), error));
                return;
            }
            case "invoke": {
                const { id, fn, args } = message as Extract<Message, { t: "invoke" }>;
                if (!Number.isSafeInteger(id)) {
                    return;
                }
                answer(id, () => {
                    const target = exportedFunctions.get(fn);
                    if (!target) {
                        throw new Error(`${options.label}: no such callback`);
                    }
                    return target.fn(...decodeArgs(args));
                });
                return;
            }
            case "ok": {
                const { id, value } = message as Extract<Message, { t: "ok" }>;
                const waiting = pending.get(id);
                if (!waiting) {
                    return;
                }
                pending.delete(id);
                try {
                    waiting.resolve(decodeWire(value, imports, incoming));
                } catch (error) {
                    waiting.reject(asError(error));
                }
                return;
            }
            case "err": {
                const { id, name, message: text } = message as Extract<Message, { t: "err" }>;
                const waiting = pending.get(id);
                if (!waiting) {
                    return;
                }
                pending.delete(id);
                const error = new Error(typeof text === "string" ? text : "The other realm reported a failure");
                if (typeof name === "string" && name) {
                    error.name = name;
                }
                waiting.reject(error);
                return;
            }
            case "abort": {
                const { signal } = message as Extract<Message, { t: "abort" }>;
                const controller = importedSignals.get(signal);
                if (controller) {
                    importedSignals.delete(signal);
                    controller.abort();
                } else if (Number.isSafeInteger(signal)) {
                    // The abort can overtake the message that carries the signal.
                    abortedEarly.add(signal);
                    if (abortedEarly.size > MAX_EARLY_ABORTS) {
                        abortedEarly.delete(abortedEarly.values().next().value as number);
                    }
                }
                return;
            }
            case "release": {
                const { fns } = message as Extract<Message, { t: "release" }>;
                for (const entry of Array.isArray(fns) ? fns : []) {
                    const [id, arrived] = Array.isArray(entry) ? entry as unknown[] : [];
                    const exported = exportedFunctions.get(id as number);
                    if (!exported || !Number.isSafeInteger(arrived)) {
                        continue;
                    }
                    // Handed over again since: the other side has it anew, and has said only that
                    // it is done with the times before.
                    exported.handedOver -= arrived as number;
                    if (exported.handedOver <= 0) {
                        exportedFunctions.delete(id as number);
                    }
                }
                return;
            }
            default:
                return;
        }
    };

    port.onmessage = event => {
        try {
            receive(event.data);
        } catch (error) {
            report("message", error);
        }
    };
    port.start?.();

    return {
        call: <T,>(method: string, ...args: unknown[]) => {
            let encoded: unknown[];
            try {
                encoded = encodeWire(args, exports, method) as unknown[];
            } catch (error) {
                return Promise.reject(asError(error));
            }
            return request(id => ({ t: "call", id, method, args: encoded }), method) as Promise<T>;
        },
        send: (method, ...args) => {
            try {
                post({ t: "send", method, args: encodeWire(args, exports, method) as unknown[] });
            } catch (error) {
                report(method, error);
            }
        },
        expose: added => {
            for (const [name, handler] of Object.entries(added)) {
                if (methods.has(name)) {
                    throw new Error(`${options.label}: method is already exposed: ${name}`);
                }
                if (typeof handler !== "function") {
                    throw new Error(`${options.label}: exposed method is not a function: ${name}`);
                }
                methods.set(name, handler);
            }
        },
        setBeforeDeliver: hook => {
            beforeDeliver = hook;
        },
        holdArguments,
        close: reason => {
            if (closed) {
                return;
            }
            closed = true;
            beforeDeliver = null;
            const error = new Error(`${options.label}: the plugin realm channel closed${reason ? ` (${reason})` : ""}`);
            for (const waiting of pending.values()) {
                waiting.reject(error);
            }
            pending.clear();
            exportedFunctions.clear();
            importedFunctions.clear();
            for (const controller of importedSignals.values()) {
                controller.abort();
            }
            importedSignals.clear();
            abortedEarly.clear();
            port.onmessage = null;
            port.close?.();
        },
        get closed() {
            return closed;
        },
    };
}
