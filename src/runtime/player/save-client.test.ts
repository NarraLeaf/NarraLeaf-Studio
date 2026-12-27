import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createPlayerSaveClient, validateSaveExchange } from "./save-client.js";

function setup() {
    const data = new Map<string, string>();
    const storage = {
        get length() { return data.size; },
        key: (i: number) => [...data.keys()][i] ?? null,
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, id: string) => { data.set(key, id); },
        removeItem: (key: string) => { data.delete(key); },
    };
    const request = vi.fn();
    const open = (game = "@studio/game") => createPlayerSaveClient({ request }, game, storage);
    const extended = () => createPlayerSaveClient({ request }, "@studio/game", storage, { reconciliation: true });
    return { data, storage, request, open, extended };
}

describe("first-write receipts", () => {
    it("scopes pending writes by game, method and target until the host confirms them", async () => {
        const { request, open } = setup();
        const client = open();
        request.mockResolvedValueOnce({ ok: true, result: { written: true } });
        expect(client.hasPending("saves.write", "slot")).toBe(false);
        const { response } = client.write({ id: " slot ", savedGame: {} });
        expect(client.hasPending("saves.write", "slot")).toBe(true);
        expect(client.hasPending("saves.write", "other")).toBe(false);
        expect(client.hasPending("persistence.setValue", "slot")).toBe(false);
        expect(open("@studio/other").hasPending("saves.write", "slot")).toBe(false);
        await response;
        expect(client.hasPending("saves.write", "slot")).toBe(false);
    });

    it("persists the target before dispatch and separates publication from later changes", async () => {
        const { data, request, open } = setup();
        request.mockImplementationOnce(async (_, params) => {
            expect([...data.values()]).toEqual([params.operationId]);
            throw new Error("timeout");
        });
        const slot = { id: "slot", savedGame: { level: 7 } };
        const { operationId, response } = open().write(slot);
        await expect(response).rejects.toThrow("timeout");
        expect(request).toHaveBeenCalledWith("saves.write", { ...slot, operationId });
        expect(await open("@studio/other").recoverPending()).toEqual([]);
        expect(() => open().write(slot)).toThrow();
        request.mockResolvedValueOnce({ ok: true, result: { operationId, phase: "COMPLETE", current: "changed" } })
            .mockResolvedValueOnce({ ok: true, result: null });
        const [item] = await open().recoverPending();
        expect(item).toMatchObject({ status: "fulfilled", value: {
            result: { state: "complete", receipt: { current: "changed" } }, current: { ok: true, result: null },
        } });
        expect(request.mock.calls.slice(1)).toEqual([
            ["saves.getOperation", { operationId }], ["saves.read", { id: "slot" }],
        ]);
        expect(open().hasPending("saves.write", "slot")).toBe(true);
        expect(data.size).toBe(1);
        if (item?.status === "fulfilled") item.value.acknowledge?.();
        expect(open().hasPending("saves.write", "slot")).toBe(false);
        expect(data.size).toBe(0);
    });

    it.each(["UNKNOWN", "SWITCHED", "CHECKED", "RETAINED"])("keeps %s pending even on a match", async phase => {
        const { data, request, open } = setup();
        request.mockRejectedValueOnce(new Error("timeout"));
        const { operationId, response } = open().setValue("k", 1);
        await expect(response).rejects.toThrow("timeout");
        request.mockResolvedValueOnce({ ok: true, result: { operationId, phase, current: "matches" } });
        expect(await open().recoverPending()).toMatchObject([{ value: { result: { state: "pending" } } }]);
        expect(open().hasPending("persistence.setValue", "k")).toBe(true);
        expect(open().hasPending("persistence.setValue", "other")).toBe(false);
        expect(open().hasPending("saves.write", "k")).toBe(false);
        expect(request).toHaveBeenCalledTimes(2);
        expect(data.size).toBe(1);
    });

    it("keeps a refused request, missing evidence, and unsupported queries distinct", async () => {
        const { data, request, open } = setup();
        const error = { code: "denied", message: "permission" };
        request.mockResolvedValueOnce({ ok: false, error });
        const { operationId, response } = open().setValue(" k ", 1);
        expect(await response).toEqual({ ok: false, error });
        request.mockResolvedValueOnce({ ok: true, result: { operationId, phase: "RETAINED", current: "absent", refusal: "PERMISSION" } })
            .mockResolvedValueOnce({ ok: false, error });
        expect(await open().recoverPending()).toMatchObject([{ value: { result: { state: "refused" }, current: { ok: false } } }]);
        request.mockResolvedValueOnce({ ok: true, result: null }).mockResolvedValueOnce({ ok: true, result: 1 });
        expect(await open().recoverPending()).toMatchObject([{ value: { result: { state: "noEvidence" }, current: { result: 1 } } }]);
        expect(request).toHaveBeenLastCalledWith("persistence.getValue", { key: " k " });
        request.mockResolvedValueOnce({ ok: false, error: { code: "unsupported", message: "method" } });
        expect(await open().recoverPending()).toMatchObject([{ value: { result: { state: "unavailable" } } }]);
        expect(open().hasPending("persistence.setValue", " k ")).toBe(true);
        expect(open().hasPending("persistence.setValue", "k")).toBe(false);
        expect(data.size).toBe(1);
    });

    it("checks the receipt id and retains abort evidence if the fresh read times out", async () => {
        const { data, request, open } = setup();
        request.mockRejectedValueOnce(new Error("timeout"));
        const { operationId, response } = open().setValue("k", 1);
        await expect(response).rejects.toThrow();
        request.mockResolvedValueOnce({ ok: true, result: { operationId: "other", phase: "COMPLETE", current: "matches" } });
        expect(await open().recoverPending()).toMatchObject([{ status: "rejected" }]);
        request.mockResolvedValueOnce({ ok: true, result: { operationId, phase: "ABORTED", current: "absent" } })
            .mockRejectedValueOnce(new Error("read timeout"));
        expect(await open().recoverPending()).toMatchObject([{ value: { result: { state: "aborted" }, readError: new Error("read timeout") } }]);
        expect(data.size).toBe(1);
    });

    it("requires storage and releases only resolved markers", async () => {
        const { storage, request, data, open } = setup();
        request.mockResolvedValueOnce({ ok: true, result: null });
        await open().setValue("k", 1).response;
        expect(data.size).toBe(0);
        storage.setItem = () => { throw new Error("storage unavailable"); };
        expect(() => open().setValue("k", 2)).toThrow("storage unavailable");
        expect(request).toHaveBeenCalledTimes(1);
    });
});

describe("save reservations", () => {
    it.each(["ignored", "replaced", "unreadable"])("never dispatches when storage is %s", fault => {
        const { data, storage, request, open } = setup();
        storage.setItem = (key, id) => {
            if (fault === "replaced") data.set(key, "other");
            if (fault === "unreadable") {
                data.set(key, id);
                storage.getItem = () => { throw new Error("read failed"); };
            }
        };
        expect(() => open().write({ id: "a", savedGame: {} })).toThrow();
        expect(request).not.toHaveBeenCalled();
    });

    it("keeps a rejected call rejected and accepts only its own late success", async () => {
        const { request, open } = setup();
        const client = open();
        request.mockRejectedValue(new Error("timeout"));
        const first = client.write({ id: " slot ", savedGame: {} });
        await expect(first.response).rejects.toThrow("timeout");
        const success = { ok: true, result: { written: true } };
        expect(client.hasPending("saves.write", " slot ")).toBe(true);
        expect(open("@studio/other").acceptLate(first, success)).toBe(false);
        expect(client.acceptLate({ ...first, target: "b" }, success)).toBe(false);
        expect(client.acceptLate({ ...first, method: "persistence.setValue" }, { ok: true, result: null })).toBe(false);
        expect(client.acceptLate(first, { ok: true, result: { written: 1 } })).toBe(false);
        expect(client.acceptLate(first, { ok: false, result: { written: true } })).toBe(false);
        expect(() => open().write({ id: "slot", savedGame: {} })).toThrow();
        expect(client.acceptLate(first, success)).toBe(true);
        await expect(first.response).rejects.toThrow("timeout");
        const next = open().write({ id: "slot", savedGame: {} });
        await expect(next.response).rejects.toThrow();
        expect(next.operationId).not.toBe(first.operationId);
        expect(client.acceptLate(first, success)).toBe(false);
        expect(client.hasPending("saves.write", "slot")).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it("binds confirmation to the observed ID even if a caller mutates the review", async () => {
        const { data, request, open } = setup();
        const key = 'nl.save.v1:@studio/game:["saves.write","a"]';
        data.set(key, "old");
        data.set('nl.save.v1:@studio/game:["persistence.setValue","a"]', "other");
        request.mockResolvedValueOnce({ ok: true, result: { operationId: "old", phase: "COMPLETE", current: "absent" } })
            .mockResolvedValueOnce({ ok: true, result: null });
        const [found] = await open().recoverPending({ method: "saves.write", target: " a " });
        if (found?.status !== "fulfilled" || !found.value.acknowledge) throw new Error("Missing review");
        data.set(key, "new");
        found.value.entry.operationId = "new";
        found.value.acknowledge();
        expect([...data.values()]).toEqual(["new", "other"]);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it.each([
        { ok: false, error: { code: "invalid_argument", message: "failure" } },
        { ok: true }, { ok: true, result: false }, { ok: 1, result: null },
        { ok: true, error: {}, result: null },
    ])("retains protection for an error or malformed write reply %j", async reply => {
        const { request, open } = setup();
        request.mockResolvedValueOnce(reply);
        const { response } = open().setValue(" k ", null);
        if (reply.ok === false) expect(await response).toEqual(reply);
        else await expect(response).rejects.toThrow();
        expect(open().hasPending("persistence.setValue", " k ")).toBe(true);
        expect(open().hasPending("persistence.setValue", "k")).toBe(false);
    });

    it.each([null, { version: 1, metadata: { id: "other", type: "save" }, savedGame: {} },
        { version: 1, metadata: { id: "a", type: "save" } }])("blocks an inconsistent matching slot %j", async result => {
        const { data, request, open } = setup();
        data.set('nl.save.v1:@studio/game:["saves.write","a"]', "old");
        request.mockResolvedValueOnce({ ok: true, result: { operationId: "old", phase: "COMPLETE", current: "matches" } })
            .mockResolvedValueOnce({ ok: true, result });
        const [found] = await open().recoverPending();
        if (found?.status !== "fulfilled") throw new Error("Missing review");
        expect(found.value.acknowledge).toBeUndefined();
        expect(data.size).toBe(1);
    });

    it("keeps both IDs for a target on reentry and isolates independent writes", async () => {
        const { request, data, open } = setup();
        data.set('nl.save.v1:@studio/game:["saves.write","a"]', "first");
        data.set('nl.save.v1:@studio/game:["saves.write","a","second"]', "second");
        request.mockImplementation(async (_, { operationId }) => ({
            ok: true, result: { operationId, phase: "UNKNOWN", current: "unknown" },
        }));
        const found = await open().recoverPending({ method: "saves.write", target: "a" });
        expect(found).toMatchObject(["first", "second"].map(operationId => ({
            status: "fulfilled", value: { entry: { operationId }, result: { state: "pending" } },
        })));
        const success = { ok: true, result: { written: true } };
        expect(open().acceptLate({ method: "saves.write", target: "a", operationId: "first" }, success)).toBe(true);
        expect(() => open().write({ id: " a ", savedGame: {} })).toThrow();
        request.mockResolvedValue(success);
        await Promise.all([open().write({ id: "b", savedGame: {} }).response,
            open("@studio/other").write({ id: "a", savedGame: {} }).response]);
        expect(request.mock.calls.map(([method]) => method)).toEqual([
            "saves.getOperation", "saves.getOperation", "saves.write", "saves.write",
        ]);
        expect([...data.values()]).toEqual(["second"]);
    });

    it("preserves a confirmed response when removing its local marker fails", async () => {
        const { request, storage, open } = setup();
        storage.removeItem = () => { throw new Error("storage unavailable"); };
        const success = { ok: true, result: null };
        request.mockResolvedValueOnce(success);
        await expect(open().setValue("key", null).response).resolves.toEqual(success);
        expect(() => open().setValue("key", 2)).toThrow();
        expect(request).toHaveBeenCalledTimes(1);
    });
});

const vectorPath = process.env.SAVE_WRITE_VECTORS;
if (vectorPath) {
    type Exchange = Parameters<typeof validateSaveExchange>;
    type Vector = { name: string; request: { method: Exchange[0]; params: unknown }; response: Exchange[2] };
    const vectors: Record<"valid" | "invalidRequests" | "invalidResponses", Vector[]> = JSON.parse(readFileSync(vectorPath, "utf8"));
    describe("write conformance", () => {
        it.each(vectors.valid)("accepts $name", ({ request, response }) => {
            expect(() => validateSaveExchange(request.method, request.params, response)).not.toThrow();
        });
        it.each(vectors.invalidRequests)("$name", ({ request, response }) => {
            if (response.ok) throw new Error("Expected an error vector");
            expect(() => validateSaveExchange(request.method, request.params, response))
                .toThrow(expect.objectContaining({ code: response.error.code }));
        });
        it.each(vectors.invalidResponses)("rejects $name", ({ request, response }) => {
            expect(() => validateSaveExchange(request.method, request.params, response)).toThrow();
        });
    });
}

const ok = (result: unknown) => ({ ok: true, result });
const fail = (code: string) => ({ ok: false, error: { code, message: code } });
const slotKey = 'nl.save.v1:@studio/game:["saves.write","a"]';
const row = { operationId: "op", kind: "slot", target: "a", state: "ended" };
const status = (state: string, operationId = "op") => ok({ operationId, state });
const complete = ok({ operationId: "op", phase: "COMPLETE", current: "matches" });
const record = { version: 1, metadata: { id: "a", type: "save", createdAt: "start", updatedAt: "end" }, savedGame: {} };

async function reviewOne(client: ReturnType<typeof createPlayerSaveClient>) {
    const [item] = await client.recoverPending();
    if (item?.status !== "fulfilled") throw new Error("Missing review");
    return item.value;
}

describe("installation recovery", () => {
    it("imports all IDs after an origin change, merges the legacy key, and releases one at a time", async () => {
        const { request, data, extended } = setup();
        data.set(slotKey, "op");
        const rows = [row, { ...row, operationId: "second" }, { ...row, operationId: "third", state: "pending" },
            { ...row, kind: "persistence", operationId: "key", target: " a " }];
        request.mockImplementation(async (method, { operationId }) => {
            switch (method) {
                case "saves.listPendingWrites": return ok(rows);
                case "saves.getOperation": return ok(null);
                case "saves.getWriteStatus": return status(operationId === "third" ? "pending" : "ended", operationId);
                case "saves.read": return ok(record);
                case "saves.acknowledgeWrite": return ok(null);
                default: throw new Error(method);
            }
        });
        const client = extended();
        const items = await client.recoverPending({ method: "saves.write", target: " a " });
        expect(request.mock.calls[0]).toEqual(["saves.listPendingWrites", {}]);
        expect(items).toHaveLength(3);
        expect([...data.values()]).toEqual(["op", "second", "third"]);
        expect(items[2]).toMatchObject({ value: { status: { state: "pending" } } });
        expect(request.mock.calls.some(([method]) => method === "saves.acknowledgeWrite")).toBe(false);
        const second = items[1];
        if (second?.status !== "fulfilled") throw new Error("Missing review");
        await second.value.acknowledge?.();
        expect(request).toHaveBeenLastCalledWith("saves.acknowledgeWrite", { operationId: "second" });
        expect([...data.values()]).toEqual(["op", "third"]);
        expect(extended().hasPending("saves.write", "a")).toBe(true);
        expect(() => extended().write({ id: "a", savedGame: {} })).toThrow("outstanding");
    });

    it.each(["unseen", "pending"])("does not close, acknowledge or replay a %s write", async state => {
        const { request, data, extended } = setup();
        data.set(slotKey, "op");
        request.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status(state));
        const review = await reviewOne(extended());
        expect(review.status?.state).toBe(state);
        expect(review.acknowledge).toBeUndefined();
        expect(data.get(slotKey)).toBe("op");
        expect(request.mock.calls.map(([method]) => method)).toEqual([
            "saves.listPendingWrites", "saves.getOperation", "saves.getWriteStatus",
        ]);
    });

    it("closes only an explicitly selected current ID, then reviews the missing slot without claiming success", async () => {
        const { request, data, extended } = setup();
        const client = extended();
        data.set(slotKey, "op");
        const entry = { method: "saves.write" as const, target: "a", operationId: "op" };
        await expect(client.closeOperation({ ...entry, operationId: "other" })).rejects.toThrow();
        request.mockResolvedValueOnce(status("unseen")).mockResolvedValueOnce(status("closed"));
        await expect(client.closeOperation(entry)).rejects.toThrow();
        expect(await client.closeOperation(entry)).toEqual(status("closed"));
        expect(client.isPending(entry)).toBe(true);
        request.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("closed"))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(null));
        const review = await reviewOne(client);
        expect(review).toMatchObject({ result: { state: "noEvidence" }, status: { state: "closed" }, present: false });
        expect(client.isPending(entry)).toBe(true);
        await review.acknowledge?.();
        expect(client.isPending(entry)).toBe(false);
        expect(request.mock.calls.map(([method]) => method)).toEqual(["saves.closeOperation", "saves.closeOperation",
            "saves.listPendingWrites", "saves.getOperation", "saves.getWriteStatus", "saves.getOperation", "saves.read",
            "saves.acknowledgeWrite"]);
    });

    it.each([true, false])("distinguishes a null value from an absent key (present=%s)", async present => {
        const { request, extended } = setup();
        const client = extended();
        request.mockResolvedValueOnce(ok([{ ...row, kind: "persistence", target: " k " }]))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("ended")).mockResolvedValueOnce(ok(null))
            .mockResolvedValueOnce(ok(present ? { " k ": null } : { k: 42 })).mockResolvedValueOnce(ok(null));
        const review = await reviewOne(client);
        expect(review).toMatchObject({ result: { state: "noEvidence" }, present, current: ok(null) });
        expect(request).toHaveBeenLastCalledWith("persistence.getAll");
        expect(client.hasPending("persistence.setValue", "k")).toBe(false);
        await review.acknowledge?.();
        expect(client.hasPending("persistence.setValue", " k ")).toBe(false);
    });

    it("preserves first-write evidence that appears between lookup and terminal status", async () => {
        const { request, extended } = setup();
        request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("ended"))
            .mockResolvedValueOnce(complete).mockResolvedValueOnce(ok(record));
        const review = await reviewOne(extended());
        expect(review).toMatchObject({ result: { state: "complete" }, current: ok(record), present: true });
        expect(review.acknowledge).toBeTypeOf("function");
    });

    it.each([
        [complete, status("ended"), ok(null), ok(record)],
        [ok(null), status("closed"), complete, ok(record)],
        [ok(null), status("ended"), ok({ operationId: "op", phase: "UNKNOWN", current: "unknown" }), ok(record)],
        [ok(null), status("ended"), ok({ operationId: "op", phase: "RETAINED", current: "changed", refusal: "conflict" }), ok(record)],
        [complete, status("ended"), complete, ok(null)],
        [complete, status("ended"), complete, ok({ ...record, metadata: { ...record.metadata, id: "b" } })],
        [ok(null), status("ended"), ok(null), fail("io_error")],
        [ok(null), status("ended"), ok(null), ok({})],
        [ok(null), status("ended"), ok(null), ok({ ...record, metadata: { ...record.metadata, capture: 1 } })],
        [ok(null), status("ended"), ok(null), ok({ ...record, metadata: { ...record.metadata, createdAt: null } })],
        [ok(null), fail("internal"), ok(null), ok(record)],
    ])("protects inconsistent or unresolved evidence %#", async (first, state, last, read) => {
        const { request, extended } = setup();
        request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce(first).mockResolvedValueOnce(state)
            .mockResolvedValueOnce(last).mockResolvedValueOnce(read);
        const review = await reviewOne(extended());
        expect(review.acknowledge).toBeUndefined();
        expect(extended().isPending(review.entry)).toBe(true);
    });

    it.each([null, [], new Date(0), { a: undefined }])("retains the ID on a malformed persistence read %#", async value => {
        const { request, extended } = setup();
        request.mockResolvedValueOnce(ok([{ ...row, kind: "persistence" }])).mockResolvedValueOnce(ok(null))
            .mockResolvedValueOnce(status("ended")).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(value));
        const review = await reviewOne(extended());
        expect(review.acknowledge).toBeUndefined();
        expect(extended().isPending(review.entry)).toBe(true);
    });

    it("fails closed on list errors, duplicates and cross-method ID collisions", async () => {
        const { request, data, extended } = setup();
        data.set(slotKey, "op");
        for (const reply of [fail("internal"), ok([row, row]), ok([{ ...row, kind: "persistence" }])]) {
            request.mockResolvedValueOnce(reply);
            await expect(extended().recoverPending()).rejects.toThrow();
        }
        expect([...data.values()]).toEqual(["op"]);
        expect(request).toHaveBeenCalledTimes(3);
    });
});

describe("confirmation ownership", () => {
    it.each([fail("io_error"), ok(true), fail("unsupported")])("retains a listed ID on failed acknowledgement %#", async reply => {
        const { request, extended } = setup();
        request.mockResolvedValueOnce(ok([row])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("ended"))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(record)).mockResolvedValueOnce(reply);
        const review = await reviewOne(extended());
        await expect(review.acknowledge?.()).rejects.toThrow();
        expect(extended().isPending(review.entry)).toBe(true);
    });

    it("preserves a real success across an ack outage and reviews the listed ID on reentry", async () => {
        const { request, extended } = setup();
        request.mockResolvedValueOnce(ok({ written: true })).mockRejectedValueOnce(new Error("ack timeout"));
        const op = extended().write({ id: " a ", savedGame: {} });
        await expect(op.response).resolves.toEqual(ok({ written: true }));
        const { operationId } = op;
        expect(request).toHaveBeenLastCalledWith("saves.acknowledgeWrite", { operationId });
        request.mockResolvedValueOnce(ok([{ ...row, operationId }])).mockResolvedValueOnce(ok(null))
            .mockResolvedValueOnce(status("ended", operationId)).mockResolvedValueOnce(ok(null))
            .mockResolvedValueOnce(ok(record)).mockResolvedValueOnce(ok(null));
        const review = await reviewOne(extended());
        expect(review.result.state).toBe("noEvidence");
        await review.acknowledge?.();
        expect(extended().hasPending("saves.write", "a")).toBe(false);
        expect(request.mock.calls.filter(([method]) => method === "saves.write")).toHaveLength(1);
        expect(request.mock.calls.filter(([method]) => method === "saves.acknowledgeWrite")).toHaveLength(2);
    });

    it("shares one confirmation across a review, a retained transport success and a new reservation", async () => {
        const { request, extended } = setup();
        let deliver!: (reply: unknown) => void;
        let confirm!: (reply: unknown) => void;
        request.mockImplementationOnce(() => new Promise(resolve => { deliver = resolve; }));
        const client = extended();
        const op = client.write({ id: "a", savedGame: {} });
        const original = Promise.race([op.response, Promise.reject(new Error("outer timeout"))]);
        await expect(original).rejects.toThrow("outer timeout");
        request.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("ended", op.operationId))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(record))
            .mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }));
        const review = await reviewOne(client);
        const pending = Promise.all([review.acknowledge?.(), review.acknowledge?.()]);
        deliver(ok({ written: true }));
        await expect(op.response).resolves.toEqual(ok({ written: true }));
        expect(client.isPending(op)).toBe(false);
        request.mockRejectedValueOnce(new Error("second timeout"));
        const next = client.write({ id: "a", savedGame: {} });
        await expect(next.response).rejects.toThrow("second timeout");
        confirm(ok(null));
        await pending;
        await review.acknowledge?.();
        expect(client.acceptLate(op, ok({ written: true }))).toBe(false);
        expect(request.mock.calls.filter(([method]) => method === "saves.acknowledgeWrite"))
            .toEqual([["saves.acknowledgeWrite", { operationId: op.operationId }]]);
        expect(client.isPending(next)).toBe(true);
        await expect(original).rejects.toThrow("outer timeout");
    });

    it("accepts an out-of-band null success once and leaves a rejected response unchanged", async () => {
        const { request, extended } = setup();
        request.mockRejectedValueOnce(new Error("interrupted")).mockResolvedValueOnce(ok(null));
        const client = extended();
        const op = client.setValue(" k ", null);
        await expect(op.response).rejects.toThrow("interrupted");
        expect(client.acceptLate(op, ok(false))).toBe(false);
        expect(client.acceptLate(op, ok(null))).toBe(true);
        expect(client.acceptLate(op, ok(null))).toBe(false);
        await expect(op.response).rejects.toThrow("interrupted");
        expect(request.mock.calls).toEqual([
            ["persistence.setValue", { key: " k ", value: null, operationId: op.operationId }],
            ["saves.acknowledgeWrite", { operationId: op.operationId }],
        ]);
    });

    it("continues first-write checks on explicit unsupported and keeps IDs on temporary failures", async () => {
        const { data, extended, request } = setup();
        data.set(slotKey, "op");
        const legacy = fail("unsupported");
        request.mockResolvedValueOnce(legacy).mockResolvedValueOnce(fail("io_error"));
        expect((await reviewOne(extended())).result.state).toBe("unavailable");
        expect(data.get(slotKey)).toBe("op");
        request.mockResolvedValueOnce(legacy).mockResolvedValueOnce(complete).mockResolvedValueOnce(legacy)
            .mockResolvedValueOnce(ok(record));
        const review = await reviewOne(extended());
        await review.acknowledge?.();
        expect(data.size).toBe(0);
        expect(request).toHaveBeenLastCalledWith("saves.read", { id: "a" });
        request.mockResolvedValueOnce(fail("internal")).mockRejectedValueOnce(new Error("timeout"));
        const client = extended();
        expect((await client.lookup("probe")).state).toBe("unavailable");
        const op = client.write({ id: "a", savedGame: {} });
        await expect(op.response).rejects.toThrow();
        expect(request).toHaveBeenLastCalledWith("saves.write", { id: "a", savedGame: {}, operationId: op.operationId });
        expect(data.get(slotKey)).toBe(op.operationId);
    });

    it("keeps a prefixed game and an unrelated unreadable target out of a scoped review", async () => {
        const { data, request, extended } = setup();
        data.set('nl.save.v1:@studio/game:other:["saves.write","a"]', "foreign");
        data.set('nl.save.v1:@studio/game:["saves.write","b"]', "");
        request.mockResolvedValueOnce(ok([{ ...row, target: "other" }]));
        const client = extended();
        expect(await client.recoverPending({ method: "saves.write", target: "a" })).toEqual([]);
        expect(client.hasPending("saves.write", "a")).toBe(false);
        expect(client.hasPending("saves.write", "b")).toBe(true);
        expect(request).toHaveBeenCalledTimes(1);
    });

    it("detects a scoped list collision in either direction", async () => {
        const { data, extended, request } = setup();
        data.set(slotKey, "op");
        request.mockResolvedValue(ok([{ ...row, target: "b" }]));
        for (const target of ["a", "b"]) {
            await expect(extended().recoverPending({ method: "saves.write", target })).rejects.toThrow("Conflicting");
        }
        expect([...data.values()]).toEqual(["op"]);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it("retains a local-only ID when terminal status works but acknowledgement is unsupported", async () => {
        const { data, extended, request } = setup();
        data.set(slotKey, "op");
        request.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(status("closed"))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(fail("unsupported"));
        const review = await reviewOne(extended());
        await expect(review.acknowledge?.()).rejects.toThrow();
        expect(data.get(slotKey)).toBe("op");
    });

    it("stops before dispatch if an enumerated marker is unreadable", () => {
        const { data, storage, extended, request } = setup();
        data.set(slotKey, "op");
        storage.getItem = () => null;
        expect(() => extended().write({ id: "a", savedGame: {} })).toThrow();
        expect(request).not.toHaveBeenCalled();
    });
});
