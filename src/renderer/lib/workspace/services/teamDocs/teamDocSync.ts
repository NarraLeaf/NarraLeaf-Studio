import type { LiveDerived, LiveDocument, LiveStoryOp } from "@shared/live/ops";
import { isProjectDocumentPath, isTeamFilePath, isWholeFilePath, PROJECT_AREAS, projectAreaOf, projectDocumentPath, type ProjectArea, type ProjectOp, type TeamFileContent, type TeamFileDocument, type TeamFileOp, type TeamStoryLibraryOp } from "@shared/authority/project";
import { ASSET_CATEGORY_TYPE_NAMES, projectOpClaimKeys } from "@shared/authority/project";
import type { StoryDocument, StoryId, StoryLibraryEntry } from "@shared/types/story";
import { storyDiffToOps } from "@shared/story/storyDiffToOps";
import { applyStoryOpToDocument } from "@shared/story/applyStoryOp";
import type { TeamDocHandler } from "./teamDocWiring";
import type { TeamBefore } from "./teamUndo";
import type { UITransactionReply } from "../ui-editor/UIDocumentService";
import { sameJsonValue } from "@shared/documents/specs/diffHelpers";
import { openTeamDocState } from "./teamDocOpening";
import { TeamEarlyEdits } from "./teamEarly";
import { batchRows, documentPieces, fitsOneEdit, splitEdit, splitStoryOp } from "./teamLargeEdits";
import {
    bytesOf,
    ChunkedFile,
    contentFor,
    decodeBase64,
    encodeBase64,
    isAssetContentPath,
    isAssetMetadataPath,
    isAssetOrderPath,
    manifestOf,
    nameOf,
    otherSpelling,
    PRESENT,
    recordedDigests,
    recordsKeeping,
    surveySince,
    type TeamFileBytes,
    type TeamFileChange,
    type TeamFilePorts,
} from "./teamFileSync";
import { showsInALook, type TeamUnsharedFile } from "./teamFileNames";
import { foldPath } from "@shared/vcs/workingSet";

/** How long after a write to a project file this looks for whole files to send. */
const SCAN_DELAY_MS = 400;
/** And how often regardless: some writers (the project file) do not pass through the observed boundary. */
const SCAN_EVERY_MS = 10_000;
/** How long until a follow that had to stop, though the server can be reached, is tried again. */
const FOLLOW_AGAIN_MS = 15_000;
/** How long until files that could not be brought down are asked for again, by how often they have been. */
const OWED_AGAIN_MS = [30_000, 2 * 60_000, 10 * 60_000];
/**
 * How often an asset's content is asked for while the server's bytes are not the ones its record
 * states, before it is left as the server has it: a version saved while the transfer was still on
 * its way holds them a snapshot later, and one that never will is not downloaded without end.
 */
const UNMATCHED_TRIES = 3;
/** Every file that holds asset records, one for each type of asset. */
const ASSET_RECORD_PATHS = [...new Set(Object.values(ASSET_CATEGORY_TYPE_NAMES).flat())].map(assetType => projectDocumentPath({ doc: "assets", assetType }));

type WriteAnswer = "landed" | "refused" | "timeout";

/**
 * Why a whole file was turned away for where it is put: the project has a folder at its path, a
 * file where one of its folders would be, or another spelling of it. The server compares the path
 * with every path the project has - documents and assets among them, and files this window has
 * not been told of yet - and answers before it looks at the edit.
 *
 * ❗ **Nothing is wrong with the file, and nothing of the server's is to be put in its place.** So
 * it is not kept as a conflict and not put back: the server has no file at that path, and putting
 * that back deletes the author's. It stays where it is, unsent, and the author is told why, as for
 * a file that is not sent for what it is called (`tellUnshared`).
 */
const NAME_TAKEN = "name-taken";

/**
 * The put that waits on the removal at `index`: the same file under the new spelling of its name.
 * Undefined for any other change.
 *
 * ❗ **While the old spelling stands on the server, the new one is not sent.** The server holds one
 * spelling of a file and refuses a second, and it refuses before it looks at the edit - which reads
 * here as a server that could not be reached, so the same put went out on every look after. A
 * removal that was refused is therefore the end of both steps for this look: the old name is put
 * back as the server has it, and the next look finds whatever is to be done then. The author's file
 * is kept with the conflict, under the name they gave it - the one "use mine" can put it back at
 * once the rename has gone through.
 */
function respelledTo(changes: readonly TeamFileChange[], index: number): TeamFileChange | undefined {
    const change = changes[index];
    const next = changes[index + 1];
    return change !== undefined && change.bytes === null && next?.respells === change.path ? next : undefined;
}

/**
 * One window's half of a team project whose documents live on the Team server.
 *
 * **Opening a team project is following it.** There is no room and no host: the server holds the
 * project's current state, every edit made here is sent to it as an intent, and every edit anybody
 * makes - this window's included - arrives back as an effect, numbered by the server, which this
 * applies in that order, so two windows that have applied the same seq hold the same documents.
 * This window's own edits are drawn as they go out, ahead of that order, and settled by the answer
 * (`./teamEarly`, and the story's own two copies): a refused one is taken back off the screen.
 *
 * **Offline is a mode, not a failure.** While the server cannot be reached the author keeps
 * editing their own copy. The copy the server and this window last agreed on is kept beside it
 * (the *base*, with the seq it stood at). On reconnecting, the difference between base and copy
 * becomes story operations (`storyDiffToOps`), the copy goes back to the base, this window catches
 * up on everything that happened meanwhile, and the operations are sent as intents stamped with
 * the base's seq. The server lands whatever nobody else touched; a row somebody changed in the
 * meantime comes back as a conflict, which is reported - with what the author had written - so
 * nothing they typed is silently lost.
 *
 * Everything it touches is a port, so all of the above runs in a test without a server, a socket
 * or a workspace.
 *
 * **Every other file travels whole** (see `./teamFileSync`): a file with no finer operations is
 * sent whenever it is written, and offline every changed file - the documents too - is sent whole on
 * reconnecting, stamped with the seq it was based on. Stories alone are replayed row by row.
 */
export class TeamDocSync {
    private appliedSeq = 0;
    private readonly pending = new Map<number, TeamDocEffect>();
    private catchingUp: Promise<void> | null = null;
    private online = false;
    private started = false;
    /** Identifies the start whose state load is still current. */
    private startGeneration = 0;
    private stopListening: (() => void) | null = null;
    private stopConnection: (() => void) | null = null;
    private nextClient = 0;
    private view: TeamDocView = { state: "starting", seq: 0, conflicts: [], mayEdit: true };
    private readonly listeners = new Set<(view: TeamDocView) => void>();
    /** Offline: what this window and the server last agreed on, and the seq it stood at. */
    private offlineBase: TeamDocOfflineBase | null = null;
    /** Offline story operations and the complete documents they came from, until replay finishes. */
    private replay: TeamDocReplay | null = null;
    /**
     * This window's story edits sent live whose answer never came back, by the id each went out
     * under, in the order they were made. Each went into the copy to be replayed; the server may
     * have applied it all the same. The next follow takes them into its replay (see
     * {@link TeamDocReplay.ifLanded}) and clears this.
     */
    private readonly unanswered = new Map<string, { storyId: StoryId; op: LiveStoryOp | TeamStoryLibraryOp }>();
    /**
     * This window's edits of every other document that were sent live and not answered yet, by id, in
     * the order they were made. Each is on screen already ({@link early}), and so in the documents an
     * offline base is taken from: nothing would show it as a change. So one still here when a follow
     * begins is sent again, under the same id - the server keeps one effect per id, so one that did
     * land is answered with what it did.
     */
    private readonly unsettled = new Map<string, TeamDocSentEdit>();
    /** Whole files sent whose answer never came, by the id each went out under. */
    private readonly unansweredFiles = new Set<string>();
    private saveQueued = false;
    /**
     * While a follow brings this window in step: the id of each effect applied, by seq, so the
     * replay can tell which of {@link unanswered} the server applied. Null outside a follow.
     */
    private seen: Map<number, string> | null = null;
    /** For the follow under way: ids of edits this window sent whose answer it never heard. See {@link isOwn}. */
    private unheard: ReadonlySet<string> = new Set();
    /**
     * For the follow under way: the seq at which anybody else last wrote each record, from the log it
     * read. What an edit made offline collides with, told here because the server can only be asked
     * about one point in the log: an edit made after some of the author's own had landed would collide
     * with those too.
     */
    private readonly othersWrote = new Map<string, number>();
    /** Whether that log has a hole: a version was taken in place of effects this did not read. */
    private logSkipped = false;
    /** Whether the copy a replay starts from is itself in doubt, until the replay is through. */
    private repairing = false;
    /** State writes share one order with conflict additions and removals. */
    private stateQueue: Promise<void> = Promise.resolve();
    private persistenceBlocked = false;
    /**
     * Whole files the server turned away for where they are put (`NAME_TAKEN`), by what was in each.
     * A look does not send one again while it holds the same bytes: the answer is the same, and a
     * large file would go up whole every few seconds to hear it. A follow asks again.
     */
    private readonly nameTaken = new Map<string, string>();
    /**
     * Whether this copy is known to differ from the server's: an effect did not apply to it, or an
     * edit could not be taken back out of it. It is written with the state (as seq -1) whatever is
     * applied after, until the copy has been taken from the server again - which the next follow does,
     * in this window or the next.
     */
    private diverged = false;
    /**
     * The seq of the last restore this window has taken: everything before it was replaced at once.
     * What was edited before it is about a project that is no longer there, and is not sent over it.
     */
    private restoredThrough = 0;
    /** The last restore the author was told of, by seq: the log and the topic both report one. */
    private restoredTold = 0;
    /** Whether a restore was found that could not be taken: this copy is of before it. */
    private restoreMissed = false;
    private followAgain: ReturnType<typeof setTimeout> | null = null;
    /** While true, arriving effects wait in {@link pending}. See {@link holdEffects}. */
    private held = false;
    /** What waits for {@link held} to lift. See {@link released}. */
    private readonly waitingForRelease: Array<() => void> = [];
    /** Holds taken while a file is put back from the server; effects wait while any is up. */
    private fileHolds = 0;
    /** What this window and the server last agreed each whole file is: its digest, by path. */
    private known = new Map<string, string>();
    /** Whether {@link known} came from somewhere, rather than being empty for lack of a record. */
    private knownLoaded = false;
    /** Whole files sent and taken whose effect has not been applied yet: digest, by path. */
    private readonly sentFiles = new Map<string, string>();
    /** Effects on these paths are not applied up to the seq given: the file is being put back whole. */
    private readonly skipThrough = new Map<string, number>();
    /** File work - applying file effects, sending whole files, putting files back - one at a time. */
    private fileQueue: Promise<void> = Promise.resolve();
    /** The batch of file effects being applied, while one is. */
    private fileBatch: Promise<void> | null = null;
    private scanTimer: ReturnType<typeof setTimeout> | null = null;
    private scanInterval: ReturnType<typeof setInterval> | null = null;
    private stopObserving: (() => void) | null = null;
    /**
     * Files the server has and this window could not bring down, asked for again until they are here.
     *
     * ❗ **For an asset's content, "here" is the bytes its record states, not a file at its path.**
     * The path is the asset's id and stays when the bytes are replaced, so a file being there said
     * nothing: one whose transfer could not be collected, or whose record changed with a version
     * taken whole, was struck off this list for existing and stayed the old bytes for good. Such a
     * file is put here whenever its record comes to state another digest and the bytes did not come
     * with it ({@link noteRecords}), and {@link bringOwed} holds the file against the record.
     */
    private readonly owed = new Set<string>();
    private owedTimer: ReturnType<typeof setTimeout> | null = null;
    private owedTries = 0;
    /** Asset files written here as the server sent them, each with the digest of those bytes. */
    private readonly taken = new Map<string, string>();
    /** How often each asset file came from the server as other bytes than its record states. See {@link UNMATCHED_TRIES}. */
    private readonly unmatched = new Map<string, number>();
    /** Whether {@link bringOwed} is running. */
    private bringing = false;
    /** Whether the folder has been looked through for asset files its records name and it lacks. */
    private lookedForMissing = false;
    /**
     * The link session the server agreed this window's kernel on, or null. Nothing from the server is
     * taken and nothing is sent to it without one, and an agreement belongs to one connection: a
     * reconnect is a new session the server knows nothing about until it is asked again.
     */
    private agreed: string | null = null;
    /** Connecting runs one at a time, so a reconnect during a follow waits for it rather than racing it. */
    private following: Promise<void> = Promise.resolve();
    /** An offline base being captured after a connection was found gone mid-edit. */
    private capturing: Promise<void> | null = null;
    /** The sink the document services hand their edits to now. See {@link install}. */
    private sink: TeamDocHandler | null = null;
    /** Whether the author has been told, while {@link holding} is up, that an edit was not taken. */
    private holdingTold = false;
    /** A kernel mismatch already told to the author, so a reconnecting window does not repeat it. */
    private mismatchTold = false;
    /**
     * Files the author has been told are not kept in step, by path: what was said of each, and
     * whether a look for whole files would find it again. See {@link tellUnshared}.
     */
    private readonly unsharedTold = new Map<string, { said: string; whole: boolean }>();
    /**
     * Files the server holds that this disk keeps no file of their own for, each with the spelling
     * the one file is kept under here. See {@link heldUnder}.
     */
    private readonly respelled = new Map<string, string>();
    /** This window's edits drawn before the server answered, every document but the story. */
    private readonly early: TeamEarlyEdits | null;
    /** The ids minted while {@link collectSent} runs, innermost last. */
    private readonly collecting: string[][] = [];
    /** How each collected edit was answered (true: it is in the document), until it is asked. */
    private readonly answered = new Map<string, boolean>();
    /** UI transactions keep their own history even after the agent stops waiting. */
    private readonly uiTransactions = new Map<string, UITransactionReply>();
    private readonly answerWaiters = new Map<string, Set<() => void>>();
    /**
     * Per-language libraries (translations, voice takes) the server has been checked to hold, or is
     * being given, by path - for this connection. See {@link ensureLibrary}.
     */
    private readonly libraries = new Map<string, Promise<LibraryOutcome>>();

    public constructor(private readonly ports: TeamDocPorts) {
        const undo = ports.undo;
        this.early = undo?.takeBack === undefined
            ? null
            : new TeamEarlyEdits({
                apply: (document, op, derived) => this.ports.documents.apply(document, op, derived),
                before: (document, op) => undo.before(document, op) as never,
                takeBack: (document, op, derived, before) => undo.takeBack!(document, op, derived, before),
                redrawn: (id, snapshot) => {
                    if (snapshot.kind === "live" && snapshot.before?.op === "write-ui") {
                        this.uiTransactions.get(id)?.({ kind: "redrawn", before: snapshot.before.parts });
                    }
                },
                diverged: detail => this.markDiverged(detail),
            });
    }

    /**
     * Run `action`, answering the ids of the edits it sent. With {@link whenAnswered}, what an agent
     * waits on: every edit is on screen the moment it is sent, so the screen cannot say it landed.
     */
    public collectSent<T>(action: () => T): { result: T; sent: string[] } {
        const sent: string[] = [];
        this.collecting.push(sent);
        try {
            return { result: action(), sent };
        } finally {
            this.collecting.splice(this.collecting.lastIndexOf(sent), 1);
        }
    }

    /**
     * Whether every edit `sent` names is in the document - its effect came back, or it was applied
     * here to be replayed later. False as soon as one is refused, or when `timeoutMs` passes first.
     */
    public async whenAnswered(sent: readonly string[], timeoutMs: number): Promise<boolean> {
        return await this.waitForAnswer(sent, timeoutMs) === "landed";
    }

    public waitForAnswer(sent: readonly string[], timeoutMs: number): Promise<WriteAnswer> {
        return new Promise(resolve => {
            let timer: ReturnType<typeof setTimeout> | null = null;
            const check = (): boolean => {
                if (sent.some(id => this.answered.get(id) === false)) return finish("refused");
                if (sent.every(id => this.answered.get(id) === true)) return finish("landed");
                return false;
            };
            const finish = (answer: WriteAnswer): true => {
                if (timer !== null) clearTimeout(timer);
                for (const id of sent) {
                    this.answered.delete(id);
                    const waiters = this.answerWaiters.get(id);
                    waiters?.delete(check);
                    if (waiters?.size === 0) {
                        this.answerWaiters.delete(id);
                        this.collectedIds.delete(id);
                    }
                }
                resolve(answer);
                return true;
            };
            if (check()) return;
            for (const id of sent) {
                const waiters = this.answerWaiters.get(id) ?? new Set();
                waiters.add(check);
                this.answerWaiters.set(id, waiters);
            }
            timer = setTimeout(() => finish("timeout"), timeoutMs);
        });
    }

    /** Note how a collected edit was answered. */
    private noteAnswer(clientId: string, landed: boolean): void {
        if (!landed) {
            this.uiTransactions.get(clientId)?.({ kind: "refused" });
            this.uiTransactions.delete(clientId);
        }
        if (!this.answerWaiters.has(clientId) && !this.collectedIds.has(clientId)) return;
        this.collectedIds.delete(clientId);
        this.answered.set(clientId, landed);
        for (const check of [...(this.answerWaiters.get(clientId) ?? [])]) check();
    }

    /** Ids collected and not answered yet. */
    private readonly collectedIds = new Set<string>();

    /** Mint the id of an edit going out, collecting it when {@link collectSent} is running. */
    private mintSent(): string {
        const clientId = this.mintClientId();
        if (this.collecting.length > 0) {
            for (const list of this.collecting) list.push(clientId);
            this.collectedIds.add(clientId);
        }
        return clientId;
    }

    /** Take an edit of this window's own back off the screen. True when it was on it. */
    private withdraw(document: LiveDocument, clientId: string): boolean {
        if (this.early?.refuse(document, clientId)) return true;
        return this.ports.documents.abandoned?.(document, clientId) ?? false;
    }

    public getView(): TeamDocView {
        return this.view;
    }

    public onChanged(listener: (view: TeamDocView) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /**
     * Begin following the project.
     *
     * Reads where this window left off (a seq, and an offline base if it closed while offline),
     * brings its tree to what the server has, and from then on follows the project's `doc` topic.
     */
    public async start(): Promise<void> {
        if (this.started) {
            return;
        }
        this.started = true;
        const generation = ++this.startGeneration;
        const saved = await this.ports.state.load();
        if (generation !== this.startGeneration) {
            return;
        }
        // Already done where the workspace did it as it opened; the state is then returned as it is.
        const held = saved === null ? null : await openTeamDocState(saved, { story: this.ports.story, apply: this.ports.documents.apply, files: this.ports.files }).catch(error => {
            console.warn("[TeamDocSync] could not record the copy this window opened with", error);
            return saved;
        });
        if (generation !== this.startGeneration) {
            return;
        }
        this.offlineBase = held?.offline ?? null;
        this.replay = held?.replay ?? null;
        this.set({ conflicts: (held?.conflicts ?? []).map(loadConflict) });
        this.appliedSeq = held?.seq ?? -1;
        this.unsettled.clear();
        for (const edit of held?.unsettled ?? []) this.unsettled.set(edit.clientId, { ...edit, here: true });
        this.diverged = held !== null && held.seq < 0 && held.offline !== undefined;
        this.known = new Map(Object.entries(held?.files ?? {}));
        this.knownLoaded = held?.files !== undefined;
        this.owed.clear();
        for (const path of held?.owed ?? []) this.owed.add(path);
        this.lookedForMissing = false;
        const files = this.ports.files;
        if (files !== undefined) {
            this.stopObserving = files.observe(path => {
                // A file that will not be sent for its name is looked at as well: the look is what
                // says so, and the author hears it now rather than at the next one that comes round.
                if (showsInALook(path)) this.queueScan();
            });
            this.scanInterval = setInterval(() => this.queueScan(), SCAN_EVERY_MS);
        }
        this.stopListening = this.ports.listen(payload => this.receive(payload));
        this.stopConnection = this.ports.onConnection(online => {
            void (online ? this.goOnline() : this.goOffline()).catch(error => this.storageFailure(error));
        });
        if (this.ports.isOnline()) {
            await this.goOnline();
        } else {
            if (held !== saved) await this.persist();
            await this.goOffline();
        }
    }

    /**
     * Stop following the project. Answers once every write of the state asked before this has
     * landed - the moment from which whoever stopped it may write the state themselves.
     *
     * ❗ **Once stopped, the state on disk is no longer this follow's to write, and neither is the
     * folder.** Making a personal copy stops the follow and then puts its own record where the
     * state was. Work that was under way went on regardless: an answer from the server that came
     * after was kept as a conflict, a file was put back as the server has it, a file that had
     * arrived was written - each of them saving the state, over that record, so the copy could no
     * longer go back to the team. So from here nothing asks for a write of the state
     * ({@link queueState}), file work that has not begun does not begin, and file work under way
     * asks before it writes ({@link enqueue}). What was asked before is let through: it records
     * what happened while the project was followed.
     */
    public stop(): Promise<void> {
        this.startGeneration += 1;
        this.stopListening?.();
        this.stopConnection?.();
        this.stopObserving?.();
        this.stopListening = null;
        this.stopConnection = null;
        this.stopObserving = null;
        if (this.scanTimer !== null) clearTimeout(this.scanTimer);
        if (this.scanInterval !== null) clearInterval(this.scanInterval);
        if (this.followAgain !== null) clearTimeout(this.followAgain);
        if (this.owedTimer !== null) clearTimeout(this.owedTimer);
        this.owedTimer = null;
        this.followAgain = null;
        this.scanTimer = null;
        this.scanInterval = null;
        this.install(null);
        this.early?.clear();
        // The draws stay: this window's copy keeps them (a detach commits it as a personal copy), so
        // the history command behind each one is settled as landed rather than removed under it.
        for (const receive of this.uiTransactions.values()) receive({ kind: "landed" });
        this.uiTransactions.clear();
        this.online = false;
        this.agreed = null;
        this.started = false;
        return this.stateQueue;
    }

    /** Save what the project holds now as a history version. */
    public async saveVersion(label?: string): Promise<TeamDocOutcome<{ revision?: string }>> {
        const answered = await this.ports.call("doc.snapshot", label === undefined ? {} : { label });
        if (!answered.ok) {
            return answered;
        }
        const revision = readText(answered.value, "revision");
        return { ok: true, value: revision === undefined ? {} : { revision } };
    }

    /** Put one version back as the current state, as a new version. */
    public async restoreVersion(revision: string): Promise<TeamDocOutcome<null>> {
        const answered = await this.ports.call("doc.restore", { revision });
        return answered.ok ? { ok: true, value: null } : answered;
    }

    /** Forget the conflicts reported so far. */
    public dismissConflicts(): void {
        const dismissed = this.view.conflicts;
        void this.updateConflicts(() => []).then(
            () => this.letGoOf(dismissed).catch(error => console.warn("[TeamDocSync] what a dismissed conflict described could not be brought to the project's", error)),
            error => this.storageFailure(error),
        );
    }

    /**
     * Conflicts were answered for the project's version. Where one was of asset records, the bytes
     * the author's records described are still in the folder (see `followOnline`): each asset the
     * project records otherwise is asked of the server, and what was put aside is let go.
     */
    private async letGoOf(conflicts: readonly TeamDocConflict[]): Promise<void> {
        const files = this.ports.files;
        if (files === undefined) return;
        let records = false;
        for (const conflict of conflicts) {
            if (conflict.kind !== "file" || conflict.mine === null || !isAssetMetadataPath(conflict.path)) continue;
            records = true;
            const here = await files.read(conflict.path);
            if (here !== null) this.noteRecords(conflict.mine, here);
        }
        if (!records) return;
        await this.sweepAside();
        await this.persist();
        void this.bringOwed();
    }

    /** Keep an asset's bytes the author replaced and the project did not take, where {@link authorBytes} finds them. */
    private async keepContentAside(change: TeamFileChange): Promise<void> {
        if (change.bytes === null || change.recorded === undefined) return;
        try {
            await this.ports.files?.keepAside?.(change.recorded, change.bytes);
        } catch (error) {
            // The file itself is still the author's for as long as nothing replaces it.
            console.warn("[TeamDocSync] an asset's replaced content could not be put aside", error);
        }
    }

    /** Let go of everything put aside that no conflict still open describes. */
    private async sweepAside(): Promise<void> {
        const files = this.ports.files;
        if (files?.sweepAside === undefined) return;
        const described = new Set<string>();
        for (const conflict of this.view.conflicts) {
            if (conflict.kind !== "file" || conflict.mine === null || !isAssetMetadataPath(conflict.path)) continue;
            for (const digest of recordedDigests(conflict.mine).values()) described.add(digest);
        }
        await files.sweepAside(described).catch(error => console.warn("[TeamDocSync] what was put aside could not be cleared", error));
    }

    /**
     * The bytes an author's record states for an asset: the file in the folder while it is those,
     * else what was put aside - which is then put back in the folder, where the author keeps it.
     *
     * ❗ **Put back here, not left for the edit to bring.** Bytes past the inline size go up as a
     * transfer, and the machine that sent a transfer does not collect it: the author's own
     * replacement came back as a file "still to come" and never came. Everybody else then held
     * the version the author had kept, and the author alone the one they had turned down.
     */
    private async authorBytes(files: TeamFilePorts, file: string, digest: string): Promise<Uint8Array | null> {
        const disk = await files.read(file);
        if (disk !== null && (await files.digest(disk)) === digest) return disk;
        const aside = (await files.readAside?.(digest).catch(() => null)) ?? null;
        if (aside === null || (await files.digest(aside)) !== digest) return null;
        await this.enqueue(() => files.write(file, aside));
        const now = await files.read(file);
        return now !== null && (await files.digest(now)) === digest ? aside : null;
    }

    /**
     * "Use mine" for asset records: the bytes they describe go up first, wherever the project's
     * records state others, and then the records.
     *
     * ❗ **The records alone would describe bytes nobody else has.** They were refused while the
     * assets replaced under them stayed here unsent (see `followOnline`), so sent by themselves
     * they gave every teammate the author's record over the project's bytes.
     *
     * An asset whose bytes can no longer be had - the file was replaced again since, and nothing was
     * put aside - stays as the project records it: the rest of the author's records still stand.
     */
    private async sendMineRecords(path: string, mine: Uint8Array): Promise<TeamDocAnswer> {
        const files = this.ports.files;
        if (files === undefined) return this.sendFile({ path, bytes: mine }, this.appliedSeq);
        const current = await this.readCurrent(path);
        if (current === null) return { kind: "refusal", reason: "unreachable" };
        const theirs = current.bytes === null ? new Map<string, string>() : recordedDigests(current.bytes);
        const gone = new Set<string>();
        for (const [file, digest] of recordedDigests(mine)) {
            if (theirs.get(file) === digest) continue;
            const bytes = await this.authorBytes(files, file, digest);
            if (bytes === null) {
                gone.add(file);
                continue;
            }
            const answer = await this.sendFile({ path: file, bytes, recorded: digest }, this.appliedSeq);
            // "Nothing there" is the server holding these very bytes already.
            if (answer.kind === "refusal" && answer.reason !== "nothing-there") return answer;
        }
        const records = gone.size === 0 ? mine : recordsKeeping(mine, current.bytes, gone) ?? mine;
        return this.sendFile({ path, bytes: records }, this.appliedSeq);
    }

    /**
     * Let the author's offline version of one conflicted edit win: send it again as an ordinary live
     * edit, which lands over whatever is there now. Answers whether the server took it.
     *
     * ❗ **A file the server already holds as the author has it is the author's version having won.**
     * The server answers such a put "nothing there": the file is byte for byte what it has (or, for
     * a removal, already gone) - a teammate put the same, or the author did from another machine.
     * Read as a refusal, the conflict could never be applied and never went away, short of
     * dismissing every conflict there was. A story edit that changes nothing is not that: the row it
     * names may be gone, and what the author wrote is only in the conflict.
     */
    public async overrideConflict(index: number): Promise<boolean> {
        const conflict = this.view.conflicts[index];
        if (conflict === undefined || !this.online) {
            return false;
        }
        const answer = conflict.kind === "file"
            ? await this.sendMine(conflict)
            : await this.sendStoryOp(conflict.storyId, conflict.op);
        const held = conflict.kind === "file" && answer.kind === "refusal" && answer.reason === "nothing-there";
        if (answer.kind === "effect" || held) {
            try {
                await this.updateConflicts(conflicts => conflicts.filter(item => item !== conflict));
                await this.sweepAside();
                return true;
            } catch (error) {
                this.storageFailure(error);
            }
        }
        return false;
    }

    /**
     * Send the author's version of a conflicted file over whatever the server has now.
     *
     * ❗ **For a file the author renamed by its capitals, that is two steps, old name first.** The
     * conflict is kept when the removal of the old name is refused, under the new name, and the
     * old name is put back as the server has it. On a disk that keeps one file for both names the
     * next look sends the rename again and "use mine" has only the content left to put. On one
     * that tells them apart the old file now stands beside the renamed one, which is therefore not
     * sent at all (a second spelling), so nothing ever removes the old name - and the server, which
     * holds one spelling of a file, turned the put away every time it was tried. The conflict could
     * neither be applied nor go away. So while the server does not have the file under the new
     * name, the old one is removed first, as the rename itself would have.
     */
    private async sendMine(conflict: Extract<TeamDocConflict, { kind: "file" }>): Promise<TeamDocAnswer> {
        const from = conflict.renamedFrom;
        if (from !== undefined && conflict.mine !== null) {
            const held = await this.ports.call("doc.file", { path: conflict.path });
            if (!held.ok) return { kind: "refusal", reason: "unreachable", detail: held.problem.detail };
            if (readBoolean(held.value, "absent") === true) {
                const removed = await this.sendFile({ path: from, bytes: null }, this.appliedSeq);
                // "Nothing there" is the old name gone already: by a teammate, or by this rename.
                if (removed.kind === "refusal" && removed.reason !== "nothing-there") return removed;
            }
        }
        if (conflict.mine !== null && isAssetMetadataPath(conflict.path)) return this.sendMineRecords(conflict.path, conflict.mine);
        return this.sendFile({ path: conflict.path, bytes: conflict.mine }, this.appliedSeq);
    }

    /* -------------------------------------------------------------- connection */

    private goOnline(): Promise<void> {
        const run = this.following.then(async () => {
            const generation = this.startGeneration;
            try {
                if (this.held) await this.released();
                await this.followOnline();
            } catch (error) {
                if (!(error instanceof TeamDocStateError)) throw error;
                this.storageFailure(error);
            } finally {
                // A follow that stopped short without going offline (lost to a newer connection, or
                // thrown) leaves edits going into the copy, as before it began - never held for good.
                if (this.sink === this.holding) this.install(null);
                // Set once the copy was put back to the agreed base, which is when stopping short matters.
                const begun = this.seen !== null;
                this.seen = null;
                if (begun && generation === this.startGeneration) await this.putReplayBack().catch(error => this.storageFailure(error));
            }
        });
        this.following = run.catch(() => undefined);
        return run;
    }

    /** Whether a follow that began at `generation` on `link` no longer stands: stopped, switched, or reconnected. */
    private lost(generation: number, link: string): boolean {
        return generation !== this.startGeneration || this.agreed !== link || this.ports.link() !== link;
    }

    private async followOnline(): Promise<void> {
        const generation = this.startGeneration;
        if (!this.started) {
            return;
        }
        if (this.online && this.agreed !== null && this.agreed === this.ports.link()) {
            return;
        }
        if (this.online) {
            // Agreed on a connection that has since been replaced: what was agreed went with it.
            await this.goOffline();
        }
        await this.capturing;
        const link = this.ports.link();
        if (link === null || !this.ports.isOnline()) {
            await this.goOffline();
            return;
        }
        // **The kernel is agreed before anything is taken or sent.** Two machines applying the same
        // operation with different code drift apart silently, so a server that does not say it runs
        // this window's kernel - an older one that says nothing, or one on another version - is
        // treated as unreachable: edits stay here, kept for replay, until both sides match.
        const head = await this.ports.call("doc.head", { kernel: this.ports.kernel });
        if (generation !== this.startGeneration) {
            return;
        }
        if (!head.ok) {
            if (head.problem.code === "refused") this.tellMismatch(undefined, head.problem.detail);
            // Reachable but refusing, or not reachable after all: carry on as offline.
            await this.goOffline();
            return;
        }
        const theirs = readNumber(head.value, "kernel");
        if (readBoolean(head.value, "compatible") !== true || theirs !== this.ports.kernel) {
            this.tellMismatch(theirs);
            await this.goOffline();
            return;
        }
        if (readText(head.value, "session") !== link || this.ports.link() !== link) {
            // Agreed on a connection that is not the one there is now (a reconnect while asking):
            // ask again on the one there is.
            await this.goOffline();
            if (this.ports.isOnline() && this.ports.link() !== null && this.ports.link() !== link) void this.goOnline();
            return;
        }
        this.agreed = link;
        this.restoreMissed = false;
        this.mismatchTold = false;
        this.persistenceBlocked = false;
        this.online = true;
        const seq = readNumber(head.value, "seq") ?? 0;
        const mayEdit = readBoolean(head.value, "mayEdit") ?? true;
        const prunedThrough = readNumber(head.value, "prunedThrough") ?? 0;
        // From here to the end of the follow nothing is edited: see `holding`. Edits made before this
        // line are in the copy, and so in the replay taken from it below.
        this.install(mayEdit ? this.holding : null);
        this.set({ state: "syncing", mayEdit, areas: readAreas(head.value) });

        // Files changed here since this window and the server last agreed - offline, or while this
        // window was closed - are read before anything is written over them.
        const offline = this.offlineBase;
        const files = this.ports.files;
        const fileBase = offline?.seq ?? this.appliedSeq;
        let fileChanges: TeamFileChange[] = [];
        const putBack: string[] = [];
        this.unheard = new Set([...this.unsettled.keys(), ...this.unanswered.keys(), ...this.unansweredFiles, ...(this.replay?.ifLanded?.clientIds ?? [])]);
        this.othersWrote.clear();
        this.logSkipped = false;
        this.fileHolds += 1;
        try {
            for (const edit of [...this.unsettled.values()]) this.keepHere(edit);
            // Looked for whether or not this account may still edit. One that may not sends none of
            // them, and each is then treated as the server would treat it: refused, kept with what
            // the author has, and put back as the project has it. They were not looked for at all,
            // so a window that came back as a reviewer said nothing of the files it had changed and
            // went on holding a copy that was not the project's.
            if (files !== undefined && fileBase >= 0) {
                // What an editor holds and has not saved yet is a change like any other.
                await files.flush();
                const scope = offline?.files !== undefined ? "all" : "whole";
                const survey = offline?.files !== undefined
                    ? await surveySince(files, new Map(Object.entries(offline.files)), scope)
                    : this.knownLoaded ? await surveySince(files, this.known, scope) : null;
                if (survey !== null) {
                    fileChanges = survey.changes;
                    for (const [path, heldAs] of survey.merged) this.setAside(path, heldAs);
                    // Of interest to somebody who sends files, and to nobody else.
                    if (mayEdit) this.tellUnshared([...survey.unshared, ...this.stillTaken(survey.changes)], scope);
                }
            }

            // A copy that differs from the server's is recorded as it is before anything replaces it:
            // what was edited offline is replayed, and what makes it differ is in no operation.
            if (offline !== null && this.diverged && !(await this.keepLocalWork(generation, link))) {
                this.stayOffline(generation);
                return;
            }

            // Keep the complete author documents before restoring the agreed base.
            if (offline !== null) {
                if (this.replay?.shelved !== undefined) {
                    await this.takeUpReplay(this.replay, this.replay.shelved);
                } else if (this.replay === null) {
                    const stories = this.ports.story.snapshot();
                    // Each operation's id is minted once, here, and kept with the replay: see TeamDocReplay.
                    const operations = this.offlineOps(offline, stories).map(entry => ({ ...entry, clientId: this.mintClientId() }));
                    const ifLanded = this.ifLanded(offline, stories);
                    if (operations.length > 0 || ifLanded !== undefined) {
                        this.replay = { basedOn: offline.seq, stories, operations, ...(ifLanded === undefined ? {} : { ifLanded }) };
                        try {
                            await this.persist();
                        } catch (error) {
                            this.replay = null;
                            throw error;
                        }
                    }
                }
                this.unanswered.clear();
                // Read from here: the log from the base on is applied again, which shows what landed.
                this.seen = new Map();
                if (this.replay !== null || !sameJsonValue(this.ports.story.snapshot(), offline.stories)) {
                    this.ports.story.restore(offline.stories);
                }
                this.appliedSeq = offline.seq;
            } else {
                // No base to replay against: nothing of these is replayed either way.
                this.unanswered.clear();
            }

            const since = fileBase >= 0 && (this.unsettled.size > 0 || fileChanges.length > 0) ? await this.readSince(fileBase) : null;
            const resent = await this.sendUnsettled(fileBase, since);
            if (resent === null) {
                await this.cutShort(generation, link);
                return;
            }
            putBack.push(...resent.refused);

            // ❗ **An asset's content replaced here goes with its record, or not at all.** The bytes
            // are no record of their own to the server: a put of them lands whoever else replaced
            // the asset meanwhile, and the record that says whose they are is then refused - the
            // project held one author's bytes under the other's record. So where the record is one
            // somebody else wrote since (or nothing says nobody did), the bytes wait for what
            // becomes of it: sent after it if it lands, and otherwise put aside for the author, who
            // answers the record's conflict. See `sendMine`.
            const recordOf = new Map<string, string>();
            for (const change of fileChanges) {
                if (change.bytes === null || !isAssetMetadataPath(change.path)) continue;
                for (const file of recordedDigests(change.bytes).keys()) recordOf.set(file, change.path);
            }
            const waiting = new Map<string, TeamFileChange[]>();
            const free = (path: string) => since !== null && !since.restored && !since.paths.has(path) && !resent.refused.includes(path);

            // A refused file is recorded before any server version can replace the author's copy.
            const unmoved = new Set<string>();
            for (const [index, change] of fileChanges.entries()) {
                if (resent.refused.includes(change.path)) continue;
                const replaced = isAssetContentPath(change.path) && offline?.files?.[change.path] !== undefined;
                const record = replaced ? recordOf.get(change.path) : undefined;
                if (record !== undefined && !free(record)) {
                    waiting.set(record, [...(waiting.get(record) ?? []), change]);
                    continue;
                }
                // The old spelling of this file still stands on the server: see `respelledTo`.
                if (change.respells !== undefined && (unmoved.has(change.respells) || resent.refused.includes(change.respells))) continue;
                // Against everything read just now where nobody else wrote the file: what did was the
                // author's own, from before this was changed again.
                const untouched = since !== null && !since.restored && !since.paths.has(change.path);
                const answer: TeamDocAnswer = mayEdit
                    ? await this.sendFile(change, untouched ? resent.basedOn : fileBase, fileBase)
                    : { kind: "refusal", reason: "refused" };
                if (answer.kind === "refusal" && answer.reason === "unreachable") {
                    // Not sent at all (the connection went): read again from disk on the next follow.
                    await this.cutShort(generation, link);
                    return;
                }
                if (answer.kind === "refusal" && answer.reason === NAME_TAKEN && change.bytes !== null && files !== undefined) {
                    // The file stays as the author has it, unsent: see `NAME_TAKEN`.
                    this.keepNameTaken([{ path: change.path, digest: await files.digest(change.bytes) }]);
                    continue;
                }
                if (answer.kind === "refusal" && replaced && (answer.reason === "conflict" || answer.reason === "refused")) {
                    // No conflict of its own, and nothing is put back over it: the bytes are the
                    // author's until the conflict of the record that describes them is answered.
                    await this.keepContentAside(change);
                    continue;
                }
                if (answer.kind === "refusal" && answer.reason !== "nothing-there") {
                    const renamed = respelledTo(fileChanges, index);
                    if (renamed !== undefined) unmoved.add(change.path);
                    if (!isAssetOrderPath(change.path)) await this.addConflicts([{ kind: "file", path: (renamed ?? change).path, mine: (renamed ?? change).bytes, reason: answer.reason, ...(answer.detail === undefined ? {} : { detail: answer.detail }), ...(renamed === undefined ? {} : { renamedFrom: change.path }) }]);
                    putBack.push(change.path);
                    this.skipThrough.set(change.path, Number.POSITIVE_INFINITY);
                } else {
                    // What the log still brings of the file from before this is not somebody else's.
                    if (answer.kind === "effect" && files !== undefined) this.sentFiles.set(change.path, change.bytes === null ? "" : await files.digest(change.bytes));
                    this.nameTaken.delete(change.path);
                    await this.agreeOffline(change);
                    // A record that landed after all: the bytes that waited on it follow it.
                    for (const held of waiting.get(change.path) ?? []) {
                        const sent = await this.sendFile(held, free(held.path) ? resent.basedOn : fileBase, fileBase);
                        if (sent.kind === "refusal" && sent.reason === "unreachable") {
                            await this.cutShort(generation, link);
                            return;
                        }
                        if (sent.kind === "effect" || sent.reason === "nothing-there") await this.agreeOffline(held);
                    }
                    waiting.delete(change.path);
                }
            }
            // What still waits is described by a record that was refused. Kept for the author now,
            // before anything the log brings is written over the file.
            for (const held of [...waiting.values()].flat()) await this.keepContentAside(held);

            // An unknown or pruned seq starts again from the server's saved version, and so does a copy
            // that differs from the server's. An unknown one means nothing proves what this copy shares
            // with the server, so it is not diffed: what is here is recorded where the author can find
            // it first (see keepLocalWork).
            if (this.appliedSeq < 0 || this.diverged || this.appliedSeq < prunedThrough) {
                const unknown = this.appliedSeq < 0 || (this.diverged && offline === null);
                if (offline !== null && this.diverged) {
                    // The version taken may be from after a restore, and then the log read on from it
                    // says nothing of the restore, nor of which edits of this window's landed.
                    const log = await this.readLog(offline.seq);
                    for (const effect of log ?? []) {
                        this.noteRead(effect);
                        if (isRestore(effect)) this.restoredThrough = Math.max(this.restoredThrough, effect.seq);
                    }
                    this.logSkipped = log === null;
                    this.repairing = true;
                } else {
                    this.logSkipped = true;
                }
                if (!(await this.adoptBase(unknown ? { generation, link } : undefined))) {
                    this.stayOffline(generation);
                    return;
                }
            }
        } finally {
            this.fileHolds -= 1;
        }
        this.unansweredFiles.clear();
        if (this.lost(generation, link)) return;

        await this.catchUp(seq);
        while (this.held) {
            // A past version was put on screen meanwhile: the rest of this is about the present.
            await this.released();
            await this.catchUp(seq);
        }
        if (this.persistenceBlocked || this.lost(generation, link)) return;
        if (this.restoreMissed) {
            await this.goOffline();
            this.followLater();
            return;
        }
        for (const path of putBack) {
            await this.putBack(path);
        }
        if (files !== undefined && !this.knownLoaded) {
            // A window that kept no record of its whole files (a Studio before this one wrote it):
            // what is on disk now is taken as agreed.
            this.known = await manifestOf(files, "whole");
            this.knownLoaded = true;
        }
        if (this.replay?.ifLanded !== undefined) {
            await this.settleIfLanded(this.replay.ifLanded);
            if (this.persistenceBlocked || this.lost(generation, link)) return;
        }
        while (this.replay !== null && this.replay.operations.length > 0) {
            const { storyId, op, basedOn = this.replay.basedOn } = this.replay.operations[0]!;
            let clientId = this.replay.operations[0]!.clientId;
            if (clientId === undefined) {
                // A replay an older Studio saved, whose operations carry no id: given one now, and
                // kept before it goes out, so that a resend is the same intent.
                clientId = this.mintClientId();
                this.replay = { ...this.replay, operations: [{ storyId, op, basedOn, clientId }, ...this.replay.operations.slice(1)] };
                await this.persist();
                if (this.persistenceBlocked || this.lost(generation, link)) return;
            }
            if (!fitsOneEdit({ doc: "story", storyId }, op)) {
                const pieces = splitStoryOp(storyId, op);
                if (pieces !== null) {
                    // Kept before any of them goes out, like every operation of a replay.
                    const operations = pieces.map(piece => ({ storyId, op: piece, basedOn, clientId: this.mintClientId() }));
                    this.replay = { ...this.replay, operations: [...operations, ...this.replay.operations.slice(1)] };
                    await this.persist();
                    if (this.persistenceBlocked || this.lost(generation, link)) return;
                    continue;
                }
            }
            // The server tells an edit from before a restore apart only for whole files: a row it would
            // write over the restored version. So it is not asked, and the author decides.
            const taken = this.restoredThrough > basedOn
                || projectOpClaimKeys({ doc: "story", storyId }, op).some(key => (this.othersWrote.get(key) ?? 0) > basedOn);
            const answer: TeamDocAnswer = taken
                ? { kind: "refusal", reason: "conflict" }
                : await this.send({ doc: "story", storyId }, op, undefined, this.logSkipped ? basedOn : Math.max(basedOn, this.appliedSeq), clientId);
            if (answer.kind === "refusal" && answer.reason === "unreachable") {
                // Not sent: the replay stays as it is, for the next follow.
                await this.cutShort(generation, link);
                return;
            }
            await this.finishReplayOperation(answer);
            if (this.persistenceBlocked || this.lost(generation, link)) return;
        }
        const priorOffline = this.offlineBase;
        const priorReplay = this.replay;
        this.offlineBase = null;
        this.replay = null;
        this.repairing = false;
        try {
            await this.persist();
        } catch (error) {
            this.offlineBase = priorOffline;
            this.replay = priorReplay;
            throw error;
        }
        if (this.lost(generation, link)) return;
        this.install(mayEdit ? this.handler : null);
        this.set({ state: "online", seq: this.appliedSeq });
        this.owedTries = 0;
        void this.bringOwed();
    }

    /**
     * What a follow that stopped before it was through leaves behind: the copy holds the server's
     * stories, some way into the log, and the author's edits are in the replay alone - if there were
     * any; there is a replay from here on either way. They are put back on screen,
     * and what the copy is then is kept beside the replay, so that what the author goes on to change
     * is told apart from it when the replay is taken up again ({@link takeUpReplay}).
     */
    private async putReplayBack(): Promise<void> {
        if (this.offlineBase === null || this.persistenceBlocked) return;
        if (this.held) await this.released();
        const replay: TeamDocReplay = this.replay ?? { basedOn: this.offlineBase.seq, stories: {}, operations: [] };
        const { basedOn: from, stories } = replay;
        const operations: TeamDocReplay["operations"] = [];
        const displaced: TeamDocConflict[] = [];
        for (const entry of replay.operations) {
            const { storyId, op } = entry;
            if (this.restoredThrough > (entry.basedOn ?? from)) {
                // From before a version the copy now holds: the author's to decide, not to draw over it.
                displaced.push({ kind: "story", storyId, op, mine: stories[storyId] ?? null, reason: "conflict" });
                continue;
            }
            operations.push(entry);
            try {
                this.ports.documents.apply({ doc: "story", storyId }, structuredClone(op));
            } catch {
                // It no longer applies to what a teammate made of the story: it is refused when it is sent.
            }
        }
        this.diverged ||= this.repairing;
        this.replay = { ...replay, operations, shelved: { seq: this.appliedSeq, stories: this.ports.story.snapshot() } };
        if (displaced.length > 0) await this.addConflicts(displaced);
        await this.persist();
    }

    /** Take up a replay an earlier follow left, with what the author changed since after it. */
    private async takeUpReplay(replay: TeamDocReplay, shelved: NonNullable<TeamDocReplay["shelved"]>): Promise<void> {
        const stories = this.ports.story.snapshot();
        const since = this.offlineOps(shelved, stories).map(entry => ({ ...entry, basedOn: shelved.seq, clientId: this.mintClientId() }));
        const { shelved: _shelved, ...rest } = replay;
        this.replay = {
            ...rest,
            stories,
            operations: [...replay.operations, ...since],
            ...(replay.ifLanded === undefined ? {} : { ifLanded: { ...replay.ifLanded, operations: [...replay.ifLanded.operations, ...since] } }),
        };
        try {
            await this.persist();
        } catch (error) {
            this.replay = replay;
            throw error;
        }
    }

    /** Whether an effect is of an edit this window made: sent since it opened, or before and never answered. */
    private isOwn(clientId: string): boolean {
        return this.unheard.has(clientId) || clientId.startsWith(`${this.ports.instance}:`);
    }

    /** Note an effect a follow read from the log. */
    private noteRead(effect: TeamDocEffect): void {
        this.seen?.set(effect.seq, effect.clientId);
        if (this.isOwn(effect.clientId)) return;
        for (const key of claimsOf(effect)) this.othersWrote.set(key, Math.max(effect.seq, this.othersWrote.get(key) ?? 0));
    }

    /** What the log says happened after `base`: which edits landed, and what anybody else wrote. Null when it cannot say. */
    private async readSince(base: number): Promise<TeamDocSince | null> {
        const log = await this.readLog(base);
        if (log === null) return null;
        const others = log.filter(effect => !this.isOwn(effect.clientId));
        return {
            head: log.at(-1)?.seq ?? base,
            landed: new Set(log.map(effect => effect.clientId)),
            restored: log.some(isRestore),
            paths: new Set(others.flatMap(touchedBy)),
            keys: new Set(others.flatMap(claimsOf)),
        };
    }

    /** A file sent from offline is the server's now: not a change any more, should this follow stop here. */
    private async agreeOffline(change: TeamFileChange): Promise<void> {
        const files = this.ports.files;
        if (files === undefined || this.offlineBase?.files === undefined) return;
        const { [change.path]: _was, ...rest } = this.offlineBase.files;
        // An asset's content is agreed as its record states it, which is how the next look knows it.
        const digest = change.bytes === null ? null : isAssetContentPath(change.path) ? change.recorded ?? PRESENT : await files.digest(change.bytes);
        this.offlineBase = { ...this.offlineBase, files: digest === null ? rest : { ...rest, [change.path]: digest } };
    }

    /**
     * Send again every edit in {@link unsettled} the server does not have, made against `base`, given
     * what the log says happened since. Answers the documents of those it would not take - each kept
     * as a conflict with what the author has, to be put back as the server holds it - and the seq to
     * send the author's other files against, where nobody else wrote them. Null when the connection went.
     */
    private async sendUnsettled(base: number, since: TeamDocSince | null): Promise<{ basedOn: number; refused: string[] } | null> {
        const refused: string[] = [];
        if (base < 0) {
            // Nothing says what these were made against. The copy they are in is recorded whole before
            // the server's replaces it (see `keepLocalWork`).
            this.unsettled.clear();
        }
        let basedOn = since?.head ?? base;
        if (this.unsettled.size === 0) return { basedOn, refused };
        for (const queue = [...this.unsettled.values()]; queue.length > 0;) {
            const edit = queue.shift()!;
            const { clientId, document, op, derived } = edit;
            if (since?.landed.has(clientId) === true) {
                this.unsettled.delete(clientId);
                continue;
            }
            const pieces = fitsOneEdit(document, op, derived) ? null : splitEdit(document, op, derived);
            if (pieces !== null) {
                // In its place, each under an id of its own, and kept before any of them goes out.
                queue.unshift(...pieces.map(piece => ({ clientId: this.mintClientId(), document: piece.document as LiveDocument, op: piece.op, here: true })));
                this.unsettled.clear();
                for (const next of queue) this.unsettled.set(next.clientId, next);
                await this.persist();
                continue;
            }
            const path = projectDocumentPath(document);
            // Two edits of one record collide where the record has a claim. Where it has none the later
            // edit wins, which is right for one just made and not for one made before what a teammate
            // wrote since.
            const keys = projectOpClaimKeys(document, op);
            const theirs = since !== null && (keys.length === 0 ? since.paths.has(path) : keys.some(key => since.keys.has(key)));
            const stale = theirs || since?.restored === true || refused.includes(path);
            const answer: TeamDocAnswer = stale ? { kind: "refusal", reason: "conflict" } : await this.send(document, op, derived, basedOn, clientId);
            if (answer.kind === "refusal" && answer.reason === "unreachable") return null;
            this.unsettled.delete(clientId);
            if (answer.kind === "effect") {
                if (answer.seq === basedOn + 1) basedOn = answer.seq;
                continue;
            }
            if (answer.reason === "nothing-there") {
                if (isLibrary(document)) await this.ensureLibrary(path);
                continue;
            }
            if (!refused.includes(path)) refused.push(path);
            await this.refuseDocument(path, answer);
        }
        await this.persist();
        return { basedOn, refused };
    }

    /** A follow the server stopped answering: offline, and tried again if it is not the connection that went. */
    private async cutShort(generation: number, link: string): Promise<void> {
        if (this.lost(generation, link)) return;
        await this.goOffline();
        this.followLater();
    }

    /** Keep what the author has of a document whose edit was refused, before the server's replaces it. */
    private async refuseDocument(path: string, answer: { reason: string; detail?: string }): Promise<void> {
        const files = this.ports.files;
        if (files === undefined) {
            this.ports.notify({ kind: "refused", reason: answer.reason, ...(answer.detail === undefined ? {} : { detail: answer.detail }) });
            return;
        }
        this.skipThrough.set(path, Number.POSITIVE_INFINITY);
        await files.flush();
        await this.addConflicts([{ kind: "file", path, mine: await files.read(path), reason: answer.reason, ...(answer.detail === undefined ? {} : { detail: answer.detail }) }]);
    }

    /** Put an edit that got no answer into this window's copy for good, if it is not in it yet. */
    private keepHere(edit: TeamDocSentEdit): void {
        if (edit.here) return;
        edit.here = true;
        this.applyOwn(edit.clientId, edit.document, edit.op, edit.derived);
    }

    /** Follow again after a while, when what stopped the last one was not the connection. */
    private followLater(): void {
        if (this.followAgain !== null) return;
        this.followAgain = setTimeout(() => {
            this.followAgain = null;
            if (this.started && !this.online && this.ports.isOnline()) void this.goOnline().catch(error => this.storageFailure(error));
        }, FOLLOW_AGAIN_MS);
    }

    /** A follow that could not take the server's version: the copy stays the author's, offline, until the next one. */
    private stayOffline(generation: number): void {
        if (generation !== this.startGeneration) return;
        this.online = false;
        this.agreed = null;
        this.install(null);
        this.set({ state: "offline" });
    }

    private tellMismatch(theirs: number | undefined, detail?: string): void {
        if (this.mismatchTold) return;
        this.mismatchTold = true;
        this.ports.notify({ kind: "kernel-mismatch", ours: this.ports.kernel, ...(theirs === undefined ? {} : { theirs }), ...(detail === undefined ? {} : { detail }) });
    }

    /**
     * The connection this window agreed on is gone, found out mid-edit rather than told: stop sending,
     * and keep what this window and the server agreed so far - the stories at once, before the edit
     * in hand lands in the copy - so that everything from here is replayed once agreed again.
     */
    private dropLink(): Promise<void> {
        if (this.online || this.agreed !== null) {
            this.online = false;
            this.agreed = null;
            this.libraries.clear();
            this.install(null);
            this.set({ state: "offline" });
        }
        if (this.offlineBase === null && this.appliedSeq >= 0 && this.capturing === null) {
            // While a past version is on screen the stories are that version's; nothing can be edited
            // until the present is back, so they are read then.
            const stories = this.held ? null : this.ports.story.snapshot();
            const capturing = (async () => {
                if (this.held) await this.released();
                const full = await this.captureBase();
                this.offlineBase = stories === null ? full : { ...full, stories };
                await this.persist();
            })();
            const tracked: Promise<void> = capturing.finally(() => {
                if (this.capturing === tracked) this.capturing = null;
            });
            this.capturing = tracked;
        }
        const captured = (this.capturing ?? Promise.resolve()).catch(error => this.storageFailure(error));
        void captured.then(() => {
            if (this.started && this.ports.isOnline()) return this.goOnline();
        }).catch(error => this.storageFailure(error));
        return captured;
    }

    private async goOffline(): Promise<void> {
        // Only wait when a capture is under way: yielding with none would let an edit land in the copy
        // before the base below is taken, and an edit inside the base is never replayed.
        while (this.capturing !== null) await this.capturing.catch(() => undefined);
        const wasOnline = this.online;
        this.online = false;
        this.agreed = null;
        // Edits go straight into this window's copy from here on.
        this.install(null);
        if (this.held) this.set({ state: "offline" });
        if (this.offlineBase === null && this.appliedSeq >= 0) {
            // ❗ **Tracked as `capturing`, which a follow waits for before it agrees.** Taking the base
            // reads the whole project and is slow; waking from sleep drops the socket and opens a new
            // one at once. Untracked, the follow ran to the end first - online, edits going to the
            // server - and this then wrote a base nobody would clear and painted the window offline,
            // so the next open replayed everything since as offline edits.
            const capturing = (async () => {
                if (this.held) await this.released();
                const base = await this.captureBase();
                this.offlineBase ??= base;
                await this.persist();
            })();
            const tracked: Promise<void> = capturing.finally(() => {
                if (this.capturing === tracked) this.capturing = null;
            });
            this.capturing = tracked;
            await tracked;
        }
        if (this.online) {
            // A follow agreed meanwhile: the window is online, whatever this began as.
            return;
        }
        if (wasOnline || this.view.state !== "offline") {
            this.set({ state: "offline" });
        }
    }

    /**
     * What this window and the server agree on right now, kept so that what changes from here can be
     * told apart: the stories (replayed as rows), and the digest of every other file (sent whole) -
     * whole files as last agreed rather than as on disk, because one written and not yet sent is a
     * change too.
     */
    public async captureBase(): Promise<TeamDocOfflineBase> {
        const base: TeamDocOfflineBase = { seq: this.appliedSeq, stories: this.ports.story.snapshot() };
        const files = this.ports.files;
        if (files === undefined || !this.knownLoaded) {
            return base;
        }
        await files.flush();
        const manifest = await manifestOf(files, "all");
        for (const path of [...manifest.keys()]) {
            if (isWholeFilePath(path)) manifest.delete(path);
        }
        for (const [path, digest] of this.known) manifest.set(path, digest);
        return { ...base, files: Object.fromEntries(manifest) };
    }

    /**
     * What to keep when this project stops following the server (made a personal copy): where it
     * stands, and what it and the server last agreed - so going back later sends what changed since,
     * as coming back online does.
     */
    public async detachedState(): Promise<TeamDocState> {
        // Not in the middle of a follow, when the copy is the follow's and part of it is elsewhere.
        await this.following;
        const offline = this.offlineBase ?? (this.appliedSeq >= 0 ? await this.captureBase() : undefined);
        return {
            seq: this.diverged ? -1 : this.appliedSeq,
            ...(offline === undefined ? {} : { offline }),
            ...(this.knownLoaded ? { files: Object.fromEntries(this.known) } : {}),
            ...(this.replay === null ? {} : { replay: this.replay }),
            ...(this.unsettled.size === 0 ? {} : { unsettled: this.unsettledState() }),
            ...(this.view.conflicts.length === 0 ? {} : { conflicts: this.view.conflicts.map(storeConflict) }),
        };
    }

    /**
     * Replace this window's copy with the last saved version, read from the server, and stand at
     * its seq. Read a file a chunk at a time; a version saved halfway through starts it again. One
     * from before `atLeast` is not taken.
     */
    private async adoptBase(first?: { generation: number; link: string }, atLeast = 0): Promise<boolean> {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const read = await this.readFiles("doc.base", {}, true);
            if (read === null) {
                return false;
            }
            if (read === "moved") {
                continue;
            }
            if (read.seq < atLeast) {
                return false;
            }
            const documents = new Map<string, string>();
            const whole = new Map<string, Uint8Array>();
            for (const [path, bytes] of read.files) {
                if (isWholeFilePath(path)) whole.set(path, bytes);
                else if (isProjectDocumentPath(path)) documents.set(path, new TextDecoder().decode(bytes));
            }
            // **Everything is read before anything is written over.** A large file that cannot be
            // fetched leaves this window exactly as it was, rather than with the server's stories and
            // its own files.
            const wanted = await this.wantedWholeFiles(whole, read.notes, read.revision);
            if (wanted === null) {
                return false;
            }
            if (first !== undefined && !(await this.keepLocalWork(first.generation, first.link))) {
                return false;
            }
            // The last thing before the folder is replaced, in whatever state this window is.
            const own = await this.keepUnsentFiles();
            // The asset records as they are here, to tell which assets the version's describe otherwise.
            const records: Array<{ before: Uint8Array | null; after: Uint8Array }> = [];
            for (const [path, text] of this.ports.files === undefined ? [] : documents) {
                if (isAssetMetadataPath(path)) records.push({ before: await this.ports.files!.read(path), after: new TextEncoder().encode(text) });
            }
            await this.ports.story.adoptFiles(documents);
            await this.writeWholeFiles(wanted, own);
            // ❗ **A version taken whole brings records and no asset files.** The edits between this
            // copy and the version are never applied here, so an image replaced in one of them
            // stayed the old image under the new record. Each asset the version records other bytes
            // for is asked of the server, as one that is missing is.
            for (const { before, after } of records) this.noteRecords(before, after);
            this.appliedSeq = read.seq;
            this.diverged = false;
            this.pending.clear();
            this.early?.clear();
            return true;
        }
        return false;
    }

    /**
     * Before a window that cannot prove what it shares with the server takes the server's version:
     * settle every save, record what is here in the project's local history (where the author finds
     * it as any other version), and go on only if nothing changed while that was being recorded and
     * this follow still stands. A save or a record that fails, a stop, a switch or a reconnect takes
     * nothing - the copy stays the author's, offline, and the next follow tries again.
     */
    private async keepLocalWork(generation: number, link: string): Promise<boolean> {
        try {
            for (let attempt = 0; attempt < 3; attempt += 1) {
                const before = await this.localPrint();
                if (this.lost(generation, link)) return false;
                const kept = await this.ports.local.keep();
                if (this.lost(generation, link)) return false;
                const after = await this.localPrint();
                if (this.lost(generation, link)) return false;
                if (after === before) {
                    if (kept.revision !== null) this.ports.notify({ kind: "local-kept", revision: kept.revision });
                    return true;
                }
                // Edited while being recorded: record again, so the version taken over is the one kept.
            }
            this.ports.notify({ kind: "local-keep-failed", detail: "the project kept changing while it was being recorded" });
        } catch (error) {
            if (!this.lost(generation, link)) {
                this.ports.notify({ kind: "local-keep-failed", detail: error instanceof Error ? error.message : String(error) });
            }
        }
        return false;
    }

    /** What this window holds, settled to disk first, as one comparable string. */
    private async localPrint(): Promise<string> {
        await this.ports.local.settle();
        const files = this.ports.files;
        let manifest: Array<[string, string]> = [];
        if (files !== undefined) {
            await files.flush();
            manifest = [...(await manifestOf(files, "all"))].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        }
        return JSON.stringify([this.ports.story.snapshot(), manifest]);
    }

    /** Every whole file of a version, with the bytes of those the listing only named. Null when one cannot be had. */
    private async wantedWholeFiles(
        files: ReadonlyMap<string, Uint8Array>,
        notes: readonly TeamFileNote[],
        revision: string | null,
    ): Promise<Map<string, Uint8Array> | null> {
        const wanted = new Map(files);
        if (this.ports.files === undefined) {
            return wanted;
        }
        for (const note of notes) {
            if (!isWholeFilePath(note.path)) continue;
            const bytes = await this.noteBytes(note, revision);
            if (bytes === null) return null;
            wanted.set(note.path, bytes);
        }
        return wanted;
    }

    /**
     * Bring every whole file to the version's, and remove those it does not have - the server is
     * where the project is, and a window starting from a version holds nothing of its own yet.
     *
     * ❗ **But for `own`: the files in the folder that are this machine's alone** (see
     * `TeamFileSurvey.heldBack`). The project never had them, so a version of the project says
     * nothing about them, and they were sent nowhere: removed here, the only copy was gone. One the
     * version does not have is left where it is; one whose name the version holds another file
     * under is kept as a conflict, byte for byte, before the version's file is written over it.
     */
    private async writeWholeFiles(wanted: ReadonlyMap<string, Uint8Array>, own: ReadonlySet<string> = new Set()): Promise<void> {
        const port = this.ports.files;
        if (port === undefined) {
            return;
        }
        await port.flush();
        const known = new Map<string, string>();
        let wrote = false;
        const disk = await manifestOf(port, "whole");
        // What the version does not have goes first. A version can spell a file another way than
        // the folder does (a teammate changed its capitals), and on a disk that ignores case the two
        // names are one file: written before the old name was removed, the new file went with it.
        for (const path of disk.keys()) {
            if (!wanted.has(path) && !own.has(path)) {
                await port.remove(path);
                wrote = true;
            }
        }
        // One file for each name the disk tells apart, and the spelling the folder already has
        // before any other. See `heldUnder`.
        const held = new Map<string, string>();
        this.respelled.clear();
        for (const [path, bytes] of [...wanted].sort(([a], [b]) => Number(disk.has(b)) - Number(disk.has(a)))) {
            // Asked where the list was made as well. Asked again here because this is where a path
            // the server named becomes a file, and the list is not this method's to vouch for.
            if (!isWholeFilePath(path)) continue;
            const key = foldPath(path);
            const first = held.get(key);
            if (first !== undefined && !disk.has(path) && (await port.read(path)) !== null) {
                // The disk answers for this name with the file just brought to the version's
                // `first`. Written, it would replace that file's content with this one's.
                this.respelled.set(path, first);
                continue;
            }
            if (first === undefined) held.set(key, path);
            const digest = await port.digest(bytes);
            known.set(path, digest);
            if (disk.get(path) !== digest) {
                if (own.has(path)) {
                    const mine = await port.read(path);
                    if (mine !== null) await this.addConflicts([{ kind: "file", path, mine, reason: "conflict" }]);
                }
                await port.write(path, bytes);
                wrote = true;
            }
        }
        this.known = known;
        this.knownLoaded = true;
        for (const path of [...this.owed]) {
            if (isWholeFilePath(path)) this.owed.delete(path);
        }
        this.tellRespelled();
        if (wrote) await port.reload();
    }

    /** The bytes a note stands for: a large file read from the saved version, or one still in transfer. */
    private async noteBytes(note: TeamFileNote, revision: string | null): Promise<Uint8Array | null> {
        // A note is the server's description of a file. One for a path no team project shares
        // stands for no bytes this window will fetch.
        if (!isTeamFilePath(note.path)) return null;
        if (note.transferId !== undefined) {
            return (await this.ports.files?.collect(note.path, { transferId: note.transferId, digest: note.digest, size: note.size })) ?? null;
        }
        if (revision === null) return null;
        // The note said how large the file is; no more than that is read for it.
        return this.readOne("doc.files", { revision }, note.path, note.size > 0 ? note.size : undefined);
    }

    /** The project documents of one saved version, for previewing or comparing it. Null when unreadable. */
    public async readVersion(revision: string): Promise<Map<string, string> | null> {
        const read = await this.readFiles("doc.files", { revision }, false);
        if (read === null || read === "moved") return null;
        const out = new Map<string, string>();
        for (const [path, bytes] of read.files) {
            if (isProjectDocumentPath(path)) out.set(path, new TextDecoder().decode(bytes));
        }
        return out;
    }

    /**
     * Read a set of files a chunk at a time. With `consistent`, every chunk has to come from the
     * same seq and revision as the listing; one that does not answers "moved" so the caller starts
     * again (a version was saved halfway through).
     */
    private async readFiles(
        method: "doc.base" | "doc.files",
        extra: Record<string, unknown>,
        consistent: boolean,
    ): Promise<{ seq: number; revision: string | null; files: Map<string, Uint8Array>; notes: TeamFileNote[] } | "moved" | null> {
        const listing = await this.ports.call(method, extra);
        if (!listing.ok) {
            return null;
        }
        const seq = readNumber(listing.value, "seq") ?? 0;
        const revision = readText(listing.value, "revision") ?? null;
        const list = readRecord(listing.value)?.["files"];
        const entries = Array.isArray(list) ? list : [];
        const paths: string[] = [];
        const notes: TeamFileNote[] = [];
        for (const entry of entries) {
            const path = readText(entry, "path");
            if (path === undefined) continue;
            // The listing is the server's. Only what a caller keeps is asked for at all - a document,
            // or a file that travels whole - so a path that is neither is never sent back to be
            // read, and never reaches a caller that might forget to ask.
            if (!isProjectDocumentPath(path) && !isWholeFilePath(path)) continue;
            const digest = readText(entry, "digest");
            if (digest !== undefined) {
                const transferId = readText(entry, "transferId");
                notes.push({ path, digest, size: readNumber(entry, "size") ?? 0, ...(transferId === undefined ? {} : { transferId }) });
            } else {
                paths.push(path);
            }
        }
        const files = new Map<string, Uint8Array>();
        for (const path of paths) {
            const file = new ChunkedFile();
            for (;;) {
                const part = await this.ports.call(method, { ...extra, path, offset: file.offset });
                if (!part.ok) {
                    return null;
                }
                if (consistent && (readNumber(part.value, "seq") !== seq || (readText(part.value, "revision") ?? null) !== revision)) {
                    return "moved";
                }
                const took = file.take(readNumber(part.value, "size"), decodeBase64(readText(part.value, "chunk") ?? ""));
                if (took === "refused") {
                    console.warn("[TeamDocSync] a file came from the server larger than it was announced", JSON.stringify(path));
                    return null;
                }
                if (took === "whole") {
                    break;
                }
            }
            files.set(path, file.bytes());
        }
        return { seq, revision, files, notes };
    }

    /**
     * One file of a listing method, a chunk at a time. Null when it cannot be read, or when more of
     * it arrives than `limit` (what a note said its size is) or than the server first announced.
     */
    private async readOne(method: "doc.files" | "doc.file", extra: Record<string, unknown>, path: string, limit?: number): Promise<Uint8Array | null> {
        const file = new ChunkedFile(limit);
        for (;;) {
            const part = await this.ports.call(method, { ...extra, path, offset: file.offset });
            if (!part.ok) return null;
            const took = file.take(readNumber(part.value, "size"), decodeBase64(readText(part.value, "chunk") ?? ""));
            if (took === "refused") {
                console.warn("[TeamDocSync] a file came from the server larger than it was announced", JSON.stringify(path));
                return null;
            }
            if (took === "whole") break;
        }
        return file.bytes();
    }

    /**
     * Stop applying arriving effects, or start again. While a past version is on screen the editors
     * hold that version, and an effect applied to it would be lost when the view returns to the
     * present; held effects wait in order and are applied the moment the hold is lifted. So does
     * everything else that reads or writes the author's copy: the base an offline replay is measured
     * from, a follow, an edit to be taken back.
     */
    public holdEffects(hold: boolean): void {
        this.held = hold;
        if (hold) return;
        for (const resume of this.waitingForRelease.splice(0)) resume();
        this.drain();
        if (this.pending.size > 0 && this.online && !this.isHeld() && this.fileBatch === null) this.catchUpSoon();
    }

    /** Resolves once the editors hold the present: at once, or when {@link holdEffects} lets go. */
    private async released(): Promise<void> {
        while (this.held) await new Promise<void>(resolve => this.waitingForRelease.push(resolve));
    }

    private isHeld(): boolean {
        return this.held || this.fileHolds > 0;
    }

    /* -------------------------------------------------------------- applying */

    /** Every effect after `after`, applied or not. Null when the log cannot be read, or no longer reaches back to it. */
    private async readLog(after: number): Promise<TeamDocEffect[] | null> {
        const log: TeamDocEffect[] = [];
        for (;;) {
            const at = log.at(-1)?.seq ?? after;
            const page = await this.ports.call("doc.effects", { after: at });
            if (!page.ok) return null;
            const effects = readEffects(page.value);
            if (effects.length > 0 && effects[0]!.seq > at + 1) return null;
            log.push(...effects);
            if (effects.length === 0 || readBoolean(page.value, "more") !== true) return log;
        }
    }

    private catchUpSoon(until?: number): void {
        void this.catchUp(until).catch(error => this.storageFailure(error));
    }

    /**
     * Fetch and apply every effect after what is applied, up to at least `until`. A restore among
     * them is not an effect to apply: the version it made is taken instead, and read on from.
     */
    private async catchUp(until = 0): Promise<void> {
        if (this.catchingUp !== null) {
            return this.catchingUp;
        }
        this.catchingUp = (async () => {
            try {
                for (;;) {
                    if (this.persistenceBlocked || this.isHeld()) {
                        return;
                    }
                    const page = await this.ports.call("doc.effects", { after: this.appliedSeq });
                    if (!page.ok) {
                        return;
                    }
                    const effects = readEffects(page.value);
                    const first = effects[0];
                    if (first !== undefined && first.seq > this.appliedSeq + 1 && !this.pending.has(this.appliedSeq + 1)) {
                        // The log starts after where this window stands: it was cleared while this
                        // window was away. Start again from the last saved version and read on.
                        this.logSkipped = true;
                        if (!(await this.adoptBase())) {
                            return;
                        }
                        continue;
                    }
                    if (this.seen !== null) for (const effect of effects) this.noteRead(effect);
                    const restore = effects.filter(effect => effect.seq > this.appliedSeq && isRestore(effect)).at(-1);
                    if (restore !== undefined) {
                        if (!(await this.takeRestore(restore.seq))) {
                            return;
                        }
                        this.tellRestored(restore.seq, readText(restore.op, "revision") ?? "", restore.by);
                        continue;
                    }
                    for (const effect of effects) {
                        this.pending.set(effect.seq, effect);
                    }
                    this.drain();
                    await this.settled();
                    const more = readBoolean(page.value, "more") === true;
                    if (!more && this.appliedSeq >= until) {
                        return;
                    }
                    if (effects.length === 0) {
                        return;
                    }
                }
            } finally {
                this.catchingUp = null;
            }
        })();
        return this.catchingUp;
    }

    private receive(payload: unknown): void {
        // Only on the session this window agreed its kernel on. Anything earlier, or delivered on a
        // connection since replaced, is read from the log once agreed - the log is the record.
        if (this.agreed === null || this.agreed !== this.ports.link()) {
            return;
        }
        const kind = readText(payload, "kind");
        if (kind === "doc-effect") {
            const effect = readEffect(readRecord(payload, "effect"));
            if (effect !== null) {
                this.accept(effect);
            }
            return;
        }
        if (kind === "doc-snapshot") {
            const revision = readText(payload, "revision");
            const seq = readNumber(payload, "seq");
            const label = readText(payload, "label");
            if (revision !== undefined && seq !== undefined) {
                this.ports.notify({ kind: "version-saved", revision, seq, ...(label === undefined ? {} : { label }) });
            }
            return;
        }
        if (kind === "doc-reset") {
            const revision = readText(payload, "revision");
            const seq = readNumber(payload, "seq");
            if (revision !== undefined && seq !== undefined) {
                this.reset(revision, seq, readText(payload, "by"));
            }
        }
    }

    /**
     * A restore replaced everything: bring the tree to the version it made and carry on from there.
     * After a follow under way, and after a past version on screen: both would write over it. A window
     * that is offline finds the restore in the log when it follows again.
     */
    private reset(revision: string, seq: number, by: string | undefined): void {
        const run = this.following.then(async () => {
            if (this.held) await this.released();
            // A file being put back holds effects, and so the log, until it is done.
            await this.fileQueue;
            if (!this.online || this.persistenceBlocked) return;
            await this.catchUp(seq);
            // A log that no longer holds the restore's own step: the version it made is still there.
            if (this.online && !this.restoreMissed && this.appliedSeq < seq && !(await this.takeRestore(seq))) return;
            if (!this.online || this.appliedSeq < seq) return;
            this.tellRestored(seq, revision, by);
        });
        this.following = run.catch(error => this.storageFailure(error));
    }

    /**
     * Take the version a restore at `seq` made in place of this window's copy. False when it cannot
     * be read: the copy is then of a project that is no longer there, so a window that was live goes
     * offline - what is edited is kept, to be told apart from the restored version - and tries again.
     */
    private async takeRestore(seq: number): Promise<boolean> {
        // Held, not offline: the copy is being replaced, so an edit made meanwhile would be read over
        // by the adoption or left unsent. See `holding`. In a follow edits are held already.
        const following = this.view.state === "online";
        const live = this.sink === this.handler;
        if (live) this.install(this.holding);
        let taken = false;
        try {
            // Every step was about documents that are being replaced.
            this.ports.undo?.reset();
            this.libraries.clear();
            taken = await this.adoptBase(undefined, seq);
        } finally {
            if (live && this.sink === this.holding) this.install(taken && this.online ? this.handler : null);
        }
        if (taken) {
            this.restoredThrough = Math.max(this.restoredThrough, seq);
            await this.persist();
            this.set({ seq: this.appliedSeq });
            // The assets the version describes otherwise than this folder holds them: now, not after a wait.
            if (this.owed.size > 0) void this.bringOwed();
            return true;
        }
        this.restoreMissed = true;
        if (following) {
            await this.goOffline();
            this.followLater();
        }
        return false;
    }

    /** Tell the author, once, that the project was put back to a version. */
    private tellRestored(seq: number, revision: string, by: string | undefined): void {
        if (seq <= this.restoredTold) return;
        this.restoredTold = seq;
        this.ports.notify({ kind: "restored", revision, ...(by === undefined || by === "" ? {} : { by }) });
    }

    /**
     * Before the server's version replaces every file of this window: a whole file written here that
     * the server has not been sent yet is kept as a conflict, with what the author wrote. That is for
     * a window that is online; in a follow such files were sent, or refused and kept, before anything
     * was replaced. And for an account that may not edit as for one that may: Studio takes no edit
     * from it, and what something else wrote into its folder is still the author's until it is kept.
     *
     * Answers the files that are neither, in any state: the ones in the folder that are not sent at
     * all, which {@link writeWholeFiles} leaves where they are.
     */
    private async keepUnsentFiles(): Promise<ReadonlySet<string>> {
        const files = this.ports.files;
        if (files === undefined || !this.knownLoaded) return new Set();
        await files.flush();
        const survey = await surveySince(files, this.known, "whole");
        const kept: TeamDocConflict[] = [];
        for (const change of this.view.state === "online" ? survey.changes : []) {
            const digest = change.bytes === null ? "" : await files.digest(change.bytes);
            if (this.sentFiles.get(change.path) === digest || isAssetOrderPath(change.path)) continue;
            kept.push({ kind: "file", path: change.path, mine: change.bytes, reason: "conflict" });
        }
        if (kept.length > 0) await this.addConflicts(kept);
        return new Set(survey.heldBack);
    }

    private accept(effect: TeamDocEffect): void {
        if (effect.seq <= this.appliedSeq) {
            return;
        }
        this.pending.set(effect.seq, effect);
        this.drain();
        if (this.pending.size > 0 && this.online && !this.isHeld() && this.fileBatch === null) {
            // A gap: something was missed. Delivery is weak on purpose; the log is not.
            this.catchUpSoon(effect.seq);
        }
    }

    private drain(): void {
        // Nothing more is brought in once stopped: see `stop`.
        if (!this.started || this.persistenceBlocked || this.isHeld() || this.fileBatch !== null) {
            return;
        }
        let moved = false;
        for (;;) {
            const next = this.pending.get(this.appliedSeq + 1);
            if (next === undefined || isRestore(next)) {
                // Nothing next, or a restore, which the log's reader takes: see `catchUp`.
                break;
            }
            if (this.ports.files !== undefined && fileOf(next) !== null) {
                // Files are written to disk, which takes a while; everything after waits for them.
                this.runFileBatch();
                break;
            }
            this.pending.delete(next.seq);
            this.apply(next);
            this.appliedSeq = next.seq;
            moved = true;
        }
        for (const seq of this.pending.keys()) {
            if (seq <= this.appliedSeq) {
                this.pending.delete(seq);
            }
        }
        if (moved) {
            void this.persist().catch(error => this.storageFailure(error));
            this.set({ seq: this.appliedSeq });
        }
    }

    /** Apply every file effect that is next in line, one batch: flush first, re-read once after. */
    private runFileBatch(): void {
        const files = this.ports.files!;
        const batch = this.enqueue(async stopped => {
            if (this.held) return;
            await files.flush();
            let wrote = false;
            for (;;) {
                const next = this.pending.get(this.appliedSeq + 1);
                if (next === undefined || fileOf(next) === null || this.held) break;
                wrote = (await this.applyFile(next, stopped)) || wrote;
                if (stopped()) return;
                this.pending.delete(next.seq);
                this.appliedSeq = next.seq;
            }
            // Once the batch is through: a spelling set aside by one effect of it and given the
            // name by the next (a rename that arrives new name first) is nothing to tell.
            this.tellRespelled();
            if (wrote) await files.reload();
            await this.persist();
            this.set({ seq: this.appliedSeq });
        });
        this.fileBatch = batch;
        void batch.catch(error => this.storageFailure(error)).finally(() => {
            if (this.fileBatch === batch) this.fileBatch = null;
            this.drain();
            if (this.pending.size > 0 && this.online && !this.persistenceBlocked && !this.isHeld() && this.fileBatch === null) {
                this.catchUpSoon();
            }
        });
    }

    /** Wait for the file effects being applied, and any batch that follows them, to finish. */
    private async settled(): Promise<void> {
        while (this.fileBatch !== null) {
            await this.fileBatch.catch(() => undefined);
        }
    }

    /**
     * Do one piece of file work after those asked before it. `stopped` answers whether the follow
     * that asked for it has stopped since: work that has not begun by then is not begun, and work
     * under way asks it after everything it waits on from the server, before it writes. None is
     * taken on once stopped. See {@link stop}.
     */
    private enqueue(task: (stopped: () => boolean) => Promise<void>): Promise<void> {
        if (!this.started) return Promise.resolve();
        const generation = this.startGeneration;
        const stopped = () => generation !== this.startGeneration;
        const begin = () => (stopped() ? Promise.resolve() : task(stopped));
        const run = this.fileQueue.then(begin, begin);
        this.fileQueue = run.catch(error => {
            console.warn("[TeamDocSync] file work failed", error);
        });
        return run;
    }

    /**
     * Write one file somebody put. A whole file this window changed and has not sent yet collides:
     * the author's bytes are kept as a conflict and the server's are written, the same way an
     * offline edit refused is reported. Answers whether anything on disk changed.
     */
    private async applyFile(effect: TeamDocEffect, stopped: () => boolean): Promise<boolean> {
        const files = this.ports.files!;
        const file = fileOf(effect)!;
        const path = file.document.path;
        // The path is the sender's to choose, and what follows reads, writes and deletes the file it
        // names. Nothing is read or written at one the project does not keep: `.git/config`,
        // `.nlstudio/...` and every spelling a disk would resolve to them. The kernel refuses this
        // very path on the server (`applyPutFile`), so an honest server never publishes it: one that
        // arrives is a log this window cannot follow, and it is reported as any other effect that
        // cannot be brought in is. Nothing is fetched for it either - asked before the bytes, not after.
        if (!isTeamFilePath(path)) {
            console.warn("[TeamDocSync] refused a file effect for a path no team project shares", JSON.stringify(path));
            this.ports.notify({ kind: "diverged", detail: `${JSON.stringify(path)} is not a file this project shares, so it was not written` });
            return false;
        }
        if ((this.skipThrough.get(path) ?? -1) >= effect.seq) {
            return false;
        }
        const content = file.op.content;
        if (content !== null && "blob" in content && isAssetContentPath(path)) {
            // ❗ **Asked of the folder before it is asked of the server.** The machine that sent a
            // transfer does not collect it, so an author's own replacement came back as a file that
            // had not come down: owed, and the author told files were still to come - of the bytes
            // they had just sent. Whoever holds these bytes already has nothing to fetch.
            const here = await files.read(path);
            if (here !== null && (await files.digest(here)) === content.blob.digest) {
                this.owed.delete(path);
                this.taken.set(path, content.blob.digest);
                return false;
            }
        }
        const bytes = await bytesOf(files, path, content);
        // A large file takes a while to come down, and the follow may have stopped meanwhile.
        if (stopped()) return false;
        if (bytes === "unavailable") {
            this.owe(path);
            return false;
        }
        this.owed.delete(path);
        const theirs = bytes === null ? null : await files.digest(bytes);
        if (isAssetContentPath(path)) {
            // ❗ **Named by the asset's id, so a file already here says nothing of whose bytes it
            // holds.** Left alone because it was there, an image a teammate replaced stayed the old
            // image here for good, under a record that described the new one. The bytes that arrive
            // are written over any others. No conflict is kept for what they replace: which of two
            // replacements stands is the record's to say, and the record is kept when it is refused.
            if (bytes === null) return false;
            // Known to be here from now on, so its record arriving next asks nobody for it.
            this.taken.set(path, theirs!);
            const disk = await files.read(path);
            if (disk !== null && (await files.digest(disk)) === theirs) return false;
            await files.write(path, bytes);
            return true;
        }
        const whole = isWholeFilePath(path);
        let disk = await files.read(path);
        if (whole && bytes === null && disk !== null && this.isOwn(effect.clientId) && (await this.givenAnotherName(files, path))) {
            // This window's own removal of the name a file had before it was renamed. What the disk
            // answered with is the renamed file: nothing here is this path's to compare or remove.
            disk = null;
        }
        const mine = disk === null ? null : await files.digest(disk);
        let savedAgain = false;
        if (whole) {
            const heldAs = this.isOwn(effect.clientId) ? undefined : await this.heldUnder(files, path, disk);
            if (heldAs !== undefined) {
                // Not a file of its own here: what the disk answered with is the file kept as
                // `heldAs`. Nothing of that file is compared, written or removed for this one.
                if (bytes === null) {
                    this.respelled.delete(path);
                    this.unsharedTold.delete(path);
                } else {
                    this.setAside(path, heldAs);
                }
                return false;
            }
            const agreed = this.known.get(path) ?? null;
            if (this.sentFiles.get(path) === (theirs ?? "")) this.sentFiles.delete(path);
            // This window's own save, back from the server, and the file holds neither that nor
            // what was agreed before it: the author has saved again since. That is the newer of the
            // two and stays where it is - the next look sends it. Taken for somebody else's, it
            // was kept as a conflict and the older save written over it.
            savedAgain = this.isOwn(effect.clientId) && mine !== theirs && mine !== agreed;
            if (!savedAgain && mine !== agreed && mine !== theirs && this.sentFiles.get(path) !== mine && !isAssetOrderPath(path)) {
                await this.addConflicts([{ kind: "file", path, mine: disk, reason: "conflict" }]);
            }
            if (theirs === null) {
                this.known.delete(path);
                this.releaseRespelled(path);
            } else {
                this.known.set(path, theirs);
            }
        }
        if (mine === theirs || savedAgain) {
            return false;
        }
        if (bytes === null) await files.remove(path);
        else await files.write(path, bytes);
        if (bytes !== null && isAssetMetadataPath(path)) this.noteRecords(disk, bytes);
        return true;
    }

    /**
     * Asset records were replaced with the server's: every asset whose record states another digest
     * than it did is one whose bytes may not have come with it, and is held against the server
     * ({@link owed}). Not one whose bytes arrived just before, which is how a replacement travels.
     *
     * Asked for a little later rather than now: the bytes may be the very next effect.
     */
    private noteRecords(before: Uint8Array | null, after: Uint8Array): void {
        const was = before === null ? new Map<string, string>() : recordedDigests(before);
        for (const [file, digest] of recordedDigests(after)) {
            if (was.get(file) === digest) continue;
            if (this.taken.get(file) === digest) {
                this.taken.delete(file);
                continue;
            }
            this.owed.add(file);
        }
        this.bringOwedLater();
    }

    /** The digest this window's asset records state for each asset's content file, by that file's path. */
    private async statedDigests(files: TeamFilePorts): Promise<Map<string, string>> {
        // A record an editor holds and has not saved yet is the record: read before it is on disk,
        // an asset replaced a moment ago looked like one that differs from what is stated for it.
        await files.flush();
        const stated = new Map<string, string>();
        for (const path of ASSET_RECORD_PATHS) {
            const bytes = await files.read(path);
            if (bytes === null) continue;
            for (const [file, digest] of recordedDigests(bytes)) stated.set(file, digest);
        }
        return stated;
    }

    /**
     * Put one file back as the server has it now, and skip whatever effects that already includes.
     * Effects wait meanwhile, so nothing for the file lands between reading it and writing it.
     *
     * With `owed`, the file is one that did not come down when it changed: what the author has written
     * in it since is kept as a conflict first, and one that still cannot be read stays owed.
     */
    private putBack(path: string, owed = false): Promise<void> {
        const files = this.ports.files;
        if (files === undefined) return Promise.resolve();
        if (!isTeamFilePath(path)) {
            // Every caller today names a file this window listed itself. Asked all the same, for
            // the reason `applyFile` asks: what follows writes or deletes whatever the path names.
            console.warn("[TeamDocSync] refused to put back a path no team project shares", JSON.stringify(path));
            this.ports.notify({ kind: "diverged", detail: `${path} could not be read from the server` });
            return Promise.resolve();
        }
        this.fileHolds += 1;
        this.skipThrough.set(path, Number.POSITIVE_INFINITY);
        return this.enqueue(async stopped => {
            let at: number | undefined;
            try {
                if (this.held) await this.released();
                const current = await this.readCurrent(path);
                if (stopped()) return;
                if (current === null) {
                    if (!owed) this.ports.notify({ kind: "diverged", detail: `${path} could not be read from the server` });
                    return;
                }
                at = current.seq;
                await files.flush();
                const disk = await files.read(path);
                const heldAs = isWholeFilePath(path) ? await this.heldUnder(files, path, disk) : undefined;
                if (heldAs !== undefined) {
                    // As in `applyFile`: the file the disk answers with is another one's. Nor is it
                    // one still to come: this disk keeps no file of its own for it.
                    this.owed.delete(path);
                    if (current.bytes !== null) {
                        this.setAside(path, heldAs);
                        this.tellRespelled();
                    }
                    return;
                }
                // The server has no file here and the disk answers with one the author renamed: that
                // file is not this path's to remove, and the next look sends it under its new name.
                const renamed = current.bytes === null && disk !== null && isWholeFilePath(path) && (await this.givenAnotherName(files, path));
                const same = renamed || (disk !== null && current.bytes !== null
                    ? (await files.digest(disk)) === (await files.digest(current.bytes))
                    : disk === current.bytes);
                const mine = disk === null ? null : await files.digest(disk);
                if (owed && !same && mine !== (this.known.get(path) ?? null) && !isAssetOrderPath(path)) {
                    await this.addConflicts([{ kind: "file", path, mine: disk, reason: "conflict" }]);
                }
                this.owed.delete(path);
                if (!same) {
                    if (disk !== null && isWholeFilePath(path)) await this.keepDisplaced(files, path, disk);
                    if (current.bytes === null) await files.remove(path);
                    else await files.write(path, current.bytes);
                    // Records that did not come down when they changed: neither did what they describe.
                    // Not records put back after this window's own were refused - what those describe
                    // is the author's until the conflict is answered. See `overrideConflict`.
                    if (owed && current.bytes !== null && isAssetMetadataPath(path)) this.noteRecords(disk, current.bytes);
                }
                if (isWholeFilePath(path)) {
                    if (current.bytes === null) {
                        this.known.delete(path);
                        this.releaseRespelled(path);
                    } else {
                        this.known.set(path, await files.digest(current.bytes));
                    }
                }
                if (!same) await files.reload();
                await this.persist();
            } finally {
                if (at === undefined) this.skipThrough.delete(path);
                else this.skipThrough.set(path, at);
                this.fileHolds -= 1;
                this.drain();
                if (this.pending.size > 0 && this.online && !this.isHeld()) this.catchUpSoon();
            }
        });
    }

    /* -------------------------------------------------------------- files still to come */

    /** A file did not come down. Said once, however many follow, and asked for again until it is here. */
    /**
     * An asset's bytes did not come down with the edit that made or replaced it: the transfer it
     * named is gone from the server, whose store of them is emptied whenever it starts. The record
     * stands, over no file or over the old one. Asked of the server like any file still to come -
     * a saved version holds the bytes once one was made.
     */
    public oweContent(path: string): void {
        if (!isAssetContentPath(path) || !isTeamFilePath(path)) return;
        this.owe(path);
        void this.persist().catch(error => this.storageFailure(error));
    }

    private owe(path: string): void {
        if (this.owed.size === 0) this.ports.notify({ kind: "files-owed" });
        this.owed.add(path);
        this.bringOwedLater();
    }

    private bringOwedLater(): void {
        if (this.owedTimer !== null || this.owed.size === 0 || !this.started) return;
        const wait = OWED_AGAIN_MS[Math.min(this.owedTries, OWED_AGAIN_MS.length - 1)]!;
        this.owedTimer = setTimeout(() => {
            this.owedTimer = null;
            this.owedTries += 1;
            void this.bringOwed();
        }, wait);
    }

    /**
     * Ask again for every file that did not come down. The first time in a session, that includes
     * the asset files the project's records name and its folder lacks, however they came to be missing.
     *
     * Asset files are fetched beside the file queue rather than in it: nothing else is about them, and a
     * large one takes minutes.
     */
    private async bringOwed(): Promise<void> {
        const files = this.ports.files;
        const generation = this.startGeneration;
        const ready = () => generation === this.startGeneration && this.online && this.view.state === "online" && !this.held;
        if (files === undefined || this.bringing || !ready()) {
            this.bringOwedLater();
            return;
        }
        this.bringing = true;
        const before = this.owed.size;
        let wrote = false;
        try {
            const missing = new Set<string>();
            if (!this.lookedForMissing && files.missingAssets !== undefined) {
                for (const path of await files.missingAssets()) missing.add(path);
                this.lookedForMissing = true;
            }
            // Read once for however many assets are asked after, and only if one is here to be held against it.
            let stated: Map<string, string> | null = null;
            for (const path of new Set([...this.owed, ...missing])) {
                if (!ready()) break;
                if (!isTeamFilePath(path)) {
                    this.owed.delete(path);
                    continue;
                }
                if (!isAssetContentPath(path)) {
                    await this.putBack(path, true);
                    continue;
                }
                const disk = await files.read(path);
                const mine = disk === null ? null : await files.digest(disk);
                const wanted = disk === null ? undefined : (stated ??= await this.statedDigests(files)).get(path);
                if (disk !== null && (wanted === undefined || wanted === mine)) {
                    // Here, and the bytes its record states - or nothing states what they should be.
                    this.owed.delete(path);
                    this.unmatched.delete(path);
                    continue;
                }
                const bytes = await this.readAsset(path);
                if (bytes === "none") {
                    this.owed.delete(path);
                    this.unmatched.delete(path);
                } else if (bytes === "unavailable") {
                    this.owed.add(path);
                } else if (ready()) {
                    const theirs = await files.digest(bytes);
                    if (theirs !== mine) {
                        let replaced = false;
                        await this.enqueue(async () => {
                            // Replaced here while the server's was coming down: the next pass asks what it is then.
                            const now = await files.read(path);
                            replaced = (now === null ? null : await files.digest(now)) !== mine;
                            if (!replaced) await files.write(path, bytes);
                        });
                        // A write this workspace turned away (it is frozen, say) reads as nothing there.
                        if (replaced || (await files.read(path)) === null) {
                            this.owed.add(path);
                            continue;
                        }
                        wrote = true;
                    }
                    // The server's bytes are not the ones the record states either: a version saved
                    // before the transfer reached it. What it holds is what a teammate opening the
                    // project gets, so it is taken, and asked for again a few times.
                    const tries = wanted !== undefined && theirs !== wanted ? (this.unmatched.get(path) ?? 0) + 1 : UNMATCHED_TRIES;
                    if (tries < UNMATCHED_TRIES) {
                        this.unmatched.set(path, tries);
                        this.owed.add(path);
                    } else {
                        this.unmatched.delete(path);
                        this.owed.delete(path);
                    }
                }
            }
        } catch (error) {
            console.warn("[TeamDocSync] a file still to come could not be brought down", error);
        }
        try {
            if (wrote) {
                await this.enqueue(async () => {
                    await files.flush();
                    await files.reload();
                });
            }
            if (wrote || this.owed.size !== before) await this.persist();
        } catch (error) {
            console.warn("[TeamDocSync] the files brought down could not be shown yet", error);
        } finally {
            this.bringing = false;
            if (generation === this.startGeneration) this.bringOwedLater();
        }
    }

    /**
     * One asset file from the server: as it holds it now, or else out of the last saved version, where
     * the bytes of an asset are once a version has them. "none" is a file the server does not have.
     */
    private async readAsset(path: string): Promise<Uint8Array | "none" | "unavailable"> {
        const current = await this.readCurrent(path);
        if (current === null) return "unavailable";
        if (current.bytes !== null) return current.bytes;
        const saved = await this.ports.call("doc.files", { revision: "head", path });
        if (!saved.ok) return saved.problem.code === "not-found" ? "none" : "unavailable";
        return (await this.readOne("doc.files", { revision: "head" }, path)) ?? "unavailable";
    }

    /** One file as the server holds it now, and the seq that is. Null when it cannot be read. */
    private async readCurrent(path: string): Promise<{ seq: number; bytes: TeamFileBytes } | null> {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const first = await this.ports.call("doc.file", { path });
            if (!first.ok) return null;
            const seq = readNumber(first.value, "seq") ?? 0;
            if (readBoolean(first.value, "absent") === true) return { seq, bytes: null };
            const digest = readText(first.value, "digest");
            if (digest !== undefined) {
                const transferId = readText(first.value, "transferId");
                const note: TeamFileNote = { path, digest, size: readNumber(first.value, "size") ?? 0, ...(transferId === undefined ? {} : { transferId }) };
                const bytes = await this.noteBytes(note, readText(first.value, "revision") ?? null);
                return bytes === null ? null : { seq, bytes };
            }
            const file = new ChunkedFile();
            let took = file.take(readNumber(first.value, "size"), decodeBase64(readText(first.value, "chunk") ?? ""));
            let moved = false;
            while (took === "more") {
                const part = await this.ports.call("doc.file", { path, offset: file.offset });
                if (!part.ok) return null;
                if (readNumber(part.value, "seq") !== seq) {
                    moved = true;
                    break;
                }
                took = file.take(readNumber(part.value, "size"), decodeBase64(readText(part.value, "chunk") ?? ""));
            }
            if (took === "refused") {
                console.warn("[TeamDocSync] a file came from the server larger than it was announced", JSON.stringify(path));
                return null;
            }
            if (!moved) return { seq, bytes: file.bytes() };
        }
        return null;
    }

    private async addConflicts(conflicts: TeamDocConflict[]): Promise<void> {
        await this.updateConflicts(current => {
            const next = [...current];
            for (const conflict of conflicts) {
                if (!next.some(existing => sameConflict(existing, conflict))) next.push(conflict);
            }
            return next;
        });
    }

    /* -------------------------------------------------------------- whole files */

    /** Look for whole files to send, a moment after a write (several writes make one look). */
    private queueScan(): void {
        if (this.scanTimer !== null) return;
        this.scanTimer = setTimeout(() => {
            this.scanTimer = null;
            void this.enqueue(stopped => this.scanWhole(stopped)).catch(error => this.storageFailure(error));
        }, SCAN_DELAY_MS);
    }

    /** Send every whole file written here since it was last agreed, each against the seq this window is at. */
    private async scanWhole(stopped: () => boolean): Promise<void> {
        const files = this.ports.files;
        if (files === undefined || !this.online || !this.view.mayEdit || !this.knownLoaded || this.view.state !== "online") {
            return;
        }
        const survey = await surveySince(files, this.known, "whole");
        for (const [path, heldAs] of survey.merged) this.setAside(path, heldAs);
        this.tellUnshared([...survey.unshared, ...this.stillTaken(survey.changes)], "whole");
        const taken: Array<{ path: string; digest: string }> = [];
        // Whether what this window and the server agree on moved here, which is what the state on
        // disk says of whole files. A look that found nothing leaves that file as it is: there is
        // one every few seconds for as long as the window is open.
        let agreedMoved = survey.merged.size > 0;
        const unmoved = new Set<string>();
        for (const [index, change] of survey.changes.entries()) {
            if (this.owed.has(change.path)) {
                // Somebody else's version of it is still to come: sent now, this would go over that.
                // Where it is the removal of a renamed file's old name, the put under the new one
                // waits with it, as it does for a removal that was refused: see `respelledTo`.
                if (respelledTo(survey.changes, index) !== undefined) unmoved.add(change.path);
                continue;
            }
            // The old spelling of this file still stands on the server: see `respelledTo`.
            if (change.respells !== undefined && unmoved.has(change.respells)) continue;
            const digest = change.bytes === null ? "" : await files.digest(change.bytes);
            if (this.sentFiles.get(change.path) === digest) continue;
            // Turned away for where it is, and as it was then: the answer has not changed.
            if (change.bytes !== null && this.nameTaken.get(change.path) === digest) continue;
            const answer = await this.sendFile(change, this.appliedSeq);
            // Nothing is made of an answer that comes once the follow has stopped: see `stop`.
            if (stopped()) return;
            if (answer.kind === "effect") {
                this.sentFiles.set(change.path, digest);
                this.nameTaken.delete(change.path);
                continue;
            }
            if (answer.reason === "nothing-there") {
                // The server holds exactly this already.
                if (change.bytes === null) this.known.delete(change.path);
                else this.known.set(change.path, digest);
                this.nameTaken.delete(change.path);
                agreedMoved = true;
                continue;
            }
            if (answer.reason === "unreachable") {
                this.keepNameTaken(taken);
                if (agreedMoved) await this.persist();
                return;
            }
            if (answer.reason === NAME_TAKEN && change.bytes !== null) {
                // The file stays as the author has it, unsent, and the look goes on: see `NAME_TAKEN`.
                taken.push({ path: change.path, digest });
                continue;
            }
            const renamed = respelledTo(survey.changes, index);
            if (renamed !== undefined) unmoved.add(change.path);
            if (!isAssetOrderPath(change.path)) {
                await this.addConflicts([{ kind: "file", path: (renamed ?? change).path, mine: (renamed ?? change).bytes, reason: answer.reason, ...(answer.detail === undefined ? {} : { detail: answer.detail }), ...(renamed === undefined ? {} : { renamedFrom: change.path }) }]);
            }
            void this.putBack(change.path).catch(error => this.storageFailure(error));
        }
        this.keepNameTaken(taken);
        if (agreedMoved) await this.persist();
    }

    /**
     * Of the files a look found changed, those the server turned away for where they are put and
     * that are still there, as the notice names them - and forget the ones that are not: removed,
     * renamed, or agreed since.
     *
     * A look hands these to {@link tellUnshared} with what it found itself, which forgets whatever a
     * look does not name: left out, each would be told again on the next look.
     */
    private stillTaken(changes: readonly TeamFileChange[]): TeamUnsharedFile[] {
        if (this.nameTaken.size === 0) return [];
        const there = new Set(changes.filter(change => change.bytes !== null).map(change => change.path));
        for (const path of [...this.nameTaken.keys()]) {
            if (!there.has(path)) this.nameTaken.delete(path);
        }
        return [...this.nameTaken.keys()].map(path => ({ path, reason: "taken" }));
    }

    /** Remember files the server turned away for where they are put, and tell the author of them once. */
    private keepNameTaken(files: ReadonlyArray<{ path: string; digest: string }>): void {
        if (files.length === 0) return;
        for (const file of files) this.nameTaken.set(file.path, file.digest);
        this.tellUnshared(files.map(file => ({ path: file.path, reason: "taken" })), "aside");
    }

    /**
     * Whether what the folder answers for `path` is a file the author has given another spelling of
     * its name: nothing is listed as `path`, and a file beside where it would be is listed under a
     * name that differs from it in capitals or in the form of a letter.
     *
     * ❗ **Removing `path` then removes that file.** A disk that ignores case reaches `Intro.ts` by the
     * name `intro.ts`. The removal of the old name is this window's own - it is how a rename by
     * capitals is sent - and when it came back from the server and was applied like anybody's, the
     * file the author had just renamed was deleted, with its own removal sent on the next look.
     *
     * A file listed under another spelling of a folder on the way, and under the same name of its
     * own, is not this: that one is the file `path` names, under the disk's own name for the folder
     * (see `surveySince`), and is removed. It is the file's own name that says it was renamed,
     * whatever the folders on the way are called.
     */
    private async givenAnotherName(files: TeamFilePorts, path: string): Promise<boolean> {
        const listed = await files.list("whole");
        if (listed.includes(path)) return false;
        const under = otherSpelling(listed, path);
        return under !== undefined && nameOf(under) !== nameOf(path);
    }

    /**
     * The spelling this window keeps a whole file under, when `path` is another spelling of that
     * file and `disk` - what the folder answered for `path` - is therefore that file and not one of
     * its own. Undefined for a path that is a file of its own here.
     *
     * ❗ **A disk that ignores case has one file for two spellings, and every name reaches it.** A
     * server from before it refused a second spelling of a file can hold `scripts/intro.ts` and
     * `Scripts/INTRO.ts`. Read by the second name, the folder answers with the first file; written
     * by it, that file's content is replaced, and the look that follows sends the other file's
     * bytes to the server as an edit of this one; removed by it, the one file is gone. So a spelling
     * this window has not agreed, of a file it has agreed under another, for which the disk already
     * answers, is set aside: nothing is compared, written or removed through it, and the author is
     * told. On a disk that tells the names apart the folder answers nothing for a file that is not
     * there yet, and the second file is written as any other.
     *
     * ❗ **That the folder answers for `path` does not say the answer is the kept file.** On a disk
     * that tells the names apart, the author can have made a file of their own under the second
     * spelling (it is not sent: see `TeamFileSurvey.heldBack`). Taken for the kept file, a teammate's
     * file arriving under that name was set aside without being compared - and brought down later,
     * when the kept file was removed, over a file nothing had kept. So the folder's listing is asked:
     * a file listed under this very name is one of its own - unless the disk also answers for the
     * kept spelling without listing it, which is the kept file under this disk's name for a folder.
     */
    private async heldUnder(files: TeamFilePorts, path: string, disk: TeamFileBytes): Promise<string | undefined> {
        if (disk === null || this.known.has(path)) return undefined;
        const kept = otherSpelling(this.known.keys(), path);
        if (kept === undefined) return undefined;
        const listed = await files.list("whole");
        if (!listed.includes(path)) return kept;
        return listed.includes(kept) || (await files.read(kept)) === null ? undefined : kept;
    }

    /**
     * Keep what the folder holds at a whole file that is about to be put back as the server has it,
     * when that is the author's and nothing has kept it yet.
     *
     * ❗ **What was read to be sent is not what is there when the answer comes, and a file put back is
     * not always one that was sent.** A refused file is kept as a conflict with the bytes that were
     * read for it; the author can save it again before the server answers, and a spelling set aside
     * is brought down ({@link releaseRespelled}) over whatever the folder answers with by then. Both
     * wrote the server's bytes over the author's and kept nothing. So the folder is read again at
     * the moment of writing, and what is there is kept unless it is nothing of the author's - what
     * was agreed, what the server already took, or what a conflict already holds.
     *
     * Kept under the name the folder lists the file by, which on a disk that keeps one file for two
     * spellings can be another than the one being put back.
     */
    private async keepDisplaced(files: TeamFilePorts, path: string, disk: Uint8Array): Promise<void> {
        if (isAssetOrderPath(path)) return;
        const mine = await files.digest(disk);
        if (this.known.get(path) === mine || this.sentFiles.get(path) === mine) return;
        const key = foldPath(path);
        const held = this.view.conflicts.some(conflict => conflict.kind === "file" && conflict.mine !== null && foldPath(conflict.path) === key && sameBytes(conflict.mine, disk));
        if (held) return;
        const listed = await files.list("whole");
        const at = listed.includes(path) ? path : otherSpelling(listed, path) ?? path;
        await this.addConflicts([{ kind: "file", path: at, mine: disk, reason: "conflict" }]);
    }

    /** Note a file the server holds as one this disk keeps no file of its own for. Told by {@link tellRespelled}. */
    private setAside(path: string, heldAs: string): void {
        this.known.delete(path);
        this.respelled.set(path, heldAs);
        const agreed = this.offlineBase?.files;
        if (this.offlineBase !== null && agreed !== undefined && path in agreed) {
            const { [path]: _aside, ...rest } = agreed;
            this.offlineBase = { ...this.offlineBase, files: rest };
        }
    }

    /**
     * The file kept as `heldAs` is gone from the project. A spelling set aside for it has the name
     * to itself now, and is brought down from the server as any file put back is.
     */
    private releaseRespelled(heldAs: string): void {
        for (const [path, held] of [...this.respelled]) {
            if (held !== heldAs) continue;
            this.respelled.delete(path);
            this.unsharedTold.delete(path);
            void this.putBack(path).catch(error => this.storageFailure(error));
        }
    }

    /** Tell the author of every file set aside as another spelling of one this window keeps. */
    private tellRespelled(): void {
        this.tellUnshared([...this.respelled].map(([path, sharedAs]) => ({ path, reason: "respelled" as const, sharedAs })), "aside");
    }

    /**
     * Tell the author of files that are not kept in step, and why: one notice for however many a look
     * at the folder found, and each file once for as long as the same is true of it.
     *
     * ❗ **Without this such a file is the one thing a team project keeps quiet about.** It is left out
     * of what is compared, so it is never sent and never refused; the window says it is live, and a
     * teammate waits for a file that will not come. The folder is looked at every few seconds, and the
     * answer for a file stands until it is renamed, so what was said is remembered.
     *
     * ❗ **Remembered for as long as it is true, not for the session.** What was said was kept by
     * path for good, so a file renamed to a name that is sent, and another one made later under the
     * old name, was never mentioned: the second file inherited the first one's silence. `from` says
     * where `found` comes from - a look at the folder (`whole` or `all`, its scope), which finds
     * every such file there is, or some of them only (`aside`): the spellings set aside, or files
     * the server has just turned away for where they are put. After a
     * look, whatever it did not find is forgotten, to be told again should it come back. Two kinds
     * are kept: a spelling still set aside, which no look lists, and - after a look for whole
     * files only - a file only the wider look has ever found, which the narrower one may not walk to.
     */
    private tellUnshared(found: readonly TeamUnsharedFile[], from: "whole" | "all" | "aside"): void {
        const fresh = found.filter(file => {
            const said = `${file.reason}\n${file.sharedAs ?? ""}`;
            const told = this.unsharedTold.get(file.path);
            this.unsharedTold.set(file.path, { said, whole: from !== "all" || told?.whole === true });
            return told?.said !== said;
        });
        if (from !== "aside") {
            const still = new Set(found.map(file => file.path));
            for (const [path, told] of this.unsharedTold) {
                if (still.has(path) || this.respelled.has(path)) continue;
                if (from === "all" || told.whole) this.unsharedTold.delete(path);
            }
        }
        if (fresh.length > 0) this.ports.notify({ kind: "unshared", files: fresh });
    }

    /**
     * Send one file whole, against `basedOn`. A document too large to travel whole goes as what
     * changed in it: with `since`, the seq it was made against, only if nobody else has written it
     * after that, and without, over whatever is there now.
     */
    private async sendFile(change: TeamFileChange, basedOn: number, since?: number): Promise<TeamDocAnswer> {
        const files = this.ports.files;
        if (files === undefined) return { kind: "refusal", reason: "rejected", detail: "files are not kept in step here" };
        const content = await contentFor(files, change.path, change.bytes);
        if (content === "unsendable" && (this.agreed === null || this.agreed !== this.ports.link())) {
            // The connection went while the bytes were going up: nothing is wrong with the file.
            return { kind: "refusal", reason: "unreachable" };
        }
        if (content === "unsendable") {
            return { kind: "refusal", reason: "unsendable", detail: `${change.path} could not be sent` };
        }
        const op: TeamFileOp = { op: "put-file", content };
        if (change.bytes !== null && isProjectDocumentPath(change.path) && !fitsOneEdit({ doc: "file", path: change.path }, op)) {
            return this.sendInPieces(change.path, change.bytes, since);
        }
        const clientId = this.mintClientId();
        const answer = await this.send({ doc: "file", path: change.path }, op, undefined, basedOn, clientId);
        if (answer.kind === "refusal" && answer.reason === "unreachable") this.unansweredFiles.add(clientId);
        return answer;
    }

    /** The part of {@link sendFile} for a document larger than one edit may be. */
    private async sendInPieces(path: string, mine: Uint8Array, since?: number): Promise<TeamDocAnswer> {
        const refused = (reason: string, detail?: string): TeamDocAnswer => ({ kind: "refusal", reason, ...(detail === undefined ? {} : { detail }) });
        const gone = () => this.agreed === null || this.agreed !== this.ports.link();
        let basedOn: number | undefined;
        if (since !== undefined) {
            const log = await this.readSince(since);
            if (log === null) return gone() ? refused("unreachable") : refused("conflict");
            if (log.restored || log.paths.has(path)) return refused("conflict");
            basedOn = log.head;
        }
        const current = await this.readCurrent(path);
        if (current === null) return refused("unreachable");
        let pieces: ReturnType<typeof documentPieces> = null;
        try {
            const read = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));
            pieces = documentPieces(path, current.bytes === null ? undefined : read(current.bytes), read(mine));
        } catch {
            pieces = null;
        }
        if (pieces === null) return refused("too-large");
        if (pieces.length === 0) return refused("nothing-there");
        let seq = basedOn ?? 0;
        for (const piece of pieces) {
            const answer = await this.send(piece.document, piece.op, undefined, basedOn);
            if (answer.kind === "effect") {
                seq = answer.seq;
                if (basedOn !== undefined && seq === basedOn + 1) basedOn = seq;
            } else if (answer.reason !== "nothing-there") {
                return answer;
            }
        }
        return { kind: "effect", seq };
    }

    /** Send one operation on a story as it was meant, over whatever is there now, in as many pieces as it takes. */
    private async sendStoryOp(storyId: StoryId, op: LiveStoryOp | TeamStoryLibraryOp): Promise<TeamDocAnswer> {
        const document: LiveDocument = { doc: "story", storyId };
        const pieces = fitsOneEdit(document, op) ? [op] : splitStoryOp(storyId, op);
        if (pieces === null) return { kind: "refusal", reason: "too-large" };
        let answer: TeamDocAnswer = { kind: "refusal", reason: "nothing-there" };
        for (const piece of pieces) {
            answer = await this.send(document, piece);
            if (answer.kind === "refusal") return answer;
        }
        return answer;
    }

    private apply(effect: TeamDocEffect): void {
        if (this.seen !== null) this.noteRead(effect);
        this.unsettled.delete(effect.clientId);
        const document = effect.document as LiveDocument | { doc?: unknown } | null;
        if (document === null || typeof document !== "object" || typeof document.doc !== "string" || document.doc === "project") {
            // About the project as a whole, not a document to apply it to.
            return;
        }
        if (document.doc === "file") {
            // A window without a disk to keep whole files on: nothing of its own to bring in step.
            return;
        }
        try {
            const path = projectDocumentPath(document as LiveDocument);
            if ((this.skipThrough.get(path) ?? -1) >= effect.seq) {
                // Being put back whole from the server, which already includes this.
                return;
            }
        } catch {
            // An address this window cannot place: apply it as ever.
        }
        try {
            this.applyOwn(effect.clientId, document as LiveDocument, effect.op as ProjectOp, effect.derived as LiveDerived | undefined);
        } catch (error) {
            this.markDiverged(error instanceof Error ? error.message : String(error));
        }
    }

    /**
     * A document this window holds differently from the server: the honest repair is a fresh start
     * from the last version, which the next follow makes (see {@link diverged}).
     */
    private markDiverged(detail: string): void {
        this.diverged = true;
        this.ports.notify({ kind: "diverged", detail });
        void this.persist().catch(error => this.storageFailure(error));
    }

    /* -------------------------------------------------------------- sending */

    /**
     * Give the document services a sink: the live {@link handler}, {@link holding}, or none (null), in
     * which case every edit goes straight into this window's copy, as offline.
     */
    private install(sink: TeamDocHandler | null): void {
        if (sink === this.holding && this.sink !== this.holding) this.holdingTold = false;
        this.sink = sink;
        this.ports.documents.install(sink);
    }

    /** Whether edits are being refused while this window is brought in step. See {@link holding}. */
    public isHolding(): boolean {
        return this.sink === this.holding;
    }

    /**
     * The sink while this window is being brought in step with the server: a follow after connecting,
     * or a version somebody restored. Every edit is refused on the spot, and the author told once.
     *
     * ❗ **Not "into the copy, as offline".** For the whole of a follow the copy is the follow's to
     * set: the agreed base is restored over it, the log is read into it, the replay lands in it. An
     * edit made meanwhile is in neither the offline base nor the replay (both were taken before it),
     * so it would be written over by the restore, or stay on screen without ever being sent. The window
     * is a few round trips long; holding edits for it is far simpler than reconciling a third source.
     */
    private readonly holding: TeamDocHandler = () => {
        if (!this.holdingTold) {
            this.holdingTold = true;
            this.ports.notify({ kind: "refused", reason: "syncing" });
        }
        return true;
    };

    private readonly handler: TeamDocHandler = (document, op, derived, sent, uiTransaction) => {
        if (!this.online || !this.view.mayEdit) {
            return false;
        }
        // An editor kept to some areas is told here rather than after a round trip; the server
        // refuses the same edit for the same reason, so this only saves the author the wait.
        const area = areaOf(document);
        const areas = this.view.areas;
        if (areas !== undefined && area !== undefined && !areas.includes(area)) {
            this.ports.notify({ kind: "refused", reason: "area", detail: area });
            return true;
        }
        if (this.agreed === null || this.agreed !== this.ports.link()) {
            // The connection changed under this window before it was told: the edit is the author's,
            // made here, and replayed once the new connection has agreed.
            void this.dropLink();
            return false;
        }
        const clientId = this.mintSent();
        this.ports.undo?.intended(clientId, document);
        sent?.(clientId);
        if (uiTransaction) this.uiTransactions.set(clientId, uiTransaction(clientId));
        this.early?.show(document as LiveDocument, op, derived, clientId);
        this.sendLive(document as LiveDocument, op, derived, clientId, answer => {
            if (answer.reason === "nothing-there" && isLibrary(document as LiveDocument)) {
                void this.repairLibrary(document as LiveDocument, op, derived, clientId);
                return;
            }
            this.refuseOwn(document as LiveDocument, clientId, answer);
        });
        return true;
    };

    /**
     * Send an edit of this window's own that is on screen already. One the server refuses is handed to
     * `refused`; one that gets no answer is kept, in this window's copy and to be sent again.
     */
    private sendLive(document: LiveDocument, op: ProjectOp, derived: LiveDerived | undefined, clientId: string, refused: (answer: { reason: string; detail?: string }) => void): void {
        if (document.doc !== "story") {
            this.unsettled.set(clientId, { clientId, document, op: structuredClone(op), ...(derived === undefined ? {} : { derived: structuredClone(derived) }) });
            this.saveSoon();
        }
        void this.send(document, op, derived, undefined, clientId).then(async answer => {
            if (answer.kind === "effect") {
                this.settle(clientId);
                return;
            }
            if (this.held) await this.released();
            if (answer.reason !== "unreachable" && answer.reason !== "too-large") {
                this.settle(clientId);
                refused(answer);
                return;
            }
            // Never reached the server (the connection went, or the new one has not agreed), or did and
            // only the answer was lost: it goes into this window's copy, and the next follow finds out.
            // One too large to be a single edit takes the same way, since that follow sends it in pieces.
            const waiting = this.unsettled.get(clientId);
            if (document.doc !== "story" && waiting === undefined) return;
            await this.dropLink();
            try {
                if (document.doc === "story") {
                    // Kept, so the replay can tell which it was (see TeamDocReplay.ifLanded).
                    this.unanswered.set(clientId, { storyId: document.storyId, op: op as LiveStoryOp | TeamStoryLibraryOp });
                    this.applyOwn(clientId, document, op, derived);
                } else if (this.unsettled.has(clientId)) {
                    this.keepHere(waiting!);
                }
            } catch (error) {
                this.unanswered.delete(clientId);
                this.settle(clientId);
                this.refuseOwn(document, clientId, { reason: "unreachable", detail: error instanceof Error ? error.message : String(error) });
            }
        });
    }

    /**
     * An edit has its answer: it is not to be sent again, by this window or - so it is saved - by the
     * next one. Not once stopped, when the state on disk is no longer this follow's to write.
     */
    private settle(clientId: string): void {
        if (this.unsettled.delete(clientId) && this.started) this.saveSoon();
    }

    /**
     * One of this window's edits was refused: it leaves the undo, an agent waiting on it hears so,
     * it comes off the screen (every edit shows the moment it is made), and the author is told.
     */
    private refuseOwn(document: LiveDocument, clientId: string, answer: { reason: string; detail?: string }): void {
        this.ports.undo?.abandoned(clientId);
        this.noteAnswer(clientId, false);
        const withdrawn = this.withdraw(document, clientId);
        this.ports.notify({
            kind: "refused",
            reason: answer.reason,
            ...(answer.detail === undefined ? {} : { detail: answer.detail }),
            ...(withdrawn ? { withdrawn } : {}),
        });
    }

    /**
     * An edit to one language's library came back "nothing there". That is what the server answers
     * when it has no library for the language at all: a language added to a team project creates its
     * library on this disk only, and the server's applier makes every edit to a library it lacks a
     * no-op. So the library is put up whole (see {@link ensureLibrary}) and the edit sent again -
     * also when it was put up for another edit on this connection, which this one may have raced. If
     * the server already had the library, the edit truly changed nothing there, and the refusal
     * stands as it came; so it does when putting the library up fails.
     */
    private async repairLibrary(document: LiveDocument, op: ProjectOp, derived: LiveDerived | undefined, clientId: string): Promise<void> {
        const refused = { reason: "nothing-there" };
        let outcome: LibraryOutcome = "failed";
        try {
            outcome = await this.ensureLibrary(projectDocumentPath(document));
        } catch {
            outcome = "failed";
        }
        if (outcome !== "created") {
            this.refuseOwn(document, clientId, refused);
            return;
        }
        const again = this.mintClientId();
        this.early?.rekey(document, clientId, again);
        this.ports.undo?.rekey?.(clientId, again);
        const answer = await this.send(document, op, derived, undefined, again);
        if (answer.kind === "effect") {
            // Landed through `applyOwn` under the new id.
            this.noteAnswer(clientId, true);
            return;
        }
        if (answer.reason === "nothing-there") {
            // The library put up already held it: the screen is right as it is.
            this.early?.keep(document, again);
            this.ports.undo?.abandoned(again);
            this.noteAnswer(clientId, true);
            return;
        }
        this.noteAnswer(clientId, false);
        this.refuseOwn(document, again, answer);
    }

    /**
     * Make sure the server holds one language's library, putting this window's copy up whole when it
     * holds none: "created" when this connection put it up, "held" when the server already had it.
     *
     * Asked, not assumed: an edit's "nothing there" is also the honest answer to an edit that changed
     * nothing, and putting a library the server already has over it would overwrite whatever anybody
     * else wrote. The copy put up is the file on disk once every pending save has landed - the bytes
     * this window will compare the server's effect against, so the echo writes nothing - stamped with
     * this window's seq, so a library somebody created meanwhile comes back as a conflict instead.
     */
    private ensureLibrary(path: string): Promise<LibraryOutcome> {
        const known = this.libraries.get(path);
        if (known !== undefined) return known;
        const run = (async (): Promise<LibraryOutcome> => {
            const files = this.ports.files;
            if (files === undefined) return "failed";
            const probe = await this.ports.call("doc.file", { path });
            if (!probe.ok) return "failed";
            if (readBoolean(probe.value, "absent") !== true) return "held";
            await files.flush();
            const bytes = await files.read(path);
            if (bytes === null) return "failed";
            const answer = await this.sendFile({ path, bytes }, this.appliedSeq);
            return answer.kind === "effect" ? "created" : "failed";
        })();
        this.libraries.set(path, run);
        void run.then(
            outcome => {
                if (outcome === "failed" && this.libraries.get(path) === run) this.libraries.delete(path);
            },
            () => {
                if (this.libraries.get(path) === run) this.libraries.delete(path);
            },
        );
        return run;
    }

    /**
     * Send one operation of an undo or redo step (`teamUndo.ts`), answering the id its effect will
     * carry - or null when nothing can be sent now, in which case the step is applied here instead.
     */
    public sendStep(document: LiveDocument, op: ProjectOp, derived?: LiveDerived): string | null {
        if (!this.online || !this.view.mayEdit || this.agreed === null || this.agreed !== this.ports.link()) {
            return null;
        }
        const clientId = this.mintSent();
        // Drawn now, like any edit: an undo shows the moment it is asked for.
        if (document.doc === "story") {
            if (op.op !== "create-story" && op.op !== "delete-story") this.ports.documents.show?.(document, op as LiveStoryOp, clientId);
        } else {
            this.early?.show(document, op, derived, clientId);
        }
        this.sendLive(document, op, derived, clientId, answer => this.refuseOwn(document, clientId, answer));
        return clientId;
    }

    /** Apply an edit of this window's own here, showing it to the undo as an effect of its own. */
    private applyOwn(clientId: string, document: LiveDocument, op: ProjectOp, derived?: LiveDerived): void {
        const undo = this.ports.undo;
        const land = (drawnBefore?: TeamBefore): void => {
            const transaction = this.uiTransactions.get(clientId);
            const tracked = undo?.tracks(clientId);
            // An edit at the head was read before it was drawn. Reordered effects land after
            // lifting the optimistic edits, so their undo needs the baseline at this point.
            const before = drawnBefore ?? (tracked || transaction ? undo?.before(document, op) : undefined);
            if (drawnBefore === undefined) this.ports.documents.apply(document, op, derived, clientId);
            if (undo && tracked) {
                undo.landed(clientId, { document, op, ...(derived === undefined ? {} : { derived }) }, before);
            }
            if (transaction) {
                const snapshot = before as TeamBefore | undefined;
                const inverse = snapshot?.kind === "live" ? snapshot.before : undefined;
                transaction({ kind: "landed", before: inverse?.op === "write-ui" ? inverse.parts : undefined });
                this.uiTransactions.delete(clientId);
            }
        };
        if (this.early === null) {
            land();
        } else {
            this.early.land(document, clientId, op, derived, land);
        }
        this.noteAnswer(clientId, true);
        if (derived !== undefined && clientId.startsWith(`${this.ports.instance}:`)) {
            // A paste's translations and takes are written into each language's library on the
            // server only where it has one; for a language it lacks, they landed here alone. Putting
            // the library up carries them with it.
            for (const locale of Object.keys(derived.translations ?? {})) void this.ensureLibrary(projectDocumentPath({ doc: "localization", locale })).catch(() => undefined);
            for (const locale of Object.keys(derived.voice ?? {})) void this.ensureLibrary(projectDocumentPath({ doc: "voice", locale })).catch(() => undefined);
        }
    }

    private mintClientId(): string {
        return `${this.ports.instance}:${Date.now().toString(36)}:${(this.nextClient++).toString(36)}`;
    }

    private async send(
        document: LiveDocument | TeamFileDocument,
        op: ProjectOp,
        derived?: LiveDerived,
        basedOn?: number,
        clientId: string = this.mintClientId(),
    ): Promise<TeamDocAnswer> {
        if (!fitsOneEdit(document, op, derived)) {
            return { kind: "refusal", reason: "too-large" };
        }
        const link = this.agreed;
        const answered = await this.ports.call("doc.intent", {
            clientId,
            document,
            op,
            ...(derived === undefined ? {} : { derived }),
            ...(basedOn === undefined ? {} : { basedOn }),
        });
        if (!answered.ok) {
            // Turned away before the edit was looked at. Two of the codes are still about the edit, and
            // the same edit sent again is answered the same: `refused` (the account does not edit this,
            // somebody holds it) and `bad-params` (the server cannot read it). Those are told, or kept
            // as a conflict, like any refusal; keeping one for replay would stop every later edit
            // behind it for good. `refused` is also how a connection that has not agreed a kernel is
            // answered, so it is only believed while the connection it was asked on still stands. The
            // other codes are conditions a retry outlives: a lapsed sign-in renews, a server comes back.
            //
            // A third is about the edit too: `conflict`, which is how a whole file is turned away for
            // where it is put - see `NAME_TAKEN`. No retry outlives that either, and read as a
            // server that could not be reached it stopped every file behind it, and every follow.
            const code = answered.problem.code;
            const stands = link !== null && link === this.agreed && link === this.ports.link();
            const about = code === "bad-params" ? "rejected"
                : code === "refused" && (stands || document.doc === "ui") ? "refused"
                : code === "conflict" && document.doc === "file" ? NAME_TAKEN
                : null;
            return { kind: "refusal", reason: about ?? "unreachable", detail: answered.problem.detail };
        }
        const kind = readText(answered.value, "kind");
        if (kind === "effect") {
            const effect = readEffect(readRecord(answered.value, "effect"));
            if (effect !== null) {
                this.accept(effect);
            }
            return { kind: "effect", seq: effect?.seq ?? 0 };
        }
        const reason = readText(answered.value, "reason") ?? "refused";
        const detail = readText(answered.value, "detail");
        return { kind: "refusal", reason, ...(detail === undefined ? {} : { detail }) };
    }

    /**
     * The replay to send instead if the server applied every one of {@link unanswered}: what changed
     * since the base with those edits in it. Undefined when there are none, or one cannot be put
     * into the base (the replay is then the plain one, as before).
     *
     * Worked out here, before the copy is replaced, because a story made offline is replayed from
     * its library entry, which is only there until then.
     */
    private ifLanded(base: TeamDocOfflineBase, now: Record<StoryId, StoryDocument>): TeamDocReplay["ifLanded"] {
        if (this.unanswered.size === 0) return undefined;
        const stories = { ...base.stories };
        const at = new Date().toISOString();
        for (const { storyId, op } of this.unanswered.values()) {
            try {
                if (op.op === "create-story") {
                    if (stories[storyId] !== undefined) return undefined;
                    stories[storyId] = structuredClone(op.document);
                } else if (op.op === "delete-story") {
                    if (stories[storyId] === undefined) return undefined;
                    delete stories[storyId];
                } else {
                    const was = stories[storyId];
                    if (was === undefined) return undefined;
                    const document = structuredClone(was);
                    applyStoryOpToDocument(document, structuredClone(op), { now: at });
                    stories[storyId] = document;
                }
            } catch {
                return undefined;
            }
        }
        return {
            clientIds: [...this.unanswered.keys()],
            operations: this.offlineOps({ ...base, stories }, now).map(entry => ({ ...entry, clientId: this.mintClientId() })),
        };
    }

    /**
     * Once the log since the base has been applied again: replay without the unanswered edits if the
     * server applied all of them, or as it was if not. Kept before anything is sent, so a replay
     * still carrying `ifLanded` has sent nothing yet.
     */
    private async settleIfLanded(ifLanded: NonNullable<TeamDocReplay["ifLanded"]>): Promise<void> {
        const replay = this.replay!;
        const seen = new Set(this.seen?.values() ?? []);
        const landed = ifLanded.clientIds.every(id => seen.has(id));
        const next: TeamDocReplay = landed
            ? { basedOn: this.ownPrefix(replay.basedOn, new Set(ifLanded.clientIds)), stories: replay.stories, operations: ifLanded.operations }
            : { basedOn: replay.basedOn, stories: replay.stories, operations: replay.operations };
        this.replay = next;
        try {
            await this.persist();
        } catch (error) {
            this.replay = replay;
            throw error;
        }
    }

    /**
     * `basedOn` moved past every effect right after it that is one of `own`: edits of this window's
     * that the author made the rest on top of. Nobody else wrote anything in between, so a later
     * edit to the same rows is not a conflict with the author's own. Stops at the first effect that
     * is anybody else's, or that this follow did not see applied.
     */
    private ownPrefix(basedOn: number, own: ReadonlySet<string>): number {
        let at = basedOn;
        for (;;) {
            const clientId = this.seen?.get(at + 1);
            if (clientId === undefined || !own.has(clientId)) return at;
            at += 1;
        }
    }

    /**
     * What changed in the stories since `base`, as operations: rows and structure by diff, and a
     * story made or removed here as making or removing it.
     */
    private offlineOps(base: TeamDocOfflineBase, now: Record<StoryId, StoryDocument>): TeamDocReplay["operations"] {
        const ops: Array<{ storyId: StoryId; op: LiveStoryOp | TeamStoryLibraryOp }> = [];
        for (const [storyId, mine] of Object.entries(now)) {
            const was = base.stories[storyId];
            if (was === undefined) {
                const entry = this.ports.story.entry?.(storyId);
                if (entry !== undefined) {
                    ops.push({ storyId, op: { op: "create-story", entry, document: structuredClone(mine) } });
                }
                continue;
            }
            for (const op of batchRows(storyId, storyDiffToOps(was, mine))) {
                ops.push({ storyId, op });
            }
        }
        if (this.ports.story.entry !== undefined) {
            for (const storyId of Object.keys(base.stories)) {
                if (now[storyId] === undefined) ops.push({ storyId, op: { op: "delete-story" } });
            }
        }
        return ops;
    }

    private snapshotState(conflicts = this.view.conflicts, replay = this.replay): TeamDocState {
        return {
            seq: this.diverged ? -1 : this.appliedSeq,
            ...(this.offlineBase === null ? {} : { offline: this.offlineBase }),
            ...(this.knownLoaded ? { files: Object.fromEntries(this.known) } : {}),
            ...(replay === null ? {} : { replay }),
            ...(this.unsettled.size === 0 ? {} : { unsettled: this.unsettledState() }),
            ...(conflicts.length === 0 ? {} : { conflicts: conflicts.map(storeConflict) }),
            ...(this.owed.size === 0 ? {} : { owed: [...this.owed] }),
        };
    }

    private unsettledState(): TeamDocState["unsettled"] {
        return [...this.unsettled.values()].map(({ here: _here, ...edit }) => edit);
    }

    /** Write the state once for however many edits go out before it is written. */
    private saveSoon(): void {
        if (this.saveQueued || !this.started) return;
        this.saveQueued = true;
        void this.queueState(() => {
            this.saveQueued = false;
            return this.writeState(this.snapshotState());
        }).catch(error => this.storageFailure(error));
    }

    private async writeState(state: TeamDocState): Promise<void> {
        try {
            await this.ports.state.save(state);
        } catch (error) {
            throw new TeamDocStateError(error);
        }
    }

    /**
     * Write the state after the writes asked before this one. Every write of it goes through here.
     *
     * Not once stopped: the state on disk is then whoever stopped it's to write. See {@link stop}.
     */
    private queueState(task: () => Promise<void>): Promise<void> {
        if (!this.started) return Promise.resolve();
        const result = this.stateQueue.then(task);
        this.stateQueue = result.catch(() => undefined);
        return result;
    }

    private persist(): Promise<void> {
        return this.queueState(() => this.writeState(this.snapshotState()));
    }

    private updateConflicts(update: (conflicts: TeamDocConflict[]) => TeamDocConflict[]): Promise<void> {
        return this.queueState(async () => {
            const conflicts = update(this.view.conflicts);
            await this.writeState(this.snapshotState(conflicts));
            this.set({ conflicts });
        });
    }

    private finishReplayOperation(answer: TeamDocAnswer): Promise<void> {
        return this.queueState(async () => {
            const replay = this.replay!;
            const { storyId, op } = replay.operations[0]!;
            const next = { ...replay, operations: replay.operations.slice(1) };
            const conflicts: TeamDocConflict[] = answer.kind === "effect" ? this.view.conflicts : [
                ...this.view.conflicts,
                { kind: "story", storyId, op, mine: replay.stories[storyId] ?? null, reason: answer.reason, ...(answer.detail === undefined ? {} : { detail: answer.detail }) },
            ];
            await this.writeState(this.snapshotState(conflicts, next));
            this.replay = next;
            if (conflicts !== this.view.conflicts) this.set({ conflicts });
        });
    }

    private storageFailure(error: unknown): void {
        if (!(error instanceof TeamDocStateError)) {
            console.warn("[TeamDocSync] synchronization failed", error);
        }
        this.persistenceBlocked = true;
        this.online = false;
        this.install(null);
        this.set({ state: "offline", mayEdit: false });
    }

    private set(patch: Partial<TeamDocView>): void {
        this.view = { ...this.view, ...patch };
        for (const listener of this.listeners) {
            listener(this.view);
        }
    }
}

/** What the window shows about following the project. */
export type TeamDocView = {
    state: "starting" | "syncing" | "online" | "offline";
    /** The last seq applied here. */
    seq: number;
    /** Offline edits the server would not take, with what the author had written. */
    conflicts: TeamDocConflict[];
    /** Whether this account's role edits the project. A reviewer follows read-only. */
    mayEdit: boolean;
    /**
     * The areas of the project this account may change, when the server says (a newer Team).
     * An editor the owners kept to some areas has fewer than all of them.
     */
    areas?: readonly ProjectArea[];
};

/** The areas a `doc.head` answer names, or undefined from a server that does not send them. */
function readAreas(value: unknown): readonly ProjectArea[] | undefined {
    const list = readRecord(value)?.["areas"];
    if (!Array.isArray(list)) {
        return undefined;
    }
    return PROJECT_AREAS.filter(area => list.includes(area));
}

/** The area an edit reaches, or undefined for an address that names no file. */
function areaOf(document: LiveDocument | TeamFileDocument): ProjectArea | undefined {
    try {
        return projectAreaOf(projectDocumentPath(document));
    } catch {
        return undefined;
    }
}

export type TeamDocConflict =
    | {
        kind: "story";
        storyId: StoryId;
        op: LiveStoryOp | TeamStoryLibraryOp;
        /** The author's complete story before replay, or null when they removed it. */
        mine: StoryDocument | null;
        reason: string;
        detail?: string;
    }
    | {
        /** A file sent whole that the server would not take; the project holds the server's now. */
        kind: "file";
        path: string;
        /** What the author had: null for a file they removed. */
        mine: TeamFileBytes;
        reason: string;
        detail?: string;
        /**
         * For a file the author renamed by its capitals, when it was the removal of the old name
         * the server would not take: that name. `path` is the one the author gave the file. See
         * `TeamDocSync.sendMine`.
         */
        renamedFrom?: string;
    };

/** A file a listing names without its bytes: held as a note by the server. */
type TeamFileNote = { path: string; digest: string; size: number; transferId?: string };

export type TeamDocEffect = {
    seq: number;
    clientId: string;
    by: string;
    document: unknown;
    op: unknown;
    derived?: unknown;
    at: string;
};

export type TeamDocOfflineBase = {
    seq: number;
    stories: Record<StoryId, StoryDocument>;
    /** Every other file's digest as it was agreed then, by path (asset files: present). */
    files?: Record<string, string>;
};

type TeamDocReplay = {
    basedOn: number;
    stories: Record<StoryId, StoryDocument>;
    /**
     * `clientId`: the id the operation goes out under, minted once when the replay is built and kept
     * with it. An answer can be lost after the server applied the intent; sent again under the same
     * id, it is answered with the effect it already made (the server keeps one effect per id) rather
     * than refused as a conflict with itself. Absent in a replay an older Studio saved.
     */
    operations: Array<{ storyId: StoryId; op: LiveStoryOp | TeamStoryLibraryOp; clientId?: string; /** Where it was made against a later state than the rest. */ basedOn?: number }>;
    /**
     * Set while the replay waits for another follow, after one that stopped short: the stories as they
     * were left on screen, with the operations above in them, and the seq the copy stood at. What the
     * author changed since is replayed after them, against that seq.
     */
    shelved?: { seq: number; stories: Record<StoryId, StoryDocument> };
    /**
     * Edits this window sent live whose answers were lost (`clientIds`), and the replay to send
     * instead of `operations` if the server applied all of them: the changes made since on top of
     * them. Settled once the log since `basedOn` has been applied again, before anything is sent,
     * by looking for those ids in it. Without this, an edit that did land went out again in the
     * replay and was refused as a conflict with itself.
     */
    ifLanded?: {
        clientIds: string[];
        operations: Array<{ storyId: StoryId; op: LiveStoryOp | TeamStoryLibraryOp; clientId: string; basedOn?: number }>;
    };
};

/** What a log says happened after some seq. See `TeamDocSync.readSince`. */
type TeamDocSince = {
    head: number;
    /** The id of every edit that landed. */
    landed: ReadonlySet<string>;
    /** Whether a version was put back. */
    restored: boolean;
    /** Every file, and every record that has a claim, that anybody else wrote. */
    paths: ReadonlySet<string>;
    keys: ReadonlySet<string>;
};

/** An edit of a document other than the story, sent live and not answered yet. */
type TeamDocSentEdit = {
    clientId: string;
    document: LiveDocument;
    op: ProjectOp;
    derived?: LiveDerived;
    /** Whether it is part of this window's copy, rather than drawn over it until the answer comes. */
    here?: boolean;
};

type StoredTeamDocConflict =
    | Extract<TeamDocConflict, { kind: "story" }>
    | (Omit<Extract<TeamDocConflict, { kind: "file" }>, "mine"> & { mine: string | null });

export type TeamDocState = {
    /** The last seq applied here, or -1 when this window's tree is not known to be at any. */
    seq: number;
    offline?: TeamDocOfflineBase;
    /** What this window and the server last agreed each whole file is: its digest, by path. */
    files?: Record<string, string>;
    /** Story replay work survives interruptions before its conflicts have been recorded. */
    replay?: TeamDocReplay;
    /** Edits of other documents than the story that were sent and not answered: the next follow sends them again. */
    unsettled?: Array<Omit<TeamDocSentEdit, "here">>;
    /** Unresolved conflicts; file bytes are base64 for the JSON store. */
    conflicts?: StoredTeamDocConflict[];
    /** Files the server has that did not come down: asked for again the next time the project is followed. */
    owed?: string[];
};

class TeamDocStateError extends Error {
    public constructor(public readonly original: unknown) {
        super("Could not save team document recovery state");
    }
}

function storeConflict(conflict: TeamDocConflict): StoredTeamDocConflict {
    return conflict.kind === "story"
        ? conflict
        : { ...conflict, mine: conflict.mine === null ? null : encodeBase64(conflict.mine) };
}

function loadConflict(conflict: StoredTeamDocConflict): TeamDocConflict {
    return conflict.kind === "story"
        ? conflict
        : { ...conflict, mine: conflict.mine === null ? null : decodeBase64(conflict.mine) };
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
    return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function sameConflict(left: TeamDocConflict, right: TeamDocConflict): boolean {
    return JSON.stringify(storeConflict(left)) === JSON.stringify(storeConflict(right));
}

export type TeamDocOutcome<T> = { ok: true; value: T } | { ok: false; problem: { detail: string; code?: string } };

type TeamDocAnswer = { kind: "effect"; seq: number } | { kind: "refusal"; reason: string; detail?: string };

export type TeamDocNotice =
    /** `withdrawn`: the edit was already on screen and has been taken back off it. */
    | { kind: "refused"; reason: string; detail?: string; withdrawn?: boolean }
    | { kind: "version-saved"; revision: string; seq: number; label?: string }
    | { kind: "restored"; revision: string; by?: string }
    | { kind: "diverged"; detail: string }
    /** Some files did not come down from the server, and are being asked for again. */
    | { kind: "files-owed" }
    /** The server does not run this window's kernel (or did not say which it runs): nothing is synced. */
    | { kind: "kernel-mismatch"; ours: number; theirs?: number; detail?: string }
    /** The author's copy was recorded in local history before the server's version replaced it. */
    | { kind: "local-kept"; revision: string }
    /** It could not be, so the server's version was not taken. */
    | { kind: "local-keep-failed"; detail: string }
    /** Files that are not kept in step with the team, each with the reason. A file is named once a session. */
    | { kind: "unshared"; files: TeamUnsharedFile[] };

/** Everything {@link TeamDocSync} needs from the world. */
export type TeamDocPorts = {
    /** This window's instance id, the prefix of every intent id it mints. */
    instance: string;
    /** The Studio kernel this window applies operations with (`KERNEL_VERSION`), agreed with the server. */
    kernel: number;
    /** The link session this window's calls go out on now, or null while there is none. */
    link(): string | null;
    /** The author's own copy, before a server version that cannot be diffed against it replaces it. */
    local: {
        /** Write every pending edit to disk. Throws when a save fails. */
        settle(): Promise<void>;
        /** Record the project as it is in its local history; revision null when it already was. Throws on failure. */
        keep(): Promise<{ revision: string | null }>;
    };
    /** Call a `doc.*` method on the project's server; the project id is filled in. */
    call(method: string, params: Record<string, unknown>): Promise<TeamDocOutcome<unknown>>;
    /** Follow the project's `doc` topic. */
    listen(onEvent: (payload: unknown) => void): () => void;
    isOnline(): boolean;
    onConnection(listener: (online: boolean) => void): () => void;
    documents: {
        /** Hand every document service's edits to `handler`, or (null) give them back. */
        install(handler: TeamDocHandler | null): void;
        /**
         * Apply one effect to the service that owns its document (not recorded in anybody's undo).
         * `clientId` is the id it was sent under, when it is one of this window's own.
         */
        apply(document: LiveDocument, op: ProjectOp, derived?: LiveDerived, clientId?: string): void;
        /**
         * One of this window's own edits was refused: take it back if it was drawn before the answer
         * came. True when something on screen was taken back.
         */
        abandoned?(document: LiveDocument, clientId: string): boolean;
        /**
         * Draw a story operation of this window's own before the server answers it - an undo or redo
         * step, which goes out without passing the story's sink. Settled by `apply` or `abandoned`.
         */
        show?(document: LiveDocument, op: LiveStoryOp, clientId: string): void;
    };
    story: {
        /** Copies of every story document, loaded. */
        snapshot(): Record<StoryId, StoryDocument>;
        /** Put these documents back as they were. */
        restore(stories: Record<StoryId, StoryDocument>): void;
        /** Replace every story with the files of a saved version (library and documents, by path). */
        adoptFiles(files: ReadonlyMap<string, string>): Promise<void>;
        /** One story's library entry, for sending a story made offline. */
        entry?(storyId: StoryId): StoryLibraryEntry | undefined;
    };
    state: {
        load(): Promise<TeamDocState | null>;
        save(state: TeamDocState): Promise<void>;
    };
    notify(notice: TeamDocNotice): void;
    /** The disk, for files that travel whole. Without it only documents are kept in step. */
    files?: TeamFilePorts;
    /**
     * Undo for this window's own edits (`teamUndo.ts`): told what is sent, shown each of its own
     * effects immediately before and after it is applied, and told what was refused.
     */
    undo?: TeamDocUndoPort;
};

/** What {@link TeamDocSync} tells the team's undo. See `TeamUndo`. */
export type TeamDocUndoPort = {
    intended(clientId: string, document: LiveDocument | TeamFileDocument): void;
    tracks(clientId: string): boolean;
    before(document: LiveDocument, op: ProjectOp): unknown;
    landed(clientId: string, effect: { document: LiveDocument; op: ProjectOp; derived?: LiveDerived }, before: unknown): void;
    abandoned(clientId: string): void;
    reset(): void;
    /**
     * The operation that takes `op` back, read immediately after it was applied with `before` read
     * immediately before - or null when there is none. What an edit drawn early is taken back with.
     */
    takeBack?(document: LiveDocument, op: ProjectOp, derived: LiveDerived | undefined, before: unknown): { op: ProjectOp; derived?: LiveDerived } | null;
    /** An edit is being sent again under a new id; it keeps its place in the undo. */
    rekey?(from: string, to: string): void;
};

/** What making sure of a library came to. See `TeamDocSync.ensureLibrary`. */
type LibraryOutcome = "created" | "held" | "failed";

/** Whether a document is one language's library - what a language added to a team project lacks on the server. */
function isLibrary(document: LiveDocument): boolean {
    return document.doc === "voice" || document.doc === "localization";
}

/** Every file an effect wrote, as far as its own words say. */
function touchedBy(effect: TeamDocEffect): string[] {
    const document = effect.document as LiveDocument | TeamFileDocument;
    const derived = effect.derived as LiveDerived | undefined;
    try {
        return [
            projectDocumentPath(document),
            ...Object.keys(derived?.translations ?? {}).map(locale => projectDocumentPath({ doc: "localization", locale })),
            ...Object.keys(derived?.voice ?? {}).map(locale => projectDocumentPath({ doc: "voice", locale })),
            // Removing a folder removes the records filed in it.
            ...(document.doc === "asset-groups" ? ASSET_CATEGORY_TYPE_NAMES[document.category] ?? [] : []).map(assetType => projectDocumentPath({ doc: "assets", assetType })),
        ];
    } catch {
        // About the project as a whole, or an address this window cannot place.
        return [];
    }
}

/** The records an effect wrote, as the server keeps them to tell edits apart. */
function claimsOf(effect: TeamDocEffect): readonly string[] {
    try {
        return projectOpClaimKeys(effect.document as LiveDocument | TeamFileDocument, effect.op as ProjectOp);
    } catch {
        return [];
    }
}

/** Whether an effect is the log's own step for a version put back as the current state. */
function isRestore(effect: TeamDocEffect): boolean {
    return readText(effect.document, "doc") === "project" && readText(effect.op, "op") === "restore-revision";
}

/** A file effect's address and operation, or null for any other effect. */
function fileOf(effect: TeamDocEffect): { document: TeamFileDocument; op: TeamFileOp } | null {
    const document = effect.document as { doc?: unknown; path?: unknown } | null;
    const op = effect.op as { op?: unknown } | null;
    if (document?.doc !== "file" || typeof document.path !== "string" || op?.op !== "put-file") return null;
    return { document: document as TeamFileDocument, op: op as TeamFileOp & { content: TeamFileContent | null } };
}

function readRecord(value: unknown, key?: string): Record<string, unknown> | null {
    const target = key === undefined ? value : (value as Record<string, unknown> | null)?.[key];
    return typeof target === "object" && target !== null && !Array.isArray(target) ? (target as Record<string, unknown>) : null;
}

function readText(value: unknown, key: string): string | undefined {
    const field = readRecord(value)?.[key];
    return typeof field === "string" && field !== "" ? field : undefined;
}

function readNumber(value: unknown, key: string): number | undefined {
    const field = readRecord(value)?.[key];
    return typeof field === "number" && Number.isFinite(field) ? field : undefined;
}

function readBoolean(value: unknown, key: string): boolean | undefined {
    const field = readRecord(value)?.[key];
    return typeof field === "boolean" ? field : undefined;
}

function readEffect(value: unknown): TeamDocEffect | null {
    const from = readRecord(value);
    if (from === null) return null;
    const seq = readNumber(from, "seq");
    const clientId = readText(from, "clientId");
    if (seq === undefined || clientId === undefined || readRecord(from, "op") === null) {
        return null;
    }
    return {
        seq,
        clientId,
        by: readText(from, "by") ?? "",
        document: from["document"],
        op: from["op"],
        ...(from["derived"] === undefined ? {} : { derived: from["derived"] }),
        at: readText(from, "at") ?? "",
    };
}

function readEffects(value: unknown): TeamDocEffect[] {
    const list = readRecord(value)?.["effects"];
    if (!Array.isArray(list)) return [];
    return list.map(readEffect).filter((effect): effect is TeamDocEffect => effect !== null);
}

