import { FsRejectErrorCode } from "@shared/types/os";
import type { LiveUIGraphOp } from "@shared/live/ops";
import {
    applyUIGraphParts,
    diffUIGraphParts,
    uiGraphPartsUpdates,
    type LiveUIGraphParts,
} from "@shared/live/uiGraphParts";
import { RendererError } from "@shared/utils/error";
import { type UIGraph, type UIGraphDocument, UI_GRAPH_DOCUMENT_SCHEMA_VERSION } from "@shared/types/ui-editor/graph";
import { ProjectNameConvention } from "../../project/nameConvention";
import { migrateBlueprintDocumentToLatest } from "@shared/blueprint/migrateBlueprintDocument";
import { ProjectDocumentTooNewError, readDocumentSchemaVersion, type ProjectDocumentKind } from "@shared/documents/newerSchema";
import { describeProjectDocumentTooNew } from "@shared/documents/tooNewMessage";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import { i18nStore } from "@/lib/i18n";
import { createInitialBlueprintDocument, repairGlobalMainIfMissing } from "./blueprint/blueprintFactories";
import { assertValidBlueprintDocument, BlueprintDocumentValidationError } from "./blueprint/documentValidation";
import { dropDisplacedEmptyBlueprints } from "./blueprint/ownerRecords";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { Service } from "../Service";
import { Services, IUIGraphService, WorkspaceContext } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import { registerAutoSaver } from "../autosave/SaveStatusService";
import { storeWrite } from "../autosave/writeReport";
import { UuidService } from "../core/UuidService";
import { EventEmitter } from "../ui/EventEmitter";

/**
 * How long a write handed to a team server stands as part of the base of the next one while its
 * effect has not come back. A refused write never lands; this is what stops it being built on for ever.
 */
const IN_FLIGHT_MS = 10_000;

type UIGraphServiceEvents = {
    graphsChanged: UIGraphDocument;
    dirtyChanged: boolean;
};

/**
 * Somewhere for a blueprint edit to go instead of into the document.
 *
 * `UIOpSink`'s shape one file along, hanging on the same kind of seam and for the same reason: every
 * canvas gesture reaches this document through an opaque updater, so the finest thing that can be
 * stated at the one door they all pass through is which records changed. See
 * `@shared/live/uiGraphParts`.
 */
export type UIGraphOpSink = {
    /** Take one operation, or decline it. True means the document must not be touched. */
    handle(op: LiveUIGraphOp): boolean;
};

export class UIGraphService extends Service<UIGraphService> implements IUIGraphService {
    private document: UIGraphDocument | null = null;
    private readonly events = new EventEmitter<UIGraphServiceEvents>();
    /** Where edits go instead of into the document, when something else owns them. */
    private opSink: UIGraphOpSink | null = null;
    /** Writes handed to the sink whose effects have not come back yet, oldest first. See {@link sinkBase}. */
    private inFlight: { parts: LiveUIGraphParts; at: number }[] = [];
    /** What {@link collectSinkWrites} is collecting, while it runs. */
    private sinkWriteCollector: LiveUIGraphParts[] | null = null;
    /** How deep inside {@link holdDerived} this is, so that reconciliation never becomes a message. */
    private derivedDepth = 0;
    private dirty = false;
    private revision = 0;
    private lastSavedRevision = 0;
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.writeDocument(this.getDocument()),
        onError: err => console.warn("[UIGraphService] auto-save failed", err),
    });
    /**
     * The persistent variables read off the raw blueprint document at load, before the migration
     * relocates them to the project-level variable registry (M-VAR). One-shot: VariableRegistryService
     * consumes this to seed `variables.json` the first time a pre-M-VAR project is opened.
     */

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        const uuidService = ctx.services.get<UuidService>(Services.Uuid);
        await depend([filesystemService, projectService, uuidService]);
        await registerAutoSaver(ctx, depend, "uiGraph", "workspace.shell.save.stores.uiGraph", this.autoSaver);

        await this.ensureGraphDir();
        await this.load();
    }

    public async load(): Promise<UIGraphDocument> {
        const fs = this.getContext().services.get<FileSystemService>(Services.FileSystem);
        const documentPath = this.getDocumentPath();
        const exists = await fs.isFileExists(documentPath);
        if (!exists.ok) {
            throw new RendererError(exists.error?.message || "Failed to access graph document path");
        }

        if (!exists.data) {
            const created = this.createEmptyDocument();
            await this.save(created);
            this.document = created;
            return created;
        }

        const result = await fs.readJSON<UIGraphDocument>(documentPath);
        if (!result.ok) {
            if (result.error.code === FsRejectErrorCode.NOT_FOUND) {
                const created = this.createEmptyDocument();
                await this.save(created);
                this.document = created;
                return created;
            }
            throw new RendererError(result.error.message);
        }

        const migrated = this.migrateIfNeeded(result.data);
        this.document = migrated;
        this.revision = 0;
        this.lastSavedRevision = 0;
        this.setDirty(false);
        this.events.emit("graphsChanged", this.document);
        return migrated;
    }

    /**
     * Write `document` now instead of waiting for the auto-save.
     *
     * Loaded documents use the same saver as automatic writes, so manual saves, retries and shutdown
     * flushes wait for each other. A seed written while the project opens is written directly, since
     * the saver has no current document yet and a failure must fail the open.
     */
    public async save(document: UIGraphDocument): Promise<void> {
        if (document !== this.document) {
            await this.autoSaver.flush();
            await this.writeDocument(document);
            return;
        }
        this.autoSaver.schedule();
        await this.autoSaver.flush();
    }

    private async writeDocument(document: UIGraphDocument): Promise<void> {
        const current = this.document;
        const revision = this.revision;
        const fs = this.getContext().services.get<FileSystemService>(Services.FileSystem);
        await this.ensureGraphDir();
        const documentPath = this.getDocumentPath();
        const updated: UIGraphDocument = {
            ...document,
            meta: {
                ...document.meta,
                updatedAt: new Date().toISOString(),
            },
        };
        const data = JSON.stringify(updated, null, 2);
        // Not `fs.write`: see the note on `UIDocumentService.writeDocumentFile`. `uigraphs.json` has
        // the same shape - created on the first open of a project that predates it, replaced on
        // every auto-save after - and the same stricter rejection contract now applies to it.
        const result = await fs.writeFileNoFollowOrCreate(
            documentPath,
            data,
            "utf-8",
            storeWrite("workspace.shell.save.stores.uiGraph", "retried"),
        );
        if (!result.ok) {
            throw new RendererError(result.error.message);
        }
        this.lastSavedRevision = revision;
        if (this.document === current && this.revision === revision) {
            this.document = updated;
            this.setDirty(false);
            this.events.emit("graphsChanged", this.document);
        }
    }

    public getDocument(): UIGraphDocument {
        if (!this.document) {
            throw new RendererError("Graph document not initialized");
        }
        return this.document;
    }

    /** Write out anything the auto-save timer still owes, and wait for it. */
    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    public onGraphsChanged(handler: (doc: UIGraphDocument) => void): () => void {
        return this.events.on("graphsChanged", handler);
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
     * Public mutation entry for coordinated updates (e.g. LocalBlueprintService).
     */
    public applyGraphMutation(mutator: (document: UIGraphDocument) => void): void {
        this.mutateDocument(mutator);
    }

    /** Send blueprint edits somewhere else, or take them back. Null restores ordinary behaviour. */
    public setOperationSink(sink: UIGraphOpSink | null): void {
        this.opSink = sink;
        this.inFlight = [];
    }

    /**
     * Apply one operation to the document, **without consulting the sink**.
     *
     * The other side of the seam. It goes through the same `mutateDocument` a gesture does, so an
     * arrival and a local edit change the document in exactly one way and the dirty marking, the
     * auto-save and `graphsChanged` all still happen.
     */
    public applyLiveOp(op: LiveUIGraphOp): void {
        switch (op.op) {
            case "write-ui-graphs": {
                // A copy, because the records arrived inside a message the sender may still be
                // holding - the host keeps every effect it broadcast - and applying writes them
                // into the document, which then edits them in place.
                const copy = JSON.parse(JSON.stringify(op.parts)) as LiveUIGraphParts;
                this.mutateDocument(document => applyUIGraphParts(document, copy), { live: true });
                return;
            }
            default: {
                // Exhaustive over the vocabulary; see `UIDocumentService.applyLiveOp` for why a
                // missing applier would be a silent no-op rather than an error.
                const unapplied: never = op.op;
                throw new RendererError(`No applier for live blueprint operation: ${String(unapplied)}`);
            }
        }
    }

    /**
     * Run derived blueprint work with the sink standing aside, and answer what it wrote.
     *
     * **What this exists for is the one seam between the two interface documents.** Adding a widget
     * to a Surface writes `uidoc.json` and then reconciles a private blueprint for it in
     * `uigraphs.json` (`UIBlueprintLifecycleCoordinator`), in the same synchronous step. That second
     * write is DERIVED - every machine computes the same records from the same interface effect,
     * which is why the blueprint ids it mints are derived from the owner key rather than freshly
     * minted (see `LocalBlueprintService.ensureWidgetMain`). So it must not become an operation of
     * its own: on the host that would be a second message per gesture and a second press of undo, and
     * on a guest it would be an intent for work nobody asked for.
     *
     * ⚠ **Derived does not mean unchecked.** What comes back is handed to the effect's digests, so a
     * machine that reconciled differently is caught by the message that caused it rather than by
     * some later one - the rule every piece of derived work in this design follows.
     */
    public holdDerived(run: () => void): LiveUIGraphParts | null {
        if (!this.opSink) {
            run();
            return null;
        }
        const before = JSON.parse(JSON.stringify(this.getDocument())) as UIGraphDocument;
        const revision = this.revision;
        this.derivedDepth += 1;
        try {
            run();
        } finally {
            this.derivedDepth -= 1;
        }
        if (this.revision === revision) {
            // Nothing wrote, which is the ordinary case: the reconciliation is a no-op whenever the
            // owner records already match. Skipping the comparison here is what keeps the cost of
            // nudging one element off the whole blueprint document.
            return null;
        }
        return diffUIGraphParts(before, this.getDocument());
    }

    private mutateDocument(mutator: (document: UIGraphDocument) => void, options: { live?: boolean } = {}): void {
        if (this.opSink && !options.live && this.derivedDepth === 0) {
            // Run the gesture against a copy and state what it did, rather than doing it. See
            // {@link UIGraphOpSink}.
            const current = this.sinkBase();
            const draft = JSON.parse(JSON.stringify(current)) as UIGraphDocument;
            mutator(draft);
            const parts = diffUIGraphParts(current, draft);
            if (parts === null) {
                // A mutation that changed nothing must not become a message. This document gets a
                // great many of them: the three `ensure*` helpers run after every interface edit and
                // are almost always no-ops.
                return;
            }
            // Which blueprints were already here, for the interface delta's reason: a graph edit
            // landing on a blueprint somebody deleted would put the whole blueprint back rather
            // than the one node.
            const updates = uiGraphPartsUpdates(current, parts);
            if (this.opSink.handle({ op: "write-ui-graphs", parts, ...(updates.length === 0 ? {} : { updates }) })) {
                this.inFlight.push({ parts: JSON.parse(JSON.stringify(parts)) as LiveUIGraphParts, at: Date.now() });
                this.sinkWriteCollector?.push(parts);
                return;
            }
        }
        const document = this.getDocument();
        mutator(document);
        this.revision += 1;
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("graphsChanged", document);
    }

    /**
     * The document a gesture is measured against while a team server owns it: the server's copy as
     * it last came back, with every write still on its way laid over it.
     *
     * ⚠ Measured against the server's copy alone, a second write made before the first one's effect
     * comes back - the second half of one gesture (a layer template makes its graph, then fills it),
     * or the next gesture - would be built on a document without the first: it finds no graph to
     * fill, or states the graph's whole wire list without the wire the first one added, and the
     * server keeps only what came last.
     */
    private sinkBase(): UIGraphDocument {
        const current = this.getDocument();
        const now = Date.now();
        this.inFlight = this.inFlight.filter(entry => now - entry.at < IN_FLIGHT_MS);
        if (this.inFlight.length === 0) {
            return current;
        }
        const base = this.withWrites(current, this.inFlight.map(entry => entry.parts));
        if (base === null || diffUIGraphParts(current, base) === null) {
            // Every write is already in (or no longer applies to) the server's copy.
            this.inFlight = [];
            return current;
        }
        return base;
    }

    /** `document` with `writes` applied, as a copy; null when one no longer applies to it. */
    private withWrites(document: UIGraphDocument, writes: readonly LiveUIGraphParts[]): UIGraphDocument | null {
        const copy = JSON.parse(JSON.stringify(document)) as UIGraphDocument;
        try {
            for (const parts of writes) {
                applyUIGraphParts(copy, JSON.parse(JSON.stringify(parts)) as LiveUIGraphParts);
            }
        } catch {
            return null;
        }
        return copy;
    }

    /**
     * Run `action` and answer the writes it handed a team server, in order - empty when nobody owns
     * the blueprints and every edit landed here. What an agent waits on before it answers (see
     * {@link sinkWritesLanded}): until the server's effects come back the document has not moved.
     */
    public collectSinkWrites<T>(action: () => T): { result: T; sent: LiveUIGraphParts[] } {
        const outer = this.sinkWriteCollector;
        const sent: LiveUIGraphParts[] = [];
        this.sinkWriteCollector = sent;
        try {
            return { result: action(), sent };
        } finally {
            this.sinkWriteCollector = outer;
            outer?.push(...sent);
        }
    }

    /** Whether the document already holds every record `sent` wrote - their effects have come back. */
    public sinkWritesLanded(sent: readonly LiveUIGraphParts[]): boolean {
        const current = this.getDocument();
        const expected = this.withWrites(current, sent);
        return expected !== null && diffUIGraphParts(current, expected) === null;
    }

    private scheduleAutoSave(): void {
        this.autoSaver.schedule();
    }

    private setDirty(value: boolean): void {
        if (this.dirty === value) {
            return;
        }
        this.dirty = value;
        this.events.emit("dirtyChanged", value);
    }

    private migrateIfNeeded(document: UIGraphDocument): UIGraphDocument {
        if (document.schemaVersion > UI_GRAPH_DOCUMENT_SCHEMA_VERSION) {
            throw this.tooNew("uiGraphs", document.schemaVersion, UI_GRAPH_DOCUMENT_SCHEMA_VERSION);
        }
        // The blueprint document is a field of this file with a version of its own, and the migration
        // below refuses one past its band with a sentence that names the oldest version it reads -
        // which, for a project a newer Studio has already saved, tells the author the file is too old.
        const blueprintVersion = readDocumentSchemaVersion(document.blueprintDocument);
        if (blueprintVersion !== undefined && blueprintVersion > BLUEPRINT_DOCUMENT_SCHEMA_VERSION) {
            throw this.tooNew("blueprints", blueprintVersion, BLUEPRINT_DOCUMENT_SCHEMA_VERSION);
        }
        if (document.schemaVersion !== UI_GRAPH_DOCUMENT_SCHEMA_VERSION) {
            throw new RendererError(
                `uigraphs.json must use schema version ${UI_GRAPH_DOCUMENT_SCHEMA_VERSION} (Blueprint M2). Found ${String(document.schemaVersion)}.`,
            );
        }
        if (!document.blueprintDocument) {
            throw new RendererError("uigraphs.json is missing blueprintDocument (Blueprint M2 required).");
        }
        const uuidService = this.getContext().services.get<UuidService>(Services.Uuid);
        const migrated = migrateBlueprintDocumentToLatest(document.blueprintDocument);
        const repaired = repairGlobalMainIfMissing(migrated, () => uuidService.generate());
        // Written by a paste before a slot gave up the blueprint it was pointed away from; kept
        // until the document is next saved, and harmless to drop again on every load until then.
        dropDisplacedEmptyBlueprints(repaired);
        try {
            assertValidBlueprintDocument(repaired);
        } catch (e) {
            const msg = e instanceof BlueprintDocumentValidationError ? e.message : String(e);
            throw new RendererError(`Invalid blueprintDocument: ${msg}`);
        }
        return {
            ...document,
            blueprintDocument: repaired,
        };
    }

    /** The one wording every reader of a project file from a newer Studio uses, with both versions. */
    private tooNew(kind: ProjectDocumentKind, version: number, supported: number): RendererError {
        const refusal = new ProjectDocumentTooNewError(
            kind,
            ProjectNameConvention.EditorUIGraphs.join("/"),
            version,
            supported,
        );
        return new RendererError(describeProjectDocumentTooNew(refusal, i18nStore.getLocale()), { cause: refusal });
    }

    private createEmptyDocument(): UIGraphDocument {
        const now = new Date().toISOString();
        const uuidService = this.getContext().services.get<UuidService>(Services.Uuid);
        return {
            schemaVersion: UI_GRAPH_DOCUMENT_SCHEMA_VERSION,
            blueprintDocument: createInitialBlueprintDocument(() => uuidService.generate()),
            meta: {
                createdAt: now,
                updatedAt: now,
            },
        };
    }

    private getDocumentPath(): string {
        return this.getContext().project.resolve(ProjectNameConvention.EditorUIGraphs);
    }

    private async ensureGraphDir(): Promise<void> {
        const fs = this.getContext().services.get<FileSystemService>(Services.FileSystem);
        const dir = this.getContext().project.resolve(ProjectNameConvention.EditorUI);
        const exists = await fs.isDirExists(dir);
        if (!exists.ok) {
            throw new RendererError(exists.error?.message || "Failed to access UI graph directory");
        }
        if (!exists.data) {
            const created = await fs.createDir(dir);
            if (!created.ok) {
                throw new RendererError(created.error?.message || "Failed to create UI graph directory");
            }
        }
    }
}
