/**
 * The persistence half of the scope bridge, which is where three shipped defects came from.
 *
 * All three were the same mistake — a value written to the in-memory map and never to the store —
 * and all three were reachable because there were two setters and the memory-only one was the
 * easier to call. There is one setter now. What follows is the contract that made merging them
 * possible: the map is updated synchronously, so a caller whose next line reads the value still
 * sees it, and the store write is what the returned promise is for.
 *
 * Comments in English per project convention.
 */

import { describe, expect, it, vi } from "vitest";
import { ScopeStoreBridge, type BlueprintPersistentStoreAdapter } from "./ScopeStoreBridge";

function adapterSpy(overrides?: Partial<BlueprintPersistentStoreAdapter>) {
    const writes: Array<[string, unknown]> = [];
    const removes: string[] = [];
    let release: (() => void) | null = null;
    const adapter: BlueprintPersistentStoreAdapter = {
        getAll: async () => ({}),
        getValue: async () => undefined,
        setValue: async (key, value) => {
            writes.push([key, value]);
            if (release) {
                await new Promise<void>(resolve => {
                    release = resolve as unknown as () => void;
                    resolve();
                });
            }
        },
        removeValue: async key => {
            removes.push(key);
        },
        ...overrides,
    };
    return { adapter, writes, removes };
}

/** A bridge with its adapter installed and the initial snapshot read settled. */
async function bridgeWith(adapter: BlueprintPersistentStoreAdapter): Promise<ScopeStoreBridge> {
    const bridge = new ScopeStoreBridge();
    bridge.setPersistenceAdapter(adapter);
    await bridge.reloadPersistenceSnapshot();
    return bridge;
}

describe("ScopeStoreBridge persistence", () => {
    it("makes the value readable before the store write has resolved", async () => {
        const { adapter } = adapterSpy({
            // Never settles for the duration of this test: if the map update waited on the store,
            // the read below would miss, which is exactly the bug the old ordering created.
            setValue: () => new Promise<void>(() => undefined),
        });
        const bridge = await bridgeWith(adapter);

        const pending = bridge.persistenceSet("k", 1);
        expect(bridge.persistenceGet("k")).toBe(1);
        expect(pending).toBeInstanceOf(Promise);
    });

    it("hands the value to the store", async () => {
        const { adapter, writes } = adapterSpy();
        const bridge = await bridgeWith(adapter);

        await bridge.persistenceSet("k", "v");
        expect(writes).toEqual([["k", "v"]]);
    });

    it("removes rather than stores undefined, on both halves", async () => {
        const { adapter, removes } = adapterSpy();
        const bridge = await bridgeWith(adapter);
        await bridge.persistenceSet("k", "v");

        await bridge.persistenceSet("k", undefined);
        expect(removes).toEqual(["k"]);
        expect(bridge.persistenceGet("k")).toBeUndefined();
        expect(bridge.getPersistenceSnapshot().has("k")).toBe(false);
    });

    it("notifies subscribers once the value is readable, not once it is stored", async () => {
        const { adapter } = adapterSpy({ setValue: () => new Promise<void>(() => undefined) });
        const bridge = await bridgeWith(adapter);
        const seen: unknown[] = [];
        bridge.subscribePersistence(() => seen.push(bridge.persistenceGet("k")));

        void bridge.persistenceSet("k", 7);
        // A panel redrawing on this notification has to find the new value, not the old one.
        expect(seen).toEqual([7]);
    });

    it("resolves without a store behind it rather than throwing", async () => {
        const bridge = new ScopeStoreBridge();
        await expect(bridge.persistenceSet("k", 1)).resolves.toBeUndefined();
        expect(bridge.persistenceGet("k")).toBe(1);
    });

    it("keeps a session-only write out of the store while still making it readable", async () => {
        const { adapter, writes } = adapterSpy();
        const bridge = await bridgeWith(adapter);

        bridge.persistenceSetSessionOnly("k", "derived");
        expect(bridge.persistenceGet("k")).toBe("derived");
        await vi.waitFor(() => expect(writes).toEqual([]));
    });

    it("keeps a session-only value over the store when the store is read again", async () => {
        // Every story boot re-reads the store into the cache. The session-only value is the only
        // copy there is, so a re-read that replaced it put the game back in the stored language.
        const { adapter } = adapterSpy({
            getAll: async () => ({ "nls.locale": "ja", other: 1 }),
            getValue: async key => (key === "nls.locale" ? "ja" : undefined),
        });
        const bridge = await bridgeWith(adapter);
        bridge.persistenceSetSessionOnly("nls.locale", "en");

        await bridge.reloadPersistenceSnapshot();
        expect(bridge.persistenceGet("nls.locale")).toBe("en");
        expect(bridge.persistenceGet("other")).toBe(1);

        // Asking the store directly answers the store, without evicting the session's value.
        expect(await bridge.persistenceGetAsync("nls.locale")).toBe("ja");
        expect(bridge.persistenceGet("nls.locale")).toBe("en");
    });

    it("lets a durable write replace a session-only value for good", async () => {
        const { adapter } = adapterSpy({ getAll: async () => ({ "nls.locale": "zh" }) });
        const bridge = await bridgeWith(adapter);
        bridge.persistenceSetSessionOnly("nls.locale", "en");

        await bridge.persistenceSet("nls.locale", "ja");
        await bridge.reloadPersistenceSnapshot();
        // The fake store does not keep writes, so what comes back is its own value - not the
        // session-only one, which the durable write retired.
        expect(bridge.persistenceGet("nls.locale")).toBe("zh");
    });

    it("forgets what the session wrote and reads the declared defaults again on a reset", async () => {
        const bridge = new ScopeStoreBridge({ persistentDefaults: { place: "", clears: 0 } });
        await bridge.persistenceSet("place", "corridor");
        await bridge.persistenceSet("clears", 3);
        const seen: unknown[] = [];
        bridge.subscribePersistence(() => seen.push(bridge.persistenceGet("place")));

        bridge.resetPersistenceToDefaults();
        expect(bridge.persistenceGet("place")).toBe("");
        expect(bridge.persistenceGet("clears")).toBe(0);
        expect(bridge.getPersistenceSnapshot().size).toBe(0);
        expect(seen).toEqual([""]);
    });
});

/**
 * The global half, which has the wider blast radius of the two scopes: every surface currently
 * mounted rebuilds its element tree when this announces.
 */
describe("ScopeStoreBridge global state", () => {
    it("says nothing when a primitive is written over itself", () => {
        const bridge = new ScopeStoreBridge();
        bridge.globalSet("difficulty", "normal");
        let announced = 0;
        bridge.subscribeGlobals(() => {
            announced += 1;
        });

        bridge.globalSet("difficulty", "normal");

        expect(announced).toBe(0);
        expect(bridge.globalGet("difficulty")).toBe("normal");
    });

    it("announces a value that really moved, and the first write of a key", () => {
        const bridge = new ScopeStoreBridge();
        let announced = 0;
        bridge.subscribeGlobals(() => {
            announced += 1;
        });

        bridge.globalSet("difficulty", "normal");
        bridge.globalSet("difficulty", "hard");

        expect(announced).toBe(2);
    });
});

describe("host-backed persistence ordering", () => {
    it("keeps pending values out of snapshots, orders deletion and accepts a write with a lost reply only on readback", async () => {
        const host: Record<string, unknown> = { theme: "navy", font: "normal" };
        const gate = Promise.withResolvers<void>();
        const removeValue = vi.fn(async () => { throw new Error("pending"); });
        const scope = await bridgeWith(adapterSpy({
            getAll: async () => ({ ...host }),
            setValue: async (key, value) => {
                if (key === "theme") await gate.promise;
                host[key] = value;
            }, removeValue,
        }).adapter);
        const write = scope.persistenceSet("theme", "yellow");
        expect(scope.getPersistenceSnapshot().get("theme")).toBe("navy");
        const remove = scope.persistenceSet("theme", undefined);
        await scope.persistenceSet("font", "large");
        await scope.reloadPersistenceSnapshot();
        expect(scope.persistenceGet("theme")).toBeUndefined();
        expect(removeValue).not.toHaveBeenCalled();
        gate.resolve();
        await write;
        await expect(remove).rejects.toThrow("pending");
        expect(scope.persistenceGet("theme")).toBe("yellow");
        expect(scope.persistenceGet("font")).toBe("large");
        expect(removeValue).toHaveBeenCalledTimes(1);
    });

    it("distinguishes an absent key from stored null after a lost reply without replay", async () => {
        const host: Record<string, unknown> = { theme: "navy" };
        const lost = new Error("lost reply");
        const setValue = vi.fn(async (key: string, value: unknown) => { host[key] = value; throw lost; });
        const removeValue = vi.fn(async (key: string) => { delete host[key]; throw lost; });
        const scope = new ScopeStoreBridge({ persistentDefaults: { theme: "white" } });
        scope.setPersistenceAdapter(adapterSpy({ getAll: async () => ({ ...host }), getValue: async () => null, setValue, removeValue }).adapter);
        await scope.reloadPersistenceSnapshot();
        await expect(scope.persistenceSet("theme", null)).rejects.toBe(lost);
        expect(scope.persistenceGet("theme")).toBeNull();
        expect(scope.persistenceIsStored("theme")).toBe(true);
        await expect(scope.persistenceSet("theme", undefined)).rejects.toBe(lost);
        expect(await scope.persistenceGetAsync("theme")).toBe("white");
        expect(scope.persistenceIsStored("theme")).toBe(false);
        expect(setValue).toHaveBeenCalledTimes(1);
        expect(removeValue).toHaveBeenCalledTimes(1);
    });

    it("isolates mutable confirmed values and bounds a silent reconciliation read", async () => {
        const getAll = vi.fn().mockResolvedValue({ item: { n: 1 } });
        const scope = await bridgeWith(adapterSpy({ getAll, setValue: async () => { throw new Error("offline"); } }).adapter);
        const item = scope.persistenceGet("item") as { n: number };
        item.n++;
        getAll.mockImplementation(() => new Promise(() => undefined));
        vi.useFakeTimers();
        try {
            const result = expect(scope.persistenceSet("item", item)).rejects.toThrow("offline");
            await vi.advanceTimersByTimeAsync(3000);
            await result;
            expect(scope.persistenceGet("item")).toEqual({ n: 1 });
            expect(scope.persistenceIsStored("item")).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it("guards later edits against late old reads, delayed failures, session overrides and a game switch", async () => {
        const read = Promise.withResolvers<string>();
        const first = Promise.withResolvers<void>();
        const scope = await bridgeWith(adapterSpy({
            getAll: async () => ({ theme: "blue" }), getValue: () => read.promise,
            setValue: vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined),
        }).adapter);
        const oldRead = scope.persistenceGetAsync("theme");
        const oldWrite = scope.persistenceSet("theme", "red");
        const latest = scope.persistenceSet("theme", "green");
        first.reject(new Error("offline"));
        await expect(oldWrite).rejects.toThrow("offline");
        await latest;
        read.resolve("blue");
        await oldRead;
        expect(scope.persistenceGet("theme")).toBe("green");
        const late = Promise.withResolvers<void>();
        scope.setPersistenceAdapter(adapterSpy({ setValue: () => late.promise }).adapter);
        const stale = scope.persistenceSet("theme", "red");
        scope.persistenceSetSessionOnly("theme", "session");
        await scope.reloadPersistenceSnapshot();
        expect(scope.persistenceGet("theme")).toBe("session");
        scope.setPersistenceAdapter(adapterSpy({ getAll: async () => ({ theme: "next game" }) }).adapter);
        await scope.reloadPersistenceSnapshot();
        late.reject(new Error("late"));
        await expect(stale).rejects.toThrow("late");
        expect(scope.persistenceGet("theme")).toBe("next game");
    });
});
