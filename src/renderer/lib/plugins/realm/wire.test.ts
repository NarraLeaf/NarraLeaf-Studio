import { describe, expect, it } from "vitest";
import { decodeWire, encodeWire, RealmWireError, type WireExports, type WireImports } from "./wire";

function tables() {
    const functions: Array<(...args: unknown[]) => unknown> = [];
    const signals: AbortSignal[] = [];
    const exports: WireExports = {
        exportFunction: fn => {
            const known = functions.indexOf(fn);
            return known >= 0 ? known : functions.push(fn) - 1;
        },
        exportSignal: signal => signals.push(signal) - 1,
    };
    const imports: WireImports = {
        importFunction: id => () => `stub:${id}`,
        importSignal: (_id, aborted) => (aborted ? AbortSignal.abort() : new AbortController().signal),
    };
    return { exports, imports, functions, signals };
}

/** What a `MessagePort` would do to the encoded value. */
function cross(value: unknown, t = tables()): unknown {
    return decodeWire(structuredClone(encodeWire(value, t.exports)), t.imports);
}

describe("plugin realm wire format", () => {
    it("carries plain data unchanged", () => {
        const value = {
            text: "a",
            count: 3,
            flag: true,
            nothing: null,
            list: [1, { nested: "x" }],
            when: new Date(5),
            pattern: /a+/g,
            bytes: new Uint8Array([1, 2, 3]),
        };
        expect(cross(value)).toEqual(value);
    });

    it("replaces a function with a handle, and the same function with the same handle", () => {
        const t = tables();
        const fn = () => 1;
        const encoded = encodeWire({ a: fn, b: fn, c: () => 2 }, t.exports) as Record<string, { id: number }>;
        expect(t.functions).toHaveLength(2);
        expect(encoded.a.id).toBe(encoded.b.id);
        expect(encoded.c.id).not.toBe(encoded.a.id);
        // Nothing of the function is in what crosses.
        expect(() => structuredClone(encoded)).not.toThrow();
        const decoded = decodeWire(structuredClone(encoded), t.imports) as Record<string, () => unknown>;
        expect(decoded.a()).toBe(`stub:${encoded.a.id}`);
    });

    it("reads a getter as the value it answers with now", () => {
        let label = "first";
        const def = {
            id: "x",
            get label() {
                return label;
            },
        };
        expect(cross(def)).toEqual({ id: "x", label: "first" });
        label = "second";
        expect(cross(def)).toEqual({ id: "x", label: "second" });
    });

    it("carries an error as its name and message", () => {
        const error = new TypeError("bad");
        const decoded = cross({ error }) as { error: Error };
        expect(decoded.error).toBeInstanceOf(Error);
        expect(decoded.error.name).toBe("TypeError");
        expect(decoded.error.message).toBe("bad");
    });

    it("carries an abort signal as a signal, already aborted or not", () => {
        const decoded = cross({ live: new AbortController().signal, gone: AbortSignal.abort() }) as Record<string, AbortSignal>;
        expect(decoded.live.aborted).toBe(false);
        expect(decoded.gone.aborted).toBe(true);
    });

    it("refuses a React element, naming where it sat", () => {
        const element = { $$typeof: Symbol.for("react.transitional.element"), type: "div", props: {}, key: null };
        const attempt = () => encodeWire({ panel: { icon: element } }, tables().exports);
        expect(attempt).toThrow(RealmWireError);
        expect(attempt).toThrow(/React element.*panel\.icon/);
    });

    it("refuses an object with a prototype of its own, naming its class", () => {
        class FileSystemService {
            getContext() {
                return "everything";
            }
        }
        expect(() => encodeWire({ list: [new FileSystemService()] }, tables().exports))
            .toThrow(/FileSystemService cannot cross.*list\[0\]/);
    });

    it("refuses a symbol and a value that contains itself", () => {
        expect(() => encodeWire({ s: Symbol("x") }, tables().exports)).toThrow(/symbol/);
        const loop: Record<string, unknown> = {};
        loop.self = loop;
        expect(() => encodeWire(loop, tables().exports)).toThrow(/contains itself/);
    });

    it("lets the same object appear twice when it does not contain itself", () => {
        const shared = { n: 1 };
        expect(cross({ a: shared, b: shared })).toEqual({ a: { n: 1 }, b: { n: 1 } });
    });

    it("keeps a sender's own object that uses the marker key as data", () => {
        const hostile = { __nlsWire: "fn", id: 7, other: 1 };
        const decoded = cross({ payload: hostile }) as { payload: unknown };
        expect(decoded.payload).toEqual(hostile);
        expect(typeof decoded.payload).toBe("object");
    });

    it("refuses a marker that is not one of its own shapes", () => {
        expect(() => decodeWire({ __nlsWire: "fn", id: "7" }, tables().imports)).toThrow(RealmWireError);
        expect(() => decodeWire({ __nlsWire: "service" }, tables().imports)).toThrow(RealmWireError);
    });

    it("does not let a `__proto__` key change what the decoded object is", () => {
        const raw = JSON.parse('{"__proto__": {"polluted": true}, "plain": 1}');
        const decoded = decodeWire(raw, tables().imports) as Record<string, unknown>;
        expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype);
        expect((decoded as { polluted?: unknown }).polluted).toBeUndefined();
        expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    });

    it("refuses a live function arriving where only data may", () => {
        expect(() => decodeWire({ run: () => 1 }, tables().imports)).toThrow(/live value/);
    });
});
