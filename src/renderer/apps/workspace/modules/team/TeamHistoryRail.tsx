import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { Button } from "@/lib/components/elements/Button";
import { Input } from "@/lib/components/elements/Input";
import { Modal } from "@/lib/components/elements/Modal";
import { DocumentChangeList } from "@/lib/vcs/DocumentChangeList";
import { documentNameOf, documentNameSourcesFor, numberRepeatedNames, renderDocumentName, type DocumentName, type DocumentNameContext } from "@/lib/vcs/documentName";
import { containsGeneratedIdentifier, elideGeneratedIdentifiers, readableStoragePath, revisionAuthorLabel } from "@/lib/vcs/identifierDisplay";
import { useDocumentNames } from "@/lib/vcs/nameSources";
import { listProjectHistory } from "@/lib/team/teamCall";
import { useTeamConnection, useTeamTopics } from "@/lib/team/useTeam";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import type { TeamDocumentsService, TeamReconnectOutcome, TeamVersionComparison } from "@/lib/workspace/services/teamDocs/TeamDocumentsService";
import type { TeamDocConflict, TeamDocView } from "@/lib/workspace/services/teamDocs/teamDocSync";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import type { TranslationKey, Translator } from "@shared/i18n";
import { liveDocumentPath } from "@shared/live/sharedDocuments";
import { teamProjectDocTopic } from "@shared/types/team";
import type { VcsServerRevision } from "@shared/types/vcs";
import { serverDisplayName } from "@/lib/vcs/servers";
import { useWorkspace } from "../../context";
import type { VersionSurface } from "../../hooks/useVersionSurface";
import { VERSION_RAIL_COLLAPSED_WIDTH, VERSION_RAIL_EXPANDED_WIDTH } from "../../components/layout/versionRailModel";
import { conflictIds, useConflictAuthors } from "./teamConflictTheirs";
import { teamPersonName, useTeamProfiles } from "./teamProfiles";
import { teamVersionLabel } from "./teamVersionLabel";

/** What a screen needs to know about a team project followed through its server. */
export type TeamDocumentsSurface = {
    /** Null for a project that is not followed this way: the old version rail applies. */
    view: TeamDocView | null;
    target: { remoteOrigin: string; project: string } | null;
    service: TeamDocumentsService | null;
    /** The saved version on screen, or null for the present. */
    previewing: string | null;
    /** Set while the project is a personal copy of a team project: where it came from. */
    detached: { remote: string; project: string } | null;
};

export function useTeamDocuments(): TeamDocumentsSurface {
    const { context, isInitialized } = useWorkspace();
    const service = useMemo(
        () => (context && isInitialized ? context.services.get<TeamDocumentsService>(Services.TeamDocuments) : null),
        [context, isInitialized],
    );
    const [state, setState] = useState<Omit<TeamDocumentsSurface, "service">>({ view: null, target: null, previewing: null, detached: null });
    useEffect(() => {
        if (!service) {
            setState({ view: null, target: null, previewing: null, detached: null });
            return;
        }
        const read = () => setState({
            view: service.getView(),
            target: service.getTarget(),
            previewing: service.getPreviewing(),
            detached: service.getDetached(),
        });
        // Read on the way in as well as on every change: following may have begun before mounting.
        read();
        return service.onChanged(read);
    }, [service]);
    return { ...state, service };
}

const PAGE = 50;
const COLLAPSED_KEY = "nl.team.history.collapsed";

/** What the rail last did, said where it was asked for. */
type Said = { tone: "done" | "plain" | "failed"; text: string };

/**
 * Whether the history is folded: it is until the author opens it, and as they left it after that.
 * It is a column of the window, and most of a day in a team project is not spent looking back.
 */
export function readTeamHistoryCollapsed(): boolean {
    try {
        return globalThis.localStorage?.getItem(COLLAPSED_KEY) !== "0";
    } catch {
        return true;
    }
}

export function keepTeamHistoryCollapsed(collapsed: boolean): void {
    try {
        globalThis.localStorage?.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
        // A preference that cannot be kept is still honoured for this window.
    }
}

/**
 * How wide the team history is, for the dock layout's account (`DockEnv.versionRailWidth`).
 *
 * **Folded is no column at all.** The narrow strip it used to fold to held a chevron and a status
 * dot, and it pushed the activity bar over all day for that: the history now opens from the
 * account menu in the title bar, and where the project stands is said by the status bar's Team cell
 * and the reconnect bar. The one exception is a saved version on screen - project data is frozen
 * then, and the strip stays as the way back to the present, the way the version rail keeps its
 * strip while frozen.
 */
export function teamHistoryWidth(collapsed: boolean, previewing: boolean): number {
    if (!collapsed) return VERSION_RAIL_EXPANDED_WIDTH;
    return previewing ? VERSION_RAIL_COLLAPSED_WIDTH : 0;
}

/**
 * The history of a team project: the versions its Team server saved, newest first.
 *
 * Takes the version rail's place for a project whose documents the server holds. There is nothing
 * to commit, push or pull - everyone's edits are already on the server - so this is the list of saved
 * versions, a way to save one by hand with a name, to look at one, to see what changed since, and to
 * put one back. Where the project stands (live, catching up, offline) and any offline edits the
 * server would not take are shown at the top. Folded, it takes no room at all; it opens from the account menu in the title bar.
 */
export function TeamHistoryRail({
    surface,
    collapsed,
    onCollapsedChange,
}: {
    surface: TeamDocumentsSurface;
    /** Owned by the layout, whose dock account includes this rail's width. */
    collapsed: boolean;
    onCollapsedChange: (collapsed: boolean) => void;
}) {
    const { t } = useTranslation();
    const { context } = useWorkspace();
    const { view, target, service, previewing } = surface;
    const [label, setLabel] = useState("");
    const [said, setSaid] = useState<Said | null>(null);
    /** The version whose view, comparison or restore did not come off, and what is said about it. */
    const [rowFailed, setRowFailed] = useState<{ revision: string; text: string } | null>(null);
    const [refused, setRefused] = useState<TeamDocConflict | null>(null);
    const [busy, setBusy] = useState(false);
    const [older, setOlder] = useState<VcsServerRevision[]>([]);
    const [more, setMore] = useState(false);
    const [comparison, setComparison] = useState<{ revision: VcsServerRevision; rows: TeamVersionComparison[] } | null>(null);
    const historyGeneration = useRef(0);

    const read = useCallback(
        () => listProjectHistory(target?.remoteOrigin ?? "", target?.project ?? "", { limit: PAGE }),
        [target],
    );
    const history = useTeamTopics(
        target?.remoteOrigin ?? null,
        target === null ? [] : [teamProjectDocTopic(target.project)],
        read,
    );
    const connection = useTeamConnection(target?.remoteOrigin ?? null);
    const conflictPaths = useMemo(
        () => (view?.conflicts ?? []).map(conflictPath),
        [view?.conflicts],
    );
    const comparisonPaths = useMemo(() => comparison?.rows.map(row => row.path) ?? [], [comparison]);
    const nameSources = useMemo(() => documentNameSourcesFor([...conflictPaths, ...comparisonPaths]), [conflictPaths, comparisonPaths]);
    const names = useDocumentNames(target && view && nameSources.size > 0 ? { before: null, after: { at: "working-tree" } } : null, {
        sources: nameSources,
        refreshKey: view?.seq,
    });
    const conflictNames = useMemo(() => {
        const storyTitles = new Map(names.storyTitles);
        for (const conflict of view?.conflicts ?? []) {
            if (conflict.kind !== "story" || storyTitles.has(conflict.storyId)) continue;
            const name = conflict.mine?.name ?? (conflict.op.op === "create-story" ? conflict.op.entry.name : undefined);
            if (name?.trim()) storyTitles.set(conflict.storyId, name);
        }
        return visibleDocumentNames(conflictPaths, { ...names, storyTitles }, t);
    }, [conflictPaths, names, t, view?.conflicts]);
    const comparisonNames = useMemo(() => visibleDocumentNames(comparisonPaths, names, t), [comparisonPaths, names, t]);
    useEffect(() => {
        // A new first page (a version was saved) starts the older pages again.
        historyGeneration.current += 1;
        setOlder([]);
        setMore(history.value?.more ?? false);
    }, [history.value, target?.remoteOrigin, target?.project]);

    const conflicts = view?.conflicts ?? NO_CONFLICTS;
    const authors = useConflictAuthors(collapsed ? null : target, conflicts, view?.seq ?? 0, connection.account?.username);
    const people = useMemo(() => [...new Set(authors.filter((name): name is string => name !== null))], [authors]);
    const profiles = useTeamProfiles(target?.remoteOrigin ?? null, people);

    if (view === null || target === null || service === null) {
        return null;
    }

    const toggle = () => {
        const next = !collapsed;
        keepTeamHistoryCollapsed(next);
        onCollapsedChange(next);
    };

    const run = async (act: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await act();
        } finally {
            setBusy(false);
        }
    };

    const revisions = [...(history.value?.revisions ?? []), ...older];
    const loadMore = () => run(async () => {
        const last = revisions.at(-1);
        if (last === undefined) return;
        const generation = historyGeneration.current;
        const page = await listProjectHistory(target.remoteOrigin, target.project, { limit: PAGE, before: last.id });
        if (generation === historyGeneration.current && page.ok) {
            setOlder(current => [...current, ...(page.value.revisions ?? [])]);
            setMore(page.value.more);
        }
    });

    const save = () => run(async () => {
        const trimmed = label.trim();
        setSaid(null);
        const saved = await service.saveVersion(trimmed === "" ? undefined : trimmed).catch(() => null);
        if (saved === null || !saved.ok) {
            setSaid({ tone: "failed", text: t("workspace.shell.statusBar.saveFailed") });
            return;
        }
        history.refresh();
        // Nothing changed since the last version means no new one, and the name typed for it went
        // nowhere: it stays in the field, and the reason is said.
        if (saved.value.revision === undefined) {
            setSaid({ tone: "plain", text: t("workspace.shell.team.docs.nothingToSave") });
            return;
        }
        setLabel("");
        setSaid({
            tone: "done",
            text: trimmed === ""
                ? t("workspace.shell.team.docs.saved")
                : t("workspace.shell.team.docs.savedNamed", { name: trimmed }),
        });
    });

    /** Do something with one version, and say so on its row when it does not come off. */
    const onVersion = (revision: VcsServerRevision, failed: string, act: () => Promise<boolean>) => run(async () => {
        setRowFailed(null);
        // About whatever was done before this.
        setSaid(null);
        const done = await act().catch(error => {
            console.warn("[TeamHistory] a version could not be used", error);
            return false;
        });
        if (!done) setRowFailed({ revision: revision.id, text: failed });
    });

    const restore = (revision: VcsServerRevision, label: string) => onVersion(revision, t("workspace.shell.team.docs.restoreFailed"), async () => {
        const ui = context?.services.get<UIService>(Services.UI);
        const confirmed = ui === undefined
            ? false
            : await ui.showDestructiveConfirm(t("workspace.shell.team.docs.restoreConfirm"), label, t("workspace.shell.team.docs.restore"));
        if (!confirmed) return true;
        const restored = await service.restoreVersion(revision.id);
        history.refresh();
        if (restored.ok) setSaid({ tone: "done", text: t("workspace.shell.team.docs.restored", { name: label }) });
        return restored.ok;
    });

    const preview = (revision: VcsServerRevision, label: string) =>
        onVersion(revision, t("workspace.shell.team.docs.versionUnreadable"), () => service.previewVersion(revision.id, label));
    const compare = (revision: VcsServerRevision) => onVersion(revision, t("workspace.shell.team.docs.versionUnreadable"), async () => {
        const rows = await service.compareWithCurrent(revision.id);
        if (rows !== null) setComparison({ revision, rows });
        return rows !== null;
    });

    const useMine = (conflict: TeamDocConflict, index: number) => run(async () => {
        setRefused(null);
        const taken = await service.overrideConflict(index).catch(() => false);
        if (!taken) setRefused(conflict);
    });
    const keepTheirs = () => run(async () => {
        // What the author wrote offline is only in these cards; dismissing them is dropping it.
        const confirmed = await context?.services.get<UIService>(Services.UI).showDestructiveConfirm(
            t("workspace.shell.team.docs.keepTheirsConfirm"),
            t("workspace.shell.team.docs.keepTheirsDetail"),
            t("workspace.shell.team.docs.keepTheirs"),
        );
        if (confirmed) service.dismissConflicts();
    });

    const stateLine = view.state === "online"
        ? t("workspace.shell.team.docs.online")
        : view.state === "offline"
            ? t("workspace.shell.team.docs.offline")
            : t("workspace.shell.team.docs.syncing");
    const online = view.state === "online";
    const account = connection.remoteOrigin === target.remoteOrigin && connection.account
        ? { userId: connection.account.id, identity: connection.account.displayName.trim() || connection.account.username }
        : null;
    const summaries = view.conflicts.map((conflict, index) => conflictSummary(conflict, conflictNames.get(conflictPaths[index]!)!, context, t));
    const mineOf = (summary: ConflictSummary) => (summary.text === null ? summary.location : summary.text);
    const summaryCounts = new Map<string, number>();
    for (const summary of summaries) summaryCounts.set(mineOf(summary), (summaryCounts.get(mineOf(summary)) ?? 0) + 1);
    const summaryOrdinals = new Map<string, number>();

    if (collapsed) {
        // Folded with nothing to come back from draws nothing; see `teamHistoryWidth`.
        if (previewing === null) {
            return null;
        }
        return (
            <aside
                data-workspace-team-history="collapsed"
                data-help-topic="teamProject"
                className="shrink-0 flex flex-col items-center border-r border-edge bg-surface py-2 gap-2"
                style={{ width: teamHistoryWidth(true, true) }}
            >
                <button type="button" className="text-xs text-fg-muted hover:text-fg" aria-label={t("workspace.shell.team.docs.history")} onClick={toggle}>
                    {"›"}
                </button>
                <span
                    className={online ? "w-2 h-2 rounded-full bg-success" : "w-2 h-2 rounded-full bg-fg-muted"}
                    aria-label={stateLine}
                    data-team-docs-state={view.state}
                />
            </aside>
        );
    }

    return (
        <aside
            data-workspace-team-history
            data-help-topic="teamProject"
            className="shrink-0 flex flex-col border-r border-edge bg-surface overflow-hidden"
            style={{ width: teamHistoryWidth(false, previewing !== null) }}
        >
            <header className="px-3 py-2 border-b border-edge flex items-start gap-2">
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-fg">{t("workspace.shell.team.docs.history")}</div>
                    <div className={online ? "text-xs text-success" : "text-xs text-fg-muted"} data-team-docs-state={view.state}>
                        {stateLine}
                    </div>
                    {!view.mayEdit && <div className="text-xs text-fg-muted">{t("workspace.shell.team.docs.readOnly")}</div>}
                </div>
                <button type="button" className="text-xs text-fg-muted hover:text-fg" aria-label={t("workspace.shell.team.docs.close")} onClick={toggle}>
                    {"‹"}
                </button>
            </header>

            {previewing !== null && (
                <section className="px-3 py-2 border-b border-edge bg-primary/10" data-team-docs-previewing>
                    <div className="text-xs text-fg mb-1">{t("workspace.shell.team.docs.previewing")}</div>
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => void run(() => service.endPreview())}>
                        {t("workspace.shell.team.docs.backToPresent")}
                    </Button>
                </section>
            )}

            {view.conflicts.length > 0 && (
                <section className="px-3 py-2 border-b border-edge bg-warning/10" data-team-docs-conflicts>
                    <div className="text-xs font-medium text-fg">{t("workspace.shell.team.docs.conflictsTitle")}</div>
                    <div className="text-xs text-fg-muted mb-1">{t("workspace.shell.team.docs.conflictsHint")}</div>
                    <ul className="max-h-72 overflow-auto text-xs space-y-2">
                        {view.conflicts.map((conflict, index) => {
                            const summary = summaries[index]!;
                            const mine = mineOf(summary);
                            const ordinal = (summaryOrdinals.get(mine) ?? 0) + 1;
                            summaryOrdinals.set(mine, ordinal);
                            const label = (summaryCounts.get(mine) ?? 0) > 1
                                ? t("documentDiff.name.numbered", { name: mine, index: String(ordinal) })
                                : mine;
                            const author = authors[index] ?? null;
                            const theirs = conflictTheirs(conflict, context, t);
                            return (
                                <li key={index} className="rounded-md border border-edge bg-surface px-2 py-1.5">
                                    <div id={`team-conflict-${index}`}>
                                        {summary.text !== null && <div className="text-2xs text-fg-subtle break-words">{summary.location}</div>}
                                        {summary.text !== null && <div className="mt-1 text-2xs text-fg-subtle">{t("workspace.shell.team.docs.conflictMine")}</div>}
                                        <div className="text-fg whitespace-pre-wrap break-words">{label}</div>
                                    </div>
                                    {(theirs !== null || author !== null) && (
                                        <div data-team-conflict-theirs="" className="mt-1">
                                            <div className="text-2xs text-fg-subtle">
                                                {author === null
                                                    ? t("workspace.shell.team.docs.conflictTheirs")
                                                    : t("workspace.shell.team.docs.conflictTheirsBy", { name: teamPersonName(profiles, author) })}
                                            </div>
                                            {theirs !== null && <div className="text-fg whitespace-pre-wrap break-words">{theirs}</div>}
                                        </div>
                                    )}
                                    {refused === conflict && (
                                        <p role="alert" className="mt-1 text-danger">{t("workspace.shell.team.docs.refused")}</p>
                                    )}
                                    <div className="mt-1 flex justify-end">
                                        <Button size="sm" variant="secondary" aria-describedby={`team-conflict-${index}`} disabled={busy || !online} onClick={() => void useMine(conflict, index)}>
                                            {t("workspace.shell.team.docs.override")}
                                        </Button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    <Button size="sm" variant="ghost" className="mt-1" disabled={busy} onClick={() => void keepTheirs()}>
                        {t("workspace.shell.team.docs.keepTheirs")}
                    </Button>
                </section>
            )}

            {view.mayEdit && previewing === null && (
                <section className="px-3 py-2 border-b border-edge flex flex-col gap-2">
                    <div className="text-xs text-fg-muted">{t("workspace.shell.team.docs.historyHint")}</div>
                    <Input
                        size="sm"
                        fullWidth
                        value={label}
                        placeholder={t("workspace.shell.team.docs.versionLabel")}
                        onChange={event => { setLabel(event.target.value); setSaid(null); }}
                        disabled={busy || !online}
                    />
                    <Button size="sm" variant="primary" disabled={busy || !online} onClick={() => void save()}>
                        {t("workspace.shell.team.docs.saveVersion")}
                    </Button>
                    {said !== null && (
                        <p
                            role={said.tone === "failed" ? "alert" : "status"}
                            className={said.tone === "failed" ? "text-xs text-danger" : said.tone === "done" ? "text-xs text-success" : "text-xs text-fg-muted"}
                        >
                            {said.text}
                        </p>
                    )}
                </section>
            )}

            {/* No "convert to personal project" here: a team project's server is changed from
                outside it, in the launcher, which leaves the project in the same detached state. */}

            <ol className="flex-1 overflow-auto">
                {history.value?.revisions !== undefined && revisions.length === 0 && (
                    <li className="px-3 py-4 text-xs text-fg-muted">{t("workspace.shell.team.docs.noVersions")}</li>
                )}
                {revisions.map(revision => {
                    const label = teamVersionLabel(revision.message, t);
                    const time = revision.at === undefined ? "" : new Date(revision.at).toLocaleString();
                    /** The name where there is no list around it to tell two of the same apart. */
                    const alone = time === "" ? label : `${label} · ${time}`;
                    const rawAuthor = revisionAuthorLabel(revision.by, account);
                    const author = rawAuthor !== null && !containsGeneratedIdentifier(rawAuthor) ? rawAuthor : null;
                    const onScreen = previewing === revision.id;
                    return (
                        <li key={revision.id} className={onScreen ? "px-3 py-2 border-b border-edge bg-primary/10" : "px-3 py-2 border-b border-edge"} data-team-version={revision.id}>
                            <div className="text-sm text-fg truncate">{label}</div>
                            <div className="text-xs text-fg-muted flex flex-wrap items-center gap-x-2">
                                <span>{time}</span>
                                {author !== null && <span>{t("workspace.shell.team.docs.savedBy", { name: author })}</span>}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                                <Button size="sm" variant="ghost" disabled={busy || !online || onScreen} onClick={() => void preview(revision, alone)}>
                                    {t("workspace.shell.team.docs.preview")}
                                </Button>
                                <Button size="sm" variant="ghost" disabled={busy || !online} onClick={() => void compare(revision)}>
                                    {t("workspace.shell.team.docs.compare")}
                                </Button>
                                {view.mayEdit && (
                                    <Button size="sm" variant="ghost" disabled={busy || !online || previewing !== null} onClick={() => void restore(revision, alone)}>
                                        {t("workspace.shell.team.docs.restore")}
                                    </Button>
                                )}
                            </div>
                            {rowFailed?.revision === revision.id && (
                                <p role="alert" className="mt-1 text-xs text-danger">{rowFailed.text}</p>
                            )}
                        </li>
                    );
                })}
                {more && (
                    <li className="px-3 py-2">
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void loadMore()}>
                            {t("workspace.shell.team.docs.loadMore")}
                        </Button>
                    </li>
                )}
            </ol>

            <Modal
                isOpen={comparison !== null}
                onClose={() => setComparison(null)}
                title={t("workspace.shell.team.docs.comparing")}
                size="lg"
            >
                {comparison !== null && comparison.rows.length === 0 && (
                    <div className="text-sm text-fg-muted">{t("workspace.shell.team.docs.noDifferences")}</div>
                )}
                {comparison?.rows.map(row => (
                    <section key={row.path} className="mb-4" data-team-compare={row.path}>
                        <div className="text-xs text-fg-muted mb-1">{comparisonNames.get(row.path)}</div>
                        {row.kind === "added" && <div className="text-sm">{t("workspace.shell.team.docs.documentAdded")}</div>}
                        {row.kind === "removed" && <div className="text-sm">{t("workspace.shell.team.docs.documentRemoved")}</div>}
                        {row.kind === "changed" && row.diff !== undefined && <DocumentChangeList diff={row.diff} limit={60} />}
                    </section>
                ))}
            </Modal>
        </aside>
    );
}

const NO_CONFLICTS: TeamDocConflict[] = [];

function conflictPath(conflict: TeamDocConflict): string {
    return conflict.kind === "file" ? conflict.path : liveDocumentPath({ doc: "story", storyId: conflict.storyId });
}

function visibleDocumentNames(paths: readonly string[], names: DocumentNameContext, t: Translator["t"]): Map<string, string> {
    const unique = [...new Set(paths)];
    const resolved = unique.map(path => {
        const name = documentNameOf(path, names);
        return name.source === "file" && readableStoragePath(name.path) === null
            ? { source: "unnamed", key: "workspace.shell.team.docs.conflictItem" } as DocumentName
            : name;
    });
    const numbered = numberRepeatedNames(resolved);
    return new Map(unique.map((path, index) => [path, elideGeneratedIdentifiers(renderDocumentName(numbered[index]!, t))]));
}

/** The text a story row carries, when the operation has a text segment. */
function payloadText(payload: unknown): string | null {
    if (typeof payload !== "object" || payload === null) return null;
    const fields = payload as Record<string, unknown>;
    const segment = fields["text"] ?? fields["prompt"];
    if (typeof segment !== "object" || segment === null) return null;
    const value = (segment as { value?: unknown }).value;
    return typeof value === "string" && value.trim() ? value : null;
}

/** What the project holds now where a conflicted row edit was made, or null where there is no text to show. */
function conflictTheirs(conflict: TeamDocConflict, context: WorkspaceContext | null, t: Translator["t"]): string | null {
    if (conflict.kind === "file") return null;
    const ids = new Set(conflictIds(conflict));
    if (ids.size === 0) return null;
    let scenes: Record<string, { name: string; blocks: Record<string, { payload?: unknown } | undefined> } | undefined>;
    try {
        const story = context?.services.get<StoryService>(Services.Story).getLoadedStoryDocument(conflict.storyId);
        if (!story) return null;
        scenes = story.scenes as unknown as typeof scenes;
    } catch {
        return null;
    }
    const said: string[] = [];
    for (const id of ids) {
        const scene = scenes[id];
        if (scene !== undefined) {
            said.push(scene.name);
            continue;
        }
        const row = Object.values(scenes).map(entry => entry?.blocks[id]).find(found => found !== undefined);
        const text = row === undefined ? t("workspace.shell.team.docs.conflictTheirsGone") : payloadText(row.payload);
        if (text !== null) said.push(text);
    }
    return said.length === 0 ? null : elideGeneratedIdentifiers([...new Set(said)].join("\n"));
}

/** Where an edit was made and what it did, apart from the text the author wrote in it. */
type ConflictSummary = { location: string; text: string | null };

function conflictSummary(conflict: TeamDocConflict, document: string, context: WorkspaceContext | null, t: Translator["t"]): ConflictSummary {
    if (conflict.kind === "file") {
        return {
            location: `${document} · ${t(conflict.mine === null ? "workspace.shell.team.docs.conflictRemoved" : "workspace.shell.team.docs.conflictChanged")}`,
            text: null,
        };
    }
    const op = conflict.op;
    let sceneId: string | null = "sceneId" in op ? op.sceneId : null;
    if (op.op === "create-scene") sceneId = op.scene.id;
    if (op.op === "update-blocks" && op.edits.length > 0 && op.edits.every(edit => edit.sceneId === op.edits[0]!.sceneId)) {
        sceneId = op.edits[0]!.sceneId;
    }
    let sceneName: string | undefined;
    if (sceneId !== null) {
        try {
            sceneName = context?.services.get<StoryService>(Services.Story).getLoadedStoryDocument(conflict.storyId)?.scenes[sceneId]?.name;
        } catch {
            // The saved offline story can still name a scene that is no longer open.
        }
        sceneName = sceneName?.trim() ? sceneName : conflict.mine?.scenes[sceneId]?.name;
        if (!sceneName?.trim() && op.op === "create-scene") sceneName = op.scene.name;
        if (!sceneName?.trim()) sceneName = t("storyComments.unknownScene");
    }

    const oldRowText = (scene: string, block: string) => payloadText(conflict.mine?.scenes[scene]?.blocks[block]?.payload);
    let action: string;
    let details: (string | null)[] = [];
    switch (op.op) {
        case "insert-block":
            action = t("documentDiff.story.blockAdded");
            details = [payloadText(op.block.payload)];
            break;
        case "update-block":
            action = t("documentDiff.story.blockChanged");
            details = [payloadText(op.payload)];
            break;
        case "delete-block":
            action = t("documentDiff.story.blockRemoved");
            details = [oldRowText(op.sceneId, op.blockId)];
            break;
        case "move-block":
            action = t("documentDiff.story.blockMoved");
            details = [oldRowText(op.sceneId, op.blockId)];
            break;
        case "set-block-disabled":
            action = t(op.disabled ? "documentDiff.story.blockDisabled" : "documentDiff.story.blockEnabled");
            details = [oldRowText(op.sceneId, op.blockId)];
            break;
        case "insert-blocks":
            action = `${t("workspace.shell.team.docs.conflictRowsAdded")} (${op.inserts.length})`;
            details = op.inserts.map(entry => payloadText(entry.block.payload));
            break;
        case "update-blocks":
            action = `${t("workspace.shell.team.docs.conflictRowsChanged")} (${op.edits.length})`;
            details = op.edits.map(entry => payloadText(entry.payload));
            break;
        case "delete-blocks":
            action = `${t("workspace.shell.team.docs.conflictRowsRemoved")} (${op.blockIds.length})`;
            details = op.blockIds.map(id => oldRowText(op.sceneId, id));
            break;
        case "move-blocks": {
            const ids = op.moves.flatMap(move => move.blockIds);
            action = `${t("workspace.shell.team.docs.conflictRowsMoved")} (${ids.length})`;
            details = ids.map(id => oldRowText(op.sceneId, id));
            break;
        }
        case "rename-scene": action = t("workspace.shell.team.docs.conflictSceneRenamed"); details = [op.name]; break;
        case "set-entry-scene": action = t("workspace.shell.team.docs.conflictStartingScene"); break;
        case "rename-story": action = t("documentDiff.story.renamed"); details = [op.name]; break;
        case "reorder-chapters": action = t("documentDiff.story.chapterOrder"); break;
        case "create-scene": action = t("workspace.shell.team.docs.conflictSceneAdded"); break;
        case "delete-scene": action = t("workspace.shell.team.docs.conflictSceneRemoved"); break;
        case "update-scene": action = t("documentDiff.story.sceneChanged"); break;
        case "move-scene": action = t("workspace.shell.team.docs.conflictSceneMoved"); break;
        case "set-scene-snapshots": action = t("workspace.shell.team.docs.conflictSnapshots"); break;
        case "set-scene-layers": action = t("workspace.shell.team.docs.conflictLayers"); break;
        case "create-chapter": action = t("documentDiff.story.chapterAdded"); details = [op.chapter.name]; break;
        case "rename-chapter": action = t("documentDiff.story.chapterRenamed"); details = [op.name]; break;
        case "delete-chapter":
            action = t("documentDiff.story.chapterRemoved");
            details = [conflict.mine?.chapters?.find(chapter => chapter.id === op.chapterId)?.name ?? null];
            break;
        case "create-story": action = t("documentDiff.storyIndex.added"); break;
        case "delete-story": action = t("documentDiff.storyIndex.removed"); break;
        default: action = t("documentDiff.storyIndex.changed");
    }
    const location = [document, sceneName, action].filter(Boolean).join(" · ");
    const text = details.filter((value): value is string => Boolean(value?.trim())).join("\n");
    return { location: elideGeneratedIdentifiers(location), text: text ? elideGeneratedIdentifiers(text) : null };
}

const RECONNECT_FAILURE: Readonly<Record<Exclude<TeamReconnectOutcome, "connected">, TranslationKey>> = {
    "signed-out": "workspace.shell.team.docs.reconnectSignedOut",
    "sign-in-unused": "workspace.shell.team.docs.reconnectUnused",
    unreachable: "workspace.shell.team.docs.reconnectUnreachable",
    failed: "workspace.shell.team.docs.reconnectFailed",
};

/**
 * A personal copy of a team project, with the way back: reconnecting sends everything changed since
 * the copy was made, as coming back online does, and the project follows its server again.
 */
export function TeamReconnectBar({ surface }: { surface: TeamDocumentsSurface }) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const { service, detached, view } = surface;
    if (service === null || detached === null || view !== null) {
        return null;
    }
    const reconnect = async () => {
        setBusy(true);
        setFailure(null);
        try {
            const outcome = await service.reconnect();
            if (outcome !== "connected") setFailure(t(RECONNECT_FAILURE[outcome]));
        } catch (error) {
            console.warn("[TeamHistory] could not reconnect to the team project", error);
            setFailure(t("workspace.shell.team.docs.reconnectFailed"));
        } finally {
            setBusy(false);
        }
    };
    return (
        <div data-team-reconnect className="flex items-center gap-3 px-3 py-1.5 border-b border-edge bg-surface text-xs">
            <div className="flex-1">
                <span className="text-fg-muted">{t("workspace.shell.team.docs.detachedHint")}</span>
                {/* The question goes up in a window of its own, and the button waits on it. */}
                {busy && <p role="status" className="text-fg">{t("workspace.shell.team.docs.reconnecting")}</p>}
                {failure !== null && <p role="alert" className="text-danger">{failure}</p>}
            </div>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void reconnect()}>
                {t("workspace.shell.team.docs.reconnect")}
            </Button>
        </div>
    );
}

/**
 * A project on a server this machine is signed in to, where nobody has said it uses that sign-in:
 * after signing in again, or with another account. It looks like the team project it is and sends
 * nothing, so what that means and the way out stand on screen until the author has answered. Gone
 * once the answer is no - the Team panel still offers it then.
 */
export function TeamSignInUnusedBar({ surface }: {
    surface: Pick<VersionSurface, "remote" | "serverSession" | "availableSession" | "availableDeclined" | "useServerSession" | "busy">;
}) {
    const { t } = useTranslation();
    const { remote, serverSession, availableSession, availableDeclined } = surface;
    if (remote === null || serverSession !== null || availableSession === null || availableDeclined) {
        return null;
    }
    return (
        <div data-team-sign-in-unused className="flex items-center gap-3 px-3 py-1.5 border-b border-edge bg-surface text-xs">
            <span className="flex-1 text-fg-muted">
                {t("workspace.shell.team.signInUnusedHint", { server: serverDisplayName(availableSession) })}
            </span>
            <Button size="sm" variant="primary" disabled={surface.busy !== null} onClick={() => void surface.useServerSession()}>
                {t("workspace.shell.team.useSignIn", { name: availableSession.account.displayName })}
            </Button>
        </div>
    );
}

/**
 * Offline edits the server would not take, while the history that lists them is folded. They are in
 * nobody's project until the author decides, so there is always a way to them on screen.
 */
export function TeamConflictBar({ surface, onOpen }: { surface: TeamDocumentsSurface; onOpen: () => void }) {
    const { t, tn } = useTranslation();
    const count = surface.view?.conflicts.length ?? 0;
    if (count === 0) {
        return null;
    }
    return (
        <div data-team-conflict-bar className="flex items-center gap-3 px-3 py-1.5 border-b border-edge bg-warning/10 text-xs">
            <span className="flex-1 text-fg">{tn("workspace.shell.team.docs.conflictsWaiting", count)}</span>
            <Button size="sm" variant="secondary" onClick={onOpen}>
                {t("workspace.shell.team.docs.conflictsOpen")}
            </Button>
        </div>
    );
}
