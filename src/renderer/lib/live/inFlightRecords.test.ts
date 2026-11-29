import { afterEach, describe, expect, it, vi } from "vitest";
import { InFlightRecords, rebaseRecord, sameRecord } from "./inFlightRecords";

describe("InFlightRecords", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("answers the stated record until the server's copy reads the same", () => {
        const records = new InFlightRecords<{ name: string; color?: string }>();
        const confirmed = { name: "Ann" };
        records.note("a", { name: "Anna" });
        expect(records.base("a", confirmed)).toEqual({ name: "Anna" });
        expect(records.isInFlight("a", confirmed)).toBe(true);
        expect(records.base("a", { name: "Anna" })).toEqual({ name: "Anna" });
        expect(records.isInFlight("a", { name: "Anna" })).toBe(false);
        // Landed and forgotten: a later change on the server is what the next edit starts from.
        expect(records.base("a", { name: "Annie" })).toEqual({ name: "Annie" });
    });

    it("stops answering a record that never came back", () => {
        vi.useFakeTimers();
        const records = new InFlightRecords<{ name: string }>();
        records.note("a", { name: "Refused" });
        vi.advanceTimersByTime(10_000);
        expect(records.base("a", { name: "Ann" })).toEqual({ name: "Ann" });
    });

    it("holds a created record that is not on the server yet, and lets a deleted one go", () => {
        const records = new InFlightRecords<{ name: string }>();
        records.note("new", { name: "New" }, { created: true });
        expect(records.base("new", undefined)).toEqual({ name: "New" });
        records.note("old", { name: "Old" });
        expect(records.base("old", undefined)).toBeUndefined();
    });
});

describe("rebaseRecord", () => {
    it("carries one edit onto the record still in flight, keeping that record's own edit", () => {
        const confirmed = { name: "Ann", style: { color: "red", size: 1 }, tags: ["a"] };
        const inFlight = { name: "Anna", style: { color: "red", size: 1 }, tags: ["a"] };
        const edited = { name: "Ann", style: { color: "blue", size: 1 }, tags: ["a", "b"] };
        expect(rebaseRecord(inFlight, confirmed, edited)).toEqual({ name: "Anna", style: { color: "blue", size: 1 }, tags: ["a", "b"] });
    });

    it("removes a key the edit removed, and ignores undefined as absence", () => {
        expect(rebaseRecord({ a: 1, b: 2, c: 3 }, { a: 1, b: 2 }, { a: 1, b: undefined })).toEqual({ a: 1, c: 3 });
        expect(sameRecord({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    });
});
