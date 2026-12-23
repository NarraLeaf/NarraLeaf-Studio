import { describe, expect, it } from "vitest";
import { isForbiddenRecordKey, ownEntry } from "./recordKeys";

describe("a record looked up by a key somebody else chose", () => {
    it("is found only when the map itself holds it", () => {
        const map: Record<string, unknown> = { held: 1, empty: null, zero: 0 };
        expect(ownEntry(map, "held")).toBe(1);
        expect(ownEntry(map, "empty")).toBeNull();
        expect(ownEntry(map, "zero")).toBe(0);
        expect(ownEntry(map, "absent")).toBeUndefined();
        // Every one of these is something a plain object answers for without holding it.
        for (const key of ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "__defineGetter__"]) {
            expect(ownEntry(map, key)).toBeUndefined();
        }
    });

    it("finds a key the map does hold, whatever it is called", () => {
        // What a document read from disk can hold: `JSON.parse` makes each of these an ordinary key.
        const map = JSON.parse('{"__proto__": 1, "constructor": 2, "toString": 3}') as Record<string, unknown>;
        expect(ownEntry(map, "__proto__")).toBe(1);
        expect(ownEntry(map, "constructor")).toBe(2);
        expect(ownEntry(map, "toString")).toBe(3);
    });

    it("names nothing with a key that is not a string, or in a map that is not there", () => {
        const map: Record<string, unknown> = { "1": "one", "a,b": "list", "[object Object]": "object" };
        expect(ownEntry(map, 1)).toBeUndefined();
        expect(ownEntry(map, ["a", "b"])).toBeUndefined();
        expect(ownEntry(map, {})).toBeUndefined();
        expect(ownEntry(map, ["__proto__"])).toBeUndefined();
        expect(ownEntry(map, undefined)).toBeUndefined();
        expect(ownEntry(undefined, "held")).toBeUndefined();
        expect(ownEntry(null, "held")).toBeUndefined();
    });
});

describe("a key nothing may be filed under", () => {
    it("is one of the three that lead to Object.prototype, or not a string at all", () => {
        for (const key of ["__proto__", "constructor", "prototype", 7, null, undefined, ["__proto__"], {}]) {
            expect(isForbiddenRecordKey(key)).toBe(true);
        }
    });

    it("is not a word an object merely inherits, nor anything Studio mints", () => {
        for (const key of ["toString", "valueOf", "hasOwnProperty", "", "Constructor", "__proto__ ", "proto", "key:constructor", "00000000-0000-4000-8000-000000000001"]) {
            expect(isForbiddenRecordKey(key)).toBe(false);
        }
    });
});
