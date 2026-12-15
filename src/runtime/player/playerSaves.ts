import {
    PLAYER_HOST_METHOD,
    type PlayerHostBridge,
    type PlayerHostResponse,
    type PlayerSaveRecord,
    type PlayerSaveWriteInput,
} from "@shared/types/playerHost";
import type { RuntimeSaveFeedback } from "../runtimeSaveFailures";
import { createPlayerSaveClient, type RecoveredSave } from "./save-client";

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

function review({ entry, result, current, readError, acknowledge }: RecoveredSave, log: Log) {
    const operation = `${entry.method} ${entry.operationId}`;
    if (result.state === "unavailable") {
        log("warning", `${operation} lookup failed: ${result.error.message}`);
        return;
    }
    const read = !current?.ok || current.result === undefined
        ? `unavailable (${String(readError ?? (current && !current.ok ? current.error.message : undefined) ?? "invalid reply")})`
        : current.result === null ? "null" : "present";
    if (result.state === "noEvidence") {
        log("warning", `${operation} has no receipt, fresh read: ${read}. The outcome remains unresolved.`);
        return;
    }
    const { receipt } = result;
    const summary = `${operation}: ${receipt.phase}, current file: ${receipt.current}`;
    if (result.state === "pending" || receipt.current === "unknown") {
        log("warning", summary);
        return;
    }
    if (!current?.ok || current.result === undefined) {
        log("warning", `${summary}, fresh read: ${read}`);
        return;
    }
    const value = current.result;
    if (entry.method === "saves.write" && value !== null) {
        const record = value as PlayerSaveRecord;
        if (record.version !== 1 || record.metadata?.type !== "save" || record.metadata.id !== entry.target ||
            record.savedGame === undefined) {
            log("warning", `${summary}. Unexpected slot record.`);
            return;
        }
    }
    // A null persistence value can also be the value that was written.
    if ((receipt.current === "absent" && value !== null) ||
        (result.state === "complete" && receipt.current === "matches" && entry.method === "saves.write" && value === null)) {
        log("warning", `${summary}. The fresh read conflicts with the receipt.`);
        return;
    }
    const matched = result.state === "complete" && receipt.current === "matches";
    log(matched ? "info" : "warning", `${summary}, fresh read: ${read}${receipt.refusal ? ` (${receipt.refusal})` : ""}`);
    acknowledge?.();
}

async function recover(client: Client, log: Log) {
    for (const outcome of await client.recoverPending()) {
        if (outcome.status === "fulfilled") {
            review(outcome.value, log);
        } else {
            log("warning", `Save lookup failed: ${String(outcome.reason)}`);
        }
    }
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
    notify?: (entry: RecoveredSave["entry"], check: Check) => void,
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
            const probe = await request(PLAYER_HOST_METHOD.savesGetOperation, { operationId: "studio.receipts.v1" });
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

    // Scope the shared client's recovery scan to one target. Acknowledgements still read live storage.
    function targetClient(gameId: string, targetKey: string) {
        const key = `nl.save.v1:${gameId}:${targetKey}`;
        let expired = false;
        let releasedId: string | null = null;
        // Keep the original transport alive for the client's validation and exact-ID cleanup.
        async function transport<T>(method: string, params?: unknown) {
            if (method !== "saves.write" && method !== "persistence.setValue") return request<T>(method, params);
            const reply = await dispatch<T>(method, params);
            if (expired && !reply.ok) throw new Error(`Late refusal: ${reply.error.message}`);
            return reply;
        }
        const client = createPlayerSaveClient({ request: transport }, gameId, {
            length: 1,
            key: index => index === 0 ? key : null,
            getItem: name => localStorage.getItem(name),
            setItem(name, value) {
                localStorage.setItem(name, value);
                if (localStorage.getItem(name) !== value) throw new Error("Save reservation was not stored");
            },
            removeItem(name) {
                const id = localStorage.getItem(name);
                localStorage.removeItem(name);
                if (localStorage.getItem(name) === null) releasedId = id;
            },
        });
        return {
            client,
            pendingId: () => localStorage.getItem(key),
            expire() { expired = true; },
            get expired() { return expired; },
            get releasedId() { return releasedId; },
        };
    }

    const queues = new Map<string, Promise<void>>();
    const startupChecks = new Map<string, Promise<void>>();
    let startup: Promise<void> | undefined;

    function checkFor(scope: ReturnType<typeof targetClient>, id: string): Check {
        return async () => {
            if (scope.pendingId() === id) await recover(scope.client, log);
            return scope.releasedId === id && scope.pendingId() === null ? "checked" : "unknown";
        };
    }

    async function checkAtStartup(game: string, key: string) {
        const [method, target] = JSON.parse(key);
        if (key !== JSON.stringify([method, target])) throw new Error("Invalid pending save key");
        const scope = targetClient(game, key);
        const operationId = scope.pendingId();
        await recover(scope.client, log);
        // A queued mutation owns feedback for its target. Keep earlier checks out of newer notices.
        if (!operationId || queues.has(key) || scope.pendingId() !== operationId) return;
        notify?.({ method, target, operationId }, checkFor(scope, operationId));
    }

    async function initialize() {
        try {
            if (await ready() === "unsupported" || !gameId) return;
            const prefix = `nl.save.v1:${gameId}:`;
            for (let i = 0; i < localStorage.length; i++) {
                const name = localStorage.key(i);
                if (!name?.startsWith(prefix)) continue;
                const key = name.slice(prefix.length);
                // Mutations already waiting on the probe perform their own check before dispatch.
                if (queues.has(key)) continue;
                const check = checkAtStartup(gameId, key)
                    .catch(error => log("warning", `Save recovery unavailable: ${String(error)}`))
                    .finally(() => startupChecks.delete(key));
                startupChecks.set(key, check);
            }
            await Promise.all(startupChecks.values());
        } catch (error) {
            log("warning", `Save recovery unavailable: ${String(error)}`);
        }
    }

    function mutate<T>(method: string, params: unknown, target: string, feedback?: RuntimeSaveFeedback, start?: (client: Client) => {
        operationId: string;
        response: Promise<PlayerHostResponse<unknown>>;
    }): Promise<T> {
        const pendingMethod = method.startsWith("saves.") ? "saves.write" : "persistence.setValue";
        const key = JSON.stringify([pendingMethod, target]);
        const write = (queues.get(key) ?? Promise.resolve()).then(async () => {
            const receipts = await ready();
            const scope = gameId ? targetClient(gameId, key) : null;
            const client = scope?.client;
            function offerReview(id: string) {
                if (!scope || receipts === "unsupported") return;
                feedback?.offer(checkFor(scope, id));
            }
            if (client?.hasPending(pendingMethod, target)) {
                if (receipts !== "unsupported") await (startupChecks.get(key) ?? recover(client, log));
                const id = scope?.pendingId();
                if (id != null) {
                    offerReview(id);
                    throw new Error("Check the outstanding save operation first");
                }
            }
            const operation = client && receipts !== "unsupported" && start ? start(client) : null;
            try {
                const reply = operation && scope
                    ? await bounded(method, operation.response, scope.expire)
                    : await request<T>(method, params);
                if (!reply.ok) throw new Error(`Player host refused ${method}: ${reply.error.message}`);
                if (!operation) validateUntaggedResult(method, reply.result);
                return reply.result as T;
            } catch (error) {
                if (operation && scope) {
                    const id = operation.operationId;
                    if (scope.expired) {
                        void operation.response.then(reply => {
                            if (reply.ok && scope.releasedId === id && scope.pendingId() === null) feedback?.resolve();
                        }).catch(reason => log("warning", `Late ${method} failed: ${String(reason)}`));
                    }
                    try {
                        if (scope.pendingId() === id) {
                            offerReview(id);
                            if (receipts === "supported") {
                                const lookup = recover(scope.client, log);
                                if (scope.expired) {
                                    void lookup.catch(reason => log("warning", `Save lookup failed: ${String(reason)}`));
                                } else {
                                    await lookup;
                                }
                            }
                        }
                    } catch (reason) {
                        log("warning", `Save lookup failed: ${String(reason)}`);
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
