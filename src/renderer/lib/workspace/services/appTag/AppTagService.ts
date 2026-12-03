import { applyAppTagOpToDocument } from "@shared/authority/project";
import { loadDocument, saveDocument, type DocumentStorage } from "@shared/documents/documentIo";
import { appTagsSpec } from "@shared/documents/specs";
import type { DocumentCorruptError } from "@shared/documents/types";
import { RendererError } from "@shared/utils/error";
import {
    APP_TAG_OVERRIDE_KEYS,
    createEmptyAppTagDocument,
    hasAppTag,
    hasAppTagPluginConfig,
    hasAppTagReachableScenes,
    isBuiltinAppTagId,
    listAppTags,
    normalizeAppTagEndingSurfaceId,
    normalizeAppTagPluginConfig,
    normalizeAppTagReachableScenes,
    normalizeProjectAppTags,
    RELEASE_APP_TAG,
    resolveAppTag,
    resolveAppTagEndingSurface,
    resolveAppTagIdentity,
    resolveAppTagPluginConfigValue,
    resolveAppTagAssetAxes,
    resolveAppTagReachableScenes,
    uniqueAppTagName,
    variantStorablePluginConfig,
    type AppTagAssetAxes,
    type AppTagBaseIdentity,
    type AppTagDeclaredScene,
    type AppTagIdentity,
    type AppTagOverrideKey,
    type AppTagPluginConfig,
    type AppTagReachableScenes,
    type AppTagResolvedEndingSurface,
    type AppTagResolvedValue,
    type ProjectAppTag,
    type ProjectAppTagDocument,
} from "@shared/types/appTag";
import type { GameBuildPlatform } from "@shared/types/gameBuild";
import {
    isPlatformScopedBuildConfig,
    isVariantScopedBuildConfig,
    pluginBuildConfigStorageKey,
    type PluginBuildConfigField,
} from "@shared/types/plugins";
import type { TranslationKey } from "@shared/i18n";
import { insertLiveRecordBefore } from "@shared/live/config";
import type { LiveAppTagDefaults, LiveAppTagOp } from "@shared/live/ops";
import { createProjectDocumentStorage } from "../core/DocumentStorage";
import { storeWrite } from "../autosave/writeReport";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { Service } from "../Service";
import { Services, IAppTagService, WorkspaceContext } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import { registerAutoSaver, reportUnreadableDocument } from "../autosave/SaveStatusService";
import { UuidService } from "../core/UuidService";
import { HistoryService } from "../history/HistoryService";
import type { HistoryLabel } from "../history/historyModel";
import { projectHistoryScope } from "../history/historyScopes";
import { EventEmitter } from "../ui/EventEmitter";
import { planRecordRestore, sameRecord } from "@/lib/live/recordRestore";
import { refuseTeamStep } from "../teamDocs/teamStepRefusal";
import { InFlightRecords } from "@/lib/live/inFlightRecords";

type AppTagServiceEvents = {
    tagsChanged: ProjectAppTag[];
    dirtyChanged: boolean;
};

/** The one key the project's own record is held under while it is on its way to a team server. */
const DEFAULTS_KEY = "project";

/**
 * Somewhere a variant edit can go instead of into the document.
 *
 * The seam a live session hangs this table off; see `DlcOpSink`, which is the same bargain one
 * document along. With a sink installed an edit becomes an operation and the document is not
 * touched; the panel changes when the operation comes back as somebody's effect and
 * {@link AppTagService.applyLiveOp} applies it.
 *
 * ⚠ **Offered by each mutator rather than by the one write path they share.** `applyDocumentMutation`
 * takes a whole-document closure and can state nothing finer than "the document is now this", which
 * is the last-writer-wins this design refuses - and this table's rows are edited through
 * blur-committed text fields, so the loser of that race would lose a name they had half typed.
 */
export type AppTagOpSink = {
    /**
     * Take one operation, or decline it. True means the document must not be touched at all; false
     * is the ordinary answer outside a session.
     */
    handle(op: LiveAppTagOp): boolean;
};

/**
 * What the Edit menu and the undo tooltip call one of these steps.
 *
 * Four rather than one per mutator: the three an author performs deliberately and would look for by
 * name, and one for every field edit. "Undo edit build variants" is vague about which field, and
 * that is the honest reading of an undo unit that is the whole document.
 */
const APP_TAG_EDIT_LABEL: HistoryLabel = { key: "project.appTags.history.edit" as TranslationKey };

function appTagLabel(key: string, name: string): HistoryLabel {
    return { key: `project.appTags.history.${key}` as TranslationKey, params: { name } };
}

/**
 * The project's build variants. Owns `editor/app-tags.json`.
 *
 * Mirrors `AudioTrackService` - single project JSON, migrate on load, revision + debounced autosave,
 * change events - because a tag is the same class of thing: a small project-level table that several
 * editors reference and version control has to see.
 *
 * Two rules distinguish it from its neighbours, and both come from the model:
 *
 * - **The release tag is never stored.** It is prepended on every read, so {@link listTags} answers
 *   at least one tag in every project, including one whose document is missing or unreadable, and
 *   {@link resolveTag} never returns nothing. Nothing here can create, rename or delete it.
 * - **Absence is the document.** A project that has never had a second variant has no file, and
 *   {@link load} does not write one - the surface would otherwise report a change in every project
 *   the author merely opened. The file appears when the first tag does.
 *
 * **Every mutation is one undo step on the project stack.** A variant is not "in" a document the
 * author has open, which is exactly what `HistoryScopeKind.Project` is for - the same stack that
 * holds creating and deleting characters, assets and scenes. Before this, deleting a variant was
 * guarded by its confirmation and by nothing else, so an author who confirmed too fast had lost the
 * overrides for good; the confirmation stays, because it still says what the deletion strands.
 *
 * The undo unit is the whole document, not the field that changed. It is a small table, and the
 * alternative - an inverse per mutator - is fourteen inverses that each have to stay correct as the
 * record grows a key.
 */
export class AppTagService extends Service<AppTagService> implements IAppTagService {
    private document: ProjectAppTagDocument | null = null;
    /**
     * Set when `editor/app-tags.json` is on disk but could not be parsed, and never cleared until a
     * load succeeds. Everything else carries on - a project with one broken document still has to
     * open - but {@link save} refuses while it is set: the in-memory list is empty, and writing that
     * over the file would turn "unreadable" into "the author's variants are gone".
     */
    private unreadable: DocumentCorruptError | null = null;
    private readonly events = new EventEmitter<AppTagServiceEvents>();
    private dirty = false;
    private revision = 0;
    /** Where variant edits go instead of into the document, when something else owns them. */
    private opSink: AppTagOpSink | null = null;
    /**
     * Variants, and the project's own record (under one key), stated to a team server and not back
     * yet. Every edit states the whole record, so one built from the server's copy alone would put
     * back an earlier edit still on its way. See `@/lib/live/inFlightRecords`.
     */
    private readonly tagsInFlight = new InFlightRecords<ProjectAppTag>();
    private readonly defaultsInFlight = new InFlightRecords<LiveAppTagDefaults>();
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.save(this.getDocument()),
        onError: err => console.warn("[AppTagService] auto-save failed", err),
    });

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        const uuidService = ctx.services.get<UuidService>(Services.Uuid);
        await depend([filesystemService, projectService, uuidService]);
        await registerAutoSaver(ctx, depend, "appTags", "workspace.shell.save.stores.appTags", this.autoSaver);

        await this.load();
    }

    public async load(): Promise<ProjectAppTag[]> {
        const result = await loadDocument(appTagsSpec, this.storage(), appTagsSpec.pathFor());
        // Cleared before the branch, not inside it: these services are singletons that re-init on a
        // project switch, and a latch left set by the previous project would make the next one's
        // first save refuse - one broken project following the author into every other.
        this.unreadable = null;

        if (result.status === "corrupt") {
            // Reported and survived, not thrown: this runs inside `init`, and throwing here is how
            // one unreadable document stops the whole project from opening.
            this.unreadable = result.error;
            this.document = createEmptyAppTagDocument();
            reportUnreadableDocument(this.getContext(), result);
        } else if (result.status === "missing") {
            // Held in memory and not written. Opening a project must not be a change to it, and a
            // project with only the release tag has nothing to record - the release tag is not
            // stored, so the file would be an empty list saying what absence already says.
            this.document = createEmptyAppTagDocument();
        } else {
            this.document = result.document;
        }

        this.revision = 0;
        this.setDirty(false);
        this.events.emit("tagsChanged", this.listTags());
        return this.listTags();
    }

    public async save(document: ProjectAppTagDocument): Promise<void> {
        if (this.unreadable) {
            throw new RendererError(
                `Refusing to write ${this.unreadable.path}: it is on disk but could not be read `
                + `(${this.unreadable.reason}), so anything written now would replace it with an empty list.`,
            );
        }
        // This write supersedes whatever the timer was going to do.
        this.autoSaver.cancel();
        const {
            pluginConfig: rawPluginConfig,
            reachableScenes: rawReachableScenes,
            endingSurfaceId: rawEndingSurfaceId,
            ...rest
        } = document;
        const pluginConfig = normalizeAppTagPluginConfig(rawPluginConfig);
        const reachableScenes = normalizeAppTagReachableScenes(rawReachableScenes);
        const endingSurfaceId = normalizeAppTagEndingSurfaceId(rawEndingSurfaceId);
        const updated: ProjectAppTagDocument = {
            ...rest,
            tags: normalizeProjectAppTags(document.tags),
            // Spread onto a document the key was destructured out of, so a record emptied by the
            // author's last clear leaves the file rather than sitting there as `{}`.
            ...(hasAppTagPluginConfig(pluginConfig) ? { pluginConfig } : {}),
            ...(hasAppTagReachableScenes(reachableScenes) ? { reachableScenes } : {}),
            ...(endingSurfaceId ? { endingSurfaceId } : {}),
            meta: {
                ...document.meta,
                updatedAt: new Date().toISOString(),
            },
        };
        await saveDocument(appTagsSpec, this.storage(), appTagsSpec.pathFor(), updated);
        this.document = updated;
        this.setDirty(false);
        this.events.emit("tagsChanged", this.listTags());
    }

    public getDocument(): ProjectAppTagDocument {
        if (!this.document) {
            throw new RendererError("App tags not initialized");
        }
        return this.document;
    }

    /** Every tag, release first. The array is a copy; edit through the mutators. */
    public listTags(): ProjectAppTag[] {
        return listAppTags(this.getDocument().tags);
    }

    /** Author-created tags only - what the document holds. */
    public listAuthoredTags(): ProjectAppTag[] {
        return [...this.getDocument().tags];
    }

    public getTag(id: string): ProjectAppTag | undefined {
        return this.listTags().find(tag => tag.id === id);
    }

    /** Whether the project has a tag under this id. The one fact every gate reads. */
    public hasTag(id: string | null | undefined): boolean {
        return hasAppTag(this.getDocument().tags, id);
    }

    /** The one resolution entry the rest of Studio should use; always answers. */
    public resolveTag(id: string | null | undefined): ProjectAppTag {
        return resolveAppTag(this.getDocument().tags, id);
    }

    /**
     * What a build under `id` is called, installed as and versioned at, and which of those the tag
     * states itself.
     *
     * `base` is the project's own identity, which lives in the `.nlproj` and is read by
     * `ProjectService` - passed in rather than fetched here so this stays a pure fold of the two, and
     * so a caller showing an unsaved edit can fold against what it is showing.
     */
    public resolveIdentity(id: string | null | undefined, base: AppTagBaseIdentity): AppTagIdentity {
        return resolveAppTagIdentity(this.resolveTag(id), base);
    }

    /** Write out anything the auto-save timer still owes, and wait for it. */
    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    public onTagsChanged(handler: (tags: ProjectAppTag[]) => void): () => void {
        return this.events.on("tagsChanged", handler);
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

    /** The single mutation entry - mutate the list, re-normalize, bump, mark dirty, autosave, emit. */
    public applyTagMutation(
        mutator: (tags: ProjectAppTag[]) => ProjectAppTag[],
        label: HistoryLabel = APP_TAG_EDIT_LABEL,
    ): void {
        // Re-normalized on every mutation rather than only on load, so nothing a caller does can put
        // a duplicate id, a stored release tag or a blank override into memory.
        this.applyDocumentMutation(document => {
            document.tags = mutator([...document.tags]);
        }, label);
    }

    /**
     * The one write path. Mutate the document, re-normalize both halves of it, then commit.
     *
     * Re-normalized on every mutation rather than only on load, so nothing a caller does can put a
     * duplicate id, a stored release tag, a blank override or a blank plugin value into memory.
     *
     * The snapshot pair is taken here, around the normalization, so what an undo restores is a
     * document that has already been through it - never a caller's half-built one.
     */
    private applyDocumentMutation(
        mutate: (document: ProjectAppTagDocument) => void,
        label: HistoryLabel = APP_TAG_EDIT_LABEL,
    ): void {
        const document = this.getDocument();
        const before = structuredClone(document);
        mutate(document);
        this.normalizeDocument(document);
        this.commitMutation();
        this.recordUndoStep(before, structuredClone(document), label);
    }

    /**
     * Put the document into the shape every reader expects, in place.
     *
     * Held apart from {@link applyDocumentMutation} because a live effect goes through the same
     * normalization and none of the rest: it must not record an undo step for somebody else's edit,
     * and it must not take a snapshot pair around one. Two spellings of this would be two shapes on
     * disk, and the digest would report them as a disagreement nobody could act on.
     */
    private normalizeDocument(document: ProjectAppTagDocument): void {
        document.tags = normalizeProjectAppTags(document.tags);
        const pluginConfig = normalizeAppTagPluginConfig(document.pluginConfig);
        if (hasAppTagPluginConfig(pluginConfig)) {
            document.pluginConfig = pluginConfig;
        } else {
            // Deleted rather than left as `{}`, so clearing the last value returns the document to
            // what it was before any plugin asked for anything.
            delete document.pluginConfig;
        }
        const reachableScenes = normalizeAppTagReachableScenes(document.reachableScenes);
        if (hasAppTagReachableScenes(reachableScenes)) {
            document.reachableScenes = reachableScenes;
        } else {
            delete document.reachableScenes;
        }
        const endingSurfaceId = normalizeAppTagEndingSurfaceId(document.endingSurfaceId);
        if (endingSurfaceId) {
            document.endingSurfaceId = endingSurfaceId;
        } else {
            // Deleted rather than left blank, for the reason the list above is deleted when empty:
            // on the project's own record "picks none" and "the key is absent" are one fact.
            delete document.endingSurfaceId;
        }
    }

    /**
     * One undo step for one mutation.
     *
     * Restoring goes through {@link commitMutation} rather than through the mutators, so an undo
     * cannot be re-normalized into something other than what the author had: the snapshot already
     * is normalized. `HistoryService` suppresses recording while an undo runs, so the restore does
     * not push an entry of its own.
     */
    private recordUndoStep(
        before: ProjectAppTagDocument,
        after: ProjectAppTagDocument,
        label: HistoryLabel,
    ): void {
        const restore = (snapshot: ProjectAppTagDocument, expected: ProjectAppTagDocument, direction: "undo" | "redo") => {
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
    private restoreThroughSink(from: ProjectAppTagDocument, to: ProjectAppTagDocument, direction: "undo" | "redo"): void {
        const current = this.getDocument();
        const plan = planRecordRestore(from.tags, to.tags, current.tags);
        const defaults = (document: ProjectAppTagDocument): LiveAppTagDefaults => ({
            pluginConfig: document.pluginConfig,
            assetAxes: document.assetAxes,
            reachableScenes: document.reachableScenes,
            endingSurfaceId: document.endingSurfaceId,
        });
        const defaultsChanged = !sameRecord(defaults(from), defaults(to));
        if (plan.conflict || (defaultsChanged && !sameRecord(defaults(current), defaults(from)))) {
            refuseTeamStep(this.getContext(), direction, "changed");
        }
        for (const tagId of plan.deletes) {
            this.offer({ op: "delete-app-tag", tagId });
        }
        for (const { record, beforeId } of plan.creates) {
            this.offer({ op: "create-app-tag", tag: structuredClone(record), ...(beforeId === null ? {} : { beforeId }) });
        }
        for (const tag of plan.updates) {
            this.offer({ op: "update-app-tag", tagId: tag.id, tag: structuredClone(tag) });
        }
        if (defaultsChanged) {
            this.offer({ op: "set-app-tag-defaults", defaults: structuredClone(defaults(to)) });
        }
    }

    /**
     * Everything a mutation owes regardless of which half of the document it touched.
     *
     * The project's own plugin values live at the document root rather than on a tag, so they cannot
     * go through {@link applyTagMutation} - but they are the same document, the same autosave and
     * the same event, and splitting the bookkeeping is how one of the two ends up not marking the
     * project dirty.
     */
    private commitMutation(): void {
        this.revision += 1;
        this.setDirty(true);
        this.autoSaver.schedule();
        this.events.emit("tagsChanged", this.listTags());
    }

    /**
     * A new variant, appended after the existing ones so it lands where the author is looking.
     *
     * It starts with no overrides, which is the whole of "inherits from release": a tag the author
     * has just made is the release build under another name until they say otherwise.
     */
    public createTag(input?: { name?: string }): ProjectAppTag {
        const uuidService = this.getContext().services.get<UuidService>(Services.Uuid);
        const tag: ProjectAppTag = {
            id: uuidService.generate(),
            // Uniquified rather than taken as given. Every caller has a sensible default name to
            // offer ("New Variant"), and offering the same one twice is what a second press of Add
            // does - so pressing it twice must produce two names, not two rows nothing can tell
            // apart.
            name: uniqueAppTagName(this.takenNames(null), input?.name ?? ""),
            overrides: {},
        };
        if (this.offer({ op: "create-app-tag", tag })) {
            this.tagsInFlight.note(tag.id, tag, { created: true });
            // ⚠ Inside a session the record handed back is NOT in the list yet - it is what this
            // window has asked for, and it lands when the effect comes back. The panel only reads its
            // id, to open the row it just asked for.
            return tag;
        }
        this.applyTagMutation(tags => [...tags, tag], appTagLabel("add", tag.name));
        return this.getTag(tag.id) ?? tag;
    }

    /**
     * Every name a new or renamed tag must differ from: the other stored tags, and the release
     * tag's own name, which is what every surface shows for it in every language.
     */
    private takenNames(excludeId: string | null): string[] {
        return [
            RELEASE_APP_TAG.name,
            ...this.getDocument().tags.filter(tag => tag.id !== excludeId).map(tag => tag.name),
        ];
    }

    /**
     * Rename. Blank is refused rather than stored, because the normalizer would fall it back to the
     * id and put a generated string on the surface as if the author had typed it.
     *
     * A name already in use is numbered rather than refused, for the reason {@link createTag} gives:
     * a refused rename leaves the field holding a name the project does not have, while a numbered
     * one is on screen and can be edited again. So the caller reads the stored name back rather than
     * assuming it got what it asked for.
     *
     * Stored references hold the id, so nothing has to be rewritten: every place naming this tag
     * follows the new name by construction.
     */
    public renameTag(id: string, name: string): boolean {
        const next = name.trim();
        if (!next || isBuiltinAppTagId(id) || !this.getTag(id)) {
            return false;
        }
        const unique = uniqueAppTagName(this.takenNames(id), next);
        return this.writeTag(id, tag => ({ ...tag, name: unique }), appTagLabel("rename", unique));
    }

    /**
     * State one key for this tag. A blank value clears it, because "" is not a value a build can be
     * shipped with and clearing a field is how an author says "inherit this again".
     */
    public setOverride(id: string, key: AppTagOverrideKey, value: string): boolean {
        const next = value.trim();
        if (!next) {
            return this.clearOverride(id, key);
        }
        return this.writeTag(id, tag => ({ ...tag, overrides: { ...tag.overrides, [key]: next } }));
    }

    /**
     * Restore one key to the inherited value.
     *
     * A delete, not a write of the release value: storing what was inherited would freeze it, and the
     * next edit to the project would leave this tag quietly saying the old thing.
     */
    public clearOverride(id: string, key: AppTagOverrideKey): boolean {
        return this.writeTag(id, tag => {
            const overrides = { ...tag.overrides };
            delete overrides[key];
            return { ...tag, overrides };
        });
    }

    /** Restore every key. Same delete rule as {@link clearOverride}, applied across the record. */
    public clearAllOverrides(id: string): boolean {
        return this.writeTag(id, tag => ({ ...tag, overrides: {} }));
    }

    /** Which keys this tag states itself, in declaration order. */
    public listOverriddenKeys(id: string): AppTagOverrideKey[] {
        const tag = this.getTag(id);
        if (!tag) {
            return [];
        }
        return APP_TAG_OVERRIDE_KEYS.filter(key => tag.overrides[key] !== undefined);
    }

    /** The project's own plugin values - what a variant states nothing against. A copy. */
    public getProjectPluginConfig(): AppTagPluginConfig {
        return clonePluginConfig(this.getDocument().pluginConfig ?? {});
    }

    /** Only the plugin values this variant states itself. A copy; empty for the release tag. */
    public getVariantPluginConfig(id: string | null | undefined): AppTagPluginConfig {
        const tag = this.resolveTag(id);
        return clonePluginConfig(tag.pluginConfig ?? {});
    }

    /**
     * What one plugin field is set to under `id`, and whether the variant states it.
     *
     * `platform` is read only for the platform-taking scopes; passing one for a `global` or
     * `variant` field is harmless and passing none for a platform-scoped field answers blank, which
     * is the honest reading of "no platform, so no value for one".
     */
    public resolvePluginConfigValue(
        id: string | null | undefined,
        field: PluginBuildConfigField,
        platform?: GameBuildPlatform,
    ): AppTagResolvedValue {
        return resolveAppTagPluginConfigValue(
            this.resolveTag(id),
            this.getDocument().pluginConfig ?? {},
            field,
            platform,
        );
    }

    /**
     * State one plugin field's value.
     *
     * Where it lands is the field's business, not the caller's: a `global`- or `platform`-scoped
     * field is written on the project whatever variant is selected, because it has one value for the
     * whole project, and so is a variant-scoped field written while the release tag is selected - the
     * release tag stores nothing, and the project's record is what it reads.
     *
     * A blank value clears it, for the reason {@link setOverride} gives: "" is not a value a build
     * can ship with, and clearing a field is how an author says "inherit this again".
     */
    public setPluginConfigValue(
        id: string | null | undefined,
        field: PluginBuildConfigField,
        value: string,
        platform?: GameBuildPlatform,
    ): boolean {
        const next = value.trim();
        if (!next) {
            return this.clearPluginConfigValue(id, field, platform);
        }
        return this.writePluginConfigValue(id, field, platform, next);
    }

    /**
     * Restore one plugin field to the inherited value, or - on the project's own record - unset it.
     *
     * A delete, not a write of the inherited string: storing what was inherited would freeze it, and
     * the next edit to the project would leave this variant quietly saying the old thing.
     */
    public clearPluginConfigValue(
        id: string | null | undefined,
        field: PluginBuildConfigField,
        platform?: GameBuildPlatform,
    ): boolean {
        return this.writePluginConfigValue(id, field, platform, null);
    }

    /** Restore every plugin value this variant states. Same delete rule, applied across the record. */
    public clearAllPluginConfig(id: string): boolean {
        return this.writeTag(id, tag => ({ ...tag, pluginConfig: {} }));
    }

    /**
     * Write or delete one field's value in whichever record the field's scope says owns it.
     *
     * Writing a field a variant cannot state also sweeps that field off every variant. Such an entry
     * is inert - resolution never reads it - but leaving it there would let one field have two
     * stored answers, and a later reader could pick either. It is swept here rather than on load
     * because only a caller holding the declaration knows the scope: a sweep that guessed would
     * delete the values of a plugin that is merely not installed on this machine.
     */
    private writePluginConfigValue(
        id: string | null | undefined,
        field: PluginBuildConfigField,
        platform: GameBuildPlatform | undefined,
        value: string | null,
    ): boolean {
        const storageKey = pluginBuildConfigStorageKey(
            field.key,
            isPlatformScopedBuildConfig(field.scope) ? platform : undefined,
        );
        const trimmedId = typeof id === "string" ? id.trim() : "";
        const onProject = !isVariantScopedBuildConfig(field.scope)
            || !trimmedId
            || isBuiltinAppTagId(trimmedId);

        if (!onProject && !this.getTag(trimmedId)) {
            return false;
        }
        if (!onProject) {
            return this.writeTag(trimmedId, tag => ({
                ...tag,
                pluginConfig: writePluginValue(tag.pluginConfig ?? {}, field.pluginId, storageKey, value),
            }));
        }
        // Writing a field no variant may state also takes it off every variant, because such an entry
        // is inert and leaving it would give one field two stored answers. Computed here, where the
        // field's declaration is - the machine applying the effect may not have that plugin at all.
        const swept = isVariantScopedBuildConfig(field.scope)
            ? undefined
            : this.getDocument().tags.map(tag => ({
                tagId: tag.id,
                pluginConfig: variantStorablePluginConfig(this.editableTag(tag.id)?.pluginConfig ?? tag.pluginConfig ?? {}, [field]),
            }));
        const base = this.editableDefaults();
        const defaults: LiveAppTagDefaults = {
            ...base,
            pluginConfig: writePluginValue(base.pluginConfig ?? {}, field.pluginId, storageKey, value),
        };
        if (this.offer({
            op: "set-app-tag-defaults",
            defaults,
            ...(swept ? { tagPluginConfig: swept } : {}),
        })) {
            this.defaultsInFlight.note(DEFAULTS_KEY, defaults);
            for (const entry of swept ?? []) {
                const tag = this.editableTag(entry.tagId);
                if (tag) {
                    this.tagsInFlight.note(entry.tagId, { ...tag, pluginConfig: entry.pluginConfig });
                }
            }
            return true;
        }
        this.applyDocumentMutation(document => {
            document.pluginConfig = defaults.pluginConfig;
            if (swept) {
                const byTag = new Map(swept.map(entry => [entry.tagId, entry.pluginConfig]));
                document.tags = document.tags.map(tag => (byTag.has(tag.id)
                    ? { ...tag, pluginConfig: byTag.get(tag.id)! }
                    : tag));
            }
        });
        return true;
    }

    /** The project's own ending page - what a variant that states none reads. Blank picks none. */
    public getProjectEndingSurfaceId(): string {
        return this.getDocument().endingSurfaceId ?? "";
    }

    /** Which page a build under this variant ends on, and whether the variant is the reason. */
    public resolveEndingSurface(id: string | null | undefined): AppTagResolvedEndingSurface {
        return resolveAppTagEndingSurface(this.resolveTag(id), this.getDocument().endingSurfaceId);
    }

    /**
     * State the ending page for one variant, or - on the release tag - for the project.
     *
     * The release tag stores nothing, so a page picked while it is selected is the project's own,
     * exactly as the address list is. A blank value on a variant is a value, not a clear: it says
     * this edition shows nothing when its story ends, which a demo whose cut point is its ending may
     * well mean. Restoring the inherited page is {@link clearEndingSurface}.
     */
    public setEndingSurface(id: string | null | undefined, surfaceId: string): boolean {
        const trimmedId = typeof id === "string" ? id.trim() : "";
        const onProject = !trimmedId || isBuiltinAppTagId(trimmedId);
        if (!onProject && !this.getTag(trimmedId)) {
            return false;
        }
        const next = normalizeAppTagEndingSurfaceId(surfaceId);
        if (!onProject) {
            return this.writeTag(trimmedId, tag => ({ ...tag, endingSurfaceId: next }));
        }
        return this.writeProjectDefaults({ ...this.editableDefaults(), endingSurfaceId: next }, document => {
            document.endingSurfaceId = next;
        });
    }

    /**
     * Restore a variant to the project's ending page.
     *
     * A delete, not a copy of what was inherited: storing the project's page here would freeze it,
     * and the next page the project picked would quietly not reach this variant. Refuses the release
     * tag, which has nothing to restore to.
     */
    public clearEndingSurface(id: string): boolean {
        return this.writeTag(id, tag => {
            const { endingSurfaceId: _dropped, ...rest } = tag;
            return rest;
        });
    }

    /**
     * What the author says each unreadable mechanism can start under `id`: the project's own
     * declarations with this variant's own replacing them key by key.
     *
     * The one entry the solver and the build gate read, so a declaration a surface shows and a
     * declaration a build acts on can never be two different answers.
     */
    public resolveReachableScenes(id: string | null | undefined): AppTagReachableScenes {
        return resolveAppTagReachableScenes(this.resolveTag(id), this.getDocument().reachableScenes);
    }

    /** Only the declarations this variant states itself. A copy; empty for the release tag. */
    public getVariantReachableScenes(id: string | null | undefined): AppTagReachableScenes {
        return cloneReachableScenes(this.resolveTag(id).reachableScenes ?? {});
    }

    /**
     * State what one mechanism can start under `id`.
     *
     * The release tag writes the project's record, which is what every other variant inherits - it
     * stores nothing of its own, so there is nowhere else for its answer to go. An empty list is a
     * write, not a clear: "this starts nothing here" is a declaration, and it is what a demo says
     * about the chapter select the main build uses. Clearing is {@link clearDeclaredScenes}.
     */
    public setDeclaredScenes(
        id: string | null | undefined,
        mechanismKey: string,
        scenes: readonly AppTagDeclaredScene[],
    ): boolean {
        return this.writeDeclaredScenes(id, mechanismKey, [...scenes]);
    }

    /**
     * Stop declaring one mechanism, restoring whatever the project says about it.
     *
     * A delete, not a write of the inherited list: storing what was inherited would freeze it, and
     * the next scene the project added to the mechanism would quietly not reach this variant.
     */
    public clearDeclaredScenes(id: string | null | undefined, mechanismKey: string): boolean {
        return this.writeDeclaredScenes(id, mechanismKey, null);
    }

    private writeDeclaredScenes(
        id: string | null | undefined,
        mechanismKey: string,
        scenes: AppTagDeclaredScene[] | null,
    ): boolean {
        const key = mechanismKey.trim();
        if (!key) {
            return false;
        }
        const trimmedId = typeof id === "string" ? id.trim() : "";
        const onProject = !trimmedId || isBuiltinAppTagId(trimmedId);
        if (!onProject && !this.getTag(trimmedId)) {
            return false;
        }
        if (!onProject) {
            return this.writeTag(trimmedId, tag => ({
                ...tag,
                reachableScenes: writeDeclaration(tag.reachableScenes ?? {}, key, scenes),
            }));
        }
        const next = writeDeclaration(this.editableDefaults().reachableScenes ?? {}, key, scenes);
        return this.writeProjectDefaults({ ...this.editableDefaults(), reachableScenes: next }, document => {
            document.reachableScenes = next;
        });
    }

    /**
     * Where `id` sits on every build-time asset axis: the project's positions with this variant's
     * replacing them key by key.
     */
    public resolveAssetAxes(id: string | null | undefined): AppTagAssetAxes {
        return resolveAppTagAssetAxes(this.resolveTag(id), this.getDocument().assetAxes);
    }

    /** Only the positions this variant states itself. A copy; empty for the release tag. */
    public getVariantAssetAxes(id: string | null | undefined): AppTagAssetAxes {
        return { ...(this.resolveTag(id).assetAxes ?? {}) };
    }

    /**
     * State where `id` sits on one axis.
     *
     * The release tag writes the project's record - it stores nothing of its own - which is also
     * where an axis's default position belongs: the full product is the edition whose art an author
     * thinks of as "the art", and every narrower edition states only where it differs.
     *
     * A blank value clears rather than stores, because on this record absence already means "take
     * the inherited position" and a stored blank would be a second spelling of it.
     */
    public setAssetAxis(id: string | null | undefined, axisKey: string, value: string): boolean {
        return this.writeAssetAxis(id, axisKey, value.trim() || null);
    }

    /**
     * Stop stating a position, restoring whatever the project says.
     *
     * A delete, not a write of the inherited value: storing it would freeze it, and a later change
     * to the project's default would quietly not reach this variant.
     */
    public clearAssetAxis(id: string | null | undefined, axisKey: string): boolean {
        return this.writeAssetAxis(id, axisKey, null);
    }

    private writeAssetAxis(id: string | null | undefined, axisKey: string, value: string | null): boolean {
        const key = axisKey.trim();
        if (!key) {
            return false;
        }
        const trimmedId = typeof id === "string" ? id.trim() : "";
        const onProject = !trimmedId || isBuiltinAppTagId(trimmedId);
        if (!onProject && !this.getTag(trimmedId)) {
            return false;
        }
        if (!onProject) {
            return this.writeTag(trimmedId, tag => ({
                ...tag,
                assetAxes: writeAxisPosition(tag.assetAxes ?? {}, key, value),
            }));
        }
        const next = writeAxisPosition(this.editableDefaults().assetAxes ?? {}, key, value);
        return this.writeProjectDefaults({ ...this.editableDefaults(), assetAxes: next }, document => {
            document.assetAxes = next;
        });
    }

    /**
     * Delete a variant. Refuses the release tag - it is what every unresolvable reference falls back
     * to, and a project with no variant to build is not a state the rest of Studio can read.
     *
     * References to the deleted tag are NOT rewritten. They resolve to release from now on (see
     * {@link resolveTag}), which is why the surface tells the author how many there are before they
     * press the button rather than silently repointing them.
     */
    public deleteTag(id: string): boolean {
        if (isBuiltinAppTagId(id) || !this.getTag(id)) {
            return false;
        }
        if (this.offer({ op: "delete-app-tag", tagId: id })) {
            return true;
        }
        this.applyTagMutation(
            tags => tags.filter(tag => tag.id !== id),
            appTagLabel("delete", this.resolveTag(id).name),
        );
        return true;
    }

    /* --------------------------------------------------------------- the live-session seam */

    /**
     * Send variant edits somewhere else, or take them back. Null restores the ordinary behaviour.
     */
    public setOperationSink(sink: AppTagOpSink | null): void {
        this.opSink = sink;
        this.tagsInFlight.clear();
        this.defaultsInFlight.clear();
    }

    /** The variant an edit starts from: while a team server owns the list, the one last stated until it is back. */
    private editableTag(id: string): ProjectAppTag | undefined {
        const current = this.getTag(id);
        return this.opSink ? this.tagsInFlight.base(id, current) : current;
    }

    /** The project's own record an edit starts from, on the same terms as {@link editableTag}. */
    private editableDefaults(): LiveAppTagDefaults {
        const current = this.projectDefaults();
        return this.opSink ? this.defaultsInFlight.base(DEFAULTS_KEY, current) ?? current : current;
    }

    /**
     * The document as it stands, or null before it has been read.
     *
     * What a digest is taken over. Null rather than the throw {@link getDocument} makes, because the
     * caller is a fingerprint and "this window does not hold the table" has to be hashable.
     */
    public liveDocument(): ProjectAppTagDocument | null {
        return this.document;
    }

    /**
     * Apply one operation to the document, **without consulting the sink**.
     *
     * The other side of the seam, and nothing here enters this author's undo stack: an effect is
     * somebody's edit landing on this machine. See `DlcService.applyLiveOp`.
     */
    public applyLiveOp(op: LiveAppTagOp): void {
        const document = this.getDocument();
        // The same applier the Team server runs over the file it holds (`@shared/authority/project`),
        // so a document both apply one operation to comes out the same.
        applyAppTagOpToDocument(document, structuredClone(op));
        this.normalizeDocument(document);
        this.commitMutation();
    }

    /**
     * The project's own half of the document, as an operation carries it.
     *
     * Read rather than assembled by each caller, so the four keys are stated in one place: an
     * operation that omitted one would be saying "nothing is declared here", which is a value.
     */
    private projectDefaults(): LiveAppTagDefaults {
        const document = this.getDocument();
        return {
            pluginConfig: document.pluginConfig,
            assetAxes: document.assetAxes,
            reachableScenes: document.reachableScenes,
            endingSurfaceId: document.endingSurfaceId,
        };
    }

    /**
     * Replace one variant's record - through the session when there is one, in the document when
     * there is not.
     *
     * The one door every per-variant mutator goes through, so a mutator cannot state the operation
     * and the local write differently: `next` is computed once and used for both.
     */
    private writeTag(
        id: string,
        next: (tag: ProjectAppTag) => ProjectAppTag,
        label: HistoryLabel = APP_TAG_EDIT_LABEL,
    ): boolean {
        const current = this.editableTag(id);
        if (isBuiltinAppTagId(id) || !current) {
            return false;
        }
        const tag = next(current);
        if (this.offer({ op: "update-app-tag", tagId: id, tag })) {
            this.tagsInFlight.note(id, tag);
            return true;
        }
        this.applyTagMutation(tags => tags.map(entry => (entry.id === id ? tag : entry)), label);
        return true;
    }

    /** {@link writeTag} for the project's own record. `apply` is the local half of the same write. */
    private writeProjectDefaults(
        defaults: LiveAppTagDefaults,
        apply: (document: ProjectAppTagDocument) => void,
    ): boolean {
        if (this.offer({ op: "set-app-tag-defaults", defaults })) {
            this.defaultsInFlight.note(DEFAULTS_KEY, defaults);
            return true;
        }
        this.applyDocumentMutation(apply);
        return true;
    }

    /** Hand one operation to the sink, or say that there is none. See {@link AppTagOpSink}. */
    private offer(op: LiveAppTagOp): boolean {
        return this.opSink?.handle(op) ?? false;
    }

    private setDirty(value: boolean): void {
        if (this.dirty === value) {
            return;
        }
        this.dirty = value;
        this.events.emit("dirtyChanged", value);
    }

    private storage(): DocumentStorage {
        return createProjectDocumentStorage(this.getContext(), storeWrite("workspace.shell.save.stores.appTags", "retried"));
    }
}

/**
 * `config` with one key set, or removed when `value` is null.
 *
 * Copied rather than mutated because these records sit inside the tags the service hands out, and a
 * caller holding a previous list must not watch it change underneath.
 */
function writePluginValue(
    config: AppTagPluginConfig,
    pluginId: string,
    storageKey: string,
    value: string | null,
): AppTagPluginConfig {
    const next = clonePluginConfig(config);
    if (value === null) {
        delete next[pluginId]?.[storageKey];
        // The plugin's record goes when its last value does, so an uninstalled plugin does not leave
        // its name in the document as the only evidence it was ever configured.
        if (next[pluginId] && Object.keys(next[pluginId]).length === 0) {
            delete next[pluginId];
        }
        return next;
    }
    next[pluginId] = { ...next[pluginId], [storageKey]: value };
    return next;
}

/** `declared` with one mechanism's list set, or removed when `scenes` is null. Copied, never mutated. */
function writeAxisPosition(axes: AppTagAssetAxes, axisKey: string, value: string | null): AppTagAssetAxes {
    const next = { ...axes };
    if (value === null) {
        delete next[axisKey];
        return next;
    }
    next[axisKey] = value;
    return next;
}

function writeDeclaration(
    declared: AppTagReachableScenes,
    mechanismKey: string,
    scenes: AppTagDeclaredScene[] | null,
): AppTagReachableScenes {
    const next = cloneReachableScenes(declared);
    if (scenes === null) {
        delete next[mechanismKey];
        return next;
    }
    next[mechanismKey] = scenes.map(scene => ({ ...scene }));
    return next;
}

function cloneReachableScenes(declared: AppTagReachableScenes): AppTagReachableScenes {
    const clone: AppTagReachableScenes = {};
    for (const [key, scenes] of Object.entries(declared)) {
        clone[key] = scenes.map(scene => ({ ...scene }));
    }
    return clone;
}

function clonePluginConfig(config: AppTagPluginConfig): AppTagPluginConfig {
    const clone: AppTagPluginConfig = {};
    for (const [pluginId, values] of Object.entries(config)) {
        clone[pluginId] = { ...values };
    }
    return clone;
}
