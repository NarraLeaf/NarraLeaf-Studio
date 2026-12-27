/**
 * Voice sidebar panel: coarse management of the game's voice languages
 * (autonym display names + per-language coverage of spoken lines) and the entry
 * point into each voice table. Studio imports audio — it never records — so the
 * panel is deliberately small: a language row shows only its name, code, and
 * coverage; every action lives behind a single "more" menu; inputs appear only
 * on demand. Modelled on the Localization panel.
 * Comments in English per project convention.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Ellipsis, Plus, RotateCcw } from "lucide-react";
import type { PanelComponentProps } from "../types";
import { ContextMenu, Progress, Switch, type ContextMenuDef } from "@/lib/components/elements";
import { useWorkspace } from "../../context";
import { freezeContextMenuRows, isFreezeBlocking, useFreezeGuard } from "../../components/ui/freezeGuard";
import { getProjectWriteFreeze } from "@/lib/app/writeFreeze";
import { voiceDocumentFreezeScope } from "../localization/localizationFreezeScopes";

/**
 * The voice locale menu rows that keep working under ANY freeze: the two exports.
 *
 * They write a CSV to a path the author picks, which is outside the project - the freeze is about the
 * project, not about the author's desktop. Importing audio and Remove Language write documents no
 * freeze exempts and are off.
 *
 * ⚠ Folding a recording script back in is not here and is not always off either: it writes one
 * language's takes, which a live session leaves writable. See where this is used.
 */
const FREEZE_READ_ONLY_VOICE_MENU_IDS: ReadonlySet<string> = new Set(["export-script", "export-pickup", "assign-language"]);
import { useLanguageAssignment } from "../team/TeamLanguageAssign";
import { useRegistry } from "../../registry";
import { useTranslation } from "@/lib/i18n";
import { Services } from "@/lib/workspace/services/services";
import { VoiceService } from "@/lib/workspace/services/voice/VoiceService";
import { deriveVoiceUnitState, type VoiceProgress } from "@/lib/workspace/services/voice/voiceModel";
import {
    buildRecordingScriptRows,
    buildVoiceNameKeyMap,
    planTakeReplacements,
    voiceLineSpeaker,
    withSceneIndices,
    type VoiceScriptEntry,
} from "@/lib/workspace/services/voice/voiceScript";
import type { StoryTranslationRow } from "@/lib/workspace/services/localization/localizationModel";
import { LocalizationService } from "@/lib/workspace/services/localization/LocalizationService";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { ProjectService } from "@/lib/workspace/services/core/ProjectService";
import { AssetsService, REPLACE_REFUSED_IN_SESSION } from "@/lib/workspace/services/core/AssetsService";
import { FileSystemService } from "@/lib/workspace/services/core/FileSystem";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { appPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { DEFAULT_VOICE_NAMING_PATTERN, isValidLocaleCode, type VoiceConfiguration } from "@shared/types/voice";
import { localeAutonym as autonymFor } from "@shared/types/localization";
import { parseVoiceCsv, serializeVoiceCsv, voiceCsvLocaleFor } from "@shared/utils/voiceCsv";
import { matchKeyForFilename, VOICE_NAME_TOKENS } from "@shared/utils/voiceNaming";
import { readAudioDuration } from "@/lib/workspace/services/voice/audioDuration";
import { createVoiceEditorTab } from "./openVoiceEditorTab";
import { getVoiceEditorTabId } from "./voiceEditorTabId";
import { closeEditorTabsWhere } from "../../registry/closeEditorTabsWhere";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import { basename } from "@shared/utils/path";
import { describeFileWriteFailure } from "@/lib/workspace/services/core/writeFailureReason";
import { itemWrite } from "@/lib/workspace/services/autosave/writeReport";
import {
    describeAssetImportRefusal,
    describeExchangeProblem,
    describeImportFailure,
    fileLevelProblem,
    importReadFailureReason,
    describeReplaceNotKept,
    summarizeImportFailures,
    summarizeSkippedEntries,
} from "@/lib/workspace/assets/importFailure";
import type { ExchangeProblem } from "@shared/utils/exchangeProblem";
import type { TranslationKey } from "@shared/i18n";

/** Where a skipped recording-script row sits, for listing them in file order; unplaced ones last. */
function skippedRowOf(problem: ExchangeProblem): number {
    return "at" in problem && problem.at && "row" in problem.at ? problem.at.row : Number.MAX_SAFE_INTEGER;
}

/** Audio containers offered in the batch-import file picker. */
const AUDIO_IMPORT_EXTENSIONS = ["mp3", "wav", "ogg", "oga", "opus", "aac", "m4a", "flac", "weba"];

/** One voiceable line (spoken narration/dialogue) — feeds coverage. */
type PanelRow = {
    unitId: string;
    sourceText: string;
};

/** Which language row's "more" menu is open, and where to place it. */
type LocaleMenuState = {
    code: string;
    displayName: string;
    position: { x: number; y: number };
};

const INPUT_CLASS =
    "h-7 min-w-0 flex-1 rounded-md border border-edge bg-surface-raised px-2 text-xs text-fg outline-none placeholder:text-fg-subtle focus:border-primary/50";

const GHOST_ROW_CLASS =
    "flex h-7 w-full items-center justify-center gap-1 rounded-md border border-dashed border-edge text-2xs text-fg-subtle transition-colors hover:border-edge-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-40";

/** The pattern tokens, spelled the way an author types them. */
const NAMING_TOKEN_HINT = VOICE_NAME_TOKENS.filter(token => token !== "unitId").map(token => `{${token}}`).join(" ");

export function VoicePanel({ panelId }: PanelComponentProps) {
    const { context, isInitialized } = useWorkspace();
    const { openEditorTab } = useRegistry();
    const { t, tn, locale: interfaceLocale } = useTranslation();
    // Adding and removing a voice language write `.nlproj`, and importing audio writes the asset
    // library; no partial freeze exempts either. Auditioning, switching locale and exporting a
    // recording script write nothing at all.
    const freeze = useFreezeGuard();
    const [localeMenu, setLocaleMenu] = useState<LocaleMenuState | null>(null);
    /**
     * Folding a recording script back in, which writes ONE language's takes and nothing else.
     *
     * Its own guard because a live session carries that document. ⚠ **Importing AUDIO is not here**,
     * and the line between them is what each one writes rather than what it is called: audio lands
     * in the asset library, which a session does not carry, so that row stays off under any freeze.
     */
    const scriptFreeze = useFreezeGuard(localeMenu ? voiceDocumentFreezeScope(localeMenu.code) : undefined);

    const voiceService = useMemo(
        () => (context && isInitialized ? context.services.get<VoiceService>(Services.Voice) : null),
        [context, isInitialized],
    );
    const storyService = useMemo(
        () => (context && isInitialized ? context.services.get<StoryService>(Services.Story) : null),
        [context, isInitialized],
    );
    const uiService = useMemo(
        () => (context && isInitialized ? context.services.get<UIService>(Services.UI) : null),
        [context, isInitialized],
    );
    const characterService = useMemo(
        () => (context && isInitialized ? context.services.get<CharacterService>(Services.Character) : null),
        [context, isInitialized],
    );
    const localizationService = useMemo(
        () => (context && isInitialized ? context.services.get<LocalizationService>(Services.Localization) : null),
        [context, isInitialized],
    );
    const projectService = useMemo(
        () => (context && isInitialized ? context.services.get<ProjectService>(Services.Project) : null),
        [context, isInitialized],
    );

    const [config, setConfig] = useState<VoiceConfiguration | null>(null);
    const [rows, setRows] = useState<PanelRow[] | null>(null);
    const [coverage, setCoverage] = useState<{
        rows: PanelRow[];
        config: VoiceConfiguration;
        tick: number;
        byLocale: Record<string, VoiceProgress>;
    } | null>(null);
    const [refreshTick, setRefreshTick] = useState(0);

    // Add-language inline form (collapsed by default; the panel shows no idle inputs).
    const [addingLocale, setAddingLocale] = useState(false);
    const [codeDraft, setCodeDraft] = useState("");
    const [nameDraft, setNameDraft] = useState("");
    const [nameDraftTouched, setNameDraftTouched] = useState(false);

    useEffect(() => {
        if (!voiceService) {
            return;
        }
        const read = () => setConfig(voiceService.getConfiguration());
        read();
        const offVoice = voiceService.onConfigChanged(setConfig);
        const offProject = projectService?.onConfigChanged(() => { read(); setRefreshTick(tick => tick + 1); });
        return () => { offVoice(); offProject?.(); };
    }, [voiceService, projectService]);

    // Every line of the project an actor records, in narrative order — the coverage denominator for
    // each voice language.
    //
    // Re-runs when choice voicing is switched: it decides which rows are script at all, so the
    // denominator is wrong until the walk happens again.
    //
    // Cached per story and re-extracted one story at a time. A document change used to re-read and
    // re-walk EVERY story in the project, and a document change is what the story editor emits while
    // an author types - so a full-project scan ran on every keystroke, then fanned out into a
    // coverage recount per voice language.
    useEffect(() => {
        if (!storyService || !voiceService) {
            return;
        }
        let disposed = false;
        const byStory = new Map<string, PanelRow[] | null>();
        const revisions = new Map<string, number>();

        const publish = () => {
            if (disposed) {
                return;
            }
            // Rebuilt from the story order rather than from map insertion order, so a re-extracted
            // story stays where it was rather than jumping to the end of the coverage denominator.
            const collected: PanelRow[] = [];
            for (const entry of storyService.listStories()) {
                const storyRows = byStory.get(entry.id);
                if (!storyRows) {
                    setRows(null);
                    return;
                }
                collected.push(...storyRows);
            }
            setRows(collected);
        };

        const extract = async (storyId: string): Promise<void> => {
            const revision = (revisions.get(storyId) ?? 0) + 1;
            revisions.set(storyId, revision);
            byStory.delete(storyId);
            publish();
            try {
                const document = await storyService.loadStory(storyId);
                if (disposed || revisions.get(storyId) !== revision) return;
                byStory.set(storyId, voiceService.extractRows(document).map(row => ({
                    unitId: row.unitId,
                    sourceText: row.sourceText,
                })));
            } catch {
                if (!disposed && revisions.get(storyId) === revision) byStory.set(storyId, null);
            }
        };

        const rebuildAll = async (): Promise<void> => {
            const ids = storyService.listStories().map(entry => entry.id);
            for (const id of ids) {
                if (!byStory.has(id) || byStory.get(id) === null) {
                    await extract(id);
                }
            }
            const currentIds = new Set(storyService.listStories().map(entry => entry.id));
            for (const id of revisions.keys()) {
                if (!currentIds.has(id)) {
                    byStory.delete(id);
                    revisions.set(id, (revisions.get(id) ?? 0) + 1);
                }
            }
            publish();
        };

        void rebuildAll();
        const unsubscribeLibrary = storyService.onLibraryChanged(() => void rebuildAll());
        const unsubscribeDocument = storyService.onDocumentChanged(event => {
            void extract(event.storyId).then(publish);
        });
        return () => {
            disposed = true;
            unsubscribeLibrary();
            unsubscribeDocument();
        };
        // The flag rather than the whole config: naming pattern and cast edits do not change which
        // rows are voiceable, and re-walking every story on each of them is what this effect's
        // per-story cache exists to avoid.
    }, [storyService, voiceService, config?.voiceChoices]);

    // Per-language coverage; recomputed when rows, config, or any assignment changes.
    useEffect(() => {
        if (!voiceService || !config || !rows) return;
        let disposed = false;
        void (async () => {
            const next: Record<string, VoiceProgress> = {};
            for (const locale of config.voicedLocales) {
                try {
                    await voiceService.loadDocument(locale.code);
                    // Coverage is measured against the text this language's actor reads, so its
                    // translation table has to be in memory before the (synchronous) count runs.
                    await voiceService.loadLineTexts(locale.code);
                    next[locale.code] = voiceService.computeProgress(rows, locale.code);
                } catch {
                    // Skip broken locale files; the row simply shows no coverage.
                }
            }
            if (!disposed) {
                setCoverage({ rows, config, tick: refreshTick, byLocale: next });
            }
        })();
        return () => {
            disposed = true;
        };
    }, [voiceService, config, rows, refreshTick]);

    useEffect(() => {
        if (!voiceService) {
            return;
        }
        return voiceService.onDocumentChanged(() => setRefreshTick(tick => tick + 1));
    }, [voiceService]);

    useEffect(() => {
        const refresh = () => setRefreshTick(tick => tick + 1);
        const offDocument = localizationService?.onDocumentChanged(refresh);
        const offConfig = localizationService?.onConfigChanged(refresh);
        return () => { offDocument?.(); offConfig?.(); };
    }, [localizationService]);

    const handleCodeDraftChange = useCallback((value: string) => {
        setCodeDraft(value);
        if (!nameDraftTouched) {
            setNameDraft(value.trim() ? autonymFor(value.trim()) : "");
        }
    }, [nameDraftTouched]);

    const cancelAddLocale = useCallback(() => {
        setAddingLocale(false);
        setCodeDraft("");
        setNameDraft("");
        setNameDraftTouched(false);
    }, []);

    const handleAddLocale = useCallback(async () => {
        if (!voiceService) {
            return;
        }
        const code = codeDraft.trim();
        if (!isValidLocaleCode(code)) {
            uiService?.showNotification(t("workspace.voice.panel.invalidCode"), "warning");
            return;
        }
        try {
            await voiceService.addLocale({ code, displayName: nameDraft.trim() || autonymFor(code) });
            cancelAddLocale();
        } catch (error) {
            uiService?.showError(error instanceof Error ? error : String(error));
        }
    }, [voiceService, uiService, codeDraft, nameDraft, cancelAddLocale, t]);

    const handleRemoveLocale = useCallback(async (code: string, displayName: string) => {
        if (!voiceService || !uiService) {
            return;
        }
        const confirmed = await uiService.showDestructiveConfirm(
            t("workspace.voice.panel.removeConfirm", { name: displayName }),
            t("workspace.voice.panel.removeConfirmDetail"),
            t("common.remove"),
        );
        if (!confirmed) {
            return;
        }
        try {
            await voiceService.removeLocale(code);
            // The language's voice table goes with it, as the translation table does.
            closeEditorTabsWhere(uiService, tabId => tabId === getVoiceEditorTabId(code));
        } catch (error) {
            uiService.showError(error instanceof Error ? error : String(error));
        }
    }, [voiceService, uiService, t]);

    const commitNamingPattern = useCallback((value: string) => {
        const next = value.trim() || DEFAULT_VOICE_NAMING_PATTERN;
        if (!voiceService || next === (config?.namingPattern ?? DEFAULT_VOICE_NAMING_PATTERN)) {
            return;
        }
        void voiceService.updateConfiguration(current => ({ ...current, namingPattern: next }))
            .catch(error => uiService?.showError(error instanceof Error ? error : String(error)));
    }, [voiceService, config, uiService]);

    const commitVoiceChoices = useCallback((next: boolean) => {
        if (!voiceService) {
            return;
        }
        void voiceService.updateConfiguration(current => ({ ...current, voiceChoices: next }))
            .catch(error => uiService?.showError(error instanceof Error ? error : String(error)));
    }, [voiceService, uiService]);

    const handleOpenTable = useCallback((code: string, displayName: string) => {
        openEditorTab(createVoiceEditorTab(code, displayName));
    }, [openEditorTab]);

    // This feeds `{character}` in the recording filename as well as the script's speaker column, so
    // it is the project's word for narration and options rather than the interface's: the same
    // project has to export, and match back, the same names in every Studio.
    const speakerNameFor = useCallback((row: StoryTranslationRow) => voiceLineSpeaker(
        row,
        characterId => characterService?.getCharacter(characterId)?.profile.getName(),
        localizationService?.getConfiguration().sourceLocale,
    ), [characterService, localizationService]);

    // Gather every voiceable line across all stories as recording-script entries
    // (speaker resolved, 1-based index within each scene). On-demand — the
    // coverage rows above stay lean.
    //
    // Per voice language, because the line an actor records is the line in THEIR language: the
    // script a Japanese booth is handed has to be the Japanese text, not the authored source.
    const gatherEntries = useCallback(async (locale: string): Promise<VoiceScriptEntry[]> => {
        if (!storyService || !voiceService) {
            return [];
        }
        await voiceService.loadLineTexts(locale);
        const flat: (VoiceScriptEntry & { sceneId: string })[] = [];
        for (const entry of storyService.listStories()) {
            const document = await storyService.loadStory(entry.id);
            for (const row of voiceService.extractRows(document)) {
                flat.push({
                    unitId: row.unitId,
                    sceneId: row.sceneId,
                    sceneName: row.sceneName,
                    indexInScene: 0,
                    ...speakerNameFor(row),
                    sourceText: voiceService.getLineText(locale, row.unitId, row.sourceText),
                });
            }
        }
        return withSceneIndices(flat).map(({ sceneId: _sceneId, ...entry }) => entry);
    }, [storyService, voiceService, speakerNameFor]);

    const writeCsvToChosenFile = useCallback(async (defaultName: string, csv: string): Promise<boolean> => {
        if (!context) {
            return false;
        }
        const selection = await appPrivilegedFacade.fs.selectSaveFile(defaultName, ["csv"]);
        if (!selection.success || !selection.data.ok) {
            // The dialog's own failure is for the log; it is English and says nothing to act on.
            console.warn("[voice] the save dialog failed", selection);
            throw new Error(t("workspace.shell.fileDialogFailed"));
        }
        const targetPath = selection.data.data;
        if (!targetPath) {
            return false;
        }
        const filesystem = context.services.get<FileSystemService>(Services.FileSystem);
        // Reported here, where the author asked for it, by the name they gave the file - the
        // save-status surface only logs it. Never the system's message, which is English and
        // quotes the whole path.
        const result = await filesystem.write(
            targetPath,
            "﻿" + csv,
            "utf-8",
            itemWrite(basename(targetPath), "workspace.shell.save.stores.voice", "handledByWriter"),
        );
        if (!result.ok) {
            throw new Error(describeFileWriteFailure(basename(targetPath), result.error, t));
        }
        uiService?.showNotification(t("workspace.voice.panel.exportDone", { path: targetPath }), "success");
        return true;
    }, [context, uiService, t]);

    const handleExportScript = useCallback(async (code: string, pickupOnly: boolean) => {
        if (!voiceService || !config) {
            return;
        }
        try {
            const entries = await gatherEntries(code);
            const document = await voiceService.loadDocument(code);
            const selected = pickupOnly
                ? entries.filter(entry => deriveVoiceUnitState(document?.units[entry.unitId], entry.sourceText) === "stale")
                : entries;
            if (pickupOnly && selected.length === 0) {
                uiService?.showNotification(t("workspace.voice.panel.pickupEmpty"), "info");
                return;
            }
            // Headers and status words in the interface language, the one this panel and F1 name them in.
            const csv = serializeVoiceCsv(
                buildRecordingScriptRows(selected, config.namingPattern, code, document),
                voiceCsvLocaleFor(interfaceLocale),
            );
            await writeCsvToChosenFile(`${code}-voice-${pickupOnly ? "pickup" : "script"}.csv`, csv);
        } catch (error) {
            uiService?.showError(error instanceof Error ? error : String(error));
        }
    }, [voiceService, config, gatherEntries, writeCsvToChosenFile, uiService, t, interfaceLocale]);

    /** Fill in take lengths after a batch link. Best-effort and unattended - a file that will not decode is skipped. */
    const measureDurations = useCallback(async (
        code: string,
        takes: readonly { unitId: string; sourceText: string; assetId: string }[],
    ): Promise<void> => {
        if (!voiceService || !context || takes.length === 0) {
            return;
        }
        const assetsService = context.services.get<AssetsService>(Services.Assets);
        for (const take of takes) {
            const asset = assetsService.getAssets()[AssetType.Audio]?.[take.assetId];
            if (!asset) {
                continue;
            }
            // Read now: the record is updated in place, so `asset.hash` after the read is the hash
            // of whatever is there by then.
            const hashAtRead = asset.hash;
            const result = await assetsService.fetch(asset);
            if (!result.success) {
                continue;
            }
            const duration = await readAudioDuration(new Uint8Array((result.data as { data: Uint8Array }).data));
            // An undo that landed while this was reading has put other bytes in the take, or taken
            // the take out; a length measured from the file it replaced belongs to neither.
            const now = assetsService.getAssets()[AssetType.Audio]?.[take.assetId];
            const current = voiceService.getDocumentIfLoaded(code)?.units[take.unitId];
            if (!now || now.hash !== hashAtRead || current?.assetId !== take.assetId
                || !voiceService.getConfiguration().voicedLocales.some(locale => locale.code === code)
                || isFreezeBlocking(getProjectWriteFreeze()?.reason ?? null, voiceDocumentFreezeScope(code))) {
                continue;
            }
            if (duration !== undefined) {
                voiceService.updateUnit(code, take.unitId, take.sourceText, { duration });
            }
        }
        await voiceService.flushPendingChanges();
    }, [voiceService, context]);

    /**
     * Fold a filled-in recording script back into the library: the director's notes and approvals.
     *
     * The export side has existed since the module shipped; this is the return leg it never had, so
     * everything a booth or a director wrote in the spreadsheet had to be retyped by hand.
     *
     * Frozen projects are refused before the picker rather than at the save: the notes and approvals
     * in that file are somebody's afternoon, and a dialog that takes it and drops it silently is
     * worse than one that never opened.
     */
    const handleImportScript = useCallback(async (code: string) => {
        if (!voiceService || !context || scriptFreeze.frozen) {
            return;
        }
        try {
            const selection = await appPrivilegedFacade.fs.selectFile(["csv"], false);
            if (!selection.success || !selection.data.ok || selection.data.data.length === 0) {
                return;
            }
            const filePath = selection.data.data[0];
            const filesystem = context.services.get<FileSystemService>(Services.FileSystem);
            // Named by the file's name and why, in the author's terms: the read's own message is
            // English and quotes the whole path, and the parser answers in codes.
            const read = await filesystem.read(filePath, "utf-8");
            if (!read.ok) {
                console.warn("[voice] could not read the recording script", read.error);
                throw new Error(describeImportFailure(filePath, importReadFailureReason(read.error.code, t), t));
            }
            const parsed = parseVoiceCsv(String(read.data));
            if (parsed.rows.length === 0) {
                throw new Error(describeImportFailure(
                    filePath,
                    describeExchangeProblem(fileLevelProblem(parsed.problems), t),
                    t,
                ));
            }
            await voiceService.loadDocument(code);
            const { skipped: unapplied, ...summary } = voiceService.applyImportedRows(code, parsed.rows);
            await voiceService.flushPendingChanges();
            uiService?.showNotification(t("workspace.voice.panel.importScriptCounts", {
                ...summary,
                applied: tn("workspace.voice.panel.scriptRowCount", summary.applied),
            }), "success");
            // The rows that went nowhere, by their row in the file and why: the ones with no ID the
            // parser passed over, and the ones whose note or approval had no take to attach to. The
            // summary only counted the second kind, and never mentioned the first at all.
            const skipped = [...parsed.problems, ...unapplied]
                .sort((a, b) => skippedRowOf(a) - skippedRowOf(b));
            if (skipped.length > 0) {
                uiService?.showNotification(
                    tn("workspace.voice.panel.importScriptSkipped", skipped.length),
                    "warning",
                    { detail: summarizeSkippedEntries(skipped, t) },
                );
            }
            setRefreshTick(tick => tick + 1);
        } catch (error) {
            uiService?.showError(error instanceof Error ? error : String(error));
        }
    }, [voiceService, context, scriptFreeze.frozen, uiService, t, tn]);

    /**
     * Take a booth's folder of clips into the library and link each one to the line it belongs to.
     *
     * The freeze is answered before the picker opens, not after the copy: this is a hundreds-of-files
     * import, and the menu row it hangs off is a row the author may have opened before a session
     * started. Copying a folder of takes into the library and then discovering the library would not
     * take them is the refusal this arrives ahead of.
     */
    const handleImportAudio = useCallback(async (code: string) => {
        if (!voiceService || !context || !config || freeze.frozen) {
            return;
        }
        try {
            const selection = await appPrivilegedFacade.fs.selectFile(AUDIO_IMPORT_EXTENSIONS, true);
            if (!selection.success || !selection.data.ok || selection.data.data.length === 0) {
                return;
            }
            const paths = selection.data.data;
            const document = await voiceService.loadDocument(code);
            const keyMap = buildVoiceNameKeyMap(await gatherEntries(code), config.namingPattern, code);
            const assetsService = context.services.get<AssetsService>(Services.Assets);
            const library = assetsService.getAssets()[AssetType.Audio] ?? {};
            // A pickup comes back under its line's name, the name the take it replaces already has.
            // Imported as a new asset it would leave `…-1.wav` linked and the old take linked to
            // nothing, so the author is offered to put the new file in the old take's place.
            const plan = planTakeReplacements(paths, keyMap, document.units, assetId => Boolean(library[assetId]));
            let replacements = plan.replacements;
            if (replacements.length > 0) {
                const choice = await uiService?.dialogs.showAndWait<"import" | "replace">({
                    title: t("workspace.voice.panel.replaceTakesTitle"),
                    message: tn("workspace.voice.panel.replaceTakesMessage", replacements.length),
                    content: <p className="text-sm text-fg-muted">{t("workspace.voice.panel.replaceTakesDetail")}</p>,
                    buttons: [
                        { label: t("common.cancel"), primary: true },
                        { label: t("workspace.voice.panel.replaceTakesImport"), result: "import" },
                        { label: t("workspace.voice.panel.replaceTakesReplace"), danger: true, result: "replace" },
                    ],
                    closable: true,
                });
                if (choice === undefined) {
                    return;
                }
                if (choice === "import") {
                    replacements = [];
                }
            }
            const importPaths = replacements.length > 0 ? plan.imports : paths;
            // What the import does to the library - the takes it writes over, the files it brings in -
            // kept for the one undo step it leaves. Null in a live session, which takes no such step.
            const change = assetsService.beginLibraryChange();
            let recorded = false;
            try {
                // Every take about to be written over is copied aside first, all of them before any is
                // written: one that cannot be copied stops the import with nothing replaced.
                if (change && replacements.length > 0) {
                    const kept = await change.keep(replacements.flatMap(replacement => {
                        const take = library[replacement.assetId];
                        return take ? [take] : [];
                    }));
                    if (!kept.ok) {
                        throw new Error(describeReplaceNotKept(kept.name, kept.refusal, t));
                    }
                }
                let linked = 0;
                let unmatched = 0;
                /** The files that did not become assets, by name and why - the booth's to fix and resend. */
                const failures: { path: string; reason: string | null }[] = [];
                const measured: { unitId: string; sourceText: string; assetId: string }[] = [];
                const importResult = importPaths.length > 0
                    ? await assetsService.importFromPaths(AssetType.Audio, importPaths)
                    : { success: true as const, data: [] };
                if (!importResult.success) {
                    // The importer's own sentence is for the log: English, and it names paths.
                    console.warn("[voice] the audio import failed", importResult.error);
                    throw new Error(t("workspace.voice.panel.importFailed"));
                }
                change?.noteImported(importResult.data.flatMap(result => (result.success && result.data ? [result.data] : [])));
                importResult.data.forEach((result, index) => {
                    if (!result.success) {
                        console.warn(`[voice] could not import ${importPaths[index]}`, result.error);
                        failures.push({ path: importPaths[index], reason: describeAssetImportRefusal(result.refusal, t) });
                        return;
                    }
                    const hit = keyMap.get(matchKeyForFilename(importPaths[index]));
                    if (!hit) {
                        unmatched += 1;
                        return;
                    }
                    voiceService.updateUnit(code, hit.unitId, hit.sourceText, { assetId: result.data.id });
                    measured.push({ unitId: hit.unitId, sourceText: hit.sourceText, assetId: result.data.id });
                    linked += 1;
                });
                for (const replacement of replacements) {
                    const replaced = await assetsService.replaceAssetContent(library[replacement.assetId], replacement.path);
                    if (!replaced.success) {
                        console.warn(`[voice] could not replace a take with ${replacement.path}`, replaced.error);
                        change?.forget(replacement.assetId);
                        failures.push({
                            path: replacement.path,
                            reason: describeAssetImportRefusal(replaced.refusal, t)
                                ?? (replaced.code === REPLACE_REFUSED_IN_SESSION ? replaced.error ?? null : null),
                        });
                        continue;
                    }
                    change?.replaced(replacement.assetId);
                    // The same asset, so the line keeps its link; relinking it stamps the line's text as
                    // the one this take was recorded against, which is what clears 待更新.
                    voiceService.updateUnit(code, replacement.unitId, replacement.sourceText, { assetId: replacement.assetId });
                    measured.push({ unitId: replacement.unitId, sourceText: replacement.sourceText, assetId: replacement.assetId });
                    linked += 1;
                }
                // One step for the whole import, on the project's stack: the lines it linked, the takes
                // it wrote over, the files it brought in. `document` is the language as it was read
                // before any of that. The step owns `change` from here on, recorded or not.
                if (change) {
                    voiceService.recordTakesEdit(
                        code,
                        [...new Set(measured.map(take => take.unitId))]
                            .map(unitId => ({ unitId, unit: document.units[unitId] ?? null })),
                        { key: "workspace.history.entry.importAudio" as TranslationKey },
                        change,
                    );
                    recorded = true;
                }
                await voiceService.flushPendingChanges();
                // The count alone said "3 failed" and left the author to find out which three and why;
                // the detail names them, which is what the booth has to be told.
                uiService?.showNotification(
                    t("workspace.voice.panel.importCounts", {
                        linked: tn("workspace.voice.panel.takeCount", linked),
                        unmatched,
                        failed: failures.length,
                    }),
                    failures.length > 0 ? "warning" : "success",
                    failures.length > 0 ? { detail: summarizeImportFailures(failures, t) } : undefined,
                );
                setRefreshTick(tick => tick + 1);
                // Lengths trail the import rather than gating it: a booth hands back hundreds of files
                // at once and nobody should watch a spinner decode headers to learn the takes are linked.
                void measureDurations(code, measured).catch(error => console.warn("[voice] could not measure the takes", error));
            } finally {
                if (change && !recorded) {
                    // An import that stopped before its step was left takes back what it had already
                    // written or brought in, so a failed import leaves the library as it found it.
                    await change.undo().catch(error => {
                        console.warn("[voice] could not take back a failed import", error);
                    });
                    change.dispose();
                }
            }
        } catch (error) {
            uiService?.showError(error instanceof Error ? error : String(error));
        }
    }, [voiceService, context, config, freeze.frozen, gatherEntries, uiService, t, tn, measureDurations]);

    const assignment = useLanguageAssignment("voice");
    const localeMenuItems = useMemo<ContextMenuDef>(() => {
        if (!localeMenu) {
            return [];
        }
        const { code, displayName } = localeMenu;
        return [
            {
                id: "export-script",
                label: t("workspace.voice.panel.exportScript"),
                onClick: () => void handleExportScript(code, false),
            },
            {
                id: "export-pickup",
                label: t("workspace.voice.panel.exportPickup"),
                onClick: () => void handleExportScript(code, true),
            },
            {
                id: "import-audio",
                label: t("workspace.voice.panel.importAudio"),
                onClick: () => void handleImportAudio(code),
            },
            {
                id: "import-script",
                label: t("workspace.voice.panel.importScript"),
                onClick: () => void handleImportScript(code),
            },
            ...assignment.menuItems({ code, displayName }),
            { id: "separator", separator: true },
            {
                id: "remove-language",
                label: t("workspace.voice.panel.removeLanguage"),
                onClick: () => void handleRemoveLocale(code, displayName),
            },
        ];
    }, [localeMenu, assignment, handleExportScript, handleImportAudio, handleImportScript, handleRemoveLocale, t]);
    const frozenLocaleMenuItems = useMemo(
        () => freezeContextMenuRows(
            localeMenuItems,
            freeze.frozen,
            // The script import keeps working while THIS language's takes are writable, which is what
            // a live session leaves them. Named the way the helper insists on: what keeps working,
            // never what is switched off.
            scriptFreeze.frozen
                ? FREEZE_READ_ONLY_VOICE_MENU_IDS
                : new Set([...FREEZE_READ_ONLY_VOICE_MENU_IDS, "import-script"]),
            freeze.reason,
        ),
        [freeze, scriptFreeze.frozen, localeMenuItems],
    );

    const locales = config?.voicedLocales ?? [];

    return (
        <div className="flex h-full min-h-0 flex-col" data-panel-id={panelId} data-tour="workspace-voice-panel">
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="flex flex-col gap-2">
                    <div className="truncate text-xs font-medium text-fg">
                        {t("workspace.voice.panel.languagesTitle")}
                    </div>
                    <p className="text-2xs leading-snug text-fg-subtle">
                        {t("workspace.voice.panel.languagesHint")}
                    </p>
                    {/* No voice languages: no list. The "+ Add voice language" row directly below is
                        the action, so a bordered box repeating it is that button twice. */}
                    {locales.length === 0 ? null : (
                        <div className="flex flex-col gap-1">
                            {locales.map(locale => {
                                const progress = coverage?.rows === rows && coverage.config === config && coverage.tick === refreshTick
                                    ? coverage.byLocale[locale.code] : undefined;
                                const menuOpen = localeMenu?.code === locale.code;
                                return (
                                    <div
                                        key={locale.code}
                                        role="button"
                                        tabIndex={0}
                                        data-tip={t("workspace.voice.panel.openTable")}
                                        className="group flex cursor-pointer flex-col gap-1.5 rounded-md border border-edge-subtle px-2.5 py-2 text-left hover:border-edge focus-visible:border-primary/50 focus-visible:outline-none"
                                        onClick={() => handleOpenTable(locale.code, locale.displayName)}
                                        onKeyDown={event => {
                                            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                                                event.preventDefault();
                                                handleOpenTable(locale.code, locale.displayName);
                                            }
                                        }}
                                    >
                                        <div className="flex items-center gap-2">
                                            <span className="truncate text-xs text-fg">{locale.displayName}</span>
                                            <span className="rounded-md border border-edge px-1 py-px text-2xs text-fg-subtle">
                                                {locale.code}
                                            </span>
                                            <button
                                                type="button"
                                                aria-haspopup="menu"
                                                aria-expanded={menuOpen}
                                                data-tip={t("workspace.voice.panel.more")} aria-label={t("workspace.voice.panel.more")}
                                                // Always drawn: the recording scripts and the audio import are behind it,
                                                // and a button that only appears under the pointer is one an author has
                                                // to already know about to find.
                                                className={`ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-fill hover:text-fg ${
                                                    menuOpen ? "bg-fill text-fg" : "text-fg-subtle"
                                                }`}
                                                onClick={event => {
                                                    event.stopPropagation();
                                                    const rect = event.currentTarget.getBoundingClientRect();
                                                    setLocaleMenu({
                                                        code: locale.code,
                                                        displayName: locale.displayName,
                                                        position: { x: rect.left, y: rect.bottom + 4 },
                                                    });
                                                }}
                                                onKeyDown={event => event.stopPropagation()}
                                            >
                                                <Ellipsis className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                        {progress ? <div className="flex flex-col gap-1">
                                            <Progress
                                                value={progress.covered}
                                                max={Math.max(1, progress.total)}
                                                size="sm"
                                            />
                                            <span className="flex items-center gap-2 text-2xs text-fg-subtle">
                                                {t("workspace.voice.panel.progress", {
                                                    covered: progress.covered,
                                                    total: progress.total,
                                                })}
                                                {progress && progress.stale > 0 ? (
                                                    <span className="text-warning">
                                                        {t("workspace.voice.panel.staleCount", { count: progress.stale })}
                                                    </span>
                                                ) : null}
                                            </span>
                                        </div> : null}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {!addingLocale ? (
                        <button
                            type="button"
                            className={`mt-1 ${GHOST_ROW_CLASS}`}
                            onClick={() => setAddingLocale(true)}
                            data-tour="voice-add-language"
                            {...freeze.writes()}
                        >
                            <Plus className="h-3 w-3" /> {t("workspace.voice.panel.addLanguage")}
                        </button>
                    ) : (
                        <div
                            className="mt-1 flex items-center gap-1.5"
                            onKeyDown={event => {
                                if (isImeKeyEvent(event)) {
                                    return;
                                }
                                if (event.key === "Escape") {
                                    cancelAddLocale();
                                }
                            }}
                            onBlur={event => {
                                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                                    cancelAddLocale();
                                }
                            }}
                        >
                            <input
                                autoFocus
                                className={`${INPUT_CLASS} w-32 flex-none`}
                                value={codeDraft}
                                placeholder={t("workspace.voice.panel.codePlaceholder")}
                                onChange={event => handleCodeDraftChange(event.target.value)}
                                onKeyDown={event => {
                                    if (isImeKeyEvent(event)) {
                                        return;
                                    }
                                    if (event.key === "Enter") {
                                        void handleAddLocale();
                                    }
                                }}
                                aria-label={t("workspace.voice.panel.codePlaceholder")}
                            />
                            <input
                                className={INPUT_CLASS}
                                value={nameDraft}
                                placeholder={t("workspace.voice.panel.namePlaceholder")}
                                onChange={event => {
                                    setNameDraft(event.target.value);
                                    setNameDraftTouched(true);
                                }}
                                onKeyDown={event => {
                                    if (isImeKeyEvent(event)) {
                                        return;
                                    }
                                    if (event.key === "Enter") {
                                        void handleAddLocale();
                                    }
                                }}
                                aria-label={t("workspace.voice.panel.namePlaceholder")}
                            />
                            <button
                                type="button"
                                className="flex h-7 w-7 flex-none items-center justify-center rounded-md border border-edge text-fg-muted hover:border-primary/50 hover:text-fg"
                                onClick={() => void handleAddLocale()}
                                data-tip={t("workspace.voice.panel.confirm")} aria-label={t("workspace.voice.panel.confirm")}
                            >
                                <Check className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    )}
                </div>
                {/* The convention the booth records to, and the one batch import matches back against.
                    It lived only in the project file before, so a project whose names the default
                    pattern did not suit had to be hand-edited on disk to change it. Shown only once
                    a language exists, because it is meaningless before there is a script to export. */}
                {/* Whether an option a player reads is also a line an actor records. Off by default:
                    turning it on grows the script, and with it the coverage denominator, in a project
                    that may have deliberately voiced only its spoken lines. */}
                {locales.length > 0 ? (
                    <div className="mt-4 flex items-center gap-2">
                        <Switch
                            size="sm"
                            checked={config?.voiceChoices === true}
                            disabled={freeze.frozen}
                            onCheckedChange={commitVoiceChoices}
                            aria-label={t("workspace.voice.panel.choicesTitle")}
                        />
                        <span className="truncate text-xs font-medium text-fg">
                            {t("workspace.voice.panel.choicesTitle")}
                        </span>
                    </div>
                ) : null}
                {locales.length > 0 ? (
                    <div className="mt-4 flex flex-col gap-1.5">
                        <div className="truncate text-xs font-medium text-fg">
                            {t("workspace.voice.panel.namingTitle")}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <input
                                className={INPUT_CLASS}
                                defaultValue={config?.namingPattern ?? DEFAULT_VOICE_NAMING_PATTERN}
                                key={config?.namingPattern ?? DEFAULT_VOICE_NAMING_PATTERN}
                                readOnly={freeze.frozen}
                                data-tip={freeze.frozen ? freeze.reason : undefined}
                                onBlur={event => commitNamingPattern(event.target.value)}
                                onKeyDown={event => {
                                    if (isImeKeyEvent(event)) {
                                        return;
                                    }
                                    if (event.key === "Enter") {
                                        (event.target as HTMLInputElement).blur();
                                    }
                                }}
                                aria-label={t("workspace.voice.panel.namingTitle")}
                            />
                            {config && config.namingPattern !== DEFAULT_VOICE_NAMING_PATTERN ? (
                                <button
                                    type="button"
                                    className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-fg-subtle hover:bg-fill hover:text-fg"
                                    onClick={() => commitNamingPattern(DEFAULT_VOICE_NAMING_PATTERN)}
                                    {...freeze.writes(false, t("workspace.voice.panel.namingReset"))}
                                >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                            ) : null}
                        </div>
                        <p className="text-2xs leading-snug text-fg-subtle">
                            {t("workspace.voice.panel.namingHint", { tokens: NAMING_TOKEN_HINT })}
                        </p>
                    </div>
                ) : null}
            </div>
            {localeMenu ? (
                <ContextMenu
                    items={frozenLocaleMenuItems}
                    position={localeMenu.position}
                    onClose={() => setLocaleMenu(null)}
                />
            ) : null}
            {assignment.dialog}
        </div>
    );
}
