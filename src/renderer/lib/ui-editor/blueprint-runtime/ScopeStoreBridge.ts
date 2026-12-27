import { translate } from "../../i18n/store";
import { isUnchangedStateWrite, SurfaceStateStore } from "./SurfaceStateStore";
import {
    announceBlueprintStateWrite,
    EVERY_PERSISTENT_STATE_KEY,
    isStateWriteNoticeable,
    persistentStateKey,
} from "./blueprintStateWrites";

function copyValue(value: unknown): unknown {
    if (!value || typeof value !== "object") return value;
    return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

/** getValue can encode both a missing key and stored null as null. */
function storedValue(values: Record<string, unknown>, key: string): unknown {
    return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : undefined;
}

type ScopeMapListener = () => void;

type MutationKind = "save" | "delete" | "set" | "remove";

export type BlueprintPersistentStoreAdapter = {
    observeMutation?(kind: MutationKind, target: string, start: () => Promise<void>): Promise<void>;
    getAll(): Promise<Record<string, unknown>>;
    getValue(key: string): Promise<unknown>;
    setValue(key: string, value: unknown): Promise<void>;
    removeValue?(key: string): Promise<void>;
};

export type ScopeStoreBridgeOptions = {
    /**
     * What each declared persistent variable reads as until something stores a value for it, by
     * storage key. See {@link ScopeStoreBridge.persistenceGet}.
     */
    persistentDefaults?: Readonly<Record<string, unknown>>;
};

/**
 * Runtime state bridge for surface/global values plus the host-backed persistent values, shared by
 * Dev Mode, the story preview and the shipped runtime.
 */
export class ScopeStoreBridge {
    private readonly surfaceStores = new Map<string, SurfaceStateStore>();
    private readonly globalValues = new Map<string, unknown>();
    private readonly persistenceValues = new Map<string, unknown>();
    private readonly globalListeners = new Set<ScopeMapListener>();
    private readonly persistenceListeners = new Set<ScopeMapListener>();
    private readonly persistentDefaults: ReadonlyMap<string, unknown>;
    /** This session's copy of each object default a reader has been handed; see `persistenceGet`. */
    private readonly persistentDefaultCopies = new Map<string, unknown>();
    /**
     * The values written with {@link persistenceSetSessionOnly}, kept apart so a re-read of the store
     * does not take them away. They exist nowhere else: the store never sees them, so a reload that
     * replaced the whole cache with the store's contents used to drop them on the floor.
     */
    private readonly sessionOnlyValues = new Map<string, unknown>();
    private persistenceAdapter: BlueprintPersistentStoreAdapter | null = null;
    private persistenceAdapterVersion = 0;
    // The live map is editable by scripts. Keep receipts and host reads isolated from those objects.
    private readonly confirmed = new Map<string, unknown>();
    private readonly uncertain = new Set<string>();
    private readonly writes = new Map<string, Promise<void>>();
    private readonly revisions = new Map<string, number>();
    private clock = 0;
    private latestReload = 0;

    public constructor(options: ScopeStoreBridgeOptions = {}) {
        this.persistentDefaults = new Map(
            Object.entries(options.persistentDefaults ?? {}).filter(([, value]) => value !== undefined),
        );
    }

    public getSurfaceStore(surfaceId: string): SurfaceStateStore {
        let store = this.surfaceStores.get(surfaceId);
        if (!store) {
            store = new SurfaceStateStore(surfaceId);
            this.surfaceStores.set(surfaceId, store);
        }
        return store;
    }

    public globalGet(key: string): unknown {
        return this.globalValues.get(key);
    }

    public globalSet(key: string, value: unknown): void {
        // Silent when it writes what is already there - see `isUnchangedStateWrite`. Global state has
        // the wider blast radius of the two: every surface currently mounted rebuilds its tree.
        const unchanged = isUnchangedStateWrite(this.globalValues, key, value);
        this.globalValues.set(key, value);
        if (unchanged) {
            return;
        }
        this.notifyGlobals();
    }

    /**
     * What a reader sees under a persistent key: the stored value once anything has stored one, and
     * until then the author's default for the persistent variable declared on that key.
     *
     * This is the one place that rule lives, and it lives here because every reader reaches the
     * value through this bridge - `Get Persistent` and a value binding through the host API, a
     * script's `ctx.host.persistence`, a story's conditions and interpolations and a story row's
     * `ctx.persistent` through the story's port, the stage walk, the plugin state reader. Before it
     * was here, each reader that knew about defaults applied its own, and the one that did not
     * (the host API, which turns "nothing stored" into `null` for a graph) showed a variable the
     * author had given a default as empty on every screen while the story went on to read the
     * default: one variable, two answers, depending on who asked.
     *
     * The default is never written. A default stored at boot would outlive the author changing it,
     * and "reset player data" would restore whatever the first boot wrote rather than the default.
     * So the store holds only what the game wrote, and {@link getPersistenceSnapshot} still reports
     * exactly that.
     *
     * A default that is an object reads as this session's own copy of it - one copy, handed to every
     * reader until the key is written, so it behaves exactly like a stored value: the same object on
     * every read (a reader comparing snapshots by identity sees no change that did not happen), and a
     * reader that changes it in place before writing it back changes this session's value rather
     * than the declared default under every later reset.
     */
    public persistenceGet(key: string): unknown {
        return this.persistenceValues.has(key) ? this.persistenceValues.get(key) : this.persistentDefaultOf(key);
    }

    /**
     * Whether something has stored a value under this key, as opposed to it reading as its
     * declared default. For the tools that show the difference; a game has no reason to ask.
     */
    public persistenceIsStored(key: string): boolean {
        return this.persistenceAdapter
            ? this.confirmed.has(key) && !this.uncertain.has(key)
            : this.persistenceValues.has(key);
    }

    private persistentDefaultOf(key: string): unknown {
        const value = this.persistentDefaults.get(key);
        if (value === null || typeof value !== "object") {
            return value;
        }
        let copy = this.persistentDefaultCopies.get(key);
        if (copy === undefined) {
            // Defaults are authored literals, so JSON is a faithful copy where `structuredClone` is
            // missing (an older mobile WebView).
            copy = typeof structuredClone === "function"
                ? structuredClone(value)
                : JSON.parse(JSON.stringify(value)) as unknown;
            this.persistentDefaultCopies.set(key, copy);
        }
        return copy;
    }

    /** Attach the shell's failure observer to the outer promise a script can choose to ignore. */
    public observeMutation(kind: MutationKind, target: string, start: () => Promise<void>): Promise<void> {
        if (this.persistenceAdapter?.observeMutation) return this.persistenceAdapter.observeMutation(kind, target, start);
        const result = start();
        void result.catch(error => console.warn("Blueprint mutation failed", kind, target, error));
        return result;
    }

    /** Scripts read their edit immediately. Awaiting checks durability and preserves the host error. */
    public persistenceSet(key: string, value: unknown): Promise<void> {
        this.sessionOnlyValues.delete(key);
        const adapter = this.persistenceAdapter;
        if (!adapter) {
            this.applyPersistenceLocally(key, value);
            return Promise.resolve();
        }
        const version = this.persistenceAdapterVersion;
        const previous = this.writes.get(key);
        this.revisions.set(key, ++this.clock);
        // Reserve the key before notifying listeners, which can themselves write the same key.
        const write = (async () => {
            // Snapshot this call's arguments now, but even a local validation failure takes its turn.
            let submitted: unknown;
            try {
                submitted = copyValue(value);
            } finally {
                if (previous) await previous.then(() => undefined, () => undefined);
            }
            if (version !== this.persistenceAdapterVersion) throw new Error(translate("blueprint.runtimeError.persistenceSessionChanged"));
            await this.writePersistenceThrough(adapter, key, submitted);
            if (version === this.persistenceAdapterVersion) this.confirm(key, submitted);
        })();
        this.writes.set(key, write);
        const settle = () => this.settleWrite(key, write, adapter, version);
        const result = adapter.observeMutation?.(value === undefined ? "remove" : "set", key, settle) ?? settle();
        void result.catch(error => console.error("Failed to persist runtime state", error));
        this.applyPersistenceLocally(key, value);
        return result;
    }

    private confirm(key: string, value: unknown): void {
        this.uncertain.delete(key);
        if (value === undefined) this.confirmed.delete(key);
        else this.confirmed.set(key, copyValue(value));
    }

    private async settleWrite(
        key: string, write: Promise<void>, adapter: BlueprintPersistentStoreAdapter, version: number,
    ): Promise<void> {
        try {
            await write;
        } catch (error) {
            if (this.persistenceAdapterVersion === version) this.uncertain.add(key);
            if (this.writes.get(key) === write) {
                // A lost reply can follow a committed write. Only a fresh host read can resolve it.
                // Bound the read separately so the original rejection can always reach its caller.
                let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                    const values = await Promise.race([
                        adapter.getAll(),
                        new Promise<never>((_, reject) => {
                            timer = setTimeout(() => reject(new Error(translate("blueprint.runtimeError.persistenceReadTimeout"))), 2000);
                        }),
                    ]);
                    if (this.writes.get(key) === write) this.confirm(key, storedValue(values, key));
                } catch (readError) {
                    console.warn("Could not verify persisted state", readError);
                } finally {
                    clearTimeout(timer);
                }
                if (version === this.persistenceAdapterVersion && this.writes.get(key) === write
                    && !this.sessionOnlyValues.has(key)) {
                    this.applyPersistenceLocally(key, copyValue(this.confirmed.get(key)));
                }
            }
            throw error;
        } finally {
            if (this.writes.get(key) === write) {
                this.writes.delete(key);
                this.revisions.set(key, ++this.clock);
                this.notifyPersistence();
            }
        }
    }

    /**
     * Write a persistent value into this session only, never to the store.
     *
     * Named to be uncomfortable, because it almost never is what you want: the reason to put a
     * value in the persistence scope at all is that it should outlive the window. Reach for it only
     * when the value is re-derived on every boot from something outside the store, and say which
     * something in a comment at the call site.
     *
     * It holds for the rest of the session, over the store: re-reading the store (every story boot
     * does) keeps it, and only a durable write to the same key or a reset replaces it.
     */
    public persistenceSetSessionOnly(key: string, value: unknown): void {
        if (value === undefined) {
            this.sessionOnlyValues.delete(key);
        } else {
            this.sessionOnlyValues.set(key, value);
        }
        this.applyPersistenceLocally(key, value);
    }

    private applyPersistenceLocally(key: string, value: unknown): void {
        // Compared as a reader sees them, defaults included: storing a variable's own default over
        // nothing changes nothing anyone can see, and removing a stored value brings the default
        // back, which is a change.
        const previous = this.persistenceGet(key);
        // Written or removed, this session's copy of the default is finished with: a written value
        // takes its place, and a removal brings back the default as it was declared.
        this.persistentDefaultCopies.delete(key);
        if (value === undefined) {
            this.persistenceValues.delete(key);
        } else {
            this.persistenceValues.set(key, value);
        }
        this.notifyPersistence();
        // Whoever wrote it - a blueprint, a story line, the game itself - a value binding that read
        // this key through `Get Persistent` shows it.
        if (isStateWriteNoticeable(previous, this.persistenceGet(key))) {
            announceBlueprintStateWrite(persistentStateKey(key));
        }
    }

    private async writePersistenceThrough(
        adapter: BlueprintPersistentStoreAdapter, key: string, value: unknown,
    ): Promise<void> {
        if (value === undefined && adapter.removeValue) await adapter.removeValue(key);
        else await adapter.setValue(key, value);
    }

    public setPersistenceAdapter(adapter: BlueprintPersistentStoreAdapter | null): void {
        if (this.persistenceAdapter !== adapter || !adapter) {
            this.persistenceAdapter = adapter;
            this.resetPersistenceToDefaults();
        }
        if (adapter) {
            void this.reloadPersistenceSnapshot().catch(error => console.warn("Could not load persisted state", error));
        }
    }

    /**
     * Forget every persistent value this session holds, so each declared variable reads its default
     * again. The store behind the adapter, if there is one, is not touched: this is for a session
     * that keeps its persistent values in memory and starts over (the story preview, per row).
     */
    public resetPersistenceToDefaults(): void {
        this.persistenceAdapterVersion++;
        this.writes.clear();
        this.confirmed.clear();
        this.uncertain.clear();
        this.revisions.clear();
        this.persistenceValues.clear();
        this.sessionOnlyValues.clear();
        this.persistentDefaultCopies.clear();
        this.notifyPersistence();
        announceBlueprintStateWrite(EVERY_PERSISTENT_STATE_KEY);
    }

    public async reloadPersistenceSnapshot(): Promise<void> {
        const adapter = this.persistenceAdapter;
        const version = this.persistenceAdapterVersion;
        if (!adapter) {
            return;
        }
        const revision = this.latestReload = ++this.clock;
        const values = await adapter.getAll();
        if (this.persistenceAdapterVersion !== version || this.latestReload !== revision) return;
        const keys = new Set([...this.persistenceValues.keys(), ...this.confirmed.keys(), ...Object.keys(values)]);
        for (const key of keys) {
            if (this.writes.has(key) || (this.revisions.get(key) ?? 0) > revision) continue;
            const value = storedValue(values, key);
            this.confirm(key, value);
            if (this.sessionOnlyValues.has(key)) continue;
            this.persistentDefaultCopies.delete(key);
            if (value === undefined) this.persistenceValues.delete(key);
            else this.persistenceValues.set(key, copyValue(value));
        }
        this.notifyPersistence();
        announceBlueprintStateWrite(EVERY_PERSISTENT_STATE_KEY);
    }

    /** {@link persistenceGet}, asked of the store itself rather than of this session's copy. */
    public async persistenceGetAsync(key: string): Promise<unknown> {
        const value = await this.persistenceStoredAsync(key);
        return value === undefined ? this.persistentDefaultOf(key) : value;
    }

    /**
     * What the store holds under this key, asked of the store itself - `undefined` when nothing has
     * been stored, never a declared default. For the callers that must tell a written value from a
     * default: exported progress carries what the player did, not what the author declared, and a
     * default exported as a value would pin it in the game that imports it.
     */
    public async persistenceStoredAsync(key: string): Promise<unknown> {
        const adapter = this.persistenceAdapter;
        if (!adapter) {
            return this.persistenceValues.get(key);
        }
        const version = this.persistenceAdapterVersion;
        const revision = ++this.clock;
        this.revisions.set(key, revision);
        let value = await adapter.getValue(key);
        if (value === null) value = storedValue(await adapter.getAll(), key);
        if (version !== this.persistenceAdapterVersion) throw new Error(translate("blueprint.runtimeError.persistenceSessionChanged"));
        if (!this.writes.has(key) && this.revisions.get(key) === revision && this.latestReload < revision) {
            this.confirm(key, value);
            if (!this.sessionOnlyValues.has(key)) {
                this.persistentDefaultCopies.delete(key);
                if (value === undefined) this.persistenceValues.delete(key);
                else this.persistenceValues.set(key, copyValue(value));
                this.notifyPersistence();
            }
        }
        return value;
    }

    public getGlobalSnapshot(): ReadonlyMap<string, unknown> {
        return new Map(this.globalValues);
    }

    /** What the store holds - written values only, never a declared default. */
    public getPersistenceSnapshot(): ReadonlyMap<string, unknown> {
        if (!this.persistenceAdapter) return new Map(this.persistenceValues);
        const snapshot = new Map<string, unknown>();
        for (const [key, value] of this.confirmed) {
            if (!this.uncertain.has(key)) snapshot.set(key, copyValue(value));
        }
        return snapshot;
    }

    public subscribeGlobals(listener: ScopeMapListener): () => void {
        this.globalListeners.add(listener);
        return () => {
            this.globalListeners.delete(listener);
        };
    }

    public subscribePersistence(listener: ScopeMapListener): () => void {
        this.persistenceListeners.add(listener);
        return () => {
            this.persistenceListeners.delete(listener);
        };
    }

    /**
     * Reset all scopes (e.g. Dev Mode bundle reload). Declared persistent defaults stay declared:
     * after this, every persistent variable reads as its default again.
     */
    public clearAll(): void {
        this.surfaceStores.clear();
        this.globalValues.clear();
        this.resetPersistenceToDefaults();
        this.notifyGlobals();
    }

    private notifyGlobals(): void {
        for (const l of this.globalListeners) {
            l();
        }
    }

    private notifyPersistence(): void {
        for (const l of this.persistenceListeners) {
            l();
        }
    }
}
