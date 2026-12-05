import { applyVariableOpToDocument } from "@shared/authority/project";
import { encodeCanonicalJson } from "@shared/documents/canonicalJson";
import { loadDocument, saveDocument, type DocumentStorage } from "@shared/documents/documentIo";
import { variableRegistrySpec } from "@shared/documents/specs";
import type { DocumentCorruptError } from "@shared/documents/types";
import type { LiveVariableOp } from "@shared/live/ops";
import { RendererError } from "@shared/utils/error";
import type { StoryLiteralValue, StoryVariableValueType } from "@shared/types/story/document";
import {
    type VariableRegistry,
    type VariableRegistryEntry,
    type VariableRegistryScope,
} from "@shared/types/variables/registry";
import {
    createEmptyVariableRegistry,
    listRegistryEntries,
    nextUnusedVariableName,
    normalizePersistentValueType,
} from "@shared/variables/variableRegistryModel";
import { translate } from "@/lib/i18n";
import { createProjectDocumentStorage } from "../core/DocumentStorage";
import { storeWrite } from "../autosave/writeReport";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { Service } from "../Service";
import { Services, IVariableRegistryService, WorkspaceContext } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import { registerAutoSaver, reportUnreadableDocument } from "../autosave/SaveStatusService";
import { UuidService } from "../core/UuidService";
import { StoryService } from "../story/StoryService";
import { UIGraphService } from "../ui-editor/UIGraphService";
import { EventEmitter } from "../ui/EventEmitter";

type VariableRegistryServiceEvents = {
    registryChanged: VariableRegistry;
    dirtyChanged: boolean;
};


/**
 * How long an entry stated to a team server stands as the base of the next edit while its effect has
 * not come back. A refused update never lands; this is what stops it being built on for ever.
 */
const VARIABLE_IN_FLIGHT_MS = 10_000;

/** Two entries alike field for field, whatever order their keys were written in. */
function sameEntry(left: VariableRegistryEntry, right: VariableRegistryEntry): boolean {
    return encodeCanonicalJson(left) === encodeCanonicalJson(right);
}

/**
 * Somewhere a registry edit can go instead of into the registry.
 *
 * **The seam a live session hangs the variable registry off, and the reason the variables panel needs
 * no live-session code.** The shape is `StoryOpSink`'s and `LocalizationOpSink`'s, and the bargain is
 * the same: with a sink installed an edit becomes an operation and the document is not touched; the
 * row moves when the operation comes back as somebody's effect and {@link
 * VariableRegistryService.applyLiveOp} applies it. Nothing is applied optimistically, so nothing ever
 * has to be taken back.
 *
 * ⚠ **What it is handed is the entry as it WOULD have been written, never the field that changed.**
 * A patch states an intention and every receiving machine would have to resolve it against its own
 * copy - and the panel's own retype gesture rewrites the value type and the default together, so a
 * field-level statement would carry half of one act.
 */
export type VariableOpSink = {
    /**
     * Take one operation, or decline it.
     *
     * True means the sink has it and the registry must not be touched. False means this edit is not
     * the sink's business and the caller carries on as usual.
     */
    handle(op: LiveVariableOp): boolean;
    /**
     * Whether a deletion can travel in this session.
     *
     * **Not the same question as `handle`, and it has to be asked before anything is written.**
     * Removing a variable also clears the params of every `Get`/`Set` node that named it, which is a
     * write to `editor/ui/uigraphs.json`. A session that carries the blueprint document derives that
     * sweep on every machine from the one effect; a session that does not carry it would leave the
     * entry gone here and the nodes gone here and neither anywhere else. So the sink answers, and
     * the panel's control follows the answer.
     */
    canDelete(): boolean;
};

/**
 * Everything about a registry except when it was last written, as one comparable string.
 *
 * The document's own canonical encoder compares all content in canonical key order.
 *
 * `meta` is dropped by rest, not by naming the fields to keep, so a field added to the registry later
 * is compared without anybody remembering to add it here. The one thing that must NOT be compared is
 * the timestamp this exists to decide about.
 */
function contentKey(registry: VariableRegistry): string {
    const { meta: _meta, ...content } = registry;
    return encodeCanonicalJson(content);
}

/**
 * Project-level variable registry (M-VAR). Owns `editor/variables.json`: the project-scoped variable
 * definitions - `saved` and `persistent` - authored from the variables panel. Mirrors
 * {@link UIGraphService} (single project JSON, migrate-on-load, revision + debounced autosave,
 * change events).
 *
 * The service is scope-agnostic wherever it can be: an entry's scope is set once, at creation, and
 * everything after that (rename, retype, default, description, delete) treats the two alike. Only
 * {@link createEntry} and the scoped listings need to know.
 *
 * Undo for these mutations rides the blueprint history channel: {@link LocalBlueprintService} captures
 * a registry snapshot alongside the blueprint document, so a persistent-variable edit is a single
 * Ctrl+Z in the blueprint editor. This service therefore exposes {@link replaceRegistry} for history
 * restore in addition to the CRUD helpers.
 */
export class VariableRegistryService extends Service<VariableRegistryService> implements IVariableRegistryService {
    private registry: VariableRegistry | null = null;
    /**
     * Set when `editor/variables.json` is on disk but could not be parsed, and never cleared until a
     * load succeeds. Everything else about this service carries on - a project with one broken
     * document still has to open - but {@link save} refuses outright while it is set, which is the
     * whole point: the in-memory registry is empty, and writing an empty registry over a file we
     * could not read would turn "unreadable" into "gone".
     */
    private unreadable: DocumentCorruptError | null = null;
    private readonly events = new EventEmitter<VariableRegistryServiceEvents>();
    /**
     * {@link contentKey} of what is on disk, or null when nothing has been read or written yet.
     *
     * A string rather than the registry itself because {@link applyRegistryMutation} mutates the
     * live object in place: a kept reference would compare equal to every later state of it.
     */
    private savedContentKey: string | null = null;
    /** Where registry edits go instead of into the registry, when something else owns them. */
    private opSink: VariableOpSink | null = null;
    /**
     * Entries handed to the sink whose effects have not come back yet, by id, as they were stated.
     * See {@link entryToEdit}.
     */
    private readonly inFlight = new Map<string, { entry: VariableRegistryEntry; at: number }>();
    private dirty = false;
    private revision = 0;
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.writeRegistry(this.getRegistry()),
        onError: err => console.warn("[VariableRegistryService] auto-save failed", err),
    });

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        const uuidService = ctx.services.get<UuidService>(Services.Uuid);
        const uiGraphService = ctx.services.get<UIGraphService>(Services.UIGraph);
        await depend([filesystemService, projectService, uuidService, uiGraphService]);
        await registerAutoSaver(ctx, depend, "variables", "workspace.shell.save.stores.variables", this.autoSaver);

        await this.load();
    }

    public async load(): Promise<VariableRegistry> {
        const result = await loadDocument(variableRegistrySpec, this.storage(), variableRegistrySpec.pathFor());
        // Cleared before the branch, not inside it. These services are singletons that re-init on a
        // project switch, and a latch left set by the previous project would make the next one's
        // first save refuse - i.e. one broken project would follow the author into every other.
        this.unreadable = null;
        // Same reasoning, and the failure it prevents is worse: two projects whose registries are
        // both empty have the same content key, so a stale one would make the seeding write below
        // decide it had nothing to do and leave the new project with no `editor/variables.json` at
        // all.
        this.savedContentKey = null;

        if (result.status === "missing") {
            // Created on first open rather than lazily, so `editor/variables.json` exists from the
            // start and a project's first variable is an edit to a file rather than a new one.
            await this.save(createEmptyVariableRegistry(new Date().toISOString()));
            return this.getRegistry();
        }

        if (result.status === "corrupt") {
            // Reported and then survived, not thrown: this runs inside `init`, and throwing here is
            // how one unreadable document used to stop the whole project from opening.
            this.unreadable = result.error;
            this.registry = createEmptyVariableRegistry();
            reportUnreadableDocument(this.getContext(), result);
        } else {
            this.registry = result.document;
            // What is on disk right now, so that a save which would reproduce it writes nothing. Set
            // only here: after a corrupt read the in-memory registry is empty and stands for nothing
            // on disk, and `save` refuses outright while `unreadable` is set anyway.
            this.savedContentKey = contentKey(this.registry);
        }

        this.revision = 0;
        this.setDirty(false);
        this.events.emit("registryChanged", this.registry);
        return this.registry;
    }

    /**
     * Save the current registry through the automatic writer's queue. A supplied replacement is
     * written after pending work. A content-identical save keeps the timestamp and file unchanged,
     * so separate workspaces do not create conflicts over a clock update.
     */
    public async save(registry: VariableRegistry): Promise<void> {
        this.assertReadableForSave();
        if (registry !== this.registry) {
            await this.autoSaver.flush();
            await this.writeRegistry(registry);
            return;
        }
        this.autoSaver.schedule();
        await this.autoSaver.flush();
    }

    private async writeRegistry(registry: VariableRegistry): Promise<void> {
        this.assertReadableForSave();
        const current = this.registry;
        const revision = this.revision;
        const key = contentKey(registry);
        if (key === this.savedContentKey) {
            // Nothing to write. The bookkeeping still runs: the caller asked for a save and is
            // entitled to be clean afterwards, and a dirty flag left standing here would have the
            // shell reporting unsaved work that does not exist.
            this.registry = registry;
            this.setDirty(false);
            this.events.emit("registryChanged", this.registry);
            return;
        }

        const updated: VariableRegistry = {
            ...registry,
            meta: {
                ...registry.meta,
                updatedAt: new Date().toISOString(),
            },
        };
        await saveDocument(variableRegistrySpec, this.storage(), variableRegistrySpec.pathFor(), updated);
        this.savedContentKey = key;
        if (this.registry === current && this.revision === revision) {
            this.registry = updated;
            this.setDirty(false);
            this.events.emit("registryChanged", this.registry);
        }
    }

    private assertReadableForSave(): void {
        if (this.unreadable) {
            throw new RendererError(
                `Refusing to write ${this.unreadable.path}: it is on disk but could not be read `
                + `(${this.unreadable.reason}), so anything written now would replace it with an empty registry.`,
            );
        }
    }

    public getRegistry(): VariableRegistry {
        if (!this.registry) {
            throw new RendererError("Variable registry not initialized");
        }
        return this.registry;
    }

    /** Every entry, both scopes, name-sorted. Scope-aware callers want {@link listEntriesInScope}. */
    public listEntries(): VariableRegistryEntry[] {
        return listRegistryEntries(this.getRegistry());
    }

    public listEntriesInScope(scope: VariableRegistryScope): VariableRegistryEntry[] {
        return listRegistryEntries(this.getRegistry(), scope);
    }

    public getEntry(id: string): VariableRegistryEntry | undefined {
        return this.getRegistry().entries[id];
    }

    /** Write out anything the auto-save timer still owes, and wait for it. */
    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    public onRegistryChanged(handler: (registry: VariableRegistry) => void): () => void {
        return this.events.on("registryChanged", handler);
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

    /** The single mutation entry - mutate in place, bump revision, mark dirty, schedule autosave, emit. */
    public applyRegistryMutation(mutator: (registry: VariableRegistry) => void): void {
        const registry = this.getRegistry();
        mutator(registry);
        this.revision += 1;
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("registryChanged", registry);
    }

    /**
     * `scope` is required and has no default. The two scopes are backed by different stores, so a
     * default would silently decide where an author's variable lives - and the wrong answer is only
     * discovered when a save file does or does not carry it. Every caller states which it wants.
     */
    public createEntry(
        scope: VariableRegistryScope,
        input?: {
            name?: string;
            valueType?: string;
            defaultValue?: StoryLiteralValue;
            description?: string;
        },
    ): VariableRegistryEntry {
        const uuidService = this.getContext().services.get<UuidService>(Services.Uuid);
        const id = uuidService.generate();
        const entry: VariableRegistryEntry = {
            id,
            storageKey: id,
            // Unnamed, it takes the plain word for a variable, numbered past the ones already taken in
            // either scope: names are shared by both, and the panel section says which scope it is in.
            name: input?.name?.trim()
                || nextUnusedVariableName(
                    translate("storyVars.row.defaultName"),
                    Object.values(this.getRegistry().entries).map(entry => entry.name),
                ),
            scope,
            valueType: normalizePersistentValueType(input?.valueType),
            // Conditional, not `defaultValue: input?.defaultValue`. A variable created without a
            // default is the ordinary case, and the assigning form puts an explicit `undefined` in
            // the record - which `JSON.stringify` dropped in silence and the canonical encoder
            // refuses by name, making every default-less variable an unsaveable registry.
            ...(input?.defaultValue !== undefined ? { defaultValue: input.defaultValue } : {}),
            ...(input?.description?.trim() ? { description: input.description.trim() } : {}),
        };
        if (this.opSink?.handle({ op: "create-variable", entry })) {
            this.noteInFlight(entry);
            // ⚠ The entry is returned but is NOT in the registry: it arrives when the effect does.
            // A caller that goes on to edit what it was handed - `createEntry(...)` then a setter -
            // would be writing to an object nobody holds, exactly as creating a character inside a
            // session is. Every caller here states the whole entry up front for that reason.
            return entry;
        }
        this.applyRegistryMutation(registry => {
            registry.entries[entry.id] = entry;
        });
        return entry;
    }

    /**
     * Put one entry back exactly as it was - what an undo of its deletion does. Through the server
     * when one owns the registry (`create-variable`), where {@link replaceRegistry} is refused.
     * Nothing when an entry with this id is already there.
     */
    public restoreEntry(entry: VariableRegistryEntry): void {
        if (this.getEntry(entry.id)) {
            return;
        }
        const copy = JSON.parse(JSON.stringify(entry)) as VariableRegistryEntry;
        if (this.opSink?.handle({ op: "create-variable", entry: copy })) {
            this.noteInFlight(copy);
            return;
        }
        this.applyRegistryMutation(registry => {
            registry.entries[copy.id] = copy;
        });
    }

    public renameEntry(id: string, name: string): void {
        const entry = this.entryToEdit(id);
        const next = name.trim();
        // Nothing is stated for a name the registry is about to refuse: an emptied box leaves the
        // entry exactly as it was, and an operation saying so would be an effect for a change nobody
        // made. The fall-through still emits, which is what re-renders the controlled input.
        if (entry && next.length > 0 && this.stated({ ...entry, name: next })) {
            return;
        }
        this.applyRegistryMutation(registry => {
            const target = registry.entries[id];
            if (!target) {
                return;
            }
            target.name = next.length > 0 ? next : target.name;
        });
    }

    /**
     * Retype a variable, and give it the starting value that type calls for.
     *
     * ⚠ **Both fields in ONE call, and that is not a convenience.** Retyping is one gesture in the
     * panel and the two fields hold each other up - a boolean's default is `false`, a number's is 0 -
     * so stating them apart is stating half an act twice. Inside a live session the two halves would
     * be two operations, and the second is built from a document the first has not been allowed to
     * change: it would carry the OLD value type and undo the retype on every machine in the room.
     * Outside one it merely cost the author two presses of undo for one decision.
     *
     * `defaultValue` omitted leaves the default alone, which is what a caller that is only changing
     * the type means.
     */
    public setEntryValueType(
        id: string,
        valueType: StoryVariableValueType,
        defaultValue?: StoryLiteralValue,
    ): void {
        const entry = this.entryToEdit(id);
        if (entry) {
            const next: VariableRegistryEntry = defaultValue === undefined
                ? { ...entry, valueType }
                : { ...entry, valueType, defaultValue };
            if (this.stated(next)) {
                return;
            }
        }
        this.applyRegistryMutation(registry => {
            const target = registry.entries[id];
            if (!target) {
                return;
            }
            target.valueType = valueType;
            if (defaultValue !== undefined) {
                target.defaultValue = defaultValue;
            }
        });
    }

    public setEntryDefault(id: string, defaultValue: StoryLiteralValue | undefined): void {
        const entry = this.entryToEdit(id);
        if (entry) {
            // Built the way the mutation below writes it: clearing removes the key rather than
            // assigning `undefined`, which the canonical encoder refuses by name - and an operation
            // carrying such a property would be an entry no receiving machine could save.
            const { defaultValue: _cleared, ...rest } = entry;
            const next: VariableRegistryEntry = defaultValue === undefined
                ? rest
                : { ...entry, defaultValue };
            if (this.stated(next)) {
                return;
            }
        }
        this.applyRegistryMutation(registry => {
            const target = registry.entries[id];
            if (!target) {
                return;
            }
            // Clearing a default has to remove the key, the way `setEntryDescription` removes a
            // description. Assigning `undefined` leaves a property the canonical encoder rejects,
            // so the variable the author just cleared would be the one that stops the file saving.
            if (defaultValue === undefined) {
                delete target.defaultValue;
                return;
            }
            target.defaultValue = defaultValue;
        });
    }

    public setEntryDescription(id: string, description: string | undefined): void {
        const entry = this.entryToEdit(id);
        if (entry) {
            const trimmed = description?.trim();
            const { description: _cleared, ...rest } = entry;
            const next: VariableRegistryEntry = trimmed ? { ...entry, description: trimmed } : rest;
            if (this.stated(next)) {
                return;
            }
        }
        this.applyRegistryMutation(registry => {
            const target = registry.entries[id];
            if (!target) {
                return;
            }
            const next = description?.trim();
            if (next) {
                target.description = next;
            } else {
                delete target.description;
            }
        });
    }

    /**
     * Whether a variable can be removed right now.
     *
     * **True in a session that carries the blueprint document, and that is the whole of the change
     * from when it was false throughout one.** Removing a variable does not only take the entry:
     * every `Get`/`Set` node that named it has its `savedVariableId` / `persistentVariableId` param
     * cleared, and that is a write to `editor/ui/uigraphs.json`. While a session did not carry that
     * document the gesture had nowhere to go and was refused here - for the reason `AssetsService`
     * refuses an import, since `editor/variables.json` IS writable during a session and a deletion
     * reaching the write boundary would have been allowed and landed on one machine only.
     *
     * The session carries it now, so the sweep is DERIVED: the effect says "this variable is gone",
     * and every machine works out the same nodes from the same registry and the same blueprints.
     * What is still asked is whether THIS session carries them - a window that could not read the
     * two interface documents carries neither, and there the old answer is still the right one.
     */
    public canDeleteEntry(): boolean {
        return this.opSink === null || this.opSink.canDelete();
    }

    /**
     * Whether a shared (Team) document owns this registry's edits.
     *
     * What a caller has to ask before doing anything ALONGSIDE a deletion. The node sweep is derived
     * from the effect, so performing it here as well would be a second write for work the effect
     * already implies - and, on a host, a second message.
     */
    public isShared(): boolean {
        return this.opSink !== null;
    }

    /** Remove one entry. False when nothing can carry the sweep - see {@link canDeleteEntry}. */
    public deleteEntry(id: string): boolean {
        if (!this.canDeleteEntry()) {
            return false;
        }
        if (this.opSink?.handle({ op: "delete-variable", variableId: id }) === true) {
            // Stated rather than written, with every other mutator here: the row leaves the panel
            // when the effect comes back, and the blueprint nodes are swept by the applier that
            // takes it - on this machine and on every other, from the same statement.
            return true;
        }
        this.applyRegistryMutation(registry => {
            delete registry.entries[id];
        });
        return true;
    }

    /**
     * Replace the whole registry (blueprint history restore). Sets + emits without touching history.
     *
     * ⚠ **Refused while a live session owns the registry**, and for the reason undo inside a session
     * is an inverse operation rather than a snapshot: putting a whole registry back would overwrite
     * every entry everybody else has edited since, on this machine alone, with nothing anywhere
     * reporting it. False says the restore did not happen.
     */
    public replaceRegistry(registry: VariableRegistry): boolean {
        if (this.opSink !== null) {
            return false;
        }
        this.registry = registry;
        this.revision += 1;
        this.setDirty(true);
        this.scheduleAutoSave();
        this.events.emit("registryChanged", registry);
        return true;
    }

    /* --------------------------------------------------------------- the live-session seam */

    /** Send registry edits somewhere else, or take them back. Null restores ordinary behaviour. */
    public setOperationSink(sink: VariableOpSink | null): void {
        this.opSink = sink;
        this.inFlight.clear();
    }

    /**
     * Whether this window holds a readable registry.
     *
     * What decides whether a session carries this document at all. False after an unreadable read:
     * the in-memory registry is then an empty stand-in for a file nobody could parse, and applying
     * operations to it would build a registry that has nothing to do with what is on disk - which
     * {@link save} would then refuse to write, leaving this machine's copy of a shared document
     * permanently apart from everybody else's.
     */
    public isReadable(): boolean {
        return this.unreadable === null && this.registry !== null;
    }

    /**
     * Apply one operation to the registry, **without consulting the sink**.
     *
     * The other side of the seam: what a live session calls when an effect arrives and the panel is
     * finally allowed to move.
     *
     * ⚠ An update naming an entry that is not here is a no-op rather than a throw, for the reason
     * the localization applier tolerates a language it does not hold: an applier runs inside reading
     * a message, and one that threw would take the session down over one row. The divergence guard is
     * what catches it instead, on this very effect - a missing entry has a digest of its own.
     */
    public applyLiveOp(op: LiveVariableOp): void {
        // ⚠ **The node-ref sweep of a deleted variable is not here, and its absence is deliberate.**
        // It is a write to the blueprint document, which this service does not own; the caller
        // performs it around this call, or the server derives it from the effect.
        // The same applier the Team server runs over the file it holds (`@shared/authority/project`),
        // so a document both apply one operation to comes out the same.
        this.applyRegistryMutation(registry => {
            applyVariableOpToDocument(registry, structuredClone(op));
        });
    }

    /**
     * Hand one entry to the sink, as it would have been written. True means a session took it.
     *
     * The one place an `update-variable` is stated, so that every mutator states the same thing about
     * the same document and none of them can come to send a patch instead.
     */
    private stated(next: VariableRegistryEntry): boolean {
        if (this.opSink?.handle({ op: "update-variable", variableId: next.id, entry: next }) !== true) {
            return false;
        }
        this.noteInFlight(next);
        return true;
    }

    private noteInFlight(entry: VariableRegistryEntry): void {
        this.inFlight.set(entry.id, { entry: JSON.parse(JSON.stringify(entry)) as VariableRegistryEntry, at: Date.now() });
    }

    /**
     * The entry an edit starts from: the registry's, or - while a team server owns it - the one this
     * window last stated, until its effect comes back.
     *
     * ⚠ Every update states the whole entry. Built from the registry's copy alone, a second edit
     * made before the first one's effect arrives (a rename, a retype and a description in one call)
     * would state the entry without the first edit, and the server would keep only the last. An entry
     * created and not yet back is here too, so it can be edited straight away.
     */
    private entryToEdit(id: string): VariableRegistryEntry | undefined {
        const current = this.getEntry(id);
        return this.inFlightEntry(id, current) ?? current;
    }

    /** What this window last stated about `id`, while that has neither landed nor expired. */
    private inFlightEntry(id: string, current = this.getEntry(id)): VariableRegistryEntry | undefined {
        const held = this.inFlight.get(id);
        if (!held) {
            return undefined;
        }
        if (Date.now() - held.at >= VARIABLE_IN_FLIGHT_MS || (current !== undefined && sameEntry(current, held.entry))) {
            this.inFlight.delete(id);
            return undefined;
        }
        return held.entry;
    }

    /** Whether an entry this window stated has not come back from the server yet. */
    public isEntryInFlight(id: string): boolean {
        return this.inFlightEntry(id) !== undefined;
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

    /** Project document storage with save-status reporting. */
    private storage(): DocumentStorage {
        return createProjectDocumentStorage(this.getContext(), storeWrite("workspace.shell.save.stores.variables", "retried"));
    }
}
