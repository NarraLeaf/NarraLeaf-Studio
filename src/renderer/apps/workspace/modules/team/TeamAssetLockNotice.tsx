import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock } from "lucide-react";

import { useTranslation } from "@/lib/i18n";
import { teamCall, useTeamCapability, useTeamConnection, useTeamTopics, type TeamOutcome } from "@/lib/team";
import { heldUntil, setHeldAssets } from "@/lib/workspace/services/teamDocs/teamHeldAssets";
import { TeamMethod, teamProjectLocksTopic, type TeamAssetLock } from "@shared/types/team";

import { useActiveEditorTab } from "../../hooks/useUIService";
import { editorSubjectOf } from "../lint/problemsScope";
import { useTeamProjectSurface } from "./TeamProjectContext";
import { assetLockState, heldByOthers, readAssetLocks } from "./teamAssetLock";
import { teamPersonName, useTeamProfiles } from "./teamProfiles";

const NO_TOPICS: readonly string[] = [];
const NO_LOCKS: readonly TeamAssetLock[] = [];

/**
 * Follows the project's asset locks: switches off what edits an asset a teammate has locked, and
 * says so in a line above the editors while that asset is the one open.
 *
 * Held by the author themself, the line says until when and offers to let go. Locks are taken in
 * the web console; Studio does not take them.
 */
export function TeamAssetLockNotice() {
    const { t } = useTranslation();
    const team = useTeamProjectSurface();
    const { tab } = useActiveEditorTab();
    const remoteOrigin = team.state.kind === "verified" ? team.remoteOrigin : null;
    const project = team.state.kind === "verified" ? team.state.project.id : null;
    const connection = useTeamConnection(remoteOrigin);
    const withLocks = useTeamCapability(connection, "locks");
    const me = connection.account?.username;
    const subject = tab === null ? null : editorSubjectOf(tab);
    const assetId = subject?.kind === "asset" ? subject.assetId : null;
    const following = withLocks && project !== null;

    const topics = useMemo(
        () => (following && project !== null ? [teamProjectLocksTopic(project)] : NO_TOPICS),
        [following, project],
    );
    const read = useCallback(async (): Promise<TeamOutcome<TeamAssetLock[]>> => {
        if (remoteOrigin === null || project === null) return { ok: true, value: [] };
        const answer = await teamCall(remoteOrigin, TeamMethod.assetsLocks, { project });
        return answer.ok ? { ok: true, value: readAssetLocks(answer.value) } : answer;
    }, [remoteOrigin, project]);
    const answered = useTeamTopics(following ? remoteOrigin : null, topics, read);
    const locks = following ? answered.value ?? NO_LOCKS : NO_LOCKS;

    const [now, setNow] = useState(() => Date.now());
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        setNow(Date.now());
        if (locks.length === 0) return;
        const timer = window.setInterval(() => setNow(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, [locks]);

    const holders = useMemo(() => locks.map(lock => lock.holder), [locks]);
    const profiles = useTeamProfiles(remoteOrigin, holders);
    useEffect(() => {
        setHeldAssets(heldByOthers(locks, me, now, holder => teamPersonName(profiles, holder)));
    }, [locks, me, now, profiles]);
    useEffect(() => () => setHeldAssets(new Map()), []);

    if (assetId === null || remoteOrigin === null || project === null) return null;
    const state = assetLockState(locks, assetId, me, now);
    if (state.kind === "free") return null;

    const release = async () => {
        setBusy(true);
        try {
            await teamCall(remoteOrigin, TeamMethod.assetsUnlock, { project, asset: assetId });
            answered.refresh();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div data-team-asset-lock={state.kind} className="flex items-center gap-2 border-b border-edge bg-surface px-3 py-1.5 text-xs">
            <Lock className={`h-3.5 w-3.5 shrink-0 ${state.kind === "theirs" ? "text-warning" : "text-fg-subtle"}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-fg-muted">
                {state.kind === "theirs"
                    ? t("workspace.shell.team.assetLock.theirs", { name: teamPersonName(profiles, state.lock.holder), until: heldUntil(state.lock.expiresAt) })
                    : t("workspace.shell.team.assetLock.mine", { until: heldUntil(state.lock.expiresAt) })}
                {state.lock.note === undefined ? null : <span className="ml-2 text-fg-subtle">{state.lock.note}</span>}
            </span>
            {state.kind === "mine" ? (
                <button
                    type="button"
                    disabled={busy}
                    className="shrink-0 rounded-md px-2 py-0.5 text-fg-muted hover:bg-fill hover:text-fg disabled:opacity-50"
                    onClick={() => void release()}
                >
                    {t("workspace.shell.team.assetLock.release")}
                </button>
            ) : null}
        </div>
    );
}
