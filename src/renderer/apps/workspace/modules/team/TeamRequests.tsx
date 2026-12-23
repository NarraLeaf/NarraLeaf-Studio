import { useEffect, useRef, useState } from "react";

import { Button } from "@/lib/components/elements/Button";
import { Input } from "@/lib/components/elements/Input";
import { Select } from "@/lib/components/elements/Select";
import { useTranslation } from "@/lib/i18n";
import { teamCall, useTeamCapability, useTeamConnection } from "@/lib/team";
import { TeamMethod } from "@shared/types/team";

import { useTeamProjectSurface } from "./TeamProjectContext";

/**
 * Asking things of other people on the project, from Studio. Each is one to-do on the Team server's
 * board: a file for one story row (here), a language to translate or voice (`TeamLanguageAssign`).
 */

type Member = { username: string; displayName: string };

export function useRequestProject() {
    const team = useTeamProjectSurface();
    const connection = useTeamConnection(team.remoteOrigin);
    const projectId = team.state.kind === "verified" ? team.state.project.id : null;
    const role = team.state.kind === "verified" ? team.state.project.role : undefined;
    return { team, connection, projectId, role, remoteOrigin: team.remoteOrigin, me: connection.account?.username };
}

export function useMembers(remoteOrigin: string | null, projectId: string | null, ready: boolean): Member[] {
    const [members, setMembers] = useState<Member[]>([]);
    useEffect(() => {
        setMembers([]);
        if (remoteOrigin === null || projectId === null || !ready) return;
        let alive = true;
        void teamCall(remoteOrigin, TeamMethod.projectsMembersList, { project: projectId }).then(answer => {
            const list = answer.ok ? (answer.value as { members?: unknown }).members : undefined;
            if (alive && Array.isArray(list)) setMembers(list as Member[]);
        });
        return () => { alive = false; };
    }, [remoteOrigin, projectId, ready]);
    return members;
}

export function usePendingRequest() {
    const [pending, setPending] = useState(false);
    const inFlight = useRef(false);
    const run = async (action: () => Promise<void>) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setPending(true);
        try {
            await action();
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    };
    return { pending, run };
}

function Sent({ text }: { text: string | null }) {
    return text === null ? null : <p className="text-2xs text-fg-subtle">{text}</p>;
}

/**
 * Ask for a file for one row - "a crying variant of Ada's sprite" - as an asset to-do anchored to
 * it, for whoever makes art to pick up from the board.
 */
export function RowAssetRequest(props: { storyId: string; sceneId: string; blockId: string; excerpt?: string }) {
    const { t } = useTranslation();
    const { connection, projectId, remoteOrigin, role } = useRequestProject();
    const offered = useTeamCapability(connection, "todos");
    const [open, setOpen] = useState(false);
    const members = useMembers(remoteOrigin, open ? projectId : null, connection.state === "ready");
    const [title, setTitle] = useState("");
    const [assignee, setAssignee] = useState("");
    const [said, setSaid] = useState<string | null>(null);
    const { pending, run } = usePendingRequest();
    if (projectId === null || remoteOrigin === null || !offered || role === "viewer") return null;
    const canSend = connection.state === "ready" && title.trim() !== ""
        && (assignee === "" || members.some(member => member.username === assignee));

    const send = async () => {
        if (!canSend) return;
        await run(async () => {
            const answer = await teamCall(remoteOrigin, TeamMethod.todosCreate, {
                project: projectId,
                title: title.trim(),
                kind: "asset",
                visibility: "project",
                anchor: { document: `story:${props.storyId}`, element: `${props.sceneId}/${props.blockId}` },
                ...(assignee ? { assignee } : {}),
            });
            setSaid(answer.ok ? t("workspace.shell.team.requests.sent") : t("workspace.shell.team.requests.failed"));
            if (answer.ok) {
                setTitle("");
                setOpen(false);
            }
        });
    };

    if (!open) {
        return (
            <div className="mt-1.5 flex items-center justify-between">
                <button type="button" data-row-asset-request="" className="text-2xs text-fg-muted hover:text-fg" onClick={() => setOpen(true)}>
                    + {t("workspace.shell.team.requests.askAsset")}
                </button>
                <Sent text={said} />
            </div>
        );
    }
    return (
        <div className="mt-1.5 flex flex-col gap-1.5 border-t border-edge-subtle pt-1.5">
            <Input
                size="sm"
                fullWidth
                autoFocus
                value={title}
                disabled={pending}
                placeholder={t("workspace.shell.team.requests.assetPlaceholder")}
                onChange={event => setTitle(event.target.value)}
            />
            <div className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                    <Select
                        size="sm"
                        fullWidth
                        value={assignee}
                        disabled={pending}
                        options={[
                            { value: "", label: t("workspace.shell.team.requests.nobodyYet") },
                            ...members.map(member => ({ value: member.username, label: member.displayName || member.username })),
                        ]}
                        onChange={value => setAssignee(String(value))}
                    />
                </div>
                <Button size="sm" variant="primary" disabled={!canSend || pending} onClick={() => void send()}>
                    {t("workspace.shell.team.requests.sendAsset")}
                </Button>
            </div>
            <Sent text={said} />
        </div>
    );
}
