import { createCustomCommandFromSceneRows } from "../../story-commands/extractStoryCommand";
import { openStoryCommandTab } from "../../story-commands/storyCommandTab";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent } from "react";
import { BookOpen, Check, ChevronDown, ChevronRight, Code, FileText, Filter, Image as ImageIcon, Layers, MonitorPlay, Plus, Rows3, Search, Trash2 } from "lucide-react";
import { AgentEditorLockCapsule } from "../../agent/AgentEditorLockCapsule";
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useKeybindings, whenEditorFocused, type KeybindingDefinition } from "@/apps/workspace/hooks";
import { useFreezeGuard, type FreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { useWorkspace } from "@/apps/workspace/context";
import { useAssetSetPickerSource } from "@/apps/workspace/modules/assets/state/useAssetSetPickerSource";
import { resolveAssetDisplayName } from "@/lib/workspace/assets/assetDisplayName";
import { useCommandTranslation, useTranslation } from "@/lib/i18n";
import { getDefById, localizedCommandToken } from "./commands/registry";
import type { EditorComponentProps } from "../../types";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { ConsoleService } from "@/lib/workspace/services/core/ConsoleService";
import type { PanelStateService } from "@/lib/workspace/services/core/PanelStateService";
import type { StoryBlock, StoryBlockId, StoryDocument, StoryScene, StorySceneUpdate } from "@shared/types/story";
import { sceneLayerUses } from "@shared/types/story";
import { listScenesInDocumentOrder } from "@shared/types/story";
import type { Asset } from "@/lib/workspace/services/assets/types";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import type { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { useAssetObjectUrl } from "@/lib/workspace/hooks/useAssetObjectUrl";
import { useAssetFieldNotice } from "@/lib/workspace/hooks/useAssetFieldNotice";
import { AssetSelector } from "@/apps/workspace/modules/assets/components/AssetSelector";
import { withoutDraftJump, type StorySceneEditorTabPayload } from "./storySceneEditorTabId";
import { closeStorySceneEditorTabs } from "../panel/closeStoryEditorTabs";
import {
    STORY_ACTION_CREATE_REQUEST_EVENT,
    STORY_ACTION_CREATOR_PANEL_ID,
    takePendingStoryActionCreateRequest,
    type StoryActionCreateRequestDetail,
} from "./storyActionCreatorEvents";
import { STORY_MOTION_PANEL_ID } from "../../story-motion";
import { STORY_VARIABLES_PANEL_ID, type StoryVariablesPanelPayload } from "../../story-variables";
import { STORY_SNAPSHOT_PANEL_ID, type StorySnapshotPanelPayload } from "../../story-snapshots";
import { launchStoryRowInDevMode } from "./storyRowLaunch";
import { getSpeakerCandidates, InsertRow, STORY_EDIT_BRANCH_CONDITION_EVENT, StoryBlockRow } from "./StorySceneEditorRows";
import { useStableVisibleRows } from "./storyRowIdentity";
import { useStoryRowReveal } from "./useStoryRowReveal";
import { useRowFilterChange } from "./useRowFilterChange";
import { ContextMenu, useContextMenu, type ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { ShortcutContextMenu } from "@/apps/workspace/components/ui/ShortcutContextMenu";
import { useStoryRowRefactorMenu } from "../../refactor/useStoryRowRefactorMenu";
import { publishStoryInspectorState } from "./storyInspectorBridge";
import {
    isSameStoryBlockSelection,
    STORY_BLOCK_SELECTION_TYPE,
    type StoryBlockSelection,
} from "./storySelection";
import { stopVoiceAudition } from "./voiceAudition";
import {
    STORY_DENSITY_METRICS,
    StoryEditorTextStyleProvider,
    storyEditorRootStyle,
    storyGutterWidth,
    useStoryEditorTextFontSize,
} from "./storyEditorTextStyle";
import { useStoryRowHighlight } from "@/apps/workspace/hooks/useStoryRowHighlight";
import { useProjectDistrusted } from "@/apps/workspace/hooks/useProjectDistrusted";
import { StoryRowActionsContext, type StoryRowActions } from "./storyRowActions";
import { StoryPasteWizardModal } from "./StoryPasteWizardModal";
import {
    StoryDocumentScopeProvider,
    storyDocumentFreezeScope,
    toReadOnlyStoryKeybindings,
    toReadOnlyStoryRowActions,
} from "./storySceneReadOnly";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { TranslationKey } from "@shared/i18n";
import { filterOutSelectedDescendants, getCharacterName, getContainerHeaderInfo, getTextSegment, resolveInsertSlotPlacement } from "./storySceneBlockUtils";
import { StoryFindBar } from "./StoryFindBar";
import { StoryRowFilterMenu } from "./StoryRowFilterMenu";
import type { StoryPreviewLayersApi } from "./preview/StoryLayerStackView";
import { previewCameraRowPayload, type StoryPreviewCameraApi } from "./preview/storyPreviewCameraModel";
import { createBlockForCommand } from "./storyActionCommands";
import { appendDeveloperIdSection } from "@/lib/developer";
import { EMPTY_STORY_ROW_FILTER, storyRowFilterSize } from "./storyRowFilter";
import { StoryCommandLineProvider, StoryCommandLineReader } from "./StoryCommandLineView";
import { StoryRowHistoryModal, type StoryRowHistoryTarget } from "../../scene-history/StoryRowHistoryModal";
import { StoryRefNavigationProvider } from "./StoryRefNavigationProvider";
import { storyRowCommentText } from "./StoryRowCommentMark";
import { publishTeamEditingRow } from "../../team/TeamEditingPeers";
import { openStoryCommentPopover, useStoryCommentPopoverTarget, useStoryCommentThreads } from "../../story-comments/storyCommentsState";
import {
    getSegmentSlot,
    replaceInSegment,
    replaceRangesInSegment,
    segmentPlainText,
    type StoryFindMatch,
} from "./storyFindReplace";
import { compileMatcher } from "@/lib/workspace/services/search/textMatcher";
import type { VisibleStoryRow } from "./storySceneEditorTypes";
import type { Character } from "@/lib/workspace/services/character/Character";
import {
    captureStoryEditorScrollAnchor,
    getStoryEditorViewState,
    patchStoryEditorViewState,
    resolveStoryEditorRestoreScrollTop,
    STORY_EDITOR_DENSITIES,
} from "./storyEditorSessionStore";
import { useStorySceneEditorController } from "./useStorySceneEditorController";
import { useStoryFindHighlights } from "./useStoryFindHighlights";
import { NarralangScriptView } from "../narralang/NarralangScriptView";
import { useNarralangScript } from "../narralang/useNarralangScript";
import { useNarralangCommit } from "../narralang/useNarralangCommit";
import { narralangUiEnabled } from "../narralang/narralangUi";
import { subscribeStoryRowHighlight } from "./storyRowHighlightBus";
import { ResizableHandle } from "@/apps/workspace/components/ui/ResizableHandle";
import { StoryScenePreviewPane, type StoryPreviewStageEditApi } from "./preview/StoryScenePreviewPane";
import { resolveStageGizmoRow } from "./preview/stageGizmoModel";
import { useStoryScenePreviewController } from "./preview/useStoryScenePreviewController";
import { STORY_CONSOLE_CHANNEL } from "./preview/storyPreviewConsole";
import {
    STORY_PREVIEW_PANE_DEFAULT_WIDTH,
    STORY_PREVIEW_PANE_MAX_FRACTION,
    STORY_PREVIEW_PANE_MIN_WIDTH,
    type StoryScenePreviewPaneMode,
    type StoryScenePreviewView,
} from "./preview/storyScenePreviewSessionStore";
import {
    dragStoryPreviewDockWidth,
    resolveStoryPreviewDockLayout,
    storyScriptMinWidth,
    STORY_PREVIEW_STACK_MAX_FRACTION,
} from "./preview/storyPreviewDockLayout";
import { useStoryPreviewDockStacked } from "./preview/useStoryPreviewDockStacked";
import { getStoryPreviewHub, useStoryPreviewLayout } from "./preview/storyPreviewHub";
import { createDefaultStoryPreviewFloatRect, readStoryPreviewFloatAnchor } from "./preview/storyPreviewFloatGeometry";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";

/**
 * The catalog id of the command each row-menu entry runs, so the menu prints the chord beside it.
 * Insert below is Shift+Enter's insert after the selection; right-clicking a row outside the
 * selection selects it first.
 */
const STORY_ROW_MENU_SHORTCUTS: Readonly<Record<string, string>> = {
    "insert-below": "story.insert-blank-after-selection",
    duplicate: "story.duplicate",
    "edit-as-text": "story.edit-line",
    delete: "story.delete",
    indent: "story.indent",
    outdent: "story.outdent",
};

/**
 * What an empty scene offers as a starting point. Deliberately the three things a first scene almost
 * always needs — a backdrop, someone on stage, someone talking — rather than a tour of the vocabulary;
 * the manual is one click away for the rest.
 *
 * Held as command ids, not as literal text: these lines are meant to be typed as they read, so they
 * are spelled the way the editor itself spells them (`localizedCommandToken`) and carry the trigger
 * this author actually uses. A chip that says `/show` under an editor that writes `@显示` is teaching
 * the wrong word on the first screen a new author ever sees.
 */
const EMPTY_SCENE_EXAMPLES: readonly { commandId: string; key: TranslationKey }[] = [
    // Spec ids, not tokens - `/bg` is the command whose id is "background" (see `specs/scene.ts`).
    { commandId: "background", key: "story.sceneEditor.emptyExampleBg" },
    { commandId: "show", key: "story.sceneEditor.emptyExampleShow" },
    { commandId: "say", key: "story.sceneEditor.emptyExampleSay" },
];

/** The chip's text: the author's trigger plus the command's spelling in the command language. */
function emptyExampleLine(commandId: string, trigger: string): string {
    const def = getDefById(commandId);
    return `${trigger}${def ? localizedCommandToken(def) : commandId}`;
}

/**
 * The context a row inherits from rows above it: the speaker of the dialogue run it belongs to, or the
 * container it sits inside. Returns null when the row introduces its own context (a group head, a
 * container header, a top-level line) — there is nothing to restate in that case.
 */
function describeScrollContext(
    rows: readonly VisibleStoryRow[],
    characters: Character[],
    firstVisibleId: StoryBlockId | null,
): string | null {
    if (!firstVisibleId) {
        return null;
    }
    const index = rows.findIndex(row => row.block.id === firstVisibleId);
    if (index < 0) {
        return null;
    }
    const row = rows[index];
    // Inside a dialogue run: walk back to its head, which is the row carrying the nametag.
    if (row.groupRole === "member") {
        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
            const candidate = rows[cursor];
            if (candidate.groupRole !== "head") {
                continue;
            }
            const block = candidate.block;
            if (block.kind === "nodeAction" && block.payload.action === "dialogue") {
                return block.payload.characterId
                    ? getCharacterName(characters, block.payload.characterId)
                    : block.payload.speakerName ?? null;
            }
            return null;
        }
        return null;
    }
    // Inside a container: the nearest ancestor still above the viewport names the block.
    if (row.depth > 0) {
        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
            const candidate = rows[cursor];
            if (candidate.depth < row.depth) {
                return getContainerHeaderInfo(candidate.block)?.pill ?? null;
            }
        }
    }
    return null;
}

/** A row's `py-1`, the part of its height the density's box does not cover. */
const ROW_VERTICAL_PADDING_PX = 8;

/**
 * How many frames a returning tab waits for its open slot's row to be windowed back in before it
 * stops trying to put the caret back. The list measures within a frame or two of being shown.
 */
const SLOT_REFOCUS_MAX_FRAMES = 20;

/** "No drag in progress", as one shared value — a fresh `new Set()` would re-render every row. */
const EMPTY_DRAG_GROUP: Set<StoryBlockId> = new Set();

/** The docked preview under the script: never more than its share of the body's height. */
const STACKED_PREVIEW_STYLE: CSSProperties = { maxHeight: `${STORY_PREVIEW_STACK_MAX_FRACTION * 100}%` };

const SCENE_FIELD_LABEL_CLASS = "mb-1 block text-2xs text-fg-muted";
const SCENE_TEXT_FIELD_CLASS = "w-full rounded-md border border-edge bg-surface-raised px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-primary/50";

/**
 * The card above the rows: the scene's name, its description and its default backdrop.
 *
 * Every field here commits through `updateSceneMetadata`, which is `StoryService.updateScene` - and
 * that is **not** one of the operations a live session carries, while the scene record it patches
 * *is* part of what every machine in a room fingerprints. So the card is switched off, with the
 * reason on it, while a session owns this story; the story panel's Rename still works, because a
 * rename travels.
 *
 * The same call is refused by an ordinary freeze at the write boundary, so the card is switched off
 * for that too. It was not, and the fields went on accepting input whose writes were then dropped -
 * a scene that looked renamed until its tab was reopened.
 */
export function StorySceneOverviewBlock(props: {
    document: StoryDocument;
    scene: StoryScene;
    backgroundAsset: Asset<AssetType.Image> | null;
    onUpdateScene: (patch: StorySceneUpdate) => boolean;
    panelStateService: PanelStateService | null;
    /** The workspace's freeze on this story: every field commits through the same call. */
    writes: FreezeGuard;
}) {
    const { t } = useTranslation();
    const { document, scene, backgroundAsset, onUpdateScene, panelStateService, writes } = props;
    const [nameValue, setNameValue] = useState(scene.name);
    const [descriptionValue, setDescriptionValue] = useState(scene.description ?? "");
    const [selectorOpen, setSelectorOpen] = useState(false);
    const selectButtonRef = useRef<HTMLButtonElement | null>(null);
    const backgroundAssetId = scene.defaultBackgroundAssetId ?? null;
    const { url, loading, error } = useAssetObjectUrl(backgroundAssetId);
    const backgroundNotice = useAssetFieldNotice(backgroundAssetId, Boolean(error));
    const workspace = useWorkspace();
    // The same field the scene inspector edits, so it offers the same choices. It was the one
    // surface of `defaultBackgroundAssetId` that did not, which read as the panel and the card
    // disagreeing about what a scene background can be.
    const assetSets = useAssetSetPickerSource({
        context: workspace.context,
        isInitialized: workspace.isInitialized,
        assetType: AssetType.Image,
        enabled: true,
    });

    // Collapsed by default once the scene is set up; expanded on a freshly created scene (no default
    // background yet) so the author is prompted to name it and pick a backdrop. A manual toggle is
    // remembered per scene (persisted with the rest of the editor view state), and takes precedence
    // over the config-derived default on reopen. Read once on mount — the tab is keep-alive, so this
    // component instance lives for the tab's lifetime and the default must not flip out from under a
    // toggle when the scene object updates.
    const [collapsed, setCollapsed] = useState<boolean>(() => {
        const stored = panelStateService ? getStoryEditorViewState(panelStateService, scene.id)?.overviewCollapsed : undefined;
        return stored ?? Boolean(scene.defaultBackgroundAssetId);
    });

    const toggleCollapsed = useCallback(() => {
        setCollapsed(prev => {
            const next = !prev;
            if (panelStateService) {
                patchStoryEditorViewState(panelStateService, scene.id, { overviewCollapsed: next });
            }
            return next;
        });
    }, [panelStateService, scene.id]);

    useEffect(() => {
        setNameValue(scene.name);
        setDescriptionValue(scene.description ?? "");
    }, [scene.description, scene.name]);

    const commitName = useCallback(() => {
        const nextName = nameValue.trim() || scene.name || t("story.sceneEditor.defaultSceneName");
        const changed = onUpdateScene({ name: nextName });
        if (!changed) {
            setNameValue(scene.name);
        }
    }, [nameValue, onUpdateScene, scene.name, t]);

    const commitDescription = useCallback(() => {
        const nextDescription = descriptionValue.trim();
        const changed = onUpdateScene({ description: nextDescription });
        if (!changed) {
            setDescriptionValue(scene.description ?? "");
        }
    }, [descriptionValue, onUpdateScene, scene.description]);

    const handleSelectBackground = useCallback((assets: Asset[]) => {
        const selected = assets[0];
        if (!selected) {
            return;
        }
        onUpdateScene({ defaultBackgroundAssetId: selected.id });
        setSelectorOpen(false);
    }, [onUpdateScene]);

    const clearBackground = useCallback(() => {
        onUpdateScene({ defaultBackgroundAssetId: null });
    }, [onUpdateScene]);

    const backgroundLabel = backgroundAsset?.name
        // A set has no record in the image library, so the "this picture is gone" phrase would be
        // printed over one that resolves. Both kinds of id go through the one function that answers
        // for both.
        ?? (backgroundAssetId && workspace.context
            ? resolveAssetDisplayName(workspace.context.services, backgroundAssetId)
            : null)
        ?? (backgroundAssetId ? t("story.background.missingImage") : t("story.background.none"));

    return (
        <div className="mx-3 mb-3 overflow-hidden rounded-lg border border-edge bg-fill-subtle">
            <button
                type="button"
                onClick={toggleCollapsed}
                aria-expanded={!collapsed}
                data-tip={collapsed ? t("common.expand") : t("common.collapse")}
                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left outline-none transition-colors hover:bg-fill"
            >
                {collapsed ? (
                    <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" />
                ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-fg-subtle" />
                )}
                {collapsed ? (
                    <>
                        <span className="relative h-9 w-16 shrink-0 overflow-hidden rounded-md border border-edge bg-surface">
                            {url ? (
                                <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
                            ) : (
                                <span className="flex h-full w-full items-center justify-center text-fg-subtle">
                                    <ImageIcon className="h-4 w-4" />
                                </span>
                            )}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-fg">{scene.name}</span>
                            <span className="block truncate text-2xs text-fg-subtle">
                                {scene.description?.trim() || t("story.sceneEditor.noDescription")}
                            </span>
                        </span>
                    </>
                ) : (
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-primary" />
                        <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-fg">{scene.name}</span>
                            <span className="block truncate text-2xs text-fg-subtle">{document.name}</span>
                        </span>
                    </span>
                )}
            </button>

            {collapsed ? null : (
            <div className="border-t border-edge p-3">
            <div
                className="grid items-start gap-3"
                style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" }}
            >
                <button
                    type="button"
                    className="group relative aspect-[16/9] min-h-40 overflow-hidden rounded-md border border-edge bg-surface text-left focus-visible:outline-none disabled:cursor-not-allowed"
                    onClick={() => setSelectorOpen(true)}
                    {...writes.writes(false, backgroundAssetId ? t("story.sceneEditor.changeBackgroundTitle") : t("story.sceneEditor.selectBackgroundTitle"))}
                >
                    {url ? (
                        <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-fg-subtle">
                            <ImageIcon className="h-6 w-6 text-fg-subtle" />
                            <span className="max-w-[80%] truncate">{backgroundLabel}</span>
                        </div>
                    )}
                    {loading ? (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-xs text-white">
                            {t("common.loading")}
                        </div>
                    ) : null}
                    <div className="absolute inset-x-0 bottom-0 flex min-h-9 items-center justify-between gap-2 bg-black/55 px-3 py-2 text-xs text-white backdrop-blur-sm">
                        <span className="min-w-0 truncate">{backgroundLabel}</span>
                        <span className="shrink-0 text-primary opacity-0 transition-opacity group-hover:opacity-100">
                            {backgroundAssetId ? t("story.sceneEditor.change") : t("story.sceneEditor.select")}
                        </span>
                    </div>
                </button>

                <div className="grid min-w-0 gap-3">
                    <div>
                        <label className={SCENE_FIELD_LABEL_CLASS}>{t("story.sceneEditor.sceneName")}</label>
                        <input
                            className={SCENE_TEXT_FIELD_CLASS}
                            value={nameValue}
                            maxLength={120}
                            // `readOnly` rather than `disabled`, here and on the description: a
                            // greyed-out field cannot be selected, and the text in these two is
                            // worth reading during a session even when it cannot be changed.
                            readOnly={writes.frozen}
                            data-tip={writes.frozen ? writes.reason : undefined}
                            onChange={event => setNameValue(event.target.value)}
                            onBlur={commitName}
                            onKeyDown={event => {
                                if (isImeKeyEvent(event)) {
                                    return;
                                }
                                // Escape exits and saves, like everywhere else in the editor — blurring
                                // is what commits. Reverting here made Escape mean three different
                                // things across one tab; undo is Mod+Z's job.
                                if (event.key === "Enter" || event.key === "Escape") {
                                    event.preventDefault();
                                    event.currentTarget.blur();
                                }
                            }}
                        />
                    </div>

                    <div>
                        <label className={SCENE_FIELD_LABEL_CLASS}>{t("common.description")}</label>
                        <textarea
                            className={`${SCENE_TEXT_FIELD_CLASS} min-h-20 resize-y leading-relaxed`}
                            value={descriptionValue}
                            rows={3}
                            maxLength={600}
                            placeholder={t("story.sceneEditor.noDescription")}
                            readOnly={writes.frozen}
                            data-tip={writes.frozen ? writes.reason : undefined}
                            onChange={event => setDescriptionValue(event.target.value)}
                            onBlur={commitDescription}
                            onKeyDown={event => {
                                if (isImeKeyEvent(event)) {
                                    return;
                                }
                                // Exit and save (onBlur commits). Enter stays a newline — this one is
                                // genuinely multi-line, unlike a story row.
                                if (event.key === "Escape") {
                                    event.preventDefault();
                                    event.currentTarget.blur();
                                }
                            }}
                        />
                    </div>

                    <div>
                        <label className={SCENE_FIELD_LABEL_CLASS}>{t("story.sceneEditor.defaultBackground")}</label>
                        <div className="flex gap-2">
                            <button
                                ref={selectButtonRef}
                                type="button"
                                className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-edge bg-surface-raised px-3 text-left text-sm text-fg-muted hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => setSelectorOpen(true)}
                                {...writes.writes()}
                            >
                                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                                <span className={["truncate", backgroundAsset ? "" : "text-fg-subtle"].join(" ")}>
                                    {backgroundLabel}
                                </span>
                            </button>
                            <button
                                type="button"
                                className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-edge bg-fill-subtle text-fg-muted hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                                {...writes.writes(!backgroundAssetId, t("story.sceneEditor.clearBackground"))}
                                aria-label={t("story.sceneEditor.clearBackground")}
                                onClick={clearBackground}
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                        {backgroundNotice ? (
                            <div className="mt-1 text-2xs text-warning/90">
                                {backgroundNotice}
                            </div>
                        ) : null}
                    </div>
                </div>
            </div>
            </div>
            )}

            <AssetSelector
                visible={selectorOpen}
                assetType={AssetType.Image}
                onClose={() => setSelectorOpen(false)}
                onConfirm={handleSelectBackground}
                selectedIds={backgroundAssetId ? [backgroundAssetId] : []}
                anchorRef={selectButtonRef}
                title={t("story.sceneEditor.selectDefaultBackground")}
                multiple={false}
                {...(assetSets.virtualGroups
                    ? { virtualGroups: assetSets.virtualGroups, resolveAssetPreviewUrl: assetSets.resolveAssetPreviewUrl }
                    : {})}
            />
        </div>
    );
}

export function StorySceneEditorTab({ tabId, payload, active }: EditorComponentProps<StorySceneEditorTabPayload | undefined>) {
    const { t, tn } = useTranslation();
    // Subscribed to, not called: the empty scene's example chips spell their commands through the
    // registry's imperative read, which cannot tell React it went stale. Without this the chips keep
    // the old vocabulary after a language change until something else re-renders the tab.
    useCommandTranslation();
    // Adding, duplicating, reordering and deleting rows write the scene. Reading it, playing from a row,
    // opening the inspector, changing the row density and *finding* all stay live while frozen -
    // density is editor state, not project data, and find on its own only navigates. Replace does
    // write, and is gated on the guard in both the bar and the callbacks (`replaceCurrentMatch`).
    //
    // Scoped to this tab's story: everything routed through this guard writes that one document. The
    // paths that reach further - a paste that creates characters or carries translations - ask the
    // controller's unscoped answer instead.
    const storyScope = storyDocumentFreezeScope(payload?.storyId);
    const freeze = useFreezeGuard(storyScope);
    // A third refusal, and neither of the two above stands in for it: a project that arrived from a
    // package or a remote source stays fully readable and fully editable, and only its EXECUTION
    // waits on the author vouching for it in Settings. The one thing in this editor that executes is
    // "play from here", which is why this is read here and nowhere else in the file.
    const distrusted = useProjectDistrusted();
    const editor = useStorySceneEditorController(tabId, payload);
    // The command reference overlay, opened from the header. Local state, not a panel — it is a
    // read-only reference the author dips into, not a docked surface, so it mirrors the cheat sheet.
    // A drag starts once the pointer has moved a few pixels. Without the distance every press on the
    // grip began one, flashing the selection to its "in the air" dim on a plain click.
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    );
    /** The rows currently in the air. Empty except during a drag; see {@link handleDragStart}. */
    const [draggingGroup, setDraggingGroup] = useState<Set<StoryBlockId>>(EMPTY_DRAG_GROUP);
    /**
     * Whether the scene is being read as a script instead of as rows.
     *
     * Deliberately not persisted, and deliberately not a tab of its own. It is a way of *looking* at
     * the scene the author reaches for and then leaves — the rows are where the work happens — and a
     * remembered one would reopen a chapter in the surface that cannot yet edit it.
     *
     * The row list is hidden rather than unmounted while this is on: it holds the scroll position,
     * the virtualiser's measurements and the controller's refs, and throwing those away and rebuilding
     * them is exactly the cost a view toggle must not have. Declared this high because the keybinding
     * table below stands down while it is true.
     */
    const [scriptOpen, setScriptOpen] = useState(false);
    const flushScript = useRef<(() => boolean) | null>(null);
    // The find bar's opener lives with the rest of the find state, further down; the binding table is
    // built before it exists, so it reaches the current one through a ref.
    const openFindRef = useRef<() => void>(() => {});
    /** Reads a row's line as the row prints it; published by the {@link StoryCommandLineReader} below. */
    const rowLineReaderRef = useRef<((block: StoryBlock) => string | null) | null>(null);
    /** The row whose history dialog is open (row menu ▸ View line history), or null. */
    const [rowHistoryTarget, setRowHistoryTarget] = useState<StoryRowHistoryTarget | null>(null);
    const readRowLineForHistory = useCallback((block: StoryBlock) => rowLineReaderRef.current?.(block) ?? null, []);
    const rowLineOf = useCallback((blockId: StoryBlockId): string | null => {
        const block = editor.scene?.blocks[blockId];
        return block ? rowLineReaderRef.current?.(block) ?? null : null;
    }, [editor.scene]);
    /** F2 and the row menu's 以文本形式编辑: the row opened as text, caret at the end. */
    const editRowAsText = useCallback((blockId: StoryBlockId | null) => {
        if (!blockId) {
            return;
        }
        // A branch that carries a condition has no line to edit; what there is to edit is the
        // condition, so F2 opens that.
        const block = editor.scene?.blocks[blockId];
        if (block?.kind === "control" && block.payload.control === "conditionBranch" && block.payload.branch !== "else") {
            window.dispatchEvent(new CustomEvent(STORY_EDIT_BRANCH_CONDITION_EVENT, { detail: { blockId } }));
            return;
        }
        editor.editRowAsText(blockId, rowLineOf(blockId));
    }, [editor.editRowAsText, editor.scene, rowLineOf]);

    const keybindings = useMemo<KeybindingDefinition[]>(() => [
        {
            id: "find",
            key: "mod+f",
            description: t("story.keybindings.find"),
            // Writing is when you search: the caret is in a row far more often than not, and a find
            // that first needed an Escape out of the line was a find that looked broken.
            allowInEditable: true,
            handler: () => openFindRef.current(),
        },
        {
            id: "delete",
            key: "delete",
            description: t("story.keybindings.deleteRows"),
            handler: () => {
                void editor.deleteSelection({ confirmMultiple: false });
            },
        },
        {
            // Backspace first tries the blank-line closure - a single selected leaf action row becomes an
            // empty line with the caret in it, and the *next* Backspace on that line is what removes the
            // row. Everything it declines (multi-selection, containers, text rows) falls through to the
            // delete this binding has always been.
            id: "backspace",
            key: "backspace",
            description: t("story.keybindings.deleteRowsConfirm"),
            handler: () => {
                if (editor.replaceRowWithBlankLine()) {
                    return;
                }
                void editor.deleteSelection({ confirmMultiple: true });
            },
        },
        {
            id: "undo",
            key: "mod+z",
            description: t("story.keybindings.undo"),
            handler: editor.undoEdit,
        },
        {
            id: "redo",
            key: "mod+shift+z",
            description: t("story.keybindings.redo"),
            handler: editor.redoEdit,
        },
        {
            id: "edit-active",
            key: "enter",
            description: t("story.keybindings.editRow"),
            handler: editor.enterEditOrInspectorForActive,
        },
        {
            id: "edit-line",
            key: "f2",
            description: t("story.keybindings.editRowAsText"),
            handler: () => editRowAsText(editor.activeBlockId),
        },
        {
            // The inspector's own Escape only fires with focus inside it; opened via Enter, focus stays
            // on the row, so this is the rung that closes it. Bindings default to `allowInEditable:
            // false`, so this never steals Escape from a text edit or an insert slot (those have their
            // own). See the exit ladder in docs/story-editor-interaction-model.md.
            id: "close-inspector",
            key: "escape",
            description: t("story.keybindings.closeInspector"),
            handler: editor.closeInspector,
        },
        {
            id: "insert-blank-after-selection",
            key: "shift+enter",
            description: t("story.keybindings.insertRow"),
            handler: editor.startInsertAfterSelection,
        },
        {
            id: "indent",
            key: "tab",
            description: t("story.keybindings.indent"),
            handler: () => editor.indentSelection("in"),
        },
        {
            id: "outdent",
            key: "shift+tab",
            description: t("story.keybindings.outdent"),
            handler: () => editor.indentSelection("out"),
        },
        {
            id: "select-all",
            key: "mod+a",
            description: t("story.keybindings.selectAll"),
            handler: editor.selectAllRows,
        },
        {
            id: "duplicate",
            key: "mod+d",
            description: t("story.keybindings.duplicateRows"),
            handler: editor.duplicateSelection,
        },
        {
            id: "move-selection-down",
            key: "arrowdown",
            description: t("story.keybindings.moveSelectionDown"),
            handler: () => editor.moveActiveRowSelection("down"),
        },
        {
            id: "move-selection-up",
            key: "arrowup",
            description: t("story.keybindings.moveSelectionUp"),
            handler: () => editor.moveActiveRowSelection("up"),
        },
        {
            id: "extend-selection-down",
            key: "shift+arrowdown",
            description: t("story.keybindings.extendSelectionDown"),
            handler: () => editor.extendRowSelection("down"),
        },
        {
            id: "extend-selection-up",
            key: "shift+arrowup",
            description: t("story.keybindings.extendSelectionUp"),
            handler: () => editor.extendRowSelection("up"),
        },
        {
            id: "move-row-down",
            key: "alt+arrowdown",
            description: t("story.keybindings.moveRowDown"),
            handler: () => editor.moveSelectedRows("down"),
        },
        {
            id: "move-row-up",
            key: "alt+arrowup",
            description: t("story.keybindings.moveRowUp"),
            handler: () => editor.moveSelectedRows("up"),
        },
        {
            id: "fold-row",
            key: "arrowleft",
            description: t("story.keybindings.foldRow"),
            handler: () => editor.foldActiveRow("collapse"),
        },
        {
            id: "unfold-row",
            key: "arrowright",
            description: t("story.keybindings.unfoldRow"),
            handler: () => editor.foldActiveRow("expand"),
        },
        {
            id: "select-first",
            key: "home",
            description: t("story.keybindings.selectFirst"),
            handler: () => editor.jumpRowSelection("first"),
        },
        {
            id: "select-last",
            key: "end",
            description: t("story.keybindings.selectLast"),
            handler: () => editor.jumpRowSelection("last"),
        },
        {
            id: "select-first-mod",
            key: "mod+home",
            description: t("story.keybindings.selectFirst"),
            handler: () => editor.jumpRowSelection("first"),
        },
        {
            id: "select-last-mod",
            key: "mod+end",
            description: t("story.keybindings.selectLast"),
            handler: () => editor.jumpRowSelection("last"),
        },
        {
            id: "page-down",
            key: "pagedown",
            description: t("story.keybindings.pageDown"),
            handler: () => editor.pageRowSelection("down"),
        },
        {
            id: "page-up",
            key: "pageup",
            description: t("story.keybindings.pageUp"),
            handler: () => editor.pageRowSelection("up"),
        },
    ], [
        editRowAsText,
        editor.activeBlockId,
        editor.closeInspector,
        editor.deleteSelection,
        editor.duplicateSelection,
        editor.enterEditOrInspectorForActive,
        editor.extendRowSelection,
        editor.indentSelection,
        editor.jumpRowSelection,
        editor.moveActiveRowSelection,
        editor.moveSelectedRows,
        editor.pageRowSelection,
        editor.redoEdit,
        editor.replaceRowWithBlankLine,
        editor.selectAllRows,
        editor.startInsertAfterSelection,
        editor.undoEdit,
        t,
    ]);

    // Frozen: the editing bindings stay registered and do nothing. See `storySceneReadOnly` for why
    // they are not simply unregistered.
    const effectiveKeybindings = useMemo(
        () => toReadOnlyStoryKeybindings(keybindings, freeze.frozen),
        [freeze.frozen, keybindings],
    );

    useKeybindings({
        keybindings: effectiveKeybindings,
        // Every binding in the table acts on the row selection, and the script view has none — its
        // Delete would delete rows the author cannot see. Monaco brings its own find and its own
        // navigation, so nothing is lost by standing down for as long as it is on screen.
        enabled: editor.isInitialized && !scriptOpen && Boolean(editor.context && payload?.storyId && payload.sceneId),
        when: whenEditorFocused(tabId),
        idPrefix: `story-scene-editor-${tabId}`,
        catalogPrefix: "story.",
    });

    // The command manual is not registered here: it stays on the rail for as long as any scene is
    // open, which no single tab can know (see `StoryCommandManualDock`).

    /**
     * The Variables panel is a static module (see `modules/story-variables`) - it exists whether or
     * not a story is open, because saved and global variables are project resources. All this tab
     * owns is the SCENE section, which the panel renders from this payload.
     *
     * The cleanup is conditional on purpose. Two scene tabs can be open, and when the author
     * switches from A to B, React may run B's effect before A's cleanup - so an unconditional clear
     * would wipe the payload B has just published and silently empty the scene section. The payload
     * carries `tabId` precisely so a tab can ask "is this still mine?" before clearing it. Do not
     * "simplify" this back to `updatePayload(id, undefined)`.
     */
    useEffect(() => {
        if (!active || !editor.isInitialized || !editor.context || !payload?.storyId || !payload.sceneId) {
            return;
        }
        const uiService = editor.context.services.get<UIService>(Services.UI);
        uiService.panels.updatePayload(STORY_VARIABLES_PANEL_ID, {
            tabId,
            storyId: payload.storyId,
            sceneId: payload.sceneId,
            storyName: editor.document?.name,
            sceneName: editor.scene?.name,
        });
        return () => {
            const current = uiService.panels.getPayload<StoryVariablesPanelPayload>(STORY_VARIABLES_PANEL_ID);
            if (current?.tabId === tabId) {
                uiService.panels.updatePayload(STORY_VARIABLES_PANEL_ID, undefined);
            }
        };
    }, [active, editor.context, editor.document?.name, editor.isInitialized, editor.scene?.name, payload?.sceneId, payload?.storyId, tabId]);

    /**
     * The Scene Snapshot panel is a static module too (see `modules/story-snapshots`), for a reason
     * of its own: the panel is where an author manages snapshots, and it used to be registered here,
     * so the only way to reach it was to open a scene and focus its tab. All this tab owns is which
     * scene the panel is showing.
     *
     * Cleared conditionally on the same argument as the Variables payload above.
     */
    useEffect(() => {
        if (!active || !editor.isInitialized || !editor.context || !payload?.storyId || !payload.sceneId) {
            return;
        }
        const uiService = editor.context.services.get<UIService>(Services.UI);
        uiService.panels.updatePayload(STORY_SNAPSHOT_PANEL_ID, {
            tabId,
            storyId: payload.storyId,
            sceneId: payload.sceneId,
            storyName: editor.document?.name,
            sceneName: editor.scene?.name,
        });
        return () => {
            const current = uiService.panels.getPayload<StorySnapshotPanelPayload>(STORY_SNAPSHOT_PANEL_ID);
            if (current?.tabId === tabId) {
                uiService.panels.updatePayload(STORY_SNAPSHOT_PANEL_ID, undefined);
            }
        };
    }, [active, editor.context, editor.document?.name, editor.isInitialized, editor.scene?.name, payload?.sceneId, payload?.storyId, tabId]);

    useEffect(() => {
        if (!active || !editor.isInitialized || !editor.context || !payload?.storyId || !payload.sceneId) {
            return;
        }
        const uiService = editor.context.services.get<UIService>(Services.UI);
        uiService.panels.updatePayload(STORY_MOTION_PANEL_ID, {
            storyId: payload.storyId,
            sceneId: payload.sceneId,
            blockId: editor.activeBlockId ?? undefined,
            storyName: editor.document?.name,
            sceneName: editor.scene?.name,
        });
    }, [active, editor.activeBlockId, editor.context, editor.document?.name, editor.isInitialized, editor.scene?.name, payload?.sceneId, payload?.storyId]);

    // Gates the bridge republish to real changes of what the rail draws, so typing in another row —
    // which rewrites the whole scene snapshot every keystroke — does not re-render the panel.
    const lastInspectorSigRef = useRef<{
        blockId: string | null;
        payload: unknown;
        characters: unknown;
        sceneList: string;
        sceneMeta: string;
    } | null>(null);
    // Latest controller handle, read by the bridge's published callbacks so they never edit through a
    // stale scene snapshot. The republish gate below fires only when the inspected block changes, so
    // between republishes an untracked scene change (a quickParam click or a drag on another row) would
    // otherwise leave the panel's callbacks closed over the pre-change scene — the next panel edit would
    // then record that stale scene as its undo snapshot, so one Ctrl+Z silently reverts two edits.
    const editorRef = useRef(editor);
    /** The layer view's opener, for the inspector bridge published before it is defined. */
    const showLayerViewRef = useRef<() => void>(() => undefined);
    editorRef.current = editor;

    // Whole-scene writes that arrive from elsewhere (a script import, run from the story panel or the
    // palette) leave their checkpoint by naming this scene's history scope - see
    // `useStorySceneEditorController`. Nothing to register here any more.

    const sortableRowIds = useMemo(() => editor.visibleRows.map(row => row.block.id), [editor.visibleRows]);

    /**
     * How many rows a grip on a SELECTED row would pick up — the selection, deduped to roots the way
     * every other selection-scoped action dedupes it. Resolved once for the whole list because the row
     * needs only the number, which keeps it a primitive at the `memo` boundary.
     */
    const selectionDragSize = useMemo(() => {
        const scene = editor.scene;
        if (!scene || editor.selectedBlockIds.size < 2) {
            return 1;
        }
        return filterOutSelectedDescendants(scene, [...editor.selectedBlockIds]).length;
    }, [editor.scene, editor.selectedBlockIds]);

    /**
     * The row list is windowed: only the rows on screen (plus a little overscan) exist in the DOM.
     *
     * Interaction cost is already flat — the rows are memoised — but *mounting* was not. Opening a
     * 400-row scene cost one 340ms frozen frame, and that is linear: a 1500-line chapter froze the
     * window for over a second on this machine and several times that on a slow one. Windowing makes
     * opening a scene cost what a screenful costs, whatever the chapter's length.
     *
     * `scrollMargin` is what makes it agree with the rest of the column: the scene overview sits above
     * the list inside the same scroller, so the virtualiser has to know the list does not start at
     * scroll offset zero. Heights are measured rather than assumed, because a wrapped line of dialogue
     * is taller than a `/bg` row and the estimate only has to be close enough to size the scrollbar.
     */
    const rowListRef = useRef<HTMLDivElement | null>(null);
    /**
     * The list element as state, so the margin is measured when the list actually mounts.
     *
     * The tab renders a loading view first, and the scene, its rows and the active flag can all be
     * settled before the list exists. Effects keyed on those never ran again once it did: the margin
     * stayed 0, every row sat a whole overview card lower than the virtualiser believed, and once that
     * was more than the overscan the top of the viewport came up empty.
     */
    const [rowListElement, setRowListElement] = useState<HTMLDivElement | null>(null);
    const attachRowList = useCallback((element: HTMLDivElement | null) => {
        rowListRef.current = element;
        setRowListElement(element);
    }, []);
    const [rowListMargin, setRowListMargin] = useState(0);

    // Read once for the whole list. As a prop it crosses the rows' memo boundary, which is what makes
    // them all repaint when the author changes it in the (separate) Settings window.
    const rowHighlight = useStoryRowHighlight();
    /**
     * Whether this scene carries any review thread, or is being given its first. When it does, every
     * row reserves the comment column so the marks stand in one line down the scene.
     */
    const commentThreads = useStoryCommentThreads();
    const commentPopoverTarget = useStoryCommentPopoverTarget();
    const commentColumn = useMemo(() => {
        const blocks = editor.scene?.blocks;
        if (!blocks) return false;
        return commentThreads.some(thread => Boolean(blocks[thread.blockId]))
            || Boolean(commentPopoverTarget && blocks[commentPopoverTarget.blockId]);
    }, [commentThreads, commentPopoverTarget, editor.scene]);
    /**
     * Hold each mounted row's projection at one identity for as long as it projects the same line.
     *
     * Applied here rather than in the controller because it is only wanted for the rows about to
     * mount: the list is windowed, and signing every row of a long scene to serve the screenful on it
     * would cost more than the repaint this saves. See `storyRowIdentity`.
     */
    const stabilizeRow = useStableVisibleRows();
    const estimatedRowHeight = STORY_DENSITY_METRICS[editor.density].rowBox + ROW_VERTICAL_PADDING_PX;
    const rowVirtualizer = useVirtualizer({
        count: editor.visibleRows.length,
        getScrollElement: () => editor.scrollContainerRef.current,
        estimateSize: () => estimatedRowHeight,
        overscan: 12,
        scrollMargin: rowListMargin,
        getItemKey: index => editor.visibleRows[index]?.block.id ?? index,
    });

    /**
     * The overview block's height changes (collapse, a background image loading), and the list's start
     * offset with it. A stale margin puts every row a constant distance from where the scrollbar says
     * it is, so this has to keep up with the card above it.
     *
     * What it must NOT do is run on every commit, which is what it used to do. The read is two
     * `getBoundingClientRect` calls inside a layout effect - so it forces a synchronous style and
     * layout pass immediately after React has just added and removed rows - and the virtualiser
     * commits on every frame of a scroll. On a 500-row scene that was the single most expensive thing
     * a fast scroll did, 12% of the main thread, for a value that cannot change while scrolling:
     * the expression is scroll-invariant by construction (the list's top falls by exactly what
     * `scrollTop` gains), so every one of those passes recomputed the number it already had.
     *
     * It is now driven by the two things that CAN move the list: the card above it changing size, and
     * the scroller itself changing size. Both arrive through one ResizeObserver, which reports a box
     * without forcing anything. The keyed re-measure below it covers the rest - a different scene, a
     * different row count, a slot opening - where the list's own start can move within one commit.
     */
    const measureRowListMargin = useCallback(() => {
        const list = rowListRef.current;
        const scroller = editor.scrollContainerRef.current;
        if (!list || !scroller) {
            return;
        }
        const margin = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        setRowListMargin(previous => (Math.abs(previous - margin) > 0.5 ? margin : previous));
    }, [editor.scrollContainerRef]);

    useLayoutEffect(() => {
        const list = rowListElement;
        const scroller = editor.scrollContainerRef.current;
        if (!list || !scroller) {
            return;
        }
        measureRowListMargin();
        const observer = new ResizeObserver(() => measureRowListMargin());
        observer.observe(scroller);
        // The scene overview card: the list's only sibling above it, and the one whose height the
        // margin actually is.
        const above = list.previousElementSibling;
        if (above) {
            observer.observe(above);
        }
        return () => observer.disconnect();
    }, [measureRowListMargin, editor.scrollContainerRef, editor.scene?.id, rowListElement]);

    // A commit that can move the list's start without resizing anything the observer watches.
    useLayoutEffect(() => {
        measureRowListMargin();
    }, [measureRowListMargin, active, editor.density, editor.visibleRows.length, editor.editorMode.kind]);

    /**
     * Throw away the measured heights when the density changes.
     *
     * The cache is keyed by row id, and a density switch changes every row's height without changing a
     * single id — so the cache survives it and each row lands at the *previous* density's offset. The
     * rows themselves are the new height, so they overlap: `comfortable`'s dialogue blocks stacked
     * 40px apart, the standard row pitch, with the text of one block printing over the next.
     *
     * The per-element ResizeObserver does not save it either: it re-measures whatever is mounted, and
     * a windowed list has a screenful. Dropping the cache outright is the honest answer — every row
     * re-measures as it comes into view, which is what happens on first open anyway.
     */
    useLayoutEffect(() => {
        rowVirtualizer.measure();
    }, [editor.density, rowVirtualizer]);

    /**
     * Where the active "after this row" slot is drawn: the row that hosts it, and the depth it sits at.
     *
     * `afterBlockId` names the row the line lands after, and for an ordinary row that is also the row
     * the slot is drawn under. A container header is the exception. The line it commits is a SIBLING
     * of the container (see `getInsertionTargetAfter`), so drawing the slot between the header and its
     * first child promised a line inside the container and then wrote one after it - in a menu, Enter
     * appeared to add a stray row elsewhere while the slot came back under the header. Hosting the
     * slot on the container's last visible descendant draws it exactly where the line will land; a
     * collapsed container has no visible descendants, so it hosts its own slot and nothing changes.
     */
    const insertSlotPlacement = editor.editorMode.kind === "insert" && !editor.editorMode.slot.replaceBlockId
        ? resolveInsertSlotPlacement(editor.editorMode.slot, editor.visibleRows)
        : null;
    /**
     * The row whose wrapper currently holds the insert slot, or null when no slot is inside one.
     *
     * A slot is not a row of its own: it renders *inside* its host row's wrapper — the very element
     * the virtualiser measures — so opening or closing one changes that row's height without changing
     * a single row id, exactly like a density switch does. Which row hosts it depends on the slot:
     * a rewrite renders in place of the row, an "insert above" in front of it, everything else after
     * it. A slot with no host (`afterBlockId` null and no before-target) renders outside the list and
     * moves nothing.
     */
    const insertSlotHostId: StoryBlockId | null = editor.editorMode.kind === "insert"
        ? editor.editorMode.slot.replaceBlockId
            ?? editor.editorMode.slot.target?.beforeBlockId
            ?? insertSlotPlacement?.hostId
            ?? editor.editorMode.slot.afterBlockId
        : null;
    const measuredSlotHostRef = useRef<StoryBlockId | null>(null);
    /**
     * Re-measure the host before the browser paints, instead of a frame later.
     *
     * Backspace on an empty dialogue deletes the row and opens a blank slot where it stood, in the
     * previous row's wrapper. Both land in one commit, but only one of them is a fact the virtualiser
     * knows: the list is one row shorter, so every row below moves *up* by the deleted row's height —
     * while the wrapper that grew by the slot's height is still cached at its old size. Measured on a
     * run of YouKi's, the slot and the next line of dialogue were handed the identical 40px band, one
     * drawn over the other, until the ResizeObserver reported the new height and everything below
     * dropped back. That correction cannot arrive in the same commit, so the wrong frame is always
     * painted: the flash the author sees on the line they just backspaced.
     *
     * Reading the height here is what the observer would have read, only in time to be used. It costs
     * one `offsetHeight` on the two rows a slot moves between, and only on the commit that moves it.
     * `resizeItem` rather than `measureElement`: the latter returns the cached size when it is called
     * without a ResizeObserver entry, which is the number we are here to correct.
     */
    useLayoutEffect(() => {
        const previousHostId = measuredSlotHostRef.current;
        if (previousHostId === insertSlotHostId) {
            return;
        }
        measuredSlotHostRef.current = insertSlotHostId;
        const list = rowListRef.current;
        if (!list) {
            return;
        }
        // Both ends of the move: the row the slot left (shrunk back) and the one it landed on (grown).
        for (const blockId of [previousHostId, insertSlotHostId]) {
            if (!blockId) {
                continue;
            }
            const index = editor.visibleRows.findIndex(row => row.block.id === blockId);
            if (index < 0) {
                continue;
            }
            const element = list.querySelector<HTMLElement>(`[data-index="${index}"]`);
            if (element) {
                rowVirtualizer.resizeItem(index, element.offsetHeight);
            }
        }
    });

    /**
     * Where a block sits among the rows the author is currently being shown, or -1 when it is not one
     * of them — filtered out, or inside a fold. Index rather than element, because the list is
     * windowed: everything that used to reach for a row's DOM node could assume the node existed, and
     * under windowing it may not. The one honest answer to "is this row on the page" is this.
     */
    const rowIndexOf = useCallback(
        (blockId: StoryBlockId) => editor.visibleRows.findIndex(row => row.block.id === blockId),
        [editor.visibleRows],
    );

    // The "add a row" line past the last row. Held up here because it is one of the three things a
    // reveal can be asked to show, alongside a row and an open insert slot.
    const addRowButtonRef = useRef<HTMLButtonElement | null>(null);

    /**
     * The editor's one way of moving its own viewport.
     *
     * Every request arrives through the controller's channel carrying an intent, and the intent is the
     * whole model (see `storyRowReveal`): a click promises not to move the page at all, a cursor step
     * moves it the minimum, and only an arrival from elsewhere repositions it. Nothing here decides
     * anything — the deciding was done at the gesture, which is the only place that knows.
     */
    useStoryRowReveal({
        scrollContainerRef: editor.scrollContainerRef,
        addRowRef: addRowButtonRef,
        rowVirtualizer,
        resolveRowIndex: rowIndexOf,
        slotHostBlockId: insertSlotHostId,
        rowHeight: estimatedRowHeight,
        subscribe: editor.subscribeRowReveal,
    });

    /**
     * A filter change is a different page, so the scroll position from the old one does not survive it.
     *
     * Not a nicety: the list shrinks under a scroller whose tail spacer keeps the range long, so the
     * retained `scrollTop` can sit entirely BELOW the surviving rows — measured at 266 with the whole
     * 200px list ending above the viewport. The editor then shows an empty page with a working filter
     * on it, which is the one thing a filter must never look like. (Ticking 仅对话 on a 24-row scene
     * did exactly that.)
     *
     * The anchor is the active row when it survived the filter, and the top when it did not: there is
     * nothing left holding the author's place, and the top of the new page is where reading it starts.
     * A jump rather than a step, because the page underneath genuinely is a different one — the rows
     * that used to surround the active row may all be gone, so it is placed for reading rather than
     * nudged to whichever edge it is nearest.
     *
     * Keyed on the filter alone - not on the tab being shown, which would move the page on every
     * return to the tab (see `useRowFilterChange`) - and not on `visibleRows`, which changes identity
     * on every keystroke and would turn this into "yank the scroll on every edit". The body reads both
     * from the render the filter change produced, which is the one set of values it wants.
     */
    useRowFilterChange(active, editor.rowFilter, () => {
        if (editor.activeBlockId && rowIndexOf(editor.activeBlockId) >= 0) {
            editor.revealRow({ kind: "row", blockId: editor.activeBlockId }, "jump");
            return;
        }
        editor.scrollContainerRef.current?.scrollTo({ top: 0 });
    });

    /**
     * The right rail follows the selected row.
     *
     * Two things are published from here, and the split matters:
     *
     *  - the *subject*, as the app-wide selection (`storyBlock`), which is what makes the properties
     *    panel show this tab's inspector at all. It addresses the row; it does not carry it.
     *  - the *content*, through the per-tab bridge: the block itself, the scene, and the controller
     *    callbacks that edit them.
     *
     * Neither one shows or hides a panel. The rail's contents used to be driven by `editorMode`
     * ("inspector") plus manual `panels.show/hide`, which is what made it possible to select a row and
     * have the rail keep showing the *previous* one, to have it jump to Story Variables when a panel
     * was hidden underneath the author, and to have a second Enter on the same row do nothing at all.
     * There is nothing to reveal now: the panel is already there because the selection is.
     *
     * With no row focused the subject is the scene (`blockId: null`) — the panel then renders the
     * scene's own fields, so it is never empty and never has to explain itself.
     */
    useEffect(() => {
        if (!active || !editor.isInitialized || !editor.context || !payload?.storyId || !payload.sceneId) {
            return;
        }
        const store = editor.context.services.get<UIService>(Services.UI).getStore();
        const scene = editor.scene;
        const storyDocument = editor.document;
        if (!scene || !storyDocument) {
            return;
        }
        const blockId = editor.activeBlockId && scene.blocks[editor.activeBlockId] ? editor.activeBlockId : null;
        const block = blockId ? scene.blocks[blockId] ?? null : null;

        // Republish only when something the panel renders changes. Editing any row rewrites the scene
        // snapshot (and so `editor.scene`/`editor.document` identity) every keystroke, so gating on the
        // selected block's payload keeps the panel from re-rendering on unrelated typing. The panel also
        // draws the speaker dropdown from `characters`, the jump-target dropdown from the scene list, and
        // — with no row selected — the scene's own name/description/background/music, so all four are in
        // the signature. `characters` re-identifies only on a character edit, and the two string
        // signatures read ids/names only, so they stay stable under row typing while catching real edits.
        //
        // EVERY scene field the rail renders has to appear in `sceneMeta`, and the music record is why
        // that is load-bearing rather than an optimisation: its control patches one field at a time on
        // top of the record it was rendered with, so a scene field missing here does not merely render
        // stale - the next edit to a sibling field writes the stale value back and drops the first edit.
        const sceneList = Object.values(storyDocument.scenes).map(entry => `${entry.id}:${entry.name}`).join("|");
        const sceneMeta = JSON.stringify([
            scene.name,
            scene.description ?? "",
            scene.defaultBackgroundAssetId ?? "",
            scene.bgm ?? null,
        ]);
        // A block's payload is a fresh object on every edit to it (updateBlockPayload reassigns) and is
        // untouched by edits to other rows, so its reference is a cheap version token.
        const sig = { blockId, payload: block?.payload ?? null, characters: editor.characters, sceneList, sceneMeta };
        const previous = lastInspectorSigRef.current;
        if (
            !previous
            || previous.blockId !== sig.blockId
            || previous.payload !== sig.payload
            || previous.characters !== sig.characters
            || previous.sceneList !== sig.sceneList
            || previous.sceneMeta !== sig.sceneMeta
        ) {
            lastInspectorSigRef.current = sig;
            publishStoryInspectorState(tabId, {
                storyId: payload.storyId,
                sceneId: payload.sceneId,
                scene,
                document: storyDocument,
                characters: editor.characters,
                block,
                // Route through editorRef (the latest controller), not the render-time `editor`, so an
                // edit made after an untracked scene change still records the current scene as its undo
                // snapshot rather than the one captured at the last republish.
                onUpdatePayload: nextPayload => {
                    if (blockId) {
                        editorRef.current.updateBlockPayloadFor(blockId, nextPayload);
                    }
                },
                onClose: () => editorRef.current.closeInspector(),
                onSetDialogueCharacter: characterId => {
                    const target = blockId ? editorRef.current.scene?.blocks[blockId] : null;
                    if (target) {
                        editorRef.current.setDialogueSpeaker(target, characterId ? { characterId } : null);
                    }
                },
                generateTextId: () => editorRef.current.uuidService?.generate() ?? crypto.randomUUID(),
                onCreateLayer: () => editorRef.current.createSceneLayer(),
                onManageLayers: () => showLayerViewRef.current(),
                onUpdateScene: patch => editorRef.current.updateSceneMetadata(patch),
            });
        }

        // Claim the rail for this row. Written only when the store does not already say so, so a
        // republish (a keystroke elsewhere in the scene) does not emit a selection event — but a
        // selection made somewhere else in the app, e.g. clicking an asset, IS taken back the next time
        // the author touches a row. `selectionRevision` is what makes re-clicking the *same* row count
        // as touching it.
        const selection: StoryBlockSelection = {
            editor: "story",
            tabId,
            storyId: payload.storyId,
            sceneId: payload.sceneId,
            blockId,
        };
        const current = store.getSelection();
        const isOurs = current.type === STORY_BLOCK_SELECTION_TYPE
            && isSameStoryBlockSelection(current.data, selection);
        if (!isOurs) {
            store.setSelection({ type: STORY_BLOCK_SELECTION_TYPE, data: selection });
        }
    }, [
        active,
        editor.activeBlockId,
        editor.characters,
        editor.context,
        editor.document,
        editor.isInitialized,
        editor.scene,
        editor.selectionRevision,
        payload?.sceneId,
        payload?.storyId,
        tabId,
    ]);

    // Hand the rail back when this tab stops owning it (closed, or another editor focused). Clearing
    // only our own selection keeps a click on an asset — which legitimately took the rail — untouched.
    useEffect(() => {
        if (!active || !editor.context) {
            return;
        }
        const store = editor.context.services.get<UIService>(Services.UI).getStore();
        return () => {
            lastInspectorSigRef.current = null;
            publishStoryInspectorState(tabId, null);
            const current = store.getSelection();
            if (current.type === STORY_BLOCK_SELECTION_TYPE && current.data.tabId === tabId) {
                store.setSelection({ type: null, data: null });
            }
        };
    }, [active, editor.context, tabId]);

    // Inserts asked for from the command manual. The manual stays open while this tab is behind
    // another editor, and brings the tab forward before it asks - so the request can arrive while the
    // scene is still loading, or before this tab was mounted at all. Whatever cannot be acted on yet
    // is left pending and taken up here once the scene is ready.
    const sceneReady = editor.isInitialized && Boolean(editor.scene);
    useEffect(() => {
        if (sceneReady) {
            const pending = takePendingStoryActionCreateRequest(tabId);
            if (pending) {
                editor.createActionFromSidebar(pending);
            }
        }
        const handleCreateRequest = (event: Event) => {
            const detail = (event as CustomEvent<StoryActionCreateRequestDetail>).detail;
            if (detail?.tabId !== tabId || !sceneReady) {
                return;
            }
            event.preventDefault();
            editor.createActionFromSidebar(detail.commandId);
        };
        window.addEventListener(STORY_ACTION_CREATE_REQUEST_EVENT, handleCreateRequest);
        return () => window.removeEventListener(STORY_ACTION_CREATE_REQUEST_EVENT, handleCreateRequest);
    }, [editor.createActionFromSidebar, sceneReady, tabId]);

    // Silence any voice audition this tab started when it loses focus or closes — the app-wide player
    // otherwise plays the take to its end after the author has switched tabs or closed the project (#6).
    useEffect(() => {
        if (!active) {
            stopVoiceAudition();
        }
        return () => stopVoiceAudition();
    }, [active]);

    // Cold-mount restore: reposition to the author's saved place once the scene's rows are laid out.
    // With keep-alive tabs this runs only on a true cold mount (first open, app restart, or LRU
    // eviction reopen) — in-session tab switches keep the DOM mounted and are handled by the
    // hidden→shown restore below. Scroll is anchored to the focus row (not a raw pixel offset), so it
    // survives rows re-flowing after mount; we re-apply over a few frames until the target sticks.
    const scrollContainerRef = editor.scrollContainerRef;
    const sceneId = editor.scene?.id;
    const rowCount = editor.visibleRows.length;
    /**
     * Whether the scroller is still standing in for the list.
     *
     * The rows are worked out while the tab still shows its loading line, so `rowCount` can arrive
     * a commit before the scroller that holds them exists. The three effects below that place the
     * view on open (saved place, deep link, drafted jump) each wait for both - and re-run on this,
     * because nothing else they watch changes when the loading line is replaced by the list. Without
     * it, a navigation into a scene that was not open yet was dropped every time: the effect ran
     * while the list was still loading, found no scroller, and was never asked again.
     */
    const listLoading = editor.loading;
    // A session can be restored before the story has loaded. A failed read is still worth
    // showing, so only retire the tab when its own document proves the scene is gone.
    useEffect(() => {
        if (listLoading || !editor.context || !payload || !editor.document || editor.document.id !== payload.storyId || editor.scene) {
            return;
        }
        closeStorySceneEditorTabs(editor.context.services.get<UIService>(Services.UI), payload.storyId, [payload.sceneId]);
    }, [listLoading, editor.context, editor.document, editor.scene, payload]);
    const deepLinkBlockId = payload?.activeBlockId ?? null;
    // What counts as "this navigation, already handled". The token is part of it so that asking for
    // the same row twice is two navigations rather than one (see `StorySceneEditorTabPayload`).
    const deepLinkKey = deepLinkBlockId === null
        ? null
        : payload?.revealToken == null ? deepLinkBlockId : `${deepLinkBlockId}#${payload.revealToken}`;
    const draftJump = payload?.draftJump;
    const panelStateService = useMemo(
        () => (editor.context && editor.isInitialized ? editor.context.services.get<PanelStateService>(Services.PanelState) : null),
        [editor.context, editor.isInitialized],
    );
    const scrollSaveRafRef = useRef<number | null>(null);
    const didRestoreRef = useRef<string | null>(null);
    // Last real scrollTop while the tab was visible (display:none reports 0), so we can put the tab
    // back where it was when it is shown again. Null until the tab has actually been scrolled/mounted.
    const liveScrollTopRef = useRef<number | null>(null);
    // Last element focused inside this editor, to restore keyboard focus that display:none blurred.
    const lastFocusedRef = useRef<HTMLElement | null>(null);
    const prevActiveRef = useRef(active);
    const activeRef = useRef(active);
    activeRef.current = active;
    /** A row the floating preview stepped to while this tab was hidden, to bring into view on return. */
    const revealOnShowRef = useRef<StoryBlockId | null>(null);
    const handledDeepLinkRef = useRef<string | null>(null);

    useLayoutEffect(() => {
        const el = scrollContainerRef.current;
        // Skip the saved-anchor restore when opening via a deep link or a drafted jump — those
        // effects below position the view on the target block / the open slot instead.
        if (!el || listLoading || !sceneId || !panelStateService || rowCount === 0 || didRestoreRef.current === sceneId || deepLinkBlockId || draftJump) {
            return;
        }
        didRestoreRef.current = sceneId;
        const view = getStoryEditorViewState(panelStateService, sceneId);
        if (!view) {
            return;
        }
        // Mount-timing safety: the container's content grows to full height over the first few frames
        // after mount (rows measure, the overview image sizes in), so a single scrollTop assignment can
        // get clamped. Re-apply each frame — recomputing the target for the current layout — until it
        // sticks (the container is tall enough to actually reach it) or we run out of the short window.
        const MAX_FRAMES = 20;
        let frame = 0;
        let rafId = 0;
        const attempt = () => {
            const target = resolveStoryEditorRestoreScrollTop(el, view);
            if (target == null) {
                return;
            }
            if (Math.abs(el.scrollTop - target) > 1) {
                el.scrollTop = target;
            }
            const stuck = Math.abs(el.scrollTop - target) <= 1;
            if ((!stuck || frame < 2) && frame++ < MAX_FRAMES) {
                rafId = window.requestAnimationFrame(attempt);
            }
        };
        attempt();
        return () => window.cancelAnimationFrame(rafId);
    }, [scrollContainerRef, listLoading, sceneId, rowCount, panelStateService, deepLinkBlockId, draftJump]);

    // Capture the scroll anchor at most once per frame while scrolling (querying row geometry on every
    // raw scroll event would thrash layout on long scenes). The live scrollTop is recorded eagerly so
    // the keep-alive restore has an accurate value even for the last scroll before a tab switch.
    /**
     * What has scrolled off the top: the speaker of the dialogue run you are reading inside, or the
     * container whose header is now above the viewport.
     *
     * A long back-and-forth drops its nametag after the first line by design (that is the grouping),
     * and a container's header is one row among hundreds — so ten screens into a scene there is
     * nothing on screen saying who is talking or what block you are in. This says it, and only while
     * the row that would have said it is out of sight.
     */
    const [scrollContext, setScrollContext] = useState<string | null>(null);
    const scrollContextRef = useRef<(firstVisibleId: StoryBlockId | null) => void>(() => {});
    scrollContextRef.current = firstVisibleId => {
        setScrollContext(describeScrollContext(editorRef.current.visibleRows, editorRef.current.characters, firstVisibleId));
    };

    /**
     * One read per animation frame, feeding both things a scroll updates.
     *
     * The context line and the saved anchor both want the same fact - which row is at the top of the
     * viewport - and each used to go and find it: two `querySelectorAll` sweeps over the mounted rows
     * and two runs of `getBoundingClientRect` down them, per frame, forcing layout twice for one
     * answer. The anchor already carries the block id it settled on, so the context line reads it off
     * the anchor instead of repeating the search.
     */
    const handleScroll = useCallback(() => {
        const el = scrollContainerRef.current;
        if (el) {
            liveScrollTopRef.current = el.scrollTop;
        }
        if (scrollSaveRafRef.current !== null) {
            return;
        }
        scrollSaveRafRef.current = window.requestAnimationFrame(() => {
            scrollSaveRafRef.current = null;
            const scroller = scrollContainerRef.current;
            if (!scroller) {
                return;
            }
            const anchor = captureStoryEditorScrollAnchor(scroller);
            scrollContextRef.current(anchor.blockId);
            if (sceneId && panelStateService) {
                patchStoryEditorViewState(panelStateService, sceneId, { scroll: anchor });
            }
        });
    }, [scrollContainerRef, sceneId, panelStateService]);

    useEffect(() => () => {
        if (scrollSaveRafRef.current !== null) {
            window.cancelAnimationFrame(scrollSaveRafRef.current);
            scrollSaveRafRef.current = null;
        }
    }, []);

    // Record focus moves inside the editor so keyboard focus can be restored when the tab is shown.
    const handleEditorFocusCapture = useCallback((event: ReactFocusEvent<HTMLElement>) => {
        if (event.target instanceof HTMLElement) {
            lastFocusedRef.current = event.target;
        }
    }, []);

    // Keep-alive: when the tab goes from hidden to shown, put the scroll position and keyboard focus
    // back. display:none preserves React state and the DOM subtree, but blurs focus and reports
    // scrollTop as 0 while hidden — so we re-apply the last live values on the hidden→shown edge.
    useLayoutEffect(() => {
        const wasActive = prevActiveRef.current;
        prevActiveRef.current = active;
        if (!active || wasActive) {
            return;
        }
        const el = scrollContainerRef.current;
        if (el && liveScrollTopRef.current != null && Math.abs(el.scrollTop - liveScrollTopRef.current) > 1) {
            el.scrollTop = liveScrollTopRef.current;
        }
        // The cursor moved while the tab was hidden (a press on the floating preview): the page the
        // author left may no longer hold it, so it is brought back into reach - as the step it was.
        const steppedTo = revealOnShowRef.current;
        revealOnShowRef.current = null;
        if (steppedTo !== null && steppedTo === editorRef.current.activeBlockId) {
            editorRef.current.revealRow({ kind: "row", blockId: steppedTo }, "step");
        }
        const target = lastFocusedRef.current;
        if (target && target.isConnected) {
            window.requestAnimationFrame(() => {
                if (lastFocusedRef.current === target && target.isConnected) {
                    target.focus();
                }
            });
        } else if (target && target.closest("[data-story-insert-slot]") && editorRef.current.editorMode.kind === "insert") {
            // The open slot's field, unmounted with its row while the tab was hidden (the windowed
            // list renders nothing at 0 px) and mounted again as a new element once the list has
            // measured. The caret goes back into that one, at the end of the line it still holds,
            // so the author carries on typing where they left off.
            let frames = 0;
            const refocusSlot = () => {
                if (lastFocusedRef.current !== target || editorRef.current.editorMode.kind !== "insert") {
                    return;
                }
                const field = editorRef.current.insertInputRef.current;
                if (field && field.isConnected) {
                    field.focus();
                    field.setSelectionRange(field.value.length, field.value.length);
                    return;
                }
                if (frames++ < SLOT_REFOCUS_MAX_FRAMES) {
                    window.requestAnimationFrame(refocusSlot);
                }
            };
            window.requestAnimationFrame(refocusSlot);
        }
    }, [active, scrollContainerRef]);

    // Deep-link navigation: bring the payload's target block into view and focus the editor once its
    // row exists in the DOM (fresh open after the async load, or re-navigation to an already-open tab).
    useLayoutEffect(() => {
        if (!active || !deepLinkBlockId || handledDeepLinkRef.current === deepLinkKey) {
            return;
        }
        const el = scrollContainerRef.current;
        if (!el || listLoading) {
            return;
        }
        // Not "is the row in the DOM" — the list is windowed and it very often is not — but "is the
        // author being shown this row at all". Out of the visible set means the scene has not loaded
        // yet, or the row is hidden behind a filter or a fold. Loading resolves itself and the effect
        // re-runs on the rows changing; hiding does not, so `revealBlock` is asked to take the cover
        // off, which changes the rows and brings us back here. Without it a navigation to a hidden row
        // was a click that did nothing, for good.
        //
        // `revealBlock` also declares the move of the page, as a jump: whoever sent us here — a search
        // hit, a lint entry, the timeline — was not reading this row a moment ago.
        if (rowIndexOf(deepLinkBlockId) < 0) {
            editor.revealBlock(deepLinkBlockId);
            return;
        }
        handledDeepLinkRef.current = deepLinkKey;
        editor.revealBlock(deepLinkBlockId);
        editor.focusRoot();
    }, [active, listLoading, deepLinkBlockId, deepLinkKey, rowCount, scrollContainerRef, rowIndexOf, editor.revealBlock, editor.focusRoot]);

    // The scene flow map's connect gesture: open a slot with the `/jump` typed into it and the caret
    // on the end, and leave the committing to the author's Enter (see `StorySceneEditorDraftJump`).
    //
    // Gated on the scene actually being loaded (`rowCount` is the effect's re-run signal, exactly as
    // above): the map opens this tab and hands it the draft in the same breath, so on a cold open the
    // first pass runs before the document has arrived and there is no scene to seed a slot in. The
    // token, not the target, is what marks the gesture handled — two drags to the same scene are two
    // requests.
    const handledDraftJumpRef = useRef<number | null>(null);
    useEffect(() => {
        if (!active || !draftJump || handledDraftJumpRef.current === draftJump.token || !editor.scene || listLoading) {
            return;
        }
        handledDraftJumpRef.current = draftJump.token;
        // The slot lands at the end of the scene (or inside an arm), and the author may well be
        // reading the top of a long chapter — a caret they cannot see is indistinguishable from the
        // map having done nothing. `startJumpDraft` declares that move itself, as a jump, and the
        // reveal driver waits for the slot rather than looking for it exactly one frame later: the
        // list is windowed, so on a long chapter that single look found nothing and the page stayed
        // where it was.
        if (editor.startJumpDraft(draftJump)) {
            didRestoreRef.current = editor.scene.id;
        }
        // A cold remount loses the handled-token ref. Consume this request in the tab too,
        // without overwriting a newer navigation that has already replaced the payload.
        if (editor.context && payload) {
            const tabs = editor.context.services.get<UIService>(Services.UI).editor;
            if (tabs.getPayload(tabId) === payload) {
                tabs.updatePayload(tabId, withoutDraftJump(payload));
            }
        }
    }, [active, listLoading, draftJump, rowCount, editor.scene, editor.startJumpDraft, editor.context, payload, tabId]);

    // Dev Mode play head: follow the running row in place when this editor owns the scene.
    // Uses the plain row-select visual — never `revealBlock` (which would flip the author's
    // "narrative only" filter) and never `focusRoot` — so watching the game neither reshapes the
    // author's view nor pulls keyboard focus. Only rows the author is currently showing react: a row
    // hidden by the filter or a collapsed parent is not in the DOM, so it is silently skipped.
    const lastPlayHeadBlockRef = useRef<StoryBlockId | null>(null);
    const rowIndexOfRef = useRef(rowIndexOf);
    rowIndexOfRef.current = rowIndexOf;
    useEffect(() => {
        lastPlayHeadBlockRef.current = null;
        return subscribeStoryRowHighlight(highlight => {
            if (!active || highlight.storyId !== payload?.storyId || highlight.sceneId !== payload?.sceneId) {
                return;
            }
            if (lastPlayHeadBlockRef.current === highlight.blockId) {
                return;
            }
            // Skip a row the author is not showing at all (filtered out, or inside a collapsed
            // parent) — same silence as before, for the same reason.
            if (rowIndexOfRef.current(highlight.blockId) < 0) {
                return;
            }
            lastPlayHeadBlockRef.current = highlight.blockId;
            // No mouse event, so this selection is a step: the play head follows the game line by
            // line, and a game that runs for a minute must not spend that minute recentring the page.
            editorRef.current.selectRow(highlight.blockId);
        });
    }, [active, payload?.storyId, payload?.sceneId, scrollContainerRef]);

    // Live preview pane: one layout for the whole workspace (per project, not per scene), shared with
    // every other scene tab and with the floating window, which the workspace draws.
    const previewHub = useMemo(
        () => (editor.context && editor.isInitialized ? getStoryPreviewHub(editor.context) : null),
        [editor.context, editor.isInitialized],
    );
    const previewPane = useStoryPreviewLayout(previewHub);
    const previewOpen = previewPane?.open === true;
    const previewWidth = previewPane?.width ?? STORY_PREVIEW_PANE_DEFAULT_WIDTH;
    const previewMode: StoryScenePreviewPaneMode = previewPane?.mode ?? "dock";
    const previewSkipTyping = previewPane?.skipTyping === true;
    const layerViewShown = previewOpen && previewPane?.mode !== "float" && previewPane?.view === "layers";
    const previewWidthRef = useRef(previewWidth);
    previewWidthRef.current = previewWidth;
    const editorBodyRef = useRef<HTMLDivElement | null>(null);
    // The body also as state, for the one reader that has to start watching it when it appears:
    // the tab draws a loading view first, and the preview layout can be known before the body is.
    const [editorBody, setEditorBody] = useState<HTMLDivElement | null>(null);
    const attachEditorBody = useCallback((element: HTMLDivElement | null) => {
        editorBodyRef.current = element;
        setEditorBody(element);
    }, []);
    const previewDocked = previewOpen && previewMode === "dock";
    // The script keeps a readable width and the docked preview gives way to it: narrower than its
    // stored width first, then under the script instead of beside it (see `storyPreviewDockLayout`).
    const scriptFontSize = useStoryEditorTextFontSize(editor.density);
    const scriptMinWidth = storyScriptMinWidth({
        fontSize: scriptFontSize,
        gutterWidth: storyGutterWidth(editor.visibleRows.length),
    });
    const scriptMinWidthRef = useRef(scriptMinWidth);
    scriptMinWidthRef.current = scriptMinWidth;
    const previewStacked = useStoryPreviewDockStacked(editorBody, previewDocked, scriptMinWidth);
    const previewBesideScript = previewDocked && !previewStacked;
    // Only beside the preview: alone, or with the preview under it, the script has the body's whole
    // width, and a floor wider than a narrow editor group would push its words out of sight.
    const scriptColumnStyle = useMemo<CSSProperties | undefined>(
        () => (previewBesideScript ? { minWidth: scriptMinWidth } : undefined),
        [previewBesideScript, scriptMinWidth],
    );

    const script = useNarralangScript(editor.scene ?? null, editor.document ?? null, scriptOpen);
    /**
     * Whether the script may be written back, and what to say when it may not.
     *
     * Two independent refusals with one surface: a scene the script cannot say is read-only for good
     * (the gate), and a frozen workspace refuses every write of project data. The freeze reason is
     * the shared one `useFreezeGuard` hands every other control, so the author learns what frozen
     * looks like once instead of reading a different excuse per panel.
     */
    const scriptWrites = freeze;
    const scriptEditable = script.editable && !scriptWrites.frozen;
    const scriptReadOnlyReason = scriptWrites.frozen ? scriptWrites.reason : t("story.narralang.view.readOnly");
    const scriptCommit = useNarralangCommit(
        editor.scene ?? null,
        editor.document ?? null,
        // The very tables the `/` line beside it resolves names through, so the two surfaces cannot
        // disagree about what the project contains.
        editor.commandContext,
        scriptOpen && scriptEditable,
    );

    // Opening the preview from this tab, or popping it out of this tab, is about this tab's scene:
    // the floating window takes it as the scene to show whatever the author focused before.
    const togglePreview = useCallback(() => {
        if (!previewHub) {
            return;
        }
        const open = !previewHub.getLayout().open;
        if (open) {
            previewHub.noteFocused(tabId);
        }
        previewHub.patchLayout({ open });
    }, [previewHub, tabId]);

    // Switch the (open) pane between docked and picture-in-picture. Popping out for the first time
    // places the window over the bottom-right corner of this editor.
    const setPreviewMode = useCallback((mode: StoryScenePreviewPaneMode) => {
        if (!previewHub) {
            return;
        }
        previewHub.noteFocused(tabId);
        const layout = previewHub.getLayout();
        if (mode === "float" && layout.float === null) {
            const area = previewHub.getArea();
            const areaBox = area?.getBoundingClientRect();
            const bounds = areaBox && areaBox.width >= 1 && areaBox.height >= 1
                ? { width: Math.floor(areaBox.width), height: Math.floor(areaBox.height) }
                : null;
            previewHub.patchLayout({
                open: true,
                mode,
                float: createDefaultStoryPreviewFloatRect(bounds, readStoryPreviewFloatAnchor(editorBodyRef.current, area)),
            });
            return;
        }
        previewHub.patchLayout({ open: true, mode });
    }, [previewHub, tabId]);

    const togglePreviewSkipTyping = useCallback(() => {
        previewHub?.patchLayout({ skipTyping: !previewHub.getLayout().skipTyping });
    }, [previewHub]);

    /**
     * The width the pane is drawn at when a drag of its edge begins, and how far the drag may take
     * it. Taken from the drawn width rather than the stored one: while the script is holding the
     * pane narrower than the author left it, a drag starts from where the edge is on screen, and a
     * drag toward the script that cannot move it writes nothing - the stored width stays the
     * author's, to come back to when there is room.
     */
    const previewDragRef = useRef<{ width: number; maxWidth: number } | null>(null);
    const handlePreviewDragStart = useCallback(() => {
        const body = editorBodyRef.current;
        const layout = body
            ? resolveStoryPreviewDockLayout({
                bodyWidth: body.getBoundingClientRect().width,
                storedWidth: previewWidthRef.current,
                scriptMinWidth: scriptMinWidthRef.current,
            })
            : null;
        previewDragRef.current = layout?.kind === "side"
            // Whole pixels, as the stored width is: a drag that cannot move the edge then lands on
            // the width it started from and writes nothing.
            ? { width: Math.floor(layout.previewWidth), maxWidth: layout.maxPreviewWidth }
            : null;
    }, []);
    const handlePreviewDragEnd = useCallback(() => {
        previewDragRef.current = null;
    }, []);

    // The handle sits on the pane's left edge: dragging right shrinks the pane, and dragging left
    // stops where the script reaches its minimum. Returns the unconsumed delta so ResizableHandle
    // keeps its anchor aligned with the divider when clamped.
    const handlePreviewResize = useCallback((delta: number): number => {
        const drag = previewDragRef.current;
        if (!drag) {
            return -delta;
        }
        const width = drag.width;
        const nextWidth = dragStoryPreviewDockWidth(width, delta, drag.maxWidth);
        if (nextWidth !== width) {
            drag.width = nextWidth;
            previewWidthRef.current = nextWidth;
            previewHub?.patchLayout({ width: nextWidth });
        }
        return (width - nextWidth) - delta;
    }, [previewHub]);

    // Register the "Story" console channel while this scene editor is mounted, so the shared bottom
    // console shows a Story tab that the preview writes its diagnostics/warnings to. Ref-counted in
    // ConsoleService: several kept-alive scene tabs share one channel, removed only when the last
    // story editor closes. Not gated on `active` — the tab stays across keep-alive switches.
    useEffect(() => {
        if (!editor.context) {
            return;
        }
        const consoleService = editor.context.services.get<ConsoleService>(Services.Console);
        return consoleService.registerChannel(STORY_CONSOLE_CHANNEL);
    }, [editor.context]);

    // A click on the preview steps the cursor the way the Dev Mode play head moves it above: a plain
    // row-select with no mouse event behind it, which is a step - the row is brought into view, the
    // filter is left alone, and keyboard focus stays where the author's keys reach the rows.
    //
    // The floating window steps this tab while another editor is in front of it. A hidden tab has no
    // viewport to move, so the step is remembered and the row is brought into view when the tab is
    // shown again (see the hidden-to-shown restore above).
    const stepPreviewTo = useCallback((blockId: StoryBlockId) => {
        if (!activeRef.current) {
            revealOnShowRef.current = blockId;
        }
        editorRef.current.selectRow(blockId);
    }, []);
    const isRowShown = useCallback((blockId: StoryBlockId) => rowIndexOfRef.current(blockId) >= 0, []);
    // The docked pane belongs to this tab; the floating window belongs to the workspace and runs a
    // preview of its own, so this one stands down while the preview floats.
    const preview = useStoryScenePreviewController({
        context: editor.context,
        document: editor.document,
        scene: editor.scene,
        sceneId: payload?.sceneId ?? null,
        activeBlockId: editor.activeBlockId,
        active,
        open: previewOpen && previewMode === "dock",
        onStepTo: stepPreviewTo,
        isRowShown,
        skipTyping: previewSkipTyping,
    });

    // Lend the floating window what it needs from this tab while the tab is mounted, and tell it where
    // the cursor is - it follows the cursor of the scene it shows, whether or not this tab is in front.
    const previewStoryId = payload?.storyId;
    const previewSceneId = payload?.sceneId;
    useEffect(() => {
        if (!previewHub || !previewStoryId || !previewSceneId) {
            return;
        }
        return previewHub.registerTab({
            tabId,
            storyId: previewStoryId,
            sceneId: previewSceneId,
            stepTo: stepPreviewTo,
            isRowShown,
            editorBody: () => editorBodyRef.current,
        });
    }, [isRowShown, previewHub, previewSceneId, previewStoryId, stepPreviewTo, tabId]);
    useEffect(() => {
        if (previewHub && previewSceneId) {
            previewHub.publishCursor(previewSceneId, editor.activeBlockId);
        }
    }, [editor.activeBlockId, previewHub, previewSceneId]);

    // Which row the author is at, for the teammates who have this scene open too.
    useEffect(() => {
        if (!active || !previewStoryId || !previewSceneId || !editor.activeBlockId) {
            return;
        }
        publishTeamEditingRow({ storyId: previewStoryId, sceneId: previewSceneId, blockId: editor.activeBlockId });
        return () => publishTeamEditingRow(null);
    }, [active, editor.activeBlockId, previewSceneId, previewStoryId]);

    // A row's ▶ launches the real game in Dev Mode, entering at that row — this is where the
    // interactive "play from here" lives now (the live preview stays a frozen state view). The
    // decision of what the launch carries is in `storyRowLaunch`.
    const playFromRow = useCallback((blockId: StoryBlockId) => {
        const storyId = payload?.storyId;
        const sceneId = payload?.sceneId;
        if (!editor.context || !storyId || !sceneId) {
            return;
        }
        // Said here rather than left to the main process. Main refuses the launch on its own
        // account, but this control is a play arrow that appears on the row under the pointer -
        // there is no persistent affordance to grey, and nothing to hover - so a refusal that
        // reaches nobody looks to the author like an arrow that does nothing.
        if (distrusted) {
            editor.context.services.get<UIService>(Services.UI).notifications.warning(
                t("workspace.shell.distrust.refusedTitle"),
                t("workspace.shell.distrust.unavailable"),
            );
            return;
        }
        launchStoryRowInDevMode({ context: editor.context, storyId, sceneId, blockId });
    }, [distrusted, editor.context, payload?.storyId, payload?.sceneId, t]);

    // Row context menu. Right-clicking a row outside the current selection selects just it first,
    // so the menu's selection-scoped actions act on exactly what the author pointed at; inside the
    // selection, the whole selection is kept.
    const rowMenu = useContextMenu();
    const storyRowRefactorMenu = useStoryRowRefactorMenu();
    const densityMenu = useContextMenu();
    /**
     * The row filter's panel, anchored to its toolbar button rather than to the pointer: it is a set of
     * switches an author reopens to adjust, and a panel that lands wherever the click did would put the
     * same tick under a different pixel each time.
     */
    const filterButtonRef = useRef<HTMLButtonElement | null>(null);
    const [filterMenuAnchor, setFilterMenuAnchor] = useState<{ left: number; right: number; bottom: number } | null>(null);
    const rowFilterSize = storyRowFilterSize(editor.rowFilter);
    const toggleFilterMenu = useCallback(() => {
        setFilterMenuAnchor(current => {
            if (current) {
                return null;
            }
            const rect = filterButtonRef.current?.getBoundingClientRect();
            return rect ? { left: rect.left, right: rect.right, bottom: rect.bottom } : null;
        });
    }, []);
    /**
     * The scene's layers are the live preview's layer view: the header button and every "manage
     * layers" entry go there, opening the preview - docked, since the view belongs to the scene's own
     * editor - when it was closed or floating. The button takes the view back to the shot when it is
     * already showing.
     */
    const showLayerView = useCallback(() => {
        if (!previewHub) {
            return;
        }
        previewHub.noteFocused(tabId);
        previewHub.patchLayout({ open: true, mode: "dock", view: "layers" });
    }, [previewHub, tabId]);
    showLayerViewRef.current = showLayerView;
    const toggleLayerView = useCallback(() => {
        const layout = previewHub?.getLayout();
        if (layout?.open && layout.mode === "dock" && layout.view === "layers") {
            previewHub?.patchLayout({ view: "stage" });
            return;
        }
        showLayerView();
    }, [previewHub, showLayerView]);
    const setPreviewView = useCallback((view: StoryScenePreviewView) => {
        previewHub?.patchLayout({ view });
    }, [previewHub]);
    // `/layer` writes no row: what it did is in the scene's layers, so that is where the answer is shown.
    const sceneLayersCommitted = editor.sceneLayersCommitted;
    useEffect(() => {
        if (sceneLayersCommitted > 0) {
            showLayerView();
        }
    }, [sceneLayersCommitted, showLayerView]);
    // Built every render on purpose: the scene is edited in place, so nothing about the object says
    // that its layers changed.
    const layersApi: StoryPreviewLayersApi | undefined = editor.scene
        ? {
            scene: editor.scene,
            readOnlyReason: freeze.frozen ? freeze.reason : null,
            setSceneLayers: layers => editorRef.current.setSceneLayers(layers),
            createSceneLayer: () => editorRef.current.createSceneLayer(),
            layerUses: layerId => sceneLayerUses(editorRef.current.scene, layerId).length,
        }
        : undefined;
    // The stage gizmo: the object the cursor's row places, dragged on the preview and written back to
    // that row in one edit. Built every render for the same reason as the layers.
    const gizmoBlock = editor.activeBlockId && editor.scene ? editor.scene.blocks[editor.activeBlockId] : null;
    const stageEditApi: StoryPreviewStageEditApi | undefined = editor.scene
        ? {
            row: resolveStageGizmoRow(editor.scene, gizmoBlock, freeze.frozen),
            commit: (blockId, nextPayload) => {
                if (freeze.frozen) {
                    return;
                }
                editorRef.current.updateBlockPayloadFor(blockId, nextPayload);
            },
        }
        : undefined;
    // The selected row, when it is a camera row that states a pose and the preview shows it: the layer
    // view's moving preview rests on that shot.
    const framedCameraBlockId = editor.activeBlockId;
    const framedCameraPayload = framedCameraBlockId && editor.scene && !freeze.frozen && framedCameraBlockId === preview.targetBlockId
        ? previewCameraRowPayload(editor.scene.blocks[framedCameraBlockId])
        : null;
    const previewCamera: StoryPreviewCameraApi | null = framedCameraBlockId && framedCameraPayload
        ? { blockId: framedCameraBlockId, payload: framedCameraPayload }
        : null;
    const [menuTargetId, setMenuTargetId] = useState<StoryBlockId | null>(null);
    const openRowContextMenu = useCallback((event: ReactMouseEvent, blockId: StoryBlockId) => {
        if (!editor.selectedBlockIds.has(blockId)) {
            // A right-click is a press like any other: the row is under the pointer, and the menu is
            // about to open at that pointer. Moving the page would open it somewhere else.
            editor.selectRow(blockId, undefined, "none");
        }
        setMenuTargetId(blockId);
        rowMenu.showMenu(event);
    }, [editor, rowMenu]);

    /**
     * Find and replace, scoped to this scene.
     *
     * The searched set is `visibleRows` — what the author is actually showing. A row hidden by a
     * collapsed container is hidden because they collapsed it, and "narrative only" hides staging
     * rows, which carry no prose. Searching what is not on the page would find hits the author cannot
     * see the context of, and replacing in them would edit a part of the scene they had put away.
     */
    const [findOpen, setFindOpen] = useState(false);
    const [findQuery, setFindQuery] = useState("");
    const [findReplacement, setFindReplacement] = useState("");
    const [findCaseSensitive, setFindCaseSensitive] = useState(false);
    const [findWholeWord, setFindWholeWord] = useState(false);
    const [findRegex, setFindRegex] = useState(false);
    const [findCursor, setFindCursor] = useState(0);
    const [findFocusToken, setFindFocusToken] = useState(0);

    /**
     * One compiled matcher for the whole sweep.
     *
     * Compiling builds three `RegExp`s, and the sweep below runs over every visible row on every
     * keystroke - so compiling inside the loop would be three constructions per row per character
     * typed. This is the same matcher the project search panel replaces through.
     */
    const findMatcher = useMemo(
        () => compileMatcher(findQuery, { caseSensitive: findCaseSensitive, wholeWord: findWholeWord, regex: findRegex }),
        [findQuery, findCaseSensitive, findWholeWord, findRegex],
    );

    const findMatches = useMemo<StoryFindMatch[]>(() => {
        if (!findOpen || !findQuery) {
            return [];
        }
        const matches: StoryFindMatch[] = [];
        editor.visibleRows.forEach((row, rowIndex) => {
            const slot = getSegmentSlot(row.block);
            if (!slot) {
                return;
            }
            for (const range of findMatcher.findRanges(segmentPlainText(slot.segment))) {
                matches.push({ ...range, blockId: row.block.id, rowIndex });
            }
        });
        return matches;
    }, [editor.visibleRows, findMatcher, findOpen, findQuery]);

    /**
     * Hits the search above deliberately skips - in rows a collapsed container or the row filter has
     * put away. They are not searched or replaced, but they are counted: a Replace All that quietly
     * left half a character's lines unrenamed because "dialogue only" was still on from last week is
     * exactly the surprise the count is there to prevent.
     */
    const hiddenFindMatchCount = useMemo(() => {
        const scene = editor.scene;
        if (!findOpen || !findQuery || !scene) {
            return 0;
        }
        const shown = new Set(editor.visibleRows.map(row => row.block.id));
        let count = 0;
        for (const block of Object.values(scene.blocks)) {
            if (shown.has(block.id)) {
                continue;
            }
            const slot = getSegmentSlot(block);
            if (slot) {
                count += findMatcher.findRanges(segmentPlainText(slot.segment)).length;
            }
        }
        return count;
    }, [editor.scene, editor.visibleRows, findMatcher, findOpen, findQuery]);

    // A shrinking result set must not leave the cursor pointing past the end.
    const activeFindIndex = findMatches.length === 0 ? 0 : findCursor % findMatches.length;
    useStoryFindHighlights(editor.rootRef, findOpen && !scriptOpen, findMatches, activeFindIndex);

    const goToMatch = useCallback((index: number) => {
        const match = findMatches[index];
        if (!match) {
            return;
        }
        setFindCursor(index);
        // A find result is an arrival even though the author never left: Next can throw the cursor
        // twenty screens down a chapter, and a hit placed for reading is the difference between
        // finding a line and finding a line you then have to work out the surroundings of.
        editor.selectRow(match.blockId, undefined, "jump");
    }, [editor, findMatches]);

    const stepMatch = useCallback((delta: number) => {
        if (findMatches.length === 0) {
            return;
        }
        goToMatch((activeFindIndex + delta + findMatches.length) % findMatches.length);
    }, [activeFindIndex, findMatches.length, goToMatch]);

    /**
     * Replace is a write, and a frozen workspace refuses writes.
     *
     * Find stays live while frozen - navigating a past revision's prose is the point of browsing one -
     * but until this check existed the two replace buttons went straight through to the story service
     * on a project the author was only meant to be reading. The bar greys them too; this is the half
     * that holds when something else reaches these callbacks.
     */
    const replaceCurrentMatch = useCallback(() => {
        if (freeze.frozen) {
            return;
        }
        const match = findMatches[activeFindIndex];
        const block = match ? editor.scene?.blocks[match.blockId] : null;
        const slot = block ? getSegmentSlot(block) : null;
        if (!match || !block || !slot) {
            return;
        }
        const plain = segmentPlainText(slot.segment);
        const next = replaceInSegment(slot.segment, match, findMatcher.expand(plain, match, findReplacement));
        editor.updateBlockPayloads([{ blockId: match.blockId, payload: slot.withSegment(next).payload }]);
        // Stay put: the list re-derives and the cursor lands on whatever now occupies this position,
        // which is the next hit when the replacement no longer matches.
    }, [activeFindIndex, editor, findMatcher, findMatches, findReplacement, freeze.frozen]);

    const replaceAllMatches = useCallback(() => {
        if (freeze.frozen || findMatches.length === 0) {
            return;
        }
        const byBlock = new Map<StoryBlockId, StoryFindMatch[]>();
        for (const match of findMatches) {
            const bucket = byBlock.get(match.blockId);
            bucket ? bucket.push(match) : byBlock.set(match.blockId, [match]);
        }
        const edits: { blockId: StoryBlockId; payload: StoryBlock["payload"] }[] = [];
        for (const [blockId, ranges] of byBlock) {
            const block = editor.scene?.blocks[blockId];
            const slot = block ? getSegmentSlot(block) : null;
            if (!block || !slot) {
                continue;
            }
            // Per hit, not per block: in regex mode `$1` expands against the hit it was found in, so
            // one line can take a different replacement at every position.
            const plain = segmentPlainText(slot.segment);
            const next = replaceRangesInSegment(slot.segment, ranges, range =>
                findMatcher.expand(plain, range, findReplacement),
            );
            edits.push({ blockId, payload: slot.withSegment(next).payload });
        }
        // One history entry for the sweep, not one per row.
        editor.updateBlockPayloads(edits);
        setFindCursor(0);
        // The sweep can rewrite lines far off screen; the count is the only sign of how much it did.
        editor.context?.services.get<UIService>(Services.UI).notifications.info(tn("story.find.replaced", findMatches.length));
    }, [editor, findMatcher, findMatches, findReplacement, freeze.frozen, tn]);

    const openFind = useCallback(() => {
        // Text selected in a row is what the author wants to find, the way every editor reads it.
        // One line only: a selection that crosses rows is a row selection, not a search term.
        const selected = window.getSelection()?.toString() ?? "";
        if (selected.trim() !== "" && !/[\r\n]/.test(selected) && editor.rootRef.current?.contains(window.getSelection()?.anchorNode ?? null)) {
            setFindQuery(selected);
            setFindCursor(0);
        }
        setFindOpen(true);
        setFindFocusToken(token => token + 1);
    }, [editor.rootRef]);
    openFindRef.current = openFind;

    const openCommandManual = useCallback(() => {
        if (!editor.context) {
            return;
        }
        editor.context.services.get<UIService>(Services.UI).panels.show(STORY_ACTION_CREATOR_PANEL_ID);
    }, [editor.context]);

    /**
     * `SortableContext` lists its items as a memo dependency, so a fresh array here would publish a
     * fresh context value on every render — and a changed context re-renders every `useSortable`
     * consumer, i.e. every row, which is exactly what `memo` on the row is there to stop.
     */

    /**
     * The rows' action surface, published once and never rebuilt.
     *
     * Identity is the whole point: this goes through context, and a context value that changes
     * identity re-renders every consumer — which would undo `memo` on the row and put us back at a
     * full re-render per keystroke. The closures it needs (`editor` is a fresh object every render)
     * are read from a ref refreshed after each commit, so the handlers always see current state
     * without ever appearing in a dependency array. Handlers only run from events, which is after
     * the commit that refreshed the ref.
     */
    const rowActionsLatest = useRef({ editor, openRowContextMenu, playFromRow });
    useLayoutEffect(() => {
        rowActionsLatest.current = { editor, openRowContextMenu, playFromRow };
    });
    const rowActions = useMemo<StoryRowActions>(() => {
        const latest = () => rowActionsLatest.current;
        /** The row's block, by id, from whatever scene is current. */
        const blockOf = (blockId: StoryBlockId) => latest().editor.scene?.blocks[blockId] ?? null;
        return {
            // The row's `click`, which selects only when its `mousedown` declined - see
            // `storyRowSelectionGesture`. Wiring this to `selectRow` is what made Ctrl+click a no-op:
            // the row would then be selected twice per press, and a toggle applied twice is nothing.
            select: (blockId, event) => latest().editor.selectRowFromClick(blockId, event),
            contextMenu: (blockId, event) => latest().openRowContextMenu(event, blockId),
            mouseDown: (blockId, event) => latest().editor.beginDragSelection(blockId, event),
            mouseEnter: blockId => latest().editor.extendDragSelection(blockId),
            toggleCollapsed: blockId => latest().editor.toggleCollapsed(blockId),
            startTextEdit: blockId => {
                const block = blockOf(blockId);
                const text = block ? getTextSegment(block) : null;
                if (text) {
                    latest().editor.setEditorMode({ kind: "text", blockId, value: text.value, rich: text.rich });
                }
            },
            editRichChange: (blockId, value, rich) => {
                const { editor: current } = latest();
                // The trigger typed into an empty dialogue row is not text the row keeps: it is the
                // author asking for this speaker's own actions, and the scoped insert slot takes over
                // the line in place. Every other keystroke falls straight through. Asked BEFORE the
                // draft is updated, because "was the line empty" is a question about the keystroke
                // before this one.
                if (current.startCharacterActionSlot(blockId, value)) {
                    return;
                }
                current.resetGoalColumn();
                // A ref write, not a state write. This used to publish `{ ...mode, value, rich }` —
                // a new object on every character, so a keystroke re-rendered the controller, this
                // tab and every row in the window to show one letter landing in a field that renders
                // itself. Nothing reads the draft on a render path; see `textDraftRef`. This is the
                // same bail-out the insert slot has always had in `handleInsertValueChange`.
                current.updateTextDraft(blockId, value, rich);
            },
            pasteIntoRowText: (_blockId, event) => latest().editor.handleRowTextPaste(event),
            commitTextEdit: () => latest().editor.commitTextEdit(),
            exitTextEdit: () => {
                const { editor: current } = latest();
                current.commitTextEdit();
                current.focusRoot();
            },
            continueRow: () => latest().editor.insertContinuationAfterCurrentTextEdit(),
            arrowOut: (direction, caretX) => latest().editor.navigateFromTextEdit(direction, caretX),
            goalColumnInvalidated: () => latest().editor.resetGoalColumn(),
            backspaceAtEmptyStart: () => latest().editor.handleBackspaceAtEmptyStart(),
            // The row's own stack is spent, so the caret is back where the edit opened and committing
            // is a no-op (`commitTextEdit` short-circuits when nothing changed, recording no history).
            // Leaving the field first is what lets a further Mod+Z reach story history.
            undoBeyondRow: () => {
                const { editor: current } = latest();
                current.commitTextEdit();
                current.focusRoot();
                current.undoEdit();
            },
            redoBeyondRow: () => {
                const { editor: current } = latest();
                current.commitTextEdit();
                current.focusRoot();
                current.redoEdit();
            },
            openInspector: blockId => latest().editor.activateBlockForInspectorOrOp(blockId),
            revealInspectorPanel: () => latest().editor.revealInspectorPanel(),
            updatePayload: (blockId, payload) => latest().editor.updateBlockPayloadFor(blockId, payload),
            setDialogueCharacter: (blockId, characterId) => {
                const block = blockOf(blockId);
                if (block) {
                    latest().editor.setDialogueSpeaker(block, characterId ? { characterId } : null);
                }
            },
            setPosition: (blockId, position, sourceId) => {
                const block = blockOf(blockId);
                if (block) {
                    latest().editor.setDialogueGroupPosition(block, position, sourceId);
                }
            },
            setSpeaker: (blockId, speaker) => {
                const block = blockOf(blockId);
                if (block) {
                    latest().editor.setDialogueSpeaker(block, speaker);
                }
            },
            createCharacter: (blockId, name) => {
                const block = blockOf(blockId);
                if (block) {
                    latest().editor.createCharacterFromSpeaker(block, name);
                }
            },
            insertAfter: blockId => latest().editor.startInsertAfter(blockId, true),
            deleteRow: blockId => void latest().editor.deleteRows([blockId]),
            addInside: parentId => latest().editor.addInsideContainer(parentId),
            addBranch: (conditionId, branch) => latest().editor.addConditionBranch(conditionId, branch),
            playFromRow: blockId => latest().playFromRow(blockId),
        };
    }, []);

    // Frozen: every editing action becomes a no-op while selection, folding, the row menu and the
    // inspector stay live. Identity changes only when the freeze flips, so the `memo` on the row - and
    // with it the cost of typing on a long scene - is unaffected in between.
    const effectiveRowActions = useMemo(
        () => toReadOnlyStoryRowActions(rowActions, freeze.frozen),
        [freeze.frozen, rowActions],
    );

    if (!editor.isInitialized || !editor.context || !payload?.storyId || !payload.sceneId) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-fg-muted">
                {t("story.sceneEditor.tabInvalid")}
            </div>
        );
    }

    if (editor.loading) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-fg-muted">
                {t("story.sceneEditor.loadingScene")}
            </div>
        );
    }

    const document = editor.document;
    const scene = editor.scene;

    if (!document || !scene) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-sm text-warning">
                {t("story.sceneEditor.notFound")}
            </div>
        );
    }

    const lastVisibleRowId = editor.visibleRows[editor.visibleRows.length - 1]?.block.id ?? null;
    const isInsertingAfterLastRow = editor.editorMode.kind === "insert" && !editor.editorMode.slot.replaceBlockId && insertSlotPlacement?.hostId === lastVisibleRowId;
    // While an insert slot is open it *is* the active line (it carries its own highlight and the
    // caret), so no row shows as active/selected — otherwise the row the slot sits after would look
    // focused too. The row's own highlight comes back when the slot closes (commit selects the new
    // row; cancel leaves activeBlockId on the row the slot opened from, so focus returns there).
    const insertActive = editor.editorMode.kind === "insert";
    const assetsService = editor.context.services.get<AssetsService>(Services.Assets);
    const backgroundAsset = scene.defaultBackgroundAssetId
        ? assetsService.getAssets()[AssetType.Image]?.[scene.defaultBackgroundAssetId] ?? null
        : null;
    // Dragging a row that is part of the selection drags the whole selection: the rows the author
    // picked up are settled here, at pick-up, and dimmed together while the drag runs so it is visible
    // that more than one line is in the air.
    const handleDragStart = (event: DragStartEvent) => {
        setDraggingGroup(new Set(editor.beginBlockDrag(String(event.active.id))));
    };
    const handleDragEnd = (event: DragEndEvent) => {
        setDraggingGroup(EMPTY_DRAG_GROUP);
        const activeId = String(event.active.id);
        const overId = event.over ? String(event.over.id) : null;
        if (!overId || activeId === overId) {
            editor.endBlockDrag();
            return;
        }
        editor.moveDraggedBlocksToSortablePosition(activeId, overId);
    };
    const handleDragCancel = () => {
        setDraggingGroup(EMPTY_DRAG_GROUP);
        editor.endBlockDrag();
    };
    /** What this row's grip says it will move: the selection it belongs to, or just itself. */
    const dragGroupSizeFor = (blockId: StoryBlockId) => (editor.selectedBlockIds.has(blockId) ? selectionDragSize : 1);

    // Row context-menu items. Insert / play / inspector act on the pointed-at row; duplicate /
    // disable / delete act on the whole selection (which the right-click already normalized). The
    // disable rung reads "Enable" when every targeted root is already disabled, so one action toggles.
    const densityMenuItems: ContextMenuDef = STORY_EDITOR_DENSITIES.map(density => ({
        id: density,
        label: t(`story.view.density.${density}` as TranslationKey),
        icon: editor.density === density ? <Check className="h-3.5 w-3.5 text-primary" /> : undefined,
        onClick: () => editor.setDensity(density),
    }));

    const menuTarget = menuTargetId;
    const menuRoots = editor.selectionRootIds();
    const menuAllDisabled = menuRoots.length > 0 && menuRoots.every(id => scene.blocks[id]?.disabled);
    // What the selection-wide entries act on, and — of those — the rows whose speaker resolves to
    // nothing: a bare name nobody backs, or a character id this project has never heard of. The second
    // is what rows pasted in from another project carry, since a character id is minted per project.
    const menuSelectionIds = menuTarget
        ? (editor.selectedBlockIds.size > 0 ? [...editor.selectedBlockIds] : [menuTarget])
        : [];
    // Anchored on the row the menu was opened from, so a selection holding several unresolved
    // speakers repairs the one the author pointed at instead of collapsing them into one character.
    const menuSpeakerRowIds = editor.unresolvedSpeakerRowIds(menuSelectionIds, menuTargetId);
    // The same candidate list the speaker chooser offers, minus its bare-name entries: this repair
    // binds to a character that exists, and swapping one unbacked name for another is not a repair.
    const menuSpeakerTargets = menuSpeakerRowIds.length > 0
        ? getSpeakerCandidates(editor.characters, [], "").flatMap(candidate => (candidate.kind === "character"
            ? [{
                id: `bind-speaker-${candidate.key}`,
                label: candidate.name,
                onClick: () => editor.bindSpeakerForRows(menuSpeakerRowIds, candidate.key),
            }]
            : []))
        : [];
    // Every other scene this story has. The rows keep their ids on the way over, so the submenu is
    // the whole gesture: no dialog, and nothing to confirm afterwards.
    const menuSceneTargets = menuTarget
        ? listScenesInDocumentOrder(document)
            .filter(target => target.id !== scene.id)
            .map(target => ({
                id: `move-to-scene-${target.id}`,
                label: target.name,
                onClick: () => editor.moveSelectionToScene(target.id),
            }))
        : [];
    // Who the selected lines could speak as: the cast, and the bare names already in this story.
    // A name that is not in the document yet is not offered here - inventing one is what the `#`
    // chooser on a single line is for, and a bulk change is not the place to name somebody new.
    // Only lines can take a speaker: dialogue changes who says it, and narration - a line nobody says
    // yet - becomes dialogue spoken by the pick. Over action rows alone the menu is not offered.
    const menuHasDialogue = menuSelectionIds.some(id => {
        const block = scene.blocks[id];
        return block?.kind === "nodeAction" && (block.payload.action === "dialogue" || block.payload.action === "narration");
    });
    const menuSpeakerChoices = menuTarget && menuHasDialogue
        ? [
            ...getSpeakerCandidates(editor.characters, [], "").flatMap(candidate => (candidate.kind === "character"
                ? [{
                    id: `set-speaker-${candidate.key}`,
                    label: candidate.name,
                    onClick: () => editor.setSpeakerForRows(menuSelectionIds, { characterId: candidate.key }),
                }]
                : [])),
            ...editor.tempSpeakers.map(speaker => ({
                id: `set-speaker-name-${speaker.name}`,
                label: t("story.rowMenu.speakerNameOnly", { name: speaker.name }),
                onClick: () => editor.setSpeakerForRows(menuSelectionIds, { speakerName: speaker.name }),
            })),
        ]
        : [];
    const rowMenuItems: ContextMenuDef = menuTarget ? [
        { id: "insert-above", label: t("story.rowMenu.insertAbove"), ...freeze.menuRow(), onClick: () => editor.startInsertBefore(menuTarget) },
        { id: "insert-below", label: t("story.rowMenu.insertBelow"), ...freeze.menuRow(), onClick: () => editor.insertBelowRow(menuTarget) },
        { id: "sep-insert", separator: true },
        // Copy and cut run the editor's own clipboard handlers - the same rows, in the same format, as
        // Mod+C / Mod+X - by handing the browser's command to the editor root, which owns them.
        // The menu had neither, so a right-click author had no way to copy a line at all.
        {
            id: "copy",
            label: t("story.rowMenu.copy"),
            onClick: () => {
                editor.focusRoot();
                globalThis.document.execCommand("copy");
            },
        },
        {
            id: "cut",
            label: t("story.rowMenu.cut"),
            ...freeze.menuRow(),
            onClick: () => {
                editor.focusRoot();
                globalThis.document.execCommand("cut");
            },
        },
        { id: "duplicate", label: t("story.rowMenu.duplicate"), ...freeze.menuRow(), onClick: () => editor.duplicateSelection() },
        { id: "indent", label: t("story.rowMenu.indent"), ...freeze.menuRow(), onClick: () => editor.indentSelection("in") },
        { id: "outdent", label: t("story.rowMenu.outdent"), ...freeze.menuRow(), onClick: () => editor.indentSelection("out") },
        { id: "disable", label: menuAllDisabled ? t("story.rowMenu.enable") : t("story.rowMenu.disable"), ...freeze.menuRow(), onClick: () => editor.toggleDisableSelection() },
        // The selected rows, written once as a command of the project's own. The rows stay where they
        // are; the author replaces them with a call when the command reads right.
        {
            id: "save-as-command",
            label: t("story.rowMenu.saveAsCommand"),
            ...freeze.menuRow(),
            onClick: () => {
                const context = editor.context;
                if (!context) {
                    return;
                }
                const { command, skipped } = createCustomCommandFromSceneRows(
                    context,
                    document,
                    scene,
                    menuSelectionIds,
                    t("story.customCommands.newName"),
                );
                const notifications = context.services.get<UIService>(Services.UI).notifications;
                if (!command) {
                    notifications.warning(t("story.customCommands.extractNothing"), t("story.customCommands.extractNothingDetail"));
                    return;
                }
                if (skipped > 0) {
                    notifications.info(tn("story.customCommands.extractSkipped", skipped));
                }
                openStoryCommandTab(context, command.id, command.name);
            },
        },
        // Absent rather than greyed when there is nothing to repair or no character to repair it to:
        // this is a rung the author reaches for after a paste, not a standing property of a row.
        ...(menuSpeakerTargets.length > 0 ? [{
            id: "bind-speaker",
            label: tn("story.rowMenu.bindSpeaker", menuSpeakerRowIds.length),
            ...freeze.menuRow(),
            submenu: menuSpeakerTargets,
        }] : []),
        // Absent rather than greyed when the story has one scene, for the same reason "Link speaker"
        // is: this is a rung the author reaches for, not a standing property of a row.
        ...(menuSceneTargets.length > 0 ? [{
            id: "move-to-scene",
            label: t("story.rowMenu.moveToScene"),
            ...freeze.menuRow(),
            submenu: menuSceneTargets,
        }] : []),
        ...(menuSpeakerChoices.length > 0 ? [{
            id: "change-speaker",
            label: t("story.rowMenu.changeSpeaker"),
            ...freeze.menuRow(),
            submenu: menuSpeakerChoices,
        }] : []),
        { id: "sep-scene", separator: true },
        // Only at a top-level row: a row inside a container belongs to that container's structure,
        // and half a condition is not a scene.
        ...(scene.rootBlockIds.includes(menuTarget) ? [{
            id: "split-scene",
            label: t("story.rowMenu.splitScene"),
            ...freeze.menuRow(),
            onClick: () => void editor.splitSceneAtRow(menuTarget),
        }] : []),
        { id: "sep-op", separator: true },
        // A review thread lives in its own document, so it is offered whatever the story allows; the
        // popover itself greys out while the comments document cannot be written.
        ...(payload?.storyId && payload.sceneId && scene.blocks[menuTarget] ? [{
            id: "comment",
            label: t("storyComments.add"),
            onClick: () => openStoryCommentPopover({
                storyId: payload.storyId,
                sceneId: payload.sceneId,
                blockId: menuTarget,
                text: storyRowCommentText(scene.blocks[menuTarget]),
            }),
        }] : []),
        { id: "play", label: t("story.rowMenu.playFromHere"), onClick: () => playFromRow(menuTarget) },
        { id: "inspector", label: t("story.rowMenu.openInspector"), onClick: () => editor.activateBlockForInspectorOrOp(menuTarget) },
        // Only on a row a command line owns: a text row, a blank line and a draft row are text already,
        // and a container header has no line that could carry its children.
        ...(rowLineOf(menuTarget) !== null ? [{
            id: "edit-as-text",
            label: t("story.rowMenu.editAsText"),
            ...freeze.menuRow(),
            onClick: () => editRowAsText(menuTarget),
        }] : []),
        // Reading history writes nothing, so it stays live on a frozen project; restoring from the
        // dialog is what the freeze guards.
        { id: "row-history", label: t("sceneHistory.rowMenu"), onClick: () => setRowHistoryTarget({ storyId: document.id, sceneId: scene.id, blockId: menuTarget }) },
        // Rename / find references for what the row names: its variables, or the label it declares.
        ...storyRowRefactorMenu({
            block: scene.blocks[menuTarget],
            storyId: document.id,
            sceneId: scene.id,
            variables: editor.commandContext.variables,
            writeRow: () => freeze.menuRow(),
        }),
        { id: "sep-del", separator: true },
        { id: "delete", label: t("story.rowMenu.delete"), ...freeze.menuRow(), onClick: () => void editor.deleteRows(editor.selectedBlockIds.size > 0 ? [...editor.selectedBlockIds] : [menuTarget]) },
    ] : [];
    const rowMenuItemsWithDeveloperRows = menuTarget
        ? appendDeveloperIdSection(
            rowMenuItems,
            [{ kind: "storyRow", value: menuTarget }, { kind: "scene", value: scene.id }],
            {
                hideMenu: rowMenu.hideMenu,
                // Resolved when the row is clicked rather than on every render of the editor.
                notify: (message, type) =>
                    editor.context?.services.get<UIService>(Services.UI).showNotification(message, type),
            },
        )
        : rowMenuItems;

    return (
        <StoryEditorTextStyleProvider density={editor.density}>
        {/* Resolved once for the whole scene: every committed row reads itself back as a command line,
            and each of these lookups is an IPC round trip or a service subscription per mount. */}
        <StoryCommandLineProvider slashAtAlias={editor.slashAtAlias} commandContext={editor.commandContext}>
        {/* Following a name to the thing it names is READING, so it sits outside the row-action
            surface above and keeps working while the workspace is frozen — that is the state in which
            looking a reference up is all there is left to do. */}
        <StoryCommandLineReader readerRef={rowLineReaderRef} characters={editor.characters} scene={scene} scenes={document.scenes} />
        <StoryRefNavigationProvider document={document} sceneId={scene.id}>
        {/* Which document the rows below write, for the handful of their controls that ask. They
            ask one at a time on purpose: the rows also hold a control that creates a character,
            which no scope of this document's covers. See `storySceneReadOnly`. */}
        <StoryDocumentScopeProvider value={storyScope}>
        <StoryRowActionsContext.Provider value={effectiveRowActions}>
        <div
            ref={editor.rootRef}
            tabIndex={0}
            // F1 anywhere in the scene editor, including with the caret in a row.
            data-help-topic="storyScene"
            data-story-density={editor.density}
            data-tour="workspace-scene-editor"
            style={storyEditorRootStyle(editor.density, editor.visibleRows.length)}
            className="relative flex h-full min-h-0 flex-col bg-surface text-fg outline-none"
            onFocus={editor.focusWorkspace}
            onFocusCapture={handleEditorFocusCapture}
            // Freeze-wrapped for the same reason the paste is: this handler's one job is to arm the
            // plain-paste flag for the paste that follows. While frozen that paste never runs, so the
            // flag was never consumed and never reset - it sat here and turned the first paste after
            // the thaw into a plain one the author never asked for.
            // Detached while the script is on screen: all three act on the row selection, and the
            // copy handler in particular claims the event — leaving it attached would make copying a
            // passage out of the script yield the rows behind it instead of the text on screen.
            onKeyDown={scriptOpen ? undefined : freeze.run(editor.handleKeyDown)}
            onCopy={scriptOpen ? undefined : editor.copySelectionToClipboard}
            onCut={scriptOpen ? undefined : freeze.run(editor.cutSelectionToClipboard)}
            onPaste={scriptOpen ? undefined : freeze.run(editor.handlePaste)}
        >
            {/* An agent set the story editor read-only while it works; the author can switch it back. */}
            <AgentEditorLockCapsule area="story" />
            <div className="flex min-h-[44px] items-center gap-3 border-b border-edge px-3">
                <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-fg">{scene.name}</div>
                        <div className="truncate text-2xs text-fg-muted">{document.name}</div>
                    </div>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                    {/* The filter and the density are controls for the row LIST, and the script is not
                        one — neither of them would change a character of it. They stand down while it
                        is on rather than sitting there inert, which is the same call the text editor's
                        strip makes about a registry with nothing in it. The group is right-aligned, so
                        the three controls that remain do not move when these two go. */}
                    {!scriptOpen ? (
                    <>
                    {/* Find and replace had a shortcut and nothing else: a writer who did not already
                        know Mod+F had no way to learn the feature existed. */}
                    <button
                        type="button"
                        onClick={() => (findOpen ? setFindOpen(false) : openFind())}
                        data-tip={t("story.find.open")}
                        aria-label={t("story.find.open")}
                        aria-pressed={findOpen}
                        className={["rounded-md p-1.5 transition-colors", findOpen ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                    >
                        <Search className="h-4 w-4" />
                    </button>
                    {/* One control for the whole of "what is on this page".
                        A separate "narrative only" toggle used to sit to its left, and it was a
                        mistake twice over: it was one point inside this button's own space, and its
                        `AlignLeft` glyph — three tapered rules — was near enough to `ListFilter` that
                        the pair read as one control drawn twice. The preset it offered is the first
                        thing in the panel; the funnel is the one glyph nothing else here can be.
                        The count is there because a filter silently removes lines — a tinted glyph
                        says "something is on", the number says how much. */}
                    <button
                        ref={filterButtonRef}
                        type="button"
                        onClick={toggleFilterMenu}
                        data-tip={t("story.view.filter.title")}
                        aria-label={t("story.view.filter.title")}
                        aria-haspopup="menu"
                        aria-expanded={filterMenuAnchor !== null}
                        aria-pressed={rowFilterSize > 0}
                        className={["flex items-center gap-1 rounded-md p-1.5 transition-colors", rowFilterSize > 0 ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                    >
                        <Filter className="h-4 w-4" />
                        {rowFilterSize > 0 ? <span className="text-2xs tabular-nums">{rowFilterSize}</span> : null}
                    </button>
                    {/* Three densities, so a two-state toggle can no longer say which one is on. The
                        menu names them and ticks the current one; the button still reads as "not the
                        default" at a glance. `StretchVertical` used to sit here and it is two vertical
                        bars — a pause glyph, in an editor that also has a playback control. Rows is
                        the ordinary idiom for list density and cannot be misread as transport. */}
                    <button
                        type="button"
                        onClick={event => densityMenu.showMenu(event)}
                        data-tip={t("story.view.density")}
                        aria-label={t("story.view.density")}
                        aria-haspopup="menu"
                        aria-pressed={editor.density !== "compact"}
                        className={["rounded-md p-1.5 transition-colors", editor.density !== "compact" ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                    >
                        <Rows3 className="h-4 w-4" />
                    </button>
                    </>
                    ) : null}
                    {/* The same scene, read as a script. It is tinted the way the other view controls
                        are when they are on, because that is what it is — a way of looking at the
                        page, not a pane that opens beside it. Icon-only for the same reason they are:
                        one glyph nothing else here can be. The only way into the script view, so a
                        launch without the NarraLang condition leaves the scene as rows. */}
                    {narralangUiEnabled() ? (
                        <button
                            type="button"
                            onMouseDown={event => {
                                if (scriptOpen) event.preventDefault();
                            }}
                            onClick={() => {
                                if (!scriptOpen || flushScript.current?.() !== false) {
                                    setScriptOpen(!scriptOpen);
                                }
                            }}
                            data-tip={scriptOpen ? t("story.narralang.view.close") : t("story.narralang.view.open")}
                            aria-label={scriptOpen ? t("story.narralang.view.close") : t("story.narralang.view.open")}
                            aria-pressed={scriptOpen}
                            className={["rounded-md p-1.5 transition-colors", scriptOpen ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                        >
                            <Code className="h-4 w-4" />
                        </button>
                    ) : null}
                    {/* The manual used to be a modal, which meant closing what you were reading before
                        you could use it. It is the right-hand panel now, so the documentation and the
                        line you are writing are on screen together. */}
                    {/* The scene's layers: the live preview's layer view, the shot taken apart into them. */}
                    <button
                        type="button"
                        onClick={toggleLayerView}
                        data-tip={t("story.sceneLayers.open")}
                        aria-label={t("story.sceneLayers.open")}
                        aria-pressed={layerViewShown}
                        className={["rounded-md p-1.5 transition-colors", layerViewShown ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                        data-story-layer-view-button=""
                    >
                        <Layers className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={openCommandManual}
                        data-tip={t("story.commandManual.open")}
                        aria-label={t("story.commandManual.open")}
                        data-tour="workspace-command-manual-button"
                        className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                    >
                        <BookOpen className="h-4 w-4" />
                    </button>
                    {/* The preview toggle used to float over the bottom-right corner of the prose,
                        where it covered the last rows and read as part of the text surface. It
                        belongs with the other editor controls — the divider keeps it legible as an
                        action that opens a pane rather than a fourth view toggle, and it keeps its
                        label because it is the one control here worth naming. */}
                    <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-edge" />
                    <button
                        type="button"
                        onClick={togglePreview}
                        data-tip={previewOpen ? t("story.preview.closePreview") : t("story.preview.openPreview")}
                        aria-pressed={previewOpen}
                        className={["flex min-h-7 cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors", previewOpen ? "bg-primary/15 text-primary" : "text-fg-muted hover:bg-fill hover:text-fg"].join(" ")}
                    >
                        <MonitorPlay className="h-4 w-4" />
                        {t("story.preview.label")}
                    </button>
                </div>
            </div>

            {findOpen && !scriptOpen ? (
                <StoryFindBar
                    query={findQuery}
                    onQueryChange={value => { setFindQuery(value); setFindCursor(0); }}
                    replacement={findReplacement}
                    onReplacementChange={setFindReplacement}
                    caseSensitive={findCaseSensitive}
                    onToggleCaseSensitive={() => setFindCaseSensitive(value => !value)}
                    wholeWord={findWholeWord}
                    onToggleWholeWord={() => setFindWholeWord(value => !value)}
                    regex={findRegex}
                    onToggleRegex={() => setFindRegex(value => !value)}
                    invalidPattern={findMatcher.error !== undefined}
                    freeze={freeze}
                    matchCount={findMatches.length}
                    hiddenMatchCount={hiddenFindMatchCount}
                    activeMatch={findMatches.length === 0 ? 0 : activeFindIndex + 1}
                    onNext={() => stepMatch(1)}
                    onPrevious={() => stepMatch(-1)}
                    onReplace={replaceCurrentMatch}
                    onReplaceAll={replaceAllMatches}
                    onClose={() => { setFindOpen(false); editor.focusRoot(); }}
                    focusToken={findFocusToken}
                />
            ) : null}

            {/* A row while the preview sits beside the script, a column while it sits under it. Only
                the direction changes between the two, so nothing in either column remounts - the
                preview's game least of all. */}
            <div ref={attachEditorBody} className={`relative flex min-h-0 flex-1 ${previewStacked ? "flex-col" : "flex-row"}`}>
            {/* Hidden, not unmounted — see `scriptOpen`. The layout classes go with it rather than
                sitting under a `hidden` that overrides them, so the column has no size to contribute
                while the script has the body. */}
            <div
                className={scriptOpen ? "hidden" : "relative flex min-h-0 min-w-0 flex-1 flex-col"}
                style={scriptOpen ? undefined : scriptColumnStyle}
            >
            {/* The prose surface. Sunken without a wallpaper; with one, it keeps a plate only if the
                author turned on the editor background in the background dialog, at the opacity set
                there. `.nl-editor-surface` is the one rule the reading surfaces share. */}
            <div
                ref={editor.scrollContainerRef}
                className="nl-editor-surface min-h-0 flex-1 overflow-auto py-2"
                data-tour="workspace-command-rows"
                onMouseDown={editor.focusRoot}
                onScroll={handleScroll}
            >
                {/* The freeze, so an ordinary freeze - a version on screen, a merge, recovery -
                    does not leave its fields taking input the write boundary then discards. */}
                <StorySceneOverviewBlock
                    document={document}
                    scene={scene}
                    backgroundAsset={backgroundAsset}
                    onUpdateScene={editor.updateSceneMetadata}
                    panelStateService={panelStateService}
                    writes={freeze}
                />
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                    {/* `items` stays the WHOLE list, not the window. dnd-kit tolerates a rect it has
                        not measured (its strategy and gap helpers both guard on it), and telling it
                        only about the rows currently on screen would make "which index is this" mean
                        something different from what the document says. */}
                    <SortableContext items={sortableRowIds} strategy={verticalListSortingStrategy}>
                    <div ref={attachRowList} style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
                        {rowVirtualizer.getVirtualItems().map(virtualRow => {
                            const projected = editor.visibleRows[virtualRow.index];
                            if (!projected) {
                                return null;
                            }
                            const row = stabilizeRow(projected);
                            const slotHere = editor.shouldRenderActiveInsertSlot && editor.editorMode.kind === "insert" && !editor.editorMode.slot.replaceBlockId && insertSlotPlacement !== null && insertSlotPlacement.hostId === row.block.id;
                            /**
                             * What the rails leaving this row should meet. Normally the next row of the
                             * list (its own `nextRowDepth`), but a slot drawn in this row's wrapper is
                             * not in that list — so at the end of a block the host's lookahead still
                             * said "the branch ends here" while the slot below carried the rails on:
                             * one elbow at the host's line, a gap, another at the slot's. With the
                             * slot's depth as the lookahead the two become one line, ending where the
                             * line being typed is (see `StoryBlockRowProps.nextDepthOverride`).
                             */
                            const slotFollowDepth = slotHere && insertSlotPlacement !== null ? insertSlotPlacement.depth : undefined;
                            return (
                            <div
                                key={row.block.id}
                                data-index={virtualRow.index}
                                ref={rowVirtualizer.measureElement}
                                // `start` is measured from the top of the SCROLLER, so the list's own offset has to come
                                // back off it — the list element is already that far down the flow. Leaving it in
                                // pushes every row down by the height of the scene overview above it.
                                style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${virtualRow.start - rowListMargin}px)` }}
                            >
                                {/* "Insert above": a before-target slot renders in front of this row at
                                    its own depth, so the new line lands above it whether or not it has a
                                    previous sibling. */}
                                {editor.editorMode.kind === "insert" && !editor.editorMode.slot.replaceBlockId && editor.editorMode.slot.afterBlockId === null && editor.editorMode.slot.target?.beforeBlockId === row.block.id ? (
                                    <InsertRow
                                        mode={editor.editorMode}
                                        depth={row.depth}
                                        density={editor.density}
                                        characters={editor.characters}
                                        commandContext={editor.commandContext}
                                        inputRef={editor.insertInputRef}
                                        draftRef={editor.insertDraftRef}
                                        onValueChange={editor.handleInsertValueChange}
                                        onCommitNarration={focusNext => editor.commitNarrationFromInsert(focusNext)}
                                        onDismissChooser={editor.dismissInsertChooser}
                                        onDiscardSlot={editor.discardInsertSlot}
                                        onEscapeSlot={editor.escapeInsertSlot}
                                        onResolveLine={editor.resolveInsertLine}
                                        onCommitInvalid={editor.commitInvalidFromInsert}
                                        onChooseCommand={editor.chooseCommand}
                                        onChooseCharacter={editor.chooseCharacterForInsert}
                                        onChooseTempSpeaker={editor.chooseTempSpeakerForInsert}
                                        tempSpeakers={editor.tempSpeakers}
                                        onBackspaceEmpty={editor.handleInsertBackspaceEmpty}
                                        slashAtAlias={editor.slashAtAlias}
                                    />
                                ) : null}
                                {/* A row being rewritten (an invalid line re-opened for editing) renders
                                    *as* the editable line, in its own place. Rendering the slot beside it
                                    instead would show the row twice — once broken, once being fixed —
                                    which reads as "double-click added a row", the way it was reported. */}
                                {editor.editorMode.kind === "insert" && editor.editorMode.slot.replaceBlockId === row.block.id ? (
                                    <InsertRow
                                        mode={editor.editorMode}
                                        depth={row.depth}
                                        // The row this slot stands in for is gone while it is open, so the
                                        // rails end here exactly where the row's own would have: at the
                                        // lookahead the row already carries.
                                        nextDepth={row.nextRowDepth ?? 0}
                                        density={editor.density}
                                        characters={editor.characters}
                                        commandContext={editor.slotCommandContext}
                                        inputRef={editor.insertInputRef}
                                        draftRef={editor.insertDraftRef}
                                        onValueChange={editor.handleInsertValueChange}
                                        onCommitNarration={focusNext => editor.commitNarrationFromInsert(focusNext)}
                                        onDismissChooser={editor.dismissInsertChooser}
                                        onDiscardSlot={editor.discardInsertSlot}
                                        onEscapeSlot={editor.escapeInsertSlot}
                                        onResolveLine={editor.resolveInsertLine}
                                        onCommitInvalid={editor.commitInvalidFromInsert}
                                        onChooseCommand={editor.chooseCommand}
                                        onChooseCharacter={editor.chooseCharacterForInsert}
                                        onChooseTempSpeaker={editor.chooseTempSpeakerForInsert}
                                        tempSpeakers={editor.tempSpeakers}
                                        onBackspaceEmpty={editor.handleInsertBackspaceEmpty}
                                        slashAtAlias={editor.slashAtAlias}
                                    />
                                ) : (
                                <StoryBlockRow
                                    row={row}
                                    scene={scene}
                                    document={editor.documentForRows ?? document}
                                    characters={editor.characters}
                                    commandContext={editor.commandContext}
                                    selected={!insertActive && editor.selectedBlockIds.has(row.block.id)}
                                    active={!insertActive && editor.activeBlockId === row.block.id}
                                    collapsed={editor.collapsedBlockIds.has(row.block.id)}
                                    editing={editor.editorMode.kind === "text" && editor.editorMode.blockId === row.block.id}
                                    editInitialCaret={editor.editorMode.kind === "text" && editor.editorMode.blockId === row.block.id ? (editor.editorMode.caret ?? "end") : undefined}
                                    textInputRef={editor.textInputRef}
                                    tempSpeakers={editor.tempSpeakers}
                                    density={editor.density}
                                    rowHighlight={rowHighlight}
                                    dragGroupSize={dragGroupSizeFor(row.block.id)}
                                    coDragging={draggingGroup.size > 1 && draggingGroup.has(row.block.id)}
                                    commentColumn={commentColumn}
                                    nextDepthOverride={slotFollowDepth}
                                />
                                )}
                                {slotHere && editor.editorMode.kind === "insert" && insertSlotPlacement !== null ? (
                                    <InsertRow
                                        mode={editor.editorMode}
                                        emptyEnter={editor.insertSlotEnterAction}
                                        // Where the line will land (see `resolveInsertSlotPlacement`):
                                        // inside the host one level deeper, or beside it at its depth.
                                        depth={insertSlotPlacement.depth}
                                        // The slot is drawn under the host row, so whatever follows
                                        // that row follows it too — the host's own lookahead is the
                                        // slot's. At the end of a block that is 0, and the rails end
                                        // with a turn into this line instead of running on past it.
                                        nextDepth={row.nextRowDepth ?? 0}
                                        density={editor.density}
                                        characters={editor.characters}
                                        commandContext={editor.commandContext}
                                        inputRef={editor.insertInputRef}
                                        draftRef={editor.insertDraftRef}
                                        onValueChange={editor.handleInsertValueChange}
                                        onCommitNarration={focusNext => editor.commitNarrationFromInsert(focusNext)}
                                        onDismissChooser={editor.dismissInsertChooser}
                                        onDiscardSlot={editor.discardInsertSlot}
                                        onEscapeSlot={editor.escapeInsertSlot}
                                        onResolveLine={editor.resolveInsertLine}
                                        onCommitInvalid={editor.commitInvalidFromInsert}
                                        onChooseCommand={editor.chooseCommand}
                                        onChooseCharacter={editor.chooseCharacterForInsert}
                                        onChooseTempSpeaker={editor.chooseTempSpeakerForInsert}
                                        tempSpeakers={editor.tempSpeakers}
                                        onBackspaceEmpty={editor.handleInsertBackspaceEmpty}
                                        slashAtAlias={editor.slashAtAlias}
                                    />
                                ) : null}
                            </div>
                            );
                        })}
                    </div>
                    </SortableContext>
                </DndContext>
                {editor.editorMode.kind === "insert" && !editor.editorMode.slot.replaceBlockId && editor.editorMode.slot.afterBlockId === null && !editor.editorMode.slot.target?.beforeBlockId ? (
                    <InsertRow
                        mode={editor.editorMode}
                        depth={0}
                        density={editor.density}
                        characters={editor.characters}
                        commandContext={editor.commandContext}
                        inputRef={editor.insertInputRef}
                        draftRef={editor.insertDraftRef}
                        onValueChange={editor.handleInsertValueChange}
                        onCommitNarration={focusNext => editor.commitNarrationFromInsert(focusNext)}
                        onDismissChooser={editor.dismissInsertChooser}
                        onDiscardSlot={editor.discardInsertSlot}
                                        onEscapeSlot={editor.escapeInsertSlot}
                        onResolveLine={editor.resolveInsertLine}
                        onCommitInvalid={editor.commitInvalidFromInsert}
                        onChooseCommand={editor.chooseCommand}
                        onChooseCharacter={editor.chooseCharacterForInsert}
                        onChooseTempSpeaker={editor.chooseTempSpeakerForInsert}
                        tempSpeakers={editor.tempSpeakers}
                        onBackspaceEmpty={editor.handleInsertBackspaceEmpty}
                        slashAtAlias={editor.slashAtAlias}
                    />
                ) : isInsertingAfterLastRow ? null : (
                    <button
                        ref={addRowButtonRef}
                        type="button"
                        data-tour="story-add-row"
                        // Down off the last row lands the keyboard cursor here; the ring is how the
                        // author sees that Enter will open a new row (see moveActiveRowSelection).
                        className={[
                            "mt-1 flex min-h-[32px] w-full items-center gap-2 pl-[var(--nl-story-gutter)] pr-3 text-left text-sm ",
                            editor.addRowFocused
                                ? "bg-primary/10 text-fg-muted ring-1 ring-inset ring-primary/50"
                                : "text-fg-subtle hover:bg-fill-subtle hover:text-fg-muted",
                            "disabled:cursor-not-allowed disabled:opacity-40",
                        ].join(" ")}
                        onClick={() => editor.startInsertAfter(null, true)}
                        {...freeze.writes()}
                    >
                        {/* Mirrors a row: the "+" takes the gutter's mark slot and the words land on
                            the body edge — so the tail of the list does not step out of the one column
                            the whole document reads down. */}
                        <span className="flex w-[var(--nl-story-mark,26px)] shrink-0 items-center justify-center">
                            <Plus className="h-4 w-4 text-primary" />
                        </span>
                        {t("story.sceneEditor.addRow")}
                    </button>
                )}
                {/* A page with nothing on it, and the two very different reasons it can be that way.
                    A filter that hides every row leaves the scene exactly as full as it was, so the
                    "this scene is empty, here is how to start one" primer would be false — and it is
                    aimed at a new author, which is the last person who should be told to write their
                    first line when what they actually did was tick one box too many. The way out is
                    right here rather than back up in the menu they would have to reopen to find it. */}
                {editor.visibleRows.length === 0 && editor.editorMode.kind !== "insert" && editor.unfilteredRowCount > 0 ? (
                    <div className="mx-auto mt-6 flex max-w-md flex-col items-start gap-2 px-6 text-xs text-fg-subtle">
                        <p>{t("story.sceneEditor.filteredEmpty")}</p>
                        <button
                            type="button"
                            className="rounded-md px-0 py-0.5 text-2xs text-primary underline-offset-2 hover:underline"
                            onClick={() => editor.setRowFilter(EMPTY_STORY_ROW_FILTER)}
                        >
                            {t("story.sceneEditor.filteredEmptyClear")}
                        </button>
                    </div>
                ) : null}
                {/* A scene with nothing in it is the one place a new author is guaranteed to look, and
                    all it used to say was "click or type to add a row" — true, and no help at all with
                    the question actually being asked, which is "what can I write here". Three lines and
                    the way in. It disappears the moment there is anything to read. */}
                {editor.visibleRows.length === 0 && editor.editorMode.kind !== "insert" && editor.unfilteredRowCount === 0 ? (
                    <div className="mx-auto mt-6 flex max-w-md flex-col gap-2 px-6 text-xs text-fg-subtle">
                        <p>{t("story.sceneEditor.emptyHint", { trigger: editor.slashAtAlias ? "@" : "/" })}</p>
                        <ul className="flex flex-col gap-1">
                            {EMPTY_SCENE_EXAMPLES.map(example => (
                                <li key={example.commandId} className="flex flex-wrap items-baseline gap-x-2">
                                    {/* It looked like something to press, so it is: the line goes into a
                                        new row as typed, with the caret after it for the arguments. */}
                                    <button
                                        type="button"
                                        className="rounded-md border border-edge-subtle bg-surface-sunken px-1.5 py-0.5 font-mono text-2xs text-fg-muted transition-colors hover:border-primary/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
                                        onClick={() => editor.startTrailingSlotWith(`${emptyExampleLine(example.commandId, editor.slashAtAlias ? "@" : "/")} `)}
                                        {...freeze.writes()}
                                    >
                                        {emptyExampleLine(example.commandId, editor.slashAtAlias ? "@" : "/")}
                                    </button>
                                    <span className="text-2xs">{t(example.key)}</span>
                                </li>
                            ))}
                        </ul>
                        <button
                            type="button"
                            className="self-start rounded-md px-0 py-0.5 text-2xs text-primary underline-offset-2 hover:underline"
                            onClick={openCommandManual}
                        >
                            {t("story.sceneEditor.emptyOpenManual")}
                        </button>
                    </div>
                ) : null}
                {/* Always keep roughly one screen (minus a row) of empty scroll space below the
                    content so the last row can be scrolled up to the top of the editor. The height is
                    a percentage of the (definite, flex-sized) scroll container, so no measurement is
                    needed and scroll-position restore keeps working. */}
                <div aria-hidden style={{ height: "calc(100% - 40px)" }} />
            </div>
            {/* Pinned over the scroller rather than sticky inside it: the rows are a windowed absolute
                layout, so there is no ancestor for a sticky row to stick within. */}
            {scrollContext ? (
                <div className="pointer-events-none absolute inset-x-0 top-0 z-[4] flex justify-start px-3 pt-1">
                    <span className="truncate rounded-md border border-edge bg-surface-overlay/95 px-2 py-0.5 text-2xs text-fg-muted shadow-sm">
                        {scrollContext}
                    </span>
                </div>
            ) : null}
            <ShortcutContextMenu
                shortcuts={STORY_ROW_MENU_SHORTCUTS}
                items={rowMenuItemsWithDeveloperRows}
                position={rowMenu.menuState.position}
                visible={rowMenu.menuState.visible}
                onClose={rowMenu.hideMenu}
            />
            {/* `iconsEnabled` so every row reserves the tick column: without it only the current density is
                indented by its tick and the other two sit further left, which reads as a stray outdent. */}
            <ContextMenu
                items={densityMenuItems}
                position={densityMenu.menuState.position}
                visible={densityMenu.menuState.visible}
                onClose={densityMenu.hideMenu}
                iconsEnabled
            />
            {filterMenuAnchor ? (
                <StoryRowFilterMenu
                    anchor={filterMenuAnchor}
                    anchorEl={filterButtonRef.current}
                    filter={editor.rowFilter}
                    tallies={editor.rowFilterTallies}
                    characters={editor.characters}
                    onChange={editor.setRowFilter}
                    onClose={() => setFilterMenuAnchor(null)}
                />
            ) : null}
            </div>
            {/* Mounted only while it is on: a Monaco instance and the print behind it are not things
                a scene tab should be carrying around for an author who never asked for the script. */}
            {scriptOpen ? (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={scriptColumnStyle}>
                    <NarralangScriptView
                        active={active}
                        flushRef={flushScript}
                        base={script.base}
                        text={script.text}
                        rows={script.rows}
                        ready={script.ready}
                        editable={scriptEditable}
                        readOnlyReason={scriptReadOnlyReason}
                        commit={scriptCommit.commit}
                        watchRejection={scriptCommit.watchRejection}
                        breakMerge={scriptCommit.breakMerge}
                    />
                </div>
            ) : null}
            {previewDocked ? (
                <>
                    {previewStacked ? null : (
                        <ResizableHandle
                            key="seam"
                            direction="horizontal"
                            onResize={handlePreviewResize}
                            onDragStart={handlePreviewDragStart}
                            onDragEnd={handlePreviewDragEnd}
                            className="w-1 shrink-0 border-r-2 border-transparent bg-fill-subtle"
                        />
                    )}
                    {/* Beside the script: the stored width as a flex basis, so the browser narrows the
                        pane as the body narrows, never below either column's minimum - the same
                        rule `resolveStoryPreviewDockLayout` states. Under it: full width, as tall as
                        its stage at that width, at most half the body. */}
                    <div
                        key="pane"
                        style={previewStacked ? STACKED_PREVIEW_STYLE : {
                            flex: `0 1 ${previewWidth}px`,
                            minWidth: STORY_PREVIEW_PANE_MIN_WIDTH,
                            maxWidth: `${STORY_PREVIEW_PANE_MAX_FRACTION * 100}%`,
                        }}
                        className={previewStacked ? "min-h-0 shrink-0 border-t border-edge" : "min-h-0 border-l border-edge"}
                        data-story-preview-dock={previewStacked ? "stack" : "side"}
                    >
                        <StoryScenePreviewPane
                            controller={preview}
                            onClose={togglePreview}
                            mode="dock"
                            onToggleFloat={() => setPreviewMode("float")}
                            skipTyping={previewSkipTyping}
                            onToggleSkipTyping={togglePreviewSkipTyping}
                            stageAspectRatio={previewStacked ? preview.designSize.width / preview.designSize.height : undefined}
                            layers={layersApi}
                            stageEdit={stageEditApi}
                            onRevealRow={blockId => editor.selectRow(blockId, undefined, "jump")}
                            camera={previewCamera}
                            view={previewPane?.view}
                            onSetView={setPreviewView}
                        />
                    </div>
                </>
            ) : null}
            {/* The floating window is not drawn here: it belongs to the workspace, which draws it
                over the whole content area (`StoryScenePreviewFloatHost`). */}
            </div>
            {/* Opens already parsed, writes nothing until it is confirmed, and leaves the document
                (and the cast) untouched on cancel. It is a paste affordance and has no menu entry. */}
            <StoryRowHistoryModal
                target={rowHistoryTarget}
                onClose={() => setRowHistoryTarget(null)}
                characters={editor.characters}
                scene={scene}
                scenes={document.scenes}
                readLine={readRowLineForHistory}
            />
            {editor.pasteWizard ? (
                <StoryPasteWizardModal
                    open
                    text={editor.pasteWizard.text}
                    inferred={editor.pasteWizard.inferred}
                    characters={editor.characters}
                    memory={editor.pasteMemory}
                    onSaveSeparator={editor.savePasteSeparator}
                    onForgetSeparator={editor.forgetPasteSeparator}
                    onCancel={editor.cancelPasteWizard}
                    onPastePlain={editor.pastePasteWizardAsPlain}
                    onConfirm={editor.confirmPasteWizard}
                />
            ) : null}
        </div>
        </StoryRowActionsContext.Provider>
        </StoryDocumentScopeProvider>
        </StoryRefNavigationProvider>
        </StoryCommandLineProvider>
        </StoryEditorTextStyleProvider>
    );
}
