import { useMemo, useState, type ReactNode } from "react";

import { Button } from "@/lib/components/elements/Button";
import type { ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { FieldLabel } from "@/lib/components/elements/FieldLabel";
import { Modal } from "@/lib/components/elements/Modal";
import { Select } from "@/lib/components/elements/Select";
import { useTranslation } from "@/lib/i18n";
import { teamCall, useTeamCapability } from "@/lib/team";
import { Services } from "@/lib/workspace/services/services";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import { TeamMethod } from "@shared/types/team";

import { useWorkspace } from "../../context";
import { useMembers, usePendingRequest, useRequestProject } from "./TeamRequests";

type Kind = "translation" | "voice";
type Language = { code: string; displayName: string };

/**
 * Giving one language of a story to somebody to translate or voice, from the language itself: a row
 * of its menu in the localization and voice panels, and the dialog that row opens. The language is
 * the one whose menu it is, so it is always one the project has.
 *
 * It becomes a to-do on the project's board. No row where the project is on no server that keeps
 * to-dos, or this account may not make them.
 */
export function useLanguageAssignment(kind: Kind): { menuItems(language: Language): ContextMenuDef; dialog: ReactNode } {
    const { t } = useTranslation();
    const { connection, projectId, role } = useRequestProject();
    const offered = useTeamCapability(connection, "todos") && projectId !== null && role !== "viewer";
    const [language, setLanguage] = useState<Language | null>(null);
    return {
        menuItems: target => (offered
            ? [{ id: "assign-language", label: t("workspace.shell.team.requests.assignLanguage"), onClick: () => setLanguage(target) }]
            : []),
        dialog: language === null ? null : <LanguageAssignmentDialog kind={kind} language={language} onClose={() => setLanguage(null)} />,
    };
}

export function LanguageAssignmentDialog({ kind, language, onClose }: { kind: Kind; language: Language; onClose: () => void }) {
    const { t } = useTranslation();
    const { connection, projectId, remoteOrigin } = useRequestProject();
    const ready = connection.state === "ready";
    const members = useMembers(remoteOrigin, projectId, ready);
    const { context } = useWorkspace();
    const stories = useMemo(() => {
        try {
            return context?.services.get<StoryService>(Services.Story).listStories() ?? [];
        } catch {
            return [];
        }
    }, [context]);
    const [chosenStory, setStory] = useState("");
    const [assignee, setAssignee] = useState("");
    const [outcome, setOutcome] = useState<"sent" | "failed" | null>(null);
    const { pending, run } = usePendingRequest();
    const story = chosenStory || stories[0]?.id || "";
    const canSend = ready && remoteOrigin !== null && projectId !== null
        && stories.some(entry => entry.id === story)
        && (assignee === "" || members.some(member => member.username === assignee));

    const send = () => run(async () => {
        if (!canSend) return;
        setOutcome(null);
        const name = stories.find(entry => entry.id === story)?.name ?? "";
        const answer = await teamCall(remoteOrigin, TeamMethod.todosCreate, {
            project: projectId,
            title: t(kind === "translation" ? "workspace.shell.team.requests.translateTitle" : "workspace.shell.team.requests.voiceTitle", {
                story: name,
                locale: language.displayName,
            }),
            kind,
            locale: language.code,
            visibility: "project",
            anchor: { document: `story:${story}`, element: "*" },
            ...(assignee ? { assignee } : {}),
        });
        setOutcome(answer.ok ? "sent" : "failed");
    });

    return (
        <Modal
            isOpen
            onClose={onClose}
            size="sm"
            title={t(kind === "translation" ? "workspace.shell.team.requests.assignTranslation" : "workspace.shell.team.requests.assignVoice", { language: language.displayName })}
            footer={(
                <>
                    <Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>
                    <Button variant="primary" disabled={!canSend || pending || outcome === "sent"} onClick={() => void send()}>
                        {t("workspace.shell.team.requests.assign")}
                    </Button>
                </>
            )}
        >
            <div data-team-request="language" className="flex flex-col gap-3">
                <div>
                    <FieldLabel as="div">{t("workspace.shell.team.requests.story")}</FieldLabel>
                    <Select
                        id="team-assign-story"
                        fullWidth
                        portalMenu
                        disabled={pending}
                        value={story}
                        options={stories.map(entry => ({ value: entry.id, label: entry.name }))}
                        onChange={value => { setStory(String(value)); setOutcome(null); }}
                    />
                </div>
                <div>
                    <FieldLabel as="div">{t("workspace.shell.team.requests.assignee")}</FieldLabel>
                    <Select
                        id="team-assign-member"
                        fullWidth
                        portalMenu
                        disabled={pending}
                        value={assignee}
                        options={[
                            { value: "", label: t("workspace.shell.team.requests.nobodyYet") },
                            ...members.map(member => ({ value: member.username, label: member.displayName || member.username })),
                        ]}
                        onChange={value => { setAssignee(String(value)); setOutcome(null); }}
                    />
                </div>
                {outcome === "sent" && <p role="status" className="text-xs text-success">{t("workspace.shell.team.requests.sent")}</p>}
                {outcome === "failed" && <p role="alert" className="text-xs text-danger">{t("workspace.shell.team.requests.failed")}</p>}
            </div>
        </Modal>
    );
}
