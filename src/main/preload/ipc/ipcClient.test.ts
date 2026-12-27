import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Electron's emitter, as far as following a channel goes: a real one, so its counts are real. */
const { emitter } = await vi.hoisted(async () => {
    const { EventEmitter: Emitter } = await import("node:events");
    return { emitter: new Emitter() };
});

vi.mock("electron", () => ({
    ipcRenderer: {
        on: (name: string, listener: (...args: unknown[]) => void) => emitter.on(name, listener),
        off: (name: string, listener: (...args: unknown[]) => void) => emitter.off(name, listener),
        invoke: vi.fn(),
        send: vi.fn(),
    },
}));

import { IPCClient } from "./ipcClient";

const CHANGED = "narraleaf-studio:app.globalState.changed";
const cleanups: Array<() => void> = [];

/** The client, with its channel names left open: which channels exist is not what is tested here. */
function client() {
    const ipc = new IPCClient("narraleaf-studio");
    const follow = (key: string, listener: (data: unknown) => void) =>
        (ipc.onMessage as (key: string, listener: (data: unknown) => void) => { cancel(): void })(key, listener);
    return { follow };
}

describe("following a channel the main process sends on", () => {
    beforeEach(() => {
        emitter.removeAllListeners();
    });
    afterEach(() => {
        cleanups.splice(0).forEach(run => run());
        vi.restoreAllMocks();
    });

    it("gives Electron one listener for a channel however many follow it, and hands each of them every message in the order they came", async () => {
        const { follow } = client();
        const warned = vi.fn();
        process.on("warning", warned);
        cleanups.push(() => process.off("warning", warned));
        const heard: string[] = [];
        // More than Node lets an emitter hold on one event before it calls it a leak.
        const count = EventEmitter.defaultMaxListeners * 3;
        for (let turn = 0; turn < count; turn += 1) {
            follow("app.globalState.changed", data => void heard.push(`${turn}:${String(data)}`));
        }
        expect(emitter.listenerCount(CHANGED)).toBe(1);

        emitter.emit(CHANGED, {}, "a");
        expect(heard).toEqual(Array.from({ length: count }, (_, turn) => `${turn}:a`));
        // Node says so a moment after the listener that was one too many.
        await new Promise(resolve => setImmediate(resolve));
        expect(warned).not.toHaveBeenCalled();
    });

    it("stops listening when the last one has gone, and listens again for the next", () => {
        const { follow } = client();
        const first = vi.fn();
        const second = vi.fn();
        const a = follow("app.globalState.changed", first);
        const b = follow("app.globalState.changed", second);

        a.cancel();
        expect(emitter.listenerCount(CHANGED)).toBe(1);
        emitter.emit(CHANGED, {}, 1);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith(1);

        b.cancel();
        expect(emitter.listenerCount(CHANGED)).toBe(0);
        // Taking away twice takes nothing more away.
        a.cancel();
        b.cancel();

        const third = vi.fn();
        const c = follow("app.globalState.changed", third);
        expect(emitter.listenerCount(CHANGED)).toBe(1);
        // One that left long ago, taken away again, takes nothing from those who came after.
        b.cancel();
        const fourth = vi.fn();
        const d = follow("app.globalState.changed", fourth);
        expect(emitter.listenerCount(CHANGED)).toBe(1);
        emitter.emit(CHANGED, {}, 2);
        expect(third).toHaveBeenCalledTimes(1);
        expect(third).toHaveBeenCalledWith(2);
        expect(fourth).toHaveBeenCalledTimes(1);
        expect(second).toHaveBeenCalledTimes(1);
        c.cancel();
        expect(emitter.listenerCount(CHANGED)).toBe(1);
        d.cancel();
        expect(emitter.listenerCount(CHANGED)).toBe(0);
    });

    it("does not call one that was taken away while the message was being handed out, and leaves one that came meanwhile for the next", () => {
        const { follow } = client();
        const late = vi.fn();
        const closed = vi.fn();
        let closing: { cancel(): void } | undefined;
        follow("app.globalState.changed", () => {
            closing?.cancel();
            follow("app.globalState.changed", late);
        });
        closing = follow("app.globalState.changed", closed);

        emitter.emit(CHANGED, {}, 1);
        expect(closed).not.toHaveBeenCalled();
        expect(late).not.toHaveBeenCalled();

        emitter.emit(CHANGED, {}, 2);
        expect(closed).not.toHaveBeenCalled();
        expect(late).toHaveBeenCalledTimes(1);
        expect(late).toHaveBeenCalledWith(2);
    });

    it("counts a function that follows twice as two, each taken away by its own", () => {
        const { follow } = client();
        const listener = vi.fn();
        const a = follow("app.globalState.changed", listener);
        const b = follow("app.globalState.changed", listener);

        emitter.emit(CHANGED, {}, 1);
        expect(listener).toHaveBeenCalledTimes(2);

        a.cancel();
        a.cancel();
        emitter.emit(CHANGED, {}, 2);
        expect(listener).toHaveBeenCalledTimes(3);

        b.cancel();
        expect(emitter.listenerCount(CHANGED)).toBe(0);
    });

    it("hands the message to the rest when one of them fails, and says which channel", () => {
        const { follow } = client();
        const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const after = vi.fn();
        const failure = new Error("this part of the window failed");
        follow("app.globalState.changed", () => {
            throw failure;
        });
        follow("app.globalState.changed", after);

        expect(() => emitter.emit(CHANGED, {}, 1)).not.toThrow();
        expect(after).toHaveBeenCalledWith(1);
        expect(said).toHaveBeenCalledWith(`[ipc] a subscriber to ${CHANGED} failed`, failure);
    });

    it("keeps one channel's followers from another's messages", () => {
        const { follow } = client();
        const settings = vi.fn();
        const other = vi.fn();
        follow("app.globalState.changed", settings);
        const b = follow("app.windowState.changed", other);

        emitter.emit("narraleaf-studio:app.windowState.changed", {}, "w");
        expect(settings).not.toHaveBeenCalled();
        expect(other).toHaveBeenCalledWith("w");

        b.cancel();
        expect(emitter.listenerCount("narraleaf-studio:app.windowState.changed")).toBe(0);
        expect(emitter.listenerCount(CHANGED)).toBe(1);
    });
});
