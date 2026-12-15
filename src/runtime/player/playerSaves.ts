import {
    PLAYER_HOST_METHOD,
    type PlayerHostBridge,
    type PlayerHostResponse,
    type PlayerSaveWriteInput,
} from "@shared/types/playerHost";
import type { RuntimeSaveFeedback, ReviewState } from "../runtimeSaveFailures";
import { createPlayerSaveClient, validateSaveExchange, type RecoveredSave } from "./save-client";

type Client = ReturnType<typeof createPlayerSaveClient>;
type Log = (level: "info" | "warning" | "error", message: string) => void;

// Both Player hosts assign a game its own origin. Keep this parser in sync with desktop library.ts.
function gameIdFromHostname(hostname: string): string | null {
    const labels = hostname.toLowerCase().split(".");
    if (labels.length !== 4 || labels[2] !== "game" || labels[3] !== "localhost") {
        return null;
    }
    const [publisher, game] = labels;
    if (!publisher || !game) {
        return null;
    }
    return `@${publisher}/${game}`;
}

function validateUntaggedResult(method: string, result: unknown) {
    if (method === "persistence.removeValue") return;
    if (method === "persistence.setValue" && result === null) return;
    if (result && typeof result === "object") {
        if (method === "saves.write" && "written" in result && result.written === true) return;
        if (method === "saves.delete" && "deleted" in result && typeof result.deleted === "boolean") return;
    }
    throw new Error(`Unexpected save response: ${method}`);
}

type Check = Parameters<RuntimeSaveFeedback["offer"]>[0];

export function createPlayerSaves(
    send: PlayerHostBridge["request"], log: Log,
    notify?: (entry: RecoveredSave["entry"] | undefined, check: Check, state: ReviewState) => void,
) {
    async function dispatch<T>(method: string, params?: unknown): Promise<PlayerHostResponse<T>> {
        const reply = await send<T>(method, params);
        if (typeof reply?.ok !== "boolean") throw new Error(`Unexpected Player response: ${method}`);
        return reply;
    }

    async function bounded<T>(method: string, response: Promise<T>, onTimeout?: () => void): Promise<T> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                response,
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => {
                        onTimeout?.();
                        reject(new Error(`Player host timed out: ${method}`));
                    }, 10000);
                }),
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    function request<T>(method: string, params?: unknown) {
        return bounded(method, dispatch<T>(method, params));
    }

    async function probeReceipts(): Promise<"supported" | "unsupported" | "unavailable"> {
        // Both generations advertise saves.file. Only an explicit unsupported reply selects legacy writes.
        try {
            const params = { operationId: "studio.receipts.v1" };
            const probe = await request(PLAYER_HOST_METHOD.savesGetOperation, params);
            validateSaveExchange("saves.getOperation", params, probe);
            if (!probe.ok) {
                if (probe.error.code === "unsupported") return "unsupported";
                throw new Error(probe.error.message);
            }
            if (probe.result !== null) throw new Error("Unexpected save operation probe response");
            return "supported";
        } catch (error) {
            log("warning", `Save receipt probe failed: ${String(error)}`);
            return "unavailable";
        }
    }

    const gameId = gameIdFromHostname(location.hostname);
    // Share a single probe. A target with a reservation can still query its own ID after a probe failure.
    let probe: ReturnType<typeof probeReceipts> | undefined;
    async function ready() {
        const receipts = await (probe ??= probeReceipts());
        if (!gameId && receipts !== "unsupported") throw new Error("Unknown Player game origin");
        return receipts;
    }

    type Entry = RecoveredSave["entry"];
    type Scope = Pick<Entry, "method" | "target">;
    const queues = new Map<string, Promise<void>>();
    let startup: Promise<void> | undefined;
    let shared: Client | undefined;
    let listed = false;
    const reads = new Map<string, Promise<PlayerHostResponse<unknown>>>();
    let listing: Promise<PlayerHostResponse<unknown>> | undefined;

    // Only the caller's deadline expires. The client owns the original response and its acknowledgement.
    function transport<T>(method: string, params?: unknown): Promise<PlayerHostResponse<T>> {
        if (method === "saves.write" || method === "persistence.setValue") return dispatch<T>(method, params);
        // Share overlapping recovery reads on receipt-only hosts. Numbered writes require fresh evidence after status changes.
        if (!listed && (method === "saves.getOperation" || method === "saves.read")) {
            const key = JSON.stringify([method, params]);
            const active = reads.get(key) ?? request(method, params).finally(() => { reads.delete(key); });
            reads.set(key, active);
            return active as Promise<PlayerHostResponse<T>>;
        }
        if (method !== "saves.listPendingWrites") return request<T>(method, params);
        listing ??= request(method, params).then(reply => {
            if (reply.ok) listed = true;
            return reply;
        }).finally(() => { listing = undefined; });
        return listing as Promise<PlayerHostResponse<T>>;
    }

    function clientForGame() {
        if (!gameId) throw new Error("Unknown Player game origin");
        return shared ??= createPlayerSaveClient({ request: transport }, gameId, localStorage, { reconciliation: true });
    }

    function checkFor(client: Client, entry: Entry, stop = false): () => Promise<ReviewState> {
        return async () => {
            if (!client.isPending(entry)) return { phase: "unknownResult" };
            if (stop) {
                const response = await client.closeOperation(entry);
                if (!response.ok) return { phase: response.error.code === "unsupported" ? "unsupported" : "checkFailed" };
            }
            for (const item of await client.recoverPending(entry)) {
                if (item.status === "fulfilled" && item.value.entry.operationId === entry.operationId) {
                    return settle(client, item.value);
                }
            }
            return { phase: "checkFailed" };
        };
    }

    async function settle(client: Client, review: RecoveredSave): Promise<ReviewState> {
        const { entry, result, status, present, current } = review;
        const details: Pick<ReviewState, "history" | "current"> = {
            history: status?.state === "closed" ? "closed" : result.state === "complete" ? "firstComplete"
                : result.state === "aborted" ? "firstAborted" : result.state === "refused" ? "refused" : "historyUnknown",
            current: present === false ? "missing" : present && current?.ok
                ? current.result === null ? "storedNull" : "present" : undefined,
        };
        if (review.acknowledge) {
            try {
                await review.acknowledge();
                return { ...details, phase: client.isPending(entry) ? "ackFailed" : "checked" };
            } catch (error) {
                log("warning", `Save confirmation failed: ${String(error)}`);
                return { ...details, phase: "ackFailed" };
            }
        }
        if (result.state === "unavailable") {
            return { ...details, phase: result.error.code === "unsupported" ? "unsupported" : "checkFailed" };
        }
        if (result.state === "pending" || status?.state === "pending") return { ...details, phase: "pending" };
        if (status?.state === "unseen" && result.state === "noEvidence") {
            return { ...details, phase: "unseen", close: checkFor(client, entry, true) };
        }
        if (review.readError || (current && present === undefined)) return { ...details, phase: "readFailed" };
        if (!status && result.state === "noEvidence" && current) return { ...details, phase: "unsupported" };
        return { ...details, phase: current ? "unknownResult" : "checkFailed" };
    }

    async function recover(client: Client, scope?: Scope, feedback?: RuntimeSaveFeedback) {
        let failed = false;
        let offered = false;
        for (const item of await client.recoverPending(scope)) {
            if (item.status === "rejected") {
                log("warning", `Save lookup failed: ${String(item.reason)}`);
                failed = true;
                continue;
            }
            const { entry } = item.value;
            if (!client.isPending(entry)) continue;
            const state = await settle(client, item.value);
            const { result } = item.value;
            if (result.state === "noEvidence") log("warning", "Save lookup returned no receipt");
            if ("receipt" in result) {
                const { phase, current } = result.receipt;
                log(state.phase === "checked" && current === "matches" ? "info" : "warning", `${phase}, current file: ${current}`);
            }
            if (!client.isPending(entry)) continue;
            // A queued mutation reviews its own target and publishes the failure with the requested action.
            if (!scope && queues.has(JSON.stringify([entry.method, entry.target]))) continue;
            const check = checkFor(client, entry);
            if (feedback && !offered) {
                feedback.offer(check, `write:${entry.operationId}`, state);
                offered = true;
            } else notify?.(entry, check, state);
        }
        if (failed) throw new Error("Could not check all outstanding writes");
    }

    async function scan(): Promise<ReviewState> {
        try {
            const receipts = await ready();
            if (gameId || receipts !== "unsupported") await recover(clientForGame());
            return { phase: "checked" };
        } catch (error) {
            log("warning", `Save recovery unavailable: ${String(error)}`);
            return { phase: "checkFailed" };
        }
    }

    async function initialize() {
        const state = await scan();
        if (state.phase !== "checked") notify?.(undefined, scan, state);
    }

    function mutate<T>(method: string, params: unknown, target: string, feedback?: RuntimeSaveFeedback, start?: (client: Client) => {
        operationId: string;
        response: Promise<PlayerHostResponse<unknown>>;
    }): Promise<T> {
        const pendingMethod = method.startsWith("saves.") ? "saves.write" : "persistence.setValue";
        const key = JSON.stringify([pendingMethod, target]);
        const write = (queues.get(key) ?? Promise.resolve()).then(async () => {
            const receipts = await ready();
            const client = gameId ? clientForGame() : undefined;
            const scope: Scope = { method: pendingMethod, target };
            if (client) {
                try {
                    await recover(client, scope, feedback);
                } catch (error) {
                    feedback?.offer(scan, "scan", { phase: "checkFailed" });
                    throw error;
                }
                if (client.hasPending(pendingMethod, target)) throw new Error("Check the outstanding save operation first");
            }
            const operation = client && (receipts !== "unsupported" || listed) && start ? start(client) : null;
            let expired = false;
            try {
                const reply = operation ? await bounded(method, operation.response, () => { expired = true; })
                    : await request<T>(method, params);
                if (!reply.ok) throw new Error(`Player host refused ${method}: ${reply.error.message}`);
                if (!operation) validateUntaggedResult(method, reply.result);
                return (start ? undefined : reply.result) as T;
            } catch (error) {
                if (client && operation) {
                    const entry = { ...scope, operationId: operation.operationId };
                    const check = checkFor(client, entry);
                    feedback?.offer(check, `write:${entry.operationId}`);
                    if (expired) {
                        void operation.response.then(reply => {
                            if (reply.ok) feedback?.resolve();
                            else log("warning", `Late ${method} refused: ${reply.error.message}`);
                        }).catch(reason => log("warning", `Late ${method} failed: ${String(reason)}`));
                    }
                    if (receipts === "supported") {
                        void check().then(state => {
                            if (state.phase === "checked") feedback?.resolve();
                            else if (client.isPending(entry)) notify?.(entry, check, state);
                        }).catch(reason => log("warning", `Save lookup failed: ${String(reason)}`));
                    }
                }
                throw error;
            }
        });
        const tail = write.then(() => undefined, error => log("error", `${method} failed: ${String(error)}`));
        queues.set(key, tail);
        void tail.then(() => {
            if (queues.get(key) === tail) queues.delete(key);
        });
        return write;
    }

    return {
        initialize: () => startup ??= initialize(),
        write: (input: Omit<PlayerSaveWriteInput, "operationId">, feedback?: RuntimeSaveFeedback) =>
            mutate<void>(PLAYER_HOST_METHOD.savesWrite, input, input.id.trim(), feedback, client => client.write(input)),
        setValue: (key: string, value: unknown, feedback?: RuntimeSaveFeedback) =>
            mutate<void>(PLAYER_HOST_METHOD.persistenceSetValue, { key, value }, key, feedback, client => client.setValue(key, value)),
        delete: (id: string, feedback?: RuntimeSaveFeedback) =>
            mutate<{ deleted: boolean }>(PLAYER_HOST_METHOD.savesDelete, { id }, id.trim(), feedback),
        removeValue: (key: string, feedback?: RuntimeSaveFeedback) =>
            mutate<void>(PLAYER_HOST_METHOD.persistenceRemoveValue, { key }, key, feedback),
    };
}
