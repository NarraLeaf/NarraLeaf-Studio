/**
 * Game localization service: owns the per-locale translation library
 * (`editor/localization/<locale>.json`), the project localization
 * configuration (`.nlproj` → `app.localization`), and translation-unit
 * extraction from story documents. The Studio UI i18n framework is unrelated.
 * Comments in English per project convention.
 */

import { loadDocument, saveDocument, type DocumentLoadResult, type DocumentStorage } from "@shared/documents/documentIo";
import { localizationDocumentSpec, localizationKeysSpec } from "@shared/documents/specs";
import { RendererError } from "@shared/utils/error";
import {
    LocalizationConfiguration,
    LocalizationDocument,
    LocalizationKeyDefinition,
    LocalizationKeysDocument,
    LocalizationLocaleEntry,
    LocalizationUnit,
    LocalizationUnitStatus,
    createEmptyLocalizationDocument,
    createEmptyLocalizationKeysDocument,
    findLocaleFallbackConflict,
    isValidLocaleCode,
    isValidLocalizationKeyName,
    type LocaleFallbackConflict,
} from "@shared/types/localization";
import type { LiveLocalizationKeyOp, LiveLocalizationOp } from "@shared/live/ops";
import { hashSourceText } from "@shared/utils/localizationText";
import { normalizeExchangeStatus, type TranslationExchangeRow } from "@shared/utils/localizationExchange";
import type { StoryDocument } from "@shared/types/story";
import { Service } from "../Service";
import { ILocalizationService, Services, WorkspaceContext } from "../services";
import { DEFAULT_AUTOSAVE_DELAY_MS, DEFAULT_AUTOSAVE_MAX_WAIT_MS, DebouncedSaver } from "../autosave/DebouncedSaver";
import {
    describeUnreadableDocumentTitle,
    registerAutoSaver,
    reportUnreadableDocument,
} from "../autosave/SaveStatusService";
import { markReportedToAuthor } from "../autosave/reportedFailure";
import { describeDocumentReadFailure } from "../core/documentReadFailure";
import {
    setDesignTimeLocalizationKeys,
    setDesignTimeLocalizationKeyWriter,
} from "@/lib/ui-editor/runtime/localization/designTimeKeys";
import { translate } from "@/lib/i18n";
import { createProjectDocumentStorage } from "../core/DocumentStorage";
import { storeWrite } from "../autosave/writeReport";
import { FileSystemService } from "../core/FileSystem";
import { ProjectService } from "../core/ProjectService";
import { EventEmitter } from "../ui/EventEmitter";
import { getLocalizationUnit, setLocalizationUnit } from "./localizationUnits";
import {
    LocalizationProgress,
    StoryTranslationRow,
    TranslatableUnitRef,
    computeLocalizationProgress,
    extractStoryTranslationRows,
} from "./localizationModel";

type LocalizationServiceEvents = {
    configChanged: LocalizationConfiguration;
    documentChanged: { locale: string; document: LocalizationDocument };
    keysChanged: LocalizationKeysDocument;
};

export type LocalizationUnitPatch = {
    target?: string;
    note?: string;
    status?: LocalizationUnitStatus;
};

/** What the author calls a language in `config`: the name it was declared with, or its code when it has none. */
export function localeDisplayNameIn(config: LocalizationConfiguration, code: string): string {
    return config.locales.find(entry => entry.code === code)?.displayName || code;
}

/**
 * Whether removing `code` is refused: the source language stays while other languages are
 * translated against it. Exported so the panel can say so before it asks the author to confirm a
 * removal that would then be refused.
 */
export function isSourceLocked(config: LocalizationConfiguration, code: string): boolean {
    return code === config.sourceLocale && config.locales.length > 1;
}

/**
 * The sentence for a refused fallback. The dialog that owns this edit keeps the author away from all
 * three cases in the first place - a looping choice is listed but disabled - so this is what reaches
 * them when the language list changed while the dialog was open.
 */
function describeFallbackConflict(
    conflict: LocaleFallbackConflict,
    config: LocalizationConfiguration,
    code: string,
    fallback: string,
): string {
    switch (conflict) {
        case "self":
            return translate("workspace.localization.settings.fallbackSelf");
        case "unknown":
            return translate("workspace.localization.settings.fallbackGone");
        case "cycle":
            return translate("workspace.localization.settings.fallbackLoop", {
                fallback: localeDisplayNameIn(config, fallback),
                name: localeDisplayNameIn(config, code),
            });
    }
}

/**
 * Somewhere a translation edit can go instead of into the library.
 *
 * **The seam a live session hangs the translations off, and the reason the localization table needs
 * no live-session code.** The shape is `StoryOpSink`'s and the bargain is the same: with a sink
 * installed an edit becomes an operation and the document is not touched; the row moves when the
 * operation comes back as somebody's effect and {@link LocalizationService.applyLiveOp} applies it.
 * Nothing is applied optimistically, so nothing ever has to be taken back.
 *
 * This service needed none of the cast's contortions. Every editing gesture in the table ends at
 * `updateUnit`, and an import ends at `applyImportedRows`, so the sink is asked *before* the
 * document moves - exactly as the story's is - and what it is handed is the entry as it would have
 * been written rather than the patch that was asked for.
 *
 * **Two documents pass through one sink**, which is unusual and is the same service owning both: the
 * per-language libraries and the named-string registry. They are addressed apart everywhere it
 * matters - a different `LiveDocument`, a different digest, a different claim - and sharing the sink
 * only means there is one seam to install rather than two on one service.
 */
export type LocalizationOpSink = {
    /**
     * Take one operation, or decline it.
     *
     * True means the sink has it and the document must not be touched. False means this edit is not
     * the sink's business and the caller carries on as usual.
     */
    handle(op: LiveLocalizationOp | LiveLocalizationKeyOp): boolean;
};

export type TranslationImportSummary = {
    /** Units written (created or changed). */
    applied: number;
    /** Rows whose unit already had identical target/status/note. */
    unchanged: number;
    /** Rows skipped because their unit id matches nothing in the project. */
    unknown: number;
    /** Rows skipped because the imported target was empty (existing data kept). */
    skippedEmpty: number;
};

export class LocalizationService extends Service<LocalizationService> implements ILocalizationService {
    private readonly documents = new Map<string, LocalizationDocument>();
    private readonly dirtyLocales = new Set<string>();
    private keysDocument: LocalizationKeysDocument | null = null;
    private keysDirty = false;
    /** Where translation edits go instead of into the library, when something else owns them. */
    private opSink: LocalizationOpSink | null = null;
    private readonly events = new EventEmitter<LocalizationServiceEvents>();
    private readonly autoSaver = new DebouncedSaver({
        delayMs: DEFAULT_AUTOSAVE_DELAY_MS,
        maxWaitMs: DEFAULT_AUTOSAVE_MAX_WAIT_MS,
        save: () => this.writeDirtyDocuments(),
        onError: err => console.warn("[LocalizationService] auto-save failed", err),
    });

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const projectService = ctx.services.get<ProjectService>(Services.Project);
        await depend([filesystemService, projectService]);
        await registerAutoSaver(ctx, depend, "localization", "workspace.shell.save.stores.localization", this.autoSaver);
        // Preload the named-key registry: synchronous consumers (widget inspector
        // key pickers, blueprint dynamic options) read it via getKeysIfLoaded().
        void this.loadKeys().catch(() => undefined);
        // The canvas draws a keyed text or button from the registry and edits it in place through it.
        setDesignTimeLocalizationKeyWriter((name, sourceText) => {
            const existing = this.keysDocument?.keys[name];
            this.setKey(name, { ...existing, sourceText });
        });
    }

    public async dispose(): Promise<void> {
        await this.flushPendingChanges();
        this.documents.clear();
        this.dirtyLocales.clear();
        this.keysDocument = null;
        this.keysDirty = false;
        setDesignTimeLocalizationKeyWriter(null);
        setDesignTimeLocalizationKeys(null);
    }

    /**
     * Hand the registry to the canvas, as key name → source text, once it is read.
     *
     * Whether or not the project has a source language: a build carries the keys either way
     * (`keysOnlyLocalization`), and the canvas draws what the game draws.
     */
    private publishDesignTimeKeys(): void {
        const document = this.keysDocument;
        setDesignTimeLocalizationKeys(
            document
                ? Object.fromEntries(Object.entries(document.keys).map(([name, key]) => [name, key.sourceText]))
                : null,
        );
    }

    // --- Configuration (persisted in .nlproj via ProjectService) ---

    public getConfiguration(): LocalizationConfiguration {
        return this.getProjectService().getLocalizationConfiguration();
    }

    public onConfigChanged(handler: (config: LocalizationConfiguration) => void): () => void {
        return this.events.on("configChanged", handler);
    }

    public async updateConfiguration(
        updater: (current: LocalizationConfiguration) => LocalizationConfiguration,
    ): Promise<LocalizationConfiguration> {
        const next = await this.getProjectService().updateLocalizationConfiguration(updater);
        this.events.emit("configChanged", next);
        return next;
    }

    /*
     * Every refusal below is thrown as the sentence the panel that asked shows: the panels print
     * `error.message` as it is, so an English message here was English in every interface language.
     * A language is named by its display name, as its row shows it.
     */

    public async addLocale(entry: LocalizationLocaleEntry): Promise<LocalizationConfiguration> {
        if (!isValidLocaleCode(entry.code)) {
            throw new RendererError(translate("workspace.localization.panel.invalidCode"));
        }
        return this.updateConfiguration(config => {
            if (config.locales.some(locale => locale.code === entry.code)) {
                throw new RendererError(translate("workspace.localization.panel.alreadyAdded", {
                    name: localeDisplayNameIn(config, entry.code),
                }));
            }
            const displayName = entry.displayName.trim() || entry.code;
            const locales = [...config.locales, { ...entry, displayName }];
            // The first language of a project becomes the source language.
            const sourceLocale = config.sourceLocale || entry.code;
            return { ...config, locales, sourceLocale };
        });
    }

    /**
     * Remove a language from the configuration. The translation file on disk is
     * intentionally kept (non-destructive) - re-adding the language restores its
     * translations. The source language cannot be removed while others exist.
     *
     * Edits still waiting for the auto-save are written first. "Re-adding restores the translations"
     * is only true if the file holds the last lines typed before the removal, and dropping the cached
     * document used to drop them with it. A write that fails stays owed: the save-status surface has
     * said so, and the document is kept until the retry lands.
     */
    public async removeLocale(code: string): Promise<LocalizationConfiguration> {
        await this.flushPendingChanges().catch(error => {
            console.warn("[LocalizationService] could not save before removing a language", error);
        });
        const config = await this.updateConfiguration(config => {
            if (isSourceLocked(config, code)) {
                throw new RendererError(translate("workspace.localization.panel.sourceLocked", {
                    name: localeDisplayNameIn(config, code),
                }));
            }
            const locales = config.locales
                .filter(locale => locale.code !== code)
                .map(locale => {
                    if (locale.fallback === code) {
                        const { fallback: _dropped, ...rest } = locale;
                        return rest;
                    }
                    return locale;
                });
            return {
                sourceLocale: config.sourceLocale === code ? "" : config.sourceLocale,
                locales,
            };
        });
        if (!this.dirtyLocales.has(code)) {
            this.documents.delete(code);
        }
        return config;
    }

    public async setSourceLocale(code: string): Promise<LocalizationConfiguration> {
        return this.updateConfiguration(config => {
            if (!config.locales.some(locale => locale.code === code)) {
                throw new RendererError(translate("workspace.localization.panel.languageGone"));
            }
            return { ...config, sourceLocale: code };
        });
    }

    /**
     * Edit one language's author-facing fields: its display name and its fallback language.
     *
     * The fallback is checked before it is stored (see findLocaleFallbackConflict). Read-side
     * resolution is cycle-safe already, so a loop never crashes - it silently makes the fallback
     * do nothing, which is the failure worth refusing at the point the author asks for it.
     */
    public async updateLocaleEntry(
        code: string,
        patch: Partial<Pick<LocalizationLocaleEntry, "displayName" | "fallback">>,
    ): Promise<LocalizationConfiguration> {
        return this.updateConfiguration(config => {
            const entry = config.locales.find(locale => locale.code === code);
            if (!entry) {
                throw new RendererError(translate("workspace.localization.panel.languageGone"));
            }
            // Only a fallback the patch actually changes is checked. An author who hand-edited a loop
            // into the project file must still be able to rename the language and pick their way out
            // of it, rather than be held there by the very field they came to fix.
            if (patch.fallback !== undefined && patch.fallback !== (entry.fallback ?? "")) {
                const conflict = findLocaleFallbackConflict(config, code, patch.fallback);
                if (conflict) {
                    throw new RendererError(describeFallbackConflict(conflict, config, code, patch.fallback));
                }
            }
            return {
                ...config,
                locales: config.locales.map(locale => {
                    if (locale.code !== code) {
                        return locale;
                    }
                    const next: LocalizationLocaleEntry = { ...locale };
                    if (patch.displayName !== undefined) {
                        next.displayName = patch.displayName.trim() || locale.code;
                    }
                    if (patch.fallback !== undefined) {
                        if (patch.fallback && patch.fallback !== code) {
                            next.fallback = patch.fallback;
                        } else {
                            delete next.fallback;
                        }
                    }
                    return next;
                }),
            };
        });
    }

    // --- Translation documents (one per locale) ---

    public async loadDocument(locale: string): Promise<LocalizationDocument> {
        this.assertKnownLocale(locale);
        const cached = this.documents.get(locale);
        if (cached) {
            return cached;
        }
        // Thrown as the sentence the panel that asked shows - the language by its name, and why - for
        // both ways a read goes wrong: the disk would not hand the file over, or it could not be
        // understood. The read's own message names the file by its path and is the `cause`.
        const unreadable = (error: unknown) => new RendererError(
            describeDocumentReadFailure(
                translate("workspace.localization.panel.readFailed", { name: this.localeDisplayName(locale) }),
                error,
                translate,
            ),
            { cause: error },
        );
        let result: DocumentLoadResult<LocalizationDocument>;
        try {
            result = await loadDocument(localizationDocumentSpec, this.storage(), this.getDocumentPath(locale));
        } catch (error) {
            throw unreadable(error);
        }

        // A present-but-unreadable file throws instead of degrading to empty, and - the part that
        // matters - is not cached: an "empty" document in the cache is one edit away from being
        // auto-saved over a file full of translations nobody could read.
        if (result.status === "corrupt") {
            const noticed = reportUnreadableDocument(this.getContext(), result);
            // When the save-status surface has just said so, the panel that asked stays quiet.
            const error = unreadable(result.error);
            throw noticed ? markReportedToAuthor(error) : error;
        }

        // First time this language is opened - start empty, created on first save.
        const document = result.status === "missing" ? createEmptyLocalizationDocument(locale) : result.document;
        this.documents.set(locale, document);
        return document;
    }

    public getDocumentIfLoaded(locale: string): LocalizationDocument | undefined {
        return this.documents.get(locale);
    }

    public onDocumentChanged(handler: (event: { locale: string; document: LocalizationDocument }) => void): () => void {
        return this.events.on("documentChanged", handler);
    }

    /**
     * Apply a translator edit to one unit. `sourceText` is the current source
     * line (see extractStoryTranslationRows) - the unit re-anchors its
     * `sourceHash` to it, which is what clears a derived "stale" state after
     * the translator has reviewed the changed line. Clearing the target (and
     * having no note) removes the unit entirely.
     */
    public updateUnit(locale: string, unitId: string, sourceText: string, patch: LocalizationUnitPatch): LocalizationDocument {
        const document = this.requireLoadedDocument(locale);
        const existing = getLocalizationUnit(document.units, unitId);
        const unit = this.unitFromPatch(existing, sourceText, patch);
        if (unit === null && !existing) {
            return document;
        }
        // The sink is asked with the entry as it WOULD have been written, never with the patch: a
        // patch states an intention and every machine would have to resolve it against its own copy,
        // which is how two libraries come to hold two different things from one gesture. See
        // {@link LocalizationOpSink}.
        if (this.opSink?.handle({ op: "set-translation", locale, unitId, unit })) {
            return document;
        }
        return this.writeUnits(locale, document, [{ unitId, unit }]);
    }

    /**
     * The entry a patch produces, or null when the line ends up with no entry at all.
     *
     * Pulled out of {@link updateUnit} because it is now needed one step earlier: the operation a
     * session sends has to carry the result, so the result has to exist before anybody decides
     * whether the document is going to be touched.
     *
     * ⚠ Clearing the target and the note removes the entry rather than writing an empty one, and
     * that is the document's own rule rather than a shortcut - an entry holding an empty string is
     * exactly what an untranslated line already looks like.
     */
    private unitFromPatch(
        existing: LocalizationUnit | undefined,
        sourceText: string,
        patch: LocalizationUnitPatch,
    ): LocalizationUnit | null {
        const target = patch.target !== undefined ? patch.target : existing?.target ?? "";
        const note = patch.note !== undefined ? (patch.note.trim() ? patch.note : undefined) : existing?.note;
        if (!target && !note) {
            return null;
        }
        const status: LocalizationUnitStatus = patch.status
            ?? (patch.target !== undefined
                ? (target ? "translated" : "untranslated")
                : existing?.status ?? "untranslated");
        return {
            target,
            sourceHash: hashSourceText(sourceText),
            status,
            ...(note ? { note } : {}),
        };
    }

    /**
     * Write entries into one locale's library, whichever path asked for it.
     *
     * The one place the map is replaced, so an ordinary edit, an import and an arriving effect all
     * mark the same things dirty and raise the same event. A null entry removes.
     */
    private writeUnits(
        locale: string,
        document: LocalizationDocument,
        entries: readonly { unitId: string; unit: LocalizationUnit | null }[],
    ): LocalizationDocument {
        const units = { ...document.units };
        for (const entry of entries) {
            if (entry.unit === null) {
                delete units[entry.unitId];
            } else {
                setLocalizationUnit(units, entry.unitId, entry.unit);
            }
        }
        const next: LocalizationDocument = { ...document, units };
        this.documents.set(locale, next);
        this.dirtyLocales.add(locale);
        this.scheduleAutoSave();
        this.events.emit("documentChanged", { locale, document: next });
        return next;
    }

    /**
     * File whole units under ids nothing in this project has yet.
     *
     * Written for rows that have just been copied: the lines came across character for character
     * under fresh `textId`s, and their translations follow them under those ids. Unlike
     * {@link updateUnit} each unit is stored exactly as it arrives, `sourceHash` included, because
     * re-anchoring the hash to the pasted line would clear a derived "stale" state that is still
     * true of the translation - the source text moved on before the copy, not because of it.
     *
     * A unit with no target is skipped; that is what an untranslated line already looks like, and
     * writing one would only add an entry for the author to prune. An id the document already holds
     * is left alone: this creates translations, it never replaces one.
     */
    public adoptUnits(locale: string, units: Readonly<Record<string, LocalizationUnit>>): LocalizationDocument {
        const document = this.requireLoadedDocument(locale);
        const next = { ...document.units };
        let adopted = 0;
        for (const [unitId, unit] of Object.entries(units)) {
            if (!unitId || !unit.target || Object.hasOwn(next, unitId)) {
                continue;
            }
            setLocalizationUnit(next, unitId, {
                target: unit.target,
                sourceHash: unit.sourceHash,
                status: unit.status,
                ...(unit.note ? { note: unit.note } : {}),
            });
            adopted += 1;
        }
        if (adopted === 0) {
            return document;
        }
        const updated: LocalizationDocument = { ...document, units: next };
        this.documents.set(locale, updated);
        this.dirtyLocales.add(locale);
        this.scheduleAutoSave();
        this.events.emit("documentChanged", { locale, document: updated });
        return updated;
    }

    /**
     * Write and remove whole units in one language's library, as they arrive.
     *
     * For the edits a change to the interface document carries with it - the translations an
     * element's words keep when they stop coming from a key, the leftover translation of words that
     * were never translated - which are part of that change rather than an edit anybody made in the
     * table. Each unit is stored exactly as it arrives, `sourceHash` included, like
     * {@link adoptUnits}; unlike it, an existing unit is replaced. The language has to be loaded.
     */
    public applyUnitEdits(locale: string, edit: { set: Readonly<Record<string, LocalizationUnit>>; remove: readonly string[] }): void {
        const document = this.requireLoadedDocument(locale);
        const entries: { unitId: string; unit: LocalizationUnit | null }[] = [
            ...edit.remove.filter(unitId => Object.hasOwn(document.units, unitId) && !Object.hasOwn(edit.set, unitId))
                .map(unitId => ({ unitId, unit: null })),
            ...Object.entries(edit.set).map(([unitId, unit]) => ({ unitId, unit: { ...unit } })),
        ];
        if (entries.length === 0) {
            return;
        }
        // One gesture, one operation - see `applyImportedRows`.
        if (this.opSink?.handle({ op: "set-translations", locale, units: entries })) {
            return;
        }
        this.writeUnits(locale, document, entries);
    }

    public async flushPendingChanges(): Promise<void> {
        await this.autoSaver.flush();
    }

    /**
     * Throw away the cached locale documents and the key registry, and read back whatever was open.
     *
     * A participant of `WorkspaceReloadService`. `loadDocument` answers from the cache, so without
     * this a locale opened before the working tree changed would keep serving the translations it
     * had - and write them back over the ones now on disk.
     *
     * Dirty flags go too: an edit made while writes were refused is owed on a document that is being
     * replaced, and paying that debt afterwards is the loss this exists to prevent.
     */
    public async reloadFromDisk(): Promise<void> {
        const previouslyLoaded = [...this.documents.keys()];
        const hadKeys = this.keysDocument !== null;
        this.documents.clear();
        this.dirtyLocales.clear();
        this.keysDocument = null;
        this.publishDesignTimeKeys();
        this.keysDirty = false;

        // One locale at a time, and a failure does not stop the others: a document that cannot be
        // read stays out of the cache, which is the state `loadDocument` throws from and
        // `writeDirtyDocuments` skips - never an empty document one edit away from overwriting it.
        const failures: string[] = [];
        const reread = async (label: string, load: () => Promise<unknown>): Promise<void> => {
            try {
                await load();
            } catch (error) {
                failures.push(`${label} (${error instanceof Error ? error.message : String(error)})`);
            }
        };

        if (hadKeys) {
            await reread("keys", () => this.loadKeys());
        }
        for (const locale of previouslyLoaded) {
            // A locale removed from the configuration while the tree changed under us is not an
            // error - `assertKnownLocale` would throw, and there is nothing left to show.
            if (!this.getConfiguration().locales.some(entry => entry.code === locale)) {
                continue;
            }
            await reread(locale, async () => {
                const document = await this.loadDocument(locale);
                this.events.emit("documentChanged", { locale, document });
            });
        }

        if (failures.length > 0) {
            throw new RendererError(`Could not re-read ${failures.length} translation document(s): ${failures.join("; ")}`);
        }
    }

    /**
     * The write itself. Only ever reached through {@link autoSaver}, which serialises it.
     *
     * Each dirty flag is cleared *after* its write lands, not before: `writeDocument` throws on a
     * rejected write, and clearing up front meant a locale that failed to save was quietly marked
     * clean and never written again.
     */
    private async writeDirtyDocuments(): Promise<void> {
        for (const locale of [...this.dirtyLocales]) {
            const document = this.documents.get(locale);
            if (document) {
                await this.writeDocument(document);
            }
            if (this.documents.get(locale) === document) {
                this.dirtyLocales.delete(locale);
            }
        }
        const keys = this.keysDocument;
        if (this.keysDirty && keys) {
            await this.writeKeysDocument(keys);
            if (this.keysDocument === keys) {
                this.keysDirty = false;
            }
        }
    }

    // --- Named keys (developer-authored strings; `key:<name>` units in locale docs) ---

    public async loadKeys(): Promise<LocalizationKeysDocument> {
        if (this.keysDocument) {
            return this.keysDocument;
        }
        // Worded as `loadDocument` words a language's table, for the one surface that shows it: the
        // key field's "new key" form.
        const unreadable = (error: unknown) => new RendererError(
            describeDocumentReadFailure(describeUnreadableDocumentTitle("localization-keys"), error, translate),
            { cause: error },
        );
        let result: DocumentLoadResult<LocalizationKeysDocument>;
        try {
            result = await loadDocument(localizationKeysSpec, this.storage(), localizationKeysSpec.pathFor());
        } catch (error) {
            throw unreadable(error);
        }

        if (result.status === "corrupt") {
            const noticed = reportUnreadableDocument(this.getContext(), result);
            const error = unreadable(result.error);
            throw noticed ? markReportedToAuthor(error) : error;
        }

        const document = result.status === "missing" ? createEmptyLocalizationKeysDocument() : result.document;
        this.keysDocument = document;
        this.publishDesignTimeKeys();
        return document;
    }

    public getKeysIfLoaded(): LocalizationKeysDocument | undefined {
        return this.keysDocument ?? undefined;
    }

    public onKeysChanged(handler: (document: LocalizationKeysDocument) => void): () => void {
        return this.events.on("keysChanged", handler);
    }

    public setKey(name: string, definition: LocalizationKeyDefinition): LocalizationKeysDocument {
        if (!isValidLocalizationKeyName(name)) {
            // As the add-key row and the widget inspector's "new key" form both word it.
            throw new RendererError(translate("workspace.localization.table.invalidKeyName"));
        }
        const document = this.requireLoadedKeys();
        const entry: LocalizationKeyDefinition = {
            sourceText: definition.sourceText,
            ...(definition.note?.trim() ? { note: definition.note } : {}),
        };
        // Asked with the definition as it WOULD have been written - trimmed note and all - for the
        // reason `updateUnit` is asked with the entry rather than the patch: a receiving machine that
        // normalised for itself is a second reading of one gesture.
        if (this.opSink?.handle({ op: "set-key", name, definition: entry })) {
            return document;
        }
        return this.writeKey(document, name, entry);
    }

    /** Remove a named key. Its translations stay in the locale files (harmless orphans). */
    public removeKey(name: string): LocalizationKeysDocument {
        const document = this.requireLoadedKeys();
        if (!(name in document.keys)) {
            return document;
        }
        if (this.opSink?.handle({ op: "remove-key", name })) {
            return document;
        }
        return this.dropKey(document, name);
    }

    /** File one named key. The write itself, shared by the panel's path and the live applier's. */
    private writeKey(
        document: LocalizationKeysDocument,
        name: string,
        definition: LocalizationKeyDefinition,
    ): LocalizationKeysDocument {
        const next: LocalizationKeysDocument = {
            ...document,
            keys: { ...document.keys, [name]: definition },
        };
        this.keysDocument = next;
        this.keysDirty = true;
        this.scheduleAutoSave();
        this.publishDesignTimeKeys();
        this.events.emit("keysChanged", next);
        return next;
    }

    /** Take one named key out. The write itself, shared by both paths. */
    private dropKey(document: LocalizationKeysDocument, name: string): LocalizationKeysDocument {
        const keys = { ...document.keys };
        delete keys[name];
        const next: LocalizationKeysDocument = { ...document, keys };
        this.keysDocument = next;
        this.keysDirty = true;
        this.scheduleAutoSave();
        this.publishDesignTimeKeys();
        this.events.emit("keysChanged", next);
        return next;
    }

    // --- Exchange import (export assembly lives with the caller, which owns row context) ---

    /**
     * Apply parsed exchange rows to a locale document, whichever format they
     * were read from - CSV, XLIFF, PO and JSON all arrive here as the same rows.
     *
     * `currentSourceByUnit` maps every known unit id to its current source text.
     * Rows are anchored to the file's own source text when it carries one (so a
     * line whose source changed after the export derives "stale" naturally);
     * otherwise to the current source text.
     */
    public applyImportedRows(
        locale: string,
        rows: readonly TranslationExchangeRow[],
        currentSourceByUnit: ReadonlyMap<string, string>,
    ): TranslationImportSummary {
        const document = this.requireLoadedDocument(locale);
        const summary: TranslationImportSummary = { applied: 0, unchanged: 0, unknown: 0, skippedEmpty: 0 };
        const units = { ...document.units };
        /**
         * Only the entries this import actually changes, in the order the file named them.
         *
         * ⚠ **An import is ONE gesture and travels as one operation.** Sent as a run of
         * `set-translation`s it would draw a partly-imported library on every other screen, put
         * somebody else's edit in the middle of it, and cost the translator a press of undo per row
         * where the same import outside a session costs one. Collected rather than derived from
         * `units` afterwards because the rows the import left alone are not part of it.
         */
        const changed: { unitId: string; unit: LocalizationUnit }[] = [];
        for (const row of rows) {
            const currentSource = currentSourceByUnit.get(row.unitId);
            if (currentSource === undefined) {
                summary.unknown += 1;
                continue;
            }
            if (!row.target) {
                summary.skippedEmpty += 1;
                continue;
            }
            // A row that says "stale" is one this project exported and nobody
            // re-anchored: it is stored as translated against the source text
            // the file carries, which derives stale again if that text has since
            // moved on. Anything the file could not say becomes translated,
            // because a target arrived.
            const declared = normalizeExchangeStatus(row.status);
            const status: LocalizationUnitStatus =
                declared === "machine" || declared === "reviewed" ? declared : "translated";
            const unit: LocalizationUnit = {
                target: row.target,
                sourceHash: hashSourceText(row.source || currentSource),
                status,
                ...(row.note ? { note: row.note } : {}),
            };
            const existing = getLocalizationUnit(units, row.unitId);
            if (existing
                && existing.target === unit.target
                && existing.status === unit.status
                && existing.sourceHash === unit.sourceHash
                && (existing.note ?? "") === (unit.note ?? "")) {
                summary.unchanged += 1;
                continue;
            }
            setLocalizationUnit(units, row.unitId, unit);
            changed.push({ unitId: row.unitId, unit });
            summary.applied += 1;
        }
        if (summary.applied > 0) {
            if (!this.opSink?.handle({ op: "set-translations", locale, units: changed })) {
                this.writeUnits(locale, document, changed);
            }
        }
        // Reported whichever way it went. The summary is what the import DECIDED, and that is the
        // same either way; inside a session the entries land when the effect comes back, which is
        // the bargain every gesture on this seam makes.
        return summary;
    }

    /* --------------------------------------------------------------- the live-session seam */

    /** Send translation edits somewhere else, or take them back. Null restores ordinary behaviour. */
    public setOperationSink(sink: LocalizationOpSink | null): void {
        this.opSink = sink;
    }

    /** Every language the project declares translations for, in configuration order. */
    public listLocales(): readonly string[] {
        return this.getConfiguration().locales.map(entry => entry.code);
    }

    /**
     * Read every language's library into memory, and say which ones could be read.
     *
     * Called once, on the way into a live session, for the reason `LiveStoryPort.loadAll` is:
     * libraries are loaded lazily in an ordinary workspace - a language the author never opened has
     * no document here - and an applier is synchronous, so there is no moment later at which one
     * could be fetched. A language that could not be read is left out of the answer, and therefore
     * out of what the session carries and out of what the write boundary leaves writable; those
     * three have to be one set.
     */
    public async loadAllDocuments(): Promise<readonly string[]> {
        const loaded: string[] = [];
        for (const locale of this.listLocales()) {
            try {
                await this.loadDocument(locale);
                loaded.push(locale);
            } catch (error) {
                // Warned rather than fatal, for the reason the story port skips an unreadable
                // document: a session refused because one language's file is broken is worse than a
                // session that does not carry that language.
                console.warn(`[LocalizationService] could not read translations for ${locale}`, error);
            }
        }
        return loaded;
    }

    /** One language's entries as they stand, or null when this window does not hold them. */
    public unitsOf(locale: string): Readonly<Record<string, LocalizationUnit>> | null {
        return this.documents.get(locale)?.units ?? null;
    }

    /**
     * Apply one operation to the library, **without consulting the sink**.
     *
     * The other side of the seam: what a live session calls when an effect arrives and the table is
     * finally allowed to move.
     *
     * ⚠ **A language this window does not hold is a no-op rather than a throw.** An applier runs
     * inside the host reading a message, and one that threw would take the session down over one
     * document; the divergence guard is what catches it instead, on this very effect - the digest of
     * a library nobody holds is a value, not a missing answer, so the two copies are seen to have
     * parted company rather than quietly excused.
     */
    public applyLiveOp(op: LiveLocalizationOp | LiveLocalizationKeyOp): void {
        if (op.op === "set-key" || op.op === "remove-key") {
            this.applyLiveKeyOp(op);
            return;
        }
        const document = this.documents.get(op.locale);
        if (!document) {
            console.warn(`[LocalizationService] no translations loaded for ${op.locale}; effect not applied`);
            return;
        }
        switch (op.op) {
            case "set-translation":
                this.writeUnits(op.locale, document, [{ unitId: op.unitId, unit: op.unit }]);
                return;
            case "set-translations":
                this.writeUnits(op.locale, document, op.units);
                return;
            default: {
                // A verb with no applier would otherwise be a silent no-op: the effect lands on every
                // other machine in the room and not on this one, and nothing says so until a digest
                // disagrees one message later.
                const unapplied: never = op;
                throw new RendererError(`No applier for live translation operation: ${JSON.stringify(unapplied)}`);
            }
        }
    }

    /**
     * Apply one named-key operation, **without consulting the sink**.
     *
     * ⚠ A registry this window does not hold is a warning rather than a throw, with the translations
     * above: an applier runs inside reading a message, and one that threw would take the session down
     * over one string. The divergence guard catches it on this very effect instead - a key that is
     * not there has a digest of its own.
     */
    private applyLiveKeyOp(op: LiveLocalizationKeyOp): void {
        const document = this.keysDocument;
        if (!document) {
            console.warn("[LocalizationService] the named-key registry is not loaded; effect not applied");
            return;
        }
        switch (op.op) {
            case "set-key":
                if (!isValidLocalizationKeyName(op.name)) {
                    // The rule `setKey` holds a name to before it sends one, asked again of a name
                    // that arrived: the Team server's applier files no other, so neither does this.
                    console.warn("[LocalizationService] that is not a name a key can have; effect not applied");
                    return;
                }
                this.writeKey(document, op.name, op.definition);
                return;
            case "remove-key":
                if (Object.hasOwn(document.keys, op.name)) {
                    this.dropKey(document, op.name);
                }
                return;
            default: {
                const unapplied: never = op;
                throw new RendererError(`No applier for live key operation: ${JSON.stringify(unapplied)}`);
            }
        }
    }

    /**
     * Read the named-key registry, and say whether this window holds it.
     *
     * Called on the way into a live session, for `loadAllDocuments`' reason: appliers are
     * synchronous, so a registry that is not in memory when the session starts is one no effect can
     * ever reach - and what could be read is what the session carries and what the write boundary
     * leaves writable, which have to be one set.
     */
    public async loadKeysForLive(): Promise<boolean> {
        try {
            await this.loadKeys();
            return true;
        } catch (error) {
            // Warned rather than fatal, with a language whose library will not parse: a session
            // refused because the key registry is broken is worse than one that does not carry it.
            console.warn("[LocalizationService] could not read the named-key registry for the session", error);
            return false;
        }
    }

    /** Every named key as it stands, or null when this window does not hold the registry. */
    public keysIfLoaded(): Readonly<Record<string, LocalizationKeyDefinition>> | null {
        return this.keysDocument?.keys ?? null;
    }

    // --- Extraction & progress ---

    public extractRows(document: StoryDocument): StoryTranslationRow[] {
        return extractStoryTranslationRows(document);
    }

    public computeProgress(rows: readonly TranslatableUnitRef[], locale: string): LocalizationProgress {
        return computeLocalizationProgress(rows, this.documents.get(locale));
    }

    // --- Internals ---

    /** What the author calls a language: the name it was declared with, or its code when it has none. */
    private localeDisplayName(locale: string): string {
        return localeDisplayNameIn(this.getConfiguration(), locale);
    }

    /**
     * Refuse a language the project does not declare. Reached by a panel acting on a row the list
     * has since dropped - an export or an import started from a menu opened before the language was
     * removed - so it is worded for the author like the refusals above.
     */
    private assertKnownLocale(locale: string): void {
        if (!isValidLocaleCode(locale)) {
            throw new RendererError(translate("workspace.localization.panel.invalidCode"));
        }
        if (!this.getConfiguration().locales.some(entry => entry.code === locale)) {
            throw new RendererError(translate("workspace.localization.panel.languageGone"));
        }
    }

    /**
     * The language's document, or the refusal an author sees when it is not in memory.
     *
     * Two ways to get here, and the table and the import both print what is thrown: the language
     * has left the list (removed here, by a collaborator, or by a restored version), or its file
     * could not be read - the save-status surface has said so already.
     */
    private requireLoadedDocument(locale: string): LocalizationDocument {
        // Asked first: a removed language's document can still be held while its last save is owed,
        // and an edit to it then would be written into a language the project no longer has.
        if (!this.getConfiguration().locales.some(entry => entry.code === locale)) {
            throw new RendererError(translate("workspace.localization.panel.languageGone"));
        }
        const document = this.documents.get(locale);
        if (document) {
            return document;
        }
        throw new RendererError(translate("workspace.shell.save.refusedUnreadable", {
            name: translate("workspace.shell.save.stores.localization"),
        }));
    }

    /**
     * The key registry, or the refusal an author sees when it is not in memory. That happens when the
     * registry could not be read - the save-status surface has said so already - and the translation
     * table's add-key row then shows this, so it is the store's sentence rather than an assertion.
     */
    private requireLoadedKeys(): LocalizationKeysDocument {
        if (!this.keysDocument) {
            throw new RendererError(translate("workspace.shell.save.refusedUnreadable", {
                name: translate("workspace.shell.save.stores.localization"),
            }));
        }
        return this.keysDocument;
    }

    private async writeKeysDocument(document: LocalizationKeysDocument): Promise<void> {
        await saveDocument(localizationKeysSpec, this.storage(), localizationKeysSpec.pathFor(), document);
    }

    private scheduleAutoSave(): void {
        this.autoSaver.schedule();
    }

    private async writeDocument(document: LocalizationDocument): Promise<void> {
        await saveDocument(localizationDocumentSpec, this.storage(), this.getDocumentPath(document.locale), document);
    }

    /**
     * Project-relative, and built by the spec rather than by `ProjectNameConvention`, so the path a
     * document is saved to is the same path the document registry resolves back to a spec.
     */
    private getDocumentPath(locale: string): string {
        if (!isValidLocaleCode(locale)) {
            throw new RendererError(translate("workspace.localization.panel.invalidCode"));
        }
        return localizationDocumentSpec.pathFor({ locale });
    }

    private storage(): DocumentStorage {
        return createProjectDocumentStorage(this.getContext(), storeWrite("workspace.shell.save.stores.localization", "retried"));
    }

    private getProjectService(): ProjectService {
        return this.getContext().services.get<ProjectService>(Services.Project);
    }
}
