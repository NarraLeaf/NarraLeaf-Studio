// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://pub.game.game.localhost/"}
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerHostBridge } from "@shared/types/playerHost";
import { createPlayerSaves } from "./playerSaves";

const ok = (result: unknown) => ({ ok: true, result });
const fail = (code: string) => ({ ok: false, error: { code, message: code } });
const slot = { id: " a ", savedGame: { page: 1 } };
const slotKey = 'nl.save.v1:@pub/game:["saves.write","a"]';
const prefKey = 'nl.save.v1:@pub/game:["persistence.setValue"," a "]';
const record = { version: 1, metadata: { type: "save", id: "a" }, savedGame: { page: 2 } };

function setup() {
    const send = vi.fn().mockResolvedValue(ok(null));
    const log = vi.fn();
    const open = () => createPlayerSaves(send as PlayerHostBridge["request"], log);
    return { send, log, open };
}

afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("Player runtime save adapter", () => {
    it("reserves each target before sending, serializes updates and leaves deletes untagged", async () => {
        const { send, open } = setup();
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
        expect(send.mock.calls.slice(-2)).toEqual([["saves.delete", { id: "a" }], ["persistence.removeValue", { key: " a " }]]);
    });

    it("keeps the reservation through timeout, missing evidence, late success and restart", async () => {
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
        late.resolve(ok({ written: true }));
        await open().initialize();
        expect(log).toHaveBeenCalledWith("warning", expect.stringContaining("no receipt"));
        await expect(saves.delete("a")).rejects.toThrow("outstanding");
        await expect(saves.write(slot)).rejects.toThrow("outstanding");
        expect(localStorage.getItem(slotKey)).toBe(id);
        expect(send.mock.calls.filter(([method]) => method === "saves.write")).toHaveLength(1);
        expect(send).toHaveBeenLastCalledWith("saves.read", { id: "a" });
    });

    it.each([
        ["COMPLETE", "matches", record, true],
        ["COMPLETE", "changed", record, true],
        ["COMPLETE", "absent", null, true],
        ["COMPLETE", "unknown", record, false],
        ["COMPLETE", "matches", null, false],
        ["COMPLETE", "changed", { wrong: true }, false],
        ["ABORTED", "absent", null, true],
        ["RETAINED", "changed", record, true],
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
        expect(send).toHaveBeenCalledTimes(phase === "PUBLISHING" ? 2 : 3);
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
        send.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(receipt);
        await open().initialize();
        expect(send).toHaveBeenLastCalledWith("persistence.getValue", { key: " a " });
        expect(localStorage.getItem(prefKey)).toBeNull();
    });

    it("requires explicit legacy support and protects pending targets across a downgrade", async () => {
        const { send, open } = setup();
        send.mockRejectedValueOnce(new Error("lost probe")).mockResolvedValueOnce(fail("internal"));
        const saves = open();
        await saves.initialize();
        await expect(saves.write(slot)).rejects.toThrow("internal");
        expect(send.mock.calls.every(([method]) => method === "saves.getOperation")).toBe(true);
        localStorage.setItem(prefKey, "pending");
        send.mockResolvedValueOnce(fail("unsupported")).mockResolvedValueOnce(ok({ written: true }));
        await saves.write(slot);
        await saves.setValue("different", 1);
        await expect(saves.setValue(" a ", 2)).rejects.toThrow("outstanding");
        expect(send.mock.calls.slice(-2)).toEqual([["saves.write", slot], ["persistence.setValue", { key: "different", value: 1 }]]);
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
