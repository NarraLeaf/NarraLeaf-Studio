import { useCallback, useRef, useState } from 'react';
import { Asset, AssetGroup, AssetSource } from '@/lib/workspace/services/assets/types';
import { REMOTE_ASSET_ALLOWED_PROTOCOLS } from '@shared/constants/remoteAsset';
import type { RefusableStatus } from '@/lib/workspace/services/assets/assetImportRefusal';
import {
    ASSET_CATEGORY_EXTENSIONS,
    ASSET_CATEGORY_TYPES,
    AssetCategory,
    AssetType,
    categoryOfAssetType,
    isBundleAssetCategory,
    isBundleAssetType,
} from '@/lib/workspace/services/assets/assetTypes';
import { assetTypeMatchesExtension } from '@/lib/workspace/services/assets/importPathExpansion';
import { runReplaceAssetContentFlow } from '@/lib/workspace/assets/replaceAssetContentFlow';
import type { ImportQueueController, ImportQueueFailure } from './useImportQueue';
import { WorkspaceContext } from '@/lib/workspace/services/services';
import { isProjectTrusted } from '@/lib/workspace/projectTrust';
import { AssetsService } from '@/lib/workspace/services/core/AssetsService';
import { UIService } from '@/lib/workspace/services/core/UIService';
import type { AssetReference } from '@/lib/workspace/services/references/referenceModel';
import { describeReferenceGapSites } from '@/lib/workspace/services/references/assetNameGapText';
import { Services } from '@/lib/workspace/services/services';
import { InputDialog } from '@/lib/components/dialogs/InputDialog';
import { ClipboardState } from './useClipboard';
import { getInterface } from '@/lib/app/bridge';
import { useTranslation } from '@/lib/i18n';
import { getHeldAssets, heldAmong, heldUntil } from "@/lib/workspace/services/teamDocs/teamHeldAssets";
import { useFreezeGuard } from '@/apps/workspace/components/ui/freezeGuard';
import { assetLibraryFreezeScope } from '../assetFreezeScopes';
import {
    assetSelectionKey,
    resolveAssetActionTargets,
    type AssetActionTarget,
    type ContextMenuTargetState,
} from './assetActionTargets';
import { buildAssetExportPlan } from './assetExportPlan';
import {
    NEW_TEXT_FILE_DEFAULT_EXTENSION,
    resolveNewTextFileName,
    validateNewTextFileName,
} from './newTextFileName';
import { openAssetPreviewTabsInEditor } from '../dnd/openDraggedAssetsInEditor';
import type { ModelImportSelection } from '../components/ModelImportWizard';
import type { MediaImportResolution } from '../components/MediaImportDialog';
import {
    categoryNeedsMediaTriage,
    planMediaImport,
    type MediaImportPlan,
} from './mediaImportTriage';
import type { MediaSupportService } from '@/lib/workspace/services/media/MediaSupportService';
import type { MediaAssetSupportRecord } from '@/lib/workspace/services/media/mediaAssetSupport';
import { platformDefaultLineEnding } from '../editors/text/textEditableFiles';
import { toPersistedEol } from '../editors/text/textDocumentPreferences';
import { describeAssetExportFailure } from './assetExportFailure';
import { describeFolderEditFailure, isReportedLibraryWrite } from './assetActionFailure';
import { describeAssetImportRefusal, summarizeImportFailures } from '@/lib/workspace/assets/importFailure';
import { extname } from '@shared/utils/path';

export type { ContextMenuTargetState };

export interface UseAssetActionsParams {
    context: WorkspaceContext | null;
    inputDialog: InputDialog | null;
    assets: Record<AssetCategory, Asset[]>;
    groups: Record<AssetCategory, AssetGroup[]>;
    selectedItems: Set<string>;
    clipboard: ClipboardState | null;
    contextMenuTarget: ContextMenuTargetState | null,
    focusedItemId: string | null;
    onActionComplete: () => void; // To reload assets, clear selections, etc.
    setClipboard: (clipboard: ClipboardState | null) => void;
    /** Notify caller when a long-running action starts/ends */
    setActionLoading?: (loading: boolean) => void;
    /** Function to expand a group by its ID */
    expandGroup?: (groupId: string) => void;
    /** Receives per-file import progress and the failures the panel offers a retry for. */
    importQueue?: ImportQueueController;
    /**
     * Where a paste from the keyboard lands, for a view that has a place the author is standing in.
     *
     * The bottom tray's browser always shows one folder, and a keystroke pastes into it whatever
     * happens to be selected inside it - the folder every file browser pastes into. Absent (the
     * sidebar's tree, or the browser showing search results) leaves the focused row to decide.
     */
    pastePlace?: { category: AssetCategory; groupId?: string } | null;
}

/** How many reference lines to spell out per asset in the delete warning before collapsing. */
const REFERENCE_PREVIEW_LIMIT = 5;

/**
 * Expand delete targets into the assets that would actually be removed.
 *
 * Group deletion cascades (`deleteGroup(category, id, true)`), and nested groups cascade with it, so
 * a reference check that looked only at the selected rows would clear a folder containing referenced
 * assets without a word.
 */
function collectAffectedAssets(
    targets: readonly AssetActionTarget[],
    assets: Record<AssetCategory, Asset[]>,
    groups: Record<AssetCategory, AssetGroup[]>,
): Asset[] {
    const collected = new Map<string, Asset>();

    for (const target of targets) {
        if (!target.isGroup) {
            const asset = target.item as Asset;
            collected.set(asset.id, asset);
            continue;
        }

        const groupIds = new Set<string>([target.item.id]);
        const candidates = groups[target.category] ?? [];
        // Descend until no new child group appears; group nesting has no depth bound.
        let grew = true;
        while (grew) {
            grew = false;
            for (const group of candidates) {
                if (group.parentGroupId && groupIds.has(group.parentGroupId) && !groupIds.has(group.id)) {
                    groupIds.add(group.id);
                    grew = true;
                }
            }
        }
        for (const asset of assets[target.category] ?? []) {
            if (asset.groupId && groupIds.has(asset.groupId)) {
                collected.set(asset.id, asset);
            }
        }
    }

    return [...collected.values()];
}

function parseFileUriList(dataTransfer?: DataTransfer): string[] {
    if (!dataTransfer) {
        return [];
    }

    return dataTransfer.getData("text/uri-list")
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0 && !line.startsWith("#"))
        .flatMap(line => {
            try {
                const url = new URL(line);
                if (url.protocol !== "file:") {
                    return [];
                }

                const pathname = decodeURIComponent(url.pathname);
                return [/^\/[A-Za-z]:\//.test(pathname) ? pathname.slice(1) : pathname];
            } catch {
                return [];
            }
        });
}

/**
 * Delete the directories a conversion wrote into, once the importer has copied out of them.
 *
 * Best effort by design: the files have already been copied into the library by the time this runs,
 * so a leftover directory under `.nlstudio/` is untidy rather than harmful, and raising about it
 * would report a failure for an import that succeeded.
 */
async function removeConvertScratch(directories: readonly string[]): Promise<void> {
    for (const directory of directories) {
        await getInterface().fs.deleteDir(directory).catch(() => undefined);
    }
}

export function useAssetActions({
    context,
    inputDialog,
    assets,
    groups,
    selectedItems,
    clipboard,
    contextMenuTarget,
    focusedItemId,
    onActionComplete,
    setClipboard,
    setActionLoading,
    expandGroup,
    importQueue,
    pastePlace,
}: UseAssetActionsParams) {
    const { t, tn } = useTranslation();
    // Import is the one asset write with no control to grey out: files arrive by being dropped on the
    // panel or on a folder tile. Every other action here hangs off a button or a menu row, and those
    // are disabled where they are rendered.
    // ⚠ Scoped to the asset library, and it has to be: the menu rows these actions sit behind
    // are scoped too, so an unscoped guard here is a control that lights up inside a session and
    // then silently returns - the same failure as a greyed control, wearing the opposite face.
    const freeze = useFreezeGuard(assetLibraryFreezeScope());

    // Use ref to always have latest context inside callbacks to avoid stale closure issues.
    const contextRef = useRef(context);
    contextRef.current = context;

    // Helper to inform UI about loading state of long operations
    const notifyLoading = useCallback((loading: boolean) => {
        if (setActionLoading) {
            setActionLoading(loading);
        }
    }, [setActionLoading]);

    const withAssetsService = useCallback(async <T,>(handler: (service: AssetsService) => Promise<T>): Promise<T | undefined> => {
        const ctx = contextRef.current;
        if (!ctx) return undefined;
        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        return handler(assetsService);
    }, []);

    /**
     * Whether a teammate has one of these locked, said when they do. For the commands a key reaches
     * without a menu row to grey, and for a selection that holds a locked file among others.
     */
    const refuseHeld = useCallback((rows: readonly Asset[]): boolean => {
        const held = heldAmong(getHeldAssets(), rows.map(asset => asset.id));
        if (held === null) return false;
        contextRef.current?.services.get<UIService>(Services.UI).showNotification(
            t("workspace.shell.team.docs.refusedReasons.assetHeld", { name: held.name, until: heldUntil(held.until) }),
            "warning",
        );
        return true;
    }, [t]);

    /**
     * The pending model-import wizard, and the group its result lands in.
     *
     * Held here rather than in the panel because the group is decided at the moment the author
     * clicks Import - on a section header, on a folder row, from the context menu - and by the time
     * the wizard closes there is nothing left pointing at it.
     */
    const [modelImportRequest, setModelImportRequest] = useState<{ groupId?: string } | null>(null);

    /**
     * The import waiting on an answer about files that will not play, and where it was going.
     *
     * Held here for the same reason the model wizard's is: the section and the group are decided at
     * the moment the author drops or picks, and nothing points at them once the dialog is up.
     */
    const [mediaImportRequest, setMediaImportRequest] = useState<{
        category: AssetCategory;
        groupId?: string;
        plan: MediaImportPlan;
    } | null>(null);

    /**
     * The asset already in the library whose conversion is being asked about.
     *
     * The record travels with the asset rather than being looked up again by the dialog: the answer
     * was taken from a scan, and re-deriving it inside the dialog would be a second place that can
     * disagree about what a file needs.
     */
    const [mediaConvertRequest, setMediaConvertRequest] = useState<{
        asset: Asset;
        record: MediaAssetSupportRecord;
    } | null>(null);

    /**
     * The rows the next action applies to. Every action shares this so the row the user pointed at
     * and the row that changes are the same one.
     */
    const resolveTargets = useCallback((): AssetActionTarget[] => resolveAssetActionTargets({
        selectedItems,
        contextMenuTarget,
        focusedItemId,
        assets,
        groups,
    }), [selectedItems, contextMenuTarget, focusedItemId, assets, groups]);

    const getSelectedAssets = useCallback((): Asset[] => {
        const ids = Array.from(selectedItems).filter(id => id.startsWith('asset:')).map(id => id.replace('asset:', ''));
        return Object.values(assets).flat().filter(a => ids.includes(a.id));
    }, [selectedItems, assets]);

    /**
     * Check if an asset belongs to any of the targeted groups (including nested groups).
     * This is used to avoid duplicating assets that are already inside a targeted group.
     */
    const isAssetInSelectedGroups = useCallback((asset: Asset, selectedGroupIds: Set<string>): boolean => {
        if (!asset.groupId) return false;
        
        const allGroups = Object.values(groups).flat();
        let currentGroupId: string | undefined = asset.groupId;
        
        // Walk up the group hierarchy and check if any ancestor is in the selected groups
        while (currentGroupId) {
            if (selectedGroupIds.has(currentGroupId)) {
                return true;
            }
            
            const currentGroup = allGroups.find(g => g.id === currentGroupId);
            if (!currentGroup) break;
            
            currentGroupId = currentGroup.parentGroupId;
        }
        
        return false;
    }, [groups]);

    /**
     * Check if a group is a child of any targeted group (to avoid duplicating nested groups).
     */
    const isGroupChildOfSelectedGroups = useCallback((group: AssetGroup, selectedGroupIds: Set<string>): boolean => {
        if (!group.parentGroupId) return false;
        
        const allGroups = Object.values(groups).flat();
        let currentGroupId: string | undefined = group.parentGroupId;
        
        // Walk up the parent hierarchy and check if any ancestor is in the selected groups
        while (currentGroupId) {
            if (selectedGroupIds.has(currentGroupId)) {
                return true;
            }
            
            const currentGroup = allGroups.find(g => g.id === currentGroupId);
            if (!currentGroup) break;
            
            currentGroupId = currentGroup.parentGroupId;
        }
        
        return false;
    }, [groups]);

    /**
     * Import a known list of files, reporting per-file progress and leaving the failures where the
     * panel can offer a retry.
     *
     * Every entry point resolves its paths first and comes through here, so a retry is just this
     * function again with the paths that did not make it — no second trip through the picker.
     *
     * `entryByPath` is the model wizard's arm: it has already read the manifests and knows which
     * file in each folder is the entry, so it says so rather than leaving the importer's own
     * detection to reach the same conclusion a second time — which it cannot, for the one case that
     * matters, a folder holding two models where detection deliberately refuses to guess.
     *
     * `preFailures` and `scratchDirs` are the media conversion's arm. A file that failed to convert
     * never reaches an importer, so it has no per-file result to be turned away by, and it would
     * otherwise vanish between the dialog closing and the panel redrawing.
     */
    const runImport = useCallback(async (
        category: AssetCategory,
        paths: string[],
        groupId?: string,
        options?: {
            entryByPath?: Record<string, string>;
            /** Named in the panel's failure list without ever having been handed to an importer. */
            preFailures?: readonly ImportQueueFailure[];
            /** Removed once the importer has copied out of them. */
            scratchDirs?: readonly string[];
            sourcesByConvertedPath?: Readonly<Record<string, string>>;
        },
    ) => {
        const ctx = contextRef.current;
        if (!ctx) return;
        const entryByPath = options?.entryByPath;
        const preFailures = options?.preFailures ?? [];
        const scratchDirs = options?.scratchDirs ?? [];
        const sourcePath = (path: string) => options?.sourcesByConvertedPath?.[path] ?? path;
        const sourceFailure = (path: string, error?: string): ImportQueueFailure => ({
            path: sourcePath(path),
            ...(error ? { error } : {}),
            ...(options?.sourcesByConvertedPath?.[path] ? { needsMediaTriage: true } : {}),
        });
        const conversionFailures = preFailures.map(failure => ({ ...failure, needsMediaTriage: true }));

        // Nothing to hand an importer. Reachable now that a conversion can fail for every file in a
        // run: the failures still have to be named, and the scratch directory still has to go.
        if (paths.length === 0) {
            if (preFailures.length > 0) {
                importQueue?.start({ category, groupId, total: 0 });
                importQueue?.finish(conversionFailures);
            }
            await removeConvertScratch(scratchDirs);
            return;
        }
        const uiService = ctx.services.get<UIService>(Services.UI);

        notifyLoading(true);
        importQueue?.start({ category, groupId, total: paths.length });

        // Whether the strip has been handed the per-file verdicts. Read by the catch below, which
        // must not overwrite them with a blanket failure.
        let reportedPerFile = false;

        try {
            await withAssetsService(async (assetsService) => {
                // One category, one or more concrete types. The bucketing reads the ambiguous files
                // (`.json`, claimed by both JSON and Blueprint) to decide; see
                // `LocalAssetsManager.bucketPathsByAssetType`.
                const buckets = await assetsService.bucketPathsByAssetType(category, paths);
                await assetsService.transaction(async (svc) => {
                    const failures: ImportQueueFailure[] = [...conversionFailures];
                    const importedAssets: Asset[] = [];
                    let completed = 0;

                    for (const bucket of buckets) {
                        const result = await svc.importFromPaths(bucket.type, bucket.paths, {
                            // Progress counts across the whole run, not per bucket: the author dropped
                            // one pile of files and "3 of 20" has to mean that pile.
                            onProgress: progress => importQueue?.progress({
                                completed: completed + progress.completed,
                                total: paths.length,
                                current: progress.current,
                            }),
                        });

                        if (!result.success) {
                            // This bucket fell over, so every file in it is still outstanding. Its
                            // sentence is the importer's - English, naming paths - so it goes to the log.
                            console.warn("[assets] an import batch failed", result.error);
                            failures.push(...bucket.paths.map(path => sourceFailure(path)));
                            uiService.showAlert(t("assets.import.failedTitle"), t("assets.unknownError"));
                            completed += bucket.paths.length;
                            continue;
                        }

                        // `importFromPaths` answers 1:1 with the paths it was handed, which is what lets
                        // a failure be named by file. Its reason is the refusal, worded here: the
                        // importer's own `error` is English and names the asset's storage path.
                        const perFile = result.data ?? [];
                        failures.push(...perFile.flatMap((assetResult, index) => {
                            if (assetResult.success) {
                                return [];
                            }
                            console.warn(`[assets] could not import ${bucket.paths[index]}`, assetResult.error);
                            const reason = describeAssetImportRefusal(assetResult.refusal, t);
                            return [sourceFailure(bucket.paths[index], reason ?? undefined)];
                        }));
                        for (const [index, assetResult] of perFile.entries()) {
                            if (!assetResult.success || !assetResult.data) {
                                continue;
                            }
                            const asset = assetResult.data as Asset;
                            importedAssets.push(asset);

                            // Written straight after the copy, while the 1:1 correspondence with the
                            // source path is still in hand — the asset record itself no longer says
                            // which folder it came from.
                            const entry = entryByPath?.[bucket.paths[index]];
                            if (entry) {
                                const entryResult = await svc.patchAssetExtras(asset, { modelEntry: entry });
                                if (!entryResult.success) {
                                    // Named as a failure of that file. The folder is in the library,
                                    // but nothing records which file in it draws, and a model that
                                    // will not draw is not an import that worked. Nothing here is the
                                    // author's to act on, so it is listed by name and logged.
                                    console.warn(`[assets] could not record the entry of ${asset.name}`, entryResult.error);
                                    failures.push(sourceFailure(bucket.paths[index]));
                                }
                            }
                        }
                        completed += bucket.paths.length;
                    }

                    // Anything the bucketing could not place (dropped onto a section that does not take
                    // it) never reached an importer, and is reported rather than silently swallowed -
                    // as the extension this section does not take, which is what placed nothing.
                    const attempted = new Set(buckets.flatMap(bucket => bucket.paths));
                    failures.push(...paths
                        .filter(path => !attempted.has(path))
                        .map(path => {
                            // A file with no extension at all is listed by name alone.
                            const ext = extname(path).slice(1).toLowerCase();
                            const reason = ext ? describeAssetImportRefusal({ kind: "wrongType", ext }, t) : null;
                            return sourceFailure(path, reason ?? undefined);
                        }));

                    importQueue?.finish(failures);
                    reportedPerFile = true;

                    if (groupId) {
                        // Collected rather than returned on: a failed move used to abandon the rest of
                        // the run *and* swallow the import-failure summary that had not been shown yet.
                        const moveErrors: string[] = [];
                        for (const asset of importedAssets) {
                            const moveResult = await svc.moveAssetToGroup(asset, groupId);
                            if (!moveResult.success) {
                                // By name: the service's reason names the folder by its id.
                                console.warn(`[assets] could not file ${asset.name}: ${moveResult.error}`);
                                moveErrors.push(`- ${asset.name}`);
                            }
                        }
                        if (moveErrors.length > 0) {
                            uiService.showAlert(t("assets.import.moveFailedTitle"), moveErrors.join("\n"));
                        }
                    }

                    // Failures are listed in the panel with a retry; the alert stays only for callers
                    // that have no strip to read (there is none today, but the summary is cheap to keep).
                    if (failures.length > 0 && !importQueue) {
                        uiService.showAlert(
                            importedAssets.length > 0 ? t("assets.import.someFailedTitle") : t("assets.import.failedTitle"),
                            summarizeImportFailures(
                                failures.map(failure => ({ path: failure.path, reason: failure.error ?? null })),
                                t,
                            ),
                        );
                    }
                });
            });

            onActionComplete();
        } catch (error) {
            console.error("Failed to import assets", error);
            // What threw is a service's or the platform's sentence, for the log. Nothing in it is the
            // author's to act on, and it can name the asset's storage path.
            const message = t("assets.unknownError");
            // Only when no file ever got a verdict of its own. `finish` replaces the strip's list
            // outright, and the moves, the scratch sweep and `onActionComplete` all run after the
            // per-file one has already been handed over - so blaming every path from here would
            // turn an accurate "3 of 20 failed" into "all 20 failed" on the strength of a throw
            // that happened once the importing was over.
            if (!reportedPerFile) {
                // Nothing came back, so every path is still outstanding, and naming them all is what
                // leaves the strip a retry instead of a progress bar that never moves again. The
                // files that failed to convert are carried through as well; they never had an
                // importer to be turned away by.
                importQueue?.finish([...conversionFailures, ...paths.map(path => sourceFailure(path))]);
            }
            uiService.showAlert(t("assets.import.failedTitle"), message);
        } finally {
            await removeConvertScratch(scratchDirs);
            notifyLoading(false);
        }
    }, [importQueue, notifyLoading, onActionComplete, t, withAssetsService]);

    const importPaths = useCallback(async (category: AssetCategory, paths: string[], groupId?: string) => {
        if (!context || freeze.frozen) return;
        const uiService = context.services.get<UIService>(Services.UI);

        // Asked before a single byte is copied, so a file that will not play is a question rather
        // than a refusal reported afterwards about work already done. Files with nothing wrong with
        // them never appear in the dialog, and a run with no problems never opens one.
        if (categoryNeedsMediaTriage(category)) {
            notifyLoading(true);
            try {
                // Asked once, not once per dropped file. Main refuses every probe for a distrusted
                // project and says so in the console each time, so a folder of voice takes produced
                // a screenful of refusals and one untriaged import. Answering `null` here reaches
                // the rule `planMediaImport` already has for a host with no ffprobe: an unanswerable
                // probe means import it, unconverted and unremarked, which is the same outcome the
                // refusals were producing at the cost of a spawn request each.
                const mayProbe = await isProjectTrusted(context.project.resolve());
                const plan = await planMediaImport(paths, async (path) => {
                    if (!mayProbe) {
                        return null;
                    }
                    const result = await getInterface().probeMedia(path);
                    return result.success ? result.data.outcome : null;
                });

                if (plan.problems.length > 0) {
                    setMediaImportRequest({ category, groupId, plan });
                    return;
                }
            } catch (error) {
                // What threw is the probe's or the platform's English; it stays in the log.
                console.error("Failed to check the files before importing", error);
                uiService.showAlert(t("assets.import.unableTitle"), t("assets.unknownError"));
                return;
            } finally {
                notifyLoading(false);
            }
        }

        await runImport(category, paths, groupId);
    }, [context, freeze.frozen, notifyLoading, runImport, t]);


    const handleImport = useCallback(async (category: AssetCategory, groupId?: string, files?: FileList, dataTransfer?: DataTransfer) => {
        if (!context || freeze.frozen) return;
        const uiService = context.services.get<UIService>(Services.UI);

        let paths: string[];
        if (files && files.length > 0) {
            const fileArray = Array.from(files);
            const grantResult = await getInterface().fs.grantFileAccessForFiles(fileArray);
            // Either way it is the one sentence: the grant's own message is the platform's English and
            // names the dropped paths, and there is nothing in it for the author to act on.
            if (!grantResult.success || !grantResult.data.ok) {
                console.warn("[assets] could not be granted the dropped files", grantResult);
                uiService.showAlert(t("assets.import.unableTitle"), t("assets.import.fileAccessFailed"));
                return;
            }

            paths = grantResult.data.data.length > 0
                ? grantResult.data.data
                : fileArray
                .map(f => {
                    const pathFromProp = (f as any).path;
                    if (pathFromProp && pathFromProp.length > 0) return pathFromProp;

                    return getInterface().fs.getPathForFile(f);
                })
                .filter((p): p is string => typeof p === 'string' && p.length > 0);

            if (paths.length === 0) {
                const uriPaths = parseFileUriList(dataTransfer);
                if (uriPaths.length > 0) {
                    paths.push(...uriPaths);
                }

                if (paths.length === 0) {
                    uiService.showAlert(
                        t("assets.import.unableTitle"),
                        t("assets.import.filePathParsingFailed")
                    );
                    return;
                }
            }

            // Dropped folders are expanded to their matching files and everything else is
            // filtered out; plain files pass through untouched. Expanded against every member type
            // of the section, so a folder of mp3s and mp4s dropped on Media brings both.
            const expansion = await withAssetsService(svc => svc.expandCategoryImportPaths(category, paths));
            if (!expansion || expansion.files.length === 0) {
                if (expansion?.expandedDirectory) {
                    uiService.notifications.info(t("assets.import.noMatchingFiles"));
                }
                return;
            }
            paths = expansion.files;
        } else if (isBundleAssetCategory(category)) {
            // A model bundle is authored as a folder and imported as one asset, and which folder
            // that is is exactly what a bare picker cannot settle: the author has one character's
            // folder, or its parent, or a library of twelve, and no way to tell which the dialog
            // wants. So the wizard asks for the kind, searches the tree itself, and comes back
            // through `completeModelImport` with the folders it found. The drop path above keeps
            // going straight in - a dropped folder already names itself.
            setModelImportRequest({ groupId });
            return;
        } else {
            // Picked here rather than inside the importer so the queue knows the file list up front:
            // it is what "3 of 20" counts against, and what a retry replays. The filter is the
            // union of the section's member types, so one dialog covers the whole section.
            const selection = await getInterface().fs.selectFile(ASSET_CATEGORY_EXTENSIONS[category], true);
            if (!selection.success || !selection.data.ok) {
                return;
            }
            paths = selection.data.data;
        }

        await importPaths(category, paths, groupId);
    }, [context, freeze.frozen, importPaths, t, withAssetsService]);

    /**
     * Re-run the files the last import could not read, into the same group.
     *
     * Guarded like a first import rather than treated as a continuation of one. The failure list the
     * retry replays outlives the run that produced it - it sits in the panel's strip until the author
     * dismisses it - so this is the one import path that is still on screen and still clickable on a
     * workspace that froze after the files were dropped.
     */
    const handleRetryImport = useCallback(async (category: AssetCategory, failures: readonly ImportQueueFailure[], groupId?: string) => {
        if (freeze.frozen) return;
        const paths = failures.map(failure => failure.path);
        if (failures.some(failure => failure.needsMediaTriage)) {
            await importPaths(category, paths, groupId);
        } else {
            await runImport(category, paths, groupId);
        }
    }, [freeze.frozen, importPaths, runImport]);

    /**
     * Import the folders the model wizard settled on, into the group the author started from.
     *
     * The freeze is re-checked here and not only at the point the wizard opened: the dialog is a
     * conversation, and a working-tree re-read can begin while it is on screen. A write let through
     * on the strength of a check made several clicks ago is the shape of the silent no-op the freeze
     * latch exists to prevent.
     */
    const completeModelImport = useCallback(async (selection: ModelImportSelection[]) => {
        const request = modelImportRequest;
        setModelImportRequest(null);
        if (!request || selection.length === 0 || freeze.frozen) {
            return;
        }
        await runImport(
            AssetCategory.Model,
            selection.map(entry => entry.rootPath),
            request.groupId,
            { entryByPath: Object.fromEntries(selection.map(entry => [entry.rootPath, entry.entry])) },
        );
    }, [freeze.frozen, modelImportRequest, runImport]);

    const cancelModelImport = useCallback(() => setModelImportRequest(null), []);

    /**
     * Carry out whatever the media dialog's author decided.
     *
     * The freeze is re-checked here as well as on the dialog's own buttons, for the reason the model
     * wizard states: the dialog is a conversation, and a working-tree re-read can begin while it is
     * on screen. Anything already converted is still cleaned up, so a refusal does not leave the
     * scratch directory behind.
     */
    const completeMediaImport = useCallback(async (resolution: MediaImportResolution) => {
        const request = mediaImportRequest;
        setMediaImportRequest(null);
        if (!request) {
            return;
        }
        if (freeze.frozen) {
            await removeConvertScratch(resolution.scratchDirs);
            return;
        }
        await runImport(request.category, resolution.paths, request.groupId, {
            preFailures: resolution.failures,
            scratchDirs: resolution.scratchDirs,
            sourcesByConvertedPath: resolution.sourcesByConvertedPath,
        });
    }, [freeze.frozen, mediaImportRequest, runImport]);

    const cancelMediaImport = useCallback(() => setMediaImportRequest(null), []);

    /**
     * Import a URL as a pinned asset: Studio fetches it now and keeps the bytes with the project.
     *
     * Reported through the import strip rather than a bare spinner, because this really is a
     * download - it can take a while, and it can fail for reasons the author has to see (the host is
     * unreachable, the URL serves a login page, the file is too big). A one-item run reuses the
     * strip's retry, so a failure keeps the URL instead of asking for it again.
     */
    const handleImportRemote = useCallback(async (category: AssetCategory, groupId?: string) => {
        if (!context || !inputDialog || freeze.frozen) return;

        const url = await inputDialog.show({
            title: t("assets.import.remoteTitle"),
            placeholder: "https://example.com/asset.png",
            description: t("assets.import.remoteDescription"),
            required: true,
            validation: (value) => {
                let parsed: URL;
                try {
                    parsed = new URL(value.trim());
                } catch {
                    return t("assets.import.remoteInvalidUrl");
                }
                // Checked here as well as in main, so a `file:` or `data:` address is refused while
                // the author is still looking at the field they typed it into.
                return REMOTE_ASSET_ALLOWED_PROTOCOLS.includes(parsed.protocol)
                    ? null
                    : t("assets.import.remoteUnsupportedScheme");
            },
            // The section's first member type: enough for the dialog's own accent. Which member the
            // asset really is gets decided from the bytes, once they are here.
            assetType: ASSET_CATEGORY_TYPES[category][0],
        });

        if (!url) {
            return;
        }

        const trimmed = url.trim();
        notifyLoading(true);
        importQueue?.start({ category, groupId, total: 1 });
        importQueue?.progress({ completed: 0, total: 1, current: trimmed });

        // Same guard as `runImport`: the download can have finished, succeeded and been reported
        // before something after it throws, and marking the URL failed then would put a download
        // that worked in the retry list.
        let reportedVerdict = false;

        try {
            await withAssetsService(async (assetsService) => {
                let result: RefusableStatus<Asset<AssetType, AssetSource.Remote>> = { success: false };
                await assetsService.transaction(async (svc) => {
                    result = await svc.importRemoteAsset(category, trimmed, groupId);
                });
                importQueue?.progress({ completed: 1, total: 1 });
                // The refusal worded here, as a local file's is: the importer's own `error` is
                // English, quotes the server's status line, and can name the snapshot's storage path.
                let reason: string | null = null;
                if (!result.success) {
                    console.warn(`[assets] could not import ${trimmed}`, result.error);
                    reason = describeAssetImportRefusal(result.refusal, t);
                }
                importQueue?.finish(result.success ? [] : [{ path: trimmed, ...(reason ? { error: reason } : {}) }]);
                reportedVerdict = true;

                if (!result.success && !importQueue) {
                    context.services.get<UIService>(Services.UI).showAlert(
                        t("assets.import.remoteFailedTitle"),
                        reason ?? t("assets.unknownError"),
                    );
                }
            });

            onActionComplete();
        } catch (error) {
            // What threw is a service's or the platform's sentence, for the log.
            console.error("Failed to import remote asset", error);
            // Only if the run never reached a verdict. Then the strip is told the URL is outstanding,
            // and it keeps the address, which is the only thing standing between a failure and
            // typing it back in.
            if (!reportedVerdict) {
                importQueue?.finish([{ path: trimmed }]);
            }
            context.services.get<UIService>(Services.UI).showAlert(
                t("assets.import.remoteFailedTitle"),
                t("assets.unknownError"),
            );
        } finally {
            notifyLoading(false);
        }
    }, [context, freeze.frozen, importQueue, inputDialog, withAssetsService, onActionComplete, notifyLoading, t]);

    // Support drag-in files directly to a group
    const handleImportToGroup = useCallback(async (category: AssetCategory, groupId?: string, files?: FileList, dataTransfer?: DataTransfer) => {
        notifyLoading(true);
        try {
            await handleImport(category, groupId, files, dataTransfer);
        } finally {
            notifyLoading(false);
        }
    }, [handleImport, notifyLoading]);

    const handleCreateGroup = useCallback(async (category: AssetCategory, parentGroupId?: string) => {
        notifyLoading(true);
        try {
            const parentName = parentGroupId
                ? groups[category]?.find(group => group.id === parentGroupId)?.name
                : undefined;
            const groupName = inputDialog ? await inputDialog.showCreateGroupDialog(category, parentName) : null;
            if (!groupName) return;

            await withAssetsService(async (assetsService) => {
                // The one notice for a folder that could not be written is this one: it can say which
                // change was lost and why, where the save-status surface could only say the asset
                // library was not saved. So the write is declared as this caller's to report, and that
                // surface only logs it. The folder is not in the list - it is held only once written.
                const result = await assetsService.createGroup(category, groupName, parentGroupId, { callerReports: true });
                if (result.success) {
                    return;
                }
                const notice = describeFolderEditFailure(t("assets.createGroup.failed"), result, t);
                contextRef.current?.services.get<UIService>(Services.UI).showNotification(
                    notice.message,
                    "error",
                    { detail: notice.detail },
                );
            });
            onActionComplete();
        } catch (error) {
            console.error("Failed to create asset group", error);
            // The same title as the refusal above; there is no reason an author could act on.
            contextRef.current?.services.get<UIService>(Services.UI).showNotification(
                t("assets.createGroup.failed"),
                "error",
            );
        } finally {
            notifyLoading(false);
        }
    }, [groups, inputDialog, withAssetsService, onActionComplete, notifyLoading, t]);

    /**
     * Create an empty text file under Other and open it.
     *
     * The only asset an author *makes* rather than imports, so it is also the only creation path
     * with no file on disk to start from — see `AssetsService.createLocalAssetFromBytes`. The tab
     * is opened through the same helper a click on the row uses, so a file created here and a file
     * opened later land in the same editor with the same id.
     *
     * `groupId` is the group the menu was opened on; from the category header there is none and the
     * file lands loose in the section.
     */
    const handleCreateTextFile = useCallback(async (groupId?: string) => {
        const ctx = contextRef.current;
        // Frozen is refused here as well as greyed out in the menu: the row is one of several ways
        // in, and a create that reached the service would write into a project the author froze.
        if (!ctx || !inputDialog || freeze.frozen) return;

        const typed = await inputDialog.show({
            title: t("assets.newTextFile.title"),
            description: t("assets.newTextFile.prompt"),
            placeholder: t("assets.newTextFile.placeholder"),
            // Already carrying the extension, so accepting the default is one keystroke and the
            // author can see what they are getting.
            initialValue: `${t("assets.newTextFile.defaultName")}.${NEW_TEXT_FILE_DEFAULT_EXTENSION}`,
            required: true,
            maxLength: 100,
            validation: (value) => {
                const problem = validateNewTextFileName(value);
                if (problem === "empty") return t("assets.newTextFile.empty");
                if (problem === "illegalChars") return t("assets.newTextFile.illegalChars");
                return null;
            },
        });
        if (!typed) return;

        notifyLoading(true);
        // A name collision inside the group is not this function's problem: the manager runs
        // `resolveUniqueAssetName` over whatever it is handed.
        const name = resolveNewTextFileName(typed);
        let created: Asset | null | undefined;
        try {
            created = await withAssetsService(async (assetsService) => {
                const result = await assetsService.createLocalAssetFromBytes(
                    AssetType.Other,
                    name,
                    new Uint8Array(0),
                    groupId,
                );
                if (!result.success || !result.data) {
                    ctx.services.get<UIService>(Services.UI).showAlert(
                        t("assets.newTextFile.failedTitle"),
                        result.error || t("assets.unknownError"),
                    );
                    return null;
                }
                // The line ending is recorded here and only here, because a new file is zero bytes:
                // there is nothing in the content to detect it from, and the OS that made the file is
                // the only thing that can answer. Once the file has lines in it, the lines win - see
                // `resolveLineEnding`. Failure is not surfaced: the file exists and opens, and the
                // fallback (the same platform default, recomputed) is the value this would have written.
                await assetsService.patchAssetExtras(result.data, {
                    textEol: toPersistedEol(platformDefaultLineEnding()),
                });
                return result.data as Asset;
            });

            onActionComplete();
        } catch (error) {
            console.error("Failed to create the text file", error);
            // The title alone: what fell over here is not the write, whose refusal is answered above
            // in the author's words, and the error's own message is the log's.
            ctx.services.get<UIService>(Services.UI).showNotification(t("assets.newTextFile.failedTitle"), "error");
        } finally {
            notifyLoading(false);
        }

        if (created) {
            if (groupId && expandGroup) {
                // Otherwise the row the author just made is behind a collapsed folder.
                expandGroup(groupId);
            }
            openAssetPreviewTabsInEditor(ctx, [created]);
        }
    }, [expandGroup, freeze.frozen, inputDialog, notifyLoading, onActionComplete, t, withAssetsService]);

    // ... other actions like handleImport, handleImportToGroup

    const writeClipboard = useCallback((type: ClipboardState['type']) => {
        const targets = resolveTargets();
        const targetGroups = targets.filter(target => target.isGroup).map(target => target.item as AssetGroup);
        const targetGroupIds = new Set(targetGroups.map(group => group.id));

        // Filter out groups that are children of other targeted groups
        const groupsToWrite = targetGroups.filter(
            group => !isGroupChildOfSelectedGroups(group, targetGroupIds)
        );

        // Filter out assets that are inside targeted groups to avoid duplication
        const assetsToWrite = targets
            .filter(target => !target.isGroup)
            .map(target => target.item as Asset)
            .filter(asset => !isAssetInSelectedGroups(asset, targetGroupIds));

        if (assetsToWrite.length > 0 || groupsToWrite.length > 0) {
            setClipboard({ type, assets: assetsToWrite, groups: groupsToWrite });
        }
    }, [resolveTargets, isAssetInSelectedGroups, isGroupChildOfSelectedGroups, setClipboard]);

    const handleCopy = useCallback(() => writeClipboard('copy'), [writeClipboard]);

    const handleCut = useCallback(() => writeClipboard('cut'), [writeClipboard]);

    const handlePaste = useCallback(async () => {
        if (!context || !clipboard) return;
        if (clipboard.type === 'cut' && refuseHeld(clipboard.assets)) return;
        notifyLoading(true);

        // The folder the paste lands in, and the category that folder belongs to.
        let target: { category?: AssetCategory; groupId?: string } = {};
        if (contextMenuTarget) {
            const item = contextMenuTarget.item;
            target = {
                category: contextMenuTarget.category,
                groupId: !item
                    ? contextMenuTarget.placeGroupId
                    : contextMenuTarget.isGroup ? (item as AssetGroup).id : (item as Asset).groupId,
            };
        } else if (pastePlace) {
            target = { category: pastePlace.category, groupId: pastePlace.groupId };
        } else if (focusedItemId) {
            if (focusedItemId.startsWith('group:')) {
                const groupId = focusedItemId.replace('group:', '');
                const group = Object.values(groups).flat().find(g => g.id === groupId);
                target = { category: group?.category, groupId };
            } else if (focusedItemId.startsWith('asset:')) {
                const assetId = focusedItemId.replace('asset:', '');
                const asset = Object.values(assets).flat().find(a => a.id === assetId);
                target = { category: asset ? categoryOfAssetType(asset.type) : undefined, groupId: asset?.groupId };
            }
        }
        // A folder only takes rows of its own category. A row from another one lands at the root of
        // its own: filed under a folder of the wrong category, it is drawn nowhere.
        const groupIdFor = (category: AssetCategory): string | undefined =>
            target.category && target.category !== category ? undefined : target.groupId;
        const targetGroupId = target.groupId;

        // Named per row rather than counted: a paste of a dozen rows where three did not arrive is
        // read by looking for the three, and the list re-renders looking almost right either way.
        //
        // By name alone. The service's reasons are written for the log - English, naming records by
        // id - and a row that failed only because the library's file could not be written is left
        // out: a paste writes several of those files, and the save-status surface has already said
        // so under one title for all of them.
        const pasteFailures: string[] = [];
        let pastedCount = 0;
        const noteFailure = (name: string, result: { code?: string; error?: string }) => {
            if (result.error) {
                console.warn(`[assets] paste refused ${name}: ${result.error}`);
            }
            if (!isReportedLibraryWrite(result)) {
                pasteFailures.push(`- ${name}`);
            }
        };

        try {
            await withAssetsService(async (assetsService) => {
                await assetsService.transaction(async (svc) => {
                    if (clipboard.type === 'cut') {
                        // Move assets
                        for (const a of clipboard.assets) {
                            const moveResult = await svc.moveAssetToGroup(a, groupIdFor(categoryOfAssetType(a.type)));
                            if (moveResult.success) {
                                pastedCount += 1;
                            } else {
                                noteFailure(a.name, moveResult);
                            }
                        }
                        // Move groups
                        for (const g of clipboard.groups) {
                            const moveResult = await svc.moveGroupToParent(g.category, g.id, groupIdFor(g.category));
                            if (moveResult.success) {
                                pastedCount += 1;
                            } else {
                                noteFailure(g.name, moveResult);
                            }
                        }
                        setClipboard(null);
                    } else if (clipboard.type === 'copy') {
                        // Duplicate assets
                        for (const a of clipboard.assets) {
                            const dupResult = await svc.duplicateAsset(a);
                            if (!dupResult.success || !dupResult.data) {
                                noteFailure(a.name, dupResult);
                                continue;
                            }
                            // A copy that was made but not moved is still a row the author cannot find
                            // where they pasted, so it is named too.
                            const moveResult = await svc.moveAssetToGroup(dupResult.data, groupIdFor(categoryOfAssetType(a.type)));
                            if (moveResult.success) {
                                pastedCount += 1;
                            } else {
                                noteFailure(a.name, moveResult);
                            }
                        }
                        // Duplicate groups (recursively copies all assets and child groups)
                        for (const g of clipboard.groups) {
                            const dupResult = await svc.duplicateGroup(g.category, g.id, groupIdFor(g.category));
                            if (dupResult.success) {
                                pastedCount += 1;
                            } else if (dupResult.failedItems) {
                                // The folder itself arrived. Name only the entries missing from it.
                                pastedCount += 1;
                                for (const item of dupResult.failedItems) {
                                    noteFailure(`${g.name}/${item.name}`, item);
                                }
                            } else {
                                noteFailure(g.name, dupResult);
                            }
                        }
                    }
                });
            });

            if (pasteFailures.length > 0) {
                context.services.get<UIService>(Services.UI).showAlert(
                    pastedCount > 0 ? t("assets.paste.someFailedTitle") : t("assets.paste.failedTitle"),
                    pasteFailures.join("\n"),
                );
            }

            // Expand the target group if pasting into a group
            if (targetGroupId && expandGroup) {
                expandGroup(targetGroupId);
            }

            onActionComplete();
        } catch (error) {
            console.error("Failed to paste assets", error);
            // The run stopped where it stopped, so the count still says whether anything arrived;
            // the rows it stopped before are the ones the author will not find. The rows already
            // refused are named, and the error itself - the log's - is not.
            context.services.get<UIService>(Services.UI).showNotification(
                pastedCount > 0 ? t("assets.paste.someFailedTitle") : t("assets.paste.failedTitle"),
                "error",
                pasteFailures.length > 0 ? { detail: pasteFailures.join("\n") } : undefined,
            );
        } finally {
            notifyLoading(false);
        }
    }, [clipboard, context, contextMenuTarget, pastePlace, focusedItemId, assets, groups, onActionComplete, withAssetsService, setClipboard, notifyLoading, expandGroup, t]);
    
    const handleRename = useCallback(async () => {
        if (!context || !inputDialog) return;

        // Renaming has one name to change, so it needs exactly one row. When the shared resolution
        // lands on several (F2 with a multi-selection), fall back to the focused one.
        const targets = resolveTargets();
        const target = targets.length === 1
            ? targets[0]
            : targets.find(candidate => assetSelectionKey(candidate.item.id, candidate.isGroup) === focusedItemId);

        if (!target) return;
        if (!target.isGroup && refuseHeld([target.item as Asset])) return;

        const initialName = (target.item as Asset | AssetGroup).name;
        const newName = await inputDialog.showRenameDialog(initialName, target.isGroup ? 'group' : 'asset');
        if (!newName) return;

        await withAssetsService(async (assetsService) => {
            // A folder's rename reports its own write, as a new folder does (see `handleCreateGroup`):
            // this notice names the row and says why, and the save-status surface only logs it. An
            // asset's rename is a record edit that goes out with the next shard write, which that
            // surface reports; it is only refused here when the asset is gone.
            const result = target.isGroup
                ? await assetsService.renameGroup(
                    target.category,
                    (target.item as AssetGroup).id,
                    newName,
                    { callerReports: true },
                )
                : await assetsService.renameAsset(target.item as Asset, newName);
            if (result.success) {
                return;
            }
            // The name is the one the author started from: `renameGroup` puts the record back when
            // the write fails, so that is what the row still says.
            const notice = describeFolderEditFailure(t("assets.rename.failed", { name: initialName }), result, t);
            context.services.get<UIService>(Services.UI).showNotification(
                notice.message,
                "error",
                { detail: notice.detail },
            );
        });

        onActionComplete();
    }, [context, resolveTargets, focusedItemId, inputDialog, onActionComplete, withAssetsService, t]);

    /**
     * The one asset the single-subject actions act on, in the same priority order rename uses:
     * right-clicked row, then a lone selection, then the focused row. Groups resolve to nothing —
     * replacing contents is per file, and there is deliberately no batch version.
     */
    const resolveSingleAsset = useCallback((): Asset | null => {
        if (contextMenuTarget?.item) {
            return contextMenuTarget.isGroup ? null : (contextMenuTarget.item as Asset);
        }

        const candidateId = selectedItems.size === 1 ? Array.from(selectedItems)[0] : focusedItemId;
        if (!candidateId || !candidateId.startsWith('asset:')) {
            return null;
        }
        const assetId = candidateId.replace('asset:', '');
        return Object.values(assets).flat().find(a => a.id === assetId) ?? null;
    }, [assets, contextMenuTarget, focusedItemId, selectedItems]);

    /**
     * Swap the file behind an asset while keeping its id, so every place already pointing at it
     * renders the new file instead of needing to be relinked one by one.
     *
     * `target` lets a caller outside the panel (the inspector) name the asset directly; the panel's
     * own entry points resolve it from the selection.
     */
    const handleReplaceContent = useCallback(async (target?: Asset) => {
        const ctx = contextRef.current;
        if (!ctx) return;

        const asset = target ?? resolveSingleAsset();
        if (!asset || refuseHeld([asset])) return;

        notifyLoading(true);
        try {
            const outcome = await runReplaceAssetContentFlow(ctx, asset, t);
            if (outcome === "replaced") {
                onActionComplete();
            }
        } catch (error) {
            console.error("Failed to replace asset contents", error);
            // The same title the flow raises its own refusals under, so a swap that fell over and a
            // swap that was refused read as one thing.
            ctx.services.get<UIService>(Services.UI).showAlert(
                t("assets.replace.failedTitle"),
                error instanceof Error ? error.message : t("assets.unknownError"),
            );
        } finally {
            notifyLoading(false);
        }
    }, [notifyLoading, onActionComplete, resolveSingleAsset, t]);

    /**
     * Open the conversion for an asset the scan marked as unplayable.
     *
     * Local assets only. A remote asset is a *pinned reference* whose bytes are a snapshot of what
     * a server served, and replacing them in place would leave a record claiming provenance for
     * bytes that never came from that URL. Nothing is offered rather than something dishonest; the
     * way out for those is to import the converted file as a new asset.
     */
    const handleConvertMedia = useCallback(async (target?: Asset) => {
        const ctx = contextRef.current;
        if (!ctx || freeze.frozen) return;

        const asset = target ?? resolveSingleAsset();
        if (!asset || asset.source !== AssetSource.Local || refuseHeld([asset])) return;

        const record = ctx.services.get<MediaSupportService>(Services.MediaSupport).peek(asset.id);
        if (!record || record.state !== "convertible" || !record.target) return;

        setMediaConvertRequest({ asset, record });
    }, [freeze.frozen, resolveSingleAsset]);

    const finishMediaConvert = useCallback(() => {
        setMediaConvertRequest(null);
        onActionComplete();
    }, [onActionComplete]);

    const cancelMediaConvert = useCallback(() => setMediaConvertRequest(null), []);

    /**
     * Delete the marked rows, or the rows a caller names.
     *
     * `rows` is for a command whose targets are not a selection - deleting an asset set takes the
     * files that set answers with, and those are read off the set rather than off what the author
     * has marked. It goes through the same reference check and the same confirmation: the
     * difference is which files, never how carefully.
     *
     * Answers whether the delete ran, so a caller that also has something of its own to remove -
     * the asset set whose files these are - drops it only once the author has confirmed.
     *
     * `confirmMessage` is the same seam in the other direction. The confirmation's default sentence
     * says what a selected FOLDER takes with it, which is the wrong noun when the rows came from a
     * set: the author is not looking at a folder and never selected one. Only the sentence differs -
     * the reference check, the warning and the delete are the same for both.
     */
    const handleDelete = useCallback(async (
        rows?: readonly AssetActionTarget[],
        options?: { confirmMessage?: string },
    ): Promise<boolean> => {
        notifyLoading(true);
        try {
            const ctx = contextRef.current;
            if (!ctx) return false;
            const uiService = ctx.services.get<UIService>(Services.UI);
            const assetsService = ctx.services.get<AssetsService>(Services.Assets);

            const targets = rows ? [...rows] : resolveTargets();
            if (targets.length === 0) return false;

            // Every asset the delete would actually remove — including the contents of any selected
            // group. Deleting a group cascades to its assets, so checking only the bare asset
            // targets let a whole folder of referenced material through without a warning.
            const affectedAssets = collectAffectedAssets(targets, assets, groups);
            if (refuseHeld(affectedAssets)) return false;

            // The same reading the service's guard enforces — asked through the service rather than
            // looked up here, so the list the author is shown and the list the delete is checked
            // against cannot drift apart. "No references found" and "could not look for references"
            // stay different answers: an empty index reports every asset as unused.
            const { checked: referencesChecked, references: referencesByAsset, gaps: coverageGaps } =
                (await withAssetsService(assetsService => assetsService.findAssetReferences(
                    affectedAssets.map(asset => asset.id),
                    affectedAssets.map(asset => asset.type),
                )))
                ?? { checked: false, references: new Map<string, AssetReference[]>(), gaps: undefined };

            if (!referencesChecked) {
                // Where the check stopped, when it read the project and stopped somewhere in it:
                // the node that picks its asset by a computed value is what the author can go and
                // change. A check that read nothing at all has no places to name.
                const where = describeReferenceGapSites(coverageGaps ?? [], t, REFERENCE_PREVIEW_LIMIT);
                const proceedUnverified = await uiService.showDestructiveConfirm(
                    t("assets.delete.unverifiedTitle"),
                    where ? `${t("assets.delete.unverifiedMessage")}

${where}` : t("assets.delete.unverifiedMessage"),
                    t("assets.delete.action"),
                );
                if (!proceedUnverified) {
                    return false;
                }
            }

            if (referencesByAsset.size > 0) {
                const details = affectedAssets
                    .map(asset => ({ asset, references: referencesByAsset.get(asset.id) ?? [] }))
                    .filter(entry => entry.references.length > 0)
                    .map(({ asset, references }) => {
                        const shown = references.slice(0, REFERENCE_PREVIEW_LIMIT).map(reference => {
                            const where = reference.detail ? `${reference.label} - ${reference.detail}` : reference.label;
                            return `  ${where}${reference.dormant ? ` (${t("properties.references.dormant")})` : ""}`;
                        });
                        const remaining = references.length - shown.length;
                        if (remaining > 0) {
                            shown.push(`  ${t("assets.delete.moreReferences", { count: remaining })}`);
                        }
                        return `- ${asset.name}:\n${shown.join("\n")}`;
                    })
                    .join("\n");

                // Warn, do not block: sometimes deleting the referenced file is exactly the intent.
                // The hierarchy is what expresses the risk — Cancel is the default and the keyboard
                // target, the delete is a danger-coloured secondary.
                const forceConfirmed = await uiService.showDestructiveConfirm(
                    t("assets.delete.inUseTitle"),
                    `${t("assets.delete.inUseMessage")}\n\n${details}`,
                    t("assets.delete.action"),
                );
                if (!forceConfirmed) {
                    return false;
                }
            }

            const confirmed = await uiService.showDestructiveConfirm(
                tn("assets.delete.confirmTitle", targets.length),
                options?.confirmMessage ?? t("assets.delete.confirmMessage"),
                t("assets.delete.action"),
            );
            if (!confirmed) {
                return false;
            }

            // Remove duplicate targets by id to avoid double deletion
            const uniqueTargets = Array.from(new Map(targets.map(t => [t.item.id, t])).values());

            // The author has now seen the reference list and said go ahead, so this is the one place
            // allowed through the service guard. Every other caller — a group cascade, anything
            // programmatic — is refused by default.
            // Named by the row the author picked, not by the service's reason: that reason is written
            // for the log and names the record by id ("Asset not found: <id>"), which on screen is a
            // UUID standing where the file's name should be. The reasons go to the console.
            //
            // A folder whose only failure was writing the folder list is not named. Its files are
            // gone either way, and the records of those files go out in the same gesture: the
            // save-status surface reports the library's writes under one title, and naming the row
            // here as well would say one failure twice.
            const deleteFailures: string[] = [];
            await withAssetsService(async (assetsService) => {
                await assetsService.transaction(async (svc) => {
                    await Promise.all(uniqueTargets.map(async (t) => {
                        const result = t.isGroup
                            ? await svc.deleteGroup(t.category, (t.item as AssetGroup).id, true, { allowReferenced: true })
                            : await svc.deleteAsset(t.item as Asset, { allowReferenced: true });
                        if (!result.success) {
                            console.warn("[assets] delete refused", t.item.id, result.error);
                            if (!isReportedLibraryWrite(result)) {
                                deleteFailures.push(t.item.name);
                            }
                        }
                    }));
                });
            });
            if (deleteFailures.length > 0) {
                uiService.showAlert(t("assets.delete.failedTitle"), deleteFailures.map(name => `- ${name}`).join("\n"));
            }
            onActionComplete();
            return deleteFailures.length === 0;
        } catch (error) {
            console.error("Failed to delete asset", error);
            // The whole run fell over, so there is no per-row list to read and the title is the
            // answer - the same one the per-row refusals go under. Not the error's message, which is
            // the log's. Resolved again here because the service handle above is inside the `try`.
            contextRef.current?.services.get<UIService>(Services.UI).showNotification(
                t("assets.delete.failedTitle"),
                "error",
            );
            return false;
        } finally {
            notifyLoading(false);
        }
    }, [resolveTargets, assets, groups, onActionComplete, withAssetsService, notifyLoading, context, t, tn]);

    /**
     * Copy the marked rows out to a place the author picks.
     *
     * One file exports through a save dialog, so it is named where it is saved; anything else - a
     * multiple selection, a folder, a model bundle - asks for a folder and lands under the names the
     * library holds.
     *
     * A read, so it is offered on a frozen library and asks for no confirmation. The picker and the
     * copying both live in main: a path chosen from the renderer is granted read access only, and
     * the shard paths handed over are checked against the window's grants there before anything is
     * read. Nothing here touches the project, so `onActionComplete` is deliberately not called.
     */
    const handleExport = useCallback(async () => {
        const ctx = contextRef.current;
        if (!ctx) return;

        const uiService = ctx.services.get<UIService>(Services.UI);
        const plan = buildAssetExportPlan({ targets: resolveTargets(), assets, groups });
        if (plan.length === 0) {
            // Reachable from a folder with nothing in it, which looks like a working command until
            // the chosen folder turns out empty afterwards.
            uiService.showNotification(t("assets.export.empty"), "info");
            return;
        }

        notifyLoading(true);
        try {
            const assetsService = ctx.services.get<AssetsService>(Services.Assets);
            const localAssets = assetsService.getLocalAssetsManager();

            // A single file is the case where the folder picker asks the wrong question: the author
            // wants that file somewhere, under a name of their choosing. A bundle asset is a
            // directory and cannot be saved as a file, so it stays on the folder path.
            const single = plan.length === 1 && !isBundleAssetType(plan[0].asset.type) ? plan[0] : null;
            if (single) {
                const saved = await getInterface().assets.exportToFile({
                    sourcePath: localAssets.getLocalAssetPath(single.asset.id),
                    fileName: single.relativePath.split("/").pop() ?? single.relativePath,
                });
                if (!saved.success) {
                    uiService.showNotification(t("assets.export.failed", {
                        error: describeAssetExportFailure({ code: saved.code, reason: saved.error }, t),
                    }), "error");
                    return;
                }
                if (!saved.data.canceled) {
                    uiService.showNotification(tn("assets.export.success", 1), "success");
                }
                return;
            }

            const result = await getInterface().assets.exportToFolder(plan.map(entry => ({
                sourcePath: localAssets.getLocalAssetPath(entry.asset.id),
                relativePath: entry.relativePath,
                isDirectory: isBundleAssetType(entry.asset.type),
            })));

            if (!result.success) {
                uiService.showNotification(t("assets.export.failed", {
                    error: describeAssetExportFailure({ code: result.code, reason: result.error }, t),
                }), "error");
                return;
            }
            if (result.data.canceled) {
                return;
            }

            const exported = result.data.exportedCount ?? 0;
            const failures = result.data.failures ?? [];
            if (failures.length === 0) {
                uiService.showNotification(tn("assets.export.success", exported), "success");
                return;
            }

            // The count leads and the reasons follow in an alert: a run that half worked has to say
            // which files are not in that folder, and a toast is not a place to list them.
            uiService.showNotification(
                t("assets.export.partialCounts", {
                    exported: tn("assets.export.fileCount", exported),
                    failed: failures.length,
                }),
                "warning",
            );
            uiService.showAlert(
                t("assets.export.partialTitle"),
                failures.map(failure => `- ${failure.relativePath}: ${describeAssetExportFailure(failure, t)}`).join("\n"),
            );
        } catch (error) {
            console.error("Failed to export assets", error);
            // Not the error's message: the one thrown on this side names the record it could not
            // turn into a path by its id ("Invalid asset storage id: <id>"). It is in the console.
            uiService.showNotification(
                t("assets.export.failed", { error: t("assets.export.reason.copyFailed") }),
                "error",
            );
        } finally {
            notifyLoading(false);
        }
    }, [resolveTargets, assets, groups, notifyLoading, t, tn]);


    const handleCreateMagicTags = useCallback(async () => {
        const selectedAssets = getSelectedAssets();
        if (selectedAssets.length === 0) return null;

        const ctx = contextRef.current;
        if (!ctx) return null;

        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        
        // Extract filenames from selected assets
        const filenames = selectedAssets.map(asset => asset.name);
        
        try {
            // Analyze filenames and generate template
            const template = assetsService.analyzeMagicTags(filenames);
            return { template, assets: selectedAssets };
        } catch (error) {
            const uiService = ctx.services.get<UIService>(Services.UI);
            uiService.showAlert(
                t("assets.magicTag.parseFailedTitle"),
                error instanceof Error ? error.message : t("assets.unknownError")
            );
            return null;
        }
    }, [getSelectedAssets]);

    const handleApplyMagicTags = useCallback(async (
        selectedAssets: Asset[],
        template: any,
        categoryMapping: Record<number, string>
    ) => {
        const ctx = contextRef.current;
        if (!ctx || refuseHeld(selectedAssets)) return;

        notifyLoading(true);
        
        try {
            const assetsService = ctx.services.get<AssetsService>(Services.Assets);
            
            // Generate preview to get the tags for each file
            const previews = assetsService.generateMagicTagPreview(template, categoryMapping);
            
            // Apply tags to each asset
            await assetsService.transaction(async (svc) => {
                for (let i = 0; i < selectedAssets.length; i++) {
                    const asset = selectedAssets[i];
                    const preview = previews[i];
                    
                    if (preview && preview.tags.length > 0) {
                        // Merge with existing tags
                        const existingTags = asset.tags || [];
                        const newTags = Array.from(new Set([...existingTags, ...preview.tags]));
                        await svc.updateAssetTags(asset, newTags);
                    }
                }
            });

            onActionComplete();
        } catch (error) {
            const uiService = ctx.services.get<UIService>(Services.UI);
            uiService.showAlert(
                t("assets.magicTag.applyFailedTitle"),
                error instanceof Error ? error.message : t("assets.unknownError")
            );
        } finally {
            notifyLoading(false);
        }
    }, [onActionComplete, notifyLoading]);

    return {
        handleCreateGroup,
        handleCreateTextFile,
        handleImport,
        handleRetryImport,
        handleImportToGroup,
        handleImportRemote,
        handleCopy,
        handleCut,
        handlePaste,
        handleRename,
        handleReplaceContent,
        handleDelete,
        handleExport,
        handleCreateMagicTags,
        handleApplyMagicTags,
        /** Non-null while the model import wizard is on screen. */
        modelImportRequest,
        completeModelImport,
        cancelModelImport,
        /** Non-null while the import is waiting on an answer about files that will not play. */
        mediaImportRequest,
        completeMediaImport,
        cancelMediaImport,
        /** Non-null while the conversion for one library asset is on screen. */
        mediaConvertRequest,
        handleConvertMedia,
        finishMediaConvert,
        cancelMediaConvert,
    };
}
