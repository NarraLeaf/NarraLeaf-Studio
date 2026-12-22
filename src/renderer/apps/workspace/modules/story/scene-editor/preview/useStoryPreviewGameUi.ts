import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Game, LiveGame } from "narraleaf-react";
import type { ReactNode } from "react";
import type { DevModeBundle } from "@shared/types/devMode";
import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import {
    BLUEPRINT_GAME_CHARACTERS_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_NARRATOR_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_TEXT_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_WAITING_STATE_KEY,
    BLUEPRINT_GAME_NAMETAG_STATE_KEY,
    BLUEPRINT_GAME_SPEAKER_CHARACTER_ID_STATE_KEY,
    BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY,
} from "@shared/types/blueprint/hostApi";
import {
    toBlueprintCharacterInfo,
    type BlueprintCharacterInfo,
} from "@shared/types/blueprint/characterInfo";
import { DEFAULT_UI_SURFACE_SIZE } from "@shared/constants/ui-editor";
import type { UIStageSlotId } from "@shared/types/ui-editor/document";
import { ElementRendererRegistry } from "@/lib/ui-editor/runtime/ElementRendererRegistry";
import { BuiltinElementRenderers } from "@/lib/ui-editor/runtime/builtin";
import { usePluginElementRenderers } from "@/lib/ui-editor/widget-modules/pluginElementRenderers";
import { WidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import type { DevModeWidgetRuntimePatch } from "@/lib/ui-editor/blueprint-runtime/BlueprintHostApiBridge";
import { useBlueprintRuntimeCore, type BlueprintRuntimeCore } from "@/lib/ui-editor/runtime/game/useBlueprintRuntimeCore";
import { SurfaceLifecycleOrchestrator } from "@/lib/ui-editor/runtime/app/lifecycle/surfaceLifecycleOrchestrator";
import type { GameUiSlotHostOptions } from "@/lib/ui-editor/runtime/app/StageSlotSurfaceShell";
import type { GameHostCapabilities } from "@/lib/ui-editor/runtime/app/gameHostApiOptions";
import { createChoiceMenus } from "@/lib/ui-editor/runtime/app/choiceMenus";
import {
    createGameUiSlotComponents,
    createLiveGameUiCallbacks,
    createNlrGameWithGameUi,
} from "@/lib/ui-editor/runtime/app/gameUiSlots";
import { audioTracksToBusDeclarations } from "@/lib/ui-editor/runtime/app/audioBusRuntime";
import { createDialogClickTargets } from "@/lib/ui-editor/runtime/app/dialogClickTargets";
import { readNlrCharacterName } from "@/lib/ui-editor/runtime/app/nlrDialogReaders";
import type { AudioTrackService } from "@/lib/workspace/services/audio/AudioTrackService";
import type { CompiledNlrStory, StoryPersistenceBridge } from "@/lib/ui-editor/runtime/game/storyCompiler";
import { copyDeclaredSavedDefaults, readSavedVariableForScreen } from "@/lib/ui-editor/runtime/app/savedVariableReads";
import { announceSavedVariableWrites } from "@/lib/ui-editor/runtime/app/savedVariableWrites";
import { announceBlueprintStateWrite, EVERY_SAVED_STATE_KEY } from "@/lib/ui-editor/blueprint-runtime/blueprintStateWrites";
import { mapCharacterStoreEntriesToSummaries } from "@shared/utils/characterSummaries";
import { resolveDefaultCharacterAvatarAssetId } from "@shared/utils/characterAvatar";
import { toBlueprintImageAsset, type BlueprintImageAsset } from "@shared/types/blueprint/valueTypes";
import { Services, WorkspaceContext } from "@/lib/workspace/services/services";
import { ProjectService } from "@/lib/workspace/services/core/ProjectService";
import { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { UIGraphService } from "@/lib/workspace/services/ui-editor/UIGraphService";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { SaveSchemaService } from "@/lib/workspace/services/saves/SaveSchemaService";
import { VariableRegistryService } from "@/lib/workspace/services/variables/VariableRegistryService";
import { buildPersistentRuntimeTable, buildSavedRuntimeTable } from "@shared/variables/variableRegistryModel";
import { declaredSavedDefaults } from "@shared/variables/mergedPersistentView";
import type { StoryLiteralValue } from "@shared/types/story";
import type { TranslationKey } from "@shared/i18n";
import { translate } from "@/lib/i18n";
import { useGameUiEditBursts } from "./useGameUiEditBursts";
import { usePreviewTextEffects } from "./usePreviewTextEffects";

const PREVIEW_BUNDLE_ID = "workspace-story-preview";

/** The part of a session's compile that says where its saved variables live. */
type PreviewSavedVariables = Pick<CompiledNlrStory, "savedNamespaceName" | "savedVariables">;

/**
 * The one Game UI slot a press reaches in the preview. A press anywhere else on the stage steps the
 * story editor to the next line, so the rest of the game's own controls stay out of its way.
 */
const PREVIEW_PRESSABLE_SLOTS: ReadonlySet<UIStageSlotId> = new Set<UIStageSlotId>(["choice"]);

export type StoryPreviewIssue = {
    level: "warning" | "error";
    message: string;
};

export type StoryPreviewGame = {
    game: Game;
    onStageNode?: ReactNode;
    /** Wire session-scoped LiveGame bridges (nametag → blueprint global state). Returns a disposer. */
    wireLiveGame: (liveGame: LiveGame) => () => void;
    /**
     * One press of the game's own advance on the line on screen, the same one a `Next` node makes:
     * a line still revealing shows the rest of it (up to its next pause), a line already shown is
     * settled.
     */
    advance: () => Promise<void>;
    /**
     * Tell the Game UI that this session's saved variables were just rebuilt by `newGame()`.
     *
     * The engine builds the story's namespaces from scratch on a new game and reports none of it, so
     * a screen that read a saved variable before the game started (an on-stage widget lays out before
     * the story runs) would keep showing the default instead of the value the stage was posed with.
     */
    afterNewGame: () => void;
};

export type StoryPreviewGameUiHost = {
    /** False until the blueprint runtime core has mounted for the synthesized bundle. */
    ready: boolean;
    /**
     * The Game UI the preview draws, as an identity: it changes each time the Game UI has been
     * rebuilt from newer documents and is ready to be drawn, and a preview showing the old one
     * should rebuild. Null until the first one is ready.
     */
    gameUi: object | null;
    designSize: { width: number; height: number };
    characters: ReturnType<typeof mapCharacterStoreEntriesToSummaries>;
    blueprintDocument: DevModeBundle["ui"]["localBlueprints"] | undefined;
    /** In-memory persistent-variable bridge (no host storage in the workspace preview). */
    persistence: StoryPersistenceBridge | undefined;
    /**
     * Forget every persistent value written since the last call, so each persistent variable reads
     * its declared default again.
     *
     * The persistent scope lives in the runtime core, which outlives any one previewed row. Without
     * this, a row that writes a persistent variable would leave its value behind for every row the
     * cursor visits afterwards, and the same row would preview differently depending on where the
     * cursor had been. Called once per previewed row, so a row shows the declared defaults plus what
     * that row itself writes - the same starting point the snapshot walk takes.
     */
    resetPersistence: () => void;
    /** Build a per-session NLR Game rendering the project's custom Game UI slots. */
    createPreviewGame: (input: {
        sessionId: string;
        requireLiveGame: (asker: TranslationKey | null) => LiveGame;
        getLiveGame: () => LiveGame | null;
        /** Invert a dialog-avatar URL back to its asset id, from this compile's own inverse. */
        resolveAvatarAssetId?: (url: string) => string | null;
        /**
         * Where this session's story keeps its saved variables. `Get Saved Var` on a screen reads
         * the session's own store through it, the way a running game's screen does.
         */
        compiled: PreviewSavedVariables;
    }) => StoryPreviewGame;
};

/**
 * Assembles everything the story preview needs to render the project's custom Game UI around an
 * embedded NLR Player inside the workspace window: a synthesized DevModeBundle from live workspace
 * services, a blueprint runtime core (IPC-free), and per-session Game UI slot host options with
 * real LiveGame callbacks and explicit no-op stubs for navigation/saves/quit.
 *
 * The bundle is built from the uidoc and blueprints when `enabled` flips on, and built again after
 * every edit to either while it stays on (see `GAME_UI_REFRESH_DEBOUNCE_MS`), so an author editing the
 * dialogue box sees it change on the preview's stage.
 */
export function useStoryPreviewGameUi(input: {
    context: WorkspaceContext | null;
    enabled: boolean;
    onIssue?: (issue: StoryPreviewIssue) => void;
}): StoryPreviewGameUiHost {
    const { context, enabled, onIssue } = input;

    const onIssueRef = useRef(onIssue);
    onIssueRef.current = onIssue;

    const rendererRegistry = useMemo(() => new ElementRendererRegistry(BuiltinElementRenderers), []);
    // The preview draws the author's Game UI, so it draws plugin widgets through the plugin's
    // studio entry - the same path the interface canvas uses. The game's own runtime entries are
    // loaded in the Dev Mode window, not in this one.
    usePluginElementRenderers(rendererRegistry);
    usePreviewTextEffects();
    const widgetRuntimeStore = useMemo(() => new WidgetRuntimeStateStore(), []);
    const lifecycleRef = useRef(new SurfaceLifecycleOrchestrator());
    const [widgetPatchesByScope, setWidgetPatchesByScope] = useState<Record<string, Record<string, DevModeWidgetRuntimePatch>>>({});
    // The table itself, written before the state by every writer; see `WidgetPatchesByScope` for why
    // it is never copied back from the state.
    const widgetPatchesByScopeRef = useRef(widgetPatchesByScope);

    // Refs shared by the Game UI slots and the LiveGame callbacks across a session.
    const choiceMenus = useMemo(() => createChoiceMenus(), []);
    const currentDialogNametagRef = useRef<string | null>(null);
    const dialogClickTargets = useMemo(() => createDialogClickTargets(), []);

    const designSize = useMemo(() => {
        if (!context) {
            return DEFAULT_UI_SURFACE_SIZE;
        }
        const projectService = context.services.get<ProjectService>(Services.Project);
        return projectService.getProjectConfig().metadata?.resolution ?? DEFAULT_UI_SURFACE_SIZE;
    }, [context]);

    const gameUiEdits = useGameUiEditBursts(context, enabled);

    const characters = useMemo(() => {
        if (!context || !enabled) {
            return [];
        }
        const characterService = context.services.get<CharacterService>(Services.Character);
        return mapCharacterStoreEntriesToSummaries(characterService.listCharacter().map(character => character.toJSON()));
    }, [context, enabled, gameUiEdits]);

    /**
     * The blueprint-facing character table, read straight off the character service rather than off
     * the summaries above. The summary shape is the story compiler's, and it carries only what the
     * *engine* needs; the accent colour is editor data the compiler has no use for.
     *
     * The avatar is the one field that does come off a summary: which picture stands for a character
     * is `resolveDefaultCharacterAvatarAssetId`'s answer, and it needs the appearance to give it.
     */
    const characterTable = useMemo((): BlueprintCharacterInfo[] => {
        if (!context || !enabled) {
            return [];
        }
        const characterService = context.services.get<CharacterService>(Services.Character);
        return characterService.listCharacter().flatMap(character => {
            const id = character.profile.getId();
            const info = toBlueprintCharacterInfo({
                id,
                name: character.profile.getName(),
                color: character.profile.getColor(),
                avatarAssetId: resolveDefaultCharacterAvatarAssetId(
                    characters.find(summary => summary.id === id),
                ),
            });
            return info ? [info] : [];
        });
    }, [characters, context, enabled]);

    /**
     * The backlog's picture per line, by the source name a history entry records. Parity with the
     * Dev Mode host, resolved from the same summaries the table above uses.
     */
    const resolveSpeakerAvatar = useCallback((sourceName: string): BlueprintImageAsset | null => {
        return toBlueprintImageAsset(
            resolveDefaultCharacterAvatarAssetId(characters.find(entry => entry.name === sourceName)),
        );
    }, [characters]);
    const resolveSpeakerAvatarRef = useRef(resolveSpeakerAvatar);
    resolveSpeakerAvatarRef.current = resolveSpeakerAvatar;

    // Build the uidoc/blueprints into a synthetic bundle when the preview opens, and again after each
    // settled burst of Game UI edits. A new revision is what makes the runtime core below start over
    // on the new documents.
    const bundle = useMemo((): DevModeBundle | null => {
        if (!context || !enabled) {
            return null;
        }
        const uiDocumentService = context.services.get<UIDocumentService>(Services.UIDocument);
        const uiGraphService = context.services.get<UIGraphService>(Services.UIGraph);
        const localBlueprintService = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        // One registry read, both projections - a second `getRegistry()` could observe a write landing
        // between the two and hand the synthetic bundle two mismatched halves of one file.
        const registry = context.services.get<VariableRegistryService>(Services.VariableRegistry).getRegistry();
        return {
            bundleId: PREVIEW_BUNDLE_ID,
            revision: 1 + gameUiEdits,
            timestamp: new Date().toISOString(),
            ui: {
                uidoc: uiDocumentService.getDocument(),
                uigraphs: uiGraphService.getDocument(),
                localBlueprints: localBlueprintService.getBlueprintDocument(),
                persistentVariables: buildPersistentRuntimeTable(registry),
                savedVariables: buildSavedRuntimeTable(registry),
                saveSchema: context.services.get<SaveSchemaService>(Services.SaveSchema).listFields(),
            },
        };
    }, [context, enabled, gameUiEdits]);

    const handleDebugEvent = useCallback((event: BlueprintDebugEvent) => {
        if (event.type === "execution.error") {
            const message = (event as { message?: unknown }).message;
            onIssueRef.current?.({
                level: "warning",
                message: translate("story.preview.gameUiBlueprintError", {
                    message: typeof message === "string" ? message : "",
                }),
            });
        }
    }, []);

    const core = useBlueprintRuntimeCore(bundle, {
        persistenceAdapter: null,
        onDebugEvent: handleDebugEvent,
        disposeMessage: "Story preview disposed",
    });

    const persistence = useMemo((): StoryPersistenceBridge | undefined => {
        if (!core) {
            return undefined;
        }
        return {
            get: key => core.scopeBridge.persistenceGet(key),
            set: (key, value) => core.scopeBridge.persistenceSet(key, value),
        };
    }, [core]);

    const resetPersistence = useCallback(() => {
        // Only when something was written: the reset re-runs every binding that reads a persistent
        // variable, and most rows write none.
        if (core && core.scopeBridge.getPersistenceSnapshot().size > 0) {
            core.scopeBridge.resetPersistenceToDefaults();
        }
    }, [core]);

    /**
     * What a saved variable reads as on a screen with no session to ask - before the session's game
     * has started, or for an id its story does not declare. The registry's defaults, copied once per
     * bundle for the reason `copyDeclaredSavedDefaults` gives.
     */
    const declaredSavedDefaultsByBundle = useMemo((): Readonly<Record<string, StoryLiteralValue | null>> => (
        bundle ? copyDeclaredSavedDefaults(declaredSavedDefaults({ ui: bundle.ui })) : {}
    ), [bundle]);

    const blueprintDocument = bundle?.ui.localBlueprints;

    // Parity with the Dev Mode host: this mirror is what `Get Character` reads, and the dialog
    // slot's DialogStateBridge joins it against the staged speaker id to derive `Get Speaker Color`.
    useEffect(() => {
        core?.scopeBridge.globalSet(BLUEPRINT_GAME_CHARACTERS_STATE_KEY, characterTable);
    }, [core, characterTable]);

    const createPreviewGame = useCallback((gameInput: {
        sessionId: string;
        requireLiveGame: (asker: TranslationKey | null) => LiveGame;
        getLiveGame: () => LiveGame | null;
        resolveAvatarAssetId?: (url: string) => string | null;
        compiled: PreviewSavedVariables;
    }): StoryPreviewGame => {
        if (!bundle) {
            throw new Error("Story preview: bundle is not ready");
        }
        const savedDefaults = declaredSavedDefaultsByBundle;
        const activeCore: BlueprintRuntimeCore | null = core;
        choiceMenus.clear();
        currentDialogNametagRef.current = null;
        dialogClickTargets.clear();

        const liveGameCallbacks = createLiveGameUiCallbacks({
            requireLiveGame: gameInput.requireLiveGame,
            getLiveGame: gameInput.getLiveGame,
            choiceMenus,
            currentDialogNametagRef,
            dialogClickTargets,
            resolveSpeakerAvatar: sourceName => resolveSpeakerAvatarRef.current(sourceName),
        });
        const notAvailable = (operation: string) => async (): Promise<never> => {
            throw new Error(`${operation} is not available in the story preview`);
        };
        /**
         * What the blueprint nodes may ask of a scene preview.
         *
         * The same shape a real session's host builds, and every key has to be named - so what this
         * host cannot do is written down as `undefined` rather than left out. That distinction is
         * the whole point: an omission used to be indistinguishable from a forgotten forward, and
         * five capabilities reached a running game's pages and not its dialogue box that way.
         *
         * What is genuinely absent here is absent because the preview is a Studio panel showing one
         * scene, not a game: no window to resize, no playthrough to save or carry, no story to
         * start, and no dub of the author's project loaded to play a line from.
         */
        const hostCapabilities: GameHostCapabilities = {
            // Navigation, application, and save APIs do not exist inside the editor preview;
            // blueprint calls reach these stubs and surface as execution.error debug events.
            onOpenSurface: async () => undefined,
            onReplaceSurface: async () => undefined,
            onPageBack: async () => undefined,
            onClearPages: undefined,
            onClearGameOverlay: undefined,
            onQuitApplication: async () => undefined,
            // The preview renders into a Studio panel, not an application window.
            onGetFullscreen: notAvailable("Get Fullscreen"),
            onSetFullscreen: notAvailable("Set Fullscreen"),
            onGetWindowScaleOptions: undefined,
            onGetWindowScale: undefined,
            onSetWindowScale: undefined,
            onGetWindowSize: undefined,
            onSetWindowSize: undefined,
            // Layers belong to the surface stack a game app owns; this preview draws one scene.
            onShowLayer: undefined,
            onHideLayer: undefined,
            onHideLayerGroup: undefined,
            onWaitLayer: undefined,
            onCloseOwnLayer: undefined,
            onIsLayerMounted: undefined,
            onCaptureRun: undefined,
            onReadSaveGame: undefined,
            onIsInGame: () => true,
            onQuitGame: notAvailable("Quit Game"),
            onWriteSave: notAvailable("Save Game"),
            onLoadSave: notAvailable("Load Save"),
            onDeleteSave: notAvailable("Delete Save"),
            onListSaveIds: async () => [],
            onGetSaveMetadata: async () => null,
            onGetSaveTimes: async () => null,
            onGetSaveLine: async () => null,
            onGetSaveStory: async () => null,
            onGetSavePlaytime: async () => null,
            onGetSavePreview: async () => null,
            // The editor preview keeps no stopwatch: what it runs is an author checking a scene,
            // not a playthrough, and counting it would put working time into a player's total.
            onGetPlaytime: () => 0,
            onGetTotalPlaytime: () => 0,
            onWriteAutoSave: notAvailable("Auto Save"),
            onListAutoSaves: async () => [],
            onIsCurrentTextRead: undefined,
            onIsTextRead: undefined,
            onClearTextRead: undefined,
            onIsSceneVisited: undefined,
            // The session's story holds the saved variables as they stand at the previewed row -
            // its namespace is seeded with the values the stage snapshot walked to - so a screen
            // reads them out of that store exactly as a running game's screen does, and a
            // dialogue box showing a counter shows the number the game would.
            onGetSavedVariable: variableId => {
                const liveGame = gameInput.getLiveGame();
                return readSavedVariableForScreen({
                    variableId,
                    compiled: gameInput.compiled,
                    storable: liveGame ? () => liveGame.getStorable() : null,
                    declaredDefaults: savedDefaults,
                });
            },
            // A screen's write is refused: every previewed row is a new session, so nothing written
            // here would last past the next one.
            onSetSavedVariable: () => {
                throw new Error("Set Saved Var: game runtime is not available");
            },
            onIsOptionPicked: undefined,
            onClearVisited: undefined,
            onIsEndingReached: undefined,
            onIsDlcInstalled: undefined,
            onListEndings: undefined,
            onClearEndingState: undefined,
            onClearEndings: undefined,
            // No audio transport, no network, no shell: the sound nodes degrade to their warned
            // no-op and the rest report the refusal the author's graph can hear.
            onPlaySound: undefined,
            onStopSound: undefined,
            onPauseSound: undefined,
            onResumeSound: undefined,
            onSetSoundVolume: undefined,
            onSeekSound: undefined,
            onIsSoundPlaying: undefined,
            // A story preview draws no pages, so there is no page whose music a graph could set.
            onSetPageMusic: undefined,
            onGetTrackVolume: undefined,
            onSetTrackVolume: undefined,
            onNetworkFetch: undefined,
            onMovePointer: undefined,
            onOpenExternal: undefined,
            onSaveScreenshot: undefined,
            onOpenScreenshotsFolder: undefined,
            onIsWindowFocused: undefined,
            onGetAudioOutputGain: undefined,
            onExportProgress: undefined,
            onImportProgress: undefined,
            onStorageDurability: undefined,
            audioTracks: undefined,
            onSubscribeGamePreferences: undefined,
            // Changing the language restarts the application and returns to the save it wrote, and
            // there is no application here to restart.
            onLocaleChanged: undefined,
            onPlayVoice: undefined,
            onPlayChoiceVoice: undefined,
            localizationConfig: null,
            voiceConfig: null,
            widgetRuntimeStore,
            ...liveGameCallbacks,
        };
        // Frozen once per session - hostApi memos key off this object's identity.
        const slotHostOptions: GameUiSlotHostOptions = {
            sessionId: gameInput.sessionId,
            core: activeCore,
            bundle,
            rendererRegistry,
            lifecycleRef,
            makeStateAccessors: runtimeScopeId => {
                if (!activeCore) {
                    return null;
                }
                const store = activeCore.scopeBridge.getSurfaceStore(runtimeScopeId);
                return {
                    get: (key: string) => store.get(key),
                    set: (key: string, value: unknown) => store.set(key, value),
                };
            },
            resolveAvatarAssetId: gameInput.resolveAvatarAssetId,
            host: hostCapabilities,
            startStory: notAvailable("Start Story"),
            setWidgetPatchesByScope,
            widgetPatchesByScopeRef,
            pressableSlots: PREVIEW_PRESSABLE_SLOTS,
        };
        const slots = createGameUiSlotComponents({
            uidoc: bundle.ui.uidoc,
            logLabel: "story-preview",
            slotHostOptions,
            setDialogVirtualClickTarget: target => {
                dialogClickTargets.set(target);
            },
            choiceMenus,
        });
        const game = createNlrGameWithGameUi({
            width: designSize.width,
            height: designSize.height,
            contentContainerId: `__nlr_story_preview_${gameInput.sessionId.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
            slots,
            // The preview pane can be far smaller than NLR's 800×450 minimum stage; without this
            // the stage overflows and crops instead of letterboxing down.
            minStageSize: { width: 1, height: 1 },
            // The preview has to declare the project's buses for the same reason Dev Mode does: a
            // clip on an undeclared bus falls back to a seeded one, so a per-character voice would
            // preview through the plain Voice fader and sound right while proving nothing.
            audioBuses: context
                ? audioTracksToBusDeclarations(
                    context.services.get<AudioTrackService>(Services.AudioTracks).listTracks(),
                )
                : undefined,
        });

        // The author's preference defaults, so the preview types at the speed the shipped game will.
        // Defaults only, and no persistence: the preview is a look at a *fresh* game, and writing
        // the preview's own volume changes into the player's store would be the editor answering a
        // question only a player gets to answer.
        if (context) {
            const defaults = context.services.get<ProjectService>(Services.Project).getPlayerPreferences();
            game.preference.importPreferences(defaults);
        }

        const wireLiveGame = (liveGame: LiveGame): (() => void) => {
            // Parity with the Dev Mode host: the target row's own `/set` lands in the store after
            // the screens have laid out, and a value binding showing that variable has to hear it.
            const savedWrites = announceSavedVariableWrites(liveGame.getStorable(), gameInput.compiled);
            const token = liveGame.onCharacterPrompt(({ character }) => {
                const nametag = readNlrCharacterName(character);
                currentDialogNametagRef.current = nametag;
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_NAMETAG_STATE_KEY, nametag);
                // The preview does not translate the nametag, so the reported name *is* the source
                // name and matches the table directly. A `/temp` speaker is in no table: null.
                activeCore?.scopeBridge.globalSet(
                    BLUEPRINT_GAME_SPEAKER_CHARACTER_ID_STATE_KEY,
                    characterTable.find(entry => entry.name === nametag)?.id ?? null,
                );
            });
            return () => {
                savedWrites.cancel();
                token.cancel();
                currentDialogNametagRef.current = null;
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_NAMETAG_STATE_KEY, null);
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_SPEAKER_CHARACTER_ID_STATE_KEY, null);
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY, null);
                // Parity with the Dev Mode host's own teardown: the dialog slot's bridge publishes
                // the line, and a preview that ended between runs must not leave the last line
                // reading as one still waiting for the player.
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_DIALOG_WAITING_STATE_KEY, false);
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_DIALOG_TEXT_STATE_KEY, "");
                activeCore?.scopeBridge.globalSet(BLUEPRINT_GAME_DIALOG_NARRATOR_STATE_KEY, false);
            };
        };

        const advance = async (): Promise<void> => {
            await liveGameCallbacks.onNext();
        };
        const afterNewGame = (): void => {
            announceBlueprintStateWrite(EVERY_SAVED_STATE_KEY);
        };
        return { game, onStageNode: slots.onStageNode, wireLiveGame, advance, afterNewGame };
    }, [bundle, characterTable, core, declaredSavedDefaultsByBundle, designSize.height, designSize.width, rendererRegistry, widgetRuntimeStore]);

    return {
        ready: Boolean(bundle && core),
        // A new core is published only once the author's scripts for the newest bundle have loaded,
        // so a new core - not a new bundle - is the moment the preview can be rebuilt on the edited
        // documents.
        gameUi: core,
        designSize,
        characters,
        blueprintDocument,
        persistence,
        resetPersistence,
        createPreviewGame,
    };
}
