import { applyPlacementToTransform } from "./commands/transitions";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent } from "react";
import type {
    StoryBlock,
    StoryBlockId,
    StoryDialogueSpeaker,
    StoryDocument,
    StoryExpression,
    StoryLiteralValue,
    StoryRichRun,
    StoryScene,
    StorySceneId,
    StorySceneUpdate,
    StoryVariableScope,
    StoryVariableValueType,
} from "@shared/types/story";
import {
    addSceneLayer,
    characterStageName,
    listSceneIdsInDocumentOrder,
    normalizeSceneLayerStack,
    sameSceneLayerStack,
    sceneLayerNameProblem,
    sceneLayerStack,
    type StorySceneLayer,
    type StorySceneLayerId,
} from "@shared/types/story";
import { i18nStore, translate, translateN } from "@/lib/i18n";
import { useWorkspace } from "../../../context";
import { useHistoryScope } from "@/apps/workspace/hooks/useHistoryScope";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { storySceneHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import { createInputDialog } from "@/lib/components/dialogs";
import { planSceneSplit, type StorySceneCutTie } from "@/lib/workspace/services/story/storyStructuralOps";
import { moveStoryRowsToScene } from "../storyStructuralGestures";
import { isRowTextEditable, storyDocumentFreezeScope } from "./storySceneReadOnly";
import { Services } from "@/lib/workspace/services/services";
import type { Character } from "@/lib/workspace/services/character/Character";
import type { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { FileSystemService } from "@/lib/workspace/services/core/FileSystem";
import type { LocalizationService } from "@/lib/workspace/services/localization/LocalizationService";
import type { VoiceService } from "@/lib/workspace/services/voice/VoiceService";
import type { PanelStateService } from "@/lib/workspace/services/core/PanelStateService";
import type { ProjectService } from "@/lib/workspace/services/core/ProjectService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { UuidService } from "@/lib/workspace/services/core/UuidService";
import type { SaveStatusService } from "@/lib/workspace/services/autosave/SaveStatusService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import { BlockLaterTimeout, createBlockWait, isBlockLater, type BlockWait } from "@/lib/story/pluginActionBlockLater";
import { committedSlot, slotStillStands } from "./storyInsertSlotStanding";
import { FocusArea } from "@/lib/workspace/services/ui/types";
import type { StorySceneEditorDraftJump, StorySceneEditorTabPayload } from "./storySceneEditorTabId";
import { writeStoryJumpLine } from "./storyJumpLine";
import { createBlockForCommand, dialogueSpeakerOf, pluginActionToPaletteCommand, type ActionCommandId } from "./storyActionCommands";
import { commandNamedByWord, findPluginActionsByCommandWord } from "./storyCommandSearch";
import type { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import type { AssetSetService } from "@/lib/workspace/services/assets/AssetSetService";
import { buildStoryCommandContext, listPuppetCharacterIds, type StoryCommandAssetFolderInput } from "./storyCommandContext";
import { AssetCategory } from "@/lib/workspace/services/assets/assetTypes";
import { useContentStable, useDocumentStableForRows } from "./storyRowIdentity";
import { canCommit, parseCommandLine } from "./storyCommandParser";
import { resolveCommandLine, type StoryCommandResolvedArgs } from "./storyCommandResolution";
import { getCommandSpec } from "./commands/registry";
import { opensInspectorAfterCommit } from "./commands/spec";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { PuppetDescriptionService } from "@/lib/workspace/services/puppet/PuppetDescriptionService";
import type { StoryPuppetVocabulary } from "./storyCommandValues";

import { canAcceptChildren, canPlaceBlockUnder, collectTempSpeakers, collectUnresolvedSpeakerRows, narrowToOneUnresolvedSpeaker, promoteTempSpeakerEdits, rebindSpeakersInBlocks, setSpeakerOnBlocks } from "@/lib/workspace/services/story/storyModel";
import { CHARACTERS_PANEL_ID } from "../../characters";
import { PROPERTIES_PANEL_ID } from "../../properties/propertiesPanelId";
import { requestNamedRename } from "../../refactor/renameRequests";
import {
    annotateDialogueGroups,
    annotateNestingBranches,
    buildDialogueAppearances,
    buildVisibleRows,
    emptyLineEnterAction,
    filterOutSelectedDescendants,
    findPreviousSibling,
    fitTargetForRow,
    nextSelectionAfterDelete,
    planBlockGroupMove,
    planBranchBelow,
    planRowBackspaceReplacement,
    planSelectionNudge,
    getContainerHeaderInfo,
    getInsertionTargetAfter,
    getTextSegment,
    hasInspector,
    handRowOver,
    handSelectionOver,
    rewritesRowInPlace,
    storyRowActivation,
    storyRowLineEdit,
    structuralBodyTarget,
    isTextEditableBlock,
    selectRange,
    updateTextPayload,
    narrationAsDialogue,
} from "./storySceneBlockUtils";
import { contextForRowLine, rewriteRowFromLine } from "./storyRowRewrite";
import { isInteractiveTarget, isTextInputActive } from "./storySceneDom";
import { clickSelectsRow, isPlainRowPress, nextRowSelection, pressSelectsRow, rowDragEngaged } from "./storyRowSelectionGesture";
import type { StoryRevealIntent, StoryRevealTarget, StoryRowRevealRequest } from "./storyRowReveal";
import { getStoryEditorSceneRowFilter, getStoryEditorViewPrefs, getStoryEditorViewState, patchStoryEditorViewPrefs, patchStoryEditorViewState, type StoryEditorDensity } from "./storyEditorSessionStore";
import {
    EMPTY_STORY_ROW_FILTER,
    isStoryRowFilterActive,
    revealRowInStoryRowFilter,
    storyRowPassesFilter,
    tallyStoryRows,
    type StoryRowFilter,
} from "./storyRowFilter";
import { cloneSerializedBlocks, flattenSerializedClone, listBlockTextIds, serializeBlockSubtree } from "./storySceneClipboard";
import { collectSubtreeBlocks, listSerializedBlocks } from "./storyForeignPaste";
import { giveCopiedRowsTheirBlueprints } from "./storyRowBlueprints";
import { carryTranslationsWithinProject } from "./storyTranslationTransfer";
import { carryVoiceWithinProject } from "./storyVoiceTransfer";
import { getSelectionUnitRange, richRunsToPlain } from "./richText";
import type { RichTextInputHandle } from "./RichTextInput";
import type { EditorMode, InsertSlot, StoryBlockTarget, StoryCaretTarget, StoryStagePlacement } from "./storySceneEditorTypes";
import { STORY_EDIT_BRANCH_CONDITION_EVENT } from "./storySceneEditorTypes";
import { useStorySceneClipboardHandlers, type StoryPasteWizardRequest } from "./useStorySceneClipboardHandlers";
import { materializePastedRows } from "@/lib/story/paste/storyPasteModel";
import type { PastePlan, PasteSeparatorChoice, SpeakerMappingTarget } from "@/lib/story/paste/storyPasteTypes";
import { forgetStoryPasteSeparator, getStoryPasteMemory, rememberStoryPasteSpeakers, saveStoryPasteSeparator } from "./storyPasteMemory";
import { useSlashAtAlias } from "@/apps/workspace/hooks/useSlashAtAlias";
import { useProjectAudioTracks } from "@/lib/story/useProjectAudioTracks";
import { useProjectAppTags } from "@/lib/story/useProjectAppTags";
import { useProjectSurfaces } from "@/lib/story/useProjectSurfaces";
import { useProjectInputActions } from "@/lib/story/useProjectInputActions";
import { useAssetLibraryRevision } from "@/lib/workspace/hooks/useAssetLibraryRevision";
import { syncEditorTabTitle } from "@/lib/workspace/services/ui/editorTabTitle";
import { ACTION_TRIGGER, ALT_ACTION_TRIGGER, foldInputMethodTrigger, isActionCommandLine, toCanonicalCommandLine, toDisplayedCommandLine } from "./commandTrigger";
import { expandCommandAbbreviation } from "./storyCommandSpelling";
import { useStoryCommandAbbreviations } from "./useStoryCommandAbbreviations";
import { projectStoryCommandLine } from "./storyCommandLine";
import { noStoryRowCharacters } from "@/lib/story/storyRowProjection";
import { actionReturnsToParagraph, dialogueActionCharacter } from "./storyCharacterActions";

const STORY_EDITOR_HISTORY_LIMIT = 100;
/** Rows the selection jumps by on PageUp / PageDown. */
const STORY_EDITOR_PAGE_ROWS = 10;
const DRAG_SELECT_AUTO_SCROLL_EDGE_PX = 64;
const DRAG_SELECT_AUTO_SCROLL_MAX_SPEED = 18;
/**
 * When the words in an open row are copied into the document: after this long without a keystroke.
 *
 * Short enough that it lands in the pause between two phrases, which is where the author is not
 * looking at the caret - a document write fans out to the tab and re-lists the scene's rows, and
 * measured on a 400-row scene that is tens of milliseconds. Long enough that it does not fire
 * between the letters of a word.
 */
const STORY_TEXT_SETTLE_QUIET_MS = 400;
/**
 * ...and after this long regardless, measured from the first keystroke of the run.
 *
 * A pure quiet period is pushed out by every character, so an author typing steadily for a minute
 * would have written nothing - the defect `DebouncedSaver` was given a ceiling to fix, and this
 * scheduler has the same two halves for the same reason. This one bounds how old the words in the
 * field can be; the quiet period above is what makes that almost never the binding constraint.
 */
const STORY_TEXT_SETTLE_MAX_MS = 2_000;

type StorySceneHistoryState = {
    scene: StoryScene;
    activeBlockId: StoryBlockId | null;
    selectedBlockIds: StoryBlockId[];
    collapsedBlockIds: StoryBlockId[];
};

function cloneScene(scene: StoryScene): StoryScene {
    return JSON.parse(JSON.stringify(scene)) as StoryScene;
}

export function useStorySceneEditorController(tabId: string, payload: StorySceneEditorTabPayload | undefined) {
    const { context, isInitialized } = useWorkspace();
    const storyService = useMemo(() => (context && isInitialized ? context.services.get<StoryService>(Services.Story) : null), [context, isInitialized]);
    const uiService = useMemo(() => (context && isInitialized ? context.services.get<UIService>(Services.UI) : null), [context, isInitialized]);
    const uuidService = useMemo(() => (context && isInitialized ? context.services.get<UuidService>(Services.Uuid) : null), [context, isInitialized]);
    const characterService = useMemo(() => (context && isInitialized ? context.services.get<CharacterService>(Services.Character) : null), [context, isInitialized]);
    const assetsService = useMemo(() => (context && isInitialized ? context.services.get<AssetsService>(Services.Assets) : null), [context, isInitialized]);
    // Only for the ids: a row may name a set, and without this list every such row reads as one
    // pointing at something the project no longer has.
    const assetSetService = useMemo(() => (context && isInitialized ? context.services.get<AssetSetService>(Services.AssetSets) : null), [context, isInitialized]);
    // Per-project persistent store for the editor's view state (focus/selection/scroll). Available on
    // the first render - the workspace only mounts editors once services (incl. this one) are ready.
    const panelStateService = useMemo(() => (context && isInitialized ? context.services.get<PanelStateService>(Services.PanelState) : null), [context, isInitialized]);
    /** Reads the bytes of a file a pasted asset manifest granted this window access to. */
    const fileSystemService = useMemo(() => (context && isInitialized ? context.services.get<FileSystemService>(Services.FileSystem) : null), [context, isInitialized]);
    /** Holds the translations a copy carries with its rows, and takes them back on a paste. */
    const localizationService = useMemo(() => (context && isInitialized ? context.services.get<LocalizationService>(Services.Localization) : null), [context, isInitialized]);
    /** Holds the recordings, so a line that is duplicated or pasted elsewhere keeps its take. */
    const voiceService = useMemo(() => (context && isInitialized ? context.services.get<VoiceService>(Services.Voice) : null), [context, isInitialized]);
    /**
     * This window's own project, as the clipboard describes it.
     *
     * The path is the identity a pasted payload is compared against - rows carrying another
     * project's UUIDs are treated differently from rows coming home - and the name and identifier
     * travel with a copy so the window it lands in can say where its rows came from.
     */
    const projectPath = useMemo(() => (context ? context.project.getConfig().projectPath : ""), [context]);
    const projectIdentity = useMemo(() => {
        if (!context || !isInitialized) {
            return { name: "", identifier: "" };
        }
        try {
            const config = context.services.get<ProjectService>(Services.Project).getProjectConfig();
            return { name: config.name ?? "", identifier: config.identifier ?? "" };
        } catch {
            // Only the display half of a copy. A scene that cannot be edited because the manifest
            // has not loaded would be a far worse trade than a clipboard payload with no name on it.
            return { name: "", identifier: "" };
        }
    }, [context, isInitialized]);
    /** Owner of the persistent-variable declarations the story's `persistent` scope points at. */
    const blueprintService = useMemo(() => (context && isInitialized ? context.services.get<LocalBlueprintService>(Services.LocalBlueprint) : null), [context, isInitialized]);
    /**
     * Where this editor says it is holding words the story document has not been told about, so a
     * window close or a Dev Mode launch writes the line that is still in the field. See
     * `settleOpenEditors`.
     */
    const saveStatusService = useMemo(() => (context && isInitialized ? context.services.get<SaveStatusService>(Services.SaveStatus) : null), [context, isInitialized]);
    /** What a puppet character's model says it contains - the source of every motion / expression / skin the editor offers. */
    const puppetDescriptionService = useMemo(() => (context && isInitialized ? context.services.get<PuppetDescriptionService>(Services.PuppetDescription) : null), [context, isInitialized]);
    // When on, a leading "@" in an insert slot is rewritten to "/" so it opens the action creator -
    // the escape hatch for a Simplified-Chinese IME, which types "、" for the "/" key. Defaults on for
    // a Simplified-Chinese device; the user can override it in Settings (Editor).
    const slashAtAlias = useSlashAtAlias();
    /**
     * The author's command abbreviations. The line replaces one as soon as its word is finished; these
     * are for the lines that land before that happens (`/c` and straight to Enter), so that no row and
     * no invalid row's source ever holds a word only this author's list can read.
     */
    const { live: commandAbbreviations } = useStoryCommandAbbreviations();
    const settleAbbreviation = useCallback(
        (line: string) => expandCommandAbbreviation(line, line.length, slashAtAlias, commandAbbreviations, true)?.value ?? line,
        [commandAbbreviations, slashAtAlias],
    );
    /**
     * Whether this scene's own document may not be written. Read here as well as in the tab because
     * two of the controller's entry points are simultaneously the way to READ a row and the way to
     * start editing it, and only the controller can tell those branches apart - see the two uses
     * below.
     *
     * Scoped to the story this tab is on, so a live session - the one freeze that leaves a single
     * document writable - leaves the rows of that document editable instead of greying out the very
     * thing the session exists to work on. Every other kind of freeze covers it as before.
     */
    const frozen = useFreezeGuard(storyDocumentFreezeScope(payload?.storyId)).frozen;
    /**
     * The same question with no scope: true whenever ANY freeze is armed.
     *
     * Kept apart from `frozen` because a handful of paths below write more than this story document
     * - turning a typed speaker into a cast member, and a paste, which can do the same as well as
     * carrying translations and importing assets - and those files are exactly what a partial freeze
     * still refuses. Letting them run on the scoped answer would offer an edit that half lands: the
     * rows arrive, and the character they name never does.
     */
    const frozenBeyondThisStory = useFreezeGuard().frozen;

    const storyId = payload?.storyId;
    const sceneId = payload?.sceneId;
    const rootRef = useRef<HTMLDivElement | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const insertInputRef = useRef<HTMLTextAreaElement | null>(null);
    const textInputRef = useRef<RichTextInputHandle | null>(null);
    const dragSelectionStartRef = useRef<StoryBlockId | null>(null);
    // Set while a press that landed on a row's text is still undecided: the browser is painting a
    // native text selection, and the mouseup (or the drag leaving this row) settles what it meant.
    const textSelectRef = useRef<{ blockId: StoryBlockId; textEl: HTMLElement } | null>(null);
    const dragSelectPointerRef = useRef<{ x: number; y: number } | null>(null);
    /**
     * Where a row press landed, held only for as long as the gesture might still be a click.
     *
     * A press is not a drag, and the difference is what the edge auto-scroll below turns on. Armed on
     * the way down and dropped by the first move past the deadzone: while it is set, the gesture has
     * not moved and nothing may scroll on its behalf.
     */
    const dragSelectOriginRef = useRef<{ x: number; y: number } | null>(null);
    const dragSelectAutoScrollRef = useRef<number | null>(null);
    /**
     * The rows a drag in progress is carrying, settled at pick-up rather than at drop: a drag can be
     * cancelled by anything the selection would have moved on with (Escape, a scroll, the pointer
     * leaving), so the drop has to move what the author picked up, not what is selected by then.
     */
    const dragGroupRef = useRef<StoryBlockId[]>([]);
    /**
     * The x the caret is trying to hold while walking rows vertically. Seeded from the caret as it
     * leaves the first row and kept until something states a new column - a horizontal arrow, a
     * click, an edit - so ArrowDown-then-ArrowUp returns the author to where they started rather
     * than to a line edge. A ref, not state: reading it must never re-render the list mid-keypress.
     */
    const goalColumnRef = useRef<number | null>(null);
    /**
     * A vertical caret walk that stepped onto a row with no text (an action row), so it had to leave
     * the edit. Remembered against that row: the next plain Up/Down off it, onto a row that has text,
     * goes straight back into editing at the same column, instead of leaving the author selecting
     * rows until they think to press Enter. Anything that moves the cursor some other way, or opens
     * anything, makes it stale (`blockId` no longer the active row, or the mode no longer idle).
     */
    const caretWalkRef = useRef<{ blockId: StoryBlockId; goalX: number | null } | null>(null);
    // Anchor row for keyboard range-selection (Shift+Arrow grows the selection from here).
    const selectionAnchorRef = useRef<StoryBlockId | null>(null);
    const plainPasteRequestedRef = useRef(false);
    /**
     * True between discarding an insert slot and the state update landing. Escape's last rung moves
     * focus, which blurs the slot in the same tick - and blur commits prose. Without this the ladder's
     * "leaving an uncommitted slot creates nothing" would be false for every line that reached it.
     */
    const slotDiscardedRef = useRef(false);
    const [document, setDocument] = useState<StoryDocument | null>(null);
    const [loading, setLoading] = useState(false);
    // Seed the focused row + selection from the persisted view state so switching tabs/pages (which
    // fully unmounts the editor) - and restarting Studio - keeps the author's place. An explicit
    // `payload.activeBlockId` (e.g. deep-link navigation to a block) wins over the remembered focus.
    const [activeBlockId, setActiveBlockId] = useState<StoryBlockId | null>(() => {
        if (payload?.activeBlockId) {
            return payload.activeBlockId;
        }
        return (panelStateService && sceneId ? getStoryEditorViewState(panelStateService, sceneId)?.activeBlockId : null) ?? null;
    });
    const [selectedBlockIds, setSelectedBlockIds] = useState<Set<StoryBlockId>>(() => {
        if (payload?.activeBlockId) {
            return new Set([payload.activeBlockId]);
        }
        const saved = panelStateService && sceneId ? getStoryEditorViewState(panelStateService, sceneId)?.selectedBlockIds : undefined;
        return new Set(saved ?? []);
    });
    const [collapsedBlockIds, setCollapsedBlockIds] = useState<Set<StoryBlockId>>(() => new Set());
    /** Counts explicit select gestures — see {@link selectRow}. Read by the tab to re-claim the right rail. */
    const [selectionRevision, setSelectionRevision] = useState(0);

    /**
     * The channel that moves the page, and the reason it is a channel rather than a piece of state.
     *
     * A reveal has to reach the tab *after* the commit that caused it, which is what an effect gives
     * you — but publishing it as state would mean a second render pass for every arrow key and every
     * Enter, on the one surface where render passes are the whole cost of typing (see
     * `storyRowIdentity`). Listeners are called directly instead: the request is delivered from the
     * effect below, so the DOM is already the new one, and nothing re-renders to deliver it.
     */
    const revealListenersRef = useRef(new Set<(request: StoryRowRevealRequest) => void>());
    const revealTokenRef = useRef(0);
    /**
     * The intent attached to the active-row change now in flight, waiting for that change to land.
     *
     * A gesture knows what it means at the moment it fires, and that is before the state it sets has
     * been committed — so it leaves the answer here and the effect below posts it once the row it
     * describes is actually the active one. Unset means the change said nothing, which is read as
     * {@link revealWith}'s gentlest answer rather than as no answer at all.
     */
    const pendingRevealRef = useRef<{ target: StoryRevealTarget; intent: StoryRevealIntent } | null>(null);
    const lastRevealedActiveRef = useRef<StoryBlockId | null | undefined>(undefined);
    // The committed active row, for gestures that have to know whether they are about to change it.
    const activeBlockIdRef = useRef<StoryBlockId | null>(activeBlockId);
    activeBlockIdRef.current = activeBlockId;

    /**
     * Post a reveal now. Only for requests that ride no active-row change of their own — a filter that
     * redrew the page under a cursor that never moved, a slot opened past the last row. Everything
     * else goes through {@link revealWith}, which waits for the cursor to arrive first.
     */
    const revealRow = useCallback((target: StoryRevealTarget, intent: StoryRevealIntent) => {
        revealTokenRef.current += 1;
        const request: StoryRowRevealRequest = { target, intent, token: revealTokenRef.current };
        for (const listener of revealListenersRef.current) {
            listener(request);
        }
    }, []);

    /**
     * Say what the page should do about the active-row change this gesture is making.
     *
     * `nextActiveId` is the row the gesture is about to focus, and it is asked for rather than
     * inferred for one reason: when the cursor is already on that row there is no change coming, so
     * there is nothing for the effect below to hang the request on and it has to go out now. Getting
     * that wrong is not a missed scroll, it is a *stored* one — the intent would sit here until some
     * later, unrelated keystroke moved the cursor and spent it.
     */
    const revealWith = useCallback((nextActiveId: StoryBlockId | null, target: StoryRevealTarget, intent: StoryRevealIntent) => {
        if (nextActiveId === activeBlockIdRef.current) {
            pendingRevealRef.current = null;
            revealRow(target, intent);
            return;
        }
        pendingRevealRef.current = { target, intent };
    }, [revealRow]);

    const subscribeRowReveal = useCallback((listener: (request: StoryRowRevealRequest) => void) => {
        const listeners = revealListenersRef.current;
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, []);

    /**
     * The one place an active-row change becomes a request to move the page.
     *
     * Unannotated changes are a step — the smallest move that keeps the cursor reachable. That is the
     * safety net (under a windowed list a selection walked off screen is a row Enter would open with
     * no element behind it) and it is deliberately the *gentlest* answer, so a path nobody annotated
     * degrades to a nudge rather than to the old "throw it at the middle of the screen".
     *
     * The first observation is the tab opening, not a move: the author's saved viewport is restored by
     * the tab and outranks whichever row happened to be selected when they left.
     */
    useEffect(() => {
        const pending = pendingRevealRef.current;
        pendingRevealRef.current = null;
        const previous = lastRevealedActiveRef.current;
        lastRevealedActiveRef.current = activeBlockId;
        if (previous === undefined || previous === activeBlockId) {
            return;
        }
        const target = pending?.target ?? (activeBlockId ? { kind: "row", blockId: activeBlockId } as const : null);
        if (!target) {
            // The cursor left the rows without landing anywhere (the last row deleted, the selection
            // cleared). Nothing to show, and the page stays where the author left it.
            return;
        }
        revealRow(target, pending?.intent ?? "step");
    }, [activeBlockId, revealRow]);
    // View preferences. PanelStateService loads from disk before the editor renders, so the
    // synchronous reads below see the persisted values; the setters write them back. Density is
    // editor-wide; the row filter belongs to this scene (see `StoryEditorViewState.rowFilter`).
    const [rowFilter, setRowFilterState] = useState<StoryRowFilter>(() => {
        const stored = panelStateService && sceneId ? getStoryEditorSceneRowFilter(panelStateService, sceneId) : null;
        return stored ? { facets: new Set(stored.facets), speakers: new Set(stored.speakers) } : EMPTY_STORY_ROW_FILTER;
    });
    const [density, setDensityState] = useState<StoryEditorDensity>(() => (panelStateService ? getStoryEditorViewPrefs(panelStateService).density : "compact"));
    const setRowFilter = useCallback((value: StoryRowFilter) => {
        setRowFilterState(value);
        if (panelStateService && sceneId) {
            patchStoryEditorViewState(panelStateService, sceneId, { rowFilter: { facets: [...value.facets], speakers: [...value.speakers] } });
        }
    }, [panelStateService, sceneId]);
    const setDensity = useCallback((value: StoryEditorDensity) => {
        setDensityState(value);
        if (panelStateService) {
            patchStoryEditorViewPrefs(panelStateService, { density: value });
        }
    }, [panelStateService]);
    const [editorMode, setEditorMode] = useState<EditorMode>({ kind: "idle" });
    // Opening anything (an inspector, a slot, a line) ends a caret walk; see `caretWalkRef`.
    useEffect(() => {
        if (editorMode.kind !== "idle") {
            caretWalkRef.current = null;
        }
    }, [editorMode.kind]);
    /**
     * The line being typed into the open insert slot.
     *
     * A ref, not state: the slot owns the text (it is the only thing that renders it), and this is the
     * controller's window onto it for the commit/resolve paths. It used to live in `editorMode`, which
     * made a keystroke a state change on the whole editor — every row re-rendered to show one character
     * landing in one field, so typing cost time proportional to the length of the scene.
     *
     * The draft is seeded wherever a slot opens and read wherever a line commits, and by the slot itself
     * when it mounts again for the same open slot (its row windowed out by a hidden tab or a scroll), so
     * the field shows what Enter would commit. It is meaningless outside `kind: "insert"`.
     */
    const insertDraftRef = useRef("");
    /**
     * The words being typed into the open ROW, for exactly the same reason as {@link insertDraftRef}
     * above — and it arrived late enough that the two typing surfaces disagreed about the cost of a
     * keystroke.
     *
     * The slot learned this in `handleInsertValueChange`, which goes out of its way to return the SAME
     * mode object so React bails out. The row did the opposite: every character published
     * `{ ...mode, value, rich }`, a new object, so every keystroke re-rendered the controller, the tab
     * and the whole visible window of rows — measured at 16.5ms of scripting per character on a
     * 400-row scene, of which ~7ms was building row elements that were then thrown away by `memo`.
     *
     * Nothing renders this. The field is a `contentEditable` that owns its own DOM, and every commit
     * path already prefers `textInputRef.current.getRuns()` — the live editor — over the draft. So the
     * draft's whole job is to be the fallback for the paths that run when the editor is already gone,
     * plus the "was this line empty before this keystroke" question `startCharacterActionSlot` asks.
     * That is a ref's job, not state's.
     *
     * Kept in step with `editorMode` below, so it can never describe a row that is no longer open.
     */
    const textDraftRef = useRef<{ blockId: StoryBlockId; value: string; rich?: StoryRichRun[] } | null>(null);
    /**
     * The open row's words as they stood when the running input-method composition began, or null
     * while none is running. A trigger key under a Japanese input method is a conversion ("/" composes
     * "・"), and `startCharacterActionSlot` judges it once confirmed, against the line before it.
     */
    const rowCompositionBaseRef = useRef<{ blockId: StoryBlockId; value: string } | null>(null);
    /**
     * The row whose author backed out of the slot an input method's "・" opened - they meant the
     * character. Until that row closes, a "・" typed on it stays text.
     */
    const inputMethodTriggerDeclinedRef = useRef<StoryBlockId | null>(null);
    /**
     * The empty row the editor opened on the author's behalf - Enter's continuation, or the line a
     * scoped action hands the caret back to - for as long as the caret is still in it. Leaving it
     * without a word in it takes it away again (see `commitTextEdit`): it was the editor's offer, and
     * an untaken one should not stay in the scene as a blank line of dialogue the build skips.
     */
    const freshContinuationRef = useRef<StoryBlockId | null>(null);
    /**
     * The pending "move the open row's words into the document" timers, and the settle they run.
     *
     * The draft above made a keystroke cost nothing, and left the words with nowhere to go until
     * the field closed: everything else in this editor is on disk within a second of being typed,
     * and the line being typed was on disk only if the author happened to click away. Closing the
     * tab or the window threw it away with no sign that anything had been dropped.
     *
     * So the draft is not the last word on the row any more, only the fastest one. It is copied
     * into the document a moment after the typing stops (see `armTextSettle`), and the auto-save takes
     * it from there - which is the whole point: after a settle there is nothing special about this
     * row, and the "unsaved changes" readout in the status bar is telling the truth about it.
     *
     * The settle itself is rebuilt every render (it reads the scene), so the timer calls it through
     * a ref rather than closing over the one that existed when the timer was armed.
     */
    const settleQuietTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const settleCeilingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const settleTextDraftRef = useRef<() => void>(() => {});
    /**
     * Whether the open row has already left its undo step.
     *
     * An edit session is one Ctrl+Z whether it settles nine times or none, so the checkpoint goes in
     * front of the FIRST write the session makes and nothing after it records another. Cleared
     * wherever the draft is re-seeded below, because that is precisely where one session ends and
     * the next begins.
     */
    const textHistoryRecordedRef = useRef(false);
    const cancelTextSettle = useCallback(() => {
        if (settleQuietTimerRef.current !== null) {
            clearTimeout(settleQuietTimerRef.current);
            settleQuietTimerRef.current = null;
        }
        if (settleCeilingTimerRef.current !== null) {
            clearTimeout(settleCeilingTimerRef.current);
            settleCeilingTimerRef.current = null;
        }
    }, []);
    /**
     * Note a keystroke: settle when the typing stops, or when the ceiling runs out, whichever comes
     * first. The quiet period is re-armed by every character; the ceiling is not, so it measures
     * from the first keystroke of the run rather than the last.
     */
    const armTextSettle = useCallback(() => {
        const fire = () => {
            cancelTextSettle();
            settleTextDraftRef.current();
        };
        if (settleQuietTimerRef.current !== null) {
            clearTimeout(settleQuietTimerRef.current);
        }
        settleQuietTimerRef.current = setTimeout(fire, STORY_TEXT_SETTLE_QUIET_MS);
        if (settleCeilingTimerRef.current === null) {
            settleCeilingTimerRef.current = setTimeout(fire, STORY_TEXT_SETTLE_MAX_MS);
        }
    }, [cancelTextSettle]);
    /**
     * The keyboard cursor is on the "add a row" line that sits just past the last row, reached by
     * arrowing Down off the bottom. It is a position with no row behind it (activeBlockId is null
     * while it holds focus), so Enter there opens a fresh insert slot — the same as clicking it.
     */
    const [addRowFocused, setAddRowFocused] = useState(false);
    const [dragSelectActive, setDragSelectActive] = useState(false);
    const [characterRevision, setCharacterRevision] = useState(0);
    /**
     * Bumped when the blueprint document changes, because that is where persistent (game-level)
     * variables are declared - a `/persis` line, or one declared over in the blueprint editor, has to
     * show up in this editor's candidates without a reload.
     */
    const [blueprintRevision, setBlueprintRevision] = useState(0);
    /**
     * Bumped when a puppet model has described itself. The lookup mounts the author's own runtime, so
     * it cannot be awaited on a render path - the editor draws with whatever answers are already in,
     * and this brings it back when one more lands.
     */
    const [puppetRevision, setPuppetRevision] = useState(0);
    /** The project's audio tracks, so `/bgm theme track=Ambience` completes and resolves by name. */
    const audioTracks = useProjectAudioTracks();
    const appTags = useProjectAppTags();
    // Live, so a page renamed in the interface editor is what `/quit` completes to without a
    // reload - the same bargain the variants above take.
    const surfaces = useProjectSurfaces();
    const inputActions = useProjectInputActions();
    /**
     * Bumped when a file or an asset set is renamed, imported or deleted.
     *
     * The command context below reads the library through the service, and the library mutates its
     * records in place - so without this the tables a row is spelled from are the ones that existed
     * when the tab opened. The visible failure was a rename that only appeared when the row was
     * hovered: the hover re-rendered the row, and the row's name lookup is live even though the
     * table behind the candidate menu was not.
     */
    const assetLibraryRevision = useAssetLibraryRevision();

    /**
     * Re-seed the row draft whenever the open row changes, so it always describes the row that is
     * actually open — including the eight or so places that open one by writing `editorMode` directly.
     *
     * `useLayoutEffect`, not `useEffect`: a mode change and the keystroke that follows it can land in
     * the same task (Enter opens the continuation row and the author is already typing into it), and a
     * passive effect would run after the first character had already written the draft, wiping it back
     * to the row's stored text.
     */
    useLayoutEffect(() => {
        textDraftRef.current = editorMode.kind === "text"
            ? { blockId: editorMode.blockId, value: editorMode.value, rich: editorMode.rich }
            : null;
        rowCompositionBaseRef.current = null;
        // Outlives the slot it was declined in, because that slot hands the author straight back to
        // this same row; it ends with the row.
        if (editorMode.kind !== "text" || editorMode.blockId !== inputMethodTriggerDeclinedRef.current) {
            inputMethodTriggerDeclinedRef.current = null;
        }
        // A slot opened in place of it (its `@` or `#`) hands it straight back on Escape, still offered.
        const stillOffered = editorMode.kind === "text"
            ? editorMode.blockId === freshContinuationRef.current
            : editorMode.kind === "insert" && editorMode.slot.replaceBlockId === freshContinuationRef.current;
        if (!stillOffered) {
            freshContinuationRef.current = null;
        }
        // A settle armed for the row that just closed would run against a draft that is no longer
        // its own, and the undo receipt belongs to one edit session rather than to the editor.
        cancelTextSettle();
        textHistoryRecordedRef.current = false;
        // `caret` moves without the words changing, and re-seeding on it would undo a draft mid-edit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editorMode.kind, editorMode.kind === "text" ? editorMode.blockId : null]);

    /**
     * The words currently in the open row, or null when this is not that row.
     *
     * Every caller that has the live editor to hand should prefer `textInputRef.current.getRuns()` —
     * a popover edit can be in the DOM before it reaches the draft. This is the answer for the paths
     * that run when the field has already gone away.
     */
    const readTextDraft = useCallback((blockId: StoryBlockId) => {
        const draft = textDraftRef.current;
        return draft && draft.blockId === blockId ? draft : null;
    }, []);

    /**
     * A character landed in the open row. Deliberately not a state write — see {@link textDraftRef}.
     */
    const updateTextDraft = useCallback((blockId: StoryBlockId, value: string, rich: StoryRichRun[]) => {
        const draft = textDraftRef.current;
        if (!draft || draft.blockId !== blockId) {
            return;
        }
        draft.value = value;
        draft.rich = rich;
        // The one thing a keystroke does beyond writing this ref: start the clock that moves the
        // words into the document, if it is not already running. See `armTextSettle`.
        armTextSettle();
    }, [armTextSettle]);

    /**
     * A freeze that lands while a row is open for editing closes the editor, discarding the draft.
     *
     * The author freezes the workspace by an act of their own (browsing a version), so this is a real
     * path rather than a corner: without it the caret stays in the `contenteditable` and keeps taking
     * keystrokes that nothing will keep. It sets `idle` directly instead of calling `commitTextEdit`,
     * because committing is precisely what must not happen - the write boundary would refuse the save,
     * but the in-memory scene would still carry the edit until the thaw's re-read threw it away.
     * `slotDiscardedRef` marks an open insert slot as abandoned so its own teardown does not commit it.
     */
    useEffect(() => {
        if (!frozen) {
            return;
        }
        slotDiscardedRef.current = true;
        insertDraftRef.current = "";
        // Same argument for the open row's settle: it is a write, and a write is exactly what a
        // freeze exists to stop. Left armed it would fire a moment after the editor closed and put
        // the discarded keystrokes into the in-memory scene, which the thaw's re-read would then
        // throw away - a change with a window in which it was visible and never a way to keep it.
        cancelTextSettle();
        // A `Ctrl+Shift+V` pressed just before the freeze landed has no paste left to be consumed by,
        // so the flag would sit here and turn the first paste after the thaw plain. Belt to the
        // tab's braces (its `onKeyDown` is freeze-wrapped, so no new flag can be set while frozen).
        plainPasteRequestedRef.current = false;
        setEditorMode(current => (current.kind === "text" || current.kind === "insert" ? { kind: "idle" } : current));
    }, [cancelTextSettle, frozen]);

    /**
     * The same answer, readable from inside an `await`.
     *
     * A callback that closed over the flag would report whatever was true when it was created, and
     * the one place that asks is on the far side of a modal confirm - precisely the window in which
     * the author can freeze the workspace. See the bulk paste in `useStorySceneClipboardHandlers`.
     *
     * Tracks the UNSCOPED answer, because the clipboard is what asks: a paste is the one gesture
     * here that reaches past the story document into characters, translations, voice takes and
     * imported assets, and every one of those is refused by a freeze this scene is otherwise exempt
     * from. The scoped answer here would let a paste report success having written half of itself.
     */
    const frozenRef = useRef(frozenBeyondThisStory);
    useEffect(() => {
        frozenRef.current = frozenBeyondThisStory;
    }, [frozenBeyondThisStory]);
    const isFrozenNow = useCallback(() => frozenRef.current, []);

    // Persist the focused row + selection so they survive the tab unmounting when the author switches
    // away and a Studio restart (paired with the seed above and the scroll persistence in the tab).
    useEffect(() => {
        if (!sceneId || !panelStateService) {
            return;
        }
        patchStoryEditorViewState(panelStateService, sceneId, { activeBlockId, selectedBlockIds: [...selectedBlockIds] });
    }, [panelStateService, sceneId, activeBlockId, selectedBlockIds]);

    // The add-row line has no row behind it: any real active row must clear its focus, or a row and
    // the add-row line would both read as focused. Runs after the render that set activeBlockId, so
    // focusAddRow (which sets activeBlockId to null) is left alone.
    useEffect(() => {
        if (activeBlockId !== null) {
            setAddRowFocused(false);
        }
    }, [activeBlockId]);

    useEffect(() => {
        if (!storyService || !storyId) {
            setDocument(null);
            return;
        }
        let cancelled = false;
        setLoading(true);
        storyService.loadStory(storyId)
            .then(nextDocument => {
                if (!cancelled) setDocument({ ...nextDocument });
            })
            .catch(() => {
                if (!cancelled) setDocument(null);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [storyId, storyService]);

    useEffect(() => {
        if (!storyService || !storyId) {
            return;
        }
        return storyService.onDocumentChanged(event => {
            if (event.storyId === storyId) {
                setDocument({ ...event.document });
            }
        });
    }, [storyId, storyService]);

    useEffect(() => {
        if (!characterService) {
            return;
        }
        return characterService.subscribe(() => {
            setCharacterRevision(revision => revision + 1);
        });
    }, [characterService]);

    useEffect(() => {
        if (!blueprintService) {
            return;
        }
        return blueprintService.onBlueprintHistoryChanged(() => {
            setBlueprintRevision(revision => revision + 1);
        });
    }, [blueprintService]);

    useEffect(() => {
        if (!puppetDescriptionService) {
            return;
        }
        return puppetDescriptionService.onDescriptionChanged(() => {
            setPuppetRevision(revision => revision + 1);
        });
    }, [puppetDescriptionService]);

    const scene = useMemo(() => (document && sceneId ? document.scenes[sceneId] ?? null : null), [document, sceneId]);
    /**
     * Temp speakers alive anywhere in this story, offered back as candidates. Derived from the
     * document rather than stored, so one goes away exactly when its last line does - and so a name
     * used earlier in the story is findable later without anyone maintaining a registry.
     */
    const tempSpeakersProjection = useMemo(() => (document ? collectTempSpeakers(document) : []), [document]);
    // Rebuilt per document change, changed far more rarely than that - and a prop on every row.
    const tempSpeakers = useContentStable(tempSpeakersProjection);
    const characters = useMemo(() => characterService?.listCharacter() ?? [], [characterRevision, characterService]);
    /**
     * The cast as a membership test, which is what tells a working `characterId` from one that names
     * nothing in this project - the state rows carried in from another project arrive in.
     */
    const knownCharacterIds = useMemo(
        () => new Set(characters.map(character => character.profile.getId())),
        [characters],
    );

    /**
     * The puppet characters, and whichever of their models have already described themselves.
     *
     * Live2D and Spine characters included: all three runtime-drawn kinds are puppets here, which is
     * why this goes through `listPuppetCharacterIds` rather than comparing the kind to `"puppet"`.
     *
     * Every puppet character in the project, not only the ones this scene mentions: the command line
     * offers a list the moment the author names a character, which is before any row exists to scan
     * for. The cost is bounded - the service dedupes concurrent lookups, remembers the answer for the
     * session and caches it under `editor/cache/`, so a model is mounted once per change to the model
     * or its runtime rather than once per scene opened.
     */
    const puppetCharacters = useMemo(
        () => listPuppetCharacterIds(characters),
        [characters],
    );

    useEffect(() => {
        if (!puppetDescriptionService) {
            return;
        }
        for (const characterId of puppetCharacters) {
            // Fire and forget: it never throws (an unavailable description is a normal return value),
            // and `onDescriptionChanged` above is what brings an answer back into the render.
            void puppetDescriptionService.describeCharacter(characterId);
        }
    }, [puppetCharacters, puppetDescriptionService]);

    const puppetByCharacterId = useMemo(() => {
        const vocabularies: Record<string, StoryPuppetVocabulary> = {};
        for (const characterId of puppetCharacters) {
            const description = puppetDescriptionService?.peekCharacter(characterId);
            if (description) {
                vocabularies[characterId] = {
                    motions: description.motions,
                    ...(description.motionLabels ? { motionLabels: description.motionLabels } : {}),
                    expressions: description.expressions,
                    skins: description.skins,
                    params: description.params,
                };
            }
        }
        return vocabularies;
    }, [puppetCharacters, puppetDescriptionService, puppetRevision]);

    /** What a name typed on the command line may refer to. Rebuilt as the project changes under it. */
    const commandContext = useMemo(
        () => buildStoryCommandContext({
            assets: assetsService?.getAssets(),
            assetFolders: commandAssetFolders(assetsService),
            assetSets: assetSetService?.listSets() ?? [],
            characters,
            document,
            sceneId,
            scene,
            // Both project scopes come off the same registry and refresh on the same revision. Saved is
            // not optional trimming: after the declaration migration a saved variable exists ONLY as a
            // registry entry, so leaving it out makes `/set` report every one of them as unknown.
            savedVariables: blueprintService?.listSavedVariables() ?? [],
            persistentVariables: blueprintService?.listPersistentVariables() ?? [],
            // For the `mode:"value"` blueprints an expression may call by name. Rebuilt with the rest
            // of the context on `blueprintRevision`, so renaming one in the blueprint editor changes
            // what the command line resolves without a reload.
            blueprintDocument: blueprintService?.getBlueprintDocument() ?? null,
            puppetByCharacterId,
            audioTracks,
            appTags,
            surfaces,
            inputActions,
        }),
        [appTags, assetLibraryRevision, assetSetService, assetsService, audioTracks, blueprintService, blueprintRevision, characters, document, inputActions, puppetByCharacterId, sceneId, scene, surfaces],
    );
    /**
     * The same context, at the identity it had while it still names the same things.
     *
     * It is rebuilt on every document change because it is derived from the document, and it is a prop
     * on every row — so without this, writing a line of prose re-rendered the whole visible window to
     * hand each row a table that had not changed. See `storyRowIdentity`.
     */
    const stableCommandContext = useContentStable(commandContext);
    /** The context the open slot's line is read against; see {@link contextForRowLine}. */
    const rewrittenRow = editorMode.kind === "insert" && editorMode.slot.rewritesRow && editorMode.slot.replaceBlockId
        ? scene?.blocks[editorMode.slot.replaceBlockId]
        : undefined;
    const slotCommandContext = useMemo(() => contextForRowLine(stableCommandContext, rewrittenRow), [rewrittenRow, stableCommandContext]);
    /**
     * The document wrapper the ROWS get: the live one, held at one identity for as long as everything
     * a row reads out of it still says the same. The command context is that list — scene names,
     * variables, choice options, stage objects — so it doubles as the signature.
     */
    const documentForRows = useDocumentStableForRows(document, stableCommandContext);
    // Each dialogue speaker's accumulated appearance, so a dialogue row's avatar can follow the
    // most recent enter/expression. Keyed on the scene's content, not on collapse.
    const dialogueAppearances = useMemo(() => (scene ? buildDialogueAppearances(scene) : null), [document, scene]);
    /**
     * A displayable's name resolved to the character it addresses — the one lookup the speaker axis of
     * the filter needs, and the same one the rows themselves resolve through.
     */
    const characterIdByName = useCallback(
        (name: string) => characters.find(character => character.profile.getName() === name)?.profile.getId() ?? null,
        [characters],
    );
    /**
     * Switch back on whichever ticks are hiding this row — the filter's one concession to an act by
     * the author. Shared by navigation and by writing; see `revealRowInStoryRowFilter` for why.
     */
    const revealRowInFilter = useCallback((block: StoryBlock) => {
        const next = revealRowInStoryRowFilter(block, rowFilter, characterIdByName);
        if (next !== rowFilter) {
            setRowFilter(next);
        }
    }, [characterIdByName, rowFilter, setRowFilter]);
    /**
     * The page before the filter touches it: the scene minus whatever is folded away.
     *
     * Its own memo rather than a local inside `visibleRows`, because the filter menu counts THIS list
     * — what a tick would take away, including for the ticks already off — and re-walking the scene a
     * second time to answer that would put the two answers a frame apart on every keystroke.
     *
     * **`document` is the dependency that makes this list live**, and `scene` on its own is not: the
     * service edits blocks IN PLACE and re-emits the same `StoryScene` object, so `document.scenes[id]`
     * keeps its identity for the whole life of the tab — only the document wrapper is re-created
     * (`setDocument({ ...event.document })`). Keyed on `scene` alone this memo answers with the scene as
     * it was when the tab opened: a row the author writes never reaches the page, and the follow-on
     * insert slot anchors to a row that renders nowhere, so there is no caret to type the next line in.
     * Which is the editor refusing to write anything at all. (`dialogueAppearances` above lists
     * `document` for the same reason, and is where the rule was already written down.)
     *
     * The staging lens (M7) used to sit here, doing two things that outlived it once its bar timeline
     * was removed: it dropped the collapse flag for any container it was on — so the fold chevron on a
     * parallel block was silently dead for the rest of that project's life — and it replaced the
     * container's whole SUBTREE with one track per direct child, which quietly hid grandchildren.
     * Neither had any remaining visual effect to justify it.
     */
    const unfilteredRows = useMemo(() => (scene ? buildVisibleRows(scene, collapsedBlockIds) : []), [collapsedBlockIds, document, scene]);
    const rowFilterTallies = useMemo(
        () => tallyStoryRows(unfilteredRows.map(row => row.block), characterIdByName, [...rowFilter.speakers]),
        [characterIdByName, rowFilter.speakers, unfilteredRows],
    );
    const visibleRows = useMemo(() => {
        if (!scene) {
            return [];
        }
        // The row filter drops whole kinds of line but leaves each survivor's line number as-is —
        // filtering after buildVisibleRows (which assigns them) is what keeps the numbers un-renumbered.
        let rows = unfilteredRows;
        if (isStoryRowFilterActive(rowFilter)) {
            rows = rows.filter(row => storyRowPassesFilter(row.block, rowFilter, characterIdByName));
        }
        if (dialogueAppearances) {
            rows = rows.map(row => {
                const appearance = dialogueAppearances.get(row.block.id);
                return appearance ? { ...row, appearance } : row;
            });
        }
        // Grouping runs last, over the exact rows that will render; the branch lookahead runs
        // after it, over the same final list, so "the next row" means the next row on screen.
        return annotateNestingBranches(annotateDialogueGroups(rows, characters));
    }, [characterIdByName, characters, dialogueAppearances, rowFilter, scene, unfilteredRows]);
    const rowIndexById = useMemo(() => {
        const result = new Map<StoryBlockId, number>();
        visibleRows.forEach((row, index) => result.set(row.block.id, index));
        return result;
    }, [visibleRows]);
    // While the row filter is on, keep the selection and active row inside the visible set. Switching a
    // facet off (or editing under the filter) can leave selected rows hidden, and a Delete must never
    // act on a row the author cannot see — so drop any selected id that is no longer visible.
    // Off-filter editing is untouched; navigation that needs a hidden row reveals its facet first
    // (see revealBlock).
    useEffect(() => {
        if (!isStoryRowFilterActive(rowFilter)) {
            return;
        }
        setSelectedBlockIds(prev => {
            if (prev.size === 0) {
                return prev;
            }
            let changed = false;
            const next = new Set<StoryBlockId>();
            for (const id of prev) {
                if (rowIndexById.has(id)) {
                    next.add(id);
                } else {
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
        setActiveBlockId(prev => (prev && !rowIndexById.has(prev) ? null : prev));
    }, [rowFilter, rowIndexById]);
    const shouldRenderActiveInsertSlot = editorMode.kind === "insert" && editorMode.slot.afterBlockId !== null;
    const editorFocusKey = editorMode.kind === "insert"
        ? `insert:${editorMode.slot.focusToken}`
        : editorMode.kind === "text"
            ? `text:${editorMode.blockId}`
            : editorMode.kind;

    useEffect(() => {
        if (editorMode.kind === "insert") {
            window.requestAnimationFrame(() => insertInputRef.current?.focus());
        }
        if (editorMode.kind === "text") {
            window.requestAnimationFrame(() => {
                textInputRef.current?.focus();
            });
        }
    }, [editorFocusKey]);

    const extendDragSelectionAtPoint = useCallback((x: number, y: number) => {
        const startBlockId = dragSelectionStartRef.current;
        if (!startBlockId) {
            return;
        }
        const target = globalThis.document
            .elementFromPoint(x, y)
            ?.closest<HTMLElement>("[data-story-row-block-id]");
        const blockId = target?.dataset.storyRowBlockId;
        if (blockId && scene?.blocks[blockId]) {
            // The head of a drag is by definition the row under the pointer, and the drag has its own
            // auto-scroll for reaching past the edges. Nothing else may move the page while it runs.
            revealWith(blockId, { kind: "row", blockId }, "none");
            setSelectedBlockIds(selectRange(visibleRows, startBlockId, blockId));
            setActiveBlockId(blockId);
        }
    }, [revealWith, scene, visibleRows]);

    const stopDragSelection = useCallback(() => {
        if (dragSelectAutoScrollRef.current !== null) {
            window.cancelAnimationFrame(dragSelectAutoScrollRef.current);
            dragSelectAutoScrollRef.current = null;
        }
        dragSelectPointerRef.current = null;
        dragSelectOriginRef.current = null;
        setDragSelectActive(false);
        dragSelectionStartRef.current = null;
    }, []);

    /**
     * Let the rows paint a native text selection again. Written straight to the node rather than
     * through state so a drag never re-renders the list mid-gesture - and so this can be called from
     * the teardown paths (mouseup, pointercancel, window blur) that must not be able to leave the
     * editor stuck with unselectable text.
     *
     * Toggles a class rather than an inline `user-select`: the rows carry `.nl-selectable-text`, an
     * explicit value that an inherited one from this root cannot override - see the rule in
     * `styles.css`.
     */
    const setRowTextSelectable = useCallback((selectable: boolean) => {
        rootRef.current?.classList.toggle("nl-text-select-suspended", !selectable);
    }, []);

    /**
     * Mouse released without leaving the row: open the row for editing, VS Code style. The browser's
     * own selection at mouseup carries straight in as the caret - a plain click lands a collapsed caret
     * exactly where the pointer was (clicking past the text end lands it at the line end, since the
     * browser clamps to the nearest character), and a drag / double-click hands over the range it
     * selected. Selecting a row *without* editing is still available from the gutter, a modified click,
     * or Escape out of the edit.
     *
     * The whole gesture rests on the browser being *allowed* to select the row's text: the app resets
     * `user-select: none` onto everything, so the rows opt back in with `.nl-selectable-text` (see
     * `renderRowText`). Without that opt-in `getSelectionUnitRange` is always null and the row would
     * only ever open at its end - jsdom implements neither `user-select` nor native selection, so
     * nothing but driving the real app can catch a regression here.
     */
    /**
     * Re-open a row as an editable line, seeded with its source - or with `seed`, when the caller
     * brings its own text for the line. `""` is the Backspace demote's blank line, which is the same
     * slot standing in the same place, only empty (see {@link replaceRowWithBlankLine}).
     *
     * The slot lands *where the row is* (after its previous sibling, inside its parent) and carries
     * `replaceBlockId`, so committing swaps the row in place and Escape leaves it exactly as it was.
     * An invalid row is what the unseeded call is for: it is the one kind whose whole content is raw
     * text the author still needs to fix.
     *
     * `caret` is where the click landed, in characters from the start of the line - a blank row and a
     * draft row open from a single click like any other line of text, and a caret that ignored the
     * click point would be the one place in the editor where pointing at a word does not put the
     * caret in it. Omitted, the caret sits where focus leaves it (offset 0).
     *
     * Declared up here, above the gesture that needs it: the mouseup handler is registered in an
     * effect further down, and an effect's dependency list is read during render.
     *
     * `rewritesRow` marks a committed command row opened as its line (see `InsertSlot.rewritesRow`).
     */
    const startLineEdit = useCallback((block: StoryBlock, seed?: string, caret?: number, rewritesRow?: boolean) => {
        if (!scene) {
            return;
        }
        const siblings = block.parentId ? scene.blocks[block.parentId]?.childrenIds ?? [] : scene.rootBlockIds;
        const index = siblings.indexOf(block.id);
        slotDiscardedRef.current = false;
        insertDraftRef.current = seed ?? (block.kind === "invalid" ? block.payload.source : getTextSegment(block)?.value ?? "");
        setEditorMode({
            kind: "insert",
            slot: {
                afterBlockId: index > 0 ? siblings[index - 1] : null,
                focusToken: Date.now(),
                target: { parentId: block.parentId, beforeBlockId: block.id },
                replaceBlockId: block.id,
                ...(rewritesRow ? { rewritesRow: { line: insertDraftRef.current } } : {}),
            },
            initialValue: insertDraftRef.current,
            // Reopening a draft row lands with its completion menu open: the author is here
            // to fix the line, so the candidates it needs are what should greet them - not the suppressed
            // slot the old `chooserDismissed: true` left, which gave a returned-to line no menu at all.
        });
        setActiveBlockId(block.id);
        window.requestAnimationFrame(() => {
            const input = insertInputRef.current;
            if (!input) {
                return;
            }
            input.focus();
            if (caret === undefined) {
                return;
            }
            // Clamped, because the offset is measured over the whole rendered row: a draft row prints
            // the reason for its refusal beside the line, and a click on that lands past the text.
            const at = Math.max(0, Math.min(caret, input.value.length));
            input.setSelectionRange(at, at);
        });
    }, [scene]);

    /**
     * Land on a row with the caret in it, the way a text editor lands on the line you arrive at.
     *
     * The three rows that hold a LINE all take the caret: a text row opens its rich-text editor at
     * `caret`, and a blank row or a draft row opens the line editor. Anything else has no line to put a
     * caret in and is left selected, with the keyboard on the row list. Returns whether one opened.
     *
     * This is what every arrival shares - backspacing the line below away, arrowing out of the row
     * above, backing out of a slot - so a blank row behaves like the empty line it is at all of them,
     * instead of stopping the caret dead the way an action row does.
     */
    const openRowForEditing = useCallback((block: StoryBlock, caret: StoryCaretTarget = "end"): boolean => {
        if (isTextEditableBlock(block)) {
            const segment = getTextSegment(block);
            setEditorMode({ kind: "text", blockId: block.id, value: segment?.value ?? "", rich: segment?.rich, caret });
            return true;
        }
        if (block.kind !== "empty" && block.kind !== "invalid") {
            return false;
        }
        // The line editor is a plain field, so the two caret shapes that carry a column collapse to the
        // edge they arrived from: coming down lands at the start of the line, coming up at its end.
        const fromAbove = caret === "start" || (typeof caret === "object" && "line" in caret && caret.line === "first");
        startLineEdit(block, block.kind === "empty" ? "" : undefined, fromAbove ? 0 : Number.MAX_SAFE_INTEGER);
        return true;
    }, [startLineEdit]);

    const finishTextSelectGesture = useCallback((pending: { blockId: StoryBlockId; textEl: HTMLElement }) => {
        const block = scene?.blocks[pending.blockId];
        if (!block) {
            return;
        }
        // Frozen: the row stays selected (the mousedown already did that) and the native text selection
        // stays where the author dragged it, so the line is still readable and copyable - it just does
        // not become a caret. This gesture never goes through `StoryRowActions.startTextEdit`, so the
        // no-op there did not cover it; see `isRowTextEditable`.
        if (!isRowTextEditable(frozen)) {
            return;
        }
        const range = getSelectionUnitRange(pending.textEl);
        // The two rows whose content is a LINE rather than a payload open the same way a line of prose
        // does - one click, caret where the pointer was - but into the line editor rather than into the
        // rich-text one, because what they hold is a line to be written, not text to be marked up. A
        // blank row opens empty whatever else it might carry; a draft row opens on its own source.
        if (block.kind === "empty" || block.kind === "invalid") {
            startLineEdit(block, block.kind === "empty" ? "" : undefined, range?.start);
            return;
        }
        if (!isTextEditableBlock(block)) {
            return;
        }
        const segment = getTextSegment(block);
        const caret: StoryCaretTarget = range ? { start: range.start, end: range.end } : "end";
        setEditorMode({ kind: "text", blockId: pending.blockId, value: segment?.value ?? "", rich: segment?.rich, caret });
    }, [frozen, scene, startLineEdit]);

    const runDragSelectAutoScroll = useCallback(() => {
        const container = scrollContainerRef.current;
        const pointer = dragSelectPointerRef.current;
        if (!container || !pointer || !dragSelectionStartRef.current) {
            dragSelectAutoScrollRef.current = null;
            return;
        }

        const rect = container.getBoundingClientRect();
        let delta = 0;
        if (pointer.y < rect.top + DRAG_SELECT_AUTO_SCROLL_EDGE_PX) {
            const distance = rect.top + DRAG_SELECT_AUTO_SCROLL_EDGE_PX - pointer.y;
            delta = -Math.min(DRAG_SELECT_AUTO_SCROLL_MAX_SPEED, Math.ceil(distance / 4));
        } else if (pointer.y > rect.bottom - DRAG_SELECT_AUTO_SCROLL_EDGE_PX) {
            const distance = pointer.y - (rect.bottom - DRAG_SELECT_AUTO_SCROLL_EDGE_PX);
            delta = Math.min(DRAG_SELECT_AUTO_SCROLL_MAX_SPEED, Math.ceil(distance / 4));
        }

        if (delta !== 0) {
            container.scrollTop += delta;
            extendDragSelectionAtPoint(pointer.x, pointer.y);
        }

        dragSelectAutoScrollRef.current = window.requestAnimationFrame(runDragSelectAutoScroll);
    }, [extendDragSelectionAtPoint]);

    const startDragSelectAutoScroll = useCallback(() => {
        if (dragSelectAutoScrollRef.current === null) {
            dragSelectAutoScrollRef.current = window.requestAnimationFrame(runDragSelectAutoScroll);
        }
    }, [runDragSelectAutoScroll]);

    /**
     * The drag that began on a row's text has left that row: the author is selecting rows, not prose.
     * Drop the native selection, stop the browser from painting a new one, and hand the gesture over
     * to the row-range drag as if it had started on the gutter.
     */
    const escalateTextSelectToRowDrag = useCallback((blockId: StoryBlockId, x: number, y: number) => {
        textSelectRef.current = null;
        globalThis.window.getSelection()?.removeAllRanges();
        setRowTextSelectable(false);
        dragSelectPointerRef.current = { x, y };
        dragSelectionStartRef.current = blockId;
        setDragSelectActive(true);
        startDragSelectAutoScroll();
        extendDragSelectionAtPoint(x, y);
    }, [extendDragSelectionAtPoint, setRowTextSelectable, startDragSelectAutoScroll]);

    useEffect(() => {
        const handleMouseMove = (event: globalThis.MouseEvent) => {
            const pending = textSelectRef.current;
            if (pending) {
                const overRow = globalThis.document
                    .elementFromPoint(event.clientX, event.clientY)
                    ?.closest<HTMLElement>("[data-story-row-block-id]");
                if (overRow && overRow.dataset.storyRowBlockId !== pending.blockId) {
                    escalateTextSelectToRowDrag(pending.blockId, event.clientX, event.clientY);
                }
                return;
            }
            if (!dragSelectionStartRef.current) {
                return;
            }
            // Still inside the deadzone: this is a press that has not decided to be a drag, so it
            // neither extends the selection nor lets the edge auto-scroll run. Once it is out, it is
            // out for the rest of the gesture — a drag that came back over its origin is still a drag.
            const origin = dragSelectOriginRef.current;
            if (origin) {
                if (!rowDragEngaged(origin, event.clientX, event.clientY)) {
                    return;
                }
                dragSelectOriginRef.current = null;
            }
            dragSelectPointerRef.current = { x: event.clientX, y: event.clientY };
            extendDragSelectionAtPoint(event.clientX, event.clientY);
            startDragSelectAutoScroll();
        };
        const handleMouseUp = () => {
            const pending = textSelectRef.current;
            textSelectRef.current = null;
            if (pending) {
                finishTextSelectGesture(pending);
            }
            setRowTextSelectable(true);
            stopDragSelection();
        };
        // Backstops for a gesture that never gets its mouseup - the pointer taken away by the OS, or
        // the window losing focus mid-drag. They abandon the gesture rather than complete it (losing
        // focus is not a decision to open a row), but they must still hand text selection back, or
        // the rows stay permanently unselectable.
        const cancelGesture = () => {
            textSelectRef.current = null;
            setRowTextSelectable(true);
            stopDragSelection();
        };
        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
        window.addEventListener("pointercancel", cancelGesture);
        window.addEventListener("blur", cancelGesture);
        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            window.removeEventListener("mouseup", handleMouseUp);
            window.removeEventListener("pointercancel", cancelGesture);
            window.removeEventListener("blur", cancelGesture);
            setRowTextSelectable(true);
            if (dragSelectAutoScrollRef.current !== null) {
                window.cancelAnimationFrame(dragSelectAutoScrollRef.current);
                dragSelectAutoScrollRef.current = null;
            }
        };
    }, [escalateTextSelectToRowDrag, extendDragSelectionAtPoint, finishTextSelectGesture, setRowTextSelectable, startDragSelectAutoScroll, stopDragSelection]);

    const isStoryEditorFocusActive = useCallback(() => {
        if (!uiService || uiService.dialogs.getActive()) {
            return false;
        }
        const focus = uiService.focus.getFocus();
        return focus.area === FocusArea.Editor && focus.targetId === tabId;
    }, [tabId, uiService]);

    const focusWorkspace = useCallback(() => {
        if (uiService?.dialogs.getActive()) {
            return;
        }
        uiService?.focus.setFocus(FocusArea.Editor, tabId);
    }, [tabId, uiService]);

    const focusRoot = useCallback((event?: MouseEvent<HTMLElement>) => {
        focusWorkspace();
        if (event && isInteractiveTarget(event.target)) {
            return;
        }
        if (uiService?.dialogs.getActive()) {
            return;
        }
        rootRef.current?.focus();
    }, [focusWorkspace, uiService]);

    // Make a block the active/selected row (used by deep-link navigation). Moving DOM focus is the
    // tab's, which owns the rendered row elements; the move of the page is declared here, as a jump —
    // whoever asked for this row was not reading it a moment ago (see `storyRowReveal`).
    const revealBlock = useCallback((blockId: StoryBlockId): boolean => {
        const block = scene?.blocks[blockId];
        if (!block) {
            return false;
        }
        revealWith(blockId, { kind: "row", blockId }, "jump");
        // Jump wins over the filter: navigating (reveal / search) to a row the filter would hide
        // switches the ticks holding it back on, so the target is actually visible and selected rather
        // than an invisible selection on a hidden row.
        revealRowInFilter(block);
        // And over a fold, which hides a row just as completely. A choice the author collapsed is the
        // likeliest thing standing between a navigation and its target, and leaving it shut made this
        // function claim a reveal it had not performed.
        setCollapsedBlockIds(previous => {
            if (previous.size === 0) {
                return previous;
            }
            let next: Set<StoryBlockId> | null = null;
            const walked = new Set<StoryBlockId>();
            let parentId = block.parentId;
            // Guarded rather than trusted: a corrupted `parentId` cycle would otherwise hang the tab.
            while (parentId && !walked.has(parentId)) {
                walked.add(parentId);
                if (previous.has(parentId)) {
                    next ??= new Set(previous);
                    next.delete(parentId);
                }
                parentId = scene?.blocks[parentId]?.parentId ?? null;
            }
            return next ?? previous;
        });
        setActiveBlockId(blockId);
        setSelectedBlockIds(new Set([blockId]));
        selectionAnchorRef.current = blockId;
        return true;
    }, [revealRowInFilter, revealWith, scene]);

    const captureHistoryState = useCallback((): StorySceneHistoryState | null => {
        if (!scene) {
            return null;
        }
        return {
            scene: cloneScene(scene),
            activeBlockId,
            selectedBlockIds: [...selectedBlockIds],
            collapsedBlockIds: [...collapsedBlockIds],
        };
    }, [activeBlockId, collapsedBlockIds, scene, selectedBlockIds]);

    const restoreHistoryState = useCallback((state: StorySceneHistoryState) => {
        if (!storyService || !storyId || !sceneId) {
            return;
        }
        storyService.replaceScene(storyId, sceneId, state.scene);
        syncEditorTabTitle(uiService, tabId, state.scene.name);
        // An undo is an arrival, not a step: the edit being taken back may be twenty screens from
        // where the author has since scrolled to, and landing on it with no context around it is how
        // Ctrl+Z becomes "something changed, somewhere".
        if (state.activeBlockId) {
            revealWith(state.activeBlockId, { kind: "row", blockId: state.activeBlockId }, "jump");
        }
        setActiveBlockId(state.activeBlockId);
        setSelectedBlockIds(new Set(state.selectedBlockIds));
        setCollapsedBlockIds(new Set(state.collapsedBlockIds));
        setEditorMode({ kind: "idle" });
    }, [revealWith, sceneId, storyId, storyService, tabId, uiService]);

    /**
     * This scene's undo stack, held by `HistoryService` rather than by this hook.
     *
     * Two things follow from that and both are visible to the author. The stack outlives the tab, so
     * closing a scene and reopening it does not silently empty Ctrl+Z. And anything that rewrites the
     * whole scene from outside the editor - a script import, a palette command - can leave a
     * checkpoint in front of its write by naming the same scope, which is what
     * `storySceneUndoBridge` used to reach into these refs to do.
     */
    const sceneHistory = useHistoryScope<StorySceneHistoryState>({
        scopeId: storyId && sceneId ? storySceneHistoryScope(storyId, sceneId) : null,
        label: { key: "workspace.history.scope.storyScene" },
        capture: captureHistoryState,
        apply: restoreHistoryState,
        limit: STORY_EDITOR_HISTORY_LIMIT,
        tabId,
    });

    /**
     * `mergeKey` folds a burst of writes into one entry (same key, each within the stack's merge
     * window of the last). Field edits pass one: a text field in the inspector writes on every
     * keystroke and a viewfinder drag on every pointermove, and without it each of those was its own
     * undo step - a 100-character name filled the 100-entry stack and pushed every earlier edit out.
     */
    const recordHistory = useCallback(
        (mergeKey?: string) => sceneHistory.checkpoint(
            { key: "workspace.history.entry.storyEdit" },
            mergeKey ? { mergeKey } : undefined,
        ),
        [sceneHistory],
    );
    const undoEdit = useCallback(() => {
        sceneHistory.undo();
    }, [sceneHistory]);
    const redoEdit = useCallback(() => {
        sceneHistory.redo();
    }, [sceneHistory]);

    const updateBlockPayloadFor = useCallback((blockId: StoryBlockId, payload: StoryBlock["payload"]) => {
        if (storyService && storyId && sceneId) {
            const currentPayload = scene?.blocks[blockId]?.payload;
            if (currentPayload && JSON.stringify(currentPayload) === JSON.stringify(payload)) {
                return;
            }
            // One entry per run of edits to this row, so typing a field undoes as one step.
            recordHistory(`payload:${blockId}`);
            storyService.updateBlock(storyId, sceneId, blockId, payload);
        }
    }, [recordHistory, scene, sceneId, storyId, storyService]);

    /**
     * Write several blocks' payloads as ONE edit.
     *
     * Replace-all is the caller: pushing each row through `updateBlockPayloadFor` would record a
     * history entry per row, so undoing a replacement across forty lines would take forty presses.
     * One `recordHistory` in front of the batch makes the whole sweep a single step, which is what an
     * author means by "undo that".
     *
     * One `updateBlocks` rather than a loop of `updateBlock` for the same reason on the render side:
     * the service emits `documentChanged` per mutation and the editor repaints its rows per event.
     */
    const updateBlockPayloads = useCallback((edits: readonly { blockId: StoryBlockId; payload: StoryBlock["payload"] }[]) => {
        if (!storyService || !storyId || !sceneId || edits.length === 0) {
            return;
        }
        recordHistory();
        storyService.updateBlocks(
            storyId,
            edits.map(edit => ({ sceneId, blockId: edit.blockId, payload: edit.payload })),
        );
    }, [recordHistory, sceneId, storyId, storyService]);

    const writeSceneMetadata = useCallback((patch: StorySceneUpdate): boolean => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return false;
        }
        const nextName = patch.name !== undefined ? patch.name.trim() || scene.name || translate("story.sceneEditor.defaultSceneName") : scene.name;
        const nextDescription = patch.description !== undefined ? patch.description.trim() : scene.description ?? "";
        const nextBackgroundAssetId = patch.defaultBackgroundAssetId !== undefined
            ? patch.defaultBackgroundAssetId?.trim() || undefined
            : scene.defaultBackgroundAssetId;

        const hasNameChange = patch.name !== undefined && nextName !== scene.name;
        const hasDescriptionChange = patch.description !== undefined && nextDescription !== (scene.description ?? "");
        const hasBackgroundChange = patch.defaultBackgroundAssetId !== undefined && nextBackgroundAssetId !== (scene.defaultBackgroundAssetId ?? undefined);
        // The service is the authority on what a bgm patch means; this only decides whether the edit is
        // worth an undo step, so comparing the whole record is both sufficient and cheap.
        const hasBgmChange = patch.bgm !== undefined
            && JSON.stringify(patch.bgm ?? null) !== JSON.stringify(scene.bgm ?? null);
        if (!hasNameChange && !hasDescriptionChange && !hasBackgroundChange && !hasBgmChange) {
            return false;
        }

        recordHistory();
        const changed = storyService.updateScene(storyId, sceneId, {
            ...patch,
            name: patch.name !== undefined ? nextName : undefined,
            description: patch.description !== undefined ? nextDescription : undefined,
            defaultBackgroundAssetId: patch.defaultBackgroundAssetId !== undefined ? nextBackgroundAssetId ?? null : undefined,
        });
        if (changed) {
            if (hasNameChange) {
                syncEditorTabTitle(uiService, tabId, nextName);
            }
        }
        return changed;
    }, [recordHistory, scene, sceneId, storyId, storyService, tabId, uiService]);

    /**
     * The scene card's writes. A name goes through the rename preview when a condition asks about the
     * scene by it, and that answers later than this returns: false, so the box shows the name the
     * scene has until the rename lands.
     */
    const updateSceneMetadata = useCallback((patch: StorySceneUpdate): boolean => {
        const name = patch.name?.trim();
        if (!name || !storyId || !sceneId || !scene || name === scene.name) {
            return writeSceneMetadata(patch);
        }
        requestNamedRename({ kind: "scene", storyId, sceneId }, name, () => writeSceneMetadata(patch));
        return false;
    }, [scene, sceneId, storyId, writeSceneMetadata]);

    /**
     * One undo step per edit session, wherever in it the first write happens.
     *
     * The row is now written by two callers - the settle below and the commit under it - and either
     * can be the first. Recording per write would put a Ctrl+Z between every pause in a sentence.
     */
    const recordTextEditHistoryOnce = useCallback(() => {
        if (textHistoryRecordedRef.current) {
            return;
        }
        textHistoryRecordedRef.current = true;
        recordHistory();
    }, [recordHistory]);

    /**
     * Put the words that are in the open row into the document, and leave the row open.
     *
     * This is `commitTextEdit` without the "and close the field" half, which is the whole of the
     * difference: it changes nothing the author can see. The field is a `contentEditable` that
     * renders its content once on mount and owns its DOM from then on, so the write underneath it
     * moves neither the caret nor the selection, and the row's own undo stack is untouched.
     *
     * Called on a timer while typing, on the way out of the editor, and by the workspace flush.
     */
    const settleTextDraft = useCallback(() => {
        if (editorMode.kind !== "text" || !storyService || !storyId || !sceneId || !scene) {
            return;
        }
        // Half-converted kana are the input method's working copy, not the author's line. Writing
        // them would put a candidate in the document and an undo step in front of a conversion the
        // author has not finished - so wait, and let the end of the composition arm the next one.
        if (textInputRef.current?.isComposing()) {
            armTextSettle();
            return;
        }
        const block = scene.blocks[editorMode.blockId];
        if (!block) {
            return;
        }
        // The same preference `commitTextEdit` makes below, for the same reason: a popover edit can
        // be in the DOM before it has reached the draft.
        const liveRuns = textInputRef.current?.getRuns();
        const draft = readTextDraft(editorMode.blockId);
        const value = liveRuns ? richRunsToPlain(liveRuns) : draft?.value ?? editorMode.value;
        const rich = liveRuns ?? draft?.rich ?? editorMode.rich;
        const payload = updateTextPayload(block, value, rich);
        if (!payload || JSON.stringify(block.payload) === JSON.stringify(payload)) {
            return;
        }
        recordTextEditHistoryOnce();
        storyService.updateBlock(storyId, sceneId, editorMode.blockId, payload);
    }, [armTextSettle, editorMode, readTextDraft, recordTextEditHistoryOnce, scene, sceneId, storyId, storyService]);
    settleTextDraftRef.current = settleTextDraft;

    const commitTextEdit = useCallback((): boolean => {
        cancelTextSettle();
        if (editorMode.kind !== "text" || !storyService || !storyId || !sceneId || !scene) {
            setEditorMode({ kind: "idle" });
            return false;
        }
        const block = scene.blocks[editorMode.blockId];
        // Prefer the live editor DOM so a popover edit (e.g. binding an inline blueprint) that hasn't
        // flushed into the draft is still committed - otherwise it is lost when we navigate away.
        const liveRuns = textInputRef.current?.getRuns();
        const draft = readTextDraft(editorMode.blockId);
        const value = liveRuns ? richRunsToPlain(liveRuns) : draft?.value ?? editorMode.value;
        const rich = liveRuns ?? draft?.rich ?? editorMode.rich;
        // An offered row left untouched goes, with no undo step of its own: the Enter that opened it
        // is already one, and undoing that should not first have to undo its absence.
        if (block && freshContinuationRef.current === block.id && value === "" && (rich ?? []).every(run => "text" in run && run.text === "")) {
            freshContinuationRef.current = null;
            const previous = findPreviousSibling(scene, block.id);
            storyService.deleteBlock(storyId, sceneId, block.id);
            // Only while the row that goes is still the one the author is on. A click on another row
            // selects it before this field blurs, and moving the selection here took it back again.
            setActiveBlockId(current => handRowOver(current, block.id, previous?.id ?? null));
            setSelectedBlockIds(current => handSelectionOver(current, block.id, previous?.id ?? null));
            selectionAnchorRef.current = handRowOver(selectionAnchorRef.current, block.id, previous?.id ?? null);
            setEditorMode(current => (current.kind === "text" && current.blockId === block.id ? { kind: "idle" } : current));
            return true;
        }
        const payload = block ? updateTextPayload(block, value, rich) : null;
        if (payload) {
            const changed = JSON.stringify(block.payload) !== JSON.stringify(payload);
            if (!changed) {
                setEditorMode({ kind: "idle" });
                return false;
            }
            // Once per session, not once per commit: a settle may already have left the checkpoint
            // this edit undoes to, and a second one here would cost the author a wasted Ctrl+Z.
            recordTextEditHistoryOnce();
            storyService.updateBlock(storyId, sceneId, editorMode.blockId, payload);
        }
        setEditorMode({ kind: "idle" });
        return false;
    }, [cancelTextSettle, editorMode, readTextDraft, recordTextEditHistoryOnce, scene, sceneId, storyId, storyService]);

    const createBlock = useCallback((kind: ActionCommandId, initialText = "", speaker?: StoryDialogueSpeaker): StoryBlock | null => {
        if (!uuidService) {
            return null;
        }
        const block = createBlockForCommand(kind, () => uuidService.generate(), initialText, speaker);
        if (block.kind === "jump" && !block.payload.targetSceneId && document) {
            block.payload.targetSceneId = listSceneIdsInDocumentOrder(document)[0] ?? "";
        }
        return block;
    }, [document, uuidService]);

    const insertBlock = useCallback((block: StoryBlock, afterBlockId: StoryBlockId | null, openInspector = false, options?: { recordHistory?: boolean; target?: StoryBlockTarget; replaceBlockId?: StoryBlockId; keepSelection?: boolean }) => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return;
        }
        if (options?.recordHistory !== false) {
            recordHistory();
        }
        // An explicit target ("add inside a container") overrides the default sibling-after placement.
        storyService.insertBlock(storyId, sceneId, block, fitTargetForRow(scene, options?.target ?? getInsertionTargetAfter(scene, afterBlockId), block));
        // Rewriting a row rather than adding one: the replacement is in place, so the original goes.
        // Done here, after the insert, so a failed insert cannot leave the author with neither.
        if (options?.replaceBlockId) {
            storyService.deleteBlock(storyId, sceneId, options.replaceBlockId);
        }
        // Writing a line beats a filter set earlier: without this, a row whose kind is switched off
        // lands in the document and is gone in the same frame — and the caller's follow-on slot
        // (`startInsertAfter(block.id)`) anchors to a row that renders nowhere, so its input never
        // mounts and the author is left with no caret at all. Both symptoms read as "the editor
        // refused to write my line", which is the one thing it did not do.
        revealRowInFilter(block);
        // A row written on the author's behalf from elsewhere (the layer panel) leaves the row they
        // were on selected, and with it the shot the preview is showing.
        if (options?.keepSelection) {
            return;
        }
        setActiveBlockId(block.id);
        setSelectedBlockIds(new Set([block.id]));
        setEditorMode(openInspector ? { kind: "inspector", blockId: block.id } : { kind: "idle" });
    }, [recordHistory, revealRowInFilter, scene, sceneId, storyId, storyService]);

    /**
     * Write a re-committed row's rebuilt payload into the row's own block (see `rewritesRowInPlace`):
     * one undo step, the row keeping its id, its place and its disabled flag. Otherwise ends as
     * {@link insertBlock} does.
     */
    const rewriteRowInPlace = useCallback((block: StoryBlock, openInspector: boolean) => {
        if (!storyService || !storyId || !sceneId || !scene?.blocks[block.id]) {
            return;
        }
        recordHistory();
        storyService.updateBlock(storyId, sceneId, block.id, block.payload);
        revealRowInFilter(block);
        setActiveBlockId(block.id);
        setSelectedBlockIds(new Set([block.id]));
        setEditorMode(openInspector ? { kind: "inspector", blockId: block.id } : { kind: "idle" });
    }, [recordHistory, revealRowInFilter, scene, sceneId, storyId, storyService]);

    /**
     * How many times a command has changed the scene's layers - `/layer` writes no row, so the tab
     * shows the scene's layers when this moves, as the answer to the line the author just committed.
     */
    const [sceneLayersCommitted, setSceneLayersCommitted] = useState(0);

    /**
     * Put the scene's layer stack as `layers` states it, as one undo step. The one write path for the
     * stack: the preview's layer view, the layer picker's "new layer" and `/layer` all commit here.
     */
    const setSceneLayers = useCallback((layers: readonly StorySceneLayer[]): boolean => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return false;
        }
        if (sameSceneLayerStack(normalizeSceneLayerStack(layers), sceneLayerStack(scene))) {
            return false;
        }
        recordHistory();
        return storyService.setSceneLayers(storyId, sceneId, layers);
    }, [recordHistory, scene, sceneId, storyId, storyService]);

    /**
     * Add a layer of the scene's own and return its id - just behind the characters unless `at` says
     * where in the stack, and under the next free default name unless `name` gives one. Null when it
     * could not be added, a taken name included.
     */
    const createSceneLayer = useCallback((options?: { name?: string; at?: number }): StorySceneLayerId | null => {
        if (!scene || !uuidService) {
            return null;
        }
        const stack = sceneLayerStack(scene);
        const name = options?.name?.trim() || nextSceneLayerName(stack);
        if (sceneLayerNameProblem(stack, name) !== null) {
            return null;
        }
        const id = uuidService.generate();
        return setSceneLayers(addSceneLayer(stack, { id, name }, options?.at)) ? id : null;
    }, [scene, setSceneLayers, uuidService]);

    // `confirmation` is the just-declared line's ghost receipt: the slot that opens after a
    // declaration commits carries it so `✓ Var gold: number = 0` greets the caret, then the next edit
    // strips it. Every other caller opens a clean slot (no argument), so the receipt is scoped to exactly
    // the one slot that earned it — no separate state, and nothing to clear when the author moves on.
    const startInsertAfter = useCallback((afterBlockId: StoryBlockId | null, focus = true, confirmation?: string) => {
        slotDiscardedRef.current = false;
        insertDraftRef.current = "";
        // The slot, not the row it hangs off: the caret is going into the slot, and the row above it is
        // already where the author was looking. This is also why a line committed at the bottom of the
        // page nudges rather than recentring — the anchor being revealed is one row tall, not the whole
        // screen's worth the old "put the new row in the middle" answer moved.
        //
        // A null anchor is the trailing slot the "add a row" line opens, and it moves no cursor — so
        // the row it leaves active is the one already active, which is what makes the request go out
        // now rather than waiting for a change that is not coming.
        revealWith(afterBlockId ?? activeBlockIdRef.current, { kind: "slot" }, "step");
        // Below an option or a branch is inside it: the line opens at the top of that row's body,
        // since its container holds nothing but options or branches (see `structuralBodyTarget`).
        const body = scene ? structuralBodyTarget(scene, afterBlockId) : null;
        if (body?.parentId) {
            setCollapsedBlockIds(prev => {
                if (!prev.has(body.parentId!)) {
                    return prev;
                }
                const next = new Set(prev);
                next.delete(body.parentId!);
                return next;
            });
        }
        setEditorMode({ kind: "insert", slot: { afterBlockId, focusToken: Date.now(), ...(body ? { target: body } : {}) }, initialValue: "", confirmation });
        if (afterBlockId) {
            setActiveBlockId(afterBlockId);
        }
        if (focus) {
            window.requestAnimationFrame(() => insertInputRef.current?.focus());
        }
    }, [revealWith, scene]);

    /**
     * Open an insert slot directly *above* a row, at that row's own depth. Modelled on `startLineEdit`'s
     * before-target (parent + `beforeBlockId`) but without `replaceBlockId`, so the row stays and the new
     * line lands in front of it — the "insert above" context-menu action. The tab renders it against the
     * `beforeBlockId` target, which is why it works uniformly whether or not the row has a previous sibling.
     */
    const startInsertBefore = useCallback((blockId: StoryBlockId, focus = true) => {
        const block = scene?.blocks[blockId];
        if (!block) {
            return;
        }
        slotDiscardedRef.current = false;
        insertDraftRef.current = "";
        revealWith(blockId, { kind: "slot" }, "step");
        setEditorMode({
            kind: "insert",
            slot: { afterBlockId: null, focusToken: Date.now(), target: { parentId: block.parentId, beforeBlockId: blockId } },
            initialValue: "",
        });
        setActiveBlockId(blockId);
        if (focus) {
            window.requestAnimationFrame(() => insertInputRef.current?.focus());
        }
    }, [revealWith, scene]);

    /**
     * The action trigger typed into an empty dialogue row - the author asking for this speaker's own
     * actions instead of more of their words.
     *
     * Modelled on `startLineEdit` rather than on the Backspace demote, and the difference is Escape:
     * a replace slot renders *in place of* the row and leaves it untouched until something commits,
     * so backing out gives the author their line back (see `returnFromCharacterActionSlot`) instead
     * of the deleted row the demote ladder would have left. The slot carries the speaker as its
     * `characterScope`, which is what narrows the creator to their verbs and fills in their name.
     *
     * Returns whether it took the keystroke, so the row's ordinary text path runs when it did not.
     */
    /**
     * The `#` speaker picker standing in place of a line, holding the `#` the author just typed.
     * Backing out (Escape, or Backspace over the `#`) gives the line back untouched.
     */
    const openSpeakerSwitchSlot = useCallback((block: StoryBlock) => {
        if (!scene) {
            return;
        }
        const siblings = block.parentId ? scene.blocks[block.parentId]?.childrenIds ?? [] : scene.rootBlockIds;
        const index = siblings.indexOf(block.id);
        slotDiscardedRef.current = false;
        insertDraftRef.current = "#";
        setEditorMode({
            kind: "insert",
            slot: {
                afterBlockId: index > 0 ? siblings[index - 1] : null,
                focusToken: Date.now(),
                target: { parentId: block.parentId, beforeBlockId: block.id },
                replaceBlockId: block.id,
                speakerSwitch: true,
            },
            initialValue: "#",
        });
        setActiveBlockId(block.id);
        window.requestAnimationFrame(() => {
            const input = insertInputRef.current;
            input?.focus();
            input?.setSelectionRange(1, 1);
        });
    }, [scene]);

    const startCharacterActionSlot = useCallback((blockId: StoryBlockId, value: string): boolean => {
        // The row has to have been EMPTY: `@` is only a trigger where there is nothing else on the
        // line, so "@everyone, run!" stays the line of dialogue the author is typing.
        //
        // "Was" is the draft as of the PREVIOUS keystroke — `editRichChange` asks this before it
        // records the current one, which is what lets an author clear a line and then reach for the
        // trigger. Reading `editorMode.value` instead would answer with the row's text at the moment
        // it opened, and a cleared line would never offer the actions again.
        const draft = readTextDraft(blockId);
        if (editorMode.kind !== "text" || editorMode.blockId !== blockId || !draft || !scene) {
            return false;
        }
        // Mid-conversion, the field holds the input method's candidate rather than the author's words,
        // so nothing is decided yet; "before this keystroke" then means before the conversion began.
        if (textInputRef.current?.isComposing()) {
            if (rowCompositionBaseRef.current?.blockId !== blockId) {
                rowCompositionBaseRef.current = { blockId, value: draft.value };
            }
            return false;
        }
        const base = rowCompositionBaseRef.current?.blockId === blockId ? rowCompositionBaseRef.current.value : draft.value;
        rowCompositionBaseRef.current = null;
        // `#` in front of a narration line, written or not yet, is the author giving that line a
        // speaker: narration is dialogue nobody says, and deleting the row to retype it as dialogue
        // was the only way there. The words so far land on the row first (without the `#`), so the
        // picker stands in front of the finished line and backing out hands that line back.
        if (value === `#${base}` || value === `＃${base}`) {
            const block = scene.blocks[blockId];
            if (block?.kind === "nodeAction" && block.payload.action === "narration") {
                cancelTextSettle();
                // Unchanged words are left alone: rebuilding them from a draft with no runs would
                // drop the line's formatting on the way to giving it a speaker.
                const unchanged = base === block.payload.text.value;
                const payload = unchanged ? null : updateTextPayload(block, base, draft.value === base ? draft.rich : undefined);
                if (payload && JSON.stringify(payload) !== JSON.stringify(block.payload) && storyService && storyId && sceneId) {
                    recordTextEditHistoryOnce();
                    storyService.updateBlock(storyId, sceneId, blockId, payload);
                }
                openSpeakerSwitchSlot(block);
                return true;
            }
        }
        if (base !== "") {
            return false;
        }
        // `#` (or the full-width `＃` a Chinese input method types for it) on an empty dialogue row is
        // the author changing who says this line - the same picker the blank slot's `#` opens, standing
        // in place of the row so backing out gives the line back. Any dialogue row, a bare-name speaker
        // or none included: who speaks is exactly what is being decided.
        if (value === "#" || value === "＃") {
            const block = scene.blocks[blockId];
            if (block?.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                return false;
            }
            openSpeakerSwitchSlot(block);
            return true;
        }
        // The trigger as the author typed it, or what an input method typed for it (`・`, or `・表示`
        // in one conversion) read as one - unless they already backed out of that once on this row.
        let line = value;
        let inputMethodLine: string | undefined;
        if (value.length !== 1 || !isActionCommandLine(value, slashAtAlias)) {
            const folded = inputMethodTriggerDeclinedRef.current === blockId
                ? null
                : foldInputMethodTrigger(value, {
                    command: word => commandNamedByWord(word, commandAbbreviations) !== null,
                    speaker: () => false,
                });
            // A speaker's line has no "#" of its own: "＃" there is text.
            if (folded === null || !folded.startsWith(ACTION_TRIGGER)) {
                return false;
            }
            line = folded;
            inputMethodLine = value;
        }
        const block = scene.blocks[blockId];
        if (!block) {
            return false;
        }
        const character = dialogueActionCharacter(block, characters);
        if (!character) {
            return false;
        }
        const siblings = block.parentId ? scene.blocks[block.parentId]?.childrenIds ?? [] : scene.rootBlockIds;
        const index = siblings.indexOf(blockId);
        slotDiscardedRef.current = false;
        // The trigger the author actually pressed, kept as typed - the slot shows their "@" and only
        // the parse and the commit fold it onto "/", exactly as a slot opened any other way does.
        insertDraftRef.current = line;
        setEditorMode({
            kind: "insert",
            slot: {
                afterBlockId: index > 0 ? siblings[index - 1] : null,
                focusToken: Date.now(),
                target: { parentId: block.parentId, beforeBlockId: blockId },
                replaceBlockId: blockId,
                characterScope: { characterId: character.profile.getId(), name: character.profile.getName() },
            },
            initialValue: line,
            ...(inputMethodLine === undefined ? {} : { inputMethodLine }),
        });
        setActiveBlockId(blockId);
        window.requestAnimationFrame(() => {
            const input = insertInputRef.current;
            if (!input) {
                return;
            }
            input.focus();
            // Past the trigger, not in front of it. Every other slot opens empty, so `focus()` alone
            // has always been enough; this one opens with the character the author just pressed
            // already in it, and Chromium drops the caret at offset 0 of a field it is focusing for
            // the first time — which puts the next keystroke BEFORE the "@" and stops the line
            // being a command at all.
            input.setSelectionRange(line.length, line.length);
        });
        return true;
    }, [cancelTextSettle, characters, commandAbbreviations, editorMode, openSpeakerSwitchSlot, readTextDraft, recordTextEditHistoryOnce, scene, sceneId, slashAtAlias, storyId, storyService]);

    /**
     * Give the line back to the dialogue row a character-scoped slot is standing in for.
     *
     * That row still exists (nothing has committed, so `replaceBlockId` has deleted nothing), and it
     * is where the author's caret was one keystroke ago - so backing out of the slot has to land
     * there rather than at the generic "slot closed, nothing focused" ending. Returns false for every
     * other kind of slot, whose callers keep their own behaviour.
     */
    const returnFromCharacterActionSlot = useCallback((): boolean => {
        if (editorMode.kind !== "insert" || (!editorMode.slot.characterScope && !editorMode.slot.speakerSwitch)) {
            return false;
        }
        const blockId = editorMode.slot.replaceBlockId;
        const block = blockId ? scene?.blocks[blockId] : null;
        if (!blockId || !block) {
            return false;
        }
        const segment = getTextSegment(block);
        setActiveBlockId(blockId);
        setSelectedBlockIds(new Set([blockId]));
        selectionAnchorRef.current = blockId;
        setEditorMode({ kind: "text", blockId, value: segment?.value ?? "", rich: segment?.rich, caret: "end" });
        return true;
    }, [editorMode, scene]);

    /** Expand a collapsed container so a just-added child / insert slot is actually visible. */
    const ensureExpanded = useCallback((blockId: StoryBlockId) => {
        setCollapsedBlockIds(prev => {
            if (!prev.has(blockId)) {
                return prev;
            }
            const next = new Set(prev);
            next.delete(blockId);
            return next;
        });
    }, []);

    /**
     * Open a slot that parents the next row at the END of `parentId`, drawn after `hostAfterId`.
     *
     * Split out of {@link startInsertInside} because the commit path also needs it for a container it
     * has just created: that one is not in this render's `scene` yet, so the caller names the host
     * itself instead of having it looked up.
     */
    const openInsertInside = useCallback((parentId: StoryBlockId, hostAfterId: StoryBlockId) => {
        ensureExpanded(parentId);
        // Every path that opens a slot must clear this, or a discard earlier in the session would go on
        // silently swallowing this slot's blur-commit.
        slotDiscardedRef.current = false;
        insertDraftRef.current = "";
        revealWith(hostAfterId, { kind: "slot" }, "step");
        setEditorMode({
            kind: "insert",
            slot: { afterBlockId: hostAfterId, focusToken: Date.now(), target: { parentId, beforeBlockId: null } },
            initialValue: "",
        });
        setActiveBlockId(parentId);
        window.requestAnimationFrame(() => insertInputRef.current?.focus());
    }, [ensureExpanded, revealWith]);

    // Open an insert slot that parents the new block at the END of `parentId` (the "add action inside a
    // container" affordance). The slot renders after the container's last visible child (or, when empty,
    // right under the container header), and commits into `parentId` via the slot target.
    const startInsertInside = useCallback((parentId: StoryBlockId) => {
        if (!scene) {
            return;
        }
        const parent = scene.blocks[parentId];
        if (!parent) {
            return;
        }
        openInsertInside(parentId, parent.childrenIds[parent.childrenIds.length - 1] ?? parentId);
    }, [openInsertInside, scene]);

    /**
     * Open a slot with a `/jump` already typed into it — the scene flow map's connect gesture landing
     * here (see `StorySceneEditorDraftJump`).
     *
     * Nothing is written. The line is seeded, the caret sits at its end, and the author's Enter is what
     * makes it a row — which is the whole point: the map draws a line between two boxes, but only the
     * editor can show which fork the jump lands under and what guards it, so that is where the author
     * confirms it. Escape leaves the document untouched.
     *
     * `chooserDismissed` because the line arrives complete: an open candidate menu over a finished
     * command would take the Enter meant to commit it. It is one-shot — the first keystroke the author
     * types brings completion straight back (see `handleInsertValueChange`), so editing the target or
     * adding `t=fade` is offered exactly as it is on a hand-typed line.
     *
     * Returns whether the slot opened, so a caller can tell a refused draft (frozen workspace, a
     * container that has since been deleted) from one the author simply escaped.
     */
    const startJumpDraft = useCallback((draft: StorySceneEditorDraftJump): boolean => {
        if (frozen || !scene || !document) {
            return false;
        }
        const line = writeStoryJumpLine(draft.targetSceneId, document.scenes, slashAtAlias ? ALT_ACTION_TRIGGER : ACTION_TRIGGER);
        if (!line) {
            return false;
        }
        // Inside the arm the gesture started on, when it started on one. The container has to be on
        // screen or the slot renders nowhere and the author gets no caret at all — the same two
        // obstacles `startInsertInside` and `revealBlock` each handle one of.
        const container = draft.insideBlockId ? scene.blocks[draft.insideBlockId] : null;
        if (draft.insideBlockId && !container) {
            return false;
        }
        let slot: InsertSlot;
        if (container) {
            ensureExpanded(container.id);
            const lastChildId = container.childrenIds[container.childrenIds.length - 1] ?? null;
            const anchor = lastChildId ? scene.blocks[lastChildId] : null;
            // The ANCHOR, not just the container: the slot renders after the arm's last child, and a
            // slot whose anchor row the filter is hiding is closed again the moment it opens (see the
            // stranded-slot effect). Both are revealed because both have to be on the page — the arm
            // to be read, its last line to hang the caret off.
            revealRowInFilter(container);
            if (anchor) {
                revealRowInFilter(anchor);
            }
            slot = {
                afterBlockId: lastChildId ?? container.id,
                focusToken: Date.now(),
                target: { parentId: container.id, beforeBlockId: null },
            };
        } else {
            // The end of the scene. `afterBlockId: null` with no before-target is the trailing slot the
            // "add a row" line opens, which is the one anchor no filter and no fold can take away.
            slot = { afterBlockId: null, focusToken: Date.now() };
        }
        slotDiscardedRef.current = false;
        insertDraftRef.current = line;
        // A jump, not a step: the author is not here, they are on the flow map, and the slot this
        // opens is at the end of an arm or the end of the chapter. A caret they cannot see is
        // indistinguishable from the map having done nothing — which is exactly what this looked like
        // while the reveal was a single frame's `querySelector` for a slot the windowed list had not
        // rendered yet. See `useStoryRowReveal`, which now waits for it and mounts its host row.
        revealWith(container ? container.id : activeBlockIdRef.current, { kind: "slot" }, "jump");
        setEditorMode({ kind: "insert", slot, initialValue: line, chooserDismissed: true });
        if (container) {
            setActiveBlockId(container.id);
        }
        window.requestAnimationFrame(() => {
            const input = insertInputRef.current;
            if (!input) {
                return;
            }
            input.focus();
            // Past the line, not in front of it: Chromium drops the caret at offset 0 of a field it
            // focuses for the first time, and a caret before the "/" makes the next keystroke prose.
            input.setSelectionRange(line.length, line.length);
        });
        return true;
    }, [document, ensureExpanded, frozen, revealRowInFilter, revealWith, scene, slashAtAlias]);

    // Append a menu option to a choice container and open it for text entry.
    const addMenuOption = useCallback((choiceId: StoryBlockId) => {
        if (!scene) {
            return;
        }
        const parent = scene.blocks[choiceId];
        if (!parent) {
            return;
        }
        const block = createBlock("choiceOption");
        if (!block) {
            return;
        }
        ensureExpanded(choiceId);
        insertBlock(block, null, false, { target: { parentId: choiceId, beforeBlockId: null } });
        setEditorMode({ kind: "text", blockId: block.id, value: "" });
    }, [createBlock, ensureExpanded, insertBlock, scene]);

    // Append an if / else-if / else branch to a condition container. "else" is unique and always last;
    // "else if" is inserted before an existing else (or at the end).
    const addConditionBranch = useCallback((conditionId: StoryBlockId, branch: "if" | "elseIf" | "else") => {
        if (!scene) {
            return;
        }
        const parent = scene.blocks[conditionId];
        if (!parent) {
            return;
        }
        const branchBlocks = parent.childrenIds
            .map(id => scene.blocks[id])
            .filter((child): child is Extract<StoryBlock, { kind: "control" }> =>
                child?.kind === "control" && child.payload.control === "conditionBranch");
        const elseBranch = branchBlocks.find(child =>
            child.payload.control === "conditionBranch" && child.payload.branch === "else");
        if (branch === "else" && elseBranch) {
            return;
        }
        const block = createBlock("conditionBranch");
        if (!block || block.kind !== "control" || block.payload.control !== "conditionBranch") {
            return;
        }
        block.payload.branch = branch;
        const beforeBlockId = branch === "else" ? null : elseBranch?.id ?? null;
        ensureExpanded(conditionId);
        insertBlock(block, null, false, { target: { parentId: conditionId, beforeBlockId } });
    }, [createBlock, ensureExpanded, insertBlock, scene]);

    // Dispatch the container header "+ Add" affordance: a menu adds an option directly; anything else
    // opens an insert slot inside so the author picks the action.
    const addInsideContainer = useCallback((parentId: StoryBlockId) => {
        const block = scene?.blocks[parentId];
        if (block?.kind === "nodeAction" && block.payload.action === "choice") {
            addMenuOption(parentId);
            return;
        }
        startInsertInside(parentId);
    }, [addMenuOption, scene, startInsertInside]);

    // Seed a freshly-created container with its default child so the author gets a usable structure in
    // one step (Condition → an `if` branch; Menu → one option), inside the same undo entry as the parent.
    // The child is handed back because it is where the author's next keystroke belongs (see the commit
    // in `commitCommandFromInsert`), not just something to look at.
    const scaffoldContainer = useCallback((block: StoryBlock, condition?: StoryExpression): StoryBlock | null => {
        if (!storyService || !storyId || !sceneId || !uuidService) {
            return null;
        }
        if (block.kind === "control" && block.payload.control === "condition") {
            const branch = createBlockForCommand("conditionBranch", () => uuidService.generate());
            // `/if gold >= 100` builds the container here and its first branch below, so the condition
            // the author typed lands on the branch - the container has nowhere to hold one. Picking
            // Condition from the palette passes nothing and gets the same empty branch as before.
            const seeded = condition && branch.kind === "control" && branch.payload.control === "conditionBranch"
                ? { ...branch, payload: { ...branch.payload, condition: { kind: "expression" as const, expression: condition } } }
                : branch;
            storyService.insertBlock(storyId, sceneId, seeded, { parentId: block.id, beforeBlockId: null });
            return seeded;
        }
        if (block.kind === "nodeAction" && block.payload.action === "choice") {
            const option = createBlockForCommand("choiceOption", () => uuidService.generate());
            storyService.insertBlock(storyId, sceneId, option, { parentId: block.id, beforeBlockId: null });
            return option;
        }
        return null;
    }, [sceneId, storyId, storyService, uuidService]);

    // Backspace on an empty line. An empty dialogue drops a rung to a blank insert slot in the same spot -
    // a completely empty line that can become anything (type narration, "/" for an action, "#" for another
    // speaker) rather than a committed narration row - unless the line above is already a blank one, in
    // which case the caret joins that. Any other empty text row is deleted and focus steps back to the
    // line above, into it when that line can hold a caret (see {@link openRowForEditing}).
    const handleBackspaceAtEmptyStart = useCallback(() => {
        if (editorMode.kind !== "text" || !storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const id = editorMode.blockId;
        const block = scene.blocks[id];
        if (!block) {
            return;
        }
        if (block.kind === "nodeAction" && block.payload.action === "dialogue") {
            // Anchor the fresh slot to the previous sibling so it reappears at the dialogue's own level and
            // position (the continuation flow that creates these always has one). A dialogue that opens its
            // container has no sibling to anchor to - fall through to the plain delete-and-step-back.
            // The anchor must be *visible*: under the "narrative only" filter the previous sibling can be a
            // hidden staging row, and a slot anchored to a hidden row opens where the author cannot see it —
            // so when that sibling is filtered out, don't demote and fall through to delete-and-step-back.
            const previousSibling = findPreviousSibling(scene, id);
            if (previousSibling && rowIndexById.has(previousSibling.id)) {
                recordTextEditHistoryOnce();
                storyService.deleteBlock(storyId, sceneId, id);
                // A blank line above is already the undecided line this rung would open, so the caret
                // goes INTO it rather than stacking a second empty line under it. That is what deleting
                // a line does in a text editor: what is left of it joins the line above, caret and all.
                if (previousSibling.kind === "empty") {
                    setActiveBlockId(previousSibling.id);
                    setSelectedBlockIds(new Set([previousSibling.id]));
                    selectionAnchorRef.current = previousSibling.id;
                    openRowForEditing(previousSibling, "end");
                    return;
                }
                startInsertAfter(previousSibling.id, true);
                return;
            }
        }
        // Don't silently delete a container row that still holds children (e.g. an empty menu option).
        if (block.childrenIds.length > 0) {
            return;
        }
        const currentIndex = rowIndexById.get(id);
        const previous = currentIndex !== undefined ? visibleRows[currentIndex - 1] : undefined;
        recordTextEditHistoryOnce();
        storyService.deleteBlock(storyId, sceneId, id);
        if (previous) {
            setActiveBlockId(previous.block.id);
            setSelectedBlockIds(new Set([previous.block.id]));
            selectionAnchorRef.current = previous.block.id;
            if (!openRowForEditing(previous.block, "end")) {
                setEditorMode({ kind: "idle" });
                focusRoot();
            }
        } else {
            setActiveBlockId(null);
            setSelectedBlockIds(new Set());
            setEditorMode({ kind: "idle" });
            focusRoot();
        }
    }, [editorMode, focusRoot, openRowForEditing, recordTextEditHistoryOnce, rowIndexById, scene, sceneId, startInsertAfter, storyId, storyService, visibleRows]);

    // Enter while editing a text row: commit and open a new row that continues the same kind - narration
    // begets narration, a dialogue keeps its speaker, a menu option adds a sibling option. Kinds without a
    // natural successor (e.g. a choice prompt) fall back to the generic "/"-and-"#" insert slot.
    const insertContinuationAfterCurrentTextEdit = useCallback(() => {
        if (editorMode.kind !== "text" || !storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const currentBlock = scene.blocks[editorMode.blockId];
        if (!currentBlock) {
            return;
        }
        const continuation = continuationCommandFor(currentBlock);
        if (!continuation) {
            commitTextEdit();
            startInsertAfter(editorMode.blockId, true);
            return;
        }
        // Read the live editor DOM (captures marks/chips not yet flushed to draft) before anything commits.
        const liveRuns = textInputRef.current?.getRuns();
        const draft = readTextDraft(editorMode.blockId);
        const value = liveRuns ? richRunsToPlain(liveRuns) : draft?.value ?? editorMode.value;
        const rich = liveRuns ?? draft?.rich ?? editorMode.rich;
        // Enter on a still-empty continuation row means "stop continuing", the way Enter on an empty list
        // item ends the list in a prose editor. Stacking another blank row of the same kind is never what
        // the author meant, so take the Backspace rung instead: the empty dialogue becomes the blank slot
        // that can turn into anything. Same keystroke, same result as backing out of the line by hand.
        if (value === "") {
            // An empty option ends the menu: the author has written the options they want and Enter
            // again is how a list ends. It goes (unless it is the menu's only one, which stays to be
            // named), and the caret opens after the menu. Backspace keeps the step-back.
            const menu = currentBlock.parentId ? scene.blocks[currentBlock.parentId] : null;
            if (currentBlock.kind === "nodeAction" && currentBlock.payload.action === "choiceOption"
                && currentBlock.childrenIds.length === 0 && menu) {
                if (menu.childrenIds.length > 1) {
                    recordTextEditHistoryOnce();
                    storyService.deleteBlock(storyId, sceneId, currentBlock.id);
                }
                freshContinuationRef.current = null;
                startInsertAfter(menu.id, true);
                return;
            }
            handleBackspaceAtEmptyStart();
            return;
        }
        // The session's one checkpoint, whether it was left here or by an earlier settle: an Enter
        // that ends a line is part of writing that line, and undoing it should take back both.
        recordTextEditHistoryOnce();
        const updatedPayload = updateTextPayload(currentBlock, value, rich);
        if (updatedPayload) {
            storyService.updateBlock(storyId, sceneId, currentBlock.id, updatedPayload);
        }
        const block = createBlock(continuation, "", dialogueSpeakerOf(currentBlock));
        if (!block) {
            return;
        }
        insertBlock(block, currentBlock.id, false, { recordHistory: false });
        freshContinuationRef.current = block.id;
        setEditorMode({ kind: "text", blockId: block.id, value: "", caret: "end" });
    }, [commitTextEdit, createBlock, editorMode, handleBackspaceAtEmptyStart, insertBlock, readTextDraft, recordTextEditHistoryOnce, scene, sceneId, startInsertAfter, storyId, storyService]);

    // Arrow navigation across the row boundary while editing text. The current line is committed first;
    // landing on a text row re-opens it for editing (caret at the near edge), landing on an action row
    // just selects it and hands focus back to the keyboard so plain arrows keep walking the list.
    const navigateFromTextEdit = useCallback((direction: "up" | "down" | "left" | "right", caretX?: number | null) => {
        if (editorMode.kind !== "text") {
            return;
        }
        const vertical = direction === "up" || direction === "down";
        // A horizontal arrow is the author stating a new column; a vertical one keeps the column it
        // already had, and only seeds it if this is the move that started the run.
        if (!vertical) {
            goalColumnRef.current = null;
        } else if (goalColumnRef.current === null && typeof caretX === "number") {
            goalColumnRef.current = caretX;
        }
        const goalX = vertical ? goalColumnRef.current : null;
        const currentIndex = rowIndexById.get(editorMode.blockId);
        // An untouched offered row is taken away by the commit; the row above stands in for it.
        const removed = commitTextEdit();
        const currentId = removed && currentIndex !== undefined
            ? visibleRows[currentIndex - 1]?.block.id ?? null
            : editorMode.blockId;
        if (currentIndex === undefined || currentId === null) {
            return;
        }
        const goingBack = direction === "up" || direction === "left";
        const target = visibleRows[goingBack ? currentIndex - 1 : currentIndex + 1];
        if (!target) {
            if (!goingBack) {
                // Past the last row - drop into a fresh insert slot so the author can keep writing downward.
                startInsertAfter(currentId, true);
            } else {
                setActiveBlockId(currentId);
                setSelectedBlockIds(new Set([currentId]));
                selectionAnchorRef.current = currentId;
                focusRoot();
            }
            return;
        }
        const targetBlock = target.block;
        setActiveBlockId(targetBlock.id);
        setSelectedBlockIds(new Set([targetBlock.id]));
        selectionAnchorRef.current = targetBlock.id;
        const caret: StoryCaretTarget = goalX === null
            ? (goingBack ? "end" : "start")
            : { goalX, line: goingBack ? "last" : "first" };
        if (!openRowForEditing(targetBlock, caret)) {
            caretWalkRef.current = vertical ? { blockId: targetBlock.id, goalX } : null;
            setEditorMode({ kind: "idle" });
            focusRoot();
        }
    }, [commitTextEdit, editorMode, focusRoot, openRowForEditing, rowIndexById, startInsertAfter, visibleRows]);

    /**
     * Bring the property editor onto the screen. Visibility only — no focus moves, so the caret and the
     * keyboard stay in the scene exactly where the gesture left them, and the author sees the row's
     * fields without losing the row.
     *
     * This is the one place that decides the rail is *on screen*; what it renders is decided elsewhere,
     * by the selection the tab publishes (see the rail effect in `StorySceneEditorTab`). Keeping the two
     * apart is deliberate: the rail following the selection must stay a silent, per-selection thing, or
     * arrow-keying down a scene would keep re-opening a panel the author closed. Revealing happens only
     * for a gesture that asks for it.
     */
    const revealInspectorPanel = useCallback(() => {
        uiService?.panels.show(PROPERTIES_PANEL_ID);
    }, [uiService]);

    /**
     * A selected non-text row was activated (Enter, the row menu's 打开检查器, a double-click). What
     * that does is {@link storyRowActivation}'s to say. (Collapse is inlined rather than calling
     * `toggleCollapsed`, which is declared later.)
     */
    const activateBlockForInspectorOrOp = useCallback((blockId: StoryBlockId) => {
        const block = scene?.blocks[blockId];
        if (!block) {
            return;
        }
        const activation = storyRowActivation(block, frozen);
        switch (activation.kind) {
            case "editLine":
                startLineEdit(block, activation.seed);
                return;
            case "inspector":
                setEditorMode({ kind: "inspector", blockId });
                if (activation.revealsPanel) {
                    revealInspectorPanel();
                }
                return;
            case "toggleFold":
                setCollapsedBlockIds(previous => {
                    const next = new Set(previous);
                    next.has(blockId) ? next.delete(blockId) : next.add(blockId);
                    return next;
                });
                return;
            case "insertInside":
                startInsertInside(blockId);
                return;
            case "nothing":
                return;
        }
    }, [frozen, revealInspectorPanel, scene, startInsertInside, startLineEdit]);

    /** Escape's inspector rung: close the property editor, keeping the row selected. */
    const closeInspector = useCallback(() => {
        setEditorMode(current => (current.kind === "inspector" ? { kind: "idle" } : current));
    }, []);

    // Enter on a selected-but-not-editing row: text rows open for editing (caret at the end); action rows
    // open their inspector (or their card-less operation); with nothing selected it falls back to a slot.
    const enterEditOrInspectorForActive = useCallback(() => {
        if (!scene || !activeBlockId) {
            if (!frozen) {
                startInsertAfter(null, true);
            }
            return;
        }
        const block = scene.blocks[activeBlockId];
        if (!block) {
            if (!frozen) {
                startInsertAfter(null, true);
            }
            return;
        }
        // Frozen: fall through to the inspector rather than doing nothing. Enter on a dialogue row is
        // how an author looks at what the row says, and the inspector is the read-only face of it -
        // opening a caret they cannot keep is the one outcome to avoid.
        if (isTextEditableBlock(block) && !frozen) {
            const segment = getTextSegment(block);
            setEditorMode({ kind: "text", blockId: activeBlockId, value: segment?.value ?? "", rich: segment?.rich, caret: "end" });
            return;
        }
        activateBlockForInspectorOrOp(activeBlockId);
    }, [activeBlockId, activateBlockForInspectorOrOp, frozen, scene, startInsertAfter]);

    /**
     * Open a row as text, caret at the end: F2 and the row menu's 以文本形式编辑 / Edit as text. `line` is
     * the row's own command line as it prints, which only the rows' line context can spell (see
     * `StoryCommandLineReader`); what each kind of row does is {@link storyRowLineEdit}'s to say.
     * Returns whether anything opened.
     */
    const editRowAsText = useCallback((blockId: StoryBlockId, line: string | null): boolean => {
        const block = scene?.blocks[blockId];
        if (!block) {
            return false;
        }
        const edit = storyRowLineEdit(block, line, frozen);
        if (edit.kind === "nothing") {
            return false;
        }
        setActiveBlockId(blockId);
        setSelectedBlockIds(new Set([blockId]));
        selectionAnchorRef.current = blockId;
        if (edit.kind === "text") {
            const segment = getTextSegment(block);
            setEditorMode({ kind: "text", blockId, value: segment?.value ?? "", rich: segment?.rich, caret: "end" });
            return true;
        }
        startLineEdit(block, edit.seed, Number.MAX_SAFE_INTEGER, edit.rewritesRow);
        return true;
    }, [frozen, scene, startLineEdit]);

    const commitNarrationFromInsert = useCallback((focusNext: boolean) => {
        if (editorMode.kind !== "insert" || slotDiscardedRef.current) {
            return;
        }
        if (!insertDraftRef.current.trim()) {
            setEditorMode({ kind: "idle" });
            return;
        }
        // A command (`/`, or `@` when the alias is on) or `#` line is never prose - it resolves to a
        // command, or it becomes an invalid row. This is reached on blur, which is the one caller that
        // does not already know what the line is; without the guard, clicking away from a half-typed
        // `/set` lands it as narration, which is the exact bug the Escape ladder was fixed to stop.
        if (isActionCommandLine(insertDraftRef.current, slashAtAlias) || insertDraftRef.current.startsWith("#")) {
            return;
        }
        const block = createBlock("narration", insertDraftRef.current);
        if (!block) {
            return;
        }
        insertBlock(block, editorMode.slot.afterBlockId, false, { target: editorMode.slot.target, replaceBlockId: editorMode.slot.replaceBlockId });
        if (focusNext) {
            startInsertAfter(block.id, true);
        }
    }, [createBlock, editorMode, insertBlock, slashAtAlias, startInsertAfter]);

    /**
     * Everything this editor is holding that no document has been told about yet.
     *
     * Two surfaces take typing and both keep it to themselves until something asks: the open row
     * (the settle above) and the open insert slot, whose prose has always been landed by leaving it
     * - `commitNarrationFromInsert` is what a blur runs, and it is deliberately the one that
     * refuses to land a half-typed command line as narration.
     *
     * Run wherever leaving is not a blur, and blur is the only thing this editor used to have:
     *
     *  - **Unmount.** Closing the tab removes the field from the document, and Chromium fires no
     *    blur for an element that is deleted while it has focus - so a tab closed mid-sentence took
     *    the sentence with it, and nothing anywhere said a line had been dropped.
     *  - **The workspace flush.** Closing the window, quitting, and launching Dev Mode all ask the
     *    renderer to write out everything it owes; see `SaveStatusService.registerPendingEdit`.
     */
    const settleOpenEditors = useCallback(() => {
        settleTextDraft();
        commitNarrationFromInsert(false);
    }, [commitNarrationFromInsert, settleTextDraft]);
    const settleOpenEditorsRef = useRef(settleOpenEditors);
    settleOpenEditorsRef.current = settleOpenEditors;

    // Through a ref, because these two run once for the life of the editor and the settle they must
    // run is the one built by the last render, not the first.
    useEffect(() => () => settleOpenEditorsRef.current(), []);
    useEffect(() => {
        if (!saveStatusService) {
            return;
        }
        return saveStatusService.registerPendingEdit(() => settleOpenEditorsRef.current());
    }, [saveStatusService]);

    const handleInsertValueChange = useCallback((value: string) => {
        const previous = insertDraftRef.current;
        // The stored value keeps the trigger the author typed ("@" or "/") - only parsing and
        // committing fold "@" onto "/" - so the slot shows the "@" they pressed.
        insertDraftRef.current = value;
        // Dismissal is one-shot: Escape keeps the menu shut only while the text stands still
        // (caret moves, clicks). The next actual edit clears the flag, and the chooser re-derives
        // from the value (see `insertChooserType`) - which is what lets a re-opened draft row have
        // its autocomplete back the moment the author starts fixing it, instead of never (the old
        // flag was one-way for the slot's whole life, so a returned-to line got no candidates).
        if (value === previous) {
            return;
        }
        setEditorMode(current => {
            if (current.kind !== "insert") {
                return current;
            }
            // Typing with nothing to strip must NOT produce a new mode object: returning `current`
            // is what makes React bail out, and that bail-out is the difference between a keystroke
            // costing one field's render and costing the whole document's. The declaration receipt
            // is one-shot the same way `chooserDismissed` is.
            if (current.chooserDismissed === undefined && current.confirmation === undefined) {
                return current;
            }
            return { ...current, chooserDismissed: undefined, confirmation: undefined };
        });
    }, []);

    /** Escape, first press: drop the candidates but keep the line and the caret. */
    const dismissInsertChooser = useCallback(() => {
        setEditorMode(current => current.kind !== "insert" ? current : { ...current, chooserDismissed: true });
    }, []);

    /** Escape, last press: an uncommitted slot never existed, so leaving it must not create anything. */
    const discardInsertSlot = useCallback((lineBack?: string) => {
        // Set before anything else: `focusRoot` blurs the slot synchronously, and the blur handler's job
        // is to commit prose. The `setEditorMode` below has not flushed by then, so that commit would
        // still see the slot and land the very line this is discarding. A ref is what the blur can read
        // in the same tick; state cannot.
        slotDiscardedRef.current = true;
        const rowId = editorMode.kind === "insert" ? editorMode.slot.replaceBlockId : undefined;
        // A character-scoped slot opened on top of a line the author was already writing, so its
        // Escape hands that line back rather than closing on an empty dialogue row nobody asked for.
        if (returnFromCharacterActionSlot()) {
            // The "・" an input method typed there goes back on the line as the text it was meant to be,
            // once the row's field is open again - and the row keeps taking it as text.
            if (lineBack && rowId) {
                inputMethodTriggerDeclinedRef.current = rowId;
                window.requestAnimationFrame(() => textInputRef.current?.insertText(0, lineBack));
            }
            return;
        }
        setEditorMode({ kind: "idle" });
        focusRoot();
    }, [editorMode, focusRoot, returnFromCharacterActionSlot]);

    /**
     * Escape on a slot with no menu open.
     *
     * A slot holding prose is a line the author has written: narration's Enter drops them into it,
     * it looks exactly like the narration row they just left, and Escape on that row commits. So
     * Escape lands the prose here too - the same thing a blur does - and leaves the new row selected.
     * Everything else Escape still throws away: an empty slot, a command or `#` line (the half-typed
     * `/set` the ladder exists to keep out of the script), a committed row reopened as its line,
     * and a character-scoped slot, which hands back the line it stood on.
     */
    const escapeInsertSlot = useCallback(() => {
        if (editorMode.kind !== "insert") {
            return;
        }
        const draft = insertDraftRef.current;
        const isProse = draft.trim() !== ""
            && !isActionCommandLine(draft, slashAtAlias)
            && !draft.startsWith("#")
            && !editorMode.slot.rewritesRow
            && !editorMode.slot.characterScope
            && !editorMode.slot.speakerSwitch;
        if (!isProse) {
            discardInsertSlot();
            return;
        }
        commitNarrationFromInsert(false);
        // The commit's mode change has not flushed, so the blur `focusRoot` causes would still see
        // the slot and land the same line a second time; this is the latch that blur reads.
        slotDiscardedRef.current = true;
        focusRoot();
    }, [commitNarrationFromInsert, discardInsertSlot, editorMode, focusRoot, slashAtAlias]);

    // An open insert slot is anchored to a row (insert after it, above it, or in place of it). If that
    // row leaves the visible set while the slot is open — the author toggled the "narrative only" filter
    // or collapsed the anchor's container — the slot has nowhere on screen to render and the editor is
    // stranded in an invisible insert state. Close it so the surface is never stuck where the author
    // cannot see it. A replace slot (a re-opened draft row) renders in place of `replaceBlockId`,
    // so that row is its anchor and must be checked directly — its draft row is invalid, so the narrative
    // filter hides it while the slot is open. A top-of-scene slot (no anchor row) is left alone.
    useEffect(() => {
        if (editorMode.kind !== "insert") {
            return;
        }
        const anchorId = editorMode.slot.replaceBlockId ?? editorMode.slot.target?.beforeBlockId ?? editorMode.slot.afterBlockId;
        if (anchorId && !rowIndexById.has(anchorId)) {
            discardInsertSlot();
        }
    }, [editorMode, rowIndexById, discardInsertSlot]);

    /**
     * Commit the line as an invalid row: it did not resolve to anything, and the author's text is too
     * expensive to throw away and too wrong to quietly turn into prose. The build refuses these, so
     * nothing here can ship by accident.
     */
    const commitInvalidFromInsert = useCallback(() => {
        if (editorMode.kind !== "insert" || !uuidService) {
            return;
        }
        // Canonicalize before it lands: an "@" trigger is a per-user input convenience, so the persisted
        // source keeps the "/" form every reader (and the build) understands, whatever this author's
        // alias setting is. An abbreviated verb is the same kind of convenience and is spelled out for
        // the same reason.
        const source = toCanonicalCommandLine(settleAbbreviation(insertDraftRef.current), slashAtAlias);
        if (!source.trim()) {
            setEditorMode({ kind: "idle" });
            return;
        }
        const block: StoryBlock = {
            id: uuidService.generate(),
            kind: "invalid",
            parentId: null,
            childrenIds: [],
            payload: { source },
        };
        insertBlock(block, editorMode.slot.afterBlockId, false, { target: editorMode.slot.target, replaceBlockId: editorMode.slot.replaceBlockId });
        startInsertAfter(block.id, true);
    }, [editorMode, insertBlock, settleAbbreviation, slashAtAlias, startInsertAfter, uuidService]);


    // Backspace on an empty insert slot: dismiss the blank line - taking the row it stands in for, when
    // it stands in for one - and step back onto the row above it, re-entering it for editing when it
    // holds text, so the demote ladder keeps walking upward.
    const handleInsertBackspaceEmpty = useCallback(() => {
        if (editorMode.kind !== "insert") {
            return;
        }
        // Backspacing the trigger away is "never mind" said one key at a time, so the ladder's next
        // rung is the dialogue row the slot covers — not the row above it, which is where the generic
        // step-back would land while that dialogue row still sits between the two.
        if (returnFromCharacterActionSlot()) {
            return;
        }
        // A slot standing *in place of* a row - the Backspace demote's blank line, or a draft row whose
        // text the author has just cleared - still has that row underneath it, uncommitted and intact.
        // This press is what finally removes it: the ladder's last rung. Without it the slot would only
        // close, handing back the row the previous press emptied, and Backspace would loop instead of
        // finishing. One `recordHistory` here, so the row comes back whole on `Mod+Z`.
        const replacedId = editorMode.slot.replaceBlockId;
        if (replacedId && storyService && storyId && sceneId && scene?.blocks[replacedId]) {
            recordHistory();
            storyService.deleteBlock(storyId, sceneId, replacedId);
        }
        const afterId = editorMode.slot.afterBlockId;
        const afterBlock = afterId ? scene?.blocks[afterId] : null;
        if (afterId) {
            setActiveBlockId(afterId);
            setSelectedBlockIds(new Set([afterId]));
            selectionAnchorRef.current = afterId;
        }
        if (afterBlock && openRowForEditing(afterBlock, "end")) {
            return;
        }
        setEditorMode({ kind: "idle" });
        focusRoot();
    }, [editorMode, focusRoot, openRowForEditing, recordHistory, returnFromCharacterActionSlot, scene, sceneId, storyId, storyService]);

    // The scene this editor is on, what is open in it and the insert it would make, as of the latest
    // draw: a plugin block that arrives a moment after it was asked for is placed by these, not by
    // the draw that asked.
    const insertBlockRef = useRef(insertBlock);
    insertBlockRef.current = insertBlock;
    const sceneKeyRef = useRef("");
    sceneKeyRef.current = `${storyId ?? ""}\n${sceneId ?? ""}`;
    const drawnRef = useRef({ editorMode, scene });
    drawnRef.current = { editorMode, scene };
    const pluginBlockWaitRef = useRef<BlockWait | null>(null);
    pluginBlockWaitRef.current ??= createBlockWait();
    // With the tab gone there is nowhere for a block still on its way to go.
    useEffect(() => () => pluginBlockWaitRef.current?.cancel(), []);

    /**
     * Build a block from a plugin-registered story action and hand it to `place`. The
     * registration's createBlock output is normalized defensively (fresh tree linkage) so a
     * misbehaving plugin cannot corrupt the scene's block graph.
     *
     * True when the action took the request. Its block is usually placed before this returns; the
     * block of a plugin that runs in a frame of its own arrives a moment later (see
     * `blockLater`), and is placed then, if the editor is still on the scene it was asked for and
     * `stillWanted` says the place it was asked for still stands.
     */
    const placePluginActionBlock = useCallback((
        actionId: string,
        initialText: string | undefined,
        place: (block: StoryBlock) => void,
        stillWanted: () => boolean,
    ): boolean => {
        const wait = pluginBlockWaitRef.current;
        if (!storyService || !uuidService || !wait) {
            return false;
        }
        if (wait.isExpecting(actionId)) {
            return true;
        }
        const registration = storyService.getPluginAction(actionId);
        if (!registration) {
            uiService?.notifications.warning(`Story action is not available: ${actionId}`);
            return false;
        }
        const normalize = (block: StoryBlock): StoryBlock => {
            if (!block || typeof block !== "object" || typeof block.id !== "string" || !block.id.trim() || typeof block.kind !== "string") {
                throw new Error("createBlock must return a story block");
            }
            return {
                ...block,
                parentId: null,
                childrenIds: Array.isArray(block.childrenIds) ? block.childrenIds : [],
            };
        };
        const failed = (error: unknown): void => {
            const reason = error instanceof BlockLaterTimeout
                ? translate("story.pluginActionNoAnswer")
                : error instanceof Error ? error.message : String(error);
            uiService?.notifications.error(translate("story.pluginActionFailed", { name: registration.label }), reason);
        };
        let block: StoryBlock;
        try {
            const made = registration.createBlock({
                generateId: () => uuidService.generate(),
                ...(initialText?.trim() ? { initialText } : {}),
            });
            if (isBlockLater(made)) {
                const askedOn = sceneKeyRef.current;
                wait.expect({
                    actionId,
                    block: Promise.resolve(made).then(normalize),
                    stillWanted: () => sceneKeyRef.current === askedOn && stillWanted(),
                    place,
                    failed,
                });
                return true;
            }
            block = normalize(made);
        } catch (error) {
            failed(error);
            return false;
        }
        place(block);
        return true;
    }, [storyService, uiService, uuidService]);

    /**
     * A typed line that names a plugin action by its first word, committed as that action with the
     * rest of the line as its text: `/rock rpsResult` lands Rock, Paper, Scissors with `rpsResult`.
     *
     * The menu offers commands only while the caret is on the command word, so a plugin action whose
     * params are the text after it could otherwise be reached only by picking it first - and then the
     * text was never typed. Read only after the line has failed to commit as a built-in command, and
     * never for a built-in's own word (see `findPluginActionsByCommandWord`).
     */
    const commitPluginActionFromInsert = useCallback((line: string): boolean => {
        if (editorMode.kind !== "insert" || !storyService) {
            return false;
        }
        const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(line);
        if (!match) {
            return false;
        }
        const [best] = findPluginActionsByCommandWord(storyService.listPluginActions().map(pluginActionToPaletteCommand), match[1]);
        if (!best) {
            return false;
        }
        const slot = editorMode.slot;
        const asked = committedSlot(slot, scene);
        return placePluginActionBlock(best.id, match[2] ?? "", block => {
            insertBlockRef.current(block, slot.afterBlockId, true, { target: slot.target, replaceBlockId: slot.replaceBlockId });
        }, () => slotStillStands(asked, drawnRef.current.editorMode, drawnRef.current.scene));
    }, [editorMode, placePluginActionBlock, scene, storyService]);

    /**
     * A speaker picked with `#` on an offered row replaces it with a row that is just as untaken:
     * leaving that one empty should take it away too.
     */
    const inheritOffer = useCallback((replacedId: StoryBlockId | undefined, nextId: StoryBlockId) => {
        if (replacedId && replacedId === freshContinuationRef.current) {
            freshContinuationRef.current = nextId;
        }
    }, []);

    /**
     * A speaker picked in front of a narration line (`#` typed at its start) is that line's speaker:
     * the row becomes dialogue where it stands, keeping its words, and the caret goes back to where
     * the `#` was typed. Returns false for every other slot, which builds a new row instead.
     */
    const giveNarrationASpeaker = useCallback((speaker: StoryDialogueSpeaker): boolean => {
        if (editorMode.kind !== "insert" || !editorMode.slot.speakerSwitch || !storyService || !storyId || !sceneId) {
            return false;
        }
        const blockId = editorMode.slot.replaceBlockId;
        const block = blockId ? scene?.blocks[blockId] : null;
        const payload = block ? narrationAsDialogue(block, speaker) : null;
        if (!blockId || !payload) {
            return false;
        }
        recordHistory();
        storyService.updateBlock(storyId, sceneId, blockId, payload);
        const text = getTextSegment({ ...block!, payload } as StoryBlock);
        setActiveBlockId(blockId);
        setSelectedBlockIds(new Set([blockId]));
        selectionAnchorRef.current = blockId;
        setEditorMode({ kind: "text", blockId, value: text?.value ?? "", rich: text?.rich, caret: "start" });
        return true;
    }, [editorMode, recordHistory, scene, sceneId, storyId, storyService]);

    const chooseCharacterForInsert = useCallback((characterId: string) => {
        if (editorMode.kind !== "insert" || giveNarrationASpeaker({ characterId })) {
            return;
        }
        const target = editorMode.slot.target;
        const replaceBlockId = editorMode.slot.replaceBlockId;
        // Empty, not the typed text: everything after `#` was the speaker query (see `chooserQuery`),
        // so reusing it as the body would put the speaker's own name in their first line.
        const block = createBlock("dialogue", "", { characterId });
        if (block) {
            insertBlock(block, editorMode.slot.afterBlockId, false, { target, replaceBlockId });
            inheritOffer(replaceBlockId, block.id);
            setEditorMode({ kind: "text", blockId: block.id, value: getTextSegment(block)?.value ?? "" });
        }
    }, [createBlock, editorMode, giveNarrationASpeaker, inheritOffer, insertBlock]);

    const commitCommandFromInsert = useCallback((value: string): boolean => {
        if (editorMode.kind !== "insert") {
            return false;
        }
        const line = parseCommandLine(value);
        if (line.kind !== "command" || !line.def) {
            return false;
        }
        // One gate, one path: parser issues and an unfilled required core block here, and
        // every command - paramless containers included - commits through its spec. The old paramless
        // fall-through to the menu path is gone with the dual behaviour it carried.
        if (!canCommit(line)) {
            return false;
        }
        const { args, issues } = resolveCommandLine(line, slotCommandContext);
        if (issues.length > 0) {
            return false;
        }
        const spec = getCommandSpec(line.def.commandId);
        if (!spec) {
            return false;
        }
        // A command that changes the scene writes no row (`/layer`): the scene takes the change, and
        // the line it was typed on closes behind it - a draft row it was typed over included.
        if (spec.editScene) {
            if (!scene || !uuidService) {
                return false;
            }
            const edit = spec.editScene(args, { generateId: () => uuidService.generate(), context: slotCommandContext, scene });
            if (!edit || !setSceneLayers(edit.layers)) {
                return false;
            }
            const replacedId = editorMode.slot.replaceBlockId;
            if (replacedId && storyService && storyId && sceneId && scene.blocks[replacedId]) {
                storyService.deleteBlock(storyId, sceneId, replacedId);
            }
            setSceneLayersCommitted(count => count + 1);
            setEditorMode({ kind: "idle" });
            focusRoot();
            return true;
        }
        // v6: a declaration builds a ROW like everything else - the row is the variable, so Enter's
        // visible result is the line itself, and the ordinary insert path (undo included) covers it.
        if (!spec.build || !uuidService) {
            return false;
        }
        // Where a follow-up row would go, measured BEFORE the commit: once the action block has taken
        // the replaced row's place, `scene` here is still the old one, so `insertBlock`'s own
        // after-a-row lookup would not find it and would fall back to the end of the scene. The
        // position is the replaced row's own — same parent, in front of whatever followed it.
        const scope = editorMode.slot.characterScope;
        const replacing = editorMode.slot.replaceBlockId ? scene?.blocks[editorMode.slot.replaceBlockId] : null;
        const followTarget = replacing
            ? (() => {
                const siblings = (replacing.parentId ? scene?.blocks[replacing.parentId]?.childrenIds : scene?.rootBlockIds) ?? [];
                const index = siblings.indexOf(replacing.id);
                return { parentId: replacing.parentId, beforeBlockId: index === -1 ? null : siblings[index + 1] ?? null };
            })()
            : null;
        const builtIds: string[] = [];
        const built = spec.build(args, {
            generateId: () => {
                const id = uuidService.generate();
                builtIds.push(id);
                return id;
            },
            context: slotCommandContext,
        });
        // A committed row opened as its line stays that row when the line still builds one of its
        // kind: what the author changed on the line goes into the row's own block, as an edit in the
        // inspector would, and the fields the line has no words for stay as they are.
        const rewritten = editorMode.slot.rewritesRow && replacing && rewritesRowInPlace(replacing, built) ? replacing : null;
        const block = rewritten
            ? rewriteRowFromLine({
                row: rewritten,
                before: toCanonicalCommandLine(editorMode.slot.rewritesRow!.line, slashAtAlias),
                built,
                commandId: line.def.commandId,
                builtIds,
                generateId: () => uuidService.generate(),
                context: slotCommandContext,
            })
            : built;
        const openInspector = opensInspectorAfterCommit(spec, block);
        let seeded: StoryBlock | null = null;
        if (rewritten) {
            rewriteRowInPlace(block, openInspector);
        } else {
            insertBlock(block, editorMode.slot.afterBlockId, openInspector, { target: editorMode.slot.target, replaceBlockId: editorMode.slot.replaceBlockId });
            seeded = scaffoldContainer(block, args.test?.kind === "expression" ? args.test.expression : undefined);
        }
        if (openInspector) {
            return true;
        }
        // A speaker with no line yet (`/say Alice`) lands the caret in the body, exactly as picking a
        // speaker after `#` does. A line that already carries its text moves on to the next row -
        // the command line never routes to the inspector, or it would stop the author mid-flow.
        if (isTextEditableBlock(block) && !args.text) {
            setEditorMode({ kind: "text", blockId: block.id, value: getTextSegment(block)?.value ?? "" });
            return true;
        }
        /**
         * Back into the paragraph the action was written from.
         *
         * A scoped slot opened on a line the author was writing AS this character, so the action is
         * an aside inside their run — and what follows an aside is the rest of what they were saying,
         * not the blank "narration / `@` / `#`" slot every other command commits into. Landing there
         * cost the author the speaker they already had and made the common shape (say something, do
         * something, say something) a three-step gesture instead of one continuous line.
         *
         * A command that builds a line of speech itself (`/say`) is excluded: it has already put the
         * author in a row of dialogue, and a second empty one under it continues nothing.
         */
        if (scope && followTarget && !isTextEditableBlock(block) && actionReturnsToParagraph(block, canAcceptChildren)) {
            const next = createBlock("dialogue", "", { characterId: scope.characterId });
            if (next) {
                // One undo step for the whole gesture: the command's own commit already recorded it.
                insertBlock(next, null, false, { target: followTarget, recordHistory: false });
                freshContinuationRef.current = next.id;
                setEditorMode({ kind: "text", blockId: next.id, value: "", caret: "end" });
                return true;
            }
        }
        /**
         * A container's next line belongs INSIDE it.
         *
         * `/菜单 你好` scaffolds its first option and `/if gold > 10` its first branch. Sending the
         * caret to a fresh slot after the container - what the generic path below did - drew that
         * slot between the header and its first child while the line actually committed after the
         * whole container: in a menu, pressing Enter looked like it had added a stray row somewhere
         * else, left the scaffolded option empty, and re-opened the slot under the header.
         *
         * A seeded option is a text row, so the caret goes into its label - the same place the
         * header's "+" puts it. A branch or a group has no text of its own, so the slot opens in its
         * body, which is where the first line of an if-body or a parallel block is written.
         */
        if (seeded && isTextEditableBlock(seeded)) {
            setEditorMode({ kind: "text", blockId: seeded.id, value: getTextSegment(seeded)?.value ?? "" });
            return true;
        }
        if (!rewritten) {
            const body = seeded && holdsAuthoredRows(seeded)
                ? seeded
                : !seeded && holdsAuthoredRows(block) ? block : null;
            if (body) {
                openInsertInside(body.id, body.id);
                return true;
            }
        }
        // A declaration's row IS its result, but the caret has already moved on to the fresh slot below,
        // so the receipt travels with that slot: `✓ @local gold 0 type=number`, fading on the next
        // keystroke. No toast — the ghost zone is the quietest place to say "it worked"
        // without stealing the line the author is about to type.
        //
        // The receipt IS the row's own line, off the same projection, so the two cannot drift — and
        // what it confirms is the reading rather than the typing: `/local gold 0` comes back carrying
        // the `type=number` the editor inferred. No lookups: a declaration names nothing outside
        // itself, which is also why this can run here rather than through the row's hook.
        const confirmation = block.kind === "declaration"
            ? projectStoryCommandLine(block, { character: noStoryRowCharacters })
            : null;
        startInsertAfter(block.id, true, confirmation
            ? `✓ ${toDisplayedCommandLine(confirmation.source, slashAtAlias ? ALT_ACTION_TRIGGER : ACTION_TRIGGER)}`
            : undefined);
        return true;
    }, [slotCommandContext, createBlock, editorMode, focusRoot, insertBlock, openInsertInside, rewriteRowInPlace, scaffoldContainer, scene, sceneId, setSceneLayers, slashAtAlias, startInsertAfter, storyId, storyService, uuidService]);

    /**
     * A pick from the slash menu. A spec command routes through the same commit path a typed line
     * takes - a paramless container (`/parallel`) lands in one keystroke, and one with a required
     * core never gets here (the menu completes its token instead, so the author fills the core).
     * Plugin actions keep their registration path.
     */
    const chooseCommand = useCallback((commandId: string) => {
        if (editorMode.kind !== "insert") {
            return;
        }
        const spec = getCommandSpec(commandId);
        if (spec) {
            commitCommandFromInsert(`/${spec.token}`);
            return;
        }
        // Strip the "/command " (or "@command ") prefix off the canonical line to keep the trailing text.
        const initialText = toCanonicalCommandLine(insertDraftRef.current, slashAtAlias).replace(/^\/\S*\s?/, "");
        const slot = editorMode.slot;
        const asked = committedSlot(slot, scene);
        placePluginActionBlock(commandId, initialText, block => {
            insertBlockRef.current(block, slot.afterBlockId, true, { target: slot.target, replaceBlockId: slot.replaceBlockId });
        }, () => slotStillStands(asked, drawnRef.current.editorMode, drawnRef.current.scene));
    }, [commitCommandFromInsert, editorMode, placePluginActionBlock, scene, slashAtAlias]);

    /**
     * Enter on a line with nothing on it: a blank row is written **where that line is**, and the line
     * the caret is on moves down to make room for it.
     *
     * This is what Enter does to an empty line in any text editor - the blank line is pushed up and
     * the caret stays on its own, still-empty line - and it is one rule for every empty line in the
     * editor, whether the caret got there by clearing a row (a slot standing on a blank row), by
     * Shift+Enter, or by the row's own `+`. Two earlier readings of it were wrong in opposite
     * directions: writing the new row BELOW the caret put the line the author was on above the line
     * they were typing on, and refusing to write one at all for a slot with no row under it made
     * Enter mean "never mind" on a line that was plainly a line.
     *
     * Escape remains the way out of a slot nobody typed in, and blur is deliberately not this path
     * (see {@link commitNarrationFromInsert}, which still writes nothing for an empty draft).
     */
    const commitBlankRowFromInsert = useCallback((): boolean => {
        if (editorMode.kind !== "insert" || !uuidService) {
            return false;
        }
        const slot = editorMode.slot;
        const covered = (slot.replaceBlockId ? scene?.blocks[slot.replaceBlockId] : null) ?? null;
        const block: StoryBlock = { id: uuidService.generate(), kind: "empty", parentId: null, childrenIds: [], payload: {} };
        if (covered) {
            // The caret's line is a row of its own, so the new one goes in FRONT of it and the slot
            // stays exactly where it was - on the same row, one position further down the scene. The
            // step-back anchor becomes the row just written, which is now the line above.
            insertBlock(block, null, false, { target: { parentId: covered.parentId, beforeBlockId: covered.id } });
            slotDiscardedRef.current = false;
            insertDraftRef.current = "";
            setActiveBlockId(covered.id);
            setEditorMode({
                kind: "insert",
                slot: { ...slot, afterBlockId: block.id, focusToken: Date.now() },
                initialValue: "",
            });
            window.requestAnimationFrame(() => insertInputRef.current?.focus());
            return true;
        }
        // The last line of a body does something else instead (see `emptyLineEnterAction`): nothing
        // is written. In an option it becomes the menu's next option; in any other block the slot
        // reopens after the block, one level out.
        const action = scene ? emptyLineEnterAction(scene, slot.target ?? getInsertionTargetAfter(scene, slot.afterBlockId)) : null;
        if (action?.kind === "option") {
            const option = createBlock("choiceOption");
            const menu = scene?.blocks[action.menuId];
            if (option && menu) {
                const index = menu.childrenIds.indexOf(action.optionId);
                insertBlock(option, null, false, { target: { parentId: menu.id, beforeBlockId: menu.childrenIds[index + 1] ?? null } });
                // An option nobody names is the editor's offer, taken away again if left empty.
                freshContinuationRef.current = option.id;
                setEditorMode({ kind: "text", blockId: option.id, value: "", caret: "end" });
                return true;
            }
        }
        if (action?.kind === "exit") {
            startInsertAfter(action.containerId, true);
            return true;
        }
        // A slot with no row beneath it: the blank line lands where the slot is drawn, and the slot
        // re-opens under it - which puts the new row above the caret, exactly as the branch above does.
        insertBlock(block, slot.afterBlockId, false, { target: slot.target });
        startInsertAfter(block.id, true);
        return true;
    }, [createBlock, editorMode, insertBlock, scene, startInsertAfter, uuidService]);

    /**
     * Enter / Shift+Enter with no candidate to take - the chooser was dismissed, or never opened.
     * The line has to stand on its own now: prose commits, a resolvable command commits, an empty line
     * commits as a blank row, and anything still wearing a `/` or `#` becomes an invalid row rather
     * than silently becoming prose.
     */
    const resolveInsertLine = useCallback(() => {
        if (editorMode.kind !== "insert") {
            return;
        }
        // A committed row reopened as its line and left as it was is that row, untouched - with a line
        // that no longer resolves included, or Enter would turn a row naming a deleted image into a
        // draft of its own text. The caret moves on, as it does from any other line.
        const { rewritesRow, replaceBlockId } = editorMode.slot;
        if (rewritesRow && replaceBlockId && insertDraftRef.current.trimEnd() === rewritesRow.line.trimEnd()) {
            startInsertAfter(replaceBlockId, true);
            return;
        }
        // A verb still in its abbreviated form - the author pressed Enter without finishing the word -
        // is spelled out before anything reads the line, so the command resolves and nothing lands
        // holding the abbreviation.
        const value = settleAbbreviation(insertDraftRef.current);
        insertDraftRef.current = value;
        if (!value.trim()) {
            // An empty line writes a blank row where it stands and carries the caret down with it.
            if (!commitBlankRowFromInsert()) {
                setEditorMode({ kind: "idle" });
            }
            return;
        }
        if (isActionCommandLine(value, slashAtAlias)) {
            // Parse and commit against the canonical "/" line; an "@" the author typed is only display.
            const canonical = toCanonicalCommandLine(value, slashAtAlias);
            if (!commitCommandFromInsert(canonical) && !commitPluginActionFromInsert(canonical)) {
                commitInvalidFromInsert();
            }
            return;
        }
        if (value.startsWith("#")) {
            // A `#` line only becomes dialogue by picking a speaker; there is nothing else to resolve.
            // In front of a narration line that means no speaker was picked, so the line goes back
            // as it was rather than being replaced by the `#` the author typed.
            const covered = editorMode.slot.speakerSwitch && editorMode.slot.replaceBlockId ? scene?.blocks[editorMode.slot.replaceBlockId] : null;
            if (covered?.kind === "nodeAction" && covered.payload.action === "narration" && returnFromCharacterActionSlot()) {
                return;
            }
            commitInvalidFromInsert();
            return;
        }
        commitNarrationFromInsert(true);
    }, [commitBlankRowFromInsert, commitCommandFromInsert, commitInvalidFromInsert, commitNarrationFromInsert, commitPluginActionFromInsert, editorMode, returnFromCharacterActionSlot, scene, settleAbbreviation, slashAtAlias]);

    /**
     * Pick a speaker that no Studio character backs. Valid, not a fallback: NLR's dialogue box only
     * displays the name its Character carries (see `speakerName`). Offering the typed name back as a
     * candidate is what removes "nothing matched" as a state the editor needs an answer for.
     */
    const chooseTempSpeakerForInsert = useCallback((speakerName: string) => {
        if (editorMode.kind !== "insert") {
            return;
        }
        const name = speakerName.trim();
        if (!name || giveNarrationASpeaker({ speakerName: name })) {
            return;
        }
        const target = editorMode.slot.target;
        const replaceBlockId = editorMode.slot.replaceBlockId;
        // Empty for the same reason as `chooseCharacterForInsert`: the post-`#` text was the name.
        const block = createBlock("dialogue", "", { speakerName: name });
        if (!block) {
            return;
        }
        insertBlock(block, editorMode.slot.afterBlockId, false, { target, replaceBlockId });
        inheritOffer(replaceBlockId, block.id);
        setEditorMode({ kind: "text", blockId: block.id, value: getTextSegment(block)?.value ?? "" });
    }, [createBlock, editorMode, giveNarrationASpeaker, inheritOffer, insertBlock]);

    /**
     * A pick from the sidebar. The sidebar lists SPECS, so this is the same build the typed
     * line runs - only with no args at all: `build({})` returns the command's default block (every
     * spec must survive empty args), and whatever the line would have said, including the
     * target, is bound in the inspector. That is what lets one `/show` entry stand under five subjects
     * instead of ten catalogue entries standing for one verb.
     */
    const createActionFromSidebar = useCallback((commandId: string) => {
        const spec = getCommandSpec(commandId);
        // `/layer` from the sidebar: a layer under the next free name, placed where the scene shows it.
        if (spec?.editScene) {
            if (commandId === "layer" && createSceneLayer()) {
                setSceneLayersCommitted(count => count + 1);
            }
            return;
        }
        if (!spec?.build || !uuidService) {
            // After the row the author is on. Once they have moved to another, or started on
            // something in this one, a row landing here would pull them away from it.
            placePluginActionBlock(
                commandId,
                undefined,
                block => insertBlockRef.current(block, activeBlockId, true),
                () => {
                    const open = drawnRef.current.editorMode;
                    return activeBlockIdRef.current === activeBlockId
                        && (open === editorMode || (open.kind === "idle" && editorMode.kind === "idle"));
                },
            );
            return;
        }
        const block = spec.build({}, { generateId: () => uuidService.generate(), context: commandContext });
        // Derived from the block, not from a list of command ids: a row the author types into opens for
        // typing, a card-less container (condition / its branches) opens nothing, everything else opens
        // the inspector - which is where an unbound target gets picked.
        const openInspector = !isTextEditableBlock(block) && hasInspector(block);
        insertBlock(block, activeBlockId, openInspector);
        scaffoldContainer(block);
        if (!openInspector && isTextEditableBlock(block)) {
            setEditorMode({ kind: "text", blockId: block.id, value: getTextSegment(block)?.value ?? "" });
        }
    }, [activeBlockId, commandContext, createSceneLayer, editorMode, insertBlock, placePluginActionBlock, scaffoldContainer, uuidService]);

    /**
     * Point a dialogue row at a speaker: a real character, a bare name, or nobody.
     *
     * The two are mutually exclusive on purpose - a leftover `speakerName` under a real `characterId`
     * would silently win back if that character were ever deleted (see the payload's docs).
     */
    const setDialogueSpeaker = useCallback((block: StoryBlock, speaker: { characterId: string } | { speakerName: string } | null) => {
        if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
            return;
        }
        const { characterId: _id, speakerName: _name, ...rest } = block.payload;
        if (!speaker) {
            updateBlockPayloadFor(block.id, rest);
            return;
        }
        updateBlockPayloadFor(block.id, "characterId" in speaker
            ? { ...rest, characterId: speaker.characterId }
            : { ...rest, speakerName: speaker.speakerName });
    }, [updateBlockPayloadFor]);

    /**
     * Set where a dialogue group's speaker stands. The document always stays command lines
     * (P3): the dropdown is a declarative shell over `/show … at=` and `/move … at=`. Reading is the
     * appearance scan's job (`buildDialogueAppearances` tracks the placement + the block that set it);
     * writing rewrites that block's `at=` in place, or — when the character has no enter/move to edit —
     * authors a `/move <character> at=<pos>` above the group head. Both go through history like any edit.
     */
    const setDialogueGroupPosition = useCallback((head: StoryBlock, position: StoryStagePlacement, positionSourceId: StoryBlockId | null) => {
        if (!storyService || !storyId || !sceneId || !scene || !uuidService) {
            return;
        }
        if (head.kind !== "nodeAction" || head.payload.action !== "dialogue" || !head.payload.characterId) {
            return;
        }
        const characterId = head.payload.characterId;
        const source = positionSourceId ? scene.blocks[positionSourceId] : undefined;
        if (source && source.kind === "action" && source.payload.action === "character") {
            // Rewrite the enter/move in place; updateBlockPayloadFor no-ops when the placement is unchanged.
            updateBlockPayloadFor(source.id, {
                ...source.payload,
                transform: applyPlacementToTransform(source.payload.transform, position) ?? source.payload.transform,
            });
            return;
        }
        const move = createBlockForCommand("characterMove", () => uuidService.generate());
        if (move.kind === "action" && move.payload.action === "character") {
            move.payload.characterId = characterId;
            move.payload.transform = applyPlacementToTransform(move.payload.transform, position);
        }
        insertBlock(move, null, false, { target: { parentId: head.parentId, beforeBlockId: head.id } });
    }, [insertBlock, scene, sceneId, storyId, storyService, updateBlockPayloadFor, uuidService]);

    /**
     * Promote the name on a dialogue row to a real character: create it, rebind every line that used
     * the bare name, and reveal the character manager so the author can give it a face - but leave the
     * caret in the line they were writing. The manager is the destination for later, not for now.
     */
    const createCharacterFromSpeaker = useCallback((block: StoryBlock, name: string) => {
        const trimmed = name.trim();
        if (!characterService || !trimmed || block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
            return;
        }
        // The unscoped answer, because the first thing this does is mint a character document, and a
        // freeze that spares this story does not spare the cast. The picker's rung is greyed for the
        // same reason (`useCreateCharacterFreeze`), so what reaches here is a freeze that landed
        // after the menu was already open - and half of this landing is worse than none of it: the
        // row would point at a character the write boundary refused to write.
        if (frozenBeyondThisStory) {
            return;
        }
        const created = characterService.createCharacter(trimmed);
        const characterId = created.profile.getId();
        // Every other line already speaking as this name comes along; leaving them behind would fork
        // one speaker into two that merely look alike. All of them, this row included, are one write
        // through the story service: one revision, one save, and one undo step for this scene's rows.
        // A line in another scene is rebound by the same write and keeps its character on undo here,
        // as the character itself does.
        const edits = document ? promoteTempSpeakerEdits(document, trimmed, characterId) : [];
        const { characterId: _id, speakerName: _name, ...rest } = block.payload;
        const own = { blockId: block.id, payload: { ...rest, characterId } as StoryBlock["payload"] };
        if (storyService && storyId && sceneId) {
            recordHistory();
            storyService.updateBlocks(storyId, [
                ...edits.filter(entry => entry.blockId !== block.id),
                { sceneId, ...own },
            ]);
        }
        uiService?.panels.show(CHARACTERS_PANEL_ID);
        setEditorMode({ kind: "text", blockId: block.id, value: getTextSegment(block)?.value ?? "", caret: "end" });
    }, [characterService, document, frozenBeyondThisStory, recordHistory, sceneId, storyId, storyService, uiService]);

    /**
     * The rows among `blockIds` that speak as ONE unresolved speaker, and which speaker that is.
     *
     * Narrowing to a single speaker is what keeps the repair from merging people. A selection may
     * hold lines by several speakers none of whom resolve - a chapter pasted in from another
     * project usually does - and binding all of them to one character would silently make them the
     * same person. `anchorBlockId` is the row the menu was opened on: if it is itself broken its
     * speaker decides, which is what makes the gesture read as "this speaker". Otherwise the rows
     * have to agree among themselves, and a selection spanning two broken speakers offers nothing
     * rather than guessing which one was meant.
     */
    const unresolvedSpeakerRowIds = useCallback((
        blockIds: readonly StoryBlockId[],
        anchorBlockId?: StoryBlockId | null,
    ): StoryBlockId[] => {
        if (!document || blockIds.length === 0) {
            return [];
        }
        const rows = collectUnresolvedSpeakerRows(document, blockIds, knownCharacterIds);
        return narrowToOneUnresolvedSpeaker(rows, anchorBlockId).map(row => row.blockId);
    }, [document, knownCharacterIds]);

    /**
     * Bind the unresolved speakers on an explicit set of rows to a character that already exists.
     *
     * The counterpart to {@link createCharacterFromSpeaker}, and the scope is where they differ:
     * creating a character is the author naming someone new, so every line already speaking as that
     * name follows it. A repair is not - it reaches lines the author is looking at and no others,
     * which after pasting a chapter in from another project is the difference between fixing that
     * chapter and rewriting the ones around it.
     */
    const bindSpeakerForRows = useCallback((blockIds: readonly StoryBlockId[], characterId: string) => {
        if (!document || !sceneId) {
            return;
        }
        const edits = rebindSpeakersInBlocks(document, blockIds, characterId, knownCharacterIds)
            .filter(edit => edit.sceneId === sceneId)
            .map(edit => ({ blockId: edit.blockId, payload: edit.payload }));
        updateBlockPayloads(edits);
    }, [document, knownCharacterIds, sceneId, updateBlockPayloads]);

    /**
     * Say every selected line as one speaker - a character, or a name with no character behind it.
     *
     * The widest of the three speaker gestures and the only one that reaches rows whose speaker was
     * already fine: this is the author changing their mind about who is talking, not repairing a
     * binding that broke. The two narrower ones stay as they are ({@link bindSpeakerForRows} for a
     * paste to repair, {@link createCharacterFromSpeaker} for a name becoming somebody).
     *
     * Rows in the selection that are not lines of speech are left alone rather than refused - a
     * selection dragged down the list holds actions too, and the gesture is about the lines in it.
     */
    const setSpeakerForRows = useCallback((blockIds: readonly StoryBlockId[], speaker: StoryDialogueSpeaker) => {
        if (!document || !sceneId) {
            return 0;
        }
        const edits = setSpeakerOnBlocks(document, blockIds, speaker)
            .filter(edit => edit.sceneId === sceneId)
            .map(edit => ({ blockId: edit.blockId, payload: edit.payload }));
        // Narration in the selection is a line with no speaker yet, so it takes this one too and
        // becomes dialogue - in the same revision, so one undo step brings every row back.
        for (const blockId of blockIds) {
            const block = scene?.blocks[blockId];
            const payload = block ? narrationAsDialogue(block, speaker) : null;
            if (payload) {
                edits.push({ blockId, payload });
            }
        }
        updateBlockPayloads(edits);
        return edits.length;
    }, [document, scene, sceneId, updateBlockPayloads]);


    /**
     * Where a Shift range starts, for this render.
     *
     * The anchor is the last row picked *without* Shift, which is not the same row as `activeBlockId`:
     * the active row is the head of the range and every press moves it, Shift presses included. A run
     * of Shift+clicks has to range from one fixed place — that is what lets the second one shrink the
     * range the first one made instead of growing a new one from wherever the first one ended.
     *
     * Falls back to the active row when the anchor has left the screen (its row was deleted, or the
     * row filter hid it), because a range reaching back to a row the author cannot see is not the
     * range they asked for. The active row is kept visible by the filter, so it is always a real one.
     */
    const resolveSelectionAnchor = useCallback((): StoryBlockId | null => {
        const anchorId = selectionAnchorRef.current;
        return anchorId && rowIndexById.has(anchorId) ? anchorId : activeBlockId;
    }, [activeBlockId, rowIndexById]);

    /**
     * `intent` says what the page should do about landing here; its default is the whole of why a
     * click no longer scrolls. A press carries an event, and a press is the author pointing at a row
     * they can already see — moving the page for it takes the row out from under a gesture that is
     * still in flight, which is how clicking the last visible line used to end in a range selection
     * across whatever slid up to meet the cursor. Without an event this is the editor moving its own
     * cursor (the play head following the running game), which is a step like any other.
     */
    const selectRow = useCallback((blockId: StoryBlockId, event?: MouseEvent, intent?: StoryRevealIntent) => {
        revealWith(blockId, { kind: "row", blockId }, intent ?? (event ? "none" : "step"));
        // Bumped on every select gesture, including one that lands on the row already active. The right
        // rail follows the selection, and something else in the app (clicking an asset) may have taken
        // the rail since the last time this row was picked — without a revision, re-clicking it would
        // change no state at all and the rail would stay on the asset.
        setSelectionRevision(revision => revision + 1);
        // Shift extends from the anchor and leaves it where it is; every other press re-anchors on the
        // row it landed on. See {@link resolveSelectionAnchor} for why the anchor is not the row that
        // happened to be active before this press.
        const anchorBlockId = resolveSelectionAnchor();
        if (!(event?.shiftKey && anchorBlockId)) {
            selectionAnchorRef.current = blockId;
        }
        setActiveBlockId(blockId);
        setSelectedBlockIds(previous => nextRowSelection({ previous, rows: visibleRows, anchorBlockId, blockId, event }));
    }, [resolveSelectionAnchor, revealWith, visibleRows]);

    /**
     * The `mousedown` half of a row's press. See {@link pressSelectsRow} for why the row needs two
     * handlers and why only one of them may select.
     */
    const beginDragSelection = useCallback((blockId: StoryBlockId, event: MouseEvent) => {
        if (!pressSelectsRow(event)) {
            return;
        }
        // Pointing at a column states it: whatever vertical run was in flight is over.
        goalColumnRef.current = null;
        selectRow(blockId, event);
        // A modified press has already said everything it means - toggle this row, extend the range to
        // it - so it stops here rather than also arming a row-range drag, which would replace that
        // answer with a range on the press's first stray mousemove. See {@link isPlainRowPress}.
        if (!isPlainRowPress(event)) {
            return;
        }
        // Pressing on a row's own text starts a *text* selection, not a row-range drag: let the
        // browser select natively and read the author's intent off the mouseup (a plain click leaves
        // the row selected; a real selection opens the row for editing with that selection intact).
        const textEl = event.target instanceof HTMLElement
            ? event.target.closest<HTMLElement>("[data-story-row-text]")
            : null;
        if (textEl) {
            textSelectRef.current = { blockId, textEl };
            return;
        }
        dragSelectPointerRef.current = { x: event.clientX, y: event.clientY };
        dragSelectOriginRef.current = { x: event.clientX, y: event.clientY };
        dragSelectionStartRef.current = blockId;
        setDragSelectActive(true);
        // Deliberately NOT starting the edge auto-scroll here. It used to start on the press, which
        // made the bottom-most visible row very nearly unclickable: a press within 64px of the bottom
        // edge began scrolling at up to 18px a frame before the pointer had moved at all, and the rows
        // sliding up past a stationary cursor were taken as a drag across them. Measured: pressing one
        // line and releasing it ~100ms later moved the page 106px and left four rows selected — which
        // is what "clicking the last visible line scrolls and selects something else" was.
        //
        // The auto-scroll belongs to the drag, and there is no drag until the pointer has left
        // `dragSelectOriginRef` by the deadzone. The mousemove handler starts it then.
    }, [selectRow]);

    /**
     * The `click` half of the same press, and the only one that runs when {@link beginDragSelection}
     * declined - a press that landed on a field or a button inside the row, which still has to leave
     * the row selected. Asking the event rather than remembering what the mousedown did is deliberate:
     * a press that ends outside the row produces no click at all, so a "handled" flag set on the way
     * down would still be set on the way into the *next* gesture and would swallow it.
     */
    const selectRowFromClick = useCallback((blockId: StoryBlockId, event: MouseEvent) => {
        if (!clickSelectsRow(event)) {
            return;
        }
        selectRow(blockId, event);
    }, [selectRow]);

    /** Editing the text moves the caret by intent, which ends any vertical run. See {@link goalColumnRef}. */
    const resetGoalColumn = useCallback(() => {
        goalColumnRef.current = null;
    }, []);

    const extendDragSelection = useCallback((blockId: StoryBlockId) => {
        if (dragSelectActive && dragSelectionStartRef.current) {
            // Under the pointer, and the drag owns the page while it lasts. See `extendDragSelectionAtPoint`.
            revealWith(blockId, { kind: "row", blockId }, "none");
            setSelectedBlockIds(selectRange(visibleRows, dragSelectionStartRef.current, blockId));
            setActiveBlockId(blockId);
        }
    }, [dragSelectActive, revealWith, visibleRows]);

    const toggleCollapsed = useCallback((blockId: StoryBlockId) => {
        setCollapsedBlockIds(previous => {
            const next = new Set(previous);
            next.has(blockId) ? next.delete(blockId) : next.add(blockId);
            return next;
        });
    }, []);

    /**
     * Left / Right on a selected container row: fold it, unfold it. The tree convention, and the only
     * keyboard path to folding a menu, a repeat or a group - their Enter opens the inspector, and the
     * chevron was mouse-only. Returns false when the key had nothing to do here.
     */
    const foldActiveRow = useCallback((direction: "collapse" | "expand"): boolean => {
        if (editorMode.kind !== "idle" || !activeBlockId || !scene || selectedBlockIds.size > 1) {
            return false;
        }
        const block = scene.blocks[activeBlockId];
        if (!block || block.childrenIds.length === 0 || !canAcceptChildren(block)) {
            return false;
        }
        const folded = collapsedBlockIds.has(block.id);
        if ((direction === "collapse") === folded) {
            return false;
        }
        toggleCollapsed(block.id);
        return true;
    }, [activeBlockId, collapsedBlockIds, editorMode.kind, scene, selectedBlockIds.size, toggleCollapsed]);

    /**
     * The prose paste the wizard is standing over, or null.
     *
     * Nothing has been written while this is set - not a row, not a character - so cancelling is
     * exactly "drop this", with no undo step and nothing to clean up.
     */
    const [pasteWizard, setPasteWizard] = useState<StoryPasteWizardRequest | null>(null);
    /** Bumped when a separator preset is saved or dropped; see {@link pasteMemory}. */
    const [pasteMemoryRevision, setPasteMemoryRevision] = useState(0);

    /**
     * Anything that takes focus off the open insert slot has to say so first: the slot commits its line
     * on blur, and a half-typed `/bg for` committed that way is an `invalid` row a production build
     * refuses to compile. `slotDiscardedRef` is the existing latch for "this slot's blur means nothing".
     */
    const suspendInsertSlotCommit = useCallback(() => {
        if (editorMode.kind === "insert") {
            slotDiscardedRef.current = true;
        }
    }, [editorMode]);

    /** Undo {@link suspendInsertSlotCommit} once nothing is stealing focus any more. */
    const resumeInsertSlotCommit = useCallback(() => {
        if (editorMode.kind === "insert") {
            slotDiscardedRef.current = false;
        }
    }, [editorMode]);

    const { copySelectionToClipboard, handlePaste, handleRowTextPaste, insertPastedBlocks, pastePlainFromWizard } = useStorySceneClipboardHandlers({
        storyService,
        uuidService,
        uiService,
        blueprintService,
        assetsService,
        fileSystemService,
        localizationService,
        voiceService,
        storyId,
        sceneId,
        scene,
        scenes: document?.scenes,
        characters,
        knownCharacterIds,
        projectPath,
        projectName: projectIdentity.name,
        projectIdentifier: projectIdentity.identifier,
        selectedBlockIds,
        activeBlockId,
        visibleRows,
        editorMode,
        insertInputRef,
        plainPasteRequestedRef,
        isFrozen: isFrozenNow,
        recordHistory,
        setActiveBlockId,
        setSelectedBlockIds,
        setEditorMode,
        requestPasteWizard: setPasteWizard,
        suspendInsertSlotCommit,
        resumeInsertSlotCommit,
        dismissInsertChooser,
    });

    const cancelPasteWizard = useCallback(() => {
        setPasteWizard(null);
        resumeInsertSlotCommit();
    }, [resumeInsertSlotCommit]);

    /** Close the wizard and paste its text the way `Ctrl+Shift+V` would have: lines, no speakers guessed. */
    const pastePasteWizardAsPlain = useCallback(() => {
        const request = pasteWizard;
        setPasteWizard(null);
        resumeInsertSlotCommit();
        if (request && !frozen) {
            pastePlainFromWizard(request);
        }
    }, [frozen, pasteWizard, pastePlainFromWizard, resumeInsertSlotCommit]);

    /**
     * Turn the wizard's plan into rows.
     *
     * Order matters and is the reason this lives here rather than in the modal: the characters the
     * author asked for are created FIRST, so `materializePastedRows` can bind their real ids, and the
     * mapping memory is written with those ids rather than with "create one" - otherwise importing
     * chapter two would create a second copy of every character chapter one made.
     *
     * `promoteTempSpeaker` is deliberately not used. It rebinds every matching temp speaker in the
     * whole document, and a paste must not silently rewrite rows the author was not looking at.
     *
     * `authoredMappings` is only what the author changed from the wizard's own defaults, so nothing
     * guessed is ever written to the per-project memory.
     */
    const confirmPasteWizard = useCallback((plan: PastePlan, authoredMappings: Record<string, SpeakerMappingTarget>) => {
        const request = pasteWizard;
        // Closed rather than left standing: a confirm that cannot run (the workspace froze under the
        // open dialog, a service went away on a project switch) must not leave the author pressing a
        // button that does nothing.
        //
        // Two freeze questions, because a paste is two writes and only one of them is this story.
        // The rows go into the document the scoped answer is about, so a live session on it may
        // paste; the characters the plan names go into the cast, which no partial freeze covers, so
        // that half is asked with no scope and only when the plan actually asks for one. The wizard
        // greys the target for the same reason, so a plan that still carries one is a dialog that
        // was open when the workspace changed underneath it.
        if (!request || !uuidService || !characterService || !storyService || !storyId || !sceneId
            || frozen
            || (plan.charactersToCreate.length > 0 && frozenBeyondThisStory)) {
            cancelPasteWizard();
            return;
        }
        try {
            const createdCharacterIds: Record<string, string> = {};
            for (const name of plan.charactersToCreate) {
                createdCharacterIds[name] = characterService.createCharacter(name).profile.getId();
            }
            const { blocks } = materializePastedRows(plan, {
                generateId: () => uuidService.generate(),
                createdCharacterIds,
            });
            recordHistory();
            insertPastedBlocks(blocks, request.target);
            // An open insert slot survives the wizard: its line is the author's, uncommitted, and
            // going idle here would drop it without ever writing it anywhere. Every other mode has
            // nothing in flight (a row being edited was committed by the modal taking focus).
            setEditorMode(current => (current.kind === "insert" ? current : { kind: "idle" }));
            rememberStoryPasteSpeakers(panelStateService, resolveMappingsForMemory(authoredMappings, createdCharacterIds));
            // The next paste in this session has to see what this one just decided - that is the whole
            // point of the memory, and the store is on disk rather than in state, so nothing else says so.
            setPasteMemoryRevision(revision => revision + 1);
        } finally {
            setPasteWizard(null);
            resumeInsertSlotCommit();
        }
    }, [cancelPasteWizard, characterService, frozen, frozenBeyondThisStory, insertPastedBlocks, panelStateService, pasteWizard, recordHistory, resumeInsertSlotCommit, sceneId, storyId, storyService, uuidService]);

    const savePasteSeparator = useCallback((name: string, choice: PasteSeparatorChoice) => {
        saveStoryPasteSeparator(panelStateService, name, choice);
        setPasteMemoryRevision(revision => revision + 1);
    }, [panelStateService]);

    const forgetPasteSeparator = useCallback((name: string) => {
        forgetStoryPasteSeparator(panelStateService, name);
        setPasteMemoryRevision(revision => revision + 1);
    }, [panelStateService]);

    // The memory lives on disk, not in React state, so a bump is what tells the open wizard that a
    // preset was just saved or dropped. Reading and writing it is not a project write and stays live
    // on a frozen workspace (see `storyPasteMemory`).
    const pasteMemory = useMemo(
        () => getStoryPasteMemory(panelStateService),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [panelStateService, pasteMemoryRevision],
    );

    const handleCopy = useCallback((event: ClipboardEvent<HTMLDivElement>) => {
        if (!isStoryEditorFocusActive()) {
            return;
        }
        copySelectionToClipboard(event);
    }, [copySelectionToClipboard, isStoryEditorFocusActive]);

    const handlePasteInEditor = useCallback((event: ClipboardEvent<HTMLDivElement>) => {
        if (!isStoryEditorFocusActive()) {
            return;
        }
        handlePaste(event);
    }, [handlePaste, isStoryEditorFocusActive]);

    /**
     * The one deletion path for rows, whatever pointed at them (keyboard selection,
     * a row's hover action, …): dedupes descendants of deleted containers, records
     * one history entry, and resets selection/edit state.
     */
    const deleteRows = useCallback(async (ids: string[], options?: { confirmMultiple?: boolean }) => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return;
        }
        if (ids.length === 0) {
            return;
        }
        if (options?.confirmMultiple && ids.length > 1) {
            if (!uiService) {
                return;
            }
            const confirmed = await uiService.showConfirm(
                translate("story.bulkDelete.confirm", { count: ids.length }),
                translate("story.bulkDelete.detail"),
            );
            if (!confirmed) {
                return;
            }
        }
        const roots = filterOutSelectedDescendants(scene, ids);
        if (roots.length === 0) {
            return;
        }
        // Which row to land on, computed against the tree *before* it changes.
        const focusTargetId = nextSelectionAfterDelete(scene, visibleRows, roots);
        recordHistory();
        // One operation for the whole selection. A run of single deletes draws every intermediate
        // document on everybody else's screen, and leaves the author walking back through the rows
        // one press at a time.
        storyService.deleteBlocks(storyId, sceneId, roots);
        setEditorMode({ kind: "idle" });
        if (focusTargetId) {
            // Select it (not edit it): a delete is a row operation, so staying in row-selection keeps
            // the arrows walking the list. Refocus the root or the keybindings have nothing to fire on.
            setActiveBlockId(focusTargetId);
            setSelectedBlockIds(new Set([focusTargetId]));
            selectionAnchorRef.current = focusTargetId;
            focusRoot();
        } else {
            setSelectedBlockIds(new Set());
            setActiveBlockId(null);
        }
    }, [focusRoot, recordHistory, scene, sceneId, storyId, storyService, uiService, visibleRows]);

    const deleteSelection = useCallback(async (options?: { confirmMultiple?: boolean }) => {
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        await deleteRows(ids, options);
    }, [activeBlockId, deleteRows, selectedBlockIds]);

    /**
     * `Backspace` on a selected row that is not being edited: the row becomes a blank line, rather
     * than being deleted. Pressing Backspace again on that blank line removes it for good, so a row
     * degrades to "blank line → gone" over two presses - the closure a text editor trained the author
     * to expect. `Delete` is untouched and still removes the row outright: the two keys stay two paths.
     *
     * **The blank line is committed, in place, immediately** (schema v20's `empty` row). That is the
     * whole point of it being a row rather than an open editor: the author gets a caret in it for free,
     * but Escape, a click elsewhere, closing the tab and reopening the project all leave the line
     * standing where the row was. A slot alone would have vanished on the first of those, and an empty
     * narration row - what stood here before - answered "clear this line" by naming it narration.
     *
     * The insert and the delete run under one `recordHistory` (`insertBlock`'s own), so a single
     * `Mod+Z` brings the original row back with its payload; the caret then sits in a slot that stands
     * in place of the blank row, so typing replaces it under one more entry rather than adding a
     * second line below it.
     *
     * Returns false when the rule does not apply (see {@link planRowBackspaceReplacement}), leaving
     * the caller to run the plain delete.
     */
    const replaceRowWithBlankLine = useCallback((): boolean => {
        if (!scene || !uuidService || editorMode.kind === "text" || editorMode.kind === "insert") {
            return false;
        }
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        const plan = planRowBackspaceReplacement(scene, ids);
        if (!plan) {
            return false;
        }
        // Read before the document moves: the row that will sit above the blank line is the one the
        // ladder's next Backspace steps back onto.
        const previousSiblingId = findPreviousSibling(scene, plan.replaceBlockId)?.id ?? null;
        const block: StoryBlock = { id: uuidService.generate(), kind: "empty", parentId: null, childrenIds: [], payload: {} };
        insertBlock(block, null, false, { target: plan.target, replaceBlockId: plan.replaceBlockId });
        selectionAnchorRef.current = block.id;
        // A slot standing in place of the row that was just written, so the author can type straight
        // into the line they cleared. Escape closes the slot and leaves the row: `replaceBlockId` only
        // deletes on commit, which is what makes "type something" replace the blank line instead of
        // stacking a second one under it.
        slotDiscardedRef.current = false;
        insertDraftRef.current = "";
        setEditorMode({
            kind: "insert",
            slot: {
                afterBlockId: previousSiblingId,
                focusToken: Date.now(),
                target: { parentId: plan.target.parentId, beforeBlockId: block.id },
                replaceBlockId: block.id,
            },
            initialValue: "",
        });
        window.requestAnimationFrame(() => insertInputRef.current?.focus());
        return true;
    }, [activeBlockId, editorMode, insertBlock, scene, selectedBlockIds, uuidService]);

    const indentSelection = useCallback((direction: "in" | "out") => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        const roots = filterOutSelectedDescendants(scene, ids);
        if (roots.length === 0) {
            return;
        }
        let recorded = false;
        const recordOnce = () => {
            if (!recorded) {
                recordHistory();
                recorded = true;
            }
        };
        for (const id of roots) {
            const block = scene.blocks[id];
            if (!block) continue;
            if (direction === "in") {
                const previous = findPreviousSibling(scene, id);
                // Not just "is it a container": a condition takes only branches and a choice only
                // options, so a line tabbed under either would build and then fail to compile.
                if (previous && canPlaceBlockUnder(previous, block)) {
                    recordOnce();
                    storyService.moveBlock(storyId, sceneId, id, { parentId: previous.id });
                    // Into a folded container the row would vanish into the fold, taking the
                    // selection with it; the container opens so the line stays where it can be seen.
                    setCollapsedBlockIds(current => {
                        if (!current.has(previous.id)) {
                            return current;
                        }
                        const next = new Set(current);
                        next.delete(previous.id);
                        return next;
                    });
                }
            } else if (block.parentId) {
                const parent = scene.blocks[block.parentId];
                const grandParentId = parent?.parentId ?? null;
                // A branch or an option outdented out of its condition / choice is the same broken
                // shape from the other side; it stays put.
                if (!canPlaceBlockUnder(grandParentId ? scene.blocks[grandParentId] : null, block)) {
                    continue;
                }
                const parentSiblings = grandParentId ? scene.blocks[grandParentId]?.childrenIds : scene.rootBlockIds;
                const beforeBlockId = parentSiblings?.[parentSiblings.indexOf(block.parentId) + 1] ?? null;
                recordOnce();
                storyService.moveBlock(storyId, sceneId, id, { parentId: grandParentId, beforeBlockId });
            }
        }
    }, [activeBlockId, recordHistory, scene, sceneId, selectedBlockIds, storyId, storyService]);

    /**
     * What Enter on the open slot does while it is empty, for its key hint (see `emptyLineEnterAction`).
     * A slot standing on a row of its own writes a blank row in front of it whatever its place, so it
     * has nothing to hint.
     */
    const insertSlotEnterAction = useMemo((): { kind: "option" } | { kind: "exit"; container: string } | null => {
        if (editorMode.kind !== "insert" || editorMode.slot.replaceBlockId || !scene) {
            return null;
        }
        const action = emptyLineEnterAction(scene, editorMode.slot.target ?? getInsertionTargetAfter(scene, editorMode.slot.afterBlockId));
        if (!action) {
            return null;
        }
        if (action.kind === "option") {
            return { kind: "option" };
        }
        const container = scene.blocks[action.containerId];
        const pill = container ? getContainerHeaderInfo(container)?.pill : undefined;
        return pill ? { kind: "exit", container: pill } : null;
    }, [editorMode, scene]);

    /**
     * Shift+Enter on a condition's branch: the next branch, not a line. The branch's own Enter already
     * writes into its body, so this is the one key left for "and otherwise" - the fallback under the
     * last branch, or an `else if` (see `planBranchBelow`). A fallback opens its body for the first
     * line; an `else if` opens its condition, which is the thing it still needs.
     */
    const addBranchBelow = useCallback((branchId: StoryBlockId): boolean => {
        if (!scene) {
            return false;
        }
        const plan = planBranchBelow(scene, branchId);
        if (!plan) {
            return false;
        }
        const block = createBlock("conditionBranch");
        if (!block || block.kind !== "control" || block.payload.control !== "conditionBranch") {
            return false;
        }
        block.payload.branch = plan.branch;
        ensureExpanded(plan.conditionId);
        insertBlock(block, null, false, { target: { parentId: plan.conditionId, beforeBlockId: plan.beforeBlockId } });
        if (plan.branch === "else") {
            openInsertInside(block.id, block.id);
        } else {
            setEditorMode({ kind: "idle" });
            setActiveBlockId(block.id);
            setSelectedBlockIds(new Set([block.id]));
            selectionAnchorRef.current = block.id;
            window.requestAnimationFrame(() => {
                window.dispatchEvent(new CustomEvent(STORY_EDIT_BRANCH_CONDITION_EVENT, { detail: { blockId: block.id } }));
            });
        }
        return true;
    }, [createBlock, ensureExpanded, insertBlock, openInsertInside, scene]);

    /** "Insert below" as both Shift+Enter and the row menu mean it: a line, or under a branch, a branch. */
    const insertBelowRow = useCallback((blockId: StoryBlockId | null) => {
        if (blockId && addBranchBelow(blockId)) {
            return;
        }
        startInsertAfter(blockId, true);
    }, [addBranchBelow, startInsertAfter]);

    /**
     * Shift+Enter's anchor: the last selected row in document order, not the active one. The active
     * row is the selection's head, which sits *above* its tail after Shift+ArrowUp - anchoring there
     * would drop the new row into the middle of the selection.
     */
    const startInsertAfterSelection = useCallback(() => {
        let last: StoryBlockId | null = null;
        for (const row of visibleRows) {
            if (selectedBlockIds.has(row.block.id)) {
                last = row.block.id;
            }
        }
        insertBelowRow(last ?? activeBlockId);
    }, [activeBlockId, insertBelowRow, selectedBlockIds, visibleRows]);

    const selectAllRows = useCallback(() => {
        setSelectedBlockIds(new Set(visibleRows.map(row => row.block.id)));
    }, [visibleRows]);

    const selectSingleRow = useCallback((blockId: StoryBlockId) => {
        setActiveBlockId(blockId);
        setSelectedBlockIds(new Set([blockId]));
        selectionAnchorRef.current = blockId;
    }, []);

    /**
     * Move the keyboard cursor onto the "add a row" line past the last row. No row stays active, so
     * Enter falls through to opening a blank insert slot (see {@link enterEditOrInspectorForActive}),
     * matching a click on the affordance.
     */
    const focusAddRow = useCallback(() => {
        // The one cursor position that is not a row, so it names itself as the thing to show: with no
        // active row to hang a request on, an unannotated move here would reveal nothing at all.
        revealWith(null, { kind: "addRow" }, "step");
        setActiveBlockId(null);
        setSelectedBlockIds(new Set());
        selectionAnchorRef.current = null;
        goalColumnRef.current = null;
        setAddRowFocused(true);
    }, [revealWith]);

    const moveActiveRowSelection = useCallback((direction: "up" | "down") => {
        // The add-row line sits one step past the last row in the keyboard order: Down off the bottom
        // lands on it, Up steps back onto the last row (nothing below it to reach with Down).
        if (addRowFocused) {
            if (direction === "up") {
                const last = visibleRows[visibleRows.length - 1];
                last ? selectSingleRow(last.block.id) : setAddRowFocused(false);
            }
            return;
        }
        if (visibleRows.length === 0) {
            // An empty scene has nothing but the add-row line to move onto.
            if (direction === "down") {
                focusAddRow();
            }
            return;
        }
        const currentIndex = activeBlockId ? rowIndexById.get(activeBlockId) ?? -1 : -1;
        if (direction === "down" && currentIndex === visibleRows.length - 1) {
            focusAddRow();
            return;
        }
        const nextIndex = currentIndex === -1
            ? (direction === "down" ? 0 : visibleRows.length - 1)
            : direction === "down"
                ? Math.min(visibleRows.length - 1, currentIndex + 1)
                : Math.max(0, currentIndex - 1);
        const next = visibleRows[nextIndex];
        // Take the walk, whatever happens next: it is good for one step only.
        const walk = caretWalkRef.current;
        caretWalkRef.current = null;
        if (next) {
            selectSingleRow(next.block.id);
            if (walk && walk.blockId === activeBlockId && editorMode.kind === "idle" && next.block.id !== activeBlockId) {
                const caret: StoryCaretTarget = walk.goalX === null
                    ? (direction === "up" ? "end" : "start")
                    : { goalX: walk.goalX, line: direction === "up" ? "last" : "first" };
                if (openRowForEditing(next.block, caret)) {
                    goalColumnRef.current = walk.goalX;
                } else {
                    // Another row without text: still walking.
                    caretWalkRef.current = { blockId: next.block.id, goalX: walk.goalX };
                }
            }
        }
    }, [activeBlockId, addRowFocused, editorMode.kind, focusAddRow, openRowForEditing, rowIndexById, selectSingleRow, visibleRows]);

    // Shift+Arrow - grow (or shrink) the selection between the anchor row and the moving head.
    const extendRowSelection = useCallback((direction: "up" | "down") => {
        if (visibleRows.length === 0) {
            return;
        }
        const anchorId = resolveSelectionAnchor();
        const headIndex = activeBlockId ? rowIndexById.get(activeBlockId) ?? -1 : -1;
        if (!anchorId || headIndex === -1) {
            moveActiveRowSelection(direction);
            return;
        }
        selectionAnchorRef.current = anchorId;
        const nextIndex = direction === "down"
            ? Math.min(visibleRows.length - 1, headIndex + 1)
            : Math.max(0, headIndex - 1);
        const head = visibleRows[nextIndex];
        if (!head) {
            return;
        }
        setSelectedBlockIds(selectRange(visibleRows, anchorId, head.block.id));
        setActiveBlockId(head.block.id);
    }, [activeBlockId, moveActiveRowSelection, resolveSelectionAnchor, rowIndexById, visibleRows]);

    const jumpRowSelection = useCallback((edge: "first" | "last") => {
        const row = edge === "first" ? visibleRows[0] : visibleRows[visibleRows.length - 1];
        if (row) {
            selectSingleRow(row.block.id);
        }
    }, [selectSingleRow, visibleRows]);

    const pageRowSelection = useCallback((direction: "up" | "down") => {
        if (visibleRows.length === 0) {
            return;
        }
        const currentIndex = activeBlockId ? rowIndexById.get(activeBlockId) ?? -1 : -1;
        const base = currentIndex === -1 ? (direction === "down" ? -1 : visibleRows.length) : currentIndex;
        const nextIndex = direction === "down"
            ? Math.min(visibleRows.length - 1, base + STORY_EDITOR_PAGE_ROWS)
            : Math.max(0, base - STORY_EDITOR_PAGE_ROWS);
        const row = visibleRows[nextIndex];
        if (row) {
            selectSingleRow(row.block.id);
        }
    }, [activeBlockId, rowIndexById, selectSingleRow, visibleRows]);

    // Alt+Arrow - step the selected rows over their neighbour, each staying among its own siblings (the
    // keyboard equivalent of drag-to-reorder). A selection moves whole, and only if all of it can: see
    // {@link planSelectionNudge} for why the run, not the row, is the unit that steps.
    const moveSelectedRows = useCallback((direction: "up" | "down") => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        const roots = filterOutSelectedDescendants(scene, ids);
        const plan = planSelectionNudge(scene, roots, direction);
        if (!plan) {
            return;
        }
        try {
            recordHistory();
            storyService.moveBlocks(storyId, sceneId, plan);
        } catch {
            /* move failed; nothing to surface */
            return;
        }
        // One row still becomes the whole selection, as it always did. A group stays selected, so
        // holding the shortcut walks it up the scene rather than dropping every row but one after the
        // first press.
        if (roots.length === 1) {
            selectSingleRow(roots[0]);
        } else {
            setSelectedBlockIds(new Set(roots));
        }
    }, [activeBlockId, recordHistory, scene, sceneId, selectSingleRow, selectedBlockIds, storyId, storyService]);

    // Cmd/Ctrl+D - duplicate the selected rows (with their subtrees, new ids) directly below the block.
    const duplicateSelection = useCallback(() => {
        if (!storyService || !uuidService || !storyId || !sceneId || !scene) {
            return;
        }
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        const roots = filterOutSelectedDescendants(scene, ids);
        if (roots.length === 0) {
            return;
        }
        const rootSet = new Set(roots);
        const orderedRoots = visibleRows.map(row => row.block.id).filter(blockId => rootSet.has(blockId));
        const anchorId = orderedRoots[orderedRoots.length - 1] ?? roots[roots.length - 1];
        recordHistory();
        const target = getInsertionTargetAfter(scene, anchorId);
        // Duplicating mints fresh textIds exactly as a paste does, so the copies would arrive
        // untranslated and unvoiced unless the units follow them. Collected before the clone, because
        // the source ids are what the project's languages and voice libraries are keyed by.
        const sourceTextIds = listBlockTextIds(collectSubtreeBlocks(scene, orderedRoots));
        const textIdMap = new Map<string, string>();
        const clones = cloneSerializedBlocks(
            orderedRoots.map(rootId => serializeBlockSubtree(scene, rootId)),
            () => uuidService.generate(),
            textIdMap,
        );
        // The duplicate's blueprints are copies: the rows it was made from are still here and still
        // own theirs, and a duplicate sharing them would change the original when its graph is edited.
        if (blueprintService) {
            giveCopiedRowsTheirBlueprints(listSerializedBlocks(clones), {
                blueprint: id => blueprintService.getBlueprintDocument().blueprints[id],
                namedByRows: () => true,
                copy: source => blueprintService.copyStoryActionBlueprint(source),
            }, "copy");
        }
        // One operation for the whole gesture, as the paste is: duplicating five rows is one act and
        // takes one press to undo.
        storyService.insertBlocks(storyId, sceneId, clones.flatMap(cloned => flattenSerializedClone(cloned, target)));
        const insertedIds: StoryBlockId[] = clones.map(cloned => cloned.block.id);
        if (insertedIds[0]) {
            setActiveBlockId(insertedIds[0]);
            setSelectedBlockIds(new Set(insertedIds));
            selectionAnchorRef.current = insertedIds[0];
        }
        setEditorMode({ kind: "idle" });
        // After the rows are in, and not awaited: the duplicate is complete without it, and the
        // translations and takes land in documents of their own. Nothing here reports success - a
        // duplicate that carried its languages and its recordings is what the author already expected.
        //
        // Translations before takes, in one chain rather than two: a take is a recording of the line
        // as the actor for that language reads it, which is the translation where there is one, so a
        // take that landed first would read as stale until its translation caught up.
        void (async () => {
            if (localizationService) {
                await carryTranslationsWithinProject(localizationService, isFrozenNow, sourceTextIds, textIdMap)
                    .catch(error => console.warn("[storyEditor] could not carry translations for the duplicated rows", error));
            }
            if (voiceService) {
                await carryVoiceWithinProject(voiceService, isFrozenNow, sourceTextIds, textIdMap)
                    .catch(error => console.warn("[storyEditor] could not carry takes for the duplicated rows", error));
            }
        })();
    }, [activeBlockId, blueprintService, isFrozenNow, localizationService, recordHistory, scene, sceneId, selectedBlockIds, storyId, storyService, uuidService, visibleRows, voiceService]);

    /**
     * The block ids a row operation acts on: the selection (deduped to roots so a container carries its
     * subtree), else the single active row. The one place the context-menu actions and the disable
     * toggle agree on "the rows this applies to".
     */
    const selectionRootIds = useCallback((): StoryBlockId[] => {
        if (!scene) {
            return [];
        }
        const ids = selectedBlockIds.size > 0 ? [...selectedBlockIds] : activeBlockId ? [activeBlockId] : [];
        return filterOutSelectedDescendants(scene, ids);
    }, [activeBlockId, scene, selectedBlockIds]);

    /**
     * Cut: the copy the author already has, and then the rows are gone.
     *
     * It fills the clipboard through the copy path rather than a second serialiser, so a cut puts
     * exactly what a copy does on the clipboard - which is what keeps it pasteable into another
     * scene, another project, another window, and after a restart. Same reason it is a `cut` event
     * and not a keybinding: copy and paste here are the browser's own clipboard events, and a third
     * gesture routed anywhere else would be a second clipboard for the same rows.
     *
     * The deletion is conditional on the copy having happened. `copySelectionToClipboard` cancels
     * the event exactly when it wrote a payload, so `defaultPrevented` is the one signal saying the
     * rows are somewhere else before they are taken out of here; without it a cut over a clipboard
     * that refused the write would be a delete the author cannot paste back.
     *
     * One undo step, not two: the deletion records the checkpoint, and the clipboard is not part of
     * the document, so Ctrl+Z brings the rows back while the clipboard still holds them.
     */
    const handleCut = useCallback((event: ClipboardEvent<HTMLDivElement>) => {
        if (!isStoryEditorFocusActive()) {
            return;
        }
        copySelectionToClipboard(event);
        if (!event.defaultPrevented) {
            return;
        }
        void deleteRows(selectionRootIds());
    }, [copySelectionToClipboard, deleteRows, isStoryEditorFocusActive, selectionRootIds]);

    /**
     * Send the selected rows to another scene, ids and all.
     *
     * The gesture the outline's drag and the row menu's "Move to scene" both end in, so both reach
     * {@link moveStoryRowsToScene} rather than the service directly - one place decides which undo
     * stack the step lands on and what the author is told.
     */
    const moveSelectionToScene = useCallback((targetSceneId: StorySceneId) => {
        if (!storyService || !storyId || !sceneId) {
            return;
        }
        const roots = selectionRootIds();
        if (roots.length === 0) {
            return;
        }
        const moved = moveStoryRowsToScene({
            storyService,
            ...(uiService ? { uiService } : {}),
            storyId,
            sourceSceneId: sceneId,
            targetSceneId,
            blockIds: roots,
        });
        if (moved > 0) {
            setEditorMode({ kind: "idle" });
            setSelectedBlockIds(new Set());
            setActiveBlockId(null);
        }
    }, [sceneId, selectionRootIds, storyId, storyService, uiService]);

    /**
     * Cut this scene in two at the selected row.
     *
     * The name is asked for rather than derived silently: a scene's name is what the author reads in
     * the outline for the rest of the project's life, and the split is the one moment they are
     * looking at the rows that belong to it. The offered name is numbered off this scene's.
     *
     * A jump is appended to this scene when it would otherwise have run off its own end - the engine
     * has no scene successor, so without it the rows that just moved would never play - and the
     * notification says so, because an appended row the author did not write must not be silent.
     */
    const splitSceneAtRow = useCallback(async (blockId: StoryBlockId) => {
        if (!storyService || !storyId || !sceneId || !scene || !document || !uiService) {
            return;
        }
        const plan = planSceneSplit(scene, blockId);
        if (!plan) {
            return;
        }
        // Refused rather than written and then reported. A scene is where the engine keeps the
        // stage, the labels and the scene variables, so anything the second half still needs from
        // the first would resolve to nothing the moment the two are separate scenes - and the author
        // would find out from a build, not from the gesture they just made.
        if (plan.ties.length > 0) {
            await uiService.showAlert(
                translate("story.structuralOps.splitScene.refused"),
                translate("story.structuralOps.splitScene.refusedDetail", {
                    // Joined the way the interface language writes a list: 、 in Chinese and Japanese.
                    names: i18nStore.getTranslator().formatList(plan.ties.map(tie => describeCutTie(tie, characters)), { style: "narrow" }),
                }),
            );
            return;
        }
        const name = await createInputDialog(uiService).show({
            title: translate("story.structuralOps.splitScene.title"),
            description: translate("story.structuralOps.splitScene.description"),
            placeholder: translate("story.structuralOps.splitScene.placeholder"),
            initialValue: nextSceneName(document, scene.name),
            required: true,
            maxLength: 120,
        });
        if (!name) {
            return;
        }
        const result = storyService.splitScene(storyId, sceneId, blockId, name, {
            scopeId: storySceneHistoryScope(storyId, sceneId),
        });
        if (!result) {
            uiService.showNotification(translate("story.structuralOps.moveRows.refused"), "warning");
            return;
        }
        const done = translateN("story.structuralOps.splitScene.done", result.movedRowCount, {
            count: result.movedRowCount,
            scene: name,
        });
        uiService.showNotification(
            result.jumpAdded ? `${done} · ${translate("story.structuralOps.splitScene.jumpAdded")}` : done,
            "success",
        );
        setEditorMode({ kind: "idle" });
        setSelectedBlockIds(new Set());
        setActiveBlockId(null);
    }, [document, scene, sceneId, storyId, storyService, uiService]);

    /**
     * Toggle the compiled-out flag across the selection (schema v7). When every targeted root is already
     * disabled it enables them, so the one menu action reads "Enable"; otherwise it disables. Undoable.
     */
    const toggleDisableSelection = useCallback(() => {
        if (!storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const roots = selectionRootIds();
        if (roots.length === 0) {
            return;
        }
        const nextDisabled = !roots.every(id => scene.blocks[id]?.disabled);
        recordHistory();
        roots.forEach(id => storyService.setBlockDisabled(storyId, sceneId, id, nextDisabled));
    }, [recordHistory, scene, sceneId, selectionRootIds, storyId, storyService]);

    /**
     * Open the slot at the end of the scene with `text` already in it and the caret after it - what a
     * key typed on the "add a row" line does, and what an empty scene's example lines do when clicked.
     */
    const startTrailingSlotWith = useCallback((text: string) => {
        startInsertAfter(null, false);
        insertDraftRef.current = text;
        setEditorMode(mode => (mode.kind === "insert" ? { ...mode, initialValue: text } : mode));
        // Chromium puts the caret at 0 on a textarea's first focus, so the next key would land in
        // front of the text; place it after (see `startCharacterActionSlot`).
        window.requestAnimationFrame(() => {
            const input = insertInputRef.current;
            if (input) {
                input.focus();
                input.setSelectionRange(text.length, text.length);
            }
        });
    }, [startInsertAfter]);

    const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
        if (!isStoryEditorFocusActive()) {
            return;
        }
        // The insert slot is the one text input this editor pastes *for* (see the root paste handler's
        // matching carve-out), so the no-wizard gesture has to reach it too - otherwise the caret being
        // in the slot silently turned `Ctrl+Shift+V` back into an ordinary paste, which opens the very
        // wizard it means to skip. The slot's own line is still never committed by that paste.
        if (isTextInputActive(insertInputRef.current)) {
            return;
        }
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "v") {
            plainPasteRequestedRef.current = true;
            return;
        }
        // The "add a row" line says "click or type": with the keyboard cursor on it, a printable key
        // opens the trailing slot with that character already in it - so `/` there starts a command
        // and a letter starts a line, exactly as if the slot had been open. An input method's first
        // key is left alone; it composes into whatever has focus, and that is not this line.
        if (
            addRowFocused
            && editorMode.kind === "idle"
            && !event.ctrlKey && !event.metaKey && !event.altKey
            && event.key.length === 1 && event.key.trim() !== ""
            && !event.nativeEvent.isComposing && event.keyCode !== 229
        ) {
            event.preventDefault();
            startTrailingSlotWith(event.key);
        }
    }, [addRowFocused, editorMode.kind, isStoryEditorFocusActive, startTrailingSlotWith]);

    /**
     * A drag has picked `blockId` up: report which rows are coming with it, and remember them.
     *
     * Grabbing a row that is part of the selection drags the whole selection — the same rows delete,
     * duplicate and disable act on. Grabbing anything else drags that row alone and leaves the
     * selection where it is; the drop will select what it moved.
     */
    const beginBlockDrag = useCallback((blockId: StoryBlockId): StoryBlockId[] => {
        const group = selectedBlockIds.has(blockId) ? selectionRootIds() : [blockId];
        dragGroupRef.current = group.length > 0 ? group : [blockId];
        return dragGroupRef.current;
    }, [selectedBlockIds, selectionRootIds]);

    const endBlockDrag = useCallback(() => {
        dragGroupRef.current = [];
    }, []);

    /**
     * Drop: move everything the drag picked up to where the pointer let go, as one undoable step, and
     * leave it selected so the author can carry on moving it.
     */
    const moveDraggedBlocksToSortablePosition = useCallback((draggedBlockId: StoryBlockId, targetBlockId: StoryBlockId) => {
        const movingIds = dragGroupRef.current.length > 0 ? dragGroupRef.current : [draggedBlockId];
        dragGroupRef.current = [];
        if (draggedBlockId === targetBlockId || !storyService || !storyId || !sceneId || !scene) {
            return;
        }
        const plan = planBlockGroupMove(scene, movingIds, draggedBlockId, targetBlockId);
        if (!plan) {
            return;
        }
        try {
            recordHistory();
            storyService.moveBlocks(storyId, sceneId, [plan]);
            // The author dropped it here; they are looking at where they dropped it. dnd-kit has its
            // own auto-scroll for a drag that reaches an edge, and that one is the author's too.
            revealWith(draggedBlockId, { kind: "row", blockId: draggedBlockId }, "none");
            setActiveBlockId(draggedBlockId);
            setSelectedBlockIds(new Set(plan.blockIds));
        } catch {
            /* move failed; nothing to surface */
        }
    }, [recordHistory, revealWith, scene, sceneId, storyId, storyService]);

    return {
        context, isInitialized, document, documentForRows, scene, loading,
        activeBlockId, selectedBlockIds, collapsedBlockIds, editorMode, addRowFocused, selectionRevision,
        characters, commandContext: stableCommandContext, slotCommandContext, visibleRows, shouldRenderActiveInsertSlot,
        density, setDensity, rowFilter, setRowFilter, rowFilterTallies,
        // How many rows the page would hold with the filter off. The one thing that tells an empty
        // editor apart from an entirely filtered-out one, which read identically before.
        unfilteredRowCount: unfilteredRows.length,
        rootRef, scrollContainerRef, insertInputRef, insertDraftRef, textInputRef, uuidService,
        // The viewport channel. `revealRow` is for the tab's own reasons to move the page (a filter
        // that redrew it, a find result); everything driven by the cursor declares its intent at the
        // gesture and arrives here on its own. See `storyRowReveal`.
        revealRow, subscribeRowReveal,
        focusRoot, focusWorkspace, revealBlock, handleKeyDown, copySelectionToClipboard: handleCopy, handlePaste: handlePasteInEditor,
        handleRowTextPaste, pastePasteWizardAsPlain,
        pasteWizard, pasteMemory, cancelPasteWizard, confirmPasteWizard, savePasteSeparator, forgetPasteSeparator,
        deleteRows, deleteSelection, replaceRowWithBlankLine, startInsertAfter, startInsertBefore, startJumpDraft, selectRow, beginDragSelection, selectRowFromClick,
        selectionRootIds, toggleDisableSelection,
        extendDragSelection, toggleCollapsed, foldActiveRow, setEditorMode, updateBlockPayloadFor, updateBlockPayloads, updateSceneMetadata, insertBlock,
        setDialogueSpeaker, setDialogueGroupPosition, createCharacterFromSpeaker, commitTextEdit, handleInsertValueChange, updateTextDraft,
        unresolvedSpeakerRowIds, bindSpeakerForRows, setSpeakerForRows,
        cutSelectionToClipboard: handleCut, moveSelectionToScene, splitSceneAtRow,
        // Exposed for the writes that arrive from OUTSIDE this tab (a script import, driven from the
        // story panel or the palette) and must still land as one undo step here.
        recordHistory, undoEdit, redoEdit, startTrailingSlotWith,
        startInsertAfterSelection, insertBelowRow, insertSlotEnterAction, indentSelection, selectAllRows, moveActiveRowSelection,
        insertContinuationAfterCurrentTextEdit, commitNarrationFromInsert, handleInsertBackspaceEmpty, chooseCommand, chooseCharacterForInsert,
        dismissInsertChooser, discardInsertSlot, escapeInsertSlot, resolveInsertLine, commitInvalidFromInsert, chooseTempSpeakerForInsert, tempSpeakers,
        createActionFromSidebar, addInsideContainer, addConditionBranch,
        navigateFromTextEdit, resetGoalColumn, handleBackspaceAtEmptyStart, startCharacterActionSlot, enterEditOrInspectorForActive,
        editRowAsText, activateBlockForInspectorOrOp, closeInspector, revealInspectorPanel,
        extendRowSelection, moveSelectedRows, duplicateSelection, jumpRowSelection, pageRowSelection,
        beginBlockDrag, endBlockDrag, moveDraggedBlocksToSortablePosition,
        setSceneLayers, createSceneLayer, sceneLayersCommitted, slashAtAlias,
    };
}

/**
 * The mapping decisions as they should be REMEMBERED, which is not quite as they were made.
 *
 * A `createCharacter` decision is stored as the character it actually created. Storing the decision
 * verbatim would mean the next chapter opens with "create a character called 林" pre-selected for a 林
 * that now exists - one paste per chapter, one duplicate cast per chapter.
 */
function resolveMappingsForMemory(
    authoredMappings: Record<string, SpeakerMappingTarget>,
    createdCharacterIds: Record<string, string>,
): Record<string, SpeakerMappingTarget> {
    const resolved: Record<string, SpeakerMappingTarget> = {};
    for (const [key, target] of Object.entries(authoredMappings)) {
        if (target.kind !== "createCharacter") {
            resolved[key] = target;
            continue;
        }
        // The plan named the characters to create by the label the author saw, so the label is the
        // lookup. A name that somehow did not get created is dropped rather than remembered wrong.
        const created = Object.entries(createdCharacterIds).find(([name]) => name.trim().toLowerCase() === key);
        if (created) {
            resolved[key] = { kind: "character", characterId: created[1] };
        }
    }
    return resolved;
}

/**
 * Whether the author's next written line belongs directly in this block's body.
 *
 * A branch's body, a repeat/until loop's, a parallel/race/sequence group's and an NVL block's hold
 * ordinary rows, so a container that just landed wants the caret inside it. A condition's body is
 * its branches and a menu's its options - structures, not lines - and those two are reached through
 * the child they were scaffolded with, never by opening a slot in the container itself.
 */
function holdsAuthoredRows(block: StoryBlock): boolean {
    if (block.kind === "action") {
        return block.payload.action === "nvl";
    }
    if (block.kind === "control") {
        return block.payload.control === "repeat" || block.payload.control === "conditionBranch";
    }
    return false;
}

/**
 * The action command a text row's Enter continues with - a same-kind successor. Kinds with no natural
 * successor (a choice prompt) return null so the caller falls back to the generic insert slot.
 *
 * Narration is deliberately absent: a committed narration row cannot begin with `/`, so "narration
 * begets narration" would trap the author in prose with no keyboard path to an action. Its Enter
 * falls through to the insert slot instead - the one surface where the next line can stay narration,
 * become an action (`/`), or a line of dialogue (`#`). Dialogue keeps its successor: continuing a
 * speaker is what a back-and-forth wants, and an empty dialogue still demotes to the slot - on
 * Backspace, or on a second Enter that leaves it empty - so it is not a trap.
 */
function continuationCommandFor(block: StoryBlock): ActionCommandId | null {
    if (block.kind === "note") {
        return "note";
    }
    if (block.kind === "nodeAction") {
        if (block.payload.action === "dialogue") return "dialogue";
        if (block.payload.action === "choiceOption") return "choiceOption";
    }
    return null;
}

/**
 * A cut tie as the author reads it.
 *
 * Only the character arm needs this. A character's stage key is its id, and its name is in the cast
 * rather than in the story document, so the story-side scan can only fall back to "Character" -
 * which names nobody. Everything else already keys on something the author typed.
 */
function describeCutTie(tie: StorySceneCutTie, characters: readonly Character[]): string {
    if (tie.kind !== "stageObject") {
        return tie.label;
    }
    const character = characters.find(item => characterStageName(item.profile.getId()) === tie.name);
    return character?.profile.getName() ?? tie.label;
}

/**
 * The name a split offers for the second half: this scene's, numbered up until it is free.
 *
 * Numbering off the scene being cut rather than off "New Scene" is what keeps the outline readable
 * after a chapter has been split a few times - the halves sort together and say where they came
 * from. The author can type over it; this is the offer, not the rule.
 */
function nextSceneName(document: StoryDocument, baseName: string): string {
    const taken = new Set(Object.values(document.scenes).map(scene => scene.name.trim().toLowerCase()));
    const base = baseName.trim() || translate("story.panel.newSceneTitle");
    let index = 2;
    let candidate = translate("story.structuralOps.splitScene.namePattern", { name: base, index });
    while (taken.has(candidate.trim().toLowerCase())) {
        index += 1;
        candidate = translate("story.structuralOps.splitScene.namePattern", { name: base, index });
    }
    return candidate;
}

/** The first default name ("Layer 1", "Layer 2", …) no layer of the stack has yet. */
function nextSceneLayerName(stack: readonly StorySceneLayer[]): string {
    for (let index = 1; ; index += 1) {
        const candidate = translate("story.sceneLayers.defaultName", { index: String(index) });
        if (sceneLayerNameProblem(stack, candidate) === null) {
            return candidate;
        }
    }
}

/**
 * The folders the command line files asset names under: the image and media categories', in the
 * asset browser's order. Empty while the library has not read its groups yet, which offers every name
 * unfiled rather than failing the whole context.
 */
function commandAssetFolders(assetsService: AssetsService | null | undefined): StoryCommandAssetFolderInput[] {
    if (!assetsService) {
        return [];
    }
    try {
        const groups = assetsService.getGroupAssetsManager();
        return [AssetCategory.Image, AssetCategory.Media].flatMap(category => groups.getGroups(category))
            .map(group => ({ id: group.id, name: group.name, parentGroupId: group.parentGroupId }));
    } catch {
        return [];
    }
}
