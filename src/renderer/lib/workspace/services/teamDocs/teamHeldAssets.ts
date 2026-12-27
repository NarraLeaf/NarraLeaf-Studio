import { useSyncExternalStore } from "react";

/** Who has an asset locked, and until when. */
export interface HeldAsset {
    name: string;
    until: number;
}

/**
 * The assets of the open team project that somebody else on the team has locked.
 *
 * The server refuses every edit to such an asset from anybody but its holder, so the controls that
 * edit one are switched off while the lock stands. Written by `TeamAssetLockNotice`, which follows
 * the locks; read by the guard those controls go through (`useFreezeGuard` inside an `EditedAsset`)
 * and by the asset panel's own commands.
 */
let held: ReadonlyMap<string, HeldAsset> = new Map();
const listeners = new Set<() => void>();

export function setHeldAssets(next: ReadonlyMap<string, HeldAsset>): void {
    const same = next.size === held.size
        && [...next].every(([id, lock]) => held.get(id)?.until === lock.until && held.get(id)?.name === lock.name);
    if (same) return;
    held = next;
    for (const listener of [...listeners]) listener();
}

export function getHeldAssets(): ReadonlyMap<string, HeldAsset> {
    return held;
}

export function useHeldAssets(): ReadonlyMap<string, HeldAsset> {
    return useSyncExternalStore(
        listener => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        getHeldAssets,
        getHeldAssets,
    );
}

/** The first of these assets somebody else has locked, or null when they may all be edited. */
export function heldAmong(locks: ReadonlyMap<string, HeldAsset>, assetIds: Iterable<string>): HeldAsset | null {
    if (locks.size === 0) return null;
    for (const id of assetIds) {
        const lock = locks.get(id);
        if (lock !== undefined) return lock;
    }
    return null;
}

/** A lock's end, as a time of day. */
export function heldUntil(at: number): string {
    return new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
