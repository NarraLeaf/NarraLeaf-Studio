import { describe, expect, it, vi } from "vitest";
import { createPlayerSaveClient } from "./save-client.js";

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
    return { data, storage, request, open };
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
