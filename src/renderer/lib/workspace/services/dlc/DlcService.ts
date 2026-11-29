import { applyDlcOpToDocument } from "@shared/authority/project";
import { loadDocument, saveDocument, type DocumentStorage } from "@shared/documents/documentIo";
import { dlcSpec } from "@shared/documents/specs";
import type { DocumentCorruptError } from "@shared/documents/types";
import { RendererError } from "@shared/utils/error";
import { APP_TAG_ID_RELEASE } from "@shared/types/appTag";
import {
    createEmptyDlcDocument,
    findDlc,
    hasDlc,
    normalizeDlcId,
    normalizeProjectDlcs,
    uniqueDlcId,
    uniqueDlcName,
    type ProjectDlc,
    type ProjectDlcDocument,
} from "@shared/types/dlc";
import type { TranslationKey } from "@shared/i18n";
import { insertLiveRecordBefore } from "@shared/live/config";
import type { LiveDlcOp } from "@shared/live/ops";
import { createProjectDocumentStorage } from "../core/DocumentStorage";
import { storeWrite } from "../autosave/writeReport";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { Service } from "../Service";
import { Services, IDlcService, WorkspaceContext } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import { registerAutoSaver, reportUnreadableDocument } from "../autosave/SaveStatusService";
import { HistoryService } from "../history/HistoryService";
import type { HistoryLabel } from "../history/historyModel";
import { projectHistoryScope } from "../history/historyScopes";
import { EventEmitter } from "../ui/EventEmitter";
import { planRecordRestore } from "@/lib/live/recordRestore";
import { refuseTeamStep } from "../teamDocs/teamStepRefusal";
import { InFlightRecords } from "@/lib/live/inFlightRecords";

type DlcServiceEvents = {
    dlcChanged: ProjectDlc[];
    dirtyChanged: boolean;
};

/**
 * Somewhere a DLC edit can go instead of into the document.
 *
 * The seam a live session hangs this table off, and the same bargain `CharacterOpSink` describes:
 * with a sink installed an edit becomes an operation and the document is not touched; the panel
 * changes when the operation comes back as somebody's effect and {@link DlcService.applyLiveOp}
 * applies it. Nothing is applied optimistically, so nothing ever has to be taken back.
 *
 * ⚠ **Offered by each mutator rather than by the one write path they share.** `applyMutation` takes a
 * whole-list closure and can state nothing finer than "the list is now this", which is the
 * last-writer-wins this design refuses. The mutators know which row they are about, so that is where
 * the interception belongs - and it is why `applyMutation` is private.
 */
export type DlcOpSink = {
    /**
     * Take one operation, or decline it.
     *
     * True means the sink has it and the document must not be touched. False is the ordinary answer
     * outside a session, and the mutator then does exactly what it does with no sink at all.
     */
    handle(op: LiveDlcOp): boolean;
};

const DLC_EDIT_LABEL: HistoryLabel = { key: "project.dlc.history.edit" as TranslationKey };

function dlcLabel(key: string, name: string): HistoryLabel {
    return { key: `project.dlc.history.${key}` as TranslationKey, params: { name } };
}

/**
 * The project's DLC. Owns `editor/dlc.json`.
 *
 * Mirrors `AppTagService` down to the bookkeeping - single project JSON, migrate on load, revision +
 * debounced autosave, change events, one undo step per mutation on the project stack - because a DLC
 * is the same class of thing: a small project-level table that several surfaces reference and
 * version control has to see.
 *
 * Two rules distinguish it from the variants, and both come from the model:
 *
 * - **There is no built-in entry.** Every variant list starts with the release variant because a
 *   build is always some edition; a project ships no DLC until an author says it does, so an empty
 *   list is the honest answer and {@link resolve} returns null rather than falling back.
 * - **The id is the author's, and it is a filename.** A variant's id is generated and never shown;
 *   a DLC's is typed, displayed, and becomes `<id>_DLC.pak` beside the player's game. So it is
 *   uniquified and folded to what a filesystem will carry, and - unlike a name - it cannot be
 *   changed later without stranding every copy already in players' hands.
 *
 * **Absence is the document.** A project that ships no DLC has no file, and {@link load} does not
 * write one: opening a project must not be a change to it.
 */
export class DlcService extends Service<DlcService> implements IDlcService {
    private document: ProjectDlcDocument | null = null;
    /**
     * Set when `editor/dlc.json` is on disk but could not be parsed, and never cleared until a load
     * succeeds. Everything else carries on - a project with one broken document still has to open -
     * but {@link save} refuses while it is set: the in-memory list is empty, and writing that over
     * the file would turn "unreadable" into "the author's DLC are gone", taking with it the ids the
     * files already in players' hands are named after.
     */
    private unreadable: DocumentCorruptError | null = null;
    private readonly events = new EventEmitter<DlcServiceEvents>();
    private dirty = false;
    private revision = 0;
    /** Where DLC edits go instead of into the document, when something else owns them. */
    private opSink: DlcOpSink | null = null;
    /** Records stated to a team server and not back yet; see {@link editable}. */
    private readonly inFlight = new InFlightRecords<ProjectDlc>();
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.save(this.getDocument()),
        onError: err => console.warn("[DlcService] auto-save failed", err),
    });

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        await depend([filesystemService, projectService]);
        await registerAutoSaver(ctx, depend, "dlc", "workspace.shell.save.stores.dlc", this.autoSaver);

        await this.load();
    }

    private storage(): DocumentStorage {
        return createProjectDocumentStorage(this.getContext(), storeWrite("workspace.shell.save.stores.dlc", "retried"));
    }

    public async load(): Promise<ProjectDlc[]> {
        const result = await loadDocument(dlcSpec, this.storage(), dlcSpec.pathFor());
        // Cleared before the branch, not inside it: these services are singletons that re-init on a
        // project switch, and a latch left set by the previous project would make the next one's
        // first save refuse.
        this.unreadable = null;

        if (result.status === "corrupt") {
            // Reported and survived, not thrown: this runs inside `init`, and throwing here is how
            // one unreadable document stops the whole project from opening.
            this.unreadable = result.error;
            this.document = createEmptyDlcDocument();
            reportUnreadableDocument(this.getContext(), result);
        } else if (result.status === "missing") {
            this.document = createEmptyDlcDocument();
        } else {
            this.document = result.document;
        }

        this.revision = 0;
        this.setDirty(false);
        this.events.emit("dlcChanged", this.list());
        return this.list();
    }

    public async save(document: ProjectDlcDocument): Promise<void> {
        if (this.unreadable) {
            throw new RendererError(
                `Refusing to write ${this.unreadable.path}: it is on disk but could not be read `
                + `(${this.unreadable.reason}), so anything written now would replace it with an empty list.`,
            );
        }
        // This write supersedes whatever the timer was going to do.
        this.autoSaver.cancel();
        const updated: ProjectDlcDocument = {
            ...document,
            dlcs: normalizeProjectDlcs(document.dlcs),
            meta: {
                ...document.meta,
                updatedAt: new Date().toISOString(),
            },
        };
        await saveDocument(dlcSpec, this.storage(), dlcSpec.pathFor(), updated);
        this.document = updated;
        this.setDirty(false);
        this.events.emit("dlcChanged", this.list());
    }

    public getDocument(): ProjectDlcDocument {
        if (!this.document) {
            throw new RendererError("DLC not initialized");
        }
        return this.document;
    }

    /** Every DLC in author order. The array is a copy; edit through the mutators. */
    public list(): ProjectDlc[] {
        return [...this.getDocument().dlcs];
    }

    /** The DLC attached to one variant, in author order - what one build can be given. */
    public listForAppTag(appTagId: string | null | undefined): ProjectDlc[] {
        const tag = appTagId?.trim() || APP_TAG_ID_RELEASE;
        return this.list().filter(dlc => dlc.attachTo === tag);
    }

    /** Null for an unknown id: absent means absent, with no fallback to invent one. */
    public resolve(id: string | null | undefined): ProjectDlc | null {
        return findDlc(this.getDocument().dlcs, id);
    }

    public has(id: string | null | undefined): boolean {
        return hasDlc(this.getDocument().dlcs, id);
    }

    /** Write out anything the auto-save timer still owes, and wait for it. */
    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    public onDlcChanged(handler: (dlcs: ProjectDlc[]) => void): () => void {
        return this.events.on("dlcChanged", handler);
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

    /**
     * A new DLC, appended after the existing ones so it lands where the author is looking.
     *
     * Both the id and the name are uniquified rather than taken as given, for the reason
     * `AppTagService.createTag` gives about names, and for one more about ids: the id is the
     * filename, so two DLC sharing one would overwrite each other in the author's output folder and
     * then in the player's.
     */
    public create(input?: { id?: string; name?: string; attachTo?: string }): ProjectDlc {
        const name = uniqueDlcName(this.list().map(entry => entry.name), input?.name ?? "");
        const dlc: ProjectDlc = {
            // From the id when one was typed, otherwise from the name - which is what an author who
            // typed only a name means, and what makes the file recognisably theirs.
            id: uniqueDlcId(this.list().map(entry => entry.id), input?.id ?? name),
            name,
            attachTo: input?.attachTo?.trim() || APP_TAG_ID_RELEASE,
        };
        if (this.offer({ op: "create-dlc", dlc })) {
            this.inFlight.note(dlc.id, dlc, { created: true });
            // ⚠ Inside a session the record handed back is NOT in the list yet - it is what this
            // window has asked for, and it lands when the effect comes back. Callers that only read
            // its id (the panel opens the row it just asked for) are unaffected; a caller that went
            // on to edit the record would be writing to something nobody has.
            return dlc;
        }
        this.applyMutation(dlcs => [...dlcs, dlc], dlcLabel("add", dlc.name));
        return this.resolve(dlc.id) ?? dlc;
    }

    /**
     * Rename. Blank is refused rather than stored, because the normalizer would fall it back to the
     * id and put a machine name on the surface as if the author had typed it.
     *
     * A name already in use is numbered rather than refused, so the caller reads the stored name
     * back rather than assuming it got what it asked for.
     */
    public rename(id: string, name: string): boolean {
        const next = name.trim();
        if (!next || !this.editable(id)) {
            return false;
        }
        const unique = uniqueDlcName(
            this.list().filter(entry => entry.id !== id).map(entry => entry.name),
            next,
        );
        const updated: ProjectDlc = { ...this.editable(id)!, name: unique };
        if (this.offer({ op: "update-dlc", dlcId: id, dlc: updated })) {
            this.inFlight.note(id, updated);
            return true;
        }
        this.applyMutation(
            dlcs => dlcs.map(dlc => (dlc.id === id ? { ...dlc, name: unique } : dlc)),
            dlcLabel("rename", unique),
        );
        return true;
    }

    /**
     * Change the id - which is to say, change the filename this DLC ships as.
     *
     * Allowed, but it is not a rename: every copy already in a player's hands keeps the old name,
     * and a story marked for the old id no longer names anything. The surface that offers it is what
     * has to say so; refusing here would instead make a typo permanent.
     *
     * Answers the id in force, which may be a numbered variation of what was asked for, or the
     * current one when nothing usable was typed.
     */
    public changeId(id: string, nextId: string): string {
        const current = this.editable(id);
        if (!current) {
            return id;
        }
        const folded = normalizeDlcId(nextId);
        if (!folded || folded === id) {
            return id;
        }
        const unique = uniqueDlcId(this.list().filter(entry => entry.id !== id).map(entry => entry.id), folded);
        if (this.offer({ op: "update-dlc", dlcId: id, dlc: { ...current, id: unique } })) {
            // Held under the id it will have, so an edit made under that id before the effect comes
            // back starts from it rather than finding nothing.
            this.inFlight.note(unique, { ...current, id: unique }, { created: true });
            // The id in force, exactly as outside a session: the field puts back what it is told, and
            // what it is told is what this window asked for. The operation may still be refused, and
            // the field is corrected when the effect that answers it does or does not arrive.
            return unique;
        }
        this.applyMutation(
            dlcs => dlcs.map(dlc => (dlc.id === id ? { ...dlc, id: unique } : dlc)),
            dlcLabel("rename", current.name),
        );
        return unique;
    }

    /** Which variant's builds this DLC loads into. An unknown id is refused, not stored. */
    public setAttachTo(id: string, appTagId: string): boolean {
        const next = appTagId.trim();
        const current = this.editable(id);
        if (!next || !current) {
            return false;
        }
        if (this.offer({ op: "update-dlc", dlcId: id, dlc: { ...current, attachTo: next } })) {
            this.inFlight.note(id, { ...current, attachTo: next });
            return true;
        }
        this.applyMutation(
            dlcs => dlcs.map(dlc => (dlc.id === id ? { ...dlc, attachTo: next } : dlc)),
            DLC_EDIT_LABEL,
        );
        return true;
    }

    public delete(id: string): boolean {
        const current = this.resolve(id);
        if (!current) {
            return false;
        }
        if (this.offer({ op: "delete-dlc", dlcId: id })) {
            return true;
        }
        this.applyMutation(dlcs => dlcs.filter(dlc => dlc.id !== id), dlcLabel("delete", current.name));
        return true;
    }

    /* --------------------------------------------------------------- the live-session seam */

    /** Send DLC edits somewhere else, or take them back. Null restores the ordinary behaviour exactly. */
    public setOperationSink(sink: DlcOpSink | null): void {
        this.opSink = sink;
        this.inFlight.clear();
    }

    /**
     * The record an edit to `id` starts from: while a team server owns the list, the one this window
     * last stated until its effect comes back - every update states the whole record, and one built
     * from the server's copy alone would put back an earlier edit still on its way.
     */
    private editable(id: string): ProjectDlc | null {
        const current = this.resolve(id);
        return this.opSink ? this.inFlight.base(id, current ?? undefined) ?? null : current;
    }

    /**
     * The document as it stands, or null before it has been read.
     *
     * What a digest is taken over. Null rather than the throw {@link getDocument} makes, because the
     * caller is a fingerprint: "this window does not hold the table" is a value that has to be
     * hashable - see `@shared/live/config`.
     */
    public liveDocument(): ProjectDlcDocument | null {
        return this.document;
    }

    /**
     * Apply one operation to the document, **without consulting the sink**.
     *
     * The other side of the seam. Everything it does goes through the same normalization, dirty
     * marking and change event an ordinary edit does - a document that changed without them is a
     * panel that never redraws and a file that never receives it.
     *
     * **Nothing here enters this author's undo stack.** An effect is somebody's edit landing on this
     * machine, and an undo that offered to take it back would be offering to delete a stranger's
     * work. Inside a session, undo is sending the inverse of one's own last operation instead.
     */
    public applyLiveOp(op: LiveDlcOp): void {
        // The same applier the Team server runs over the file it holds (`@shared/authority/project`),
        // so a document both apply one operation to comes out the same.
        applyDlcOpToDocument(this.getDocument(), structuredClone(op));
        this.commitMutation();
    }

    /**
     * Hand one operation to the sink, or say that there is none.
     *
     * The one door, so a mutator cannot take the session's half without taking its answer: true means
     * the document must not be touched at all.
     */
    private offer(op: LiveDlcOp): boolean {
        return this.opSink?.handle(op) ?? false;
    }

    /**
     * The single mutation entry - mutate the list, re-normalize, snapshot both sides, commit.
     *
     * The undo unit is the whole document for the reason `AppTagService` gives: it is a small table,
     * and the alternative is an inverse per mutator that each has to stay correct as the record
     * grows a key.
     *
     * ⚠ **Private, and it has to stay that way.** It states nothing finer than "the list is now
     * this", so a caller reaching it during a live session would make a change no operation could
     * describe - an edit that lands on one machine and nowhere else, with no digest over it. The
     * mutators above are where a session intercepts; see {@link DlcOpSink}.
     */
    private applyMutation(
        mutator: (dlcs: ProjectDlc[]) => ProjectDlc[],
        label: HistoryLabel = DLC_EDIT_LABEL,
    ): void {
        const document = this.getDocument();
        const before = structuredClone(document);
        document.dlcs = normalizeProjectDlcs(mutator([...document.dlcs]));
        this.commitMutation();
        this.recordUndoStep(before, structuredClone(document), label);
    }

    /**
     * One undo step for one mutation.
     *
     * Restoring goes through {@link commitMutation} rather than through the mutators, so an undo
     * cannot be re-normalized into something other than what the author had: the snapshot already is
     * normalized. `HistoryService` suppresses recording while an undo runs, so the restore does not
     * push an entry of its own.
     */
    private recordUndoStep(
        before: ProjectDlcDocument,
        after: ProjectDlcDocument,
        label: HistoryLabel,
    ): void {
        const restore = (snapshot: ProjectDlcDocument, expected: ProjectDlcDocument, direction: "undo" | "redo") => {
            if (this.opSink) {
                this.restoreThroughSink(expected, snapshot, direction);
                return;
            }
            this.document = structuredClone(snapshot);
            this.commitMutation();
        };
        this.getContext().services.get<HistoryService>(Services.History).pushCommand(projectHistoryScope(), {
            label,
            undo: () => restore(before, after, "undo"),
            redo: () => restore(after, before, "redo"),
        });
    }

    /*
     * ⚠ A step recorded offline in a team project and taken after it reconnected must not write the
     * snapshot back: the server owns the document by then, and the snapshot would overwrite every
     * record other authors changed meanwhile, on this machine alone. What the step changed goes back
     * through the server instead, record by record (`@/lib/live/recordRestore`), and only while those
     * records still read as the step left them.
     */
    private restoreThroughSink(from: ProjectDlcDocument, to: ProjectDlcDocument, direction: "undo" | "redo"): void {
        const plan = planRecordRestore(from.dlcs, to.dlcs, this.getDocument().dlcs);
        if (plan.conflict) {
            refuseTeamStep(this.getContext(), direction, "changed");
        }
        for (const dlcId of plan.deletes) {
            this.offer({ op: "delete-dlc", dlcId });
        }
        for (const { record, beforeId } of plan.creates) {
            this.offer({ op: "create-dlc", dlc: structuredClone(record), ...(beforeId === null ? {} : { beforeId }) });
        }
        for (const dlc of plan.updates) {
            this.offer({ op: "update-dlc", dlcId: dlc.id, dlc: structuredClone(dlc) });
        }
    }

    private commitMutation(): void {
        this.revision += 1;
        this.setDirty(true);
        this.autoSaver.schedule();
        this.events.emit("dlcChanged", this.list());
    }

    private setDirty(next: boolean): void {
        if (this.dirty === next) {
            return;
        }
        this.dirty = next;
        this.events.emit("dirtyChanged", next);
    }
}
