import { describe, expect, it } from "vitest";
import {
    WHEN_MAX_KEYS,
    WHEN_MAX_LENGTH,
    WHEN_MAX_TEXT,
    WhenSyntaxError,
    assertWhenKey,
    createWhenKeys,
    parseWhen,
    type WhenValue,
} from "./when";

const answer = (source: string, values: Record<string, WhenValue> = {}): boolean =>
    parseWhen(source)(key => values[key]);

describe("a `when` expression", () => {
    it("is true of a key that holds something, and false of one that holds nothing or was never set", () => {
        expect(answer("notes.open", { "notes.open": true })).toBe(true);
        expect(answer("notes.open", { "notes.open": "yes" })).toBe(true);
        expect(answer("notes.open", { "notes.open": 3 })).toBe(true);
        expect(answer("notes.open", { "notes.open": false })).toBe(false);
        expect(answer("notes.open", { "notes.open": "" })).toBe(false);
        expect(answer("notes.open", { "notes.open": 0 })).toBe(false);
        expect(answer("notes.open")).toBe(false);
        expect(answer("!notes.open")).toBe(true);
        expect(answer("!!notes.open", { "notes.open": 1 })).toBe(true);
    });

    it("compares a key with text, a number or another key, without converting either", () => {
        expect(answer("focus.area == 'editor'", { "focus.area": "editor" })).toBe(true);
        expect(answer("focus.area == \"editor\"", { "focus.area": "editor" })).toBe(true);
        expect(answer("focus.area != 'editor'", { "focus.area": "left-panel" })).toBe(true);
        expect(answer("count == 2", { count: 2 })).toBe(true);
        expect(answer("count == '2'", { count: 2 })).toBe(false);
        expect(answer("count == -1.5", { count: -1.5 })).toBe(true);
        expect(answer("ready == true", { ready: true })).toBe(true);
        expect(answer("a == b", { a: "x", b: "x" })).toBe(true);
        // A key nobody set equals nothing that was.
        expect(answer("focus.target == 'p1'")).toBe(false);
        expect(answer("focus.target != 'p1'")).toBe(true);
    });

    it("binds `!` tighter than `&&`, and `&&` tighter than `||`, with parentheses over both", () => {
        const values = { a: true, b: false, c: true };
        expect(answer("a || b && !c", values)).toBe(true);
        expect(answer("(a || b) && !c", values)).toBe(false);
        expect(answer("!a || b || c", values)).toBe(true);
        expect(answer("a && (b || c)", values)).toBe(true);
        expect(answer("!(a && c)", values)).toBe(false);
        expect(answer("  a\n&&\tc  ", values)).toBe(true);
    });

    it("stops at the first term that settles it", () => {
        const asked: string[] = [];
        const read = (key: string) => {
            asked.push(key);
            return key === "a";
        };
        expect(parseWhen("a || b")(read)).toBe(true);
        expect(asked).toEqual(["a"]);
        asked.length = 0;
        expect(parseWhen("b && a")(read)).toBe(false);
        expect(asked).toEqual(["b"]);
    });

    it("says where a mistake is, and what it should have been", () => {
        const failure = (source: string): string => {
            try {
                parseWhen(source);
            } catch (error) {
                expect(error).toBeInstanceOf(WhenSyntaxError);
                return (error as Error).message;
            }
            throw new Error(`\`${source}\` was taken`);
        };
        expect(failure("a = 'x'")).toMatch(/`=` is written `==` at character 3/);
        expect(failure("a === 'x'")).toMatch(/`===` is written `==` at character 3/);
        expect(failure("a !== 'x'")).toMatch(/`!==` is written `!=`/);
        expect(failure("a &&")).toMatch(/stops short at character 5/);
        expect(failure("")).toMatch(/stops short at character 1/);
        expect(failure("(a || b")).toMatch(/`\(` that is never closed at character 1/);
        expect(failure("a b")).toMatch(/`b` where the expression should have ended at character 3/);
        expect(failure("a == 'x")).toMatch(/never closed at character 6/);
        expect(failure("a > 2")).toMatch(/`>` means nothing here at character 3/);
        expect(failure("a & b")).toMatch(/`&` means nothing here/);
        expect(failure("&& a")).toMatch(/`&&` where a key or a value belongs at character 1/);
        expect(failure("a == == b")).toMatch(/`==` where a key or a value belongs/);
        // It can only call nothing: there is no call, no member access, no arithmetic.
        expect(failure("alert(1)")).toMatch(/should have ended/);
        expect(failure("a[0]")).toMatch(/`\[` means nothing here/);
        expect(failure("a + 1")).toMatch(/`\+` means nothing here/);
    });

    it("refuses what is too long or nested too deep to have been written by hand", () => {
        expect(() => parseWhen("a || ".repeat(200) + "a")).toThrow(new RegExp(`longer than ${WHEN_MAX_LENGTH}`));
        expect(() => parseWhen("(".repeat(40) + "a" + ")".repeat(40))).toThrow(/nested too deep/);
        expect(() => parseWhen("!".repeat(40) + "a")).toThrow(/nested too deep/);
        expect(() => parseWhen("k".repeat(65))).toThrow(/longer than 64/);
        expect(() => parseWhen(7 as never)).toThrow(/written as text/);
    });
});

describe("a plugin's context keys", () => {
    it("hold text, numbers and booleans, and say whether a set changed anything", () => {
        const keys = createWhenKeys();
        expect(keys.set("notes.count", 2)).toBe(true);
        expect(keys.set("notes.count", 2)).toBe(false);
        expect(keys.set("notes.count", 3)).toBe(true);
        expect(keys.read("notes.count")).toBe(3);
        expect(keys.set("notes.name", "a")).toBe(true);
        expect(keys.set("notes.open", false)).toBe(true);
        expect(keys.read("notes.open")).toBe(false);
        // Cleared with null; clearing what is not there changes nothing.
        expect(keys.set("notes.count", null)).toBe(true);
        expect(keys.set("notes.count", undefined)).toBe(false);
        expect(keys.read("notes.count")).toBeUndefined();
    });

    it("cannot be Studio's own, or anything an expression could not name", () => {
        const keys = createWhenKeys();
        expect(() => keys.set("focus.area", "editor")).toThrow(/start with `focus\.` are Studio's own/);
        expect(() => keys.set("workspace.frozen", false)).toThrow(/Studio's own/);
        expect(() => keys.set("studio.anything", 1)).toThrow(/Studio's own/);
        for (const key of ["", "1a", "a b", "a-b", "a'b", "true", "x".repeat(65), 5, null, {}]) {
            expect(() => assertWhenKey(key)).toThrow(/A context key is/);
        }
        expect(() => assertWhenKey("_private.key_2")).not.toThrow();
    });

    it("refuse a value that is not one of those, and more keys than a plugin has use for", () => {
        const keys = createWhenKeys();
        for (const value of [{}, [], () => true, Number.NaN, Number.POSITIVE_INFINITY, "x".repeat(WHEN_MAX_TEXT + 1), Symbol("s")]) {
            expect(() => keys.set("k", value)).toThrow(/A context key holds/);
        }
        for (let index = 0; index < WHEN_MAX_KEYS; index += 1) {
            keys.set(`k${index}`, index);
        }
        expect(() => keys.set("one.more", 1)).toThrow(new RegExp(`at most ${WHEN_MAX_KEYS}`));
        // Changing one that is held, or clearing one to make room, still works.
        expect(keys.set("k0", "changed")).toBe(true);
        expect(keys.set("k1", null)).toBe(true);
        expect(keys.set("one.more", 1)).toBe(true);
    });
});
