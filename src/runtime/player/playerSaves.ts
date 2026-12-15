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

    async function connect() {
        // Both generations advertise saves.file. Only an explicit unsupported reply selects legacy writes.
        const probe = await request(PLAYER_HOST_METHOD.savesGetOperation, { operationId: "studio.receipts.v1" });
        const gameId = gameIdFromHostname(location.hostname);
        if (!probe.ok && probe.error.code !== "unsupported") throw new Error(probe.error.message);
        if (probe.ok && probe.result !== null) throw new Error("Unexpected save operation probe response");
        if (probe.ok && !gameId) throw new Error("Unknown Player game origin");
        const client = gameId ? createPlayerSaveClient({ request }, gameId, localStorage) : null;
        if (client && probe.ok) await recover(client, log);
        return { client, receipts: probe.ok };
    }

    let connection: ReturnType<typeof connect> | undefined;
    function ready() {
        return connection ??= connect().catch(error => {
            connection = undefined;
            throw error;
        });
    }

    // Serialize mutations through recovery, including consecutive fire-and-forget preference updates.
    let queue = Promise.resolve();
    function mutate<T>(method: string, params: unknown, target: string, start?: (client: Client) => {
        response: Promise<PlayerHostResponse<unknown>>;
    }): Promise<T> {
        const write = queue.then(async () => {
            const { client, receipts } = await ready();
            const pendingMethod = method.startsWith("saves.") ? "saves.write" : "persistence.setValue";
            if (client?.hasPending(pendingMethod, target)) throw new Error("Check the outstanding save operation first");
            const operation = client && receipts && start ? start(client) : null;
            try {
                const reply = await (operation?.response ?? request<T>(method, params));
                if (!reply.ok) throw new Error(`Player host refused ${method}: ${reply.error.message}`);
                return reply.result as T;
            } catch (error) {
                if (operation && client?.hasPending(pendingMethod, target)) await recover(client, log);
                throw error;
            }
        });
        queue = write.then(() => undefined, error => log("error", `${method} failed: ${String(error)}`));
        return write;
    }

    return {
        initialize: async () => {
            try {
                await ready();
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
