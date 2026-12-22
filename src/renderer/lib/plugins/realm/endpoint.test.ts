import { afterEach, describe, expect, it, vi } from "vitest";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";

const open: RealmEndpoint[] = [];

/** Two endpoints over a real `MessageChannel`, so the structured clone is the real one. */
function pair(onError?: (side: string, what: string, error: Error) => void) {
    const channel = new MessageChannel();
    const host = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
        label: "host",
        onError: (what, error) => onError?.("host", what, error),
    });
    const realm = createRealmEndpoint(channel.port2 as unknown as RealmPort, {
        label: "realm",
        onError: (what, error) => onError?.("realm", what, error),
    });
    open.push(host, realm);
    return { host, realm };
}

afterEach(() => {
    for (const endpoint of open.splice(0)) {
        endpoint.close();
    }
});

describe("plugin realm endpoint", () => {
    it("answers a call to an exposed method", async () => {
        const { host, realm } = pair();
        host.expose({ add: (a: number, b: number) => a + b });
        await expect(realm.call("add", 2, 3)).resolves.toBe(5);
    });

    it("refuses a method that was never exposed, whatever it is named", async () => {
        const { host, realm } = pair();
        host.expose({ add: (a: number, b: number) => a + b });
        for (const name of ["services.get", "constructor", "__proto__", "toString", "hasOwnProperty"]) {
            await expect(realm.call(name)).rejects.toThrow(/no such method/);
        }
    });

    it("refuses to expose the same name twice", () => {
        const { host } = pair();
        host.expose({ add: () => 1 });
        expect(() => host.expose({ add: () => 2 })).toThrow(/already exposed/);
    });

    it("carries a failure as an error with its name and message", async () => {
        const { host, realm } = pair();
        host.expose({
            fail: () => {
                throw new RangeError("out of range");
            },
            failLater: async () => {
                throw new Error("later");
            },
        });
        const error: Error = await realm.call("fail").then(() => new Error("did not fail"), e => e as Error);
        expect(error).toBeInstanceOf(Error);
        expect(error.name).toBe("RangeError");
        expect(error.message).toBe("out of range");
        await expect(realm.call("failLater")).rejects.toThrow("later");
    });

    it("lets the receiver call a function it was passed, and get its answer", async () => {
        const { host, realm } = pair();
        let kept: ((value: number) => Promise<number>) | undefined;
        host.expose({
            keep: (fn: (value: number) => Promise<number>) => {
                kept = fn;
            },
        });
        const double = vi.fn((value: number) => value * 2);
        await realm.call("keep", double);
        await expect(kept!(21)).resolves.toBe(42);
        expect(double).toHaveBeenCalledWith(21);
    });

    it("hands the receiver the same stub for the same function", async () => {
        const { host, realm } = pair();
        const seen: unknown[] = [];
        host.expose({ keep: (fn: unknown) => void seen.push(fn) });
        const listener = () => undefined;
        await realm.call("keep", listener);
        await realm.call("keep", listener);
        await realm.call("keep", () => undefined);
        expect(seen[0]).toBe(seen[1]);
        expect(seen[2]).not.toBe(seen[0]);
    });

    it("lets a returned function be called at once, before its answer has arrived", async () => {
        const { host, realm } = pair();
        const stopped = vi.fn();
        let listen: ((listener: () => void) => () => void) | undefined;
        host.expose({ keep: (fn: (listener: () => void) => () => void) => void (listen = fn) });
        await realm.call("keep", (_listener: () => void) => stopped);
        // The shape host code uses with a same-page callback: subscribe, keep the stop function.
        const stop = listen!(() => undefined);
        stop();
        await vi.waitFor(() => expect(stopped).toHaveBeenCalledTimes(1));
    });

    it("reports a failing callback nobody awaits, instead of leaving it unhandled", async () => {
        const errors: string[] = [];
        const { host, realm } = pair((side, what, error) => errors.push(`${side}:${what}:${error.message}`));
        let kept: (() => unknown) | undefined;
        host.expose({ keep: (fn: () => unknown) => void (kept = fn) });
        await realm.call("keep", () => {
            throw new Error("boom");
        });
        kept!();
        await vi.waitFor(() => expect(errors).toEqual(["host:callback:boom"]));
    });

    it("aborts the receiver's signal when the sender's aborts", async () => {
        const { host, realm } = pair();
        let received: AbortSignal | undefined;
        host.expose({ watch: (options: { signal: AbortSignal }) => void (received = options.signal) });
        const controller = new AbortController();
        await realm.call("watch", { signal: controller.signal });
        expect(received!.aborted).toBe(false);
        controller.abort();
        await vi.waitFor(() => expect(received!.aborted).toBe(true));
    });

    it("rejects a call whose arguments cannot cross, before anything is sent", async () => {
        const { host, realm } = pair();
        const handler = vi.fn();
        host.expose({ take: handler });
        class Live {}
        await expect(realm.call("take", { service: new Live() })).rejects.toThrow(/Live cannot cross/);
        expect(handler).not.toHaveBeenCalled();
    });

    it("rejects the caller when the answer cannot cross", async () => {
        const { host, realm } = pair();
        class Live {}
        host.expose({ leak: () => ({ workspace: new Live() }) });
        await expect(realm.call("leak")).rejects.toThrow(/Live cannot cross.*result\.workspace/);
    });

    it("runs the before-deliver hook ahead of a callback and ahead of an answer, so what it sends lands first", async () => {
        const { host, realm } = pair();
        const order: string[] = [];
        let kept: ((value: string) => unknown) | undefined;
        host.expose({
            keep: (fn: (value: string) => unknown) => void (kept = fn),
            ask: () => "answer",
        });
        realm.expose({ note: (what: string) => void order.push(`note:${what}`) });
        await realm.call("keep", (value: string) => void order.push(`callback:${value}`));

        let tick = 0;
        host.setBeforeDeliver(() => host.send("note", String(++tick)));
        await kept!("a");
        expect(order).toEqual(["note:1", "callback:a"]);

        order.length = 0;
        await realm.call("ask").then(value => order.push(`answer:${String(value)}`));
        expect(order).toEqual(["note:2", "answer:answer"]);

        host.setBeforeDeliver(null);
        order.length = 0;
        await kept!("b");
        expect(order).toEqual(["callback:b"]);
    });

    it("rejects pending and later calls once closed", async () => {
        const { host, realm } = pair();
        host.expose({ never: () => new Promise(() => undefined) });
        const pending = realm.call("never");
        realm.close("plugin disabled");
        await expect(pending).rejects.toThrow(/closed \(plugin disabled\)/);
        await expect(realm.call("never")).rejects.toThrow(/closed/);
        expect(realm.closed).toBe(true);
    });

    it("ignores messages that are not its own", async () => {
        const errors: string[] = [];
        const channel = new MessageChannel();
        const host = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
            label: "host",
            onError: (what, error) => errors.push(`${what}:${error.message}`),
        });
        open.push(host);
        const handler = vi.fn();
        host.expose({ run: handler });
        for (const junk of [null, 1, "call", [], {}, { t: "nonsense" }, { t: "call", id: "x", method: "run", args: [] }, { t: "ok", id: 999, value: 1 }]) {
            channel.port2.postMessage(junk);
        }
        channel.port2.postMessage({ t: "send", method: "run", args: "not a list" });
        await vi.waitFor(() => expect(errors).toHaveLength(1));
        expect(errors[0]).toMatch(/Arguments must arrive as a list/);
        expect(handler).not.toHaveBeenCalled();
        channel.port2.close();
    });
});
