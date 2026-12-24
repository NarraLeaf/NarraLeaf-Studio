import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { devModeSaveHeaderOf, type DevModeSaveHeader, type DevModeSaveRecord } from "@shared/types/devModeSave";
import type { SaveCompatibilityStamp } from "@shared/types/saveCompatibility";
import {
    buildRuntimeSaveRecord,
    normalizeRuntimeJsonValue,
    normalizeRuntimeSaveId,
    parseRuntimeSaveRecord,
    type RuntimeSaveFileRecord,
} from "@shared/utils/runtimeSaveRecord";

export { normalizeRuntimeSaveId };

type SaveFileRecord = RuntimeSaveFileRecord;

type PendingSaveOp =
    | { kind: "write"; record: SaveFileRecord }
    | { kind: "delete" };

const SAVE_FILE_EXTENSION = ".json";

/**
 * Save records carry base64 captures that make each file expensive to read and
 * serialize, so the store answers reads from memory after the first disk hit
 * and coalesces bursts of writes: while a disk write is in flight (or queued
 * behind the microtask defer), newer writes for the same id replace the queued
 * one and only the last state reaches disk. Callers still resolve only after
 * the state they wrote (or a newer one) has been persisted, and `flush()`
 * drains everything before the app quits.
 *
 * The read-through cache is bounded by both entry count and estimated bytes.
 * Without a bound, a player who browses dozens of slots keeps every base64
 * capture in memory for the rest of the run; `listHeaders()` therefore reads
 * headers without filling the long-lived cache.
 */
const SAVE_RECORD_CACHE_MAX_ENTRIES = 16;
const SAVE_RECORD_CACHE_MAX_BYTES = 64 * 1024 * 1024;

export type RuntimeSaveStoreCacheOptions = {
    /** Override the number of fully cached save records (injected by tests). */
    maxEntries?: number;
    /** Override the approximate byte budget of cached save records (injected by tests). */
    maxBytes?: number;
};

/** Approximate the heap cost of a record without retaining another serialized copy. */
function approximateSaveRecordBytes(record: SaveFileRecord): number {
    const capture = record.metadata.capture;
    const captureBytes = typeof capture === "string" ? capture.length * 2 : 0;
    let summary = 0;
    try {
        summary = JSON.stringify({ ...record, metadata: { ...record.metadata, capture: undefined } }).length * 2;
    } catch {
        summary = 4096;
    }
    return Math.max(1, captureBytes + summary + 1024);
}

export class RuntimeSaveStore {
    /**
     * Records by normalized id, loaded lazily on first access. A null entry
     * means "known absent" so repeat misses also skip the disk. Positive
     * records are also tracked in `recordBytes` so the oldest ones can be
     * evicted once the cache budget is reached.
     */
    private readonly records = new Map<string, SaveFileRecord | null>();
    private readonly recordBytes = new Map<string, number>();
    private totalRecordBytes = 0;
    private readonly maxCacheEntries: number;
    private readonly maxCacheBytes: number;
    /** Concurrent first accesses to one slot share the same disk read. */
    private readonly loadingRecords = new Map<string, Promise<SaveFileRecord | null>>();
    /** Latest not-yet-persisted operation per id; flushing writes only this one. */
    private readonly pendingOps = new Map<string, PendingSaveOp>();
    /** One drain loop per id with a queued operation. */
    private readonly flushers = new Map<string, Promise<void>>();
    /** Operations that have not yet reached their scheduled flush. */
    private readonly inFlightOps = new Set<Promise<void>>();

    constructor(
        private readonly userDataDir: string,
        cacheOptions: RuntimeSaveStoreCacheOptions = {},
    ) {
        const entries = cacheOptions.maxEntries ?? SAVE_RECORD_CACHE_MAX_ENTRIES;
        const bytes = cacheOptions.maxBytes ?? SAVE_RECORD_CACHE_MAX_BYTES;
        this.maxCacheEntries = Number.isFinite(entries) ? Math.max(1, Math.floor(entries)) : SAVE_RECORD_CACHE_MAX_ENTRIES;
        this.maxCacheBytes = Number.isFinite(bytes) ? Math.max(1, Math.floor(bytes)) : SAVE_RECORD_CACHE_MAX_BYTES;
    }

    public write(
        id: string,
        savedGame: unknown,
        capture?: string,
        metadata?: unknown,
        compatibility?: SaveCompatibilityStamp,
        playtimeSeconds?: number,
    ): Promise<void> {
        return this.track((async () => {
            const normalizedId = normalizeRuntimeSaveId(id);
            const previous = await this.loadRecord(normalizedId);
            const record = buildRuntimeSaveRecord({
                id: normalizedId,
                savedGame,
                capture,
                metadata,
                compatibility,
                playtimeSeconds,
                previous,
                now: new Date().toISOString(),
            });
            this.cacheRecord(normalizedId, record, approximateSaveRecordBytes(record));
            await this.schedule(normalizedId, { kind: "write", record });
        })());
    }

    public async read(id: string): Promise<DevModeSaveRecord | null> {
        const normalizedId = normalizeRuntimeSaveId(id);
        const record = await this.loadRecord(normalizedId);
        return record ? { metadata: record.metadata, savedGame: record.savedGame } : null;
    }

    public async listIds(): Promise<string[]> {
        const dir = this.saveDir();
        let names: string[];
        try {
            names = await fs.readdir(dir);
        } catch (error) {
            if (isNodeErrorCode(error, "ENOENT")) {
                names = [];
            } else {
                throw error;
            }
        }
        // Files whose id is already cached are reported from memory below; only
        // unknown files are read, which keeps repeat listings cheap.
        const cachedFileNames = new Set<string>();
        for (const id of this.records.keys()) {
            cachedFileNames.add(this.saveFileName(id));
        }
        const ids = new Set<string>();
        for (const name of names.filter(item => item.endsWith(SAVE_FILE_EXTENSION))) {
            if (cachedFileNames.has(name)) {
                continue;
            }
            try {
                const raw = await fs.readFile(path.join(dir, name), "utf-8");
                const record = parseRuntimeSaveRecord(JSON.parse(raw));
                if (record) {
                    ids.add(record.metadata.id);
                }
            } catch {
                /* Ignore corrupt save files in preview runtime. */
            }
        }
        // Overlay in-memory state so records that were just written (or deleted)
        // but not yet flushed are reported correctly.
        for (const [id, record] of this.records) {
            if (record) {
                ids.add(id);
            } else {
                ids.delete(id);
            }
        }
        for (const [id, op] of this.pendingOps) {
            if (op.kind === "write") {
                ids.add(id);
            } else {
                ids.delete(id);
            }
        }
        return [...ids];
    }

    /**
     * Every slot's header. Headers are read from disk on demand so listing a
     * library of saves does not promote every full record into the LRU cache.
     */
    public async listHeaders(): Promise<DevModeSaveHeader[]> {
        const ids = await this.listIds();
        const headers: DevModeSaveHeader[] = [];
        for (const id of ids) {
            const pending = this.pendingOps.get(id);
            if (pending?.kind === "write") {
                headers.push(devModeSaveHeaderOf(pending.record));
                continue;
            }
            if (pending?.kind === "delete") {
                continue;
            }
            if (this.records.has(id)) {
                const record = this.records.get(id) ?? null;
                this.touchRecord(id);
                if (record) {
                    headers.push(devModeSaveHeaderOf(record));
                }
                continue;
            }
            const { record } = await this.readRecordFromDisk(id);
            if (record) {
                headers.push(devModeSaveHeaderOf(record));
            }
        }
        return headers;
    }

    public async readPreview(id: string): Promise<string | null> {
        const record = await this.read(id);
        return record?.metadata.capture ?? null;
    }

    public delete(id: string): Promise<{ deleted: boolean }> {
        const task = (async () => {
            const normalizedId = normalizeRuntimeSaveId(id);
            const existed = (await this.loadRecord(normalizedId)) !== null;
            this.cacheRecord(normalizedId, null, 0);
            await this.schedule(normalizedId, { kind: "delete" });
            return { deleted: existed };
        })();
        void this.track(task.then(() => undefined));
        return task;
    }

    /** Persist every queued operation. Called before the app quits. */
    public async flush(): Promise<void> {
        while (this.inFlightOps.size > 0 || this.flushers.size > 0) {
            await Promise.allSettled([...this.inFlightOps, ...this.flushers.values()]);
        }
    }

    public hasPendingWrites(): boolean {
        return this.inFlightOps.size > 0 || this.pendingOps.size > 0 || this.flushers.size > 0;
    }

    private track(task: Promise<void>): Promise<void> {
        this.inFlightOps.add(task);
        const untrack = () => {
            this.inFlightOps.delete(task);
        };
        task.then(untrack, untrack);
        return task;
    }

    private async loadRecord(normalizedId: string): Promise<SaveFileRecord | null> {
        if (this.records.has(normalizedId)) {
            this.touchRecord(normalizedId);
            return this.records.get(normalizedId) ?? null;
        }
        const pending = this.loadingRecords.get(normalizedId);
        if (pending) {
            return pending;
        }
        const loading = this.readRecordFromDisk(normalizedId).then(({ record, bytes }) => {
            if (this.records.has(normalizedId)) {
                this.touchRecord(normalizedId);
                return this.records.get(normalizedId) ?? null;
            }
            if (!record) {
                this.records.set(normalizedId, null);
                return null;
            }
            // A single oversized record is still answered to its caller, but does not
            // evict the whole cache just to sit in it.
            if (bytes <= this.maxCacheBytes) {
                this.cacheRecord(normalizedId, record, bytes);
            }
            return record;
        });
        this.loadingRecords.set(normalizedId, loading);
        try {
            return await loading;
        } finally {
            this.loadingRecords.delete(normalizedId);
        }
    }

    private async readRecordFromDisk(normalizedId: string): Promise<{ record: SaveFileRecord | null; bytes: number }> {
        let raw: string;
        try {
            raw = await fs.readFile(this.saveFilePath(normalizedId), "utf-8");
        } catch (error) {
            if (isNodeErrorCode(error, "ENOENT")) {
                return { record: null, bytes: 0 };
            }
            throw error;
        }
        try {
            const parsed = parseRuntimeSaveRecord(JSON.parse(raw));
            return {
                record: parsed ? { version: 1, ...parsed } : null,
                bytes: Buffer.byteLength(raw, "utf8"),
            };
        } catch {
            return { record: null, bytes: Buffer.byteLength(raw, "utf8") };
        }
    }

    private cacheRecord(id: string, record: SaveFileRecord | null, bytes: number): void {
        this.removeCachedRecord(id);
        this.records.set(id, record);
        if (!record) {
            return;
        }
        const measured = Math.max(1, bytes);
        this.recordBytes.set(id, measured);
        this.totalRecordBytes += measured;
        this.evictCachedRecords(id);
    }

    private touchRecord(id: string): void {
        if (!this.records.has(id)) {
            return;
        }
        const record = this.records.get(id) ?? null;
        this.records.delete(id);
        this.records.set(id, record);
        const bytes = this.recordBytes.get(id);
        if (bytes !== undefined) {
            this.recordBytes.delete(id);
            this.recordBytes.set(id, bytes);
        }
    }

    private removeCachedRecord(id: string): void {
        this.records.delete(id);
        const bytes = this.recordBytes.get(id);
        if (bytes !== undefined) {
            this.recordBytes.delete(id);
            this.totalRecordBytes -= bytes;
        }
    }

    /**
     * Keep the newest entries under both limits. Pending/flushing records are
     * never evicted: a read racing a write must see the new value until the
     * disk copy has actually replaced the previous one.
     */
    private evictCachedRecords(protectedId?: string): void {
        for (const [id, bytes] of this.recordBytes) {
            if (this.recordBytes.size <= this.maxCacheEntries && this.totalRecordBytes <= this.maxCacheBytes) {
                break;
            }
            if (id === protectedId || this.pendingOps.has(id) || this.flushers.has(id) || this.loadingRecords.has(id)) {
                continue;
            }
            this.records.delete(id);
            this.recordBytes.delete(id);
            this.totalRecordBytes -= bytes;
        }
    }

    private schedule(id: string, op: PendingSaveOp): Promise<void> {
        this.pendingOps.set(id, op);
        const existing = this.flushers.get(id);
        if (existing) {
            return existing;
        }
        const flusher = (async () => {
            // Defer one microtask so bursts of writes issued back-to-back
            // collapse into a single disk write.
            await Promise.resolve();
            let failure: unknown = null;
            for (;;) {
                const next = this.pendingOps.get(id);
                if (!next) {
                    break;
                }
                this.pendingOps.delete(id);
                try {
                    if (next.kind === "write") {
                        await atomicWriteJson(this.saveFilePath(id), next.record);
                    } else {
                        await unlinkIgnoringMissing(this.saveFilePath(id));
                    }
                    failure = null;
                } catch (error) {
                    failure = error;
                }
            }
            // Removed synchronously with the empty-queue observation above so a
            // schedule() racing this loop can never attach to a settled flusher.
            this.flushers.delete(id);
            if (failure) {
                // A failed final operation did not establish the cached state on disk.
                this.removeCachedRecord(id);
                throw failure;
            }
            // The record is no longer write-protected; now an oversized or old entry
            // can leave the cache without risking a stale read during the flush.
            this.evictCachedRecords();
        })();
        this.flushers.set(id, flusher);
        return flusher;
    }

    private saveDir(): string {
        return path.join(this.userDataDir, "saves");
    }

    private saveFileName(id: string): string {
        const hash = crypto.createHash("sha256").update(id).digest("hex");
        return `${hash}${SAVE_FILE_EXTENSION}`;
    }

    private saveFilePath(id: string): string {
        return path.join(this.saveDir(), this.saveFileName(id));
    }
}

/**
 * Blueprint persistence lives in a single JSON file. The store is loaded once,
 * mutated in memory, and written back asynchronously with the same coalescing
 * scheme as saves: bursts of setValue calls produce one disk write carrying
 * the final state.
 */
export class RuntimePersistenceStore {
    private store: Record<string, unknown> | null = null;
    private loading: Promise<Record<string, unknown>> | null = null;
    private dirty = false;
    private flusher: Promise<void> | null = null;
    /** Mutations that have not yet reached their scheduled flush. */
    private readonly inFlightOps = new Set<Promise<void>>();

    constructor(private readonly userDataDir: string) {}

    public async getAll(): Promise<Record<string, unknown>> {
        return { ...(await this.loadStore()) };
    }

    public async getValue(key: string): Promise<unknown> {
        const store = await this.loadStore();
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined;
    }

    public setValue(key: string, value: unknown): Promise<void> {
        return this.track((async () => {
            const store = await this.loadStore();
            if (value === undefined) {
                delete store[key];
            } else {
                Object.defineProperty(store, key, {
                    value: normalizeRuntimeJsonValue(value),
                    enumerable: true,
                    configurable: true,
                    writable: true,
                });
            }
            await this.scheduleFlush();
        })());
    }

    public removeValue(key: string): Promise<void> {
        return this.track((async () => {
            const store = await this.loadStore();
            delete store[key];
            await this.scheduleFlush();
        })());
    }

    /** Persist every queued mutation. Called before the app quits. */
    public async flush(): Promise<void> {
        while (this.inFlightOps.size > 0 || this.flusher) {
            await Promise.allSettled([...this.inFlightOps, ...(this.flusher ? [this.flusher] : [])]);
        }
    }

    public hasPendingWrites(): boolean {
        return this.inFlightOps.size > 0 || this.dirty || this.flusher !== null;
    }

    private track(task: Promise<void>): Promise<void> {
        this.inFlightOps.add(task);
        const untrack = () => {
            this.inFlightOps.delete(task);
        };
        task.then(untrack, untrack);
        return task;
    }

    private loadStore(): Promise<Record<string, unknown>> {
        if (this.store) {
            return Promise.resolve(this.store);
        }
        if (!this.loading) {
            this.loading = this.readStoreFromDisk().then(data => {
                this.store ??= data;
                return this.store;
            }).finally(() => {
                this.loading = null;
            });
        }
        return this.loading;
    }

    private scheduleFlush(): Promise<void> {
        this.dirty = true;
        if (this.flusher) {
            return this.flusher;
        }
        const flusher = (async () => {
            // Defer one microtask so bursts of mutations issued back-to-back
            // collapse into a single disk write.
            await Promise.resolve();
            let failure: unknown = null;
            while (this.dirty) {
                this.dirty = false;
                try {
                    await atomicWriteJson(this.storePath(), this.store ?? {});
                    failure = null;
                } catch (error) {
                    failure = error;
                }
            }
            // Cleared synchronously with the dirty-flag observation above so a
            // scheduleFlush() racing this loop never attaches to a settled run.
            this.flusher = null;
            if (failure) {
                throw failure;
            }
        })();
        this.flusher = flusher;
        return flusher;
    }

    private async readStoreFromDisk(): Promise<Record<string, unknown>> {
        try {
            const raw = await fs.readFile(this.storePath(), "utf-8");
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? parsed as Record<string, unknown>
                : {};
        } catch (error) {
            if (isNodeErrorCode(error, "ENOENT")) {
                return {};
            }
            throw error;
        }
    }

    private storePath(): string {
        return path.join(this.userDataDir, "persistence.json");
    }
}

/**
 * Delete temp files abandoned by a process that did not live long enough to rename one.
 *
 * {@link atomicWriteJson} writes a sibling and renames it, so a write interrupted between those two
 * steps leaves the sibling behind for good - nothing ever looks at it again, and nothing removes it.
 * It used to take a crash to produce one. It no longer does: a language change now writes and then
 * ends the process on purpose (see the renderer's `localeRestart`), and a late write from the
 * window that is going away is caught mid-rename, so a player who changes language twice has two.
 *
 * Age is the test, and it has to be, because a second copy of the same game may be running right
 * now and writing one of these. Its own temp file is milliseconds old; anything older than
 * {@link ABANDONED_TEMP_FILE_AGE_MS} belongs to a process that is not coming back. Failures are
 * swallowed by design - this is housekeeping, and a game that would not start because it could not
 * tidy up would be a worse outcome than the litter.
 */
export const ABANDONED_TEMP_FILE_AGE_MS = 5 * 60_000;
const STORAGE_TEMP_FILE_NAME = /^(?:persistence|[a-f0-9]{64})\.json\.\d+\.\d+(?:\.[a-f0-9]{16})?\.tmp$/;

export async function sweepAbandonedTempFiles(
    directory: string,
    now: number = Date.now(),
): Promise<string[]> {
    let entries: string[];
    try {
        entries = await fs.readdir(directory);
    } catch {
        return [];
    }
    const removed: string[] = [];
    await Promise.all(entries.filter(name => STORAGE_TEMP_FILE_NAME.test(name)).map(async name => {
        const full = path.join(directory, name);
        try {
            const stats = await fs.stat(full);
            if (now - stats.mtimeMs < ABANDONED_TEMP_FILE_AGE_MS) {
                return;
            }
            await fs.unlink(full);
            removed.push(name);
        } catch {
            // Gone already, or held by something with an opinion about it. Either way, not ours.
        }
    }));
    return removed;
}

/**
 * Write JSON where a half-written file would be worse than an old one.
 *
 * `rename` is a parameter because the refusal below is what the fallback exists for and no
 * temp directory reproduces it: it comes from whatever else on the player's machine has an
 * opinion about the destination.
 */
export async function atomicWriteJson(
    filePath: string,
    value: unknown,
    rename: (from: string, to: string) => Promise<void> = fs.rename,
): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(8).toString("hex")}.tmp`;
    const contents = JSON.stringify(value);
    await fs.writeFile(tempPath, contents, "utf-8");
    try {
        await rename(tempPath, filePath);
    } catch (error) {
        // Renaming one sibling onto another is atomic on every filesystem a game ships to, and a
        // player's machine can still refuse it: a sync client or a scanner holding the destination
        // answers EPERM, and a redirected profile answers EXDEV for two paths that look like
        // siblings. Writing the file directly gives up atomicity for that one write. Letting the
        // error through gives up the player's persistent variables, unlocked content and
        // preferences for every write after it, and the failure surfaces as an unhandled rejection
        // rather than as anything they can act on.
        if (!isNodeErrorCode(error, "EXDEV")
            && !isNodeErrorCode(error, "EPERM")
            && !isNodeErrorCode(error, "EACCES")) {
            throw error;
        }
        await fs.writeFile(filePath, contents, "utf-8");
        await unlinkIgnoringMissing(tempPath);
    }
}

async function unlinkIgnoringMissing(filePath: string): Promise<void> {
    try {
        await fs.unlink(filePath);
    } catch (error) {
        if (!isNodeErrorCode(error, "ENOENT")) {
            throw error;
        }
    }
}



function isNodeErrorCode(error: unknown, code: string): boolean {
    return Boolean(error && typeof error === "object" && "code" in error && error.code === code);
}
