// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://pub.game.game.localhost/"}
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerHostBridge } from "@shared/types/playerHost";
import { observeRuntimeMutation, runtimeSaveNotices } from "../runtimeSaveFailures";
import { createPlayerSaves } from "./playerSaves";

const ok = (result: unknown) => ({ ok: true, result });
const fail = (code: string) => ({ ok: false, error: { code, message: code } });
const slot = { id: " a ", savedGame: { page: 1 } };
const slotKey = 'nl.save.v1:@pub/game:["saves.write","a"]';
const prefKey = 'nl.save.v1:@pub/game:["persistence.setValue"," a "]';
const record = {
    version: 1,
    metadata: { type: "save", id: "a", createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:01:00Z" },
    savedGame: { page: 2 },
};

function setup() {
    const send = vi.fn().mockImplementation(async method => ok(method === "persistence.getAll" ? {} : null));
    const list = vi.fn().mockResolvedValue(fail("unsupported"));
    const status = vi.fn().mockResolvedValue(fail("unsupported"));
    const acknowledge = vi.fn().mockResolvedValue(fail("unsupported"));
    const request = vi.fn((method: string, params?: unknown) => {
        if (method === "saves.listPendingWrites") return list(params);
        if (method === "saves.getWriteStatus") return status(params);
        if (method === "saves.acknowledgeWrite") return acknowledge(params);
        return send(method, params);
    });
    const log = vi.fn();
    const open = () => createPlayerSaves(request as PlayerHostBridge["request"], log);
    return { send, log, open, list, status, acknowledge, request };
}

afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("Player runtime save adapter", () => {
    it("reserves each target before sending, serializes updates and leaves deletes untagged", async () => {
        const { send, open, list, acknowledge } = setup();
        list.mockResolvedValue(ok([]));
        acknowledge.mockResolvedValue(ok(null));
        const saves = open();
        await saves.initialize();
        send.mockImplementation(async (method, params) => {
            if (params.operationId) {
                expect(localStorage.getItem(method === "saves.write" ? slotKey : prefKey)).toBe(params.operationId);
            }
            if (method === "saves.write") return ok({ written: true });
            if (method === "saves.delete") return ok({ deleted: true });
            return ok(null);
        });
        await Promise.all([saves.write(slot), saves.setValue(" a ", 1), saves.setValue(" a ", 2)]);
        expect(new Set(send.mock.calls.slice(1).map(([, params]) => params.operationId)).size).toBe(3);
        expect(localStorage.length).toBe(0);
        await expect(saves.delete("a")).resolves.toEqual({ deleted: true });
        await saves.removeValue(" a ");
        expect(list.mock.calls).toEqual(Array(5).fill([{}]));
        expect(acknowledge.mock.calls).toEqual(send.mock.calls.slice(1, 4).map(([, params]) => [{ operationId: params.operationId }]));
        expect(send.mock.calls.slice(-2)).toEqual([["saves.delete", { id: "a" }], ["persistence.removeValue", { key: " a " }]]);
    });

    it("keeps the reservation through timeout, missing evidence and restart", async () => {
        vi.useFakeTimers();
        const { send, open, log } = setup();
        const saves = open();
        await saves.initialize();
        const late = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(late.promise);
        const failure = expect(saves.write(slot)).rejects.toThrow("timed out");
        await vi.advanceTimersByTimeAsync(10000);
        await failure;
        const id = localStorage.getItem(slotKey);
        expect(id).toBeTruthy();
        await open().initialize();
        expect(log).toHaveBeenCalledWith("warning", expect.stringContaining("no receipt"));
        await expect(saves.delete("a")).rejects.toThrow("outstanding");
        await expect(saves.write(slot)).rejects.toThrow("outstanding");
        expect(localStorage.getItem(slotKey)).toBe(id);
        expect(send.mock.calls.filter(([method]) => method === "saves.write")).toHaveLength(1);
        expect(send).toHaveBeenLastCalledWith("saves.read", { id: "a" });
    });

    it("rejects at the deadline even with stalled lookups, then releases only matching late successes", async () => {
        vi.useFakeTimers();
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const save = Promise.withResolvers<unknown>();
        const set = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(save.promise).mockReturnValueOnce(set.promise)
            .mockImplementation(() => new Promise(() => {}));
        const game = {};
        const notices = runtimeSaveNotices(game);
        const original = observeRuntimeMutation("save", slot.id, f => saves.write(slot, f), game);
        const failed = expect(original).rejects.toThrow("timed out");
        void observeRuntimeMutation("set", " a ", f => saves.setValue(" a ", 2, f), game);
        await vi.advanceTimersByTimeAsync(9999);
        expect(notices.snapshot()).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        await failed;
        expect(notices.snapshot()).toHaveLength(2);
        const id = localStorage.getItem(slotKey);
        expect(id).toBeTruthy();
        set.resolve(ok(null));
        await vi.advanceTimersByTimeAsync(0);
        expect(localStorage.getItem(slotKey)).toBe(id);
        expect(localStorage.getItem(prefKey)).toBeNull();
        expect(notices.snapshot().map(item => item.kind)).toEqual(["save"]);
        save.resolve(ok({ written: true }));
        await vi.advanceTimersByTimeAsync(0);
        expect(localStorage.getItem(slotKey)).toBeNull();
        expect(notices.snapshot()).toEqual([]);
        await expect(original).rejects.toThrow("timed out");
        expect(send.mock.calls.filter(([m]) => ["saves.write", "persistence.setValue"].includes(m))).toHaveLength(2);
        send.mockResolvedValueOnce(ok({ written: true }));
        await saves.write(slot);
        expect(send.mock.lastCall?.[1].operationId).not.toBe(id);
    });

    it.each([
        ["refusal", fail("invalid_argument")], ["exception", new Error("disconnected")],
        ["envelope", { ok: 1, result: { written: true } }], ["missing result", ok(undefined)],
        ["slot", ok({ written: false })], ["key", ok({ written: true })],
    ] as const)("keeps the reservation after a late invalid reply (%s)", async (kind, response) => {
        vi.useFakeTimers();
        const { send, open, log } = setup();
        const saves = open();
        await saves.initialize();
        const late = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(late.promise);
        const key = kind === "key" ? prefKey : slotKey;
        const failure = expect(kind === "key" ? saves.setValue(" a ", 1) : saves.write(slot)).rejects.toThrow("timed out");
        await vi.advanceTimersByTimeAsync(10000);
        await failure;
        const id = localStorage.getItem(key);
        expect(id).toBeTruthy();
        if (response instanceof Error) late.reject(response);
        else late.resolve(response);
        await vi.advanceTimersByTimeAsync(0);
        expect(localStorage.getItem(key)).toBe(id);
        expect(log).toHaveBeenCalledWith("warning", expect.stringContaining("Late"));
    });

    it("keeps a newer instance's reservation and notice when the previous transport completes", async () => {
        vi.useFakeTimers();
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const late = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(late.promise);
        const game = {};
        const store = runtimeSaveNotices(game);
        void observeRuntimeMutation("save", "a", f => saves.write(slot, f), game);
        await vi.advanceTimersByTimeAsync(10000);
        const oldId = localStorage.getItem(slotKey);
        const oldNotice = store.snapshot()[0]!;
        send.mockResolvedValueOnce(ok({ operationId: oldId, phase: "COMPLETE", current: "matches" }))
            .mockResolvedValueOnce(ok(record));
        await store.check(oldNotice);
        expect(store.snapshot()[0]?.phase).toBe("checked");
        expect(localStorage.getItem(slotKey)).toBeNull();
        const next = open();
        await next.initialize();
        send.mockRejectedValueOnce(new Error("offline"));
        await expect(observeRuntimeMutation("save", " a ", f => next.write(slot, f), game)).rejects.toThrow("offline");
        const newId = localStorage.getItem(slotKey);
        const current = store.snapshot().find(item => item.key === `write:${newId}`);
        expect(current).toBeDefined();
        expect(newId).toBeTruthy();
        expect(newId).not.toBe(oldId);
        late.resolve(ok({ written: true }));
        await vi.advanceTimersByTimeAsync(0);
        await store.check(oldNotice);
        expect(localStorage.getItem(slotKey)).toBe(newId);
        expect(store.snapshot()[0]).toBe(current);
        expect(send.mock.calls.filter(([m]) => m === "saves.write")).toHaveLength(2);
    });

    it("recognizes the exact reservation already checked by the timeout lookup", async () => {
        vi.useFakeTimers();
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const game = {};
        const store = runtimeSaveNotices(game);
        const notices = vi.fn(() => store.snapshot());
        store.subscribe(notices);
        send.mockReturnValueOnce(new Promise(() => {})).mockImplementationOnce(async (_, params) =>
            ok({ operationId: params.operationId, phase: "COMPLETE", current: "matches" }))
            .mockResolvedValueOnce(ok(record));
        const failed = expect(observeRuntimeMutation("save", "a", f => saves.write(slot, f), game)).rejects.toThrow("timed out");
        await vi.advanceTimersByTimeAsync(10000);
        await failed;
        expect(localStorage.getItem(slotKey)).toBeNull();
        const notice = notices.mock.results[0].value[0];
        expect(notice.key).toBe(`write:${send.mock.calls[1][1].operationId}`);
        expect(store.snapshot()).toEqual([]);
        send.mockClear();
        await store.check(notice);
        expect(store.snapshot()).toEqual([]);
        expect(send).not.toHaveBeenCalled();
    });

    it("reviews only the selected request and keeps protection after missing evidence or a failed read", async () => {
        vi.useFakeTimers();
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const game = {};
        const store = runtimeSaveNotices(game);
        send.mockRejectedValueOnce(new Error("offline"));
        await expect(observeRuntimeMutation("save", "a", f => saves.write(slot, f), game)).rejects.toThrow("offline");
        await vi.advanceTimersByTimeAsync(0);
        const operationId = localStorage.getItem(slotKey);
        localStorage.setItem(prefKey, "other");
        send.mockClear();
        await store.check(store.snapshot()[0]!);
        expect(store.snapshot()[0]?.phase).toBe("unsupported");
        const receipt = ok({ operationId, phase: "COMPLETE", current: "matches" });
        send.mockResolvedValueOnce(receipt).mockRejectedValueOnce(new Error("read failed"));
        await store.check(store.snapshot()[0]!);
        expect(store.snapshot()[0]?.phase).toBe("readFailed");
        expect(localStorage.getItem(slotKey)).toBe(operationId);
        send.mockResolvedValueOnce(receipt).mockResolvedValueOnce(ok(record));
        await store.check(store.snapshot()[0]!);
        expect(store.snapshot()[0]?.phase).toBe("checked");
        expect(localStorage.getItem(slotKey)).toBeNull();
        expect(localStorage.getItem(prefKey)).toBe("other");
        expect(send.mock.calls).toEqual(Array(3).fill([
            ["saves.getOperation", { operationId }], ["saves.read", { id: "a" }],
        ]).flat());
    });

    it.each([
        ["COMPLETE", "matches", record, true],
        ["COMPLETE", "changed", record, true],
        ["COMPLETE", "absent", null, true],
        ["COMPLETE", "unknown", record, false],
        ["COMPLETE", "matches", null, false],
        ["COMPLETE", "changed", { wrong: true }, false],
        ["ABORTED", "absent", null, true],
        ["RETAINED", "changed", record, false],
        ["PUBLISHING", "matches", record, false],
    ] as const)("reviews %s and current file %s before release (%j)", async (phase, current, value, released) => {
        const { send, open, log } = setup();
        localStorage.setItem(slotKey, "lost");
        const other = slotKey.replace("@pub/game", "@pub/other");
        localStorage.setItem(other, "foreign");
        send.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok({
            operationId: "lost", phase, current, ...(phase === "RETAINED" && { refusal: "conflict" }),
        })).mockResolvedValueOnce(ok(value));
        await open().initialize();
        expect(localStorage.getItem(slotKey)).toBe(released ? null : "lost");
        expect(localStorage.getItem(other)).toBe("foreign");
        expect(send).toHaveBeenNthCalledWith(2, "saves.getOperation", { operationId: "lost" });
        expect(send).toHaveBeenCalledTimes(phase === "PUBLISHING" || phase === "RETAINED" ? 2 : 3);
        expect(log).toHaveBeenCalledWith(released && current === "matches" ? "info" : "warning",
            expect.stringContaining(`${phase}, current file: ${current}`));
    });

    it("keeps failed reads and unavailable lookups separate and reviews null persistence", async () => {
        const { send, open } = setup();
        localStorage.setItem(prefKey, "pending");
        const receipt = ok({ operationId: "pending", phase: "COMPLETE", current: "matches" });
        send.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(fail("internal"));
        await open().initialize();
        expect(localStorage.getItem(prefKey)).toBe("pending");
        send.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(receipt).mockRejectedValueOnce(new Error("lost read"));
        const saves = open();
        await saves.initialize();
        await expect(saves.removeValue(" a ")).rejects.toThrow("outstanding");
        expect(localStorage.getItem(prefKey)).toBe("pending");
        send.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(receipt).mockResolvedValueOnce(ok({ " a ": null }));
        await open().initialize();
        expect(send).toHaveBeenLastCalledWith("persistence.getAll", undefined);
        expect(localStorage.getItem(prefKey)).toBeNull();
    });

    it("joins the target's startup read while an unrelated lookup is still pending", async () => {
        const { send, open } = setup();
        const saves = open();
        localStorage.setItem(slotKey, "slot");
        localStorage.setItem(prefKey, "key");
        const lookup = Promise.withResolvers<unknown>();
        const read = Promise.withResolvers<unknown>();
        const reading = Promise.withResolvers<void>();
        send.mockImplementation(async (method, params) => {
            if (params.operationId === "key") return lookup.promise;
            if (params.operationId === "slot") return ok({ operationId: "slot", phase: "COMPLETE", current: "matches" });
            if (method === "saves.read") {
                reading.resolve();
                return read.promise;
            }
            return ok(method === "saves.write" ? { written: true } : null);
        });
        const startup = saves.initialize();
        expect(saves.initialize()).toBe(startup);
        await reading.promise;
        const write = saves.write(slot);
        const remove = saves.removeValue(" a ");
        await saves.setValue("a", 3);
        expect(send.mock.calls).toEqual([
            ["saves.getOperation", { operationId: "studio.receipts.v1" }],
            ["saves.getOperation", { operationId: "slot" }], ["saves.getOperation", { operationId: "key" }],
            ["saves.read", { id: "a" }], ["saves.getOperation", { operationId: "slot" }],
            ["persistence.setValue", { key: "a", value: 3, operationId: expect.any(String) }],
        ]);
        expect(localStorage.getItem(slotKey)).toBe("slot");
        read.resolve(ok(record));
        await write;
        expect(localStorage.getItem(slotKey)).toBeNull();
        expect(send).toHaveBeenLastCalledWith("saves.write", { ...slot, operationId: expect.any(String) });
        lookup.resolve(ok({ operationId: "key", phase: "PUBLISHING", current: "unknown" }));
        await expect(remove).rejects.toThrow("outstanding");
        await startup;
        expect(localStorage.getItem(prefKey)).toBe("key");
        expect(send).toHaveBeenCalledTimes(7);
    });

    it("shares a slow probe with an immediate mutation and keeps a failed reread protected", async () => {
        const { send, open } = setup();
        localStorage.setItem(slotKey, "old");
        const probe = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(probe.promise).mockResolvedValueOnce(ok({
            operationId: "old", phase: "COMPLETE", current: "matches",
        })).mockRejectedValueOnce(new Error("read failed"));
        const saves = open();
        const startup = saves.initialize();
        const remove = saves.delete(" a ");
        await Promise.resolve();
        expect(send).toHaveBeenCalledTimes(1);
        probe.resolve(ok(null));
        await expect(remove).rejects.toThrow("outstanding");
        await startup;
        expect(send).toHaveBeenCalledTimes(3);
        expect(localStorage.getItem(slotKey)).toBe("old");
    });

    it.each<[string, () => unknown]>([
        ["internal", () => fail("internal")],
        ["IPC", () => { throw new Error("IPC"); }],
        ["timeout", () => new Promise(() => {})],
        ["non-null probe", () => ok({ phase: "COMPLETE" })],
        ["invalid reply", () => undefined],
    ])("keeps clean targets usable after %s without retrying the probe", async (_, probe) => {
        vi.useFakeTimers();
        const { send, open, log } = setup();
        localStorage.setItem(slotKey, "old-slot");
        localStorage.setItem(prefKey, "old-key");
        send.mockImplementationOnce(probe);
        const saves = open();
        const init = saves.initialize();
        await vi.advanceTimersByTimeAsync(10000);
        await init;
        expect(send.mock.calls.slice(1)).toEqual([
            ["saves.getOperation", { operationId: "old-slot" }], ["saves.getOperation", { operationId: "old-key" }],
            ["saves.read", { id: "a" }], ["persistence.getAll", undefined],
        ]);
        await expect(saves.write(slot)).rejects.toThrow("outstanding");
        await expect(saves.delete("a")).rejects.toThrow("outstanding");
        await expect(saves.setValue(" a ", 1)).rejects.toThrow("outstanding");
        await expect(saves.removeValue(" a ")).rejects.toThrow("outstanding");
        const next = { ...slot, id: " b " };
        const otherKey = slotKey.replace('"a"', '"b"');
        const key = prefKey.replace('" a "', '"a"');
        send.mockImplementationOnce(async (_, params) => {
            expect(localStorage.getItem(otherKey)).toBe(params.operationId);
            return ok({ written: true });
        }).mockImplementationOnce(async (_, params) => {
            expect(localStorage.getItem(key)).toBe(params.operationId);
            return ok(null);
        }).mockResolvedValueOnce(ok({ deleted: false }));
        await saves.write(next);
        await saves.setValue("a", "dark");
        await expect(saves.delete(" b ")).resolves.toEqual({ deleted: false });
        await saves.removeValue("a");
        expect(log).toHaveBeenCalledWith("warning", expect.stringContaining("probe"));
        expect(send.mock.calls.slice(5)).toEqual([
            ["saves.getOperation", { operationId: "old-slot" }], ["saves.read", { id: "a" }],
            ["saves.getOperation", { operationId: "old-slot" }], ["saves.read", { id: "a" }],
            ["saves.getOperation", { operationId: "old-key" }], ["persistence.getAll", undefined],
            ["saves.getOperation", { operationId: "old-key" }], ["persistence.getAll", undefined],
            ["saves.write", { ...next, operationId: expect.any(String) }],
            ["persistence.setValue", { key: "a", value: "dark", operationId: expect.any(String) }],
            ["saves.delete", { id: " b " }], ["persistence.removeValue", { key: "a" }],
        ]);
        expect(localStorage.length).toBe(2);
        expect(localStorage.getItem(slotKey)).toBe("old-slot");
        expect(localStorage.getItem(prefKey)).toBe("old-key");
    });

    it("orders one normalized target while other slots and keys proceed independently", async () => {
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const delayed = Promise.withResolvers<unknown>();
        send.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(ok({ written: true }))
            .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok({ deleted: true }));
        const first = saves.write(slot);
        const queued = saves.delete("a");
        await saves.write({ ...slot, id: "b" });
        await saves.setValue("a", 2);
        expect(send.mock.calls.slice(1).map(([method]) => method)).toEqual(["saves.write", "saves.write", "persistence.setValue"]);
        delayed.resolve(ok({ written: true }));
        await first;
        await queued;
        expect(send).toHaveBeenLastCalledWith("saves.delete", { id: "a" });
    });

    it("refreshes only the queued key and never clears a replacement on a late acknowledgement", async () => {
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        const first = Promise.withResolvers<unknown>();
        const sent = Promise.withResolvers<void>();
        send.mockImplementationOnce(() => { sent.resolve(); return first.promise; });
        const a = saves.setValue(" a ", 1);
        const b = saves.setValue(" a ", 2);
        await sent.promise;
        localStorage.setItem(slotKey, "other");
        localStorage.setItem(prefKey, "replacement");
        first.resolve(ok(null));
        await a;
        await expect(b).rejects.toThrow("outstanding");
        expect(send.mock.calls.slice(2)).toEqual([
            ["saves.getOperation", { operationId: "replacement" }], ["persistence.getAll", undefined],
        ]);
        expect(localStorage.getItem(prefKey)).toBe("replacement");
        expect(localStorage.getItem(slotKey)).toBe("other");
    });

    it("keeps failed writes separate from probe errors and never resends them untagged", async () => {
        const { send, open } = setup();
        send.mockResolvedValueOnce(fail("internal")).mockResolvedValueOnce(fail("unsupported"))
            .mockResolvedValueOnce(ok(false));
        const saves = open();
        await expect(saves.write(slot)).rejects.toThrow("unsupported");
        await expect(saves.setValue(" a ", 2)).rejects.toThrow("Unexpected save response");
        expect(send).toHaveBeenCalledTimes(3);
        expect(localStorage.getItem(slotKey)).toBe(send.mock.calls[1][1].operationId);
        expect(localStorage.getItem(prefKey)).toBe(send.mock.calls[2][1].operationId);
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
        await expect(saves.write({ ...slot, id: "b" })).rejects.toThrow("quota");
        await expect(saves.setValue("b", 1)).rejects.toThrow("quota");
        expect(send).toHaveBeenCalledTimes(3);
    });

    it("allows clean targets during a stalled lookup and keeps equal data without a receipt unresolved", async () => {
        const { send, open } = setup();
        send.mockRejectedValueOnce(new Error("lost probe"));
        const saves = open();
        await saves.initialize();
        localStorage.setItem(prefKey, "lost");
        const lookup = Promise.withResolvers<unknown>();
        const sent = Promise.withResolvers<void>();
        send.mockImplementationOnce(() => { sent.resolve(); return lookup.promise; })
            .mockResolvedValueOnce(ok({ written: true })).mockResolvedValueOnce(ok({ " a ": "dark" }));
        const pending = saves.setValue(" a ", "dark");
        await sent.promise;
        await saves.write(slot);
        lookup.resolve(ok(null));
        await expect(pending).rejects.toThrow("outstanding");
        expect(send.mock.calls.slice(1)).toEqual([
            ["saves.getOperation", { operationId: "lost" }],
            ["saves.write", { ...slot, operationId: expect.any(String) }],
            ["persistence.getAll", undefined],
        ]);
        expect(localStorage.getItem(prefKey)).toBe("lost");
    });

    it("rechecks only the current target before delete and requires a matching receipt", async () => {
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        localStorage.setItem(slotKey, "lost");
        localStorage.setItem(prefKey, "other");
        const foreign = slotKey.replace("@pub/game", "@pub/other");
        localStorage.setItem(foreign, "foreign");
        const complete = { phase: "COMPLETE", current: "matches" };
        send.mockResolvedValueOnce(ok({ ...complete, operationId: "other" }))
            .mockResolvedValueOnce(ok({ ...complete, operationId: "lost" }))
            .mockResolvedValueOnce(ok(record)).mockResolvedValueOnce(ok({ deleted: true }));
        await expect(saves.delete(" a ")).rejects.toThrow("outstanding");
        expect(localStorage.getItem(slotKey)).toBe("lost");
        await expect(saves.delete(" a ")).resolves.toEqual({ deleted: true });
        expect(send.mock.calls.slice(1)).toEqual([
            ["saves.getOperation", { operationId: "lost" }], ["saves.getOperation", { operationId: "lost" }],
            ["saves.read", { id: "a" }], ["saves.delete", { id: " a " }],
        ]);
        expect(localStorage.getItem(slotKey)).toBeNull();
        expect(localStorage.getItem(prefKey)).toBe("other");
        expect(localStorage.getItem(foreign)).toBe("foreign");
    });

    it("never recovers another reservation on a rejected write", async () => {
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        localStorage.setItem(prefKey, "unrelated");
        send.mockImplementationOnce(async () => {
            localStorage.setItem(slotKey, "replacement");
            return fail("internal");
        });
        await expect(saves.write(slot)).rejects.toThrow("internal");
        expect(send).toHaveBeenCalledTimes(2);
        expect(localStorage.getItem(slotKey)).toBe("replacement");
        expect(localStorage.getItem(prefKey)).toBe("unrelated");
    });

    it("stops before dispatch when storage silently drops a reservation", async () => {
        const { send, open } = setup();
        send.mockResolvedValueOnce(fail("internal"));
        const saves = open();
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
        await expect(saves.write(slot)).rejects.toThrow("reservation");
        await expect(saves.setValue(" a ", 2)).rejects.toThrow("reservation");
        expect(send).toHaveBeenCalledTimes(1);
    });

    it("propagates malformed legacy responses and deletion failures without replay", async () => {
        const { send, open } = setup();
        send.mockResolvedValueOnce(fail("unsupported")).mockResolvedValueOnce(ok({ written: false }))
            .mockResolvedValueOnce(ok(false)).mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(fail("internal"));
        const saves = open();
        await expect(saves.write(slot)).rejects.toThrow("Unexpected save response");
        await expect(saves.setValue(" a ", 1)).rejects.toThrow("Unexpected save response");
        await expect(saves.delete("a")).rejects.toThrow("Unexpected save response");
        await expect(saves.removeValue(" a ")).rejects.toThrow("internal");
        expect(send.mock.calls.slice(1)).toEqual([
            ["saves.write", slot], ["persistence.setValue", { key: " a ", value: 1 }],
            ["saves.delete", { id: "a" }], ["persistence.removeValue", { key: " a " }],
        ]);
    });

    it("requires explicit legacy support and protects pending targets across a downgrade", async () => {
        const { send, open } = setup();
        const saves = open();
        localStorage.setItem(prefKey, "pending");
        send.mockResolvedValueOnce(fail("unsupported")).mockResolvedValueOnce(ok({ written: true }));
        await saves.write(slot);
        await saves.setValue("different", 1);
        await expect(saves.setValue(" a ", 2)).rejects.toThrow("outstanding");
        expect(send.mock.calls.slice(1)).toEqual([
            ["saves.write", slot], ["persistence.setValue", { key: "different", value: 1 }],
            ["saves.getOperation", { operationId: "pending" }], ["persistence.getAll", undefined],
        ]);
        expect(localStorage.getItem(prefKey)).toBe("pending");
    });

    it("rejects malformed acknowledgments and requires durable storage before dispatch", async () => {
        const { send, open } = setup();
        const saves = open();
        await saves.initialize();
        await expect(saves.write(slot)).rejects.toThrow("Unexpected save response");
        expect(localStorage.getItem(slotKey)).toBeTruthy();
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
        await expect(saves.setValue("x", 1)).rejects.toThrow("quota");
        expect(send).not.toHaveBeenCalledWith("persistence.setValue", expect.anything());
    });
});
