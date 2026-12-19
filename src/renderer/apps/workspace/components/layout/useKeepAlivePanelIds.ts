import { useEffect, useState } from "react";
import type { PanelDefinition } from "../../registry/types";

/**
 * How many inactive panels stay mounted alongside the active one.
 *
 * Keeping the active panel plus a small LRU preserves switch-back state for the panels the author
 * is moving between without letting the stack grow with every panel ever opened.
 */
export const MAX_INACTIVE_KEEP_ALIVE_PANELS = 6;

/**
 * Tracks which sidebar panels stay mounted (kept alive) so switching the visible panel in a rail
 * does not unmount - and lose the state/scroll of - the previously shown one.
 *
 * Keeps the active panel and up to `MAX_INACTIVE_KEEP_ALIVE_PANELS` recently shown panels that are
 * still registered. Panels never opened are not mounted. When a panel unregisters (e.g. its owning
 * editor is no longer active) it drops out and its component unmounts, which is the intended
 * lifecycle. Re-activating an evicted panel adds it back as the most recently used one.
 */
export function useKeepAlivePanelIds(activePanelId: string | null, positionPanels: PanelDefinition[]): Set<string> {
    // Stable signature so the effect only re-runs when the registered panel set actually changes,
    // not on every render (positionPanels is a fresh filtered array each time).
    const registeredSignature = positionPanels.map((p) => p.id).join("|");
    const [shown, setShown] = useState<Set<string>>(() => new Set(activePanelId ? [activePanelId] : []));

    // Reconcile during render too, so a newly active panel - and any eviction it forces - is
    // reflected in the same render that switches the rail, without a painted frame in between.
    const registeredIds = new Set(registeredSignature ? registeredSignature.split("|") : []);
    const reconciled = reconcileKeepAlivePanels(shown, activePanelId, registeredIds);
    const current = samePanelOrder(shown, reconciled) ? shown : reconciled;

    useEffect(() => {
        const ids = new Set(registeredSignature ? registeredSignature.split("|") : []);
        setShown((previous) => {
            const updated = reconcileKeepAlivePanels(previous, activePanelId, ids);
            return samePanelOrder(previous, updated) ? previous : updated;
        });
    }, [activePanelId, registeredSignature]);

    return current;
}

/**
 * Drops unregistered panels, keeps up to the cap of most recently used inactive panels, and appends
 * the active panel last so it is always retained and remains the most recent entry.
 */
function reconcileKeepAlivePanels(
    previous: Set<string>,
    activePanelId: string | null,
    registeredIds: ReadonlySet<string>,
): Set<string> {
    const inactive: string[] = [];
    for (const id of previous) {
        if (id !== activePanelId && registeredIds.has(id)) {
            inactive.push(id);
        }
    }
    const active = activePanelId && registeredIds.has(activePanelId) ? activePanelId : null;
    const keptInactive = inactive.slice(-MAX_INACTIVE_KEEP_ALIVE_PANELS);
    const next = new Set<string>(keptInactive);
    if (active) {
        next.add(active);
    }
    return next;
}

function samePanelOrder(left: Set<string>, right: Set<string>): boolean {
    if (left.size !== right.size) {
        return false;
    }
    const rightIds = [...right];
    return [...left].every((id, index) => id === rightIds[index]);
}
