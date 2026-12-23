import { getKeybindingCatalogEntry, keybindingSurface } from "./keybindingCatalog";

/** Ids the catalog does not know (a plugin's binding, or a retired one): where they listen is unknown. */
const UNKNOWN_SURFACE = "other";

/** Canonical chord for comparing two bindings: lowercased, modifier order ignored. */
function canonicalChord(binding: string): string {
    return binding.toLowerCase().split("+").map(part => part.trim()).sort().join("+");
}

/**
 * The bindings that claim a chord another one already answers, each with the ones it shares it with.
 *
 * Two bindings conflict only when both can hear the same key press, so they are compared within a
 * {@link keybindingSurface} and not within the group the settings table files them under. Undo is
 * mod+z in every editor, and Space plays in the audio preview and in the video preview, which the
 * table lists in one group; focus is only ever in one of them.
 */
export function findKeybindingConflicts<T extends { id: string; effectiveKey: string }>(
    rows: readonly T[],
): Map<string, T[]> {
    const claims = new Map<string, T[]>();
    for (const row of rows) {
        const entry = getKeybindingCatalogEntry(row.id);
        const surface = entry ? keybindingSurface(entry) : UNKNOWN_SURFACE;
        const claim = `${surface}\u0000${canonicalChord(row.effectiveKey)}`;
        const claimants = claims.get(claim);
        if (claimants) {
            claimants.push(row);
        } else {
            claims.set(claim, [row]);
        }
    }
    const conflicts = new Map<string, T[]>();
    for (const claimants of claims.values()) {
        if (claimants.length < 2) {
            continue;
        }
        for (const row of claimants) {
            conflicts.set(row.id, claimants.filter(other => other !== row));
        }
    }
    return conflicts;
}
