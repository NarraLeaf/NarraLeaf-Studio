import type { TeamClientInstance } from "@shared/types/team";

import { editorSubjectOf, type ScopeTab } from "../lint/problemsScope";

/**
 * The document a tab has open, in the anchor terms Team and the web console share - `story:<id>`
 * for any of a story's scenes or its flow, `ui:<id>` for an interface page, a component or a
 * blueprint - or null for a tab that is not about one (a character, an asset, a settings page).
 *
 * Coarse on purpose: two people in different scenes of one story are still worth telling about
 * each other. The row somebody is at travels beside it - see {@link teamEditingValue}.
 */
export function teamEditingDocument(tab: ScopeTab | null): string | null {
    if (tab === null) return null;
    const subject = editorSubjectOf(tab);
    if (subject === null) return null;
    switch (subject.kind) {
        case "storyScene":
        case "story":
            return `story:${subject.storyId}`;
        case "surface":
            return `ui:${subject.surfaceId}`;
        case "component":
            return `ui:${subject.componentId}`;
        case "blueprint":
            return `ui:${subject.blueprintId}`;
        default:
            return null;
    }
}

/** The story row this window's cursor is on. */
export interface TeamEditingRow {
    storyId: string;
    sceneId: string;
    blockId: string;
}

/**
 * What this window announces: the document, and in a story the row, `story:<id>/<scene>/<row>`.
 *
 * The server keeps the text as it is given and hands it to everyone else, so the row needs nothing
 * from it. A Studio from before rows compares the whole text with its own document and finds no
 * match: it stops naming a newer Studio, and shows nothing wrong.
 */
export function teamEditingValue(document: string | null, row: TeamEditingRow | null): string | null {
    if (document === null || row === null || document !== `story:${row.storyId}`) return document;
    return `${document}/${row.sceneId}/${row.blockId}`;
}

export function readTeamEditing(value: string): { document: string; blockId: string | null } {
    const [document = "", , blockId] = value.split("/");
    return { document, blockId: blockId ? blockId : null };
}

/** Somebody else with this project open, and what they have in front of them. */
export interface TeamEditingPeer {
    /** Which window of theirs. */
    id: string;
    account: string;
    /** The name they go by. */
    name: string;
    avatarUrl?: string;
    document: string;
    blockId: string | null;
}

/** The other windows with something open, whoever came to it first first. This window is left out. */
export function editingPeers(
    clients: readonly TeamClientInstance[],
    self: string | undefined,
    person: (account: string) => { name: string; avatarUrl?: string },
): TeamEditingPeer[] {
    return clients
        .filter(client => client.id !== self && client.editing !== undefined)
        .sort((a, b) => (a.editingSince ?? 0) - (b.editingSince ?? 0))
        .map(client => ({ id: client.id, account: client.account, ...person(client.account), ...readTeamEditing(client.editing!) }));
}

/** One of each person, for a place that names people rather than windows. */
export function onePerPerson(peers: readonly TeamEditingPeer[]): TeamEditingPeer[] {
    return peers.filter((peer, index) => peers.findIndex(other => other.account === peer.account) === index);
}
