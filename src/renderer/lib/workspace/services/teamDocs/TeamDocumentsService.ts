import { getInterface } from "@/lib/app/bridge";
import { announceClient, teamCall } from "@/lib/team/teamCall";
import { parseVcsRemoteUrl, VcsErrorCode } from "@shared/types/vcs";
import { KERNEL_VERSION } from "@shared/authority/kernel";
import { teamProjectDocTopic, type TeamConnection } from "@shared/types/team";
import { storeWrite } from "../autosave/writeReport";
import { Service } from "../Service";
import { Services, type WorkspaceContext } from "../services";
import { ServiceAssetsService } from "../core/ServiceAssetsService";
import { VcsCallError, VersionControlService } from "../core/VersionControlService";
import { UIService } from "../core/UIService";
import { translate } from "@/lib/i18n";
import { StoryService } from "../story/StoryService";
import { FileSystemService } from "../core/FileSystem";
import { WorkspaceReloadService } from "../core/WorkspaceReloadService";
import { createProjectWorkingTreeSource } from "../core/DocumentStorage";
import { resolveDocumentSpecForPath } from "@shared/documents/registry";
import { storyCommentsSpec } from "@shared/documents/specs/storyComments";
import type { DocumentDiff } from "@shared/documents/diff";
import { WorkspaceFreezeService } from "../core/WorkspaceFreezeService";
import { ASSET_PAYLOAD_ROOT, liveDocumentPath } from "@shared/live/sharedDocuments";
import { STORY_LIBRARY_PATH } from "@shared/authority/storyFiles";
import { isProjectDocumentPath, type ProjectArea } from "@shared/authority/project";
import { FsRejectErrorCode } from "@shared/types/os";
import { ProjectNameConvention, isValidAssetStorageId } from "../../project/nameConvention";
import { AssetType } from "../assets/assetTypes";
import type { Asset } from "../assets/types";
import type { AssetsService } from "../core/AssetsService";
import { TeamDocSync, type TeamDocNotice, type TeamDocState, type TeamDocView } from "./teamDocSync";
import { TeamDocWiring } from "./teamDocWiring";
import { setTeamAreaLimit } from "./teamAreaLimit";
import type { TeamUnsharedFile, TeamUnsharedReason } from "./teamFileNames";
import { NotificationType } from "../ui/types";
import { createTeamFilePorts, resumeTeamTransfers } from "./teamFilePorts";
import { openTeamDocState } from "./teamDocOpening";
import { writeTeamDocStore } from "./teamDocStateStore";
import { TeamUndo } from "./teamUndo";
import { createTeamUndoReaders } from "./teamUndoReaders";
import { HistoryService } from "../history/HistoryService";
import type { TranslationKey } from "@shared/i18n";

/** One document's difference between a saved version and now. */
export type TeamVersionComparison =
    | { path: string; kind: "added" | "removed" }
    | { path: string; kind: "changed"; diff?: DocumentDiff };

/** Whether a path is one of the documents the server holds (and so one a version answers for). */
function isTeamDocumentPath(path: string): boolean {
    // Not the comments' offline copy: the server's versions do not hold comments, so a past version
    // is shown with today's.
    if (path === storyCommentsSpec.pathFor()) {
        return false;
    }
    return teamWritablePaths().some(entry => path === entry || path.startsWith(`${entry}/`));
}

/** A path with its last `levels` segments taken off. */
function dirnameOf(path: string, levels = 1): string {
    return path.split("/").slice(0, -levels).join("/");
}

/**
 * Every path a team project's server applies edits to - an entry stands for itself and everything
 * under it - built from the same document addresses the server uses.
 */
function teamWritablePaths(): string[] {
    return [
        STORY_LIBRARY_PATH,
        dirnameOf(liveDocumentPath({ doc: "story", storyId: "x" }), 2),
        liveDocumentPath({ doc: "characters" }),
        dirnameOf(liveDocumentPath({ doc: "localization", locale: "x" })),
        dirnameOf(liveDocumentPath({ doc: "voice", locale: "x" })),
        liveDocumentPath({ doc: "localization-keys" }),
        liveDocumentPath({ doc: "variables" }),
        liveDocumentPath({ doc: "app-tags" }),
        liveDocumentPath({ doc: "dlc" }),
        liveDocumentPath({ doc: "brand" }),
        liveDocumentPath({ doc: "dictionary" }),
        liveDocumentPath({ doc: "audio-tracks" }),
        liveDocumentPath({ doc: "asset-sets" }),
        liveDocumentPath({ doc: "ui" }),
        liveDocumentPath({ doc: "ui-graphs" }),
        dirnameOf(liveDocumentPath({ doc: "assets", assetType: "x" })),
        ASSET_PAYLOAD_ROOT,
        // Row comments: their truth is the server's threads (`storyCommentsTeamSync`), and this file is
        // the offline copy of them, which has to keep saving or a comment typed offline is lost.
        storyCommentsSpec.pathFor(),
    ];
}

/** The services besides the stories' that own a document the server holds. */
const DOCUMENT_SERVICES: readonly Services[] = [
    Services.Character,
    Services.Localization,
    Services.Voice,
    Services.Assets,
    Services.AppTags,
    Services.Dlc,
    Services.Brand,
    Services.UIDocument,
    Services.UIGraph,
    Services.Dictionary,
    Services.AudioTracks,
    Services.AssetSets,
    Services.VariableRegistry,
];

/** How an attempt to put a personal copy back on its team project ended. */
export type TeamReconnectOutcome =
    | "connected"
    /** This Studio holds no sign-in for the server. */
    | "signed-out"
    /** It holds one, and the author did not let this project use it. */
    | "sign-in-unused"
    | "unreachable"
    | "failed";

/** The id the partial freeze is armed under, so it can be told from a live session's. */
const TEAM_FREEZE_SESSION = "team-documents";

/** Where this window's place in a team project is kept: `.nlstudio/services/team_docs.json`. */
const STORE = "team_docs";

/**
 * What the store holds. `detached` is set while the project is a personal copy of a team project:
 * the server it came from, and (in `state`) what it and the server last agreed, so reconnecting
 * sends what changed since exactly as coming back online does.
 */
type TeamDocStore = { version: 1; project: string; state: TeamDocState; detached?: { remote: string } };

/**
 * A team project, followed rather than synced.
 *
 * When the project lives on a Team server that announces `documents`, this is on for the life of the
 * workspace: every story edit goes to the server, everybody's edits come back from it, and the
 * history the author sees is the server's saved versions. There is no room to open and nobody to
 * host. On a server without the capability - or a project on no server - it stays off and the
 * project behaves as it always has.
 *
 * The rules are in {@link TeamDocSync}; this is the wiring - which server and project, the bridge
 * to the socket, the story service, and where the seq is kept.
 */
export class TeamDocumentsService extends Service<TeamDocumentsService> {
    private sync: TeamDocSync | null = null;
    private target: { remoteOrigin: string; project: string } | null = null;
    private connectionToken: { cancel(): void } | null = null;
    private readonly listeners = new Set<(view: TeamDocView | null) => void>();
    private previewing: string | null = null;
    /** Leaving a version's view, while the editors are reading the present again. */
    private leaving: Promise<void> | null = null;
    private stopFreezeWatch: (() => void) | null = null;
    private stopServerWatch: (() => void) | null = null;
    private beginning: Promise<void> | null = null;
    /** The workspace this is up for, or null once it has closed. */
    private openFor: WorkspaceContext | null = null;
    /** Set while the project is a personal copy of a team project: where it came from. */
    private detached: { remote: string; project: string } | null = null;

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        await depend([
            ctx.services.get<StoryService>(Services.Story),
            ctx.services.get<VersionControlService>(Services.VersionControl),
            ctx.services.get<ServiceAssetsService>(Services.ServiceAssets),
            ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze),
            // Every service that owns a document the server holds: `openState` reads them as loaded.
            ...DOCUMENT_SERVICES.map(id => ctx.services.get(id as never) as Service),
        ]);
        if (!ctx.commandLineRun) {
            // Awaited, and all of it local: the author can edit as soon as the services are up.
            await this.openState(ctx).catch(error => {
                console.warn("[TeamDocuments] could not record the copy the project opened with", error);
            });
        }
        this.openFor = ctx;
        // A project that did not use a sign-in for its server when it opened begins to be followed
        // the moment it does. Until then every edit stays on this disk, and nothing said so.
        this.stopServerWatch = ctx.services.get<VersionControlService>(Services.VersionControl).onServerChanged(() => {
            if (this.sync !== null || this.beginning !== null || this.detached !== null || this.openFor !== ctx) return;
            void this.begin(ctx).catch(error => console.warn("[TeamDocuments] could not follow the project", error));
        });
        // Not awaited: following the project may wait on a network, and the workspace must not.
        void this.readDetached(ctx).then(() => this.begin(ctx)).catch(error => {
            console.warn("[TeamDocuments] could not follow the project", error);
        });
    }

    public override dispose(ctx: WorkspaceContext): void {
        this.openFor = null;
        this.stopServerWatch?.();
        this.stopServerWatch = null;
        this.stopFreezeWatch?.();
        this.stopFreezeWatch = null;
        try {
            const freeze = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze);
            const reason = freeze.getReason();
            if (reason?.kind === "live-session" && reason.session === TEAM_FREEZE_SESSION) {
                freeze.thaw();
            }
        } catch {
            // The workspace is going; nothing to give back.
        }
        this.connectionToken?.cancel();
        this.connectionToken = null;
        void this.sync?.stop();
        this.sync = null;
        this.target = null;
        setTeamAreaLimit(null);
        this.emit();
    }

    /** True while this project is followed through its Team server. */
    public isActive(): boolean {
        return this.sync !== null;
    }

    /** Where following stands, or null for a project that is not a team project on such a server. */
    public getView(): TeamDocView | null {
        return this.sync?.getView() ?? null;
    }

    public onChanged(listener: (view: TeamDocView | null) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** The server and project this follows, for screens that ask the server about its history. */
    public getTarget(): { remoteOrigin: string; project: string } | null {
        return this.target;
    }

    /**
     * `landed` means every edit is in the document. A refusal sets `refused` immediately.
     * Both flags stay false when the wait expires with edits still pending.
     */
    public async sendAndAwait<T>(action: () => T, timeoutMs: number): Promise<{ result: T; landed: boolean; refused: boolean }> {
        if (this.sync === null) return { result: action(), landed: true, refused: false };
        const { result, sent } = this.sync.collectSent(action);
        const answer = sent.length === 0 ? "landed" : await this.sync.waitForAnswer(sent, timeoutMs);
        return { result, landed: answer === "landed", refused: answer === "refused" };
    }

    public async saveVersion(label?: string) {
        if (this.sync === null) return { ok: false as const, problem: { detail: "not a team project" } };
        return this.sync.saveVersion(label);
    }

    public async restoreVersion(revision: string) {
        if (this.sync === null) return { ok: false as const, problem: { detail: "not a team project" } };
        return this.sync.restoreVersion(revision);
    }

    public dismissConflicts(): void {
        this.sync?.dismissConflicts();
    }

    public overrideConflict(index: number): Promise<boolean> {
        return this.sync?.overrideConflict(index) ?? Promise.resolve(false);
    }

    /** The version on screen while one is being looked at, or null. */
    public getPreviewing(): string | null {
        return this.previewing;
    }

    /**
     * Show one saved version in the real editors, read-only, until {@link endPreview}.
     *
     * The version's documents come from the server; anything else the editors read (the project
     * file, asset bytes) is today's. Arriving effects are held while it is on screen and applied when
     * the view comes back to the present, so nobody's edit is lost to looking at the past.
     */
    public async previewVersion(revision: string, label?: string): Promise<boolean> {
        const ctx = this.getContext();
        await this.leaving;
        if (this.sync === null) return false;
        const files = await this.sync.readVersion(revision);
        if (files === null) return false;
        const present = createProjectWorkingTreeSource(ctx);
        this.sync.holdEffects(true);
        this.previewing = revision;
        this.emit();
        try {
            await ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze).showRevision({
                origin: { kind: "revision", revision },
                read: async path => files.get(path) ?? (isTeamDocumentPath(path) ? null : present.read(path)),
                leavesToDisk: path => !files.has(path) && !isTeamDocumentPath(path),
                prewarm: async () => undefined,
            }, label);
        } catch (error) {
            this.previewing = null;
            this.sync.holdEffects(false);
            this.emit();
            throw error;
        }
        return true;
    }

    /**
     * Come back from a version to the present: the editors re-read today's files, and then held
     * effects land. In that order - an effect applied while the re-read is still under way lands on
     * the version, and the re-read drops it.
     */
    public endPreview(): Promise<void> {
        this.leaving ??= Promise.resolve().then(() => this.leavePreview()).finally(() => {
            this.leaving = null;
        });
        return this.leaving;
    }

    private async leavePreview(): Promise<void> {
        if (this.previewing === null) return;
        const ctx = this.getContext();
        const freeze = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze);
        if (freeze.getReason()?.kind === "revision") {
            freeze.thaw();
        }
        await ctx.services.get<WorkspaceReloadService>(Services.WorkspaceReload).whenIdle();
        if (freeze.getReason()?.kind === "revision") {
            // The view could not be left (the project's files are being rewritten): still looking at it.
            return;
        }
        this.previewing = null;
        this.sync?.holdEffects(false);
        await this.armFreeze(ctx);
        this.emit();
    }

    /**
     * What changed between one saved version and what the project holds now, per document, in the
     * same terms the version history has always used. A document only one side has is reported as
     * made or removed.
     */
    public async compareWithCurrent(revision: string): Promise<TeamVersionComparison[] | null> {
        const ctx = this.getContext();
        if (this.sync === null) return null;
        const then = await this.sync.readVersion(revision);
        if (then === null) return null;
        const present = createProjectWorkingTreeSource(ctx);
        const paths = new Set<string>([...then.keys(), ...(await this.currentDocumentPaths(ctx))]);
        const out: TeamVersionComparison[] = [];
        for (const path of [...paths].sort()) {
            const match = resolveDocumentSpecForPath(path);
            if (match === undefined) continue;
            const before = then.get(path) ?? null;
            const after = await present.read(path).catch(() => null);
            if (before === after) continue;
            if (before === null || after === null) {
                out.push({ path, kind: before === null ? "added" : "removed" });
                continue;
            }
            try {
                const context = { path, corrupt: (reason: string): never => { throw new Error(reason); } };
                const base = match.spec.parse(JSON.parse(before), context);
                const head = match.spec.parse(JSON.parse(after), context);
                const diff = match.spec.diff?.(base, head, { limit: 200 });
                if (diff === undefined || diff.total > 0) {
                    out.push({ path, kind: "changed", ...(diff === undefined ? {} : { diff }) });
                }
            } catch {
                out.push({ path, kind: "changed" });
            }
        }
        return out;
    }

    /** Every project document this window's working tree holds, by the paths the stories and libraries name. */
    private async currentDocumentPaths(ctx: WorkspaceContext): Promise<string[]> {
        const story = ctx.services.get<StoryService>(Services.Story);
        return [
            STORY_LIBRARY_PATH,
            ...story.listStories().map(entry => liveDocumentPath({ doc: "story", storyId: entry.id })),
            liveDocumentPath({ doc: "characters" }),
            liveDocumentPath({ doc: "variables" }),
            liveDocumentPath({ doc: "app-tags" }),
            liveDocumentPath({ doc: "dlc" }),
            liveDocumentPath({ doc: "brand" }),
            liveDocumentPath({ doc: "dictionary" }),
            liveDocumentPath({ doc: "audio-tracks" }),
            liveDocumentPath({ doc: "asset-sets" }),
            liveDocumentPath({ doc: "ui" }),
            liveDocumentPath({ doc: "ui-graphs" }),
            liveDocumentPath({ doc: "localization-keys" }),
        ];
    }

    /**
     * Make this a personal project again: stop following the server, record what this window holds
     * as a local version, and point the project at no server.
     *
     * Nothing on the server is touched - the team project is still there for everyone else - and
     * nothing here is lost: the copy this window holds (offline edits included) becomes the project's
     * newest local version, and from then on it is edited and versioned as any personal project.
     *
     * **And it can go back.** What this window and the server last agreed is kept, as it is when the
     * connection drops; {@link reconnect} later sends everything changed since, exactly as coming back
     * online does - collisions with what the team did meanwhile reported, nothing overwritten.
     */
    public async detach(): Promise<void> {
        const ctx = this.getContext();
        // What is kept below is what the editors hold: the present, not a version being looked at.
        await this.endPreview();
        const version = ctx.services.get<VersionControlService>(Services.VersionControl);
        const story = ctx.services.get<StoryService>(Services.Story);
        const freeze = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze);
        const remote = await version.getRemote();
        const target = this.target;
        const agreed = this.sync === null ? null : await this.sync.detachedState();
        this.stopFreezeWatch?.();
        this.stopFreezeWatch = null;
        this.connectionToken?.cancel();
        this.connectionToken = null;
        // The follow wrote its state into the store this ends by writing. Stopped, it asks for no
        // more writes of it; the ones it had asked for land before anything below is written.
        const stopped = this.sync?.stop();
        this.sync = null;
        this.target = null;
        setTeamAreaLimit(null);
        await stopped;
        const reason = freeze.getReason();
        if (reason?.kind === "live-session" && reason.session === TEAM_FREEZE_SESSION) {
            freeze.thaw();
        }
        version.setTeamManaged(false);
        await story.flushPendingChanges();
        await version.commit({ message: "Made a personal copy of the team project" });
        await version.setRemote(null);
        const store: TeamDocStore = remote !== null && target !== null && agreed !== null
            ? { version: 1, project: target.project, state: agreed, detached: { remote } }
            : { version: 1, project: "", state: { seq: -1 } };
        await ctx.services.get<ServiceAssetsService>(Services.ServiceAssets).writeStore(
            STORE,
            store,
            storeWrite("workspace.shell.save.stores.teamDocs", "notRetried"),
        );
        this.detached = store.detached === undefined ? null : { remote: store.detached.remote, project: store.project };
        this.emit();
    }

    /** Where the project came from while it is a personal copy of a team project, or null. */
    public getDetached(): { remote: string; project: string } | null {
        return this.detached;
    }

    /**
     * Put a personal copy back on the team project it came from. Everything changed since the copy
     * was made is sent as an offline replay is: the stories row by row, every other file whole,
     * each against what the copy and the server last agreed. Collisions come back as conflicts.
     *
     * **It asks for the sign-in before it changes anything.** Making the copy took this project's
     * answer about the server's account with it, so reconnecting always starts from a project that
     * has not said it uses one. Left to the first request that needed it, the question came up in
     * the middle, and an author who closed it was left with an address, no sign-in and nothing
     * said. Asked first, "no" leaves the copy as it was. Until the project is followed again it
     * stays a personal copy, so the way back is there for another try.
     */
    public async reconnect(): Promise<TeamReconnectOutcome> {
        const ctx = this.getContext();
        const detached = this.detached;
        if (detached === null || this.sync !== null) return "failed";
        const version = ctx.services.get<VersionControlService>(Services.VersionControl);
        const origin = parseVcsRemoteUrl(detached.remote)?.origin;
        if (origin === undefined) return "failed";
        const standing = await version.useServerSession(origin);
        if (standing.session === null) {
            return standing.available === null ? "signed-out" : "sign-in-unused";
        }
        await ctx.services.get<StoryService>(Services.Story).flushPendingChanges();
        await version.commit({ message: "Back to the team project" }).catch(() => undefined);
        await version.setRemote(detached.remote);
        await this.begin(ctx);
        if (this.sync === null) return "unreachable";
        this.detached = null;
        this.emit();
        return "connected";
    }

    private async readDetached(ctx: WorkspaceContext): Promise<void> {
        const read = await ctx.services.get<ServiceAssetsService>(Services.ServiceAssets).readStore<TeamDocStore>(STORE);
        const data = read.ok ? read.data : null;
        this.detached = data?.version === 1 && data.detached !== undefined ? { remote: data.detached.remote, project: data.project } : null;
        if (this.detached !== null) this.emit();
    }

    /**
     * Keep what the project holds as it opens, so what is edited before it is followed is sent. See
     * `openTeamDocState`.
     *
     * A personal copy too. One made in the launcher of a project last closed online has no record of
     * what the two sides agreed but the copy itself, as it stands the first time it is opened. Left
     * unrecorded, going back to the team project took the edits made since for what was agreed: they
     * were never sent, and the project said it was in step.
     */
    private async openState(ctx: WorkspaceContext): Promise<void> {
        const read = await ctx.services.get<ServiceAssetsService>(Services.ServiceAssets).readStore<TeamDocStore>(STORE);
        const store = read.ok ? read.data : null;
        if (!store || store.version !== 1 || store.state.seq < 0 && store.state.offline === undefined) {
            return;
        }
        const story = ctx.services.get<StoryService>(Services.Story);
        await story.loadAllStories();
        const target = { remoteOrigin: "", project: store.project };
        const wiring = new TeamDocWiring(ctx, target.remoteOrigin, target.project);
        const state = await openTeamDocState(store.state, {
            story: {
                snapshot: () => story.snapshotLoadedDocuments(),
                restore: stories => story.restoreTeamDocuments(stories),
            },
            apply: (document, op) => wiring.apply(document, op),
            files: createTeamFilePorts(ctx, target),
        });
        if (state !== store.state) await this.saveState(ctx, store.project, state, store.detached);
    }

    private saveState(ctx: WorkspaceContext, project: string, state: TeamDocState, detached?: TeamDocStore["detached"]): Promise<void> {
        const store: TeamDocStore = { version: 1, project, state, ...(detached === undefined ? {} : { detached }) };
        return writeTeamDocStore(
            ctx.services.get<FileSystemService>(Services.FileSystem),
            ctx.project.resolve(ProjectNameConvention.StudioServices),
            ctx.project.resolve(ProjectNameConvention.StudioServices, `${STORE}.json`),
            store,
        );
    }

    /** Whether this window has followed `project` before, and so has a place in it to go on from. */
    private async hasFollowed(ctx: WorkspaceContext, project: string): Promise<boolean> {
        const read = await ctx.services.get<ServiceAssetsService>(Services.ServiceAssets).readStore<TeamDocStore>(STORE);
        const store = read.ok ? read.data : null;
        return store?.version === 1 && store.project === project && (store.state.seq >= 0 || store.state.offline !== undefined);
    }

    /** Follow the project, once at a time: asked again while it is under way, the first one answers. */
    private begin(ctx: WorkspaceContext): Promise<void> {
        this.beginning ??= this.follow(ctx).finally(() => {
            this.beginning = null;
        });
        return this.beginning;
    }

    private async follow(ctx: WorkspaceContext): Promise<void> {
        const version = ctx.services.get<VersionControlService>(Services.VersionControl);
        const info = await version.getInfo();
        const remote = info === null ? null : await version.getRemote();
        const parsed = remote === null ? null : parseVcsRemoteUrl(remote);
        if (info === null || parsed === null || (await version.getServerSession()) === null) {
            return;
        }
        const remoteOrigin = parsed.origin;
        const project = info.repositoryId;
        // Read before asking for the connection: nothing may come between its state and listening for the next.
        const followed = await this.hasFollowed(ctx, project);
        const opened = await getInterface().team.open(remoteOrigin).catch(() => null);
        if (!opened?.success || this.openFor !== ctx) {
            return;
        }
        if (opened.data.state === "ready") {
            if (!opened.data.capabilities.includes("documents")) {
                // A server that does not hold the project's documents: the project is versioned the old
                // way, and nothing here changes it.
                return;
            }
        } else if (!followed) {
            // What the server does is known only once it answers, and nothing here says it either.
            this.beginOnceReady(ctx, remoteOrigin);
            return;
        }
        this.target = { remoteOrigin, project };
        let connection: TeamConnection = opened.data;
        const connectionListeners = new Set<(online: boolean) => void>();
        this.connectionToken = getInterface().team.onConnectionChanged(({ connection: changed }) => {
            if (changed.remoteOrigin !== remoteOrigin) return;
            const was = connection.state === "ready";
            const wasSession = connection.session;
            connection = changed;
            const now = connection.state === "ready";
            if (was && now && wasSession !== connection.session) {
                // Reconnected between two reports: the old session went, a new one came.
                for (const listener of connectionListeners) listener(false);
                for (const listener of connectionListeners) listener(true);
            } else if (was !== now) {
                for (const listener of connectionListeners) listener(now);
            }
        });

        const story = ctx.services.get<StoryService>(Services.Story);
        await story.loadAllStories();
        const stores = ctx.services.get<ServiceAssetsService>(Services.ServiceAssets);
        const files = createTeamFilePorts(ctx, { remoteOrigin, project });
        const instance = globalThis.crypto?.randomUUID?.() ?? `w${Date.now().toString(36)}`;
        const wiring = new TeamDocWiring(ctx, remoteOrigin, project);
        // A window the server knows to be on the project: what its file transfers are authorised by.
        const announced = announceClient(remoteOrigin, { project }).catch(() => undefined);
        const resume = () => void resumeTeamTransfers(ctx, { remoteOrigin, project }).catch(() => undefined);
        if (connection.state === "ready") {
            await announced;
            resume();
        } else {
            // Not waited for: the connection says it again itself when it opens.
            const once = (online: boolean) => {
                if (!online) return;
                connectionListeners.delete(once);
                resume();
            };
            connectionListeners.add(once);
        }

        // Undo for this window's own edits while the server owns the documents. It sends its steps
        // through the sync built below, so it reaches it through `this.sync` once that exists.
        const undo = new TeamUndo({
            self: instance,
            history: ctx.services.get<HistoryService>(Services.History),
            read: createTeamUndoReaders(ctx),
            send: (document, op, derived) => this.sync?.sendStep(document, op, derived) ?? null,
            applyLocally: (document, op, derived) => wiring.apply(document, op, derived),
            busy: () => this.sync?.isHolding() ?? false,
            notify: (title, detail) => ctx.services.get<UIService>(Services.UI).notifications.warning(title, detail),
            translate: key => translate(key as TranslationKey),
        });

        this.sync = new TeamDocSync({
            instance,
            kernel: KERNEL_VERSION,
            link: () => (connection.state === "ready" ? connection.session ?? null : null),
            local: {
                settle: () => story.flushPendingChanges(),
                keep: async () => {
                    try {
                        const made = await version.commit({ message: translate("workspace.shell.team.docs.localKeptCommit") });
                        return { revision: made.revision };
                    } catch (error) {
                        if (error instanceof VcsCallError && error.code === VcsErrorCode.NothingToCommit) return { revision: null };
                        throw error;
                    }
                },
            },
            call: async (method, params) => {
                const answered = await teamCall(remoteOrigin, method, { project, ...params });
                return answered.ok
                    ? answered
                    : {
                        ok: false,
                        problem: {
                            detail: "detail" in answered.problem ? answered.problem.detail : answered.problem.kind,
                            code: answered.problem.kind === "refused" ? answered.problem.code : answered.problem.kind,
                        },
                    };
            },
            listen: onEvent => {
                const topic = teamProjectDocTopic(project);
                void getInterface().team.subscribe(remoteOrigin, topic).catch(() => undefined);
                const token = getInterface().team.onEvent(message => {
                    if (message.remoteOrigin === remoteOrigin && message.topic === topic) {
                        onEvent(message.payload);
                    }
                });
                return () => {
                    token.cancel();
                    void getInterface().team.unsubscribe(remoteOrigin, topic).catch(() => undefined);
                };
            },
            isOnline: () => connection.state === "ready",
            onConnection: listener => {
                connectionListeners.add(listener);
                return () => connectionListeners.delete(listener);
            },
            documents: {
                install: handler => {
                    wiring.install(handler);
                    // The editors' own snapshots describe nothing while the server owns the documents.
                    undo.setActive(handler !== null);
                },
                apply: (document, op, derived, clientId) => wiring.apply(document, op, derived, clientId),
                abandoned: (document, clientId) => wiring.abandoned(document, clientId),
                show: (document, op, clientId) => wiring.show(document, op, clientId),
            },
            story: {
                snapshot: () => story.snapshotLoadedDocuments(),
                restore: stories => story.restoreTeamDocuments(stories),
                entry: storyId => story.listStories().find(entry => entry.id === storyId),
                adoptFiles: async files => {
                    // Stories through their service, which parses them as the server did and draws them;
                    // every other document onto disk, and then every service re-reads what it owns.
                    await story.adoptTeamFiles(files);
                    const fs = ctx.services.get<FileSystemService>(Services.FileSystem);
                    const root = ctx.project.getConfig().projectPath;
                    let others = false;
                    for (const [path, text] of files) {
                        if (path === STORY_LIBRARY_PATH || path.startsWith("editor/story/stories/")) continue;
                        // The list came from the server and was asked this where it was read. Asked
                        // again where a path in it becomes a file, which is here.
                        if (!isProjectDocumentPath(path)) continue;
                        const absolute = `${root}/${path}`;
                        await fs.createDir(absolute.slice(0, absolute.lastIndexOf("/")));
                        await fs.write(absolute, text, "utf-8");
                        others = true;
                    }
                    if (others) {
                        await ctx.services.get<WorkspaceReloadService>(Services.WorkspaceReload).reload("restore");
                    }
                },
            },
            state: {
                load: async () => {
                    const read = await stores.readStore<TeamDocStore>(STORE);
                    if (!read.ok) {
                        if (read.error.code === FsRejectErrorCode.NOT_FOUND) return null;
                        throw new Error("Could not read the Team state");
                    }
                    if (!read.data || read.data.version !== 1 || read.data.project !== project) {
                        return null;
                    }
                    return read.data.state;
                },
                save: state => this.saveState(ctx, project, state),
            },
            notify: notice => this.notify(ctx, notice),
            files,
            undo,
        });
        wiring.onLost = assetId => {
            // A model's content is a folder of files, which its id does not name one by one.
            const assets = Object.values(ctx.services.get<AssetsService>(Services.Assets).getAssets()).flatMap(ofType => Object.values(ofType) as Asset[]);
            const asset = assets.find(one => one.id === assetId);
            if (asset === undefined || asset.type === AssetType.Model || !isValidAssetStorageId(assetId)) return;
            this.sync?.oweContent(ProjectNameConvention.AssetsDataShard(assetId).join("/"));
        };
        this.sync.onChanged(() => {
            void this.armFreeze(ctx);
            this.emit();
        });
        // Version control stops recording checkpoints of its own: the project's history is the
        // server's saved versions now, and a local commit would only diverge from them.
        version.setTeamManaged(true);
        // Whenever another freeze lets go - a merge settled, a version view left by some other way -
        // the team's own partial freeze goes back up, or the project would be writable everywhere.
        this.stopFreezeWatch = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze).onChanged(reason => {
            if (reason === null && this.previewing !== null) {
                // The version on screen was left by some other way than `endPreview`.
                void this.endPreview().catch(error => console.warn("[TeamDocuments] could not come back to the present", error));
                return;
            }
            if (reason === null && this.sync !== null) {
                this.freezeKey = "";
                void this.armFreeze(ctx);
            }
        });
        await this.armFreeze(ctx);
        await this.sync.start();
        await this.armFreeze(ctx);
        this.emit();
    }

    /** Begin again when a server that could not be reached yet has answered. */
    private beginOnceReady(ctx: WorkspaceContext, remoteOrigin: string): void {
        if (this.openFor !== ctx) return;
        const token = getInterface().team.onConnectionChanged(({ connection }) => {
            if (connection.remoteOrigin !== remoteOrigin || connection.state !== "ready" || this.connectionToken !== token) return;
            token.cancel();
            this.connectionToken = null;
            void this.begin(ctx).catch(error => console.warn("[TeamDocuments] could not follow the project", error));
        });
        this.connectionToken?.cancel();
        this.connectionToken = token;
    }

    /**
     * A team project is edited exactly as a personal one: online every edit goes to the server
     * (documents as operations, every other file whole), offline everything lands here and is sent
     * on reconnecting. So nothing is frozen - except for a role that follows the project without
     * editing it (a reviewer), for whom only the comments' offline copy is written. The same partial
     * freeze a live session arms, so the editors already know how to say why a panel will not take
     * an edit.
     */
    private freezeKey = "";
    private async armFreeze(ctx: WorkspaceContext): Promise<void> {
        // Which parts are theirs, for an editor the owners keep to some. Not a freeze, so it stands
        // whatever freeze is up.
        const view = this.sync?.getView() ?? null;
        setTeamAreaLimit(view?.mayEdit === true ? view.areas ?? null : null);
        const freeze = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze);
        const current = freeze.getReason();
        const ours = current?.kind === "live-session" && current.session === TEAM_FREEZE_SESSION;
        if (current !== null && !ours) {
            // Another freeze is up - a version on screen, a merge, a takeover - and outranks this one.
            return;
        }
        const readOnly = view !== null && !view.mayEdit;
        if (!readOnly) {
            this.freezeKey = "";
            if (ours) freeze.thaw();
            return;
        }
        const writable = [storyCommentsSpec.pathFor()];
        const key = writable.join("\n");
        if (current !== null && key === this.freezeKey) {
            return;
        }
        this.freezeKey = key;
        await freeze.freeze({ kind: "live-session", session: TEAM_FREEZE_SESSION, writable });
    }

    private notify(ctx: WorkspaceContext, notice: TeamDocNotice): void {
        const notifications = ctx.services.get<UIService>(Services.UI).notifications;
        switch (notice.kind) {
            case "refused": {
                const said = this.refusal(notice);
                // One card per sentence, moved up and counted when it is said again: an edit that
                // reaches several files is refused once per file, for the same reason each time.
                notifications.show({ type: NotificationType.Warning, ...said, coalesceKey: `team-refused|${said.message}|${said.detail}` });
                return;
            }
            case "restored":
                notifications.info(translate("workspace.shell.team.docs.restored", { by: notice.by ?? "" }));
                return;
            case "diverged":
                notifications.warning(translate("workspace.shell.team.docs.diverged"), notice.detail);
                return;
            case "files-owed":
                notifications.warning(translate("workspace.shell.team.docs.filesOwed"));
                return;
            case "kernel-mismatch":
                notifications.warning(
                    translate("workspace.shell.team.docs.kernelMismatch", { ours: String(notice.ours), theirs: notice.theirs === undefined ? "?" : String(notice.theirs) }),
                    notice.detail,
                );
                return;
            case "local-kept":
                // Under the name it was kept by, which is how it reads in the history it is in.
                notifications.info(translate("workspace.shell.team.docs.localKept"), translate("workspace.shell.team.docs.localKeptCommit"));
                return;
            case "local-keep-failed":
                notifications.warning(translate("workspace.shell.team.docs.localKeepFailed"), notice.detail);
                return;
            case "unshared": {
                const said = unsharedNotice(notice.files);
                // Keyed by the files it names: the same is found again whenever the project is
                // opened, and saying it again moves the one entry up instead of adding another.
                notifications.show({ type: NotificationType.Warning, ...said, coalesceKey: `team-unshared|${notice.files.map(file => file.path).join("|")}` });
                return;
            }
            case "version-saved":
                return;
        }
    }

    /** Why an edit was not taken, in the reader's language. */
    private refusal(notice: Extract<TeamDocNotice, { kind: "refused" }>): { message: string; detail: string } {
        if (notice.reason === "area" || notice.detail !== undefined && AREA_REFUSAL.test(notice.detail)) {
            return {
                message: translate("workspace.shell.team.docs.areaRefused"),
                detail: translate("workspace.shell.team.docs.areaRefusedDetail", { areas: areaNames(this.sync?.getView().areas ?? []) || "-" }),
            };
        }
        if (notice.reason === "syncing") {
            return {
                message: translate("workspace.shell.team.docs.syncingRefused"),
                detail: translate("workspace.shell.team.docs.syncingRefusedDetail"),
            };
        }
        const held = notice.detail === undefined ? null : HELD_ASSET.exec(notice.detail);
        return {
            message: translate(notice.withdrawn ? "workspace.shell.team.docs.refusedWithdrawn" : "workspace.shell.team.docs.refused"),
            detail: held === null
                ? refusalDetail(notice.reason, notice.detail)
                : translate("workspace.shell.team.docs.refusedReasons.assetHeld", { name: held[1]!, until: new Date(held[2]!).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) }),
        };
    }

    private emit(): void {
        const view = this.getView();
        for (const listener of this.listeners) listener(view);
    }
}

/** How the server says an edit is outside the areas this account was given. */
const AREA_REFUSAL = /\byou may not edit (?:the \w+|every area) of this project$/;
/** How it says a teammate holds the asset an edit is about: who, and until when. */
const HELD_ASSET = /^(.+) holds asset \S+ until (\S+)$/;

/** The parts of a project by name, in the order the project lists them. */
export function areaNames(areas: readonly ProjectArea[]): string {
    return areas.map(area => translate(`workspace.shell.team.docs.areaNames.${area}`)).join(translate("workspace.shell.team.docs.areaSeparator"));
}

/** The server's reason for refusing an edit, as the author reads it - with what it said, when it said more. */
const REFUSAL_REASON_KEYS: Readonly<Record<string, TranslationKey>> = {
    "nothing-there": "workspace.shell.team.docs.refusedReasons.nothingThere" as TranslationKey,
    conflict: "workspace.shell.team.docs.refusedReasons.conflict" as TranslationKey,
    rejected: "workspace.shell.team.docs.refusedReasons.rejected" as TranslationKey,
    refused: "workspace.shell.team.docs.refusedReasons.role" as TranslationKey,
    unreachable: "workspace.shell.team.docs.refusedReasons.unreachable" as TranslationKey,
};

function refusalDetail(reason: string, detail: string | undefined): string {
    const key = REFUSAL_REASON_KEYS[reason];
    if (key === undefined) return detail ?? reason;
    const said = translate(key);
    return detail === undefined || detail === reason ? said : `${said}: ${detail}`;
}

/** Why a file is not kept in step with the team, as the author reads it. */
const UNSHARED_REASON_KEYS: Readonly<Record<TeamUnsharedReason, TranslationKey>> = {
    "short-name": "workspace.shell.team.docs.unsharedReasons.shortName" as TranslationKey,
    "device-name": "workspace.shell.team.docs.unsharedReasons.deviceName" as TranslationKey,
    trailing: "workspace.shell.team.docs.unsharedReasons.trailing" as TranslationKey,
    characters: "workspace.shell.team.docs.unsharedReasons.characters" as TranslationKey,
    reserved: "workspace.shell.team.docs.unsharedReasons.reserved" as TranslationKey,
    name: "workspace.shell.team.docs.unsharedReasons.name" as TranslationKey,
    respelled: "workspace.shell.team.docs.unsharedReasons.respelled" as TranslationKey,
    taken: "workspace.shell.team.docs.unsharedReasons.taken" as TranslationKey,
};

/** How many files a notice about several lists by name; the rest are counted. */
const UNSHARED_LISTED = 4;

/**
 * The notice for files that are not kept in step: one file is named in the message with its reason
 * under it; several are counted in the message and listed under it, each with its own reason.
 */
export function unsharedNotice(files: readonly TeamUnsharedFile[]): { message: string; detail: string } {
    const reasonOf = (file: TeamUnsharedFile): string =>
        translate(UNSHARED_REASON_KEYS[file.reason], { name: file.part ?? file.path, sharedAs: file.sharedAs ?? "" });
    if (files.length === 1) {
        return {
            message: translate("workspace.shell.team.docs.unshared", { path: files[0].path }),
            detail: reasonOf(files[0]),
        };
    }
    const lines = files.slice(0, UNSHARED_LISTED).map(file => translate("workspace.shell.team.docs.unsharedLine", { path: file.path, reason: reasonOf(file) }));
    const more = files.length - UNSHARED_LISTED;
    if (more > 0) lines.push(translate("workspace.shell.team.docs.unsharedMore", { count: String(more) }));
    return {
        message: translate("workspace.shell.team.docs.unsharedMany", { count: String(files.length) }),
        detail: lines.join("\n"),
    };
}
