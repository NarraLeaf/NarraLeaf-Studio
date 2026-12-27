import { getInterface } from "@/lib/app/bridge";
import {
    TUTORIAL_SESSION_KEY,
    TUTORIAL_STATE_KEY,
    TUTORIAL_VERSION,
    parseTutorialSession,
    type TutorialPhase,
    type TutorialSession,
} from "@shared/constants/tutorial";

/** Read the live tutorial session, treating a missing or malformed value as no session. */
export async function readTutorialSession(): Promise<TutorialSession | null> {
    try {
        const result = await getInterface().app.state.getGlobalState(TUTORIAL_SESSION_KEY);
        return result.success ? parseTutorialSession(result.data.value) : null;
    } catch {
        return null;
    }
}

export async function setTutorialSession(session: TutorialSession): Promise<void> {
    const result = await getInterface().app.state.setGlobalState(TUTORIAL_SESSION_KEY, session);
    if (!result.success) {
        throw new Error(result.error || "Could not save the tutorial session");
    }
}

/**
 * Clear the live session. When `runId` is given, only that run's session is removed, so a window
 * closing or exiting cannot erase a newer tour started elsewhere.
 */
export async function clearTutorialSession(runId?: string): Promise<void> {
    try {
        if (runId) {
            const current = await readTutorialSession();
            if (!current || current.id !== runId) {
                return;
            }
        }
        await getInterface().app.state.deleteGlobalState([TUTORIAL_SESSION_KEY]);
    } catch {
        // A window that is closing cannot always clear its session; startup clears stale sessions.
    }
}

export async function markTutorialOffered(): Promise<void> {
    const result = await getInterface().app.state.setGlobalState(TUTORIAL_STATE_KEY, TUTORIAL_VERSION);
    if (!result.success) {
        throw new Error(result.error || "Could not record the tutorial offer");
    }
}

function newRunId(): string {
    const crypto = globalThis.crypto;
    if (crypto && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createTutorialSession(
    phase: TutorialPhase,
    extra: Pick<TutorialSession, "projectPath" | "startedAt"> = {},
): TutorialSession {
    return {
        id: newRunId(),
        phase,
        startedAt: Date.now(),
        ...extra,
    };
}

let startingFromLauncher = false;

/** Start (or replay) the tour from the launcher's offer or Help menu. */
export async function startTutorialFromLauncher(): Promise<void> {
    if (startingFromLauncher) {
        return;
    }
    startingFromLauncher = true;
    const session = createTutorialSession("launcher");
    try {
        // Write the live session before the answered marker: if the marker write fails, the offer
        // remains and the session is cleaned up below rather than silently disappearing.
        await setTutorialSession(session);
        await markTutorialOffered();
    } catch (error) {
        await clearTutorialSession(session.id);
        throw error;
    } finally {
        startingFromLauncher = false;
    }
}

let startingFromWorkspace = false;

/**
 * Replay the tour from the workspace's Help menu.
 *
 * The project wizard opens over the current workspace, and the tutorial project opens alongside it
 * so the author's current work is never replaced. A cancelled wizard clears the session; a created
 * project hands the same run to the new workspace window.
 */
export async function startTutorialFromWorkspace(): Promise<void> {
    if (startingFromWorkspace) {
        return;
    }
    startingFromWorkspace = true;
    const session = createTutorialSession("wizard");
    try {
        await setTutorialSession(session);
        await markTutorialOffered();
        const result = await getInterface().app.launchProjectWizard({ tutorialRunId: session.id });
        if (!result.success) {
            throw new Error(result.error || "Could not open the project wizard");
        }
        if (!result.data?.created) {
            await clearTutorialSession(session.id);
            return;
        }
        const projectPath = result.data.projectPath;
        // Exiting the tour in the wizard does not cancel the project the author chose to create;
        // it only means the new workspace opens without continuing the tour.
        const current = await readTutorialSession();
        if (current?.id === session.id) {
            await setTutorialSession({
                ...current,
                phase: "workspace",
                projectPath,
                startedAt: current.startedAt ?? session.startedAt,
            });
        }
        const launched = await getInterface().workspace.launch({ projectPath }, false);
        if (!launched.success) {
            throw new Error(launched.error || "Could not open the project workspace");
        }
    } catch (error) {
        console.error("[Tutorial] Could not start the guided tour:", error);
        await clearTutorialSession(session.id);
        throw error;
    } finally {
        startingFromWorkspace = false;
    }
}
