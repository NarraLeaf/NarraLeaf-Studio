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
    status?: WriteStatus;
    present?: boolean;
    current?: PlayerHostResponse<unknown>;
    readError?: unknown;
    acknowledge?: () => void | Promise<void>;
};

type SaveTarget = Pick<PendingSave, "method" | "target">;

function canonical(method: SaveMethod, target: string) {
    return method === "saves.write" ? target.trim() : target;
}

function sameTarget(a: SaveTarget, b: SaveTarget) {
    return a.method === b.method && a.target === b.target;
}

function validEntry(entry: PendingSave) {
    const { method, target, operationId } = entry;
    return validId(operationId) &&
        typeof target === "string" && target.length > 0 && (method === "persistence.setValue" ? target.length <= 512 :
            method === "saves.write" && target === target.trim() && target.length <= 200 &&
            target !== "." && target !== ".." && !/[\\/\u0000-\u001f\u007f]/.test(target));
}

function object(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && Object.prototype.toString.call(value) === "[object Object]";
}

function fields(value: unknown, ...names: string[]): value is Record<string, unknown> {
    return object(value) && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
}

/**
 * A fresh operation id, in the shape `validId` accepts.
 *
 * `crypto.randomUUID` needs a secure context and a WebView new enough to have it; the id only
 * has to be unique for one installation, which a timestamp and a random suffix already are. The
 * Player repo's copy of this file carries the same helper - keep the two in step.
 */
function newOperationId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function validId(id: unknown): id is string {
    return typeof id === "string" && /^[A-Za-z0-9_.-]{1,128}$/.test(id);
}

function successful(method: SaveMethod, reply: unknown) {
    return fields(reply, "ok", "result") && reply.ok === true && (method === "saves.write"
        ? fields(reply.result, "written") && reply.result.written === true : reply.result === null);
}

function checkReply<T>(reply: PlayerHostResponse<T>) {
    if (fields(reply, "ok", "result") && reply.ok === true && reply.result !== undefined) return reply;
    if (fields(reply, "ok", "error") && reply.ok === false && object(reply.error)) {
        const { error } = reply;
        const names = Object.hasOwn(error, "data") ? ["code", "message", "data"] : ["code", "message"];
        if (fields(error, ...names) && typeof error.message === "string" &&
            ["unsupported", "invalid_argument", "not_found", "conflict", "denied", "io_error", "internal"].includes(error.code)) {
            return reply;
        }
    }
    throw new Error("Unexpected save response");
}

type ListedWrite = PlayerHostResult<"saves.listPendingWrites">[number];
type WriteStatus = PlayerHostResult<"saves.getWriteStatus">;
type OperationMethod = "saves.getOperation" | "saves.getWriteStatus" | "saves.closeOperation" |
    "saves.listPendingWrites" | "saves.acknowledgeWrite";

function listedEntry({ kind, operationId, target }: Pick<ListedWrite, "kind" | "operationId" | "target">): PendingSave {
    return { method: kind === "slot" ? "saves.write" : "persistence.setValue", operationId, target };
}

function known(state: unknown) {
    return state === "pending" || state === "ended" || state === "closed";
}

function validList(rows: unknown) {
    if (!Array.isArray(rows)) return false;
    const ids = new Set<string>();
    for (const row of rows) {
        if (!fields(row, "operationId", "kind", "target", "state")) return false;
        const { kind, target, operationId, state } = row;
        if (!known(state) || (kind !== "slot" && kind !== "persistence") || typeof target !== "string" ||
            typeof operationId !== "string" || ids.has(operationId) || !validEntry(listedEntry({ kind, target, operationId }))) {
            return false;
        }
        ids.add(operationId);
    }
    return true;
}

function validReceipt(receipt: unknown, id: unknown) {
    return receipt === null || (object(receipt) && receipt.operationId === id && typeof receipt.phase === "string" &&
        receipt.phase.length > 0 && typeof receipt.current === "string" &&
        ["matches", "absent", "changed", "unknown"].includes(receipt.current) &&
        (Object.hasOwn(receipt, "refusal")
            ? fields(receipt, "operationId", "phase", "current", "refusal") && typeof receipt.refusal === "string" && receipt.refusal.length > 0
            : fields(receipt, "operationId", "phase", "current")));
}

function checkParams(method: OperationMethod, params: unknown) {
    if (method === "saves.listPendingWrites" ? fields(params) : fields(params, "operationId") && validId(params.operationId)) return;
    throw Object.assign(new Error("Invalid save operation parameters"), { code: "invalid_argument" });
}

/** Validate the original request and its reply together, including replies delivered out of band. */
export function validateSaveExchange(method: OperationMethod | SaveMethod, params: unknown, reply: PlayerHostResponse<unknown>) {
    if (method !== "saves.write" && method !== "persistence.setValue") checkParams(method, params);
    checkReply(reply);
    if (!reply.ok) return;
    const id = object(params) ? params.operationId : undefined;
    const value = reply.result;
    switch (method) {
        case "saves.write":
        case "persistence.setValue":
            if (successful(method, reply)) return;
            break;
        case "saves.getOperation":
            if (validReceipt(value, id)) return;
            break;
        case "saves.listPendingWrites":
            if (validList(value)) return;
            break;
        case "saves.acknowledgeWrite":
            if (value === null) return;
            break;
        case "saves.closeOperation":
        case "saves.getWriteStatus":
            if (fields(value, "operationId", "state") && value.operationId === id &&
                (known(value.state) || (method === "saves.getWriteStatus" && value.state === "unseen"))) return;
    }
    throw new Error(`Unexpected save response: ${method}`);
}

/** Keep the original target key for new writes. Other IDs discovered for it have independent keys. */
function reservations(storage: SaveStorage, gameId: string, strict: boolean) {
    const prefix = `nl.save.v1:${gameId}:`;
    const keyOf = ({ method, target }: SaveTarget) => prefix + JSON.stringify([method, target]);
    const extraKey = ({ method, target, operationId }: PendingSave) => prefix + JSON.stringify([method, target, operationId]);

    function pending(scope?: SaveTarget, listedIds?: Set<string>): PendingSave[] {
        const entries = new Map<string, PendingSave>();
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (strict && key === null) throw new Error("Missing save storage key");
            if (!key?.startsWith(`${prefix}[`)) continue;
            const parts = JSON.parse(key.slice(prefix.length));
            if (!Array.isArray(parts)) throw new Error("Invalid pending save key");
            const [method, target] = parts;
            if (scope && !sameTarget(scope, { method, target })) {
                // A listed ID for this scope cannot belong to another target locally.
                if (listedIds?.has(storage.getItem(key) ?? "")) throw new Error("Conflicting save reservation");
                continue;
            }
            const operationId = storage.getItem(key);
            if (!strict && operationId === null) continue;
            if (!validId(operationId)) throw new Error("Invalid pending save ID");
            const entry = { method, target, operationId };
            const previous = entries.get(operationId);
            if (!validEntry(entry) || (key !== keyOf(entry) && key !== extraKey(entry)) ||
                (previous && !sameTarget(previous, entry))) throw new Error("Invalid pending save record");
            entries.set(operationId, entry);
        }
        return [...entries.values()];
    }

    function store(key: string, operationId: string) {
        storage.setItem(key, operationId);
        if (storage.getItem(key) !== operationId) throw new Error("Save reservation was not stored");
    }

    function hasPending(method: SaveMethod, target: string) {
        const scope = { method, target: canonical(method, target) };
        return storage.getItem(keyOf(scope)) !== null || pending(scope).length > 0;
    }

    function reserve(entry: PendingSave) {
        if (!validEntry(entry)) throw new Error("Invalid save reservation");
        if (hasPending(entry.method, entry.target)) throw new Error("Check the outstanding save operation first");
        store(keyOf(entry), entry.operationId);
    }

    function owns(entry: PendingSave) {
        return validEntry(entry) && (storage.getItem(keyOf(entry)) === entry.operationId ||
            storage.getItem(extraKey(entry)) === entry.operationId);
    }

    function clear(entry: PendingSave) {
        try {
            if (!owns(entry)) return false;
            for (const key of [extraKey(entry), keyOf(entry)]) {
                if (storage.getItem(key) === entry.operationId) storage.removeItem(key);
            }
            return !owns(entry);
        } catch {
            // A storage failure after a confirmed write leaves the reservation for a later review.
            return false;
        }
    }

    function merge(rows: ListedWrite[], scope?: SaveTarget) {
        if (rows.length === 0) return;
        const entries = rows.map(listedEntry);
        const ids = new Set(entries.filter(entry => !scope || sameTarget(scope, entry)).map(entry => entry.operationId));
        const byId = new Map(pending(scope, ids).map(entry => [entry.operationId, entry]));
        for (const entry of entries) {
            const previous = byId.get(entry.operationId);
            if (previous && !sameTarget(previous, entry)) throw new Error("Conflicting save reservation");
        }
        for (const entry of entries) {
            if ((scope && !sameTarget(scope, entry)) || byId.has(entry.operationId)) continue;
            store(extraKey(entry), entry.operationId);
        }
    }

    return { pending, hasPending, reserve, owns, clear, merge };
}

function validSlot(value: unknown, target: string, strict: boolean) {
    if (value === null) return true;
    if (!object(value) || value.version !== 1 || !object(value.metadata) || !Object.hasOwn(value, "savedGame") ||
        value.savedGame === undefined || value.metadata.type !== "save" || value.metadata.id !== target) return false;
    if (!strict) return true;
    const { createdAt, updatedAt, capture, compatibility, playtimeSeconds } = value.metadata;
    return typeof createdAt === "string" && typeof updatedAt === "string" &&
        (capture === undefined || typeof capture === "string") &&
        (playtimeSeconds === undefined || Number.isFinite(playtimeSeconds)) &&
        (compatibility === undefined || (object(compatibility) && Number.isFinite(compatibility.protocol) &&
            typeof compatibility.storyId === "string" && typeof compatibility.storyHash === "string" &&
            typeof compatibility.gameVersion === "string"));
}

/** Pass the full game storage for reconciliation. Adapters serialize writes and deletes per target. */
export function createPlayerSaveClient(host: Pick<PlayerHostBridge, "request">, gameId: string, storage: SaveStorage,
    { reconciliation = false } = {}) {
    const local = reservations(storage, gameId, reconciliation);
    const acknowledgements = new Map<string, Promise<void>>();

    async function request<M extends OperationMethod>(method: M, params: PlayerHostParams<M>) {
        checkParams(method, params);
        const reply = await host.request<PlayerHostResult<M>>(method, params);
        validateSaveExchange(method, params, reply);
        return reply;
    }

    const getWriteStatus = (operationId: string) => request("saves.getWriteStatus", { operationId });
    const listPendingWrites = () => request("saves.listPendingWrites", {});

    async function closeOperation(entry: PendingSave) {
        if (!local.owns(entry)) throw new Error("Save reservation no longer current");
        return request("saves.closeOperation", { operationId: entry.operationId });
    }

    function acknowledgeHost(operationId: string) {
        const active = acknowledgements.get(operationId);
        if (active) return active;
        const task = request("saves.acknowledgeWrite", { operationId }).then(reply => {
            if (!reply.ok) throw new Error(reply.error.message);
        }).finally(() => acknowledgements.delete(operationId));
        acknowledgements.set(operationId, task);
        return task;
    }

    function acceptLate(entry: PendingSave, reply: unknown) {
        if (!successful(entry.method, reply) || !local.clear(entry)) return false;
        // A missed acknowledgement remains discoverable through the installation list.
        if (reconciliation) void acknowledgeHost(entry.operationId).catch(() => {});
        return true;
    }

    function start<M extends SaveMethod>(method: M, target: string, params: Omit<PlayerHostParams<M>, "operationId">) {
        const operationId = newOperationId();
        const entry = { method, target, operationId };
        local.reserve(entry);
        const input = { ...params, operationId };
        const response = host.request<PlayerHostResult<M>>(method, input).then(reply => {
            validateSaveExchange(method, input, reply);
            if (reply.ok) acceptLate(entry, reply);
            return reply;
        });
        return { ...entry, response };
    }

    async function lookup(operationId: string): Promise<SaveLookup> {
        const reply = await request("saves.getOperation", { operationId });
        if (!reply.ok) return { state: "unavailable", error: reply.error };
        const receipt = reply.result;
        if (receipt === null) return { state: "noEvidence" };
        const state = receipt.phase === "COMPLETE" ? "complete" : receipt.phase === "ABORTED" ? "aborted"
            : receipt.phase === "RETAINED" && receipt.refusal ? "refused" : "pending";
        return { state, receipt };
    }

    async function readCurrent(entry: PendingSave, review: RecoveredSave) {
        if (entry.method === "saves.write") {
            const reply = checkReply(await host.request("saves.read", { id: entry.target }));
            review.current = reply;
            if (reply.ok && validSlot(reply.result, entry.target, reconciliation)) review.present = reply.result !== null;
        } else if (reconciliation) {
            // getValue maps a missing key and a stored null to the same result.
            const reply = checkReply(await host.request("persistence.getAll"));
            if (!reply.ok) {
                review.current = reply;
                return;
            }
            if (!object(reply.result)) throw new Error("Unexpected persistence record");
            const present = Object.hasOwn(reply.result, entry.target);
            const value = present ? reply.result[entry.target] : null;
            if (value === undefined) throw new Error("Unexpected persistence value");
            review.present = present;
            review.current = { ok: true, result: value };
        } else {
            review.current = checkReply(await host.request("persistence.getValue", { key: entry.target }));
        }
    }

    async function recover(entry: PendingSave, listed?: ListedWrite): Promise<RecoveredSave> {
        const { operationId } = entry;
        const first = await lookup(operationId);
        const review: RecoveredSave = { entry: { ...entry }, result: first };
        if (first.state === "pending" || first.state === "unavailable") return review;
        if (reconciliation) {
            if ("receipt" in first && first.receipt.refusal) return review;
            const status = await getWriteStatus(operationId);
            if (!status.ok) {
                if (status.error.code !== "unsupported" || listed) return review;
            } else {
                review.status = status.result;
                const { state } = status.result;
                if (state === "unseen" || state === "pending" ||
                    (listed && listed.state !== state && !(listed.state === "pending" && state === "ended"))) return review;
                // A first publication may have raced the initial lookup, including a concurrent close.
                const last = await lookup(operationId);
                if (first.state !== "noEvidence" && first.state !== last.state) return review;
                review.result = last;
                if (last.state === "pending" || last.state === "unavailable" || last.state === "refused" ||
                    (state === "closed" && last.state !== "noEvidence")) return review;
            }
        }
        try {
            await readCurrent(entry, review);
            const { result, current, present, status } = review;
            if (!current?.ok || (present === undefined && (reconciliation || entry.method === "saves.write"))) return review;
            if (result.state === "noEvidence") {
                if (!status) return review;
            } else if ("receipt" in result) {
                const { receipt } = result;
                if ((reconciliation && (result.state === "refused" || receipt.refusal)) || receipt.current === "unknown" ||
                    (receipt.current === "absent" && (present ?? current.result !== null)) ||
                    (receipt.current === "matches" && (result.state !== "complete" || present === false))) return review;
            } else return review;
            review.acknowledge = reconciliation ? async () => {
                if (!local.owns(entry)) return;
                // A legacy first-write receipt has no corresponding numbered-write status.
                if (status) await acknowledgeHost(operationId);
                local.clear(entry);
            } : () => { local.clear(entry); };
        } catch (readError) {
            review.readError = readError;
        }
        return review;
    }

    async function recoverPending(filter?: SaveTarget) {
        const scope = filter && { method: filter.method, target: canonical(filter.method, filter.target) };
        const listed = new Map<string, ListedWrite>();
        if (reconciliation) {
            const reply = await listPendingWrites();
            if (reply.ok) {
                for (const row of reply.result) listed.set(row.operationId, row);
                local.merge(reply.result, scope);
            } else if (reply.error.code !== "unsupported") throw new Error(reply.error.message);
        }
        return Promise.allSettled(local.pending(scope).map(entry => recover(entry, listed.get(entry.operationId))));
    }

    return {
        write: (input: Omit<PlayerHostParams<"saves.write">, "operationId">) => start("saves.write", input.id.trim(), input),
        setValue: (key: string, value: unknown) => start("persistence.setValue", key, { key, value }),
        hasPending: local.hasPending,
        isPending: local.owns,
        acceptLate,
        lookup,
        getWriteStatus,
        listPendingWrites,
        closeOperation,
        recoverPending,
    };
}
