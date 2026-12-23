import { useEffect, useMemo, useSyncExternalStore } from "react";

import { nameMonogramColor } from "@/lib/components/monogram";
import { useTranslation } from "@/lib/i18n";
import { TeamAvatar } from "@/lib/team/TeamAvatar";

import type { ScopeTab } from "../lint/problemsScope";
import { useTeamProjectSurface } from "./TeamProjectContext";
import { editingPeers, onePerPerson, teamEditingDocument, type TeamEditingPeer, type TeamEditingRow } from "./teamEditing";
import { teamPersonName, useTeamProfiles } from "./teamProfiles";

/**
 * Who else is where: on the story row they are at, and on the tab of the document they have open.
 *
 * A soft lock: a name and nothing else. Two people's edits to one row do not merge - the later one
 * stands - so what it saves is writing over somebody without knowing they were there. It is drawn at
 * the row rather than said in a corner, because the row is the thing the two of them would collide on.
 *
 * The rows are many and memoised, so the peers are held here and each row reads its own.
 */

/* ----------------------------------------------------- what this window is at */

let ownRow: TeamEditingRow | null = null;
let peers: readonly TeamEditingPeer[] = [];
let origin: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const changed = () => { for (const listener of [...listeners]) listener(); };

/** Said by the scene editor in front: the row its cursor is on, or null when it has none. */
export function publishTeamEditingRow(row: TeamEditingRow | null): void {
    if (row === ownRow || (row !== null && ownRow !== null && row.blockId === ownRow.blockId && row.sceneId === ownRow.sceneId && row.storyId === ownRow.storyId)) return;
    ownRow = row;
    changed();
}

export function useTeamEditingRow(): TeamEditingRow | null {
    return useSyncExternalStore(subscribe, () => ownRow, () => ownRow);
}

/* ------------------------------------------------------ where everybody else is */

/** Reads who is where from the window's own Team session, and puts it where the rows and tabs look. */
export function TeamEditingPeers() {
    const team = useTeamProjectSurface();
    // Heard from the server or not known at all: once it is out of reach, where people last were is
    // no longer where they are.
    const heard = team.state.kind === "verified";
    const accounts = useMemo(
        () => [...new Set(team.clients.filter(client => client.id !== team.instance && client.editing !== undefined).map(client => client.account))],
        [team.clients, team.instance],
    );
    const profiles = useTeamProfiles(team.remoteOrigin, accounts);
    useEffect(() => {
        origin = team.remoteOrigin;
        peers = !heard ? [] : editingPeers(team.clients, team.instance, account => ({
            name: teamPersonName(profiles, account),
            ...(profiles[account]?.avatarUrl === undefined ? {} : { avatarUrl: profiles[account].avatarUrl }),
        }));
        changed();
    }, [heard, team.clients, team.instance, team.remoteOrigin, profiles]);
    useEffect(() => () => {
        peers = [];
        changed();
    }, []);
    return null;
}

function usePeers(): readonly TeamEditingPeer[] {
    return useSyncExternalStore(subscribe, () => peers, () => peers);
}

/** The people at one story row: an edge in each one's own colour and their name above the line. */
export function TeamRowPeers({ blockId }: { blockId: string }) {
    const { t } = useTranslation();
    // A string rather than the list, so a row is drawn again only when its own people change.
    const read = () => {
        const here = peers.filter(peer => peer.blockId === blockId);
        return here.length === 0 ? "" : JSON.stringify(onePerPerson(here).map(peer => [peer.account, peer.name]));
    };
    const names = useSyncExternalStore(subscribe, read, read);
    if (names === "") return null;
    const here = JSON.parse(names) as [string, string][];
    const color = nameMonogramColor(here[0]![0]);
    return (
        <>
            <span aria-hidden className="pointer-events-none absolute inset-y-0 -left-0.5 w-0.5" style={{ backgroundColor: color }} />
            <span
                data-team-row-peers=""
                role="note"
                aria-label={t("workspace.shell.team.editing.here", { name: here.map(([, name]) => name).join(", ") })}
                className="pointer-events-none absolute -top-2 right-3 z-10 max-w-40 truncate rounded-md px-1.5 text-2xs leading-4 text-white"
                style={{ backgroundColor: color }}
            >
                {here.map(([, name]) => name).join(", ")}
            </span>
        </>
    );
}

const TAB_FACES = 2;

/** The people who have a tab's document open, as faces on the tab. */
export function TeamTabPeers({ tab }: { tab: ScopeTab }) {
    const { t } = useTranslation();
    const all = usePeers();
    const document = teamEditingDocument(tab);
    if (document === null || origin === null) return null;
    const here = onePerPerson(all.filter(peer => peer.document === document));
    if (here.length === 0) return null;
    const label = t("workspace.shell.team.editing.here", { name: here.map(peer => peer.name).join(", ") });
    return (
        <span data-team-tab-peers={document} data-tip={label} role="note" aria-label={label} className="flex shrink-0 items-center gap-0.5">
            {here.slice(0, TAB_FACES).map(peer => (
                <TeamAvatar
                    key={peer.account}
                    remoteOrigin={origin!}
                    name={peer.account}
                    avatarUrl={peer.avatarUrl}
                    className="h-4 w-4"
                />
            ))}
            {here.length > TAB_FACES && <span className="text-2xs text-fg-muted">+{here.length - TAB_FACES}</span>}
        </span>
    );
}
