import {
    PLAYER_HOST_METHOD,
    type PlayerHostBridge,
    type PlayerHostResponse,
    type PlayerSaveRecord,
    type PlayerSaveWriteInput,
} from "@shared/types/playerHost";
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

export function createPlayerSaves(send: PlayerHostBridge["request"], log: Log) {
    // The client must see the timeout before a late reply can release its reservation.
    async function request<T>(method: string, params?: unknown): Promise<PlayerHostResponse<T>> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const reply = await Promise.race([
                send<T>(method, params),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new Error(`Player host timed out: ${method}`)), 10000);
                }),
            ]);
            if (typeof reply?.ok !== "boolean") throw new Error(`Unexpected Player response: ${method}`);
            return reply;
        } finally {
            clearTimeout(timer);
        }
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
        const client = createPlayerSaveClient({ request }, gameId, {
            length: 1,
            key: index => index === 0 ? key : null,
            getItem: name => localStorage.getItem(name),
            setItem(name, value) {
                localStorage.setItem(name, value);
                if (localStorage.getItem(name) !== value) throw new Error("Save reservation was not stored");
            },
            removeItem: name => localStorage.removeItem(name),
        });
        return { client, owns: (id: string) => localStorage.getItem(key) === id };
    }

    const queues = new Map<string, Promise<void>>();
    function mutate<T>(method: string, params: unknown, target: string, start?: (client: Client) => {
        operationId: string;
        response: Promise<PlayerHostResponse<unknown>>;
    }): Promise<T> {
        const pendingMethod = method.startsWith("saves.") ? "saves.write" : "persistence.setValue";
        const key = JSON.stringify([pendingMethod, target]);
        const write = (queues.get(key) ?? Promise.resolve()).then(async () => {
            const receipts = await ready();
            const scope = gameId ? targetClient(gameId, key) : null;
            const client = scope?.client;
            if (client?.hasPending(pendingMethod, target)) {
                if (receipts !== "unsupported") await recover(client, log);
                if (client.hasPending(pendingMethod, target)) throw new Error("Check the outstanding save operation first");
            }
            const operation = client && receipts !== "unsupported" && start ? start(client) : null;
            try {
                const reply = await (operation?.response ?? request<T>(method, params));
                if (!reply.ok) throw new Error(`Player host refused ${method}: ${reply.error.message}`);
                if (!operation) validateUntaggedResult(method, reply.result);
                return reply.result as T;
            } catch (error) {
                if (operation && receipts === "supported" && scope?.owns(operation.operationId)) {
                    await recover(scope.client, log);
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
        initialize: async () => {
            try {
                if (await ready() === "supported" && gameId) {
                    await recover(createPlayerSaveClient({ request }, gameId, localStorage), log);
                }
            } catch (error) {
                log("warning", `Save recovery unavailable: ${String(error)}`);
            }
        },
        write: (input: Omit<PlayerSaveWriteInput, "operationId">) =>
            mutate<void>(PLAYER_HOST_METHOD.savesWrite, input, input.id.trim(), client => client.write(input)),
        setValue: (key: string, value: unknown) =>
            mutate<void>(PLAYER_HOST_METHOD.persistenceSetValue, { key, value }, key, client => client.setValue(key, value)),
        delete: (id: string) => mutate<{ deleted: boolean }>(PLAYER_HOST_METHOD.savesDelete, { id }, id.trim()),
        removeValue: (key: string) => mutate<void>(PLAYER_HOST_METHOD.persistenceRemoveValue, { key }, key),
    };
}
