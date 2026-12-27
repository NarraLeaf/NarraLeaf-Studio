import { getInterface } from "@/lib/app/bridge";
import { readTeamProject, type TeamProjectFacts } from "@/lib/app/teamProjects";
import { translate } from "@/lib/i18n";
import { findProjectConfigFileName } from "@shared/utils/nlproj";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import type { RecentlyOpenedProject } from "@shared/types/state/appStateTypes";
import { clearTutorialSession, readTutorialSession, setTutorialSession } from "@/lib/tutorial/session";
import type { WindowAppType, WindowProps } from "@shared/types/window";

/**
 * The launcher's "add project" and "open project" flows.
 *
 * Extracted from the Projects tab so the macOS File menu can drive the same code: the menu is
 * handled at the app level (a tab can be unmounted when the user is on another tab), and two
 * copies of these flows would drift.
 *
 * **Two, and there used to be four.** Getting a project off a server and unpacking one from a
 * package were separate entry points here; they are now cards on the wizard's first page, so the
 * only two questions left are "somewhere on this disk" and "bring one in".
 *
 * Each returns an error message to display, or null when it succeeded or the user cancelled.
 */

/**
 * Raise the wizard, and open whatever comes out of it.
 *
 * The props say which question is already answered: none for the plain "Add project", a
 * `remoteUrl` for a project chosen off a server, where the flow to run is the clone flow and
 * the only thing left to ask is where the copy lands. There is deliberately no second clone
 * path in the launcher - the destination is chosen through the native picker on the wizard's
 * own page, and `storageManager` refuses a folder that was never picked, so a hand-rolled one
 * would be one that cannot write anywhere.
 */
export async function createProjectFromWizard(
    props: WindowProps[WindowAppType.ProjectWizard] = {},
): Promise<string | null> {
    const tutorialRunId = props.tutorialRunId;
    const result = await getInterface().app.launchProjectWizard(props);
    if (!result.success) {
        if (tutorialRunId) await clearTutorialSession(tutorialRunId);
        return result.error ?? "";
    }
    if (!result.data?.created) {
        // User cancelled the wizard; a tutorial started from the launcher does not leave a stale
        // wizard session behind for the next ordinary project.
        if (tutorialRunId) await clearTutorialSession(tutorialRunId);
        return null;
    }

    const projectPath = result.data.projectPath;
    if (tutorialRunId) {
        // Read again after the wizard closes: the author may have exited the tour there while still
        // choosing to finish creating the project, in which case the workspace must open normally.
        const tutorial = await readTutorialSession();
        if (tutorial?.id === tutorialRunId && (tutorial.phase === "launcher" || tutorial.phase === "wizard")) {
            // The workspace reads this session as soon as it mounts, so move it on before launching.
            await setTutorialSession({
                ...tutorial,
                phase: "workspace",
                projectPath,
                startedAt: tutorial.startedAt ?? Date.now(),
            });
        }
    }

    const error = await launchProject({ projectPath });
    if (error !== null && tutorialRunId) {
        await clearTutorialSession(tutorialRunId);
    }
    return error;
}

/** Open a workspace and return the host's failure, if it could not be opened. */
export async function launchProject(props: WindowProps[WindowAppType.Workspace]): Promise<string | null> {
    try {
        const result = await getInterface().workspace.launch(props, true);
        return result.success ? null : (result.error ?? "");
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
}

/** What the Team gate names about a project and its server. */
export type ProjectFolderTarget = Pick<RecentlyOpenedProject, "name" | "path">;

export type ProjectFolderTeamGate = {
    project: ProjectFolderTarget;
    team: TeamProjectFacts;
};

export type OpenProjectFromFolderResult =
    | { status: "opened" }
    | { status: "cancelled" }
    | ({ status: "team-gate" } & ProjectFolderTeamGate)
    | { status: "error"; message: string };

/**
 * Pick a folder and open it, unless it is a team project this machine has signed out of.
 *
 * The recent list gate lives in the tab because the row is already remembered; a folder picked
 * by hand is not, so it is read and checked here before anything opens. When it is a disconnected
 * team project it is remembered first - the launcher's convert and delete actions, and the same
 * list row afterwards, work on remembered projects - and the caller shows the gate instead of
 * launching a workspace that cannot work.
 */
export async function openProjectFromFolder(): Promise<OpenProjectFromFolderResult> {
    const result = await getInterface().selectFolder();
    if (!result.success) {
        return { status: "error", message: result.error ?? "" };
    }
    const selectedPath = result.data.path;
    if (!selectedPath) {
        // User cancelled the folder picker.
        return { status: "cancelled" };
    }

    const repository = result.data.repository;
    if (repository?.remoteOrigin) {
        const team = await readTeamProject(repository);
        if (team && !team.connected) {
            const remembered = await getInterface().app.addRecentProject(repository.name, repository.path).catch(() => null);
            if (!remembered?.success) {
                return { status: "error", message: remembered?.error ?? "" };
            }
            return {
                status: "team-gate",
                project: { name: repository.name, path: repository.path },
                team,
            };
        }
    }

    const error = await launchProject({ projectPath: selectedPath });
    return error === null ? { status: "opened" } : { status: "error", message: error };
}

export type RelocateProjectResult =
    | { status: "relocated" }
    | { status: "cancelled" }
    | { status: "error"; message: string };

/**
 * Point a recent-list entry at where its project lives now, then open it.
 *
 * The picked folder is checked for a project config *before* the old entry is dropped: relocating
 * is the recovery path for a project that already went missing once, so the one thing it must not
 * do is trade a known path for a wrong one and leave the user with neither.
 *
 * Record the new path before removing the old one. Both happen before launching, which can retire
 * the launcher window; a launch failure leaves the validated path in the recent list.
 */
export async function relocateRecentProject(project: RecentlyOpenedProject): Promise<RelocateProjectResult> {
    const picked = await getInterface().selectFolder();
    if (!picked.success) {
        return { status: "error", message: picked.error || translate("launcher.projects.errorOpenFolder") };
    }
    if (!picked.data.path) {
        return { status: "cancelled" };
    }

    const newPath = picked.data.path;
    const listed = await getInterface().fs.list(newPath);
    if (!listed.success || !listed.data.ok) {
        return { status: "error", message: translate("launcher.projects.errorOpenFolder") };
    }
    if (!findProjectConfigFileName(listed.data.data)) {
        return { status: "error", message: translate("launcher.projects.missing.errorNotAProject") };
    }

    if (normalizeProjectPath(newPath) !== normalizeProjectPath(project.path)) {
        const added = await getInterface().app.addRecentProject(project.name, newPath);
        if (!added.success) {
            return { status: "error", message: added.error || translate("launcher.projects.errorOpenFolder") };
        }
        await getInterface().app.removeRecentProject(project.path);
    }
    const error = await launchProject({ projectPath: newPath });
    if (error !== null) {
        return { status: "error", message: error || translate("launcher.projects.errorOpenFolder") };
    }
    return { status: "relocated" };
}
