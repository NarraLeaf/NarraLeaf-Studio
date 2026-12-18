import { useEffect, useRef } from "react";
import { getInterface } from "@/lib/app/bridge";
import { isMacPlatform } from "@/lib/app/platform";
import { WorkspaceMenuAction } from "@shared/types/menu";
import { createProjectFromWizard, openProjectFromFolder, type ProjectFolderTeamGate } from "./projectActions";

/**
 * Handles the macOS File menu on the home screen.
 *
 * The launcher has no action registry, so unlike the workspace there is nothing to look the menu
 * action up in - the two entries it supports are dispatched directly. A failure goes to `onError`,
 * which shows it on the Projects tab: the menu has no place of its own to say it. A folder that
 * turns out to be a team project whose server this machine has signed out of goes to `onTeamGate`
 * instead, so the tab puts the same gate in front of the author as it does for a recent row.
 *
 * Must be used from a component that stays mounted for the launcher's lifetime; hanging it off
 * the Projects tab would silently stop working whenever the user switched tabs.
 */
export function useLauncherMenuActions(
    onError: (message: string) => void,
    onTeamGate: (gate: ProjectFolderTeamGate) => void,
): void {
    const handlersRef = useRef({ onError, onTeamGate });
    handlersRef.current = { onError, onTeamGate };
    useEffect(() => {
        if (!isMacPlatform()) return;

        const token = getInterface().workspace.onMenuAction((action) => {
            void (async () => {
                if (action === WorkspaceMenuAction.NewWorkspace) {
                    const error = await createProjectFromWizard();
                    if (error !== null) {
                        console.error(`[MenuAction] ${action} failed: ${error}`);
                        handlersRef.current.onError(error);
                    }
                    return;
                }

                if (action === WorkspaceMenuAction.OpenWorkspace) {
                    const result = await openProjectFromFolder();
                    if (result.status === "error") {
                        console.error(`[MenuAction] ${action} failed: ${result.message}`);
                        handlersRef.current.onError(result.message);
                    } else if (result.status === "team-gate") {
                        // The gate belongs to the Projects tab, which this menu lives above; the
                        // launcher passes this on and brings that tab into view.
                        handlersRef.current.onTeamGate({ project: result.project, team: result.team });
                    }
                }
            })();
        });

        return () => {
            token.cancel();
        };
    }, []);
}
