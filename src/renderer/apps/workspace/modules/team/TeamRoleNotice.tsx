import { useState } from "react";
import { Lock, X } from "lucide-react";

import { useTranslation } from "@/lib/i18n";
import { useTeamAreaLimit } from "@/lib/workspace/services/teamDocs/teamAreaLimit";

import { useTeamProjectSurface } from "./TeamProjectContext";

const DISMISSED_KEY = "nl.team.roleNotice.dismissed";

function readDismissed(): string | null {
    try {
        return globalThis.localStorage?.getItem(DISMISSED_KEY) ?? null;
    } catch {
        return null;
    }
}

/**
 * What this account may change here, before anything is tried: nothing for a reviewer or a viewer,
 * and some parts for an editor the owners keep to some.
 *
 * A row of the window rather than a card over it: it stands for the whole time the project is open,
 * and a card did so on top of the editor tabs. Closed, it stays closed for this project until what
 * it says changes.
 */
export function TeamRoleNotice() {
    const { t } = useTranslation();
    const team = useTeamProjectSurface();
    const areas = useTeamAreaLimit();
    const [dismissed, setDismissed] = useState(readDismissed);
    if (team.state.kind !== "verified") return null;
    const role = team.state.project.role;
    const readOnly = role === "reviewer" || role === "viewer";
    if (!readOnly && areas === null) return null;
    const key = `${team.state.project.id}|${readOnly ? role : (areas ?? []).join()}`;
    if (dismissed === key) return null;
    const dismiss = () => {
        setDismissed(key);
        try {
            globalThis.localStorage?.setItem(DISMISSED_KEY, key);
        } catch {
            // Closed for this window all the same.
        }
    };
    return (
        <div data-team-role-notice={role ?? "editor"} className="flex items-center gap-2 border-b border-edge bg-surface px-3 py-1.5 text-xs">
            <Lock className="h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden />
            <span className="flex-1 text-fg-muted">
                {readOnly
                    ? t(role === "reviewer" ? "workspace.shell.team.roleNotice.reviewer" : "workspace.shell.team.roleNotice.viewer")
                    : t("workspace.shell.team.roleNotice.areas", {
                        areas: (areas ?? []).map(area => t(`workspace.shell.team.docs.areaNames.${area}`)).join(t("workspace.shell.team.docs.areaSeparator")),
                    })}
            </span>
            <button
                type="button"
                className="shrink-0 rounded-md p-1 text-fg-subtle hover:bg-fill hover:text-fg"
                aria-label={t("workspace.shell.team.roleNotice.dismiss")}
                data-tip={t("workspace.shell.team.roleNotice.dismiss")}
                onClick={dismiss}
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}
