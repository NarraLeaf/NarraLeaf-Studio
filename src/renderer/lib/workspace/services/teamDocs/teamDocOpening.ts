import type { LiveDocument } from "@shared/live/ops";
import { isWholeFilePath, type ProjectOp } from "@shared/authority/project";
import type { StoryDocument, StoryId } from "@shared/types/story";
import type { TeamDocOfflineBase, TeamDocState } from "./teamDocSync";
import { manifestOf, type TeamFilePorts } from "./teamFileSync";

/** What {@link openTeamDocState} needs of the workspace: all of it local. */
export type TeamDocOpeningPorts = {
    story: {
        snapshot: () => Record<StoryId, StoryDocument>;
        restore: (stories: Record<StoryId, StoryDocument>) => void;
    };
    apply: (document: LiveDocument, op: ProjectOp) => void;
    files?: TeamFilePorts;
};

/**
 * What a window left off with, made ready for the author to edit on from: called before they can.
 *
 * Following a project takes a while - signing in, connecting, asking the server where it stands -
 * and may not come to it at all in a session, while the editors are open from the start. What the
 * copy is at opening is therefore kept as an offline base, as it is when a connection drops: whatever
 * is edited before the first follow, in this session or a later one, is told apart from it and sent.
 *
 * A state that says where the copy stands already (closed offline, or nothing agreed yet) is returned
 * as it is.
 */
export async function openTeamDocState(state: TeamDocState, ports: TeamDocOpeningPorts): Promise<TeamDocState> {
    if (state.offline !== undefined) {
        return shelveReplay(state, state.offline, ports);
    }
    if (state.seq < 0) {
        return state;
    }
    const files = ports.files;
    if (files === undefined) {
        return { ...state, offline: { seq: state.seq, stories: ports.story.snapshot() } };
    }
    // What the services brought up to date as they loaded is part of the copy, not an edit of it.
    await files.flush();
    const manifest = await manifestOf(files, "all");
    if (state.files !== undefined) {
        // Whole files as last agreed rather than as on disk: one changed while the window was closed is a change.
        for (const path of [...manifest.keys()]) {
            if (isWholeFilePath(path)) manifest.delete(path);
        }
        for (const [path, digest] of Object.entries(state.files)) manifest.set(path, digest);
    }
    return { ...state, offline: { seq: state.seq, stories: ports.story.snapshot(), files: Object.fromEntries(manifest) } };
}

/**
 * The window closed in the middle of a follow: its edits are in the replay, and the copy may be
 * anywhere between the base and the server's. Started over from the base with the edits in it, so
 * that what is edited from here is told apart (see `TeamDocReplay.shelved`).
 */
function shelveReplay(state: TeamDocState, offline: TeamDocOfflineBase, ports: TeamDocOpeningPorts): TeamDocState {
    const replay = state.replay;
    if (replay === undefined || replay.shelved !== undefined) {
        return state;
    }
    ports.story.restore(offline.stories);
    for (const { storyId, op } of replay.operations) {
        try {
            ports.apply({ doc: "story", storyId }, structuredClone(op));
        } catch {
            // It does not apply to the base alone: the server answers for it when it is sent.
        }
    }
    return { ...state, replay: { ...replay, shelved: { seq: offline.seq, stories: ports.story.snapshot() } } };
}
