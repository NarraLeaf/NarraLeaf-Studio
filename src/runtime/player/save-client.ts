import type {
    PlayerHostBridge, PlayerHostError, PlayerHostParams, PlayerHostResponse, PlayerHostResult, PlayerSaveOperation,
} from "@shared/types/playerHost";

type SaveMethod = "saves.write" | "persistence.setValue";
type PendingSave = { method: SaveMethod; target: string; operationId: string };
type SaveStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

export type SaveLookup =
    | { state: "unavailable"; error: PlayerHostError }
    | { state: "noEvidence" }
    | { state: "complete" | "refused" | "aborted" | "pending"; receipt: PlayerSaveOperation };

export type RecoveredSave = {
    entry: PendingSave;
    result: SaveLookup;
    current?: PlayerHostResponse<unknown>;
    readError?: unknown;
    acknowledge?: () => void;
};

/** Opt in on hosts with first-write receipts. The adapter supplies its timeout-aware transport. */
export function createPlayerSaveClient(host: Pick<PlayerHostBridge, "request">, gameId: string, storage: SaveStorage) {
    const prefix = `nl.save.v1:${gameId}:`;
    const keyOf = ({ method, target }: Pick<PendingSave, "method" | "target">) => prefix + JSON.stringify([method, target]);

    function pending(): PendingSave[] {
        const entries: PendingSave[] = [];
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (!key?.startsWith(prefix)) continue;
            const [method, target] = JSON.parse(key.slice(prefix.length));
            const operationId = storage.getItem(key);
            if ((method !== "saves.write" && method !== "persistence.setValue") || typeof target !== "string" || !operationId) {
                throw new Error("Invalid pending save record");
            }
            entries.push({ method, target, operationId });
        }
        return entries;
    }

    function clear(entry: PendingSave) {
        const key = keyOf(entry);
        if (storage.getItem(key) === entry.operationId) storage.removeItem(key);
    }

    function start<M extends SaveMethod>(method: M, target: string, params: Omit<PlayerHostParams<M>, "operationId">) {
        const key = keyOf({ method, target });
        if (storage.getItem(key) !== null) throw new Error("Check the outstanding save operation first");
        const operationId = crypto.randomUUID();
        storage.setItem(key, operationId);
        const entry = { method, target, operationId };
        const response = host.request<PlayerHostResult<M>>(method, { ...params, operationId }).then(reply => {
            if (reply.ok) {
                if (method === "saves.write" ? reply.result?.written !== true : reply.result !== null) {
                    throw new Error("Unexpected save response");
                }
                clear(entry);
            } else if (reply.error.code === "invalid_argument") {
                clear(entry);
            }
            return reply;
        });
        return { ...entry, response };
    }

    async function lookup(operationId: string): Promise<SaveLookup> {
        const reply = await host.request<PlayerSaveOperation | null>("saves.getOperation", { operationId });
        if (!reply.ok) return { state: "unavailable", error: reply.error };
        const receipt = reply.result;
        if (receipt === null) return { state: "noEvidence" };
        if (receipt.operationId !== operationId || !["matches", "absent", "changed", "unknown"].includes(receipt.current)) {
            throw new Error("Unexpected save receipt");
        }
        const state = receipt.phase === "COMPLETE" ? "complete" : receipt.phase === "ABORTED" ? "aborted"
            : receipt.phase === "RETAINED" && receipt.refusal ? "refused" : "pending";
        return { state, receipt };
    }

    async function recover(entry: PendingSave): Promise<RecoveredSave> {
        const result = await lookup(entry.operationId);
        if (result.state === "pending" || result.state === "unavailable") return { entry, result };
        try {
            const current = entry.method === "saves.write"
                ? await host.request<PlayerHostResult<"saves.read">>("saves.read", { id: entry.target })
                : await host.request("persistence.getValue", { key: entry.target });
            return { entry, result, current, ...(current.ok && { acknowledge: () => clear(entry) }) };
        } catch (readError) {
            return { entry, result, readError };
        }
    }

    return {
        write: (input: Omit<PlayerHostParams<"saves.write">, "operationId">) => start("saves.write", input.id.trim(), input),
        setValue: (key: string, value: unknown) => start("persistence.setValue", key, { key, value }),
        hasPending: (method: SaveMethod, target: string) => storage.getItem(keyOf({ method, target })) !== null,
        lookup,
        recoverPending: () => Promise.allSettled(pending().map(recover)),
    };
}
