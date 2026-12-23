import { useSyncExternalStore } from "react";
import { PROJECT_AREAS, projectAreaOf, type ProjectArea } from "@shared/authority/project";

/**
 * The parts of a team project this account may edit, where its owners keep it to some.
 *
 * Known from the moment the project is followed, so the controls of every other part are switched
 * off up front (`useFreezeGuard`) and the author is told which parts are theirs (`TeamRoleNotice`),
 * rather than finding out edit by edit from the server.
 *
 * Not a freeze: nothing is held back at the write boundary. The server is what refuses such an edit,
 * and this only stops one being offered.
 */
let limit: readonly ProjectArea[] | null = null;
const listeners = new Set<() => void>();

/** Null, and for an account that may edit everything, means no limit. */
export function setTeamAreaLimit(areas: readonly ProjectArea[] | null): void {
    const next = areas === null || PROJECT_AREAS.every(area => areas.includes(area)) ? null : areas;
    if (next === limit || (next !== null && limit !== null && next.join() === limit.join())) return;
    limit = next;
    for (const listener of [...listeners]) listener();
}

export function getTeamAreaLimit(): readonly ProjectArea[] | null {
    return limit;
}

export function useTeamAreaLimit(): readonly ProjectArea[] | null {
    return useSyncExternalStore(
        listener => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        getTeamAreaLimit,
        getTeamAreaLimit,
    );
}

/**
 * Whether something about to write `scope` is outside the limit. A caller that names no path is not:
 * what it writes is not known here, and the server still has the last word on it.
 */
export function outsideTeamAreas(areas: readonly ProjectArea[] | null, scope: string | readonly string[] | undefined): boolean {
    if (areas === null || scope === undefined) return false;
    const paths = typeof scope === "string" ? [scope] : scope;
    return paths.some(path => !areas.includes(projectAreaOf(path)));
}
