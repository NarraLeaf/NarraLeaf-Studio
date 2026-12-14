import type { TranslationKey } from "@shared/i18n";
import type { LiveDerived, LiveSceneFields, LiveStoryOp } from "@shared/live/ops";
import { FsRejectErrorCode, type FsRequestResult } from "@shared/types/os";
import { RendererError } from "@shared/utils/error";
import {
    StoryAnimationAsset,
    StoryAnimationAssetId,
    StoryAnimationConfig,
    StoryAnimationIndex,
    StoryAnimationIndexEntry,
    StoryAnimationSequence,
    StoryAnimationTimeline,
    StoryBlock,
    StoryBlockId,
    StoryChapter,
    StoryChapterId,
    StoryDocument,
    StoryId,
    StoryLibraryEntry,
    StoryLibraryIndex,
    StoryLiteralValue,
    StorySavedVariableDefinition,
    StoryScene,
    StorySceneId,
    StorySceneLayer,
    StorySceneSnapshot,
    StorySceneUpdate,
    StorySceneVariableDefinition,
    StoryVariableValueType,
    StoryDeclarationBlock,
    StoryDeclarationPayload,
    StoryVariableScope,
    isDefaultSceneLayerStack,
    normalizeSceneLayerStack,
    sameSceneLayerStack,
    sceneLayerStack,
} from "@shared/types/story";
import { ProjectNameConvention } from "../../project/nameConvention";
import { Service } from "../Service";
import { IStoryService, Services, WorkspaceContext, type StoryPluginActionRegistration } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import { registerAutoSaver } from "../autosave/SaveStatusService";
import { itemWrite, storeWrite, type FsWriteReport } from "../autosave/writeReport";
import { ASSET_UNDECODABLE } from "../assets/assetReadFailure";
import { withReadFailureReason } from "@/lib/workspace/assets/assetReadFailure";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { UuidService } from "../core/UuidService";
import { EventEmitter } from "../ui/EventEmitter";
import { HistoryService, type HistoryPushRequest } from "../history/HistoryService";
import type { HistoryLabel, HistoryScopeId } from "../history/historyModel";
import { projectHistoryScope, storySceneHistoryScope } from "../history/historyScopes";
import { reportWorkspaceAnomaly } from "@/lib/workspace/recovery/anomalyLog";
import { translate } from "@/lib/i18n";
import { storyCommandSpelling } from "@/apps/workspace/modules/story/scene-editor/commands/commandSpelling";
import {
    findStoryDocumentTooNewError,
    findStoryDocumentTooOldError,
} from "@shared/story/migrateStoryDocument";
import { storyPluginActionKeywordsProblem, storyPluginActionParamsProblem } from "@/lib/story/pluginActionParams";
import { findDeclarationBlock } from "@shared/types/story/declarations";
import { listSceneIdsInDocumentOrder } from "@shared/types/story/order";
import { mintSceneRuntimeName, sceneRuntimeName } from "@shared/types/story/sceneRuntimeName";
import { assertValidStoryId } from "@shared/utils/storyId";
import { StoryDocumentJsonCache } from "./storyDocumentJson";
import { applyStoryOpToDocument, storyOpSceneReach } from "@shared/story/applyStoryOp";
import type { TeamStoryLibraryOp } from "@shared/authority/project";
import { storyDiffToOps } from "@shared/story/storyDiffToOps";
import { sameRecord } from "@/lib/live/recordRestore";
import { refuseTeamStep } from "../teamDocs/teamStepRefusal";
import {
    applyStoryOpToLibrary,
    parseStoryDocument,
    parseStoryLibrary,
    STORY_LIBRARY_PATH,
    storyDocumentPath,
} from "@shared/authority/storyFiles";
import {
    createChapter as createStoryChapterModel,
    createEmptyStoryDocument,
    createEmptyStoryAnimationIndex,
    createEmptyStoryLibraryIndex,
    createScene as createStorySceneModel,
    createStoryAnimationAsset,
    createStoryAnimationIndexEntry,
    createStoryLibraryEntry,
    deleteBlockFromScene,
    insertBlockInScene,
    moveBlockInScene,
    moveBlocksInScene,
    normalizeStoryAnimationAsset,
    normalizeStoryAnimationIndex,
    normalizeStoryDocument,
    normalizeStoryLibraryIndex,
    storyAnimationDocumentRelativePath,
    storyDocumentRelativePath,
    updateBlockPayload,
} from "./storyModel";
import {
    applySceneMerge,
    chapterOfScene,
    moveBlocksToScene,
    planSceneMerge,
    planSceneSplit,
    type StoryBlockPlacement,
    type StorySceneMergePlan,
    type StorySceneReferrer,
} from "./storyStructuralOps";

type StoryServiceEvents = {
    libraryChanged: StoryLibraryIndex;
    animationsChanged: StoryAnimationIndex;
    documentChanged: { storyId: StoryId; document: StoryDocument };
    scriptRecoveryChanged: string;
    dirtyChanged: boolean;
    pluginActionsChanged: StoryPluginActionRegistration[];
};

type BlockTarget = {
    parentId: StoryBlockId | null;
    beforeBlockId?: StoryBlockId | null;
};

/**
 * Somewhere for an edit to go instead of into the document.
 *
 * **The seam a live session hangs off, and the reason the editor needs no live-session code at all.**
 * Every editing gesture already ends in one of this service's mutators; with a sink installed, those
 * mutators hand the gesture over as an operation and change nothing. The row on screen moves when
 * the operation comes back as somebody's effect and {@link StoryService.applyLiveOp} applies it -
 * which is the whole design: nothing is applied optimistically, so nothing ever has to be taken back,
 * and there is no window in which this machine's copy says something no other machine has agreed to.
 *
 * One method, because there are exactly two outcomes and a second method would be a second way to
 * spell one of them. `false` is the ordinary answer for a story the sink does not speak for, and the
 * service then does precisely what it does with no sink at all.
 */
/**
 * How long a whole-scene send stands as the base of the next send to the same scene while its effects
 * have not come back. A refused operation never lands, so this is what stops it being the base forever.
 */
const SCENE_IN_FLIGHT_MS = 10_000;

type ScriptDraft = {
    text: string;
    base: StoryScene;
    local: StoryScene;
    /** Rows restored locally while a different payload is still awaiting its receipt. */
    withdrawn?: StoryBlockId[];
};

// A replacement ends optimistic drawing. The transport can still answer the original request.
type DetachedWithdrawal = { desired: StoryBlock; remaining: number; accepted?: StoryBlock };

type DetachedReceipt = {
    sceneId: StorySceneId;
    text: string;
    withdrawal?: DetachedWithdrawal;
    /** Set while this receipt belongs to a scene that still owes a withdrawal no receipt carries. */
    owed?: DetachedScene;
};

/**
 * Rows a detached draft withdrew whose own operation had already been answered when the document
 * was replaced. Nothing is waiting on them, so they are written once every receipt of the scene has
 * answered - the moment the draft itself would have finished its withdrawals.
 */
type DetachedScene = { sceneId: StorySceneId; text: string; outstanding: number; owed: DetachedWithdrawal[] };

export type ScriptRecovery = { text: string; dismiss: () => void };

type PendingScriptEdit = {
    refused?: boolean;
    before: StoryScene;
    operations: { op: LiveStoryOp; clientId: string | null }[];
};

export type StoryOpSink = {
    /**
     * Take one operation, or decline it.
     *
     * True means the sink has it and the document must not be touched. False means this story is not
     * the sink's business and the mutator carries on as usual.
     *
     * `derived` is what the operation **derives** rather than what it changes: the translations and
     * takes a paste re-keys onto the ids it has just minted. It travels with the operation because
     * the entries themselves have to - the machine that pasted read them out of its own memory, and
     * an effect saying "look this text id up in your own library" would derive nothing anywhere
     * else. Absent for every operation that derives nothing, which is all of them but a paste.
     *
     * `sent` is called, before this returns, with the id the operation went to the server under -
     * only by a sink that sends it (a team project's), and only when it did. The service then shows
     * the edit at once and settles it when that id's effect or refusal comes back; see
     * {@link StoryService.applyLiveOp} and {@link StoryService.abandonPending}.
     */
    handle(storyId: StoryId, op: LiveStoryOp, derived?: LiveDerived, sent?: (clientId: string) => void): boolean;
    /**
     * Take making or removing a whole story, or decline it. Only a team project's sink offers this:
     * a live session was always about stories that already existed, so its vocabulary has no such
     * verb and a session leaves this absent - which keeps the ordinary behaviour.
     */
    library?(storyId: StoryId, op: TeamStoryLibraryOp): boolean;
};

/** See {@link StoryService.captureStoryStructure}. */
type StoryStructureSnapshot = {
    chapters: StoryChapter[];
    scenes: Record<StorySceneId, StoryScene>;
    entrySceneId?: StorySceneId;
    unassignedSceneIds?: StorySceneId[];
};

/**
 * A motion asset that is in the list and could not be read.
 *
 * `code` is what the read answered, for a surface to word: the filesystem's code when the file could
 * not be had, `ASSET_UNDECODABLE` when it was read and is not a motion this Studio can open. The
 * message is for the log - it names the file's path, which is the motion's id.
 */
export class StoryAnimationReadError extends RendererError {
    public constructor(message: string, public readonly code: string, cause?: unknown) {
        super(message, { cause });
        this.name = "StoryAnimationReadError";
    }
}

export class StoryService extends Service<StoryService> implements IStoryService {
    private index: StoryLibraryIndex | null = null;
    private animationIndex: StoryAnimationIndex | null = null;
    private readonly animationAssets = new Map<StoryAnimationAssetId, StoryAnimationAsset>();
    private readonly documents = new Map<StoryId, StoryDocument>();
    private readonly events = new EventEmitter<StoryServiceEvents>();
    /** Where edits go instead of into the document, when something else owns them. See {@link StoryOpSink}. */
    private opSink: StoryOpSink | null = null;
    /**
     * While a team server has not yet answered some of this window's own edits to a story: the story
     * as the server last confirmed it, and those edits in the order they were sent.
     *
     * ## Why there are two documents
     *
     * Handed to the server, an edit used to show only when its effect came back - a row typed and
     * entered vanished for a round trip and then appeared. Now it is applied at once to the document
     * the editors draw (`documents`), and the server's copy is kept apart here. Everything that has
     * to be the server's truth reads this one: the disk (a refused edit must never have been saved),
     * the offline base (an edit in it would never be replayed), and the team's undo (whose "before"
     * is read immediately before an effect lands). An arriving effect lands here; the drawn document
     * is then this one with the edits still waiting laid over it again. A refused edit simply drops
     * out of that list, which takes it off the screen.
     *
     * Absent for a story with nothing waiting, which is every story outside a team project.
     */
    private readonly confirmedDocs = new Map<StoryId, StoryDocument>();
    private readonly pendingOps = new Map<StoryId, { clientId: string; op: LiveStoryOp }[]>();
    /** Set while an effect of this window's own oldest waiting edit lands: the drawn document already shows it. */
    private landingOwnHead = false;
    // The text and its parsing base outlive both Monaco and the optimistic scene. A refusal can
    // arrive after the panel has closed, or after another editor has replaced scenesInFlight.
    private readonly scriptDrafts = new Map<string, ScriptDraft & { ids: Set<string>; rejected: boolean }>();
    private readonly detachedReceipts = new Map<string, DetachedReceipt>();
    private readonly scriptRecoveries = new Map<string, Set<string>>();
    /** What a whole-scene send left each scene as, until its effects land. See {@link sendSceneThroughSession}. */
    private readonly scenesInFlight = new Map<string, {
        scene: StoryScene;
        at: number;
        script?: PendingScriptEdit;
    }>();
    /**
     * While a step recorded offline is worked out for the server (see {@link sendStepThroughSink}):
     * the copy of one story its writes land on, and the operations they made, in order.
     */
    private stepDraft: { storyId: StoryId; document: StoryDocument; ops: LiveStoryOp[] } | null = null;
    private dirty = false;
    private revision = 0;
    /**
     * Per-scene content counters, for {@link getSceneContentRevision}.
     *
     * `seenAt` is the document revision the signature was last compared at, so asking twice between
     * edits costs nothing. Reset to -1 rather than dropped when the documents are re-read: a counter
     * that started again from 1 would hand an agent holding an old 1 a match it never earned.
     */
    private readonly sceneContentRevisions = new Map<string, { seenAt: number; signature: string; content: number }>();
    /**
     * What this service still owes the disk, one entry per file rather than one flag for the lot.
     *
     * A save used to rewrite **every** loaded story document, every motion asset and both indexes,
     * whatever had actually changed. Measured on a 300-scene, 25,200-row script that is 15.4 MB on
     * disk: renaming one scene with three chapters open handed 46.2 MB to the filesystem and spent
     * 133 ms of the renderer's own thread inside `JSON.stringify`, every 5 seconds of continuous
     * typing. At 560 scenes it is 92.2 MB and 281 ms.
     *
     * The rule that keeps these sets honest is in {@link writeStoryDocument}: an entry is dropped in
     * the *same synchronous step* that serialises it, never after the await. An edit that lands
     * while the write is in flight therefore re-marks the entry and is written next time, instead of
     * being mistaken for the state that just went out. Every other direction is deliberately
     * conservative - a refused write, a failed write, and a document whose write was never attempted
     * all stay owed.
     */
    private readonly dirtyDocuments = new Set<StoryId>();
    /**
     * The scenes' file text from the last save, so the next one re-serialises only the scenes that
     * changed. See {@link StoryDocumentJsonCache}; every {@link mutateDocument} invalidates it.
     */
    private readonly documentJson = new StoryDocumentJsonCache();
    /** Stories whose cache is still being filled in idle time; see {@link scheduleDocumentJsonWarm}. */
    private readonly documentJsonWarming = new Set<StoryId>();
    private documentJsonWarmHandle: { cancel: () => void } | null = null;
    private readonly dirtyAnimationAssets = new Set<StoryAnimationAssetId>();
    /** Absolute directories already known to exist; see {@link ensureDir}. */
    private readonly verifiedDirs = new Set<string>();
    private libraryIndexDirty = false;
    /**
     * The library index's *derived* debt: one or more entries' `updatedAt` no longer matches the
     * document it mirrors, and nothing else about the index has changed.
     *
     * Kept apart from {@link libraryIndexDirty} because the two are owed to different degrees. The
     * index is the only place a story's name, its position, its `documentPath` and the default story
     * exist - lose that write and the author's work is gone. `entry.updatedAt` is a *copy* of
     * `document.meta.updatedAt`, and the document carrying the original is written by the same flush,
     * before this would be: the fact is already durable, and nothing in Studio reads the copy.
     *
     * So a stamp is deferred while the author is typing and settled by the first save after they
     * stop - see {@link flush}. That is the whole of the saving: a one-line edit used to rewrite the
     * entire index every five seconds because a timestamp had moved.
     */
    private libraryStampsDirty = false;
    private animationIndexDirty = false;
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.flush(),
        onError: err => console.warn("[StoryService] auto-save failed", err),
    });
    private readonly pluginActions = new Map<string, StoryPluginActionRegistration>();
    /**
     * actionId -> the plugin that registered it.
     *
     * Kept beside the registration rather than inside it because the registration is the plugin
     * author's object, and this is the host's own bookkeeping: the dependency scanner needs to say
     * which plugin a `{action:"plugin"}` row belongs to even for an action whose registration has
     * since gone away with an uninstall.
     */
    private readonly pluginActionOwners = new Map<string, string>();

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        const uuidService = ctx.services.get<UuidService>(Services.Uuid);
        await depend([filesystemService, projectService, uuidService]);
        await registerAutoSaver(ctx, depend, "story", "workspace.shell.save.stores.story", this.autoSaver);

        await this.ensureStoryDirs();
        await this.readLibraryFromDisk();
        await this.loadAnimationIndex();
    }

    public listStories(): StoryLibraryEntry[] {
        return [...this.getLibraryIndex().stories];
    }

    public getStoryEntry(storyId: StoryId): StoryLibraryEntry | undefined {
        return this.getLibraryIndex().stories.find(story => story.id === storyId);
    }

    public getDefaultStoryId(): StoryId | undefined {
        return this.getLibraryIndex().defaultStoryId;
    }

    public setDefaultStory(storyId: StoryId | undefined): void {
        if (storyId && !this.getStoryEntry(storyId)) {
            throw new RendererError(`Story not found: ${storyId}`);
        }
        this.mutateLibrary(index => {
            if (storyId) {
                index.defaultStoryId = storyId;
            } else {
                delete index.defaultStoryId;
            }
        });
    }

    public createStory(name: string): StoryLibraryEntry {
        const trimmed = this.cleanName(name, translate("story.defaultNames.story"));
        const now = new Date().toISOString();
        const uuid = this.getUuidService();
        const storyId = this.generateUniqueStoryId();
        const documentPath = storyDocumentRelativePath(storyId);
        const entry = createStoryLibraryEntry({
            id: storyId,
            name: trimmed,
            documentPath,
            now,
        });
        const document = createEmptyStoryDocument({
            id: storyId,
            name: trimmed,
            now,
            generateId: () => uuid.generate(),
            firstChapterName: translate("story.defaultNames.firstChapter"),
            firstSceneName: translate("story.defaultNames.firstScene"),
        });

        if (this.opSink?.library?.(storyId, { op: "create-story", entry, document }) === true) {
            // Not here yet: the story appears when the server's effect for it comes back.
            return entry;
        }

        this.forgetPending(storyId);
        this.documents.set(storyId, document);
        // Owed before it is attempted. The eager write below is a floating promise whose failure is
        // only logged, and `ensureStoryDocumentDir` can reject before the write is even reached - so
        // without this a new story whose first write did not land would never be written again.
        this.dirtyDocuments.add(storyId);
        void this.ensureStoryDocumentDir(storyId)
            .then(() => this.writeStoryDocument(storyId, document))
            .catch(err => console.warn("[StoryService] failed to persist new story", err));

        this.mutateLibrary(index => {
            index.stories.push(entry);
            if (!index.defaultStoryId) {
                index.defaultStoryId = storyId;
            }
        });

        this.events.emit("documentChanged", { storyId, document });
        return entry;
    }

    public renameStory(storyId: StoryId, name: string): boolean {
        const trimmed = name.trim();
        if (!trimmed) {
            return false;
        }
        const entry = this.getStoryEntry(storyId);
        if (!entry) {
            return false;
        }
        if (this.handedToSink(storyId, { op: "rename-story", name: trimmed })) {
            // True because the request stands, not because the name has changed yet. False is this
            // method's word for "there is nothing to rename", and that is not what happened.
            return true;
        }
        this.applyStoryName(storyId, trimmed);
        return true;
    }

    /**
     * Which DLC ships this story, or null for one the game itself carries.
     *
     * On the library entry rather than in the document, so a build can decide whether to load the
     * document at all - see `StoryLibraryEntry.dlcId`. Nothing validates the id against the DLC
     * registry here: deleting a DLC would otherwise have to sweep every story, and a story naming
     * one that no longer exists is reported by the project check rather than silently repaired.
     */
    public setStoryDlc(storyId: StoryId, dlcId: string | null): boolean {
        const entry = this.getStoryEntry(storyId);
        if (!entry) {
            return false;
        }
        const next = dlcId?.trim() || null;
        if ((entry.dlcId ?? null) === next) {
            return false;
        }
        this.mutateLibrary(index => {
            const target = index.stories.find(story => story.id === storyId);
            if (!target) {
                return;
            }
            if (next) {
                target.dlcId = next;
            } else {
                // Deleted rather than left blank: absent is what "the game itself carries this" has
                // always looked like, and an empty string would be a second spelling of it.
                delete target.dlcId;
            }
            target.updatedAt = new Date().toISOString();
        });
        return true;
    }

    private applyStoryName(storyId: StoryId, name: string): void {
        const op: LiveStoryOp = { op: "rename-story", name };
        // Both halves through the shared appliers the Team server runs: the library entry, and the
        // document when it is loaded (one that is not is read with the new name next time).
        this.mutateLibrary(index => {
            applyStoryOpToLibrary(index, storyId, op, { now: new Date().toISOString() });
        });
        if (this.documents.get(storyId)) {
            this.applyOp(storyId, op);
        }
    }

    /**
     * Remove a story: its library entry, its in-memory document, its asset locks, and its directory.
     *
     * Asynchronous because undo needs the document, and the document may only be on disk - a story
     * the author never opened this session is not in {@link documents}. Loading it first is the
     * whole reason this is not a one-liner: after the directory is gone there is nothing left to
     * read, and an undo that restored the library entry but not the file would put a story in the
     * list that cannot be opened.
     */
    public async deleteStory(storyId: StoryId): Promise<boolean> {
        const entry = this.getStoryEntry(storyId);
        if (!entry) {
            return false;
        }
        if (this.opSink?.library?.(storyId, { op: "delete-story" }) === true) {
            // In a team project an undo is not this window's to record: the story goes when the
            // server's effect comes back, and a saved version is how it comes back.
            return true;
        }
        const document = await this.loadStory(storyId).catch(() => null);
        const index = this.getLibraryIndex();
        const position = index.stories.findIndex(story => story.id === storyId);
        const wasDefault = index.defaultStoryId === storyId;
        const storedEntry = JSON.parse(JSON.stringify(entry)) as StoryLibraryEntry;
        const storedDocument = document
            ? JSON.parse(JSON.stringify(document)) as StoryDocument
            : null;

        this.removeStory(storyId);

        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label: { key: "story.history.deleteStory" as TranslationKey, params: { name: storedEntry.name } },
            undo: async () => {
                if (this.opSink) {
                    if (this.getStoryEntry(storyId)) {
                        refuseTeamStep(this.getContext(), "undo", "changed");
                    }
                    if (!storedDocument) {
                        // Nothing was read before the story went, so there is nothing to send back.
                        refuseTeamStep(this.getContext(), "undo", "offline");
                    }
                    this.opSink.library?.(storyId, {
                        op: "create-story",
                        entry: JSON.parse(JSON.stringify(storedEntry)) as StoryLibraryEntry,
                        document: JSON.parse(JSON.stringify(storedDocument)) as StoryDocument,
                    });
                    return;
                }
                if (storedDocument) {
                    this.forgetPending(storyId);
                    this.documents.set(storyId, JSON.parse(JSON.stringify(storedDocument)) as StoryDocument);
                    this.dirtyDocuments.add(storyId);
                    await this.writeStoryDocument(storyId, this.getStoryDocument(storyId));
                }
                this.mutateLibrary(target => {
                    const restored = JSON.parse(JSON.stringify(storedEntry)) as StoryLibraryEntry;
                    if (position >= 0 && position <= target.stories.length) {
                        target.stories.splice(position, 0, restored);
                    } else {
                        target.stories.push(restored);
                    }
                    if (wasDefault) {
                        target.defaultStoryId = storyId;
                    }
                });
                if (storedDocument) {
                    this.events.emit("documentChanged", { storyId, document: this.getStoryDocument(storyId) });
                }
            },
            redo: () => {
                if (this.opSink) {
                    if (!this.getStoryEntry(storyId)) {
                        refuseTeamStep(this.getContext(), "redo", "gone");
                    }
                    this.opSink.library?.(storyId, { op: "delete-story" });
                    return;
                }
                this.removeStory(storyId);
            },
        });
        return true;
    }

    /**
     * Apply making or removing a whole story as the Team server applied it. Not recorded in the
     * author's undo, like every other arriving effect.
     */
    public applyTeamLibraryOp(storyId: StoryId, op: TeamStoryLibraryOp): void {
        if (op.op === "create-story") {
            if (this.getStoryEntry(storyId)) {
                return;
            }
            const document = structuredClone(op.document);
            this.forgetPending(storyId);
            this.documents.set(storyId, { ...document, id: storyId });
            this.dirtyDocuments.add(storyId);
            this.mutateLibrary(index => {
                index.stories.push({ ...structuredClone(op.entry), id: storyId });
                if (!index.defaultStoryId) {
                    index.defaultStoryId = storyId;
                }
            });
            void this.ensureStoryDocumentDir(storyId)
                .then(() => this.writeStoryDocument(storyId, this.getStoryDocument(storyId)))
                .catch(err => console.warn("[StoryService] failed to persist a story the team made", err));
            this.events.emit("documentChanged", { storyId, document: this.getStoryDocument(storyId) });
            return;
        }
        if (this.getStoryEntry(storyId)) {
            this.removeStory(storyId);
        }
    }

    /** The deletion itself, so undo's `redo` and the original call cannot drift apart. */
    private removeStory(storyId: StoryId): void {
        this.forgetPending(storyId);
        this.documents.delete(storyId);
        this.documentJson.invalidate(storyId);
        // The file is about to go; a debt against it would only outlive the story it belonged to.
        this.dirtyDocuments.delete(storyId);
        this.mutateLibrary(index => {
            index.stories = index.stories.filter(story => story.id !== storyId);
            if (index.defaultStoryId === storyId) {
                delete index.defaultStoryId;
            }
        });
        const dir = this.getStoryDocumentDir(storyId);
        // Its directory is going away, and undo can bring the story back: leaving it memoized would
        // let the restoring write skip the `createDir` that has to happen first.
        this.verifiedDirs.delete(dir);
        void this.getFileSystem().deleteDir(dir).catch(err => {
            console.warn("[StoryService] failed to delete story directory", err);
        });
    }

    public async loadStory(storyId: StoryId): Promise<StoryDocument> {
        assertValidStoryId(storyId);
        const cached = this.documents.get(storyId);
        if (cached) {
            return cached;
        }
        const entry = this.getStoryEntry(storyId);
        if (!entry) {
            // The message is what every surface that asked shows, so it is the author's sentence:
            // the id is all a missing story has, and an id names nothing an author can look for.
            throw new RendererError(translate("story.readFailed.missing"), { cause: { storyId } });
        }
        const fs = this.getFileSystem();
        const path = this.getStoryDocumentPath(storyId);
        const result = await fs.readJSON<StoryDocument>(path);
        if (!result.ok) {
            // Both throws below are re-wrapped as `RendererError`, which keeps the message and drops
            // the fs error code and the parse position with it. Recorded here while the original is
            // still in hand - "unexpected token } at 41273" is what says a write was truncated, and
            // the caller only ever sees "Failed to read story document: Chapter 1".
            reportWorkspaceAnomaly({
                source: "story",
                operationKey: "workspace.recovery.operations.storyDocumentRead",
                path,
                // The file is `stories/<id>/storydoc.json`; the author knows it by this.
                subject: entry.name,
                error: result.error,
                severity: "degraded",
            });
            // Said by the story's name and what the read answered, the way the surfaces that asked
            // show it. The read's own message - English, naming the file by the story's id - is in
            // the anomaly record above.
            throw new RendererError(
                withReadFailureReason(
                    translate("story.readFailed.named", { name: entry.name }),
                    result.error.code === FsRejectErrorCode.INVALID_JSON ? ASSET_UNDECODABLE : result.error.code,
                    translate,
                ),
                { cause: result.error },
            );
        }
        try {
            // A note the migration ladder leaves in place of a row it could not carry over is written in
            // the author's command language, like the rows around it.
            const document = normalizeStoryDocument(result.data, new Date().toISOString(), { commandSpelling: storyCommandSpelling() });
            if (document.id !== storyId) {
                throw new Error(`Story document id mismatch: expected ${storyId}, received ${document.id}`);
            }
            this.forgetPending(storyId);
            this.documents.set(storyId, document);
            this.events.emit("documentChanged", { storyId, document });
            return document;
        } catch (error) {
            reportWorkspaceAnomaly({
                source: "story",
                operationKey: "workspace.recovery.operations.storyDocumentParse",
                path,
                // The file is `stories/<id>/storydoc.json`; the author knows it by this.
                subject: entry.name,
                error,
                severity: "degraded",
            });
            // With the cause, because the message is not always the whole answer: a document outside
            // the schema ladder throws an error that names both versions, and the lint sweep turns
            // that into a sentence an author can act on. Rewrapping the text alone would leave that
            // reader nothing to recognise.
            //
            // The text itself is what every surface that asked shows - `showError` prints whatever
            // it is handed - so it is the author's sentence: the two version refusals with their
            // numbers, which are the whole point of saying anything, and otherwise that the story
            // could not be read. The parser's English is in the anomaly record and the cause.
            throw new RendererError(
                describeStoryDocumentRefusal(entry.name, error)
                    ?? withReadFailureReason(
                        translate("story.readFailed.named", { name: entry.name }),
                        ASSET_UNDECODABLE,
                        translate,
                    ),
                { cause: error },
            );
        }
    }

    public getStoryDocument(storyId: StoryId): StoryDocument {
        if (this.stepDraft?.storyId === storyId) {
            return this.stepDraft.document;
        }
        const document = this.documents.get(storyId);
        if (!document) {
            throw new RendererError(`Story document not loaded: ${storyId}`);
        }
        return document;
    }

    /**
     * The document if it is already in memory, and nothing if it is not.
     *
     * For a caller that has to answer *now* and cannot await a read - a list a picker evaluates as it
     * opens. Unlike {@link getStoryDocument} an absent document is an ordinary answer here rather
     * than a programming error, because "nobody has opened this story yet" is the normal state of a
     * project the author has only just loaded.
     */
    public getLoadedStoryDocument(storyId: StoryId): StoryDocument | undefined {
        return this.documents.get(storyId);
    }

    /**
     * Bring every story in the library into memory.
     *
     * Stories load lazily, one per editor that opens one, which is right for a workspace and wrong
     * for anything that has to read all of them synchronously afterwards. Awaited by such a caller
     * before it asks; a story that will not read is skipped rather than failing the sweep, because
     * one broken document must not stop the rest from being offered.
     */
    public async loadAllStories(): Promise<void> {
        await Promise.all(this.getLibraryIndex().stories.map(entry =>
            this.loadStory(entry.id).catch(error => {
                console.warn(`[StoryService] could not load story ${entry.id}`, error);
                return null;
            })));
    }

    /**
     * Write one story now, whatever this service thinks it owes.
     *
     * The named document goes out unconditionally - the caller asked for it by name, and a "save
     * this" that decides not to is the one answer nobody wants from it. Everything else is written
     * only if it is owed, and the service is left dirty when any of it still is: this saves *a
     * story*, not the project, and reporting clean over another story's unwritten edits is how those
     * edits get lost at quit time.
     */
    public async saveStory(storyId: StoryId): Promise<void> {
        const document = this.getStoryDocument(storyId);
        await this.writeStoryDocument(storyId, document);
        this.markStoryEntrySaved(storyId, document.meta?.updatedAt);
        // Stamps included, unlike the auto-save path: the author asked for this one by name, it is
        // not on a five-second timer, and settling the mirror here costs one small write.
        if (this.libraryIndexDirty || this.libraryStampsDirty) {
            await this.writeLibraryIndex();
        }
        if (this.animationIndexDirty) {
            await this.writeAnimationIndex();
        }
        for (const [animationId, asset] of this.animationAssets.entries()) {
            if (this.dirtyAnimationAssets.has(animationId)) {
                await this.writeAnimationAsset(asset);
            }
        }
        this.setDirty(this.hasPendingWrites());
    }

    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    public async reloadStory(storyId: StoryId): Promise<StoryDocument> {
        this.forgetPending(storyId);
        this.documents.delete(storyId);
        return this.loadStory(storyId);
    }

    /**
     * Throw away every story held in memory and read the library back off the disk.
     *
     * A participant of `WorkspaceReloadService`; see it for why this exists at all. The case that
     * forces it: a story or scene created while the workspace was frozen never reached the disk (the
     * write was refused), but this service kept it, and the next successful save wrote it there.
     *
     * Written read-first: the index is re-read before anything is dropped, so an index that cannot
     * be read leaves the workspace showing the stories it already had - stale but coherent, which
     * half a library is not.
     */
    public async reloadFromDisk(): Promise<void> {
        const previouslyLoaded = [...this.documents.keys()];

        // The working tree was replaced under us - a checkout, a merge, a revision view leaving. The
        // paths have not moved, so nothing else would make this service re-ask whether they are
        // still there.
        this.forgetVerifiedDirs();

        await this.readLibraryFromDisk();
        await this.loadAnimationIndex();

        this.forgetPending();
        this.documents.clear();
        this.documentJson.clear();
        this.animationAssets.clear();
        this.revision = 0;
        this.invalidateSceneContentRevisions();
        this.discardPendingWrites();

        // Re-open what was open, one document at a time. One that cannot be read is left *not
        // loaded* - the state `getStoryDocument` already reports and `flush` already skips over -
        // rather than half-parsed, and it does not stop the other stories coming back.
        const failures: string[] = [];
        for (const storyId of previouslyLoaded) {
            if (!this.getStoryEntry(storyId)) {
                // Never reached the index on disk, so from here on it does not exist. Its editor tab
                // re-resolves to "scene not found"; see `WorkspaceReloadService`.
                continue;
            }
            try {
                await this.loadStory(storyId);
            } catch (error) {
                failures.push(`${storyId} (${error instanceof Error ? error.message : String(error)})`);
            }
        }

        if (failures.length > 0) {
            throw new RendererError(`Could not re-read ${failures.length} story document(s): ${failures.join("; ")}`);
        }
    }

    /**
     * Copies of every loaded story document, for a team project going offline: what this window and
     * its Team server last agreed on, which offline editing is later compared against.
     */
    public snapshotLoadedDocuments(): Record<StoryId, StoryDocument> {
        const copies: Record<StoryId, StoryDocument> = {};
        for (const [storyId, document] of this.documents) {
            // The server's copy: an edit still waiting for it, inside an offline base, would never be replayed.
            copies[storyId] = structuredClone(this.confirmedDocs.get(storyId) ?? document);
        }
        return copies;
    }

    /**
     * Put story documents back as given - a team project taking its offline edits out before it
     * catches up and replays them as operations. Not recorded in the author's undo: nothing the
     * author did is being undone, it is being re-sent.
     */
    public restoreTeamDocuments(stories: Record<StoryId, StoryDocument>): void {
        for (const [storyId, document] of Object.entries(stories)) {
            if (!this.documents.has(storyId)) {
                continue;
            }
            this.forgetPending(storyId);
            this.documents.set(storyId, structuredClone(document));
            this.mutateDocument(storyId, () => undefined);
        }
    }

    /**
     * Replace every story with the files of a version the Team server saved.
     *
     * What a window that does not know where it stands starts from: the library and every story
     * document, parsed through their document specs, written to disk, and drawn. A library with no
     * stories list is treated as empty. Story files the version does not hold are left alone; a
     * library entry with no document in the version is dropped from the library, because the version
     * is the state that counts.
     */
    public async adoptTeamFiles(files: ReadonlyMap<string, string>): Promise<void> {
        const libraryText = files.get(STORY_LIBRARY_PATH);
        if (libraryText === undefined) {
            return;
        }
        const library = parseStoryLibrary(libraryText);
        library.stories ??= [];
        const documents = new Map<StoryId, StoryDocument>();
        for (const entry of library.stories) {
            const text = files.get(storyDocumentPath(entry.id));
            if (text !== undefined) {
                documents.set(entry.id, parseStoryDocument(entry.id, text));
            }
        }
        library.stories = library.stories.filter(entry => documents.has(entry.id));
        this.index = library;
        this.libraryIndexDirty = true;
        this.forgetPending();
        this.documents.clear();
        this.documentJson.clear();
        this.invalidateSceneContentRevisions();
        for (const [storyId, document] of documents) {
            this.forgetPending(storyId);
            this.documents.set(storyId, document);
            this.dirtyDocuments.add(storyId);
        }
        this.revision += 1;
        this.setDirty(true);
        this.events.emit("libraryChanged", library);
        for (const [storyId, document] of documents) {
            this.events.emit("documentChanged", { storyId, document });
        }
        await this.flush();
    }

    /**
     * The library, read from disk the first time and as it stands in memory after that.
     *
     * What the search index, the reference index and the dictionary scan ask for before they walk
     * every story. It must not re-read: the index is saved on a debounce, so a story created a moment
     * ago is in memory and not yet on disk, and a re-read here replaced the library with the copy on
     * disk and dropped that story's pending write - the story vanished from the panel the moment a
     * search index resynced on the change its creation announced. Reading back what the disk holds
     * is {@link reloadFromDisk}'s job, which a replaced working tree calls for.
     */
    public async loadLibrary(): Promise<StoryLibraryIndex> {
        return this.index ?? this.readLibraryFromDisk();
    }

    private async readLibraryFromDisk(): Promise<StoryLibraryIndex> {
        const fs = this.getFileSystem();
        const indexPath = this.getIndexPath();
        const exists = await fs.isFileExists(indexPath);
        if (!exists.ok) {
            throw new RendererError(exists.error.message || "Failed to access story library index");
        }
        if (!exists.data) {
            const created = createEmptyStoryLibraryIndex(new Date().toISOString());
            this.index = created;
            await this.writeLibraryIndex();
            return created;
        }

        const result = await fs.readJSON<StoryLibraryIndex>(indexPath);
        if (!result.ok) {
            if (result.error.code === FsRejectErrorCode.NOT_FOUND) {
                const created = createEmptyStoryLibraryIndex(new Date().toISOString());
                this.index = created;
                await this.writeLibraryIndex();
                return created;
            }
            // Fatal: this runs in `init`, so the throw takes the whole workspace down to the error
            // screen. That screen shows a message and no path, and the path is most of the answer.
            reportWorkspaceAnomaly({
                source: "story",
                operationKey: "workspace.recovery.operations.storyIndexRead",
                path: indexPath,
                error: result.error,
                severity: "fatal",
            });
            throw new RendererError(result.error.message);
        }

        try {
            this.index = normalizeStoryLibraryIndex(result.data, new Date().toISOString());
            this.revision = 0;
            this.invalidateSceneContentRevisions();
            this.discardPendingWrites();
            this.events.emit("libraryChanged", this.index);
            return this.index;
        } catch (error) {
            reportWorkspaceAnomaly({
                source: "story",
                operationKey: "workspace.recovery.operations.storyIndexParse",
                path: indexPath,
                error,
                severity: "fatal",
            });
            throw new RendererError(error instanceof Error ? error.message : String(error));
        }
    }

    public getLibraryIndex(): StoryLibraryIndex {
        if (!this.index) {
            throw new RendererError("Story library not initialized");
        }
        return this.index;
    }

    public onLibraryChanged(handler: (index: StoryLibraryIndex) => void): () => void {
        return this.events.on("libraryChanged", handler);
    }

    public async loadAnimationIndex(): Promise<StoryAnimationIndex> {
        const fs = this.getFileSystem();
        await this.ensureStoryDirs();
        const indexPath = this.getAnimationIndexPath();
        const exists = await fs.isFileExists(indexPath);
        if (!exists.ok) {
            throw new RendererError(exists.error.message || "Failed to access story animation index");
        }
        if (!exists.data) {
            const created = createEmptyStoryAnimationIndex(new Date().toISOString());
            this.animationIndex = created;
            await this.writeAnimationIndex();
            this.events.emit("animationsChanged", created);
            return created;
        }

        const result = await fs.readJSON<StoryAnimationIndex>(indexPath);
        if (!result.ok) {
            if (result.error.code === FsRejectErrorCode.NOT_FOUND) {
                const created = createEmptyStoryAnimationIndex(new Date().toISOString());
                this.animationIndex = created;
                await this.writeAnimationIndex();
                this.events.emit("animationsChanged", created);
                return created;
            }
            throw new RendererError(result.error.message);
        }

        try {
            this.animationIndex = normalizeStoryAnimationIndex(result.data, new Date().toISOString());
            this.events.emit("animationsChanged", this.animationIndex);
            return this.animationIndex;
        } catch (error) {
            throw new RendererError(error instanceof Error ? error.message : String(error));
        }
    }

    public getAnimationIndex(): StoryAnimationIndex {
        if (!this.animationIndex) {
            throw new RendererError("Story animation index not initialized");
        }
        return this.animationIndex;
    }

    public listAnimationAssets(): StoryAnimationIndexEntry[] {
        return [...this.getAnimationIndex().animations];
    }

    public async loadAnimationAsset(animationId: StoryAnimationAssetId): Promise<StoryAnimationAsset> {
        const cached = this.animationAssets.get(animationId);
        if (cached) {
            return cached;
        }
        const entry = this.getAnimationIndex().animations.find(animation => animation.id === animationId);
        if (!entry) {
            throw new RendererError(`Story animation not found: ${animationId}`);
        }
        const result = await this.getFileSystem().readJSON<StoryAnimationAsset>(this.getAnimationAssetPath(animationId));
        if (!result.ok) {
            throw new StoryAnimationReadError(
                result.error.message || `Failed to read story animation: ${entry.name}`,
                result.error.code === FsRejectErrorCode.INVALID_JSON ? ASSET_UNDECODABLE : result.error.code,
                result.error,
            );
        }
        try {
            const asset = normalizeStoryAnimationAsset(result.data, new Date().toISOString());
            this.animationAssets.set(animationId, asset);
            return asset;
        } catch (error) {
            throw new StoryAnimationReadError(error instanceof Error ? error.message : String(error), ASSET_UNDECODABLE, error);
        }
    }

    public getLoadedAnimationAsset(animationId: StoryAnimationAssetId): StoryAnimationAsset | undefined {
        return this.animationAssets.get(animationId);
    }

    public async createAnimationAsset(input: {
        name: string;
        targetKind?: StoryAnimationIndexEntry["targetKind"];
        timeline?: StoryAnimationTimeline;
        sequences?: StoryAnimationSequence[];
        config?: StoryAnimationConfig;
    }): Promise<StoryAnimationAsset> {
        const now = new Date().toISOString();
        const animationId = this.generateUniqueAnimationId();
        const targetKind = input.targetKind ?? "image";
        const asset = createStoryAnimationAsset({
            id: animationId,
            name: this.cleanName(input.name, "Untitled Motion"),
            targetKind,
            timeline: input.timeline,
            sequences: input.sequences,
            config: input.config,
            now,
        });
        const entry = createStoryAnimationIndexEntry({
            id: animationId,
            name: asset.name,
            targetKind,
            documentPath: storyAnimationDocumentRelativePath(animationId),
            now,
        });
        this.animationAssets.set(animationId, asset);
        this.dirtyAnimationAssets.add(animationId);
        this.mutateAnimationIndex(index => {
            index.animations.push(entry);
        });
        return asset;
    }

    public updateAnimationAsset(animationId: StoryAnimationAssetId, updater: (asset: StoryAnimationAsset) => StoryAnimationAsset): StoryAnimationAsset {
        const asset = this.animationAssets.get(animationId);
        if (!asset) {
            throw new RendererError(`Story animation not loaded: ${animationId}`);
        }
        const now = new Date().toISOString();
        const next = normalizeStoryAnimationAsset({
            ...updater(JSON.parse(JSON.stringify(asset)) as StoryAnimationAsset),
            id: animationId,
            schemaVersion: asset.schemaVersion,
            meta: {
                ...asset.meta,
                updatedAt: now,
            },
        }, now);
        this.animationAssets.set(animationId, next);
        this.dirtyAnimationAssets.add(animationId);
        this.mutateAnimationIndex(index => {
            const entry = index.animations.find(animation => animation.id === animationId);
            if (entry) {
                entry.name = next.name;
                entry.targetKind = next.targetKind;
                entry.updatedAt = next.meta?.updatedAt ?? now;
            }
        });
        return next;
    }

    /**
     * Remove a motion asset: its index entry, its cached object, and its file.
     *
     * Asynchronous for the same reason {@link deleteStory} is - the timeline is on disk and may not
     * be loaded, and after the file is gone there is nothing to read. Note the motion editor's own
     * undo stack is keyed by this asset's id and dies with it, so this entry is the only way back.
     */
    public async deleteAnimationAsset(animationId: StoryAnimationAssetId): Promise<boolean> {
        const index = this.getAnimationIndex();
        const position = index.animations.findIndex(animation => animation.id === animationId);
        if (position === -1) {
            return false;
        }
        const storedEntry = JSON.parse(JSON.stringify(index.animations[position])) as StoryAnimationIndexEntry;
        const asset = await this.loadAnimationAsset(animationId).catch(() => null);
        const storedAsset = asset ? JSON.parse(JSON.stringify(asset)) as StoryAnimationAsset : null;

        this.removeAnimationAsset(animationId);

        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label: {
                key: "story.history.deleteAnimation" as TranslationKey,
                params: { name: storedEntry.name },
            },
            undo: async () => {
                if (storedAsset) {
                    const restored = JSON.parse(JSON.stringify(storedAsset)) as StoryAnimationAsset;
                    this.animationAssets.set(animationId, restored);
                    this.dirtyAnimationAssets.add(animationId);
                    await this.writeAnimationAsset(restored);
                }
                this.mutateAnimationIndex(target => {
                    const entry = JSON.parse(JSON.stringify(storedEntry)) as StoryAnimationIndexEntry;
                    if (position <= target.animations.length) {
                        target.animations.splice(position, 0, entry);
                    } else {
                        target.animations.push(entry);
                    }
                });
            },
            redo: () => {
                this.removeAnimationAsset(animationId);
            },
        });
        return true;
    }

    private removeAnimationAsset(animationId: StoryAnimationAssetId): void {
        this.animationAssets.delete(animationId);
        this.dirtyAnimationAssets.delete(animationId);
        this.mutateAnimationIndex(target => {
            target.animations = target.animations.filter(animation => animation.id !== animationId);
        });
        void this.getFileSystem().deleteFile(this.getAnimationAssetPath(animationId)).catch(err => {
            console.warn("[StoryService] failed to delete story animation", err);
        });
    }

    public onAnimationsChanged(handler: (index: StoryAnimationIndex) => void): () => void {
        return this.events.on("animationsChanged", handler);
    }

    public registerPluginAction(registration: StoryPluginActionRegistration, ownerPluginId?: string): () => void {
        const actionId = registration.id.trim();
        if (!actionId) {
            throw new RendererError("Plugin action id is required");
        }
        if (this.pluginActions.has(actionId)) {
            throw new RendererError(`Plugin action already registered: ${actionId}`);
        }
        if (typeof registration.createBlock !== "function") {
            // Refuse at registration rather than at insert. Without this the action reaches the
            // palette and fails only when an author picks it - an error in their hands, about a
            // plugin they did not write, at the one moment they were trying to write a line.
            throw new RendererError(`Plugin action must supply createBlock: ${actionId}`);
        }
        // Refused here for the same reason: a malformed field list would otherwise surface only when
        // the author selects one of the action's rows, as an inspector that fails to draw, and a
        // keyword with a space in it would simply never match.
        const declarationProblem = storyPluginActionParamsProblem(registration.params)
            ?? storyPluginActionKeywordsProblem(registration.keywords);
        if (declarationProblem) {
            throw new RendererError(`Plugin action ${actionId}: ${declarationProblem}`);
        }
        const normalized = { ...registration, id: actionId };
        this.pluginActions.set(actionId, normalized);
        if (ownerPluginId) {
            this.pluginActionOwners.set(actionId, ownerPluginId);
        }
        this.emitPluginActionsChanged();
        return () => {
            this.unregisterPluginAction(actionId);
        };
    }

    public unregisterPluginAction(actionId: string): boolean {
        const id = actionId.trim();
        const removed = this.pluginActions.delete(id);
        this.pluginActionOwners.delete(id);
        if (removed) {
            this.emitPluginActionsChanged();
        }
        return removed;
    }

    public getPluginAction(actionId: string): StoryPluginActionRegistration | undefined {
        return this.pluginActions.get(actionId.trim());
    }

    public listPluginActions(): StoryPluginActionRegistration[] {
        return [...this.pluginActions.values()];
    }

    public onPluginActionsChanged(handler: (actions: StoryPluginActionRegistration[]) => void): () => void {
        return this.events.on("pluginActionsChanged", handler);
    }

    public onDocumentChanged(handler: (event: { storyId: StoryId; document: StoryDocument }) => void): () => void {
        return this.events.on("documentChanged", handler);
    }

    public onDirtyChanged(handler: (dirty: boolean) => void): () => void {
        return this.events.on("dirtyChanged", handler);
    }

    public isDirty(): boolean {
        return this.dirty;
    }

    public getRevision(): number {
        return this.revision;
    }

    /** A new, empty chapter: last, or in front of `beforeChapterId` when that names one. */
    public createChapter(storyId: StoryId, name: string, beforeChapterId: StoryChapterId | null = null): StoryChapter {
        const now = new Date().toISOString();
        const chapter = createStoryChapterModel({
            id: this.getUuidService().generate(),
            name: this.cleanName(name, translate("story.defaultNames.chapter")),
            now,
        });
        if (this.handedToSink(storyId, { op: "create-chapter", chapter, beforeChapterId })) {
            // ⚠ The chapter is NOT in the document. It is returned anyway because the caller may
            // file a scene under it, exactly as `insertBlock` returns a row that has not landed yet:
            // the id is real from this moment, and the record appears when the effect comes back.
            return chapter;
        }
        this.applyChapterCreate(storyId, chapter, beforeChapterId, undefined, undefined);
        return chapter;
    }

    /**
     * Put a chapter in the document, in front of the sibling named or last when that is null.
     *
     * `scenes` and `entry` are what makes this the inverse of {@link deleteChapter}: that deletion
     * takes every scene of the chapter with it and may move the entry, so putting the chapter back
     * has to put those back too - in one mutation, or every other screen draws a chapter whose
     * scenes arrive one at a time.
     */
    private applyChapterCreate(
        storyId: StoryId,
        chapter: StoryChapter,
        beforeChapterId: StoryChapterId | null,
        scenes: readonly StoryScene[] | undefined,
        entry: StorySceneId | undefined,
    ): void {
        // Copies, because the records may have arrived inside a message the sender is still holding
        // - the host keeps every effect it broadcast - and the applier writes them in as they are.
        this.applyOp(storyId, {
            op: "create-chapter",
            chapter: JSON.parse(JSON.stringify(chapter)) as StoryChapter,
            beforeChapterId,
            ...(scenes === undefined ? {} : { scenes: scenes.map(scene => this.cloneScene(scene)) }),
            ...(entry === undefined ? {} : { entry }),
        });
    }

    public renameChapter(storyId: StoryId, chapterId: string, name: string): boolean {
        const trimmed = name.trim();
        if (!trimmed) {
            return false;
        }
        if (this.handedToSink(storyId, { op: "rename-chapter", chapterId, name: trimmed })) {
            // True for the reason `renameScene` returns it: the request stands. Whether the chapter
            // is still there is the session's answer to give, and it gives it as a refusal.
            return true;
        }
        return this.applyChapterName(storyId, chapterId, trimmed);
    }

    private applyChapterName(storyId: StoryId, chapterId: string, trimmed: string): boolean {
        return this.applyOp(storyId, { op: "rename-chapter", chapterId, name: trimmed });
    }

    /**
     * Remove a chapter **and every scene in it**.
     *
     * The cascade is the widest of the structural deletions, which is why it is one operation and
     * one undo step: a run of scene deletions would draw every intermediate document, and taking the
     * chapter back would cost a press per scene.
     */
    public deleteChapter(storyId: StoryId, chapterId: string): boolean {
        if (this.handedToSink(storyId, { op: "delete-chapter", chapterId })) {
            // No snapshot and no project-stack entry: inside a session an undo is the inverse
            // operation, and a whole-structure snapshot restored here would put this machine's
            // outline back over everybody else's work with nothing on any screen reporting it.
            return true;
        }
        const before = this.captureStoryStructure(storyId);
        const name = this.getStoryDocument(storyId).chapters.find(c => c.id === chapterId)?.name ?? "";
        const changed = this.applyChapterDelete(storyId, chapterId);
        if (changed) {
            this.recordStructuralChange(storyId, {
                key: "story.history.deleteChapter" as TranslationKey,
                params: { name },
            }, before);
        }
        return changed;
    }

    private applyChapterDelete(storyId: StoryId, chapterId: string): boolean {
        return this.applyOp(storyId, { op: "delete-chapter", chapterId });
    }

    public moveChapter(storyId: StoryId, chapterId: string, beforeChapterId: string | null): boolean {
        if (this.opSink) {
            // The vocabulary states an order and this method states a hop, so the order the hop
            // would produce has to be worked out before anything moves. Null means there is no such
            // chapter, which is the ordinary path's answer too - and it goes there to give it.
            const chapterIds = this.chapterOrderAfterMove(storyId, chapterId, beforeChapterId);
            if (chapterIds && this.handedToSink(storyId, { op: "reorder-chapters", chapterIds })) {
                // No project-stack entry inside a session; see the same return in `moveScene`.
                return true;
            }
        }
        const before = this.captureStoryStructure(storyId);
        const name = this.getStoryDocument(storyId).chapters.find(chapter => chapter.id === chapterId)?.name ?? "";
        const changed = this.applyChapterMove(storyId, chapterId, beforeChapterId);
        if (changed) {
            this.recordStructuralChange(storyId, {
                key: "story.history.moveChapter" as TranslationKey,
                params: { name },
            }, before);
        }
        return changed;
    }

    private applyChapterMove(storyId: StoryId, chapterId: string, beforeChapterId: string | null): boolean {
        let changed = false;
        this.mutateDocument(storyId, document => {
            const from = document.chapters.findIndex(chapter => chapter.id === chapterId);
            if (from === -1) {
                return;
            }
            const [chapter] = document.chapters.splice(from, 1);
            const to = beforeChapterId
                ? document.chapters.findIndex(item => item.id === beforeChapterId)
                : -1;
            if (to === -1) {
                document.chapters.push(chapter);
            } else {
                document.chapters.splice(to, 0, chapter);
            }
            changed = true;
        });
        return changed;
    }

    /** The chapter order {@link moveChapter} would leave behind, or null when there is no such chapter. */
    private chapterOrderAfterMove(storyId: StoryId, chapterId: string, beforeChapterId: string | null): string[] | null {
        const ids = this.getStoryDocument(storyId).chapters.map(chapter => chapter.id);
        const from = ids.indexOf(chapterId);
        if (from === -1) {
            return null;
        }
        ids.splice(from, 1);
        const to = beforeChapterId ? ids.indexOf(beforeChapterId) : -1;
        if (to === -1) {
            ids.push(chapterId);
        } else {
            ids.splice(to, 0, chapterId);
        }
        return ids;
    }

    /**
     * Put the chapters in the order given.
     *
     * Chapters the order does not name keep their places at the end rather than being dropped: an
     * order written against a document that has since gained a chapter is a stale statement about
     * position, never a request to delete the chapter it says nothing about.
     */
    private applyChapterOrder(storyId: StoryId, chapterIds: readonly string[]): void {
        this.applyOp(storyId, { op: "reorder-chapters", chapterIds });
    }

    /**
     * `beforeSceneId` files the new scene in front of that scene of its chapter (last when it is
     * null, absent or not in that chapter) - the placement itself, rather than a create followed by a
     * move, which would be a second edit and a "Move scene" step of its own.
     */
    public createScene(storyId: StoryId, input: { chapterId?: string; name: string; beforeSceneId?: StorySceneId | null }): StoryScene {
        const now = new Date().toISOString();
        const document = this.getStoryDocument(storyId);
        const scene = createStorySceneModel({
            id: this.getUuidService().generate(),
            name: this.cleanName(input.name, translate("story.defaultNames.scene")),
            runtimeName: this.mintRuntimeName(document, input.name),
            now,
        });
        // Where the scene is filed, resolved here rather than inside the mutation. A session states
        // the destination it settled on, never the rule it settled by: the fallback chapter's id is
        // minted on this machine, and every other machine minting its own would file the scene in a
        // chapter nobody else has.
        const existing = input.chapterId
            ? document.chapters.find(item => item.id === input.chapterId)
            : document.chapters[0];
        const chapter = existing ?? createStoryChapterModel({
            id: this.getUuidService().generate(),
            name: translate("story.defaultNames.firstChapter"),
            now,
        });
        const beforeSceneId = existing && input.beforeSceneId && existing.sceneIds.includes(input.beforeSceneId)
            ? input.beforeSceneId
            : null;
        if (this.handedToSink(storyId, {
            op: "create-scene",
            scene,
            chapterId: chapter.id,
            beforeSceneId,
            ...(existing ? {} : { chapter }),
        })) {
            // ⚠ The scene is NOT in the document. It is returned anyway because the caller opens a
            // tab on it, exactly as `insertBlock` returns a row that has not landed: the tab has
            // somewhere to be as soon as the operation comes back as an effect, which is not now.
            return scene;
        }
        this.applySceneCreate(storyId, scene, chapter.id, beforeSceneId, existing ? undefined : chapter, false);
        return scene;
    }

    /**
     * Run outline edits an agent connected over MCP makes - a chapter, a scene, a name - as one step
     * of undo on the project's stack that takes back exactly what they changed in the outline.
     *
     * Studio's own "new scene" and "new chapter" record nothing (deleting the new one is the author's
     * undo), but an agent's write has to be one Ctrl+Z like any other, and a scene made and then moved
     * into place was two edits, the second a "Move scene" step whose undo moved the new scene instead
     * of removing it. Edits inside `action` record nothing of their own.
     *
     * What the step covers: the scenes and chapters `action` added, the names it gave chapters and
     * scenes that were already there, and the chapters it removed that held no scene. A chapter
     * removed with scenes in it, or a scene removed, is not something this step can put back, and no
     * agent tool runs one inside it.
     *
     * A command over those records rather than {@link recordStructuralChange}'s whole-structure
     * snapshot: that restores every scene's rows too, so undoing it later would take back whatever
     * the author - or the agent - wrote in any scene since. Undo holds each added scene as it stands
     * then - rows the agent wrote into it afterwards included - so redo puts it back whole, where it
     * was. A chapter it added is removed only while no other scene is in it, and a chapter it removed
     * is removed again on redo only while it is still empty.
     */
    public runAgentOutlineStep<T>(storyId: StoryId, label: HistoryLabel, action: () => T): T {
        const history = this.getHistoryService();
        const before = this.getStoryDocument(storyId);
        const sceneNamesBefore = new Map(Object.values(before.scenes).map(scene => [scene.id, scene.name]));
        type HeldChapter = { chapter: StoryChapter; beforeChapterId: StoryChapterId | null };
        // A chapter is a name and a list of scene ids, so holding every one as it stood is cheap.
        const chaptersBefore = new Map<StoryChapterId, HeldChapter>(before.chapters.map((chapter, index) => [chapter.id, {
            chapter: JSON.parse(JSON.stringify(chapter)) as StoryChapter,
            beforeChapterId: before.chapters[index + 1]?.id ?? null,
        }]));
        if (this.opSink !== null) {
            // In a team project the edits go to the server, and the team's undo makes one step of
            // the operations this one call sends (`teamUndo.ts`) - so they are not hidden from it.
            return action();
        }
        const result = history.withoutRecording(action);
        const after = this.getStoryDocument(storyId);
        const addedSceneIds = listSceneIdsInDocumentOrder(after).filter(id => !sceneNamesBefore.has(id));
        const addedChapterIds = after.chapters.map(chapter => chapter.id).filter(id => !chaptersBefore.has(id));
        const removedChapters = [...chaptersBefore.values()].filter(held =>
            held.chapter.sceneIds.length === 0 && !after.chapters.some(chapter => chapter.id === held.chapter.id));
        type Renamed = { id: string; from: string; to: string };
        const renamedChapters: Renamed[] = after.chapters.flatMap(chapter => {
            const was = chaptersBefore.get(chapter.id)?.chapter.name;
            return was !== undefined && was !== chapter.name ? [{ id: chapter.id, from: was, to: chapter.name }] : [];
        });
        const renamedScenes: Renamed[] = Object.values(after.scenes).flatMap(scene => {
            const was = sceneNamesBefore.get(scene.id);
            return was !== undefined && was !== scene.name ? [{ id: scene.id, from: was, to: scene.name }] : [];
        });
        if (
            addedSceneIds.length === 0 && addedChapterIds.length === 0 && removedChapters.length === 0
            && renamedChapters.length === 0 && renamedScenes.length === 0
        ) {
            return result;
        }
        type HeldScene = { scene: StoryScene; chapterId: StoryChapterId | null; beforeSceneId: StorySceneId | null; entry: boolean };
        let heldScenes: HeldScene[] = [];
        let heldChapters: HeldChapter[] = [];
        const take = () => {
            for (const renamed of renamedChapters) {
                this.applyChapterName(storyId, renamed.id, renamed.from);
            }
            for (const renamed of renamedScenes) {
                this.applySceneName(storyId, renamed.id, renamed.from);
            }
            const document = this.getStoryDocument(storyId);
            heldScenes = addedSceneIds.flatMap(id => {
                const scene = document.scenes[id];
                if (!scene) {
                    return [];
                }
                const chapter = document.chapters.find(item => item.sceneIds.includes(id));
                const at = chapter ? chapter.sceneIds.indexOf(id) : -1;
                return [{
                    scene: this.cloneScene(scene),
                    chapterId: chapter?.id ?? null,
                    beforeSceneId: chapter?.sceneIds[at + 1] ?? null,
                    entry: document.entrySceneId === id,
                }];
            });
            for (const held of heldScenes) {
                this.applySceneDelete(storyId, held.scene.id);
            }
            const remaining = this.getStoryDocument(storyId);
            heldChapters = addedChapterIds.flatMap(id => {
                const index = remaining.chapters.findIndex(chapter => chapter.id === id);
                if (index < 0 || remaining.chapters[index].sceneIds.length > 0) {
                    return [];
                }
                return [{
                    chapter: JSON.parse(JSON.stringify(remaining.chapters[index])) as StoryChapter,
                    beforeChapterId: remaining.chapters[index + 1]?.id ?? null,
                }];
            });
            for (const held of heldChapters) {
                this.applyChapterDelete(storyId, held.chapter.id);
            }
            // Back to front, so each record's neighbour is already in place when it is put back.
            for (const held of [...removedChapters].reverse()) {
                this.applyChapterCreate(storyId, held.chapter, held.beforeChapterId, undefined, undefined);
            }
        };
        const put = () => {
            for (const held of removedChapters) {
                const chapter = this.getStoryDocument(storyId).chapters.find(item => item.id === held.chapter.id);
                if (chapter && chapter.sceneIds.length === 0) {
                    this.applyChapterDelete(storyId, held.chapter.id);
                }
            }
            for (const held of [...heldChapters].reverse()) {
                this.applyChapterCreate(storyId, held.chapter, held.beforeChapterId, undefined, undefined);
            }
            for (const held of [...heldScenes].reverse()) {
                this.applySceneCreate(storyId, this.cloneScene(held.scene), held.chapterId, held.beforeSceneId, undefined, held.entry);
            }
            for (const renamed of renamedChapters) {
                this.applyChapterName(storyId, renamed.id, renamed.to);
            }
            for (const renamed of renamedScenes) {
                this.applySceneName(storyId, renamed.id, renamed.to);
            }
        };
        history.pushCommand(projectHistoryScope(), {
            label,
            undo: () => (this.opSink ? this.sendStepThroughSink(storyId, take) : take()),
            redo: () => (this.opSink ? this.sendStepThroughSink(storyId, put) : put()),
        });
        return result;
    }

    /**
     * Put a scene in the document, filed in one chapter.
     *
     * `chapter` is the one to make first when the id names none - the case a story with no chapters
     * at all is in. `entry` forces the pointer rather than deriving it, which is what an inverse of
     * {@link deleteScene} needs: by the time an undo runs, the entry is somewhere else and nothing
     * in the document says where it was.
     */
    private applySceneCreate(
        storyId: StoryId,
        scene: StoryScene,
        chapterId: StoryChapterId | null,
        beforeSceneId: StorySceneId | null,
        chapter: StoryChapter | undefined,
        entry: boolean,
    ): void {
        this.applyOp(storyId, {
            op: "create-scene",
            scene,
            chapterId,
            beforeSceneId,
            // A copy: the applier files the chapter into the document as it is.
            ...(chapter === undefined ? {} : { chapter: JSON.parse(JSON.stringify(chapter)) as StoryChapter }),
            entry,
        });
    }

    public renameScene(storyId: StoryId, sceneId: StorySceneId, name: string): boolean {
        const trimmed = name.trim();
        if (!trimmed) {
            return false;
        }
        if (this.handedToSink(storyId, { op: "rename-scene", sceneId, name: trimmed })) {
            // True for the reason `renameStory` returns it: the request stands. Whether the scene is
            // still there is the session's answer to give, and it gives it as a refusal.
            return true;
        }
        return this.applySceneName(storyId, sceneId, trimmed);
    }

    private applySceneName(storyId: StoryId, sceneId: StorySceneId, trimmed: string): boolean {
        return this.applyOp(storyId, { op: "rename-scene", sceneId, name: trimmed });
    }

    // -----------------------------------------------------------------------
    // Variable declarations (schema v6: a declaration ROW is the variable)
    //
    // These keep the pre-v6 method names so the panel and editor did not have to move, but they are
    // block operations now: creating declares a row at the top of the owning scene, edits mutate the
    // row's payload, and delete removes the row - which IS deleting the variable. Undo rides the
    // ordinary scene history like any other block edit.
    // -----------------------------------------------------------------------

    public createSceneVariable(
        storyId: StoryId,
        sceneId: StorySceneId,
        input: { name: string; valueType: StoryVariableValueType; defaultValue?: StoryLiteralValue },
    ): StorySceneVariableDefinition | null {
        return this.createDeclaration(storyId, sceneId, "scene", input);
    }

    public renameSceneVariable(storyId: StoryId, _sceneId: StorySceneId, variableId: string, name: string): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.name = this.cleanName(name, payload.name);
        });
    }

    public retypeSceneVariable(storyId: StoryId, _sceneId: StorySceneId, variableId: string, valueType: StoryVariableValueType): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.valueType = valueType;
            payload.defaultValue = undefined;
        });
    }

    public setSceneVariableDefault(storyId: StoryId, _sceneId: StorySceneId, variableId: string, value: StoryLiteralValue): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.defaultValue = value;
        });
    }

    public deleteSceneVariable(storyId: StoryId, _sceneId: StorySceneId, variableId: string): boolean {
        return this.deleteDeclaration(storyId, variableId);
    }

    public createSavedVariable(
        storyId: StoryId,
        input: { name: string; valueType: StoryVariableValueType; defaultValue?: StoryLiteralValue },
    ): StorySavedVariableDefinition | null {
        const document = this.getStoryDocument(storyId);
        // Where a saved variable's declaration row lands. Falling back to key order would move a new
        // variable's row into an arbitrary scene once the record is rewritten, so it follows the
        // author's scene order instead.
        const homeSceneId = document.entrySceneId && document.scenes[document.entrySceneId]
            ? document.entrySceneId
            : listSceneIdsInDocumentOrder(document)[0];
        return homeSceneId ? this.createDeclaration(storyId, homeSceneId, "saved", input) : null;
    }

    public renameSavedVariable(storyId: StoryId, variableId: string, name: string): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.name = this.cleanName(name, payload.name);
        });
    }

    public retypeSavedVariable(storyId: StoryId, variableId: string, valueType: StoryVariableValueType): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.valueType = valueType;
            payload.defaultValue = undefined;
        });
    }

    public setSavedVariableDefault(storyId: StoryId, variableId: string, value: StoryLiteralValue): boolean {
        return this.updateDeclaration(storyId, variableId, payload => {
            payload.defaultValue = value;
        });
    }

    public deleteSavedVariable(storyId: StoryId, variableId: string): boolean {
        return this.deleteDeclaration(storyId, variableId);
    }

    /**
     * Delete a declaration row by id whatever scope it declares - the scope-agnostic name for what
     * `deleteSceneVariable` / `deleteSavedVariable` already do.
     *
     * It exists for the `/save` + `/global` retirement pass (`storyDeclarationMigration`), which
     * removes rows of both project scopes and has no business calling the *saved* method to delete a
     * *persistent* row. The scope-named methods stay because the panels that call them are scoped,
     * and a caller that knows the scope should say so.
     *
     * Rides the ordinary document dirty/autosave path and pushes nothing onto the undo history,
     * which is what the migration needs: an undo step holding a pre-migration document would restore
     * the row while its registry entry stayed, i.e. re-create the duplicate the pass just removed.
     */
    public deleteDeclarationRow(storyId: StoryId, variableId: string): boolean {
        return this.deleteDeclaration(storyId, variableId);
    }

    // -----------------------------------------------------------------------
    // Scene Snapshots (变量快照): named per-scene sets of variable override values, used to launch a
    // row-precise Dev Mode preview under conditions the editor cannot analyse statically. Stored on
    // the scene (authoring data, not runtime); edits ride the ordinary document history.
    // -----------------------------------------------------------------------

    public listSceneSnapshots(storyId: StoryId, sceneId: StorySceneId): StorySceneSnapshot[] {
        try {
            return this.getStoryDocument(storyId).scenes[sceneId]?.sceneSnapshots ?? [];
        } catch {
            return [];
        }
    }

    public createSceneSnapshot(storyId: StoryId, sceneId: StorySceneId, name: string): string | null {
        const id = this.getUuidService().generate();
        const held = this.getStoryDocument(storyId).scenes[sceneId];
        if (!held) {
            return null;
        }
        const snapshot: StorySceneSnapshot = { id, name: name.trim() || "Snapshot", values: {} };
        if (this.statedSnapshots(storyId, sceneId, [...(held.sceneSnapshots ?? []), snapshot])) {
            // The id is real from this moment even though the row is not in the document yet, with
            // `insertBlock`'s block: the panel selects the snapshot it just asked for.
            return id;
        }
        let created: string | null = null;
        this.mutateDocument(storyId, document => {
            const scene = document.scenes[sceneId];
            if (!scene) return;
            scene.sceneSnapshots = [...(scene.sceneSnapshots ?? []), snapshot];
            created = id;
        });
        return created;
    }

    /**
     * Hand the scene's whole snapshot list to the sink, as it will stand.
     *
     * One place, because five gestures state it and five spellings of one list are five chances for
     * them to disagree about what a snapshot edit IS. See `LiveStoryOp`'s `set-scene-snapshots`.
     */
    private statedSnapshots(
        storyId: StoryId,
        sceneId: StorySceneId,
        snapshots: readonly StorySceneSnapshot[],
    ): boolean {
        return this.handedToSink(storyId, { op: "set-scene-snapshots", sceneId, snapshots });
    }

    private applySceneSnapshots(
        storyId: StoryId,
        sceneId: StorySceneId,
        snapshots: readonly StorySceneSnapshot[],
    ): boolean {
        return this.applyOp(storyId, { op: "set-scene-snapshots", sceneId, snapshots });
    }

    // -----------------------------------------------------------------------
    // The scene's layer stack (v30): which layers its stage is built from, front to back, and how
    // much of the camera's movement each follows. One mutator over the whole stack, for the reason
    // `set-scene-snapshots` has one: every gesture on the stack is a new stack.
    // -----------------------------------------------------------------------

    /**
     * Put the scene's layer stack as `layers` states it, normalized - the stack the stage can have, and
     * none at all when that is the stack every scene starts with. False when the scene is gone or the
     * stack is the one it already has.
     */
    public setSceneLayers(storyId: StoryId, sceneId: StorySceneId, layers: readonly StorySceneLayer[]): boolean {
        const held = this.getStoryDocument(storyId).scenes[sceneId];
        if (!held) {
            return false;
        }
        const next = normalizeSceneLayerStack(layers);
        if (sameSceneLayerStack(next, sceneLayerStack(held))) {
            return false;
        }
        const stated = isDefaultSceneLayerStack(next) ? [] : next;
        if (this.handedToSink(storyId, { op: "set-scene-layers", sceneId, layers: stated })) {
            return true;
        }
        return this.applySceneLayers(storyId, sceneId, stated);
    }

    private applySceneLayers(storyId: StoryId, sceneId: StorySceneId, layers: readonly StorySceneLayer[]): boolean {
        // A copy, because the stack may have arrived inside a message the sender still holds.
        return this.applyOp(storyId, {
            op: "set-scene-layers",
            sceneId,
            layers: structuredClone(layers) as StorySceneLayer[],
        });
    }

    public renameSceneSnapshot(storyId: StoryId, sceneId: StorySceneId, snapshotId: string, name: string): boolean {
        const trimmed = name.trim();
        if (!trimmed) return false;
        return this.mutateSceneSnapshot(storyId, sceneId, snapshotId, snapshot => {
            snapshot.name = trimmed;
        });
    }

    public deleteSceneSnapshot(storyId: StoryId, sceneId: StorySceneId, snapshotId: string): boolean {
        const held = this.getStoryDocument(storyId).scenes[sceneId]?.sceneSnapshots;
        if (held) {
            const next = held.filter(snapshot => snapshot.id !== snapshotId);
            if (next.length !== held.length && this.statedSnapshots(storyId, sceneId, next)) {
                return true;
            }
        }
        let changed = false;
        this.mutateDocument(storyId, document => {
            const scene = document.scenes[sceneId];
            if (!scene?.sceneSnapshots) return;
            const next = scene.sceneSnapshots.filter(snapshot => snapshot.id !== snapshotId);
            if (next.length === scene.sceneSnapshots.length) return;
            scene.sceneSnapshots = next;
            changed = true;
        });
        return changed;
    }

    public setSceneSnapshotValue(
        storyId: StoryId,
        sceneId: StorySceneId,
        snapshotId: string,
        refKey: string,
        value: StoryLiteralValue,
    ): boolean {
        return this.mutateSceneSnapshot(storyId, sceneId, snapshotId, snapshot => {
            snapshot.values = { ...snapshot.values, [refKey]: value };
        });
    }

    public clearSceneSnapshotValue(storyId: StoryId, sceneId: StorySceneId, snapshotId: string, refKey: string): boolean {
        return this.mutateSceneSnapshot(storyId, sceneId, snapshotId, snapshot => {
            const next = { ...snapshot.values };
            delete next[refKey];
            snapshot.values = next;
        });
    }

    private mutateSceneSnapshot(
        storyId: StoryId,
        sceneId: StorySceneId,
        snapshotId: string,
        mutate: (snapshot: StorySceneSnapshot) => void,
    ): boolean {
        const held = this.getStoryDocument(storyId).scenes[sceneId]?.sceneSnapshots;
        if (held?.some(entry => entry.id === snapshotId)) {
            // The list as it will stand, worked out on a copy: the operation states the whole list,
            // so the edit has to be performed somewhere before it can be described.
            const next = held.map(entry => {
                const copy: StorySceneSnapshot = { ...entry, values: { ...entry.values } };
                if (copy.id === snapshotId) {
                    mutate(copy);
                }
                return copy;
            });
            if (this.statedSnapshots(storyId, sceneId, next)) {
                return true;
            }
        }
        let changed = false;
        this.mutateDocument(storyId, document => {
            const snapshot = document.scenes[sceneId]?.sceneSnapshots?.find(entry => entry.id === snapshotId);
            if (!snapshot) return;
            mutate(snapshot);
            changed = true;
        });
        return changed;
    }

    private createDeclaration(
        storyId: StoryId,
        sceneId: StorySceneId,
        scope: StoryVariableScope,
        input: { name: string; valueType: StoryVariableValueType; defaultValue?: StoryLiteralValue },
    ): StorySceneVariableDefinition | null {
        const id = this.getUuidService().generate();
        const held = this.getStoryDocument(storyId).scenes[sceneId];
        if (!held) {
            return null;
        }
        const block: StoryDeclarationBlock = {
            id,
            kind: "declaration",
            parentId: null,
            childrenIds: [],
            payload: {
                scope,
                name: this.cleanName(input.name, "variable"),
                valueType: input.valueType,
                defaultValue: input.defaultValue,
                storageKey: id,
            },
        };
        const definition: StorySceneVariableDefinition = {
            id,
            name: block.payload.name,
            valueType: block.payload.valueType,
            defaultValue: block.payload.defaultValue,
            storageKey: id,
        };
        // A declaration IS a row, so it travels as one - the vocabulary needs no verb of its own.
        // It goes through the sink like every other insert; without that it would be a row written
        // into this document and into nobody else's.
        if (this.handedToSink(storyId, {
            op: "insert-block",
            sceneId,
            block,
            target: { parentId: null, beforeBlockId: held.rootBlockIds[0] ?? null },
        })) {
            return definition;
        }
        let created: StorySceneVariableDefinition | null = null;
        this.mutateDocument(storyId, document => {
            const scene = document.scenes[sceneId];
            if (!scene) return;
            insertBlockInScene(scene, block, { parentId: null, beforeBlockId: scene.rootBlockIds[0] ?? null });
            created = definition;
        });
        return created;
    }

    /** Saved/persistent declarations may sit in any scene, so lookups search the whole document. */
    private updateDeclaration(storyId: StoryId, variableId: string, mutate: (payload: StoryDeclarationPayload) => void): boolean {
        const held = findDeclarationBlock(this.getStoryDocument(storyId), variableId);
        if (held) {
            // The payload as it will stand, worked out on a copy so the row can travel as an
            // ordinary `update-block`: a declaration is a row, and a row already has a verb.
            const nextPayload = { ...held.block.payload };
            mutate(nextPayload);
            if (this.handedToSink(storyId, {
                op: "update-block",
                sceneId: held.sceneId,
                blockId: variableId,
                payload: nextPayload,
            })) {
                return true;
            }
        }
        let changed = false;
        this.mutateDocument(storyId, document => {
            const found = findDeclarationBlock(document, variableId);
            if (!found) return;
            // Reassign the payload rather than mutating it in place, so a fresh reference marks the edit:
            // `updateBlockPayload` (the other write path) already reassigns, and the inspector bridge's
            // republish gate compares payload identity — an in-place mutation would slip past it,
            // leaving an open declaration inspector stale after a rename/retype from the Variables panel.
            const nextPayload = { ...found.block.payload };
            mutate(nextPayload);
            found.block.payload = nextPayload;
            changed = true;
        });
        return changed;
    }

    private deleteDeclaration(storyId: StoryId, variableId: string): boolean {
        const held = findDeclarationBlock(this.getStoryDocument(storyId), variableId);
        if (held && this.handedToSink(storyId, {
            op: "delete-block",
            sceneId: held.sceneId,
            blockId: variableId,
        })) {
            return true;
        }
        let changed = false;
        this.mutateDocument(storyId, document => {
            const found = findDeclarationBlock(document, variableId);
            if (!found) return;
            deleteBlockFromScene(document.scenes[found.sceneId], variableId);
            changed = true;
        });
        return changed;
    }

    public updateScene(storyId: StoryId, sceneId: StorySceneId, patch: StorySceneUpdate): boolean {
        const document = this.getStoryDocument(storyId);
        const current = document.scenes[sceneId];
        if (!current) {
            return false;
        }

        const nextName = patch.name !== undefined ? this.cleanName(patch.name, current.name || "Untitled Scene") : current.name;
        const nextDescription = patch.description !== undefined ? patch.description.trim() : current.description ?? "";
        const nextBackgroundAssetId = patch.defaultBackgroundAssetId !== undefined
            ? this.cleanOptionalString(patch.defaultBackgroundAssetId ?? "")
            : current.defaultBackgroundAssetId;
        const currentBackgroundAssetId = current.defaultBackgroundAssetId ?? undefined;
        // The whole record is replaced, never merged: a partial merge would make "clear the volume"
        // unexpressible, and the caller already holds the record it is editing.
        const nextBgm = patch.bgm !== undefined
            ? (patch.bgm && this.cleanOptionalString(patch.bgm.assetId) ? patch.bgm : undefined)
            : current.bgm;

        const hasNameChange = patch.name !== undefined && nextName !== current.name;
        const hasDescriptionChange = patch.description !== undefined && nextDescription !== (current.description ?? "");
        const hasBackgroundChange = patch.defaultBackgroundAssetId !== undefined && nextBackgroundAssetId !== currentBackgroundAssetId;
        const hasBgmChange = patch.bgm !== undefined
            && JSON.stringify(nextBgm ?? null) !== JSON.stringify(current.bgm ?? null);
        if (!hasNameChange && !hasDescriptionChange && !hasBackgroundChange && !hasBgmChange) {
            return false;
        }

        // The fields as they will stand, built before anything is written. A session states the
        // result rather than the patch, for the reason `update-block` carries a whole payload: the
        // panel commits these four together, and a receiver resolving a patch against its own copy
        // would be answering a question the sender already answered.
        const fields: LiveSceneFields = {
            name: nextName,
            // Pinned to what the scene compiles under now, never derived from the new name: a rename
            // must not move the scene's variables. See `applySceneName`.
            runtimeName: hasNameChange ? sceneRuntimeName(current) : current.runtimeName,
            ...(hasDescriptionChange
                ? { description: nextDescription }
                : current.description === undefined ? {} : { description: current.description }),
            ...(nextBackgroundAssetId === undefined ? {} : { defaultBackgroundAssetId: nextBackgroundAssetId }),
            ...(nextBgm === undefined ? {} : { bgm: nextBgm }),
        };
        if (this.handedToSink(storyId, { op: "update-scene", sceneId, fields })) {
            // True because the request stands, with `renameScene`. Whether the scene is still there
            // is the session's answer to give, and it gives it as a refusal.
            return true;
        }
        this.applySceneFields(storyId, sceneId, fields);
        return true;
    }

    /**
     * Write a scene's own fields, whole.
     *
     * Whole rather than a patch because that is what the operation carries, and because an absent
     * field has to CLEAR one: a description the author emptied and a background they removed are
     * both states the document spells as no key at all.
     */
    private applySceneFields(storyId: StoryId, sceneId: StorySceneId, fields: LiveSceneFields): void {
        this.applyOp(storyId, { op: "update-scene", sceneId, fields });
    }

    public deleteScene(storyId: StoryId, sceneId: StorySceneId): boolean {
        if (this.handedToSink(storyId, { op: "delete-scene", sceneId })) {
            // No snapshot and no project-stack entry, with `deleteChapter`: inside a session an undo
            // is the inverse operation, and a whole-structure snapshot restored here would put this
            // machine's outline back over everybody else's work with nothing reporting it.
            return true;
        }
        const before = this.captureStoryStructure(storyId);
        const name = this.getStoryDocument(storyId).scenes[sceneId]?.name ?? "";
        const changed = this.applySceneDelete(storyId, sceneId);
        if (changed) {
            this.recordStructuralChange(storyId, {
                key: "story.history.deleteScene" as TranslationKey,
                params: { name },
            }, before);
        }
        return changed;
    }

    private applySceneDelete(storyId: StoryId, sceneId: StorySceneId): boolean {
        return this.applyOp(storyId, { op: "delete-scene", sceneId });
    }

    public moveScene(storyId: StoryId, sceneId: StorySceneId, target: { chapterId: string; beforeSceneId?: string | null }): boolean {
        const beforeSceneId = target.beforeSceneId ?? null;
        if (this.handedToSink(storyId, {
            op: "move-scene",
            sceneId,
            chapterId: target.chapterId,
            beforeSceneId,
        })) {
            // No project-stack entry inside a session, for `deleteChapter`'s reason: an undo there
            // is the inverse operation, and a whole-structure snapshot restored here would put this
            // machine's outline back over everybody else's work with nothing on screen saying so.
            return true;
        }
        const before = this.captureStoryStructure(storyId);
        const name = this.getStoryDocument(storyId).scenes[sceneId]?.name ?? "";
        const changed = this.applySceneMove(storyId, sceneId, target.chapterId, beforeSceneId);
        if (changed) {
            this.recordStructuralChange(storyId, {
                key: "story.history.moveScene" as TranslationKey,
                params: { name },
            }, before);
        }
        return changed;
    }

    private applySceneMove(
        storyId: StoryId,
        sceneId: StorySceneId,
        chapterId: StoryChapterId | null,
        beforeSceneId: StorySceneId | null,
    ): boolean {
        return this.applyOp(storyId, { op: "move-scene", sceneId, chapterId, beforeSceneId });
    }

    public setEntryScene(storyId: StoryId, sceneId: StorySceneId | undefined): void {
        if (this.handedToSink(storyId, { op: "set-entry-scene", sceneId: sceneId ?? null })) {
            // Whether the scene is still there is not this machine's question to answer once the
            // sink has it: the answer comes back as an effect or as a refusal naming the scene.
            return;
        }
        this.applyEntryScene(storyId, sceneId);
    }

    private applyEntryScene(storyId: StoryId, sceneId: StorySceneId | undefined): void {
        this.applyOp(storyId, { op: "set-entry-scene", sceneId: sceneId ?? null });
    }

    public insertBlock(storyId: StoryId, sceneId: StorySceneId, block: StoryBlock, target: BlockTarget): StoryBlock {
        if (this.handedToSink(storyId, { op: "insert-block", sceneId, block, target })) {
            // ⚠ The row is NOT in the document. It is still returned because the caller places the
            // caret with it, and the caret has somewhere to be as soon as the row appears - which is
            // when the operation comes back as an effect, not now.
            return block;
        }
        this.applyBlockInsert(storyId, sceneId, block, target);
        return block;
    }

    private applyBlockInsert(storyId: StoryId, sceneId: StorySceneId, block: StoryBlock, target: BlockTarget): void {
        this.applyOp(storyId, { op: "insert-block", sceneId, block, target });
    }

    /**
     * Add many blocks, in the order given, as ONE mutation.
     *
     * What a paste and a duplicate are. The list is a flattened tree - a container before the rows
     * inside it - so an entry may name another entry of the same batch as its parent or its
     * neighbour. One mutation is one `documentChanged`, one revision and one save, which is what
     * {@link updateBlocks} exists for as well; inside a live session it is also one operation, one
     * effect, and **one undo press** for the whole gesture.
     *
     * `derived` is what the batch derives rather than what it changes - the translations and takes a
     * paste re-keys onto the ids it has just minted. See {@link StoryOpSink.handle}.
     */
    public insertBlocks(
        storyId: StoryId,
        sceneId: StorySceneId,
        inserts: readonly { block: StoryBlock; target: BlockTarget }[],
        derived?: LiveDerived,
    ): void {
        if (inserts.length === 0) {
            return;
        }
        if (this.handedToSink(storyId, { op: "insert-blocks", sceneId, inserts }, derived)) {
            return;
        }
        this.applyBlockInserts(storyId, sceneId, inserts);
    }

    private applyBlockInserts(
        storyId: StoryId,
        sceneId: StorySceneId,
        inserts: readonly { block: StoryBlock; target: BlockTarget }[],
    ): void {
        this.applyOp(storyId, { op: "insert-blocks", sceneId, inserts });
    }

    public updateBlock(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, payload: StoryBlock["payload"]): void {
        if (this.handedToSink(storyId, { op: "update-block", sceneId, blockId, payload })) {
            return;
        }
        this.applyBlockPayload(storyId, sceneId, blockId, payload);
    }

    private applyBlockPayload(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, payload: StoryBlock["payload"]): void {
        this.applyOp(storyId, { op: "update-block", sceneId, blockId, payload });
    }

    /**
     * Write many blocks' payloads, across any number of scenes, as ONE mutation.
     *
     * {@link mutateDocument} emits `documentChanged` every time it runs, and the story editor
     * re-renders its visible rows on each emit. Looping {@link updateBlock} therefore costs a full
     * editor repaint per row - fine for the two or three rows an editing gesture touches, and
     * seconds of synchronous React for the two hundred a project-wide replace touches. One mutation
     * means one event, one revision and one save for the whole sweep.
     */
    public updateBlocks(
        storyId: StoryId,
        edits: readonly { sceneId: StorySceneId; blockId: StoryBlockId; payload: StoryBlock["payload"] }[],
    ): void {
        if (edits.length === 0) {
            return;
        }
        if (this.handedToSink(storyId, { op: "update-blocks", edits })) {
            return;
        }
        this.applyBlockPayloads(storyId, edits);
    }

    private applyBlockPayloads(
        storyId: StoryId,
        edits: readonly { sceneId: StorySceneId; blockId: StoryBlockId; payload: StoryBlock["payload"] }[],
    ): void {
        this.applyOp(storyId, { op: "update-blocks", edits });
    }

    public deleteBlock(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId): void {
        if (this.handedToSink(storyId, { op: "delete-block", sceneId, blockId })) {
            return;
        }
        this.applyBlockDelete(storyId, sceneId, blockId);
    }

    private applyBlockDelete(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId): void {
        this.applyOp(storyId, { op: "delete-block", sceneId, blockId });
    }

    /**
     * Remove many rows, as ONE mutation. Deleting a selection is one gesture.
     *
     * An id already gone by the time its turn comes is not an error: a container takes the rows
     * inside it, so a batch naming both removes the container first and finds the child gone.
     */
    public deleteBlocks(storyId: StoryId, sceneId: StorySceneId, blockIds: readonly StoryBlockId[]): void {
        if (blockIds.length === 0) {
            return;
        }
        if (this.handedToSink(storyId, { op: "delete-blocks", sceneId, blockIds })) {
            return;
        }
        this.applyBlockDeletes(storyId, sceneId, blockIds);
    }

    private applyBlockDeletes(storyId: StoryId, sceneId: StorySceneId, blockIds: readonly StoryBlockId[]): void {
        this.applyOp(storyId, { op: "delete-blocks", sceneId, blockIds });
    }

    /** Set or clear a block's compiled-out flag (schema v7). Clearing deletes the field so an enabled block stays clean. */
    public setBlockDisabled(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, disabled: boolean): void {
        if (this.handedToSink(storyId, { op: "set-block-disabled", sceneId, blockId, disabled })) {
            return;
        }
        this.applyBlockDisabled(storyId, sceneId, blockId, disabled);
    }

    private applyBlockDisabled(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, disabled: boolean): void {
        this.applyOp(storyId, { op: "set-block-disabled", sceneId, blockId, disabled });
    }

    /**
     * Put a whole scene in the document, rows and all.
     *
     * ⚠ **Refused while a session owns the story.** A whole scene written over the server's copy is
     * whole-scene last-writer-wins: every row somebody else changed while the buffer sat open would be
     * put back. The surfaces that commit a whole scene (a script import, a NarraLang commit, a history
     * restore, an agent's write) go through {@link commitSceneReplacement} instead, which in a session
     * sends only what changed from the scene the edit was made from. This refusal is what is left for
     * a caller that states a scene with no base - the scene editor's own snapshot undo, which a team
     * project does not record. False means nothing was written.
     */
    public replaceScene(storyId: StoryId, sceneId: StorySceneId, scene: StoryScene): boolean {
        if (this.opSink !== null) {
            return false;
        }
        this.mutateDocument(storyId, document => {
            this.getSceneOrThrow(document, sceneId);
            document.scenes[sceneId] = this.cloneScene({ ...scene, id: sceneId });
        });
        return true;
    }

    /**
     * A counter for one scene, bumped only when that scene's own content changed.
     *
     * {@link getRevision} moves on every edit to any story, so it cannot tell an agent whether the
     * scene it read is still the scene on screen. This compares the scene itself - by signature,
     * not by asking every mutator to declare what it touched, which is the same choice the
     * interface's per-surface counters make (`uiDocumentContentRevisions`). Zero for a scene that is
     * not loaded or does not exist.
     */
    public getSceneContentRevision(storyId: StoryId, sceneId: StorySceneId): number {
        const key = `${storyId}\u0000${sceneId}`;
        const cached = this.sceneContentRevisions.get(key);
        if (cached && cached.seenAt === this.revision) {
            return cached.content;
        }
        const scene = this.documents.get(storyId)?.scenes[sceneId];
        if (!scene) {
            return cached?.content ?? 0;
        }
        const signature = JSON.stringify(scene);
        if (cached && cached.signature === signature) {
            cached.seenAt = this.revision;
            return cached.content;
        }
        const content = (cached?.content ?? 0) + 1;
        this.sceneContentRevisions.set(key, { seenAt: this.revision, signature, content });
        return content;
    }

    private invalidateSceneContentRevisions(): void {
        for (const entry of this.sceneContentRevisions.values()) {
            entry.seenAt = -1;
            entry.signature = "";
        }
    }

    /**
     * Commit a whole-scene edit with the scene's own undo scope, including when its editor is closed.
     *
     * While a team project's server (or a live session) owns the story, the edit goes out instead as
     * the operations that turn `base` - the scene the edit was made from - into `scene`
     * ({@link sendSceneThroughSession}), and the team's own undo records it. Without `base` the scene
     * as it stands is the base.
     */
    public commitSceneReplacement(
        storyId: StoryId,
        sceneId: StorySceneId,
        scene: StoryScene,
        historyEntry: HistoryPushRequest,
        base?: StoryScene,
        draft?: ScriptDraft,
    ): boolean {
        const current = this.getStoryDocument(storyId).scenes[sceneId];
        if (!current) {
            return false;
        }
        if (this.opSink !== null) {
            return this.sendSceneThroughSession(storyId, sceneId, scene, base, draft);
        }
        const history = this.getHistoryService();
        const scope = storySceneHistoryScope(storyId, sceneId);
        if (history.checkpoint(scope, historyEntry)) {
            return this.replaceScene(storyId, sceneId, scene);
        }
        const before = this.cloneScene(current);
        const after = this.cloneScene({ ...scene, id: sceneId });
        if (!this.replaceScene(storyId, sceneId, after)) {
            return false;
        }
        history.pushCommand(scope, {
            ...historyEntry,
            undo: () => {
                if (this.opSink) {
                    this.restoreStructureThroughSink(storyId, { scenes: { [sceneId]: after } }, { scenes: { [sceneId]: before } }, "undo", "scenes");
                    return;
                }
                this.replaceScene(storyId, sceneId, before);
            },
            redo: () => {
                if (this.opSink) {
                    this.restoreStructureThroughSink(storyId, { scenes: { [sceneId]: before } }, { scenes: { [sceneId]: after } }, "redo", "scenes");
                    return;
                }
                this.replaceScene(storyId, sceneId, after);
            },
        });
        return true;
    }

    /** True while a team project's server (or a live session) owns this window's story edits. */
    public hasOperationSink(): boolean {
        return this.opSink !== null;
    }

    public scriptDraft(storyId: StoryId, sceneId: StorySceneId) {
        return this.scriptDrafts.get(`${storyId}\u0000${sceneId}`);
    }

    /** Refused text from a replaced document is available for copying alongside the current script. */
    public watchScriptRecoveries(storyId: StoryId, sceneId: StorySceneId, show: (items: ScriptRecovery[]) => void) {
        const key = `${storyId}\u0000${sceneId}`;
        const refresh = () => show(Array.from(this.scriptRecoveries.get(key) ?? [], text => ({
            text,
            dismiss: () => {
                const items = this.scriptRecoveries.get(key);
                if (!items?.delete(text)) return;
                if (!items.size) this.scriptRecoveries.delete(key);
                this.events.emit("scriptRecoveryChanged", key);
            },
        })));
        refresh();
        return this.events.on("scriptRecoveryChanged", changed => {
            if (changed === key) refresh();
        });
    }

    private keepScriptText(key: string, text: string): void {
        const items = this.scriptRecoveries.get(key) ?? new Set<string>();
        items.add(text);
        this.scriptRecoveries.set(key, items);
        this.events.emit("scriptRecoveryChanged", key);
    }

    public resolveScriptRejection(storyId: StoryId, sceneId: StorySceneId, revised: ScriptDraft): void {
        const key = `${storyId}\u0000${sceneId}`;
        const draft = this.scriptDrafts.get(key);
        if (!draft || !(draft.rejected || draft.withdrawn?.length || revised.withdrawn?.length)) return;
        if (!draft.ids.size) {
            this.scriptDrafts.delete(key);
            return;
        }
        // Withdrawing a rejected row can match the optimistic scene without sending anything.
        // The remaining receipts must recover the revised buffer and its own retry base.
        this.scriptDrafts.set(key, { ...structuredClone(revised), ids: draft.ids, rejected: false });
    }

    /** The confirmed base and target of script operations whose effects have yet to arrive. */
    public pendingScriptEdit(storyId: StoryId, sceneId: StorySceneId) {
        const entry = this.scenesInFlight.get(`${storyId}\u0000${sceneId}`);
        if (!this.opSink || !entry?.script) return null;
        // Team edits have explicit acknowledgements. Apply the existing timeout to anonymous sends.
        const tracked = entry.script.operations.some(operation => operation.clientId !== null);
        if (!tracked && Date.now() - entry.at >= SCENE_IN_FLIGHT_MS) return null;
        const updated = new Set(entry.script.operations.flatMap(({ op }) => op.op === "update-block" ? [op.blockId] : []));
        return { before: entry.script.before, sent: entry.scene, tracked, updated };
    }

    /**
     * Send a whole-scene edit to whoever owns the story's edits, as the row and field operations that
     * turn `base` into `scene` - an agent's write, a script import, a NarraLang commit or a history
     * restore in a team project.
     *
     * {@link replaceScene} refuses here: a whole scene written over the server's copy would put back
     * every row somebody else changed meanwhile. The diff is taken from the scene the edit was made
     * from rather than from the document now, so a row the edit did not touch sends nothing even
     * when another author has changed it since - their change stands. Omitted, the scene as it
     * stands is the base.
     *
     * Nothing lands here until the server's effects come back; {@link sceneMatches} tells when.
     * Until then the scene this send leaves is the base of the next one for the same scene, so a
     * second edit made from the not-yet-updated document (the script view commits on every pause)
     * does not send the first one again. An operation the sink declines (the connection just went)
     * is applied to this copy instead, as any edit is. False when there is no such scene or nobody
     * owns the edits, or when the team sink refused a script operation before dispatch.
     */
    public sendSceneThroughSession(
        storyId: StoryId,
        sceneId: StorySceneId,
        scene: StoryScene,
        base?: StoryScene,
        draft?: ScriptDraft,
    ): boolean {
        const current = this.getStoryDocument(storyId);
        if (this.opSink === null || !current.scenes[sceneId]) {
            return false;
        }
        const key = `${storyId}\u0000${sceneId}`;
        const inFlight = this.scenesInFlight.get(key);
        // Rebased script edits already include pending operations and intervening remote edits.
        const from = !draft && inFlight && Date.now() - inFlight.at < SCENE_IN_FLIGHT_MS
            && !this.sceneMatches(storyId, sceneId, inFlight.scene)
            ? inFlight.scene
            : base ?? current.scenes[sceneId];
        const ops = storyDiffToOps(this.withScene(current, sceneId, from), this.withScene(current, sceneId, scene));
        if (ops.length === 0) return true;
        let script: PendingScriptEdit | undefined;
        if (draft) {
            const confirmed = this.getConfirmedStoryDocument(storyId).scenes[sceneId];
            if (!confirmed) return false;
            const previous = this.pendingScriptEdit(storyId, sceneId) && inFlight?.script;
            script = { before: this.cloneScene(confirmed), operations: previous?.operations.slice() ?? [] };
        }
        const previousCount = script?.operations.length ?? 0;
        this.sendThroughSink(storyId, ops, script);
        if (script && draft) {
            if (script.refused && script.operations.length === previousCount) return false;
            const ids = new Set(this.scriptDrafts.get(key)?.ids);
            for (const { clientId } of script.operations) {
                if (clientId !== null) ids.add(clientId);
            }
            if (ids.size) {
                this.scriptDrafts.set(key, { ...structuredClone(draft), ids, rejected: !!script.refused });
            } else {
                this.scriptDrafts.delete(key);
            }
        }
        if (script && !script.operations.length) {
            this.scenesInFlight.delete(key);
        } else {
            const sent = script?.refused ? this.getStoryDocument(storyId).scenes[sceneId] : scene;
            this.scenesInFlight.set(key, { scene: this.cloneScene({ ...sent, id: sceneId }), at: Date.now(), script });
        }
        return !script?.refused;
    }

    /**
     * Run a structural edit against a copy of the story and send what it changed, as operations -
     * how moving rows to another scene, splitting and merging reach a team project's server, whose
     * vocabulary has no verb for any of them. A row that changes scenes is an insert into one and a
     * delete from the other; ids are unique per scene, so the two cannot collide. The team's undo
     * makes one step of what one call sends. Answers what `edit` answered.
     */
    private sendDocumentEditThroughSink<T>(storyId: StoryId, edit: (draft: StoryDocument) => T): T {
        const current = this.getStoryDocument(storyId);
        const draft = JSON.parse(JSON.stringify(current)) as StoryDocument;
        const result = edit(draft);
        this.sendThroughSink(storyId, storyDiffToOps(current, draft));
        return result;
    }

    private sendThroughSink(storyId: StoryId, ops: readonly LiveStoryOp[], script?: PendingScriptEdit): void {
        for (const op of ops) {
            if (!this.handedToSink(storyId, op, undefined, script)) {
                this.applyOp(storyId, op);
            }
            if (script?.refused) break;
        }
    }

    /**
     * Whether the scene, as the server has confirmed it, already reads as `scene` (no operation would
     * change it) - what an agent waits on. The drawn document shows an edit before the server answers.
     */
    public sceneMatches(storyId: StoryId, sceneId: StorySceneId, scene: StoryScene): boolean {
        const current = this.getConfirmedStoryDocument(storyId);
        return current.scenes[sceneId] !== undefined
            && storyDiffToOps(current, this.withScene(current, sceneId, scene)).length === 0;
    }

    private withScene(document: StoryDocument, sceneId: StorySceneId, scene: StoryScene): StoryDocument {
        return { ...document, scenes: { ...document.scenes, [sceneId]: this.cloneScene({ ...scene, id: sceneId }) } };
    }

    public moveBlock(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, target: BlockTarget): void {
        if (this.handedToSink(storyId, { op: "move-block", sceneId, blockId, target })) {
            return;
        }
        this.applyBlockMove(storyId, sceneId, blockId, target);
    }

    private applyBlockMove(storyId: StoryId, sceneId: StorySceneId, blockId: StoryBlockId, target: BlockTarget): void {
        this.applyOp(storyId, { op: "move-block", sceneId, blockId, target });
    }

    /**
     * Move groups of blocks, each group to its own target — one mutation, one revision, one save.
     * Looping over {@link moveBlock} instead would publish the scene once per row and let the editor
     * repaint on a document where half the selection has landed.
     */
    public moveBlocks(storyId: StoryId, sceneId: StorySceneId, moves: { blockIds: StoryBlockId[]; target: BlockTarget }[]): void {
        if (this.handedToSink(storyId, { op: "move-blocks", sceneId, moves })) {
            return;
        }
        this.applyBlockMoves(storyId, sceneId, moves);
    }

    private applyBlockMoves(
        storyId: StoryId,
        sceneId: StorySceneId,
        moves: readonly { blockIds: readonly StoryBlockId[]; target: BlockTarget }[],
    ): void {
        this.applyOp(storyId, { op: "move-blocks", sceneId, moves });
    }

    /**
     * The three operations that reshape a story rather than a row - moving rows to another scene,
     * splitting a scene, merging two - each as one document revision and one undo step.
     *
     * None of them is in the live-session vocabulary, so while a session (a team project's server)
     * holds the story each runs against a copy and sends the row and scene operations it amounts to
     * ({@link sendDocumentEditThroughSink}); the document changes when their effects come back, and
     * the team's undo takes the whole operation back as one step.
     *
     * `scopeId` names the stack the step lands on. The scene editor passes its own scene's scope so
     * Ctrl+Z there takes the operation back; callers with no editor in front of them leave it out
     * and get the project stack.
     */
    public moveBlocksToScene(
        storyId: StoryId,
        sourceSceneId: StorySceneId,
        targetSceneId: StorySceneId,
        blockIds: readonly StoryBlockId[],
        placement: StoryBlockPlacement,
        options?: { scopeId?: HistoryScopeId },
    ): number {
        if (this.opSink !== null) {
            return this.sendDocumentEditThroughSink(storyId, draft =>
                moveBlocksToScene(draft, sourceSceneId, targetSceneId, blockIds, placement));
        }
        const before = this.captureStoryStructure(storyId);
        let moved = 0;
        this.mutateDocument(storyId, document => {
            moved = moveBlocksToScene(document, sourceSceneId, targetSceneId, blockIds, placement);
        });
        if (moved === 0) {
            return 0;
        }
        this.recordStructuralChange(
            storyId,
            { key: "workspace.history.entry.storyMoveRowsToScene" },
            before,
            options?.scopeId,
        );
        return moved;
    }

    /**
     * Cut a scene in two at one of its top-level rows: the rows from there on become a new scene
     * filed straight after this one.
     *
     * The new scene inherits the original's background, music and layers, and the original gets a jump to it
     * appended when it would otherwise have run off its own end - the engine has no scene successor,
     * so a scene that stops stops the game. Both are what keeps the split playing the way the one
     * scene did.
     *
     * Returns what happened, so the caller can say it in one line, or null when the row is not one a
     * scene can be cut at.
     */
    public splitScene(
        storyId: StoryId,
        sceneId: StorySceneId,
        atBlockId: StoryBlockId,
        name: string,
        options?: { scopeId?: HistoryScopeId },
    ): { sceneId: StorySceneId; movedRowCount: number; jumpAdded: boolean } | null {
        const document = this.getStoryDocument(storyId);
        const source = document.scenes[sceneId];
        if (!source) {
            return null;
        }
        const plan = planSceneSplit(source, atBlockId);
        // Ties are a refusal, not a warning: the caller lists them, and a split written
        // anyway would leave the second half naming a stage object, a label or a variable
        // the first half kept. See {@link StorySceneSplitPlan.ties}.
        if (!plan || plan.ties.length > 0) {
            return null;
        }
        const now = new Date().toISOString();
        const created = createStorySceneModel({
            id: this.getUuidService().generate(),
            name: this.cleanName(name, translate("story.defaultNames.scene")),
            runtimeName: this.mintRuntimeName(document, name),
            now,
        });
        const jumpBlock: StoryBlock | null = plan.needsJump
            ? {
                id: this.getUuidService().generate(),
                parentId: null,
                childrenIds: [],
                kind: "jump",
                payload: { targetSceneId: created.id },
            }
            : null;
        const chapterId = chapterOfScene(document, sceneId);
        let movedRowCount = 0;
        const split = (target: StoryDocument) => {
            const scene = this.getSceneOrThrow(target, sceneId);
            const scenes = target.scenes as Record<StorySceneId, StoryScene>;
            scenes[created.id] = {
                ...created,
                ...(scene.defaultBackgroundAssetId ? { defaultBackgroundAssetId: scene.defaultBackgroundAssetId } : {}),
                ...(scene.bgm ? { bgm: JSON.parse(JSON.stringify(scene.bgm)) as StoryScene["bgm"] } : {}),
                // The layers too, under their own ids, so every row that moves finds its layer as it was.
                ...(scene.layers ? { layers: structuredClone(scene.layers) } : {}),
            };
            const chapter = chapterId ? target.chapters.find(item => item.id === chapterId) : undefined;
            if (chapter) {
                const at = chapter.sceneIds.indexOf(sceneId);
                chapter.sceneIds.splice(at < 0 ? chapter.sceneIds.length : at + 1, 0, created.id);
            } else {
                target.unassignedSceneIds = [...(target.unassignedSceneIds ?? []), created.id];
            }
            movedRowCount = moveBlocksToScene(target, sceneId, created.id, plan.movingRootIds, {
                parentId: null,
                beforeBlockId: null,
            });
            if (jumpBlock) {
                insertBlockInScene(scene, jumpBlock, { parentId: null, beforeBlockId: null });
            }
        };
        if (this.opSink !== null) {
            this.sendDocumentEditThroughSink(storyId, split);
            return { sceneId: created.id, movedRowCount, jumpAdded: Boolean(jumpBlock) };
        }
        const before = this.captureStoryStructure(storyId);
        this.mutateDocument(storyId, split);
        this.recordStructuralChange(
            storyId,
            { key: "workspace.history.entry.storySplitScene" },
            before,
            options?.scopeId,
        );
        return { sceneId: created.id, movedRowCount, jumpAdded: Boolean(jumpBlock) };
    }

    /**
     * Put two neighbouring scenes back together. The earlier one keeps its id and receives the
     * rows; the later one is removed.
     *
     * A plan with `blockers` is a refusal: something outside the story document names the scene
     * about to disappear and cannot be re-pointed from here, and half a merge is worse than none.
     * The caller lists them.
     */
    public mergeScenes(
        storyId: StoryId,
        survivingSceneId: StorySceneId,
        mergedSceneId: StorySceneId,
        externalReferrers: readonly StorySceneReferrer[] = [],
        options?: { scopeId?: HistoryScopeId },
    ): StorySceneMergePlan | null {
        const plan = planSceneMerge(this.getStoryDocument(storyId), survivingSceneId, mergedSceneId, externalReferrers);
        if (!plan || plan.blockers.length > 0) {
            return plan;
        }
        if (this.opSink !== null) {
            this.sendDocumentEditThroughSink(storyId, draft => applySceneMerge(draft, plan));
            return plan;
        }
        const before = this.captureStoryStructure(storyId);
        this.mutateDocument(storyId, document => {
            applySceneMerge(document, plan);
        });
        this.recordStructuralChange(
            storyId,
            { key: "workspace.history.entry.storyMergeScenes" },
            before,
            options?.scopeId,
        );
        return plan;
    }

    /**
     * Hand one operation to the sink, if there is one that wants it.
     *
     * The single place the eleven mutators ask, so "is this story somebody else's to change" has one
     * answer and one spelling. See {@link StoryOpSink}.
     */
    private handedToSink(storyId: StoryId, op: LiveStoryOp, derived?: LiveDerived, script?: PendingScriptEdit): boolean {
        if (this.opSink === null) {
            return false;
        }
        let clientId: string | null = null;
        const sink = this.opSink;
        const taken = sink.handle(storyId, op, derived, id => {
            clientId = id;
        });
        // Only a team sink offers library operations. It consumes a denied edit to suppress
        // local fallback, but calls sent synchronously for every intent it actually queues.
        if (script && taken && sink.library && clientId === null) {
            script.refused = true;
            return true;
        }
        if (taken) script?.operations.push({ op: structuredClone(op), clientId });
        if (taken && clientId !== null) {
            this.showPending(storyId, op, clientId);
        }
        return taken;
    }

    /**
     * Draw an operation this window sent without passing the sink - a step of the team's undo - before
     * the server answers it. Settled like any other: by its effect, or by {@link abandonPending}.
     */
    public showSent(storyId: StoryId, op: LiveStoryOp, clientId: string): void {
        this.showPending(storyId, op, clientId);
    }

    /**
     * Draw an edit just sent to the server before it answers, keeping the server's copy apart. See
     * {@link confirmedDocs}.
     */
    private showPending(storyId: StoryId, op: LiveStoryOp, clientId: string): void {
        const visible = this.documents.get(storyId);
        if (!visible) {
            return;
        }
        if (!this.confirmedDocs.has(storyId)) {
            this.confirmedDocs.set(storyId, structuredClone(visible));
        }
        const pending = this.pendingOps.get(storyId) ?? [];
        pending.push({ clientId, op: structuredClone(op) });
        this.pendingOps.set(storyId, pending);
        try {
            applyStoryOpToDocument(visible, structuredClone(op), { now: new Date().toISOString() });
        } catch {
            // Not something this copy can draw; the server's answer settles it either way.
        }
        // Drawn, not saved: nothing is marked dirty and the disk cache is left alone, because the
        // disk holds the server's copy (see `writeStoryDocument`).
        this.revision += 1;
        this.events.emit("documentChanged", { storyId, document: visible });
    }

    /**
     * Take back an edit drawn before the server answered, because the server refused it. True when
     * there was one to take back. The row it added, or the change it made, leaves the screen.
     */
    public abandonPending(storyId: StoryId, clientId: string): boolean {
        this.settleDetachedReceipt(storyId, clientId);
        const pending = this.pendingOps.get(storyId);
        const index = pending?.findIndex(entry => entry.clientId === clientId) ?? -1;
        if (!pending || index < 0) {
            return false;
        }
        const [dropped] = pending.splice(index, 1);
        this.settleScriptOperation(storyId, dropped.op, clientId, true);
        this.redrawPending(storyId, storyOpSceneReach(dropped.op));
        this.settlePending(storyId);
        this.revision += 1;
        this.events.emit("documentChanged", { storyId, document: this.getStoryDocument(storyId) });
        return true;
    }

    /** The story as the server last confirmed it - what the disk, the offline base and the team's undo read. */
    public getConfirmedStoryDocument(storyId: StoryId): StoryDocument {
        return this.confirmedDocs.get(storyId) ?? this.getStoryDocument(storyId);
    }

    /** Whether any edit this window drew in `storyId` is still waiting for the server. */
    public hasPendingEdits(storyId: StoryId): boolean {
        return (this.pendingOps.get(storyId)?.length ?? 0) > 0;
    }

    /**
     * Make the drawn document the confirmed one with the edits still waiting laid over it - for the
     * scenes `scenes` names (undefined: all of it) and every scene a waiting edit reaches.
     *
     * In place, scene object by scene object: the editors hold the scene records and rely on them
     * keeping their identity (a memo keyed on a replaced scene would never see it again).
     */
    private redrawPending(storyId: StoryId, scenes: readonly StorySceneId[] | undefined): void {
        const confirmed = this.confirmedDocs.get(storyId);
        const visible = this.documents.get(storyId);
        if (!confirmed || !visible) {
            return;
        }
        const pending = this.pendingOps.get(storyId) ?? [];
        let reach: Set<StorySceneId> | undefined = scenes === undefined ? undefined : new Set(scenes);
        for (const entry of pending) {
            const reached = storyOpSceneReach(entry.op);
            if (reached === undefined) {
                reach = undefined;
            } else if (reach) {
                for (const id of reached) reach.add(id);
            }
            if (reach === undefined) break;
        }
        const fresh: StoryDocument = reach === undefined
            ? structuredClone(confirmed)
            : {
                ...confirmed,
                scenes: {
                    ...confirmed.scenes,
                    ...Object.fromEntries([...reach].filter(id => confirmed.scenes[id]).map(id => [id, structuredClone(confirmed.scenes[id])])),
                },
            };
        const now = new Date().toISOString();
        for (const entry of pending) {
            try {
                applyStoryOpToDocument(fresh, structuredClone(entry.op), { now });
            } catch {
                // No longer drawable over what the server holds (another author removed its place);
                // the server will say so when it answers.
            }
        }
        const sceneIds = reach ?? new Set([...Object.keys(visible.scenes), ...Object.keys(fresh.scenes)]);
        const scenesOut = visible.scenes as Record<StorySceneId, StoryScene>;
        for (const id of sceneIds) {
            const next = fresh.scenes[id];
            const current = scenesOut[id];
            if (!next) {
                delete scenesOut[id];
            } else if (!current) {
                scenesOut[id] = reach === undefined ? next : structuredClone(next);
            } else {
                const target = current as unknown as Record<string, unknown>;
                for (const key of Object.keys(target)) delete target[key];
                Object.assign(target, reach === undefined ? next : structuredClone(next));
            }
        }
        if (reach === undefined) {
            const out = visible as unknown as Record<string, unknown>;
            const source = fresh as unknown as Record<string, unknown>;
            for (const key of new Set([...Object.keys(out), ...Object.keys(source)])) {
                if (key === "scenes") continue;
                if (source[key] === undefined) delete out[key];
                else out[key] = source[key];
            }
        }
    }

    /** With nothing left waiting, the drawn document is the confirmed one again: stop keeping two. */
    private settlePending(storyId: StoryId): void {
        if ((this.pendingOps.get(storyId)?.length ?? 0) > 0) {
            return;
        }
        this.pendingOps.delete(storyId);
        this.confirmedDocs.delete(storyId);
    }

    /** Preserve only receipt ownership across replacement. Already rejected drafts without
     * pending operations still belong to the editor's correction and retry path. */
    private detachScriptReceipts(id: StoryId): void {
        const pending = this.pendingOps.get(id);
        if (!pending) return;
        const withdrawals = new Map<string, DetachedWithdrawal>();
        const detached = new Set<string>();
        const receiptsByKey = new Map<string, DetachedReceipt[]>();
        const sceneIdByKey = new Map<string, StorySceneId>();
        for (const { clientId, op } of pending) {
            if (!("sceneId" in op) || op.sceneId === null) continue;
            const key = `${id}\u0000${op.sceneId}`;
            const draft = this.scriptDrafts.get(key);
            if (!draft?.ids.has(clientId)) continue;
            detached.add(key);
            sceneIdByKey.set(key, op.sceneId);
            const receipt: DetachedReceipt = { sceneId: op.sceneId, text: draft.text };
            if (op.op === "update-block" && draft.withdrawn?.includes(op.blockId)) {
                const row = `${key}\u0000${op.blockId}`;
                const withdrawal = withdrawals.get(row) ?? {
                    desired: draft.local.blocks[op.blockId], remaining: 0,
                };
                withdrawal.remaining++;
                withdrawals.set(row, withdrawal);
                receipt.withdrawal = withdrawal;
            }
            this.detachedReceipts.set(`${id}\u0000${clientId}`, receipt);
            const receipts = receiptsByKey.get(key);
            if (receipts) receipts.push(receipt);
            else receiptsByKey.set(key, [receipt]);
        }
        for (const key of detached) {
            const draft = this.scriptDrafts.get(key);
            if (draft) {
                // A row this author withdrew whose own operation already settled is still owed: the
                // draft would have written it once its last id came back, and no receipt carries it.
                const owed: DetachedWithdrawal[] = [];
                let unresolved = false;
                for (const blockId of draft.withdrawn ?? []) {
                    if (withdrawals.has(`${key}\u0000${blockId}`)) continue;
                    const desired = draft.local.blocks[blockId];
                    const accepted = draft.base.blocks[blockId];
                    if (!desired || !accepted) {
                        unresolved = true;
                        break;
                    }
                    owed.push({ desired: structuredClone(desired), remaining: 0, accepted: structuredClone(accepted) });
                }
                const sceneId = sceneIdByKey.get(key);
                if (unresolved) {
                    // The draft refuses a withdrawal it can no longer check; keep its text instead.
                    this.keepScriptText(key, draft.text);
                } else if (owed.length > 0 && sceneId !== undefined) {
                    const scene: DetachedScene = {
                        sceneId, text: draft.text, outstanding: receiptsByKey.get(key)?.length ?? 0, owed,
                    };
                    for (const receipt of receiptsByKey.get(key) ?? []) receipt.owed = scene;
                }
            }
            this.scriptDrafts.delete(key);
            if (draft?.rejected) this.keepScriptText(key, draft.text);
        }
    }

    /** Drop what is waiting for a story whose document is being replaced wholesale. */
    private forgetPending(storyId?: StoryId): void {
        for (const id of storyId === undefined ? this.pendingOps.keys() : [storyId]) {
            this.detachScriptReceipts(id);
        }
        this.clearScriptEdits(storyId);
        if (storyId === undefined) {
            this.pendingOps.clear();
            this.confirmedDocs.clear();
            return;
        }
        this.pendingOps.delete(storyId);
        this.confirmedDocs.delete(storyId);
    }

    /** A late answer owns its submitted text and any withdrawal of that row, never a newer draft. */
    private settleDetachedReceipt(storyId: StoryId, clientId: string, effect?: LiveStoryOp): void {
        const id = `${storyId}\u0000${clientId}`;
        const receipt = this.detachedReceipts.get(id);
        if (!receipt) return;
        this.detachedReceipts.delete(id);
        const { sceneId, text, withdrawal } = receipt;
        const key = `${storyId}\u0000${sceneId}`;
        const scene = receipt.owed;
        if (scene) {
            scene.outstanding--;
            if (scene.outstanding === 0) {
                for (const owed of scene.owed) {
                    this.scheduleDetachedWithdrawal(storyId, scene.sceneId, key, owed, scene.text);
                }
            }
        }
        if (!withdrawal) {
            if (!effect) this.keepScriptText(key, text);
            return;
        }
        const { desired } = withdrawal;
        if (effect?.op === "update-block" && effect.sceneId === sceneId && effect.blockId === desired.id) {
            withdrawal.accepted = structuredClone(desired);
            withdrawal.accepted.payload = structuredClone(effect.payload);
        }
        withdrawal.remaining--;
        if (withdrawal.remaining > 0 || !withdrawal.accepted) return;
        this.scheduleDetachedWithdrawal(storyId, sceneId, key, withdrawal, text);
    }

    /** Write a withdrawn row back once its own accepted value is still what the document holds. */
    private scheduleDetachedWithdrawal(
        storyId: StoryId, sceneId: StorySceneId, key: string, withdrawal: DetachedWithdrawal, text: string,
    ): void {
        const { desired, accepted } = withdrawal;
        if (!accepted) return;
        // Finish the incoming effect before drawing a compensating operation. Only our own
        // accepted value can authorize it, even if a peer has reused the same block id.
        queueMicrotask(() => {
            const current = this.documents.get(storyId)?.scenes[sceneId];
            const row = current?.blocks[desired.id];
            if (sameRecord(row, desired)) return;
            if (current && this.opSink && sameRecord(row, accepted)
                && sameRecord(this.getConfirmedStoryDocument(storyId).scenes[sceneId]?.blocks[desired.id], accepted)) {
                const script: PendingScriptEdit = { before: current, operations: [] };
                const op: LiveStoryOp = { op: "update-block", sceneId, blockId: desired.id, payload: desired.payload };
                try {
                    this.handedToSink(storyId, op, undefined, script);
                    const sent = script.operations[0]?.clientId;
                    if (sent) {
                        this.detachedReceipts.set(`${storyId}\u0000${sent}`, { sceneId, text });
                        return;
                    }
                } catch {
                    // A failed dispatch leaves the withdrawal available for recovery.
                }
            }
            this.keepScriptText(key, text);
        });
    }

    /** Send edits somewhere else, or take them back. Null restores the ordinary behaviour exactly. */
    public setOperationSink(sink: StoryOpSink | null): void {
        if (this.opSink !== sink) this.clearScriptEdits();
        this.opSink = sink;
    }

    private clearScriptEdits(storyId?: StoryId): void {
        for (const [key, entry] of this.scenesInFlight) {
            if (entry.script && (storyId === undefined || key.startsWith(`${storyId}\u0000`))) {
                this.scenesInFlight.delete(key);
            }
        }
    }

    // A partial echo advances only the base of the outstanding operations. An unrelated remote
    // edit must still be compared with that base, even when an optimistic edit hides it on screen.
    private settleScriptOperation(storyId: StoryId, op: LiveStoryOp, clientId?: string, refused = false): void {
        if (!("sceneId" in op)) return;
        const key = `${storyId}\u0000${op.sceneId}`;
        const draft = this.scriptDrafts.get(key);
        if (clientId !== undefined && draft?.ids.delete(clientId)) {
            const withdrawn = draft.withdrawn;
            if (refused && !(op.op === "update-block" && withdrawn?.includes(op.blockId))) draft.rejected = true;
            if (!draft.ids.size && !draft.rejected && !withdrawn?.length) {
                this.scriptDrafts.delete(key);
            } else if (!refused) {
                // Advance only this author's confirmed rows. Remote changes still have to merge
                // against the original text, including changes hidden by an optimistic edit.
                const base = this.cloneScene(draft.base);
                try {
                    this.applyScriptEffect(storyId, base, op);
                    draft.base = base;
                    // A later accepted update can supersede an earlier refusal on the same row.
                    if (!draft.ids.size && sameRecord(base.rootBlockIds, draft.local.rootBlockIds)
                        && sameRecord(base.blocks, draft.local.blocks)) {
                        this.scriptDrafts.delete(key);
                    }
                } catch {
                    // A transformed operation may reference a row outside this print.
                    draft.rejected = true;
                }
            }
            if (!draft.ids.size && withdrawn?.length && op.sceneId !== null) {
                const sceneId = op.sceneId;
                // Let the receipt finish redrawing the document and retiring its pending ops.
                queueMicrotask(() => {
                    if (this.scriptDrafts.get(key) !== draft) return;
                    this.finishWithdrawals(storyId, sceneId, key, draft, withdrawn);
                });
            }
        }
        const entry = this.scenesInFlight.get(key);
        const script = entry?.script;
        if (!script) return;
        const index = script.operations.findIndex(sent => sent.clientId === null
            ? sameRecord(sent.op, op)
            : sent.clientId === clientId);
        if (index < 0) return;
        script.operations.splice(index, 1);
        if (!script.operations.length) {
            this.scenesInFlight.delete(key);
            return;
        }
        try {
            if (refused) {
                entry.scene = this.cloneScene(script.before);
                for (const remaining of script.operations) this.applyScriptEffect(storyId, entry.scene, remaining.op);
            } else {
                this.applyScriptEffect(storyId, script.before, op);
            }
        } catch {
            // A transformed effect can depend on a row absent from the cached base.
            this.scenesInFlight.delete(key);
        }
    }

    private finishWithdrawals(
        storyId: StoryId, sceneId: StorySceneId, key: string,
        draft: ScriptDraft & { rejected: boolean }, withdrawn: StoryBlockId[],
    ): void {
        const document = this.getLoadedStoryDocument(storyId);
        if (!document) {
            draft.rejected = true;
            return;
        }
        try {
            const current = document.scenes[sceneId];
            const confirmed = this.getConfirmedStoryDocument(storyId).scenes[sceneId];
            const target = this.cloneScene(current);
            let changed = false;
            for (const id of withdrawn) {
                const desired = draft.local.blocks[id];
                const accepted = draft.base.blocks[id];
                if (desired && sameRecord(confirmed?.blocks[id], desired)
                    && sameRecord(current.blocks[id], desired)) continue;
                if (!accepted || !desired || !sameRecord(confirmed?.blocks[id], accepted)
                    || !sameRecord(current.blocks[id], accepted)) {
                    draft.rejected = true;
                    break;
                }
                target.blocks[id].payload = desired.payload;
                changed = true;
            }
            if (!draft.rejected) {
                if (!changed) {
                    this.scriptDrafts.delete(key);
                    return;
                }
                const { text, base, local } = draft;
                if (this.sendSceneThroughSession(storyId, sceneId, target, current, { text, base, local })) return;
            }
        } catch {
            // Keep the revised text available if the scene or session disappeared.
        }
        draft.rejected = true;
        this.events.emit("documentChanged", { storyId, document: this.getStoryDocument(storyId) });
    }

    private applyScriptEffect(storyId: StoryId, scene: StoryScene, op: LiveStoryOp): void {
        const document = this.getConfirmedStoryDocument(storyId);
        const scenes = { [scene.id]: scene };
        applyStoryOpToDocument({ ...document, scenes }, structuredClone(op), { now: new Date().toISOString() });
    }

    /**
     * Apply one operation to the document, **without consulting the sink**.
     *
     * The other side of the seam: what a live session calls when an effect arrives and the row is
     * finally allowed to move. It deliberately does not go through the eleven public mutators, which
     * would hand the operation straight back to the sink it just came from; it goes through the same
     * private appliers they do, so an arrival and a local edit change the document in exactly one way
     * and there is no second applier to drift from the first.
     *
     * Everything reaches `mutateDocument`, which is not a detail: the asset lock table, the dirty
     * marking, the autosave and `documentChanged` all hang off it. A document that changed without
     * them is a document the editor never redraws and the disk never receives.
     *
     * **Nothing recorded here enters this author's undo stack.** An effect is somebody's edit landing
     * on this machine, and an undo stack that offered to take it back would be offering to delete a
     * stranger's paragraph. Suppressed here rather than at the callers because it is a property of
     * applying an arrival - and there is more than one caller, so a rule kept at the call site is a
     * rule the next caller will not have. Inside a session, undo is sending the inverse of one's own
     * last operation instead; see the live layer's `inverseOf`.
     */
    public applyLiveOp(storyId: StoryId, op: LiveStoryOp, clientId?: string): void {
        // One of this window's own edits coming back: it is no longer waiting. When it is the oldest
        // one, the drawn document already shows exactly what the server now holds plus the rest.
        const pending = this.pendingOps.get(storyId);
        const index = clientId !== undefined && pending ? pending.findIndex(entry => entry.clientId === clientId) : -1;
        if (pending && index >= 0) {
            pending.splice(index, 1);
        }
        this.landingOwnHead = index === 0;
        try {
            this.applyArrival(storyId, op);
            if (clientId !== undefined) this.settleDetachedReceipt(storyId, clientId, op);
            this.settleScriptOperation(storyId, op, clientId);
        } finally {
            this.landingOwnHead = false;
        }
        this.settlePending(storyId);
    }

    private applyArrival(storyId: StoryId, op: LiveStoryOp): void {
        this.getHistoryService().withoutRecording(() => {
            // A copy, because the operation arrived inside a message the sender may still be
            // holding - the host keeps every effect it broadcast - and the applier writes what is
            // inside it into the document as it is, editing blocks on the way in.
            const owned = structuredClone(op);
            if (owned.op === "rename-story") {
                // The one verb that reaches the library as well as the document.
                this.applyStoryName(storyId, owned.name);
                return;
            }
            this.applyOp(storyId, owned);
        });
    }

    /**
     * Apply one story operation through the shared applier, as one mutation.
     *
     * Every write to a story document's content ends here, whether it came from this author's
     * gesture or from somebody else's effect - and the applier is `@shared/story/applyStoryOp`, the
     * same code the Team server's project authority runs, so the two cannot disagree about what an
     * operation does. Takes ownership of `op` (see the applier).
     */
    private applyOp(storyId: StoryId, op: LiveStoryOp): boolean {
        if (this.stepDraft?.storyId === storyId) {
            this.stepDraft.ops.push(structuredClone(op));
            return applyStoryOpToDocument(this.stepDraft.document, structuredClone(op), { now: new Date().toISOString() }).changed;
        }
        let changed = false;
        this.mutateDocument(storyId, document => {
            changed = applyStoryOpToDocument(document, op, { now: new Date().toISOString() }).changed;
        }, storyOpSceneReach(op));
        return changed;
    }

    private mutateLibrary(mutator: (index: StoryLibraryIndex) => void): void {
        const index = this.getLibraryIndex();
        mutator(index);
        index.meta = {
            ...index.meta,
            updatedAt: new Date().toISOString(),
        };
        this.revision += 1;
        this.libraryIndexDirty = true;
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("libraryChanged", index);
    }

    private mutateAnimationIndex(mutator: (index: StoryAnimationIndex) => void): void {
        const index = this.getAnimationIndex();
        mutator(index);
        index.meta = {
            ...index.meta,
            updatedAt: new Date().toISOString(),
        };
        this.revision += 1;
        this.animationIndexDirty = true;
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("animationsChanged", index);
    }

    /** The one way a loaded story document changes. */
    /**
     * `scenes` names the only scenes the mutator can reach, for the row operations whose whole reach is
     * the scene they were given; the next save then re-serialises just those. Left out - the default,
     * and right for anything that is not plainly one scene's rows - the whole document is serialised
     * again. Naming too few scenes is the one mistake here that writes a stale file, so a path that
     * is not sure leaves it out.
     */
    private mutateDocument(
        storyId: StoryId,
        mutator: (document: StoryDocument) => void,
        scenes?: readonly StorySceneId[],
    ): void {
        const confirmed = this.stepDraft?.storyId === storyId ? undefined : this.confirmedDocs.get(storyId);
        if (confirmed) {
            // Edits of this window's own are still waiting for the server: the write lands in the
            // server's copy, and the drawn document is that copy with them laid over it again.
            this.documentJson.invalidate(storyId, scenes);
            mutator(confirmed);
            confirmed.meta = { ...confirmed.meta, updatedAt: new Date().toISOString() };
            if (!this.landingOwnHead) {
                this.redrawPending(storyId, scenes);
            }
            const visible = this.getStoryDocument(storyId);
            this.revision += 1;
            this.dirtyDocuments.add(storyId);
            this.setDirty(true);
            this.scheduleAutoSave();
            this.events.emit("documentChanged", { storyId, document: visible });
            return;
        }
        const document = this.getStoryDocument(storyId);
        // Before the mutator, so a mutator that throws halfway has still dropped what it may have changed.
        this.documentJson.invalidate(storyId, scenes);
        mutator(document);
        document.meta = {
            ...document.meta,
            updatedAt: new Date().toISOString(),
        };
        this.revision += 1;
        this.dirtyDocuments.add(storyId);
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("documentChanged", { storyId, document });
    }

    private scheduleAutoSave(): void {
        this.autoSaver.schedule();
    }

    /**
     * Write what has actually changed, and nothing else.
     *
     * The order is not free. Writing a story document stamps its library entry's `updatedAt`, so the
     * library index has to come **after** every document or it goes out one save stale; the
     * animation index sits after its assets on the same reasoning.
     *
     * That stamp is also the only reason most saves touched the index at all, and it is the one
     * thing here that does not have to be written *now*: see {@link libraryStampsDirty}. While the
     * author is still typing - which is what `hasScheduledWrite` answers - a stamps-only index is
     * left for later; the first save after they stop writes it. An index that owes anything else
     * goes out unconditionally, as it always did.
     *
     * Every write is attempted even when an earlier one fails, and the first error is re-thrown at
     * the end. Stopping at the first failure would let one unwritable file - a permission on one
     * document, a name the volume rejects - starve every other document forever, because the saver
     * retries the same flush from the top and would never get past it.
     */
    private async flush(): Promise<void> {
        let firstError: unknown = null;
        const attempt = async (write: () => Promise<void>): Promise<void> => {
            try {
                await write();
            } catch (error) {
                firstError ??= error;
            }
        };

        for (const [storyId, document] of this.documents.entries()) {
            if (!this.dirtyDocuments.has(storyId)) {
                continue;
            }
            await attempt(async () => {
                await this.writeStoryDocument(storyId, document);
                this.markStoryEntrySaved(storyId, document.meta?.updatedAt);
            });
        }
        for (const [animationId, asset] of this.animationAssets.entries()) {
            if (!this.dirtyAnimationAssets.has(animationId)) {
                continue;
            }
            await attempt(() => this.writeAnimationAsset(asset));
        }
        if (this.animationIndexDirty) {
            await attempt(() => this.writeAnimationIndex());
        }
        if (this.libraryIndexDirty || (this.libraryStampsDirty && !this.autoSaver.hasScheduledWrite())) {
            await attempt(() => this.writeLibraryIndex());
        }

        this.setDirty(this.hasPendingWrites());
        if (firstError !== null) {
            throw firstError;
        }
    }

    /**
     * Forget every debt, because the memory it is owed on is being replaced by the disk's version.
     *
     * The two callers - a library re-read and a working-tree reload - are the two moments where
     * writing what we still hold would put back exactly the state the re-read exists to discard.
     * See `DebouncedSaver.abandon`, which drops the same debt on the same reasoning.
     */
    private discardPendingWrites(): void {
        this.dirtyDocuments.clear();
        this.dirtyAnimationAssets.clear();
        this.libraryIndexDirty = false;
        this.libraryStampsDirty = false;
        this.animationIndexDirty = false;
        this.setDirty(false);
    }

    /**
     * Whether any file this service owns is still owed to the disk.
     *
     * {@link libraryStampsDirty} is deliberately **not** counted. This drives the unsaved-changes
     * indicator and the prompt that stands between the author and quitting, and an unwritten stamp
     * is not unsaved work - the value it mirrors was written into the story document itself by the
     * same flush. Counting it would light the indicator over a project with nothing unsaved and hold
     * up a quit for a write nobody is waiting for.
     */
    private hasPendingWrites(): boolean {
        return this.dirtyDocuments.size > 0
            || this.dirtyAnimationAssets.size > 0
            || this.libraryIndexDirty
            || this.animationIndexDirty;
    }

    /**
     * Whether the bytes handed to `fs.write` are known to have reached the disk.
     *
     * A refusal answers `ok` - see {@link FsRequestResult.refused} - so `ok` alone is not the
     * question a debt-tracking writer is asking.
     */
    private static wrote(result: FsRequestResult<void>): boolean {
        return result.ok && result.refused !== true;
    }

    /**
     * The common tail of every writer here: re-owe what did not land, then report a real failure.
     *
     * `reOwe` runs for a *refused* write as well as a failed one - see {@link wrote} - which is why
     * it is a callback and not a flag: only the caller knows which debt it just cleared.
     */
    private settleWrite(result: FsRequestResult<void>, reOwe: () => void): void {
        if (!StoryService.wrote(result)) {
            reOwe();
        }
        if (!result.ok) {
            // One way a write fails is a directory that went missing under a running Studio. Drop
            // what `ensureDir` believes, so the auto-saver's retry re-checks the disk and re-creates
            // it instead of repeating the same doomed attempt down the whole backoff ladder.
            this.forgetVerifiedDirs();
            throw new RendererError(result.error.message);
        }
    }

    /**
     * The one route every file this service owns goes out by.
     *
     * **Not `fs.write`.** That verb mints a write grant over IPC and then `PUT`s the payload back
     * through the app protocol, and the pair costs about the same whatever the payload weighs.
     * Measured in the running app on a 300-scene, 30,000-row story document of 18,499,412 bytes,
     * the two routes interleaved in one loop so load drift hits both:
     *
     *  - one write of that document: **122 ms** (112-131) through the grant and the `PUT`, **54 ms**
     *    (51-67) through the direct call below;
     *  - the whole {@link flush} after a one-line edit: **158 ms** (155-167) before, **89 ms**
     *    (86-90) after.
     *
     * The same temp-fsync-rename sequence run from plain Node is about 22 ms, so most of what the
     * grant route spent never touched a disk. This service writes that document on every auto-save -
     * at most every five seconds, for as long as the author keeps typing.
     *
     * All four writers use it, and all four have the same shape: a file that has to be *created* on
     * the first open of a project that predates it (a new story, a library index, an animation index,
     * a new motion asset) and *replaced* on every save after that. Neither existing no-grant verb
     * covers both - `writeFileNoFollow` can only overwrite, `ensureRegularFile` deliberately writes
     * nothing when the file is already there - which is why
     * `Fs.writeFileNoFollowOrCreate` exists.
     *
     * What changes for the author: a story document that is a symlink or has a hard link is now
     * refused with `INVALID_PATH` instead of being written through. Nothing in Studio creates
     * either, and a symlinked or junctioned story *directory* is unaffected - only the final path
     * component is inspected.
     *
     * What does not change is everything {@link settleWrite} reads: a frozen or reloading workspace
     * still answers `ok` with `refused`, and a real failure is still `ok: false` with a code the
     * save-status surface already understands.
     */
    private writeStoryFile(path: string, payload: string, report: FsWriteReport): Promise<FsRequestResult<void>> {
        return this.getFileSystem().writeFileNoFollowOrCreate(path, payload, "utf-8", report);
    }

    /**
     * Every file here is written again by the auto-saver when a write fails - {@link settleWrite}
     * re-owes it - so each is reported as retried, by the name the author knows it by: a story or a
     * motion by its own name, the two lists by the store's.
     */
    private static readonly LIBRARY_WRITE = storeWrite("workspace.shell.save.stores.story", "retried");

    private async writeLibraryIndex(): Promise<void> {
        await this.ensureStoryDirs();
        const payload = JSON.stringify(this.getLibraryIndex(), null, 2);
        this.libraryIndexDirty = false;
        this.libraryStampsDirty = false;
        const result = await this.writeStoryFile(this.getIndexPath(), payload, StoryService.LIBRARY_WRITE);
        this.settleWrite(result, () => {
            // Both, unconditionally. These bytes carried the authored index *and* every stamp, and a
            // write that did not land tells us nothing about which half mattered; re-owing the
            // authored half is what makes the retry unconditional rather than deferrable again.
            this.libraryIndexDirty = true;
            this.libraryStampsDirty = true;
        });
    }

    /**
     * Serialise, clear the debt, then write - in that order, and the first two in one tick.
     *
     * `JSON.stringify` is synchronous, so the bytes and the `delete` below are taken at the same
     * instant: nothing can edit the document between them. Everything after is awaited, and an edit
     * arriving during the await re-adds the id through {@link mutateDocument}. Clearing the entry
     * *after* the await instead would delete exactly that re-mark and lose the edit - it would look
     * like a write of state that was in fact never serialised.
     *
     * The `storyId` is a parameter rather than read off `document.id` so a document whose id has
     * drifted from its map key cannot silently write itself over a different story's file.
     */
    private async writeStoryDocument(storyId: StoryId, drawn: StoryDocument): Promise<void> {
        await this.ensureStoryDocumentDir(storyId);
        // The server's copy, never an edit still waiting for it: a refused edit must not be on disk.
        const document = this.confirmedDocs.get(storyId) ?? drawn;
        const payload = this.documentJson.serialize(storyId, document);
        this.dirtyDocuments.delete(storyId);
        this.scheduleDocumentJsonWarm(storyId);
        const result = await this.writeStoryFile(
            this.getStoryDocumentPath(storyId),
            payload,
            itemWrite(this.getStoryEntry(storyId)?.name, "workspace.shell.save.stores.story", "retried"),
        );
        this.settleWrite(result, () => {
            this.dirtyDocuments.add(storyId);
        });
    }

    /**
     * Fill a story's scene cache in idle time after a save, so the save after it can use it.
     *
     * The first save of a session finds the cache empty and serialises in one piece, as it always did
     * ({@link StoryDocumentJsonCache.serialize} will not use a mostly cold cache, which would be
     * slower). The scenes are then serialised a few at a time while the renderer has nothing else to
     * do, instead of all at once inside the save that someone is typing through.
     */
    private scheduleDocumentJsonWarm(storyId?: StoryId): void {
        if (storyId !== undefined) {
            this.documentJsonWarming.add(storyId);
        }
        if (this.documentJsonWarmHandle || this.documentJsonWarming.size === 0) {
            return;
        }
        this.documentJsonWarmHandle = whenIdle(hasTime => {
            this.documentJsonWarmHandle = null;
            for (const id of Array.from(this.documentJsonWarming)) {
                const document = this.confirmedDocs.get(id) ?? this.documents.get(id);
                if (document && !this.documentJson.warm(id, document, hasTime)) {
                    break;
                }
                this.documentJsonWarming.delete(id);
            }
            this.scheduleDocumentJsonWarm();
        });
    }

    public override dispose(_ctx: WorkspaceContext): void {
        this.scriptDrafts.clear();
        this.detachedReceipts.clear();
        this.scriptRecoveries.clear();
        this.documentJsonWarmHandle?.cancel();
        this.documentJsonWarmHandle = null;
        this.documentJsonWarming.clear();
        this.documentJson.clear();
    }

    private async writeAnimationIndex(): Promise<void> {
        await this.ensureStoryDirs();
        const payload = JSON.stringify(this.getAnimationIndex(), null, 2);
        this.animationIndexDirty = false;
        const result = await this.writeStoryFile(this.getAnimationIndexPath(), payload, StoryService.LIBRARY_WRITE);
        this.settleWrite(result, () => {
            this.animationIndexDirty = true;
        });
    }

    private async writeAnimationAsset(asset: StoryAnimationAsset): Promise<void> {
        await this.ensureStoryDirs();
        const payload = JSON.stringify(asset, null, 2);
        this.dirtyAnimationAssets.delete(asset.id);
        const result = await this.writeStoryFile(
            this.getAnimationAssetPath(asset.id),
            payload,
            itemWrite(asset.name, "workspace.shell.save.stores.story", "retried"),
        );
        this.settleWrite(result, () => {
            this.dirtyAnimationAssets.add(asset.id);
        });
    }

    /**
     * Stamp a story's library entry with the moment its document reached the disk.
     *
     * Marks the index dirty only when the stamp actually moves. Unconditionally marking it would
     * make every save of any document a save of the index too, which is most of what per-file
     * tracking is here to stop.
     */
    private markStoryEntrySaved(storyId: StoryId, updatedAt?: string): void {
        const entry = this.getLibraryIndex().stories.find(story => story.id === storyId);
        if (!entry) {
            return;
        }
        const stamp = updatedAt ?? new Date().toISOString();
        if (entry.updatedAt === stamp) {
            return;
        }
        entry.updatedAt = stamp;
        this.libraryStampsDirty = true;
    }

    private setDirty(value: boolean): void {
        if (this.dirty === value) {
            return;
        }
        this.dirty = value;
        this.events.emit("dirtyChanged", value);
    }

    private emitPluginActionsChanged(): void {
        this.events.emit("pluginActionsChanged", this.listPluginActions());
    }

    private generateUniqueStoryId(): StoryId {
        const uuid = this.getUuidService();
        for (let attempts = 0; attempts < 10; attempts += 1) {
            const storyId = uuid.generate();
            assertValidStoryId(storyId);
            if (!this.getStoryEntry(storyId)) {
                return storyId;
            }
        }
        throw new RendererError("Failed to generate a unique story id");
    }

    private generateUniqueAnimationId(): StoryAnimationAssetId {
        const uuid = this.getUuidService();
        for (let attempts = 0; attempts < 10; attempts += 1) {
            const animationId = uuid.generate();
            if (!this.getAnimationIndex().animations.some(animation => animation.id === animationId)) {
                return animationId;
            }
        }
        throw new RendererError("Failed to generate a unique story animation id");
    }

    private getSceneOrThrow(document: StoryDocument, sceneId: StorySceneId): StoryScene {
        const scene = document.scenes[sceneId];
        if (!scene) {
            throw new RendererError(`Scene not found: ${sceneId}`);
        }
        return scene;
    }

    private cloneScene(scene: StoryScene): StoryScene {
        return JSON.parse(JSON.stringify(scene)) as StoryScene;
    }

    /**
     * Everything a structural deletion inside one story can destroy.
     *
     * Whole-shape rather than a hand-written list of what each deletion touches. Deleting a chapter
     * removes the chapter, every scene in it, that scene's id from the chapter's list, and re-points
     * `entrySceneId` if it happened to name one of them - four consequences from one call, and a
     * restore that enumerates them is a restore that will be wrong the first time a fifth is added.
     * Deletions are rare enough that the clone costs nothing worth measuring.
     */
    private captureStoryStructure(storyId: StoryId): StoryStructureSnapshot {
        const document = this.getStoryDocument(storyId);
        return JSON.parse(JSON.stringify({
            chapters: document.chapters,
            scenes: document.scenes,
            entrySceneId: document.entrySceneId,
            unassignedSceneIds: document.unassignedSceneIds,
        })) as StoryStructureSnapshot;
    }

    private applyStoryStructure(storyId: StoryId, snapshot: StoryStructureSnapshot): void {
        this.mutateDocument(storyId, document => {
            const restored = JSON.parse(JSON.stringify(snapshot)) as StoryStructureSnapshot;
            document.chapters = restored.chapters;
            document.scenes = restored.scenes;
            if (restored.entrySceneId === undefined) {
                delete document.entrySceneId;
            } else {
                document.entrySceneId = restored.entrySceneId;
            }
            if (restored.unassignedSceneIds === undefined) {
                delete document.unassignedSceneIds;
            } else {
                document.unassignedSceneIds = restored.unassignedSceneIds;
            }
        });
    }

    /**
     * Record an edit to the outline - a deletion, a scene or chapter changing places, a split or a
     * merge - as one undo step.
     *
     * The project stack by default, because most of these edits are not *in* a document the author
     * has open: they are made from the story panel, and that is where Ctrl+Z reaches from
     * (`resolveWorkspaceUndoScope`). `scopeId` is for the ones that are: a split, a merge or a move
     * to another scene runs from the scene editor, so it has to land on the stack that editor's
     * Ctrl+Z reads, or the keystroke undoes the author's previous edit and leaves the split standing.
     *
     * `before` is captured by the caller ahead of the mutation; `after` is taken here, so undo and
     * redo are the same operation in opposite directions and neither has to re-derive what changed.
     */
    private recordStructuralChange(
        storyId: StoryId,
        label: HistoryLabel,
        before: StoryStructureSnapshot,
        scopeId: HistoryScopeId = projectHistoryScope(),
    ): void {
        const after = this.captureStoryStructure(storyId);
        this.getHistoryService().pushCommand(scopeId, {
            label,
            undo: () => this.opSink
                ? this.restoreStructureThroughSink(storyId, after, before, "undo", "outline")
                : this.applyStoryStructure(storyId, before),
            redo: () => this.opSink
                ? this.restoreStructureThroughSink(storyId, before, after, "redo", "outline")
                : this.applyStoryStructure(storyId, after),
        });
    }

    /*
     * ⚠ Steps recorded while a team project was offline, taken after it reconnected. The server owns
     * the stories by then: a write here would land on this machine alone, and a structure snapshot
     * written back would also take back every scene other authors changed meanwhile. The two helpers
     * below send what the step changed as operations instead.
     */

    /**
     * Put back what a structure step changed - the scenes that differ between its two sides, and the
     * outline when it changed - as operations, and only while each still reads as the step left it.
     * `"scenes"` compares the scenes alone, for a step about one scene's contents.
     */
    private restoreStructureThroughSink(
        storyId: StoryId,
        expected: Partial<StoryStructureSnapshot>,
        target: Partial<StoryStructureSnapshot>,
        direction: "undo" | "redo",
        reach: "outline" | "scenes",
    ): void {
        const current = this.getStoryDocument(storyId);
        const next = JSON.parse(JSON.stringify(current)) as StoryDocument;
        const sceneIds = new Set([...Object.keys(expected.scenes ?? {}), ...Object.keys(target.scenes ?? {})]);
        for (const sceneId of sceneIds) {
            const from = expected.scenes?.[sceneId];
            const to = target.scenes?.[sceneId];
            if (sameRecord(from, to)) {
                continue;
            }
            if (!sameRecord(current.scenes[sceneId], from)) {
                refuseTeamStep(this.getContext(), direction, from && !current.scenes[sceneId] ? "gone" : "changed");
            }
            if (to) {
                next.scenes[sceneId] = this.cloneScene(to);
            } else {
                delete next.scenes[sceneId];
            }
        }
        if (reach === "outline") {
            const outline = (document: Partial<StoryStructureSnapshot>) => ({
                chapters: document.chapters ?? [],
                entrySceneId: document.entrySceneId ?? null,
                unassignedSceneIds: document.unassignedSceneIds ?? [],
            });
            if (!sameRecord(outline(expected), outline(target))) {
                if (!sameRecord(outline(current), outline(expected))) {
                    refuseTeamStep(this.getContext(), direction, "changed");
                }
                const restored = JSON.parse(JSON.stringify(outline(target))) as ReturnType<typeof outline>;
                next.chapters = restored.chapters;
                if (restored.entrySceneId === null) {
                    delete next.entrySceneId;
                } else {
                    next.entrySceneId = restored.entrySceneId;
                }
                if (target.unassignedSceneIds === undefined) {
                    delete next.unassignedSceneIds;
                } else {
                    next.unassignedSceneIds = restored.unassignedSceneIds;
                }
            }
        }
        for (const op of storyDiffToOps(current, next)) {
            this.handedToSink(storyId, op);
        }
    }

    /**
     * Run a step's own writes against a copy of the story and send the operations they made. For the
     * steps that re-derive what to do from the document as it stands - they read and write through
     * {@link getStoryDocument} and {@link applyOp}, which the copy stands in for meanwhile.
     */
    private sendStepThroughSink(storyId: StoryId, run: () => void): void {
        const draft = { storyId, document: JSON.parse(JSON.stringify(this.getStoryDocument(storyId))) as StoryDocument, ops: [] as LiveStoryOp[] };
        this.stepDraft = draft;
        try {
            run();
        } finally {
            this.stepDraft = null;
        }
        for (const op of draft.ops) {
            this.handedToSink(storyId, op);
        }
    }

    private getHistoryService(): HistoryService {
        return this.getContext().services.get<HistoryService>(Services.History);
    }

    private cleanName(value: string, fallback: string): string {
        return value.trim() || fallback;
    }

    private cleanOptionalString(value: string): string | undefined {
        const trimmed = value.trim();
        return trimmed || undefined;
    }

    /**
     * The internal name for a scene about to join `document`, unique among the scenes already in it.
     * Called only where a scene is made; see {@link mintSceneRuntimeName} for why never on a rename.
     */
    private mintRuntimeName(document: StoryDocument, name: string): string {
        return mintSceneRuntimeName(name, document, () => `scene_${this.getUuidService().generate(true)}`);
    }

    private getFileSystem(): FileSystemService {
        return this.getContext().services.get<FileSystemService>(Services.FileSystem);
    }

    private getUuidService(): UuidService {
        return this.getContext().services.get<UuidService>(Services.Uuid);
    }

    private getIndexPath(): string {
        return this.getContext().project.resolve(ProjectNameConvention.EditorStoryIndex);
    }

    private getStoryDocumentPath(storyId: StoryId): string {
        assertValidStoryId(storyId);
        return this.getContext().project.resolve(ProjectNameConvention.EditorStoryDocument(storyId));
    }

    private getAnimationIndexPath(): string {
        return this.getContext().project.resolve(ProjectNameConvention.EditorStoryAnimationIndex);
    }

    private getAnimationAssetPath(animationId: StoryAnimationAssetId): string {
        return this.getContext().project.resolve(ProjectNameConvention.EditorStoryAnimationDocument(animationId));
    }

    private async ensureStoryDirs(): Promise<void> {
        await this.ensureDir(this.getContext().project.resolve(ProjectNameConvention.EditorStory));
        await this.ensureDir(this.getContext().project.resolve(ProjectNameConvention.EditorStoryStories));
        await this.ensureDir(this.getContext().project.resolve(ProjectNameConvention.EditorStoryAnimations));
    }

    private async ensureStoryDocumentDir(storyId: StoryId): Promise<void> {
        assertValidStoryId(storyId);
        await this.ensureStoryDirs();
        await this.ensureDir(this.getStoryDocumentDir(storyId));
    }

    /**
     * Make sure `dir` exists, asking the disk only the first time.
     *
     * Every save used to re-ask. A one-line edit on a 300-scene project spent 21 ms of its 196 ms
     * flush on seven `isDirExists` round trips - three for the story tree, one for the document's own
     * directory, then the same three again for the library index - all of them re-confirming
     * directories that `init` verified before the project was even shown.
     *
     * **A stale "yes" is accepted on purpose**, and it is safe for two independent reasons:
     *
     *  - The check is duplicated in the main process anyway. The write itself creates its scratch
     *    sibling *in* the directory (`Fs.writeFileNoFollowOrCreate` -> `createTempSibling`), so a
     *    directory that is not there answers `NOT_FOUND` from the `open`. So a directory that
     *    disappears under a running Studio - a VCS checkout, another window, the author in Explorer
     *    - fails the *write*, loudly, whatever this memo believes. The write-grant route these
     *    writers used to take reached the same answer a different way, by stat'ing the parent in
     *    `allocateWrite` (privilegedAction.ts) before minting the URL.
     *  - A failed write is not swallowed: the debt is re-owed (see {@link writeStoryDocument}) and
     *    the writers below drop the memo, so the auto-saver's next retry re-checks the disk and
     *    re-creates whatever went missing. A stale entry therefore costs one failed attempt, never a
     *    lost edit.
     *
     * The memo is keyed by *absolute* path, which is what makes a project switch invalidate it for
     * free: another project resolves to other paths and simply misses. {@link reloadFromDisk} and
     * {@link removeStory} clear it explicitly, because those are the two moments where the tree this
     * service is looking at changes without the paths changing with it.
     */
    private async ensureDir(dir: string): Promise<void> {
        if (this.verifiedDirs.has(dir)) {
            return;
        }
        const fs = this.getFileSystem();
        const exists = await fs.isDirExists(dir);
        if (!exists.ok) {
            throw new RendererError(exists.error.message || "Failed to access story directory");
        }
        if (!exists.data) {
            const created = await fs.createDir(dir);
            if (!created.ok) {
                throw new RendererError(created.error.message || "Failed to create story directory");
            }
        }
        this.verifiedDirs.add(dir);
    }

    /**
     * Forget what this service believes about the disk's shape.
     *
     * Called from every write that did not land, so the retry re-checks rather than repeating the
     * same doomed attempt forever, and from the two places the working tree is replaced underneath
     * us. Never called on a *refused* write: a freeze latch says nothing about directories.
     */
    private forgetVerifiedDirs(): void {
        this.verifiedDirs.clear();
    }

    private getStoryDocumentDir(storyId: StoryId): string {
        assertValidStoryId(storyId);
        return this.getContext().project.resolve(ProjectNameConvention.EditorStoryStories, `${storyId}/`);
    }
}

/**
 * The sentence a story refused by the schema ladder gets, or null when this failure is not one.
 *
 * Both ends of the ladder, in the author's own language, and named the same way the lint report
 * names them - one document, one wording, wherever the failure surfaces. Null for every other
 * failure: a truncated write has no version to state, and the parser's own text is the better
 * answer there.
 */
function describeStoryDocumentRefusal(storyName: string, error: unknown): string | null {
    const tooOld = findStoryDocumentTooOldError(error);
    if (tooOld) {
        return translate("lint.message.storyTooOld", {
            story: storyName,
            version: tooOld.version,
            minimum: tooOld.minimumVersion,
        });
    }
    const tooNew = findStoryDocumentTooNewError(error);
    if (tooNew) {
        return translate("lint.message.storyTooNew", {
            story: storyName,
            version: tooNew.version,
            supported: tooNew.supportedVersion,
        });
    }
    return null;
}

/**
 * Run `work` when the renderer is idle, handing it a check for whether the idle period has time left.
 * Falls back to a short timer where `requestIdleCallback` does not exist (tests, older hosts), with a
 * fixed budget per turn.
 */
function whenIdle(work: (hasTime: () => boolean) => void): { cancel: () => void } {
    if (typeof requestIdleCallback === "function") {
        const handle = requestIdleCallback(deadline => work(() => deadline.timeRemaining() > 2), { timeout: 2000 });
        return { cancel: () => cancelIdleCallback(handle) };
    }
    const handle = setTimeout(() => {
        const until = Date.now() + 8;
        work(() => Date.now() < until);
    }, 50);
    return { cancel: () => clearTimeout(handle) };
}
