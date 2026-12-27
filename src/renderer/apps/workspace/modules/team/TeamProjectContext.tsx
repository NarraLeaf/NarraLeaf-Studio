import { createContext, useContext, useEffect, useState } from "react";
import { useTeamProject, type TeamProjectSurface } from "../../hooks/useTeamProject";
import { isVersionSurfaceVisible } from "../../components/layout/versionRailModel";
import type { VersionSurface } from "../../hooks/useVersionSurface";
import { useActiveEditorTab } from "../../hooks/useUIService";
import { useTeamEditingRow } from "./TeamEditingPeers";
import { teamEditingDocument, teamEditingValue } from "./teamEditing";

/**
 * This project's server as a live source, opened once for the whole window.
 *
 * **One session, one presence, one set of subscriptions.** `useTeamProject` is not a read: it
 * announces this window on the project, subscribes to four of the server's topics, and withdraws
 * the presence when it unmounts. Calling it from two surfaces would announce twice and, worse,
 * withdraw once - the first of the two to unmount would take this window off everybody else's
 * screen while the other was still drawing it.
 *
 * So it is opened here, above both surfaces that need it: the Team cell in the status bar, which
 * says where this project's versions go, and the collaboration control in the title bar, which says
 * who is in it. Both were otherwise going to hold their own.
 *
 * Nulls where there is nothing to follow - a project with no repository, or one on no server - so
 * that no session is opened for a window that has no project on a server to be present on.
 *
 * **And where the project does not use the sign-in held for its server.** Announcing this window,
 * reading who else is here and joining rooms are the account acting on this project's behalf,
 * which is exactly what the author is asked about before a send or a get. A project that has not
 * been answered for, or was answered no, opens nothing; the moment it is answered yes the version
 * surface reads the sign-in back and this follows the server from then on.
 */

const NOTHING: TeamProjectSurface = {
    state: { kind: "none" },
    remoteOrigin: null,
    clients: [],
    overlay: null,
    canOverlay: false,
    canSeeClients: false,
    refresh: () => undefined,
};

/** Long enough that walking down a scene with the arrow keys is one announcement rather than twenty. */
const ROW_SETTLE_MS = 400;

function useSettled<T>(value: T, delayMs: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(value), delayMs);
        return () => window.clearTimeout(timer);
    }, [value, delayMs]);
    return settled;
}

const TeamProjectContext = createContext<TeamProjectSurface>(NOTHING);

export function TeamProjectProvider({ surface, children }: {
    /** The workspace's own version surface, which is where the address and the repository id are. */
    surface: VersionSurface;
    children: React.ReactNode;
}) {
    const followed = isVersionSurfaceVisible(surface.state)
        && surface.state.kind !== "not-a-repository"
        && surface.serverSession !== null;
    const { tab } = useActiveEditorTab();
    const team = useTeamProject(
        followed ? surface.remote : null,
        followed ? surface.repositoryId : null,
        useSettled(teamEditingValue(teamEditingDocument(tab), useTeamEditingRow()), ROW_SETTLE_MS),
    );
    return <TeamProjectContext.Provider value={team}>{children}</TeamProjectContext.Provider>;
}

/** What the server says about this project. `none` outside the provider. */
export function useTeamProjectSurface(): TeamProjectSurface {
    return useContext(TeamProjectContext);
}
