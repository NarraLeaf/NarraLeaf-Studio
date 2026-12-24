import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getInterface } from "@/lib/app/bridge";
import { useHostDocument, useHostWindow } from "@/lib/components/layout";
import { useTranslation } from "@/lib/i18n";
import { TutorialOverlay } from "@/lib/tutorial/TutorialOverlay";
import { clearTutorialSession, readTutorialSession } from "@/lib/tutorial/session";
import { tutorialChapterOrdinal } from "@shared/constants/tutorial";
import { studioDocsUrl } from "@shared/utils/docsSite";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { listScenesInDocumentOrder, type StoryId, type StoryScene, type StorySceneId } from "@shared/types/story";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { LocalizationService } from "@/lib/workspace/services/localization/LocalizationService";
import type { VoiceService } from "@/lib/workspace/services/voice/VoiceService";
import type { VersionControlService } from "@/lib/workspace/services/core/VersionControlService";
import { flushPendingSaves } from "@/lib/workspace/services/autosave/flushPendingSaves";
import {
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK,
    BLUEPRINT_NODE_TYPE_GAME_START_STORY,
} from "@shared/types/blueprint/graph";
import type { RevisionId } from "@shared/types/vcs";
import type { TranslationKey } from "@shared/i18n";
import { useWorkspace } from "../context";
import { STORY_PANEL_ID } from "../modules/story/panel/storyPanelReveal";
import { createStorySceneEditorTab } from "../modules/story/scene-editor/openStorySceneEditorTab";
import { STORY_ACTION_CREATOR_PANEL_ID } from "../modules/story/scene-editor/storyActionCreatorEvents";
import { getTextSegment } from "../modules/story/scene-editor/storySceneBlockUtils";
import { CHARACTERS_PANEL_ID } from "../modules/characters";
import { PROPERTIES_PANEL_ID } from "../modules/properties/propertiesPanelId";
import { createSurfaceEditorTab } from "../modules/ui-editor/UISurfacesPanel";
import { showUiSurfaceEditorTab } from "../modules/ui-editor/openUiSurfaceEditorTab";
import { createLocalizationEditorTab } from "../modules/localization/openLocalizationEditorTab";
import { createVoiceEditorTab } from "../modules/voice/openVoiceEditorTab";
import { openBuildDialog } from "../modules/actions/BuildDialog";
import { TutorialCompleteDialog } from "./TutorialCompleteDialog";
import {
    captureAndClearTutorialBlueprint,
    restoreTutorialBlueprint,
    tutorialBlueprintHasNode,
    tutorialBlueprintHasStartConnection,
    tutorialBlueprintStartStoryTarget,
    type TutorialBlueprintPort,
    type TutorialBlueprintSnapshot,
} from "./blueprintTutorial";

const WAIT_STEP_MS = 50;
const ELEMENT_WAIT_MS = 7000;
const AUTO_CHECK_MS = 140;

const UI_SURFACES_PANEL_ID = "narraleaf-studio:ui-surfaces";
const LOCALIZATION_PANEL_ID = "narraleaf-studio:localization";
const VOICE_PANEL_ID = "narraleaf-studio:voice";
const MAIN_SURFACE_ID = "narraleaf-studio:main-surface";
const START_ELEMENT_ID = "1e01e9cf-1ef0-44bf-9cbf-c04422dce551";
const NARRA_ASSET_ID = "926860bf-6a08-4837-856f-4bf8f157f2ba";
const NARRA_GROUP_ID = "group_1786075133091_s9hww4lcc";

type WorkspaceChapterId = "workspace" | "story" | "characters" | "ui" | "blueprint" | "localization" | "build";
type WorkspaceStepId =
    | "overview"
    | "story-panel"
    | "scene-editor"
    | "commands"
    | "manual"
    | "run"
    | "story-add-open"
    | "story-type"
    | "character-open-create"
    | "character-name"
    | "character-row-click"
    | "character-pose-add"
    | "character-pose-image"
    | "character-asset-group"
    | "character-asset-pick"
    | "ui-surfaces"
    | "ui-editor"
    | "ui-canvas"
    | "bp-select-start"
    | "bp-interaction"
    | "bp-entry"
    | "bp-cleared"
    | "bp-add-click"
    | "bp-search-click"
    | "bp-pick-click"
    | "bp-place-click"
    | "bp-add-start"
    | "bp-search-start"
    | "bp-pick-start"
    | "bp-place-start"
    | "bp-connect"
    | "bp-start-story"
    | "bp-start-scene"
    | "loc-panel"
    | "loc-table"
    | "voice-panel"
    | "voice-table"
    | "build-dialog"
    | "build-commit";

type WorkspaceChapter = {
    id: WorkspaceChapterId;
    number: number;
    titleKey: TranslationKey;
};

type WorkspaceStep = {
    id: WorkspaceStepId;
    chapter: WorkspaceChapterId;
    titleKey: TranslationKey;
    descriptionKey: TranslationKey;
    interactive?: boolean;
};

/**
 * A pause between parts. Shown once the last step of a part is done, so every part closes with its
 * own "part complete" card and the button that starts the next one. `fromChapter: null` is the
 * project wizard's part one, which has no workspace steps of its own.
 */
type ChapterBreak = {
    nextIndex: number;
    fromChapter: WorkspaceChapterId | null;
};

/** The project wizard's tutorial pages; part one ends on its last page. */
const PROJECT_CHAPTER_STEP_COUNT = 4;

const CHAPTERS: readonly WorkspaceChapter[] = [
    { id: "workspace", number: 2, titleKey: "tutorial.chapters.workspaceOverview" },
    { id: "story", number: 3, titleKey: "tutorial.chapters.storyEditor" },
    { id: "characters", number: 4, titleKey: "tutorial.chapters.characters" },
    { id: "ui", number: 5, titleKey: "tutorial.chapters.uiEditor" },
    { id: "blueprint", number: 6, titleKey: "tutorial.chapters.blueprint" },
    { id: "localization", number: 7, titleKey: "tutorial.chapters.localizationAndVoice" },
    { id: "build", number: 8, titleKey: "tutorial.chapters.productionBuild" },
];

const WORKSPACE_STEPS: readonly WorkspaceStep[] = [
    { id: "overview", chapter: "workspace", titleKey: "tutorial.workspace.overview.title", descriptionKey: "tutorial.workspace.overview.description" },
    { id: "story-panel", chapter: "workspace", titleKey: "tutorial.workspace.storyPanel.title", descriptionKey: "tutorial.workspace.storyPanel.description" },
    { id: "scene-editor", chapter: "workspace", titleKey: "tutorial.workspace.scene.title", descriptionKey: "tutorial.workspace.scene.description" },
    { id: "commands", chapter: "workspace", titleKey: "tutorial.workspace.commands.title", descriptionKey: "tutorial.workspace.commands.description" },
    { id: "manual", chapter: "workspace", titleKey: "tutorial.workspace.manual.title", descriptionKey: "tutorial.workspace.manual.description" },
    { id: "run", chapter: "workspace", titleKey: "tutorial.workspace.run.title", descriptionKey: "tutorial.workspace.run.description" },
    { id: "story-add-open", chapter: "story", titleKey: "tutorial.story.addRow.title", descriptionKey: "tutorial.story.addRow.description", interactive: true },
    { id: "story-type", chapter: "story", titleKey: "tutorial.story.typeRow.title", descriptionKey: "tutorial.story.typeRow.description", interactive: true },
    { id: "character-open-create", chapter: "characters", titleKey: "tutorial.characters.add.title", descriptionKey: "tutorial.characters.add.description", interactive: true },
    { id: "character-name", chapter: "characters", titleKey: "tutorial.characters.name.title", descriptionKey: "tutorial.characters.name.description", interactive: true },
    { id: "character-row-click", chapter: "characters", titleKey: "tutorial.characters.open.title", descriptionKey: "tutorial.characters.open.description", interactive: true },
    { id: "character-pose-add", chapter: "characters", titleKey: "tutorial.characters.poseAdd.title", descriptionKey: "tutorial.characters.poseAdd.description", interactive: true },
    { id: "character-pose-image", chapter: "characters", titleKey: "tutorial.characters.changeImage.title", descriptionKey: "tutorial.characters.changeImage.description", interactive: true },
    { id: "character-asset-group", chapter: "characters", titleKey: "tutorial.characters.group.title", descriptionKey: "tutorial.characters.group.description", interactive: true },
    { id: "character-asset-pick", chapter: "characters", titleKey: "tutorial.characters.pickAsset.title", descriptionKey: "tutorial.characters.pickAsset.description", interactive: true },
    { id: "ui-surfaces", chapter: "ui", titleKey: "tutorial.ui.surfaces.title", descriptionKey: "tutorial.ui.surfaces.description" },
    { id: "ui-editor", chapter: "ui", titleKey: "tutorial.ui.editor.title", descriptionKey: "tutorial.ui.editor.description" },
    { id: "ui-canvas", chapter: "ui", titleKey: "tutorial.ui.canvas.title", descriptionKey: "tutorial.ui.canvas.description" },
    { id: "bp-select-start", chapter: "blueprint", titleKey: "tutorial.blueprint.selectStart.title", descriptionKey: "tutorial.blueprint.selectStart.description", interactive: true },
    { id: "bp-interaction", chapter: "blueprint", titleKey: "tutorial.blueprint.interaction.title", descriptionKey: "tutorial.blueprint.interaction.description", interactive: true },
    { id: "bp-entry", chapter: "blueprint", titleKey: "tutorial.blueprint.entry.title", descriptionKey: "tutorial.blueprint.entry.description", interactive: true },
    { id: "bp-cleared", chapter: "blueprint", titleKey: "tutorial.blueprint.cleared.title", descriptionKey: "tutorial.blueprint.cleared.description" },
    { id: "bp-add-click", chapter: "blueprint", titleKey: "tutorial.blueprint.addClick.title", descriptionKey: "tutorial.blueprint.addClick.description", interactive: true },
    { id: "bp-search-click", chapter: "blueprint", titleKey: "tutorial.blueprint.searchClick.title", descriptionKey: "tutorial.blueprint.searchClick.description", interactive: true },
    { id: "bp-pick-click", chapter: "blueprint", titleKey: "tutorial.blueprint.pickClick.title", descriptionKey: "tutorial.blueprint.pickClick.description", interactive: true },
    { id: "bp-place-click", chapter: "blueprint", titleKey: "tutorial.blueprint.placeClick.title", descriptionKey: "tutorial.blueprint.placeClick.description", interactive: true },
    { id: "bp-add-start", chapter: "blueprint", titleKey: "tutorial.blueprint.addStart.title", descriptionKey: "tutorial.blueprint.addStart.description", interactive: true },
    { id: "bp-search-start", chapter: "blueprint", titleKey: "tutorial.blueprint.searchStart.title", descriptionKey: "tutorial.blueprint.searchStart.description", interactive: true },
    { id: "bp-pick-start", chapter: "blueprint", titleKey: "tutorial.blueprint.pickStart.title", descriptionKey: "tutorial.blueprint.pickStart.description", interactive: true },
    { id: "bp-place-start", chapter: "blueprint", titleKey: "tutorial.blueprint.placeStart.title", descriptionKey: "tutorial.blueprint.placeStart.description", interactive: true },
    { id: "bp-connect", chapter: "blueprint", titleKey: "tutorial.blueprint.connect.title", descriptionKey: "tutorial.blueprint.connect.description", interactive: true },
    { id: "bp-start-story", chapter: "blueprint", titleKey: "tutorial.blueprint.startStory.title", descriptionKey: "tutorial.blueprint.startStory.description", interactive: true },
    { id: "bp-start-scene", chapter: "blueprint", titleKey: "tutorial.blueprint.startScene.title", descriptionKey: "tutorial.blueprint.startScene.description", interactive: true },
    { id: "loc-panel", chapter: "localization", titleKey: "tutorial.localization.panel.title", descriptionKey: "tutorial.localization.panel.description" },
    { id: "loc-table", chapter: "localization", titleKey: "tutorial.localization.table.title", descriptionKey: "tutorial.localization.table.description" },
    { id: "voice-panel", chapter: "localization", titleKey: "tutorial.localization.voice.title", descriptionKey: "tutorial.localization.voice.description" },
    { id: "voice-table", chapter: "localization", titleKey: "tutorial.localization.voiceTable.title", descriptionKey: "tutorial.localization.voiceTable.description" },
    { id: "build-dialog", chapter: "build", titleKey: "tutorial.build.overview.title", descriptionKey: "tutorial.build.overview.description" },
    { id: "build-commit", chapter: "build", titleKey: "tutorial.build.commit.title", descriptionKey: "tutorial.build.commit.description", interactive: true },
];

const SEARCH_CLICK_SELECTOR = '[data-blueprint-add-node-type="blueprint.event.head.mouseClick"]';
const SEARCH_START_SELECTOR = '[data-blueprint-add-node-type="blueprint.game.startStory"]';
const GHOST_NODE_SELECTOR = '.react-flow__node[data-id="__bp_placement_preview__"]';
const UI_EDITOR_SELECTOR = '[data-tour="workspace-ui-editor"], [data-editor-tab-body="ui-editor:surface:narraleaf-studio:main-surface"]';
const UI_CANVAS_SELECTOR = '[data-tour="workspace-ui-canvas"]';
const BLUEPRINT_EDITOR_SELECTOR = '[data-tour="blueprint-editor"]';
const BLUEPRINT_CANVAS_SELECTOR = '[data-tour="blueprint-editor"] .react-flow__pane';
const BLUEPRINT_ADD_NODE_SELECTOR = '[data-tour="blueprint-add-node"]';
const BLUEPRINT_MENU_SELECTOR = '[data-tour="blueprint-add-node-menu"]';
const BLUEPRINT_SEARCH_SELECTOR = '[data-tour="blueprint-add-node-search"]';
const START_GAME_NODE_SELECTOR = '[data-blueprint-node-type="blueprint.game.startStory"]';
const START_GAME_STORY_PARAM_SELECTOR = `${START_GAME_NODE_SELECTOR} [data-blueprint-param="storyId"]`;
const START_GAME_SCENE_PARAM_SELECTOR = `${START_GAME_NODE_SELECTOR} [data-blueprint-param="sceneId"]`;
const START_OUTLINE_ROW_SELECTOR = `[data-outline-row-id="${START_ELEMENT_ID}"] [data-outline-row-bar]`;
const START_BLUEPRINT_ENTRY_SELECTOR = `[data-tour="blueprint-entry"][data-blueprint-element-id="${START_ELEMENT_ID}"]`;

function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function cloneJson<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

type StoryBaseline = {
    storyId: StoryId;
    sceneId: StorySceneId;
    scene: StoryScene;
    blockIds: ReadonlySet<string>;
};

type LocalizationTarget = {
    code: string;
    title: string;
};

/**
 * The workspace chapters of the newcomer tour. Each chapter drives the real workspace controls,
 * waits for the user to finish the hands-on step, and leaves the project unchanged until the final
 * restore choice.
 */
export function WorkspaceTutorial() {
    const { t, locale } = useTranslation();
    const hostWindow = useHostWindow();
    const hostDocument = useHostDocument();
    const { workspace, context, isInitialized, recovery } = useWorkspace();

    const [activeRunId, setActiveRunId] = useState<string | null>(null);
    const [stepIndex, setStepIndex] = useState(0);
    const [chapterBreak, setChapterBreak] = useState<ChapterBreak | null>(null);
    const [busy, setBusy] = useState(false);
    const [newCharacterId, setNewCharacterId] = useState<string | null>(null);
    const [localizationTarget, setLocalizationTarget] = useState<LocalizationTarget | null>(null);
    const [voiceTarget, setVoiceTarget] = useState<LocalizationTarget | null>(null);
    const [completionOpen, setCompletionOpen] = useState(false);
    const [restoreBusy, setRestoreBusy] = useState(false);
    const [restoreError, setRestoreError] = useState<string | null>(null);

    const operationRef = useRef(0);
    const transitioningRef = useRef(false);
    const tourRunningRef = useRef(false);
    const vcsBaselineRef = useRef<RevisionId | null>(null);
    const storyBaselineRef = useRef<StoryBaseline | null>(null);
    const characterBaselineRef = useRef<ReadonlySet<string> | null>(null);
    const voiceBaselineRef = useRef<ReadonlySet<string> | null>(null);
    const newCharacterIdRef = useRef<string | null>(null);
    const blueprintBaselineRef = useRef<TutorialBlueprintSnapshot | null>(null);
    const buildDialogOpenedRef = useRef(false);
    const buildCommitHandledRef = useRef(false);
    const entrySceneOpenedRef = useRef(false);

    const currentStep = WORKSPACE_STEPS[Math.min(stepIndex, WORKSPACE_STEPS.length - 1)];
    const currentChapter = CHAPTERS.find(chapter => chapter.id === currentStep.chapter) ?? CHAPTERS[0];
    const chapterSteps = useMemo(
        () => WORKSPACE_STEPS.filter(step => step.chapter === currentStep.chapter),
        [currentStep.chapter],
    );
    const chapterStepIndex = useMemo(
        () => Math.max(0, chapterSteps.findIndex(step => step.id === currentStep.id)),
        [chapterSteps, currentStep.id],
    );

    useEffect(() => {
        if (!isInitialized || !context || recovery) return;
        let alive = true;
        const currentProjectPath = context.project.getConfig().projectPath;
        const initializeTutorial = async () => {
            const session = await readTutorialSession();
            if (!alive || !session || session.phase !== "workspace") return;
            if (session.projectPath && normalizeProjectPath(session.projectPath) !== normalizeProjectPath(currentProjectPath)) {
                return;
            }

            // Capture the template revision before activating the overlay, so even an immediate
            // advance through the opening steps cannot race the baseline read.
            const vcs = context.services.get<VersionControlService>(Services.VersionControl);
            const info = await vcs.getInfo().catch(() => null);
            if (!alive) return;
            const latestSession = await readTutorialSession();
            if (!alive || !latestSession || latestSession.id !== session.id || latestSession.phase !== "workspace") {
                return;
            }

            operationRef.current += 1;
            transitioningRef.current = false;
            entrySceneOpenedRef.current = false;
            buildDialogOpenedRef.current = false;
            buildCommitHandledRef.current = false;
            storyBaselineRef.current = null;
            characterBaselineRef.current = null;
            voiceBaselineRef.current = null;
            newCharacterIdRef.current = null;
            blueprintBaselineRef.current = null;
            vcsBaselineRef.current = info?.head ?? null;
            setNewCharacterId(null);
            setLocalizationTarget(null);
            setVoiceTarget(null);
            setStepIndex(0);
            setChapterBreak({ nextIndex: 0, fromChapter: null });
            setBusy(false);
            setCompletionOpen(false);
            setRestoreBusy(false);
            setRestoreError(null);
            tourRunningRef.current = true;
            setActiveRunId(session.id);
        };
        void initializeTutorial();
        return () => {
            alive = false;
        };
    }, [context, isInitialized, recovery]);

    useEffect(() => {
        if (!activeRunId || !hostWindow) return;
        const runId = activeRunId;
        const onBeforeUnload = () => {
            void clearTutorialSession(runId);
        };
        hostWindow.addEventListener("beforeunload", onBeforeUnload);
        return () => hostWindow.removeEventListener("beforeunload", onBeforeUnload);
    }, [activeRunId, hostWindow]);

    const waitForElement = useCallback(async (selector: string, operation: number, timeoutMs = ELEMENT_WAIT_MS): Promise<boolean> => {
        if (!hostDocument) return false;
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            if (operationRef.current !== operation) return false;
            const element = hostDocument.querySelector<HTMLElement>(selector);
            if (element) {
                const bounds = element.getBoundingClientRect();
                if (bounds.width > 0 && bounds.height > 0) {
                    return true;
                }
            }
            await wait(WAIT_STEP_MS);
        }
        return false;
    }, [hostDocument]);

    const isVisible = useCallback((selector: string): boolean => {
        if (!hostDocument) return false;
        const element = hostDocument.querySelector<HTMLElement>(selector);
        if (!element) return false;
        const bounds = element.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
    }, [hostDocument]);

    const showPanelWhenReady = useCallback(async (panelId: string, operation: number): Promise<boolean> => {
        if (!context) return false;
        const ui = context.services.get<UIService>(Services.UI);
        for (let attempt = 0; attempt < 80; attempt += 1) {
            if (operationRef.current !== operation) return false;
            if (ui.panels.get(panelId)) {
                ui.panels.show(panelId);
                return true;
            }
            await wait(WAIT_STEP_MS);
        }
        return false;
    }, [context]);

    const findEntryScene = useCallback(async (): Promise<{
        storyId: StoryId;
        sceneId: StorySceneId;
        scene: StoryScene;
    } | null> => {
        if (!context) return null;
        const storyService = context.services.get<StoryService>(Services.Story);
        const storyId = storyService.getDefaultStoryId() ?? storyService.listStories()[0]?.id;
        if (!storyId) return null;
        const document = await storyService.loadStory(storyId).catch(error => {
            console.warn("[Tutorial] Could not load the starter story:", error);
            return null;
        });
        if (!document) return null;
        const scenes = listScenesInDocumentOrder(document);
        const scene = scenes.find(entry => entry.id === document.entrySceneId) ?? scenes[0];
        if (!scene) return null;
        return { storyId, sceneId: scene.id, scene };
    }, [context]);

    const ensureEntrySceneOpen = useCallback(async (operation: number): Promise<boolean> => {
        if (!context) return false;
        const ui = context.services.get<UIService>(Services.UI);
        if (!entrySceneOpenedRef.current) {
            const entry = await findEntryScene();
            if (!entry || operationRef.current !== operation) return false;
            ui.getStore().openEditorTabInGroup(
                createStorySceneEditorTab({ storyId: entry.storyId, sceneId: entry.sceneId }, entry.scene.name),
            );
            entrySceneOpenedRef.current = true;
        } else {
            // Re-focus an existing tab when returning to the story chapter from an earlier replay.
            const entry = await findEntryScene();
            if (!entry || operationRef.current !== operation) return false;
            ui.getStore().openEditorTabInGroup(
                createStorySceneEditorTab({ storyId: entry.storyId, sceneId: entry.sceneId }, entry.scene.name),
            );
        }
        return waitForElement('[data-tour="workspace-scene-editor"]', operation, 8000);
    }, [context, findEntryScene, waitForElement]);

    const openTitleSurface = useCallback((operation: number): boolean => {
        if (!context) return false;
        const ui = context.services.get<UIService>(Services.UI);
        const document = context.services.get<UIDocumentService>(Services.UIDocument).getDocument();
        const surface = document.surfaces.find(item => item.id === MAIN_SURFACE_ID);
        if (!surface) return false;
        showUiSurfaceEditorTab(createSurfaceEditorTab(surface), tab => {
            if (operationRef.current === operation) {
                ui.getStore().openEditorTabInGroup(tab);
            }
        });
        return true;
    }, [context]);

    const ensureStoryBaseline = useCallback(async (operation: number): Promise<boolean> => {
        if (!context || !storyBaselineRef.current) {
            const entry = await findEntryScene();
            if (!entry || operationRef.current !== operation) return false;
            storyBaselineRef.current = {
                storyId: entry.storyId,
                sceneId: entry.sceneId,
                scene: cloneJson(entry.scene),
                blockIds: new Set(Object.keys(entry.scene.blocks)),
            };
        }
        return ensureEntrySceneOpen(operation);
    }, [context, ensureEntrySceneOpen, findEntryScene]);

    const ensureCharacterBaseline = useCallback(() => {
        if (!context || characterBaselineRef.current) return;
        const characterService = context.services.get<CharacterService>(Services.Character);
        characterBaselineRef.current = new Set(
            characterService.listCharacter().map(character => character.profile.getId()),
        );
    }, [context]);

    const findNewCharacterId = useCallback((): string | null => {
        if (!context || !characterBaselineRef.current) return null;
        const characterService = context.services.get<CharacterService>(Services.Character);
        const found = characterService.listCharacter().find(character => !characterBaselineRef.current?.has(character.profile.getId()));
        return found?.profile.getId() ?? null;
    }, [context]);

    const ensureBlueprintBaseline = useCallback((operation: number): boolean => {
        if (!context) return false;
        if (!blueprintBaselineRef.current) {
            const localBp = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
            blueprintBaselineRef.current = captureAndClearTutorialBlueprint(
                localBp as unknown as TutorialBlueprintPort,
                MAIN_SURFACE_ID,
                START_ELEMENT_ID,
            );
        }
        return Boolean(blueprintBaselineRef.current) && operationRef.current === operation;
    }, [context]);

    const initializeLocalizationTarget = useCallback((): LocalizationTarget | null => {
        if (!context) return null;
        const localization = context.services.get<LocalizationService>(Services.Localization);
        const configuration = localization.getConfiguration();
        const entry = configuration.locales.find(item => item.code !== configuration.sourceLocale)
            ?? configuration.locales[0];
        if (!entry) return null;
        const target = { code: entry.code, title: entry.displayName || entry.code };
        setLocalizationTarget(previous => (
            previous?.code === target.code && previous.title === target.title ? previous : target
        ));
        return target;
    }, [context]);

    const openLocalizationTable = useCallback((target: LocalizationTarget | null) => {
        if (!context || !target) return;
        const ui = context.services.get<UIService>(Services.UI);
        ui.getStore().openEditorTabInGroup(createLocalizationEditorTab(target.code, target.title));
    }, [context]);

    const ensureVoiceBaseline = useCallback(() => {
        if (!context || voiceBaselineRef.current) return;
        const voice = context.services.get<VoiceService>(Services.Voice);
        voiceBaselineRef.current = new Set(
            voice.getConfiguration().voicedLocales.map(locale => locale.code),
        );
    }, [context]);

    const ensureVoiceTarget = useCallback(async (operation: number): Promise<LocalizationTarget | null> => {
        if (!context) return null;
        ensureVoiceBaseline();
        const voice = context.services.get<VoiceService>(Services.Voice);
        const existing = voice.getConfiguration().voicedLocales[0];
        if (existing) {
            const target = { code: existing.code, title: existing.displayName || existing.code };
            setVoiceTarget(previous => (
                previous?.code === target.code && previous.title === target.title ? previous : target
            ));
            return target;
        }

        const localization = context.services.get<LocalizationService>(Services.Localization);
        const configuration = localization.getConfiguration();
        const entry = configuration.locales.find(item => item.code !== configuration.sourceLocale)
            ?? configuration.locales[0];
        const code = entry?.code ?? configuration.sourceLocale;
        if (!code) return null;
        const requestedTitle = entry?.displayName || entry?.code || code;
        try {
            await voice.addLocale({ code, displayName: requestedTitle });
        } catch (error) {
            console.warn("[Tutorial] Could not add the sample voice language:", error);
        }
        if (operationRef.current !== operation) return null;
        const added = voice.getConfiguration().voicedLocales.find(locale => locale.code === code);
        if (!added) return null;
        const target = { code: added.code, title: added.displayName || added.code };
        setVoiceTarget(previous => (
            previous?.code === target.code && previous.title === target.title ? previous : target
        ));
        return target;
    }, [context, ensureVoiceBaseline]);

    const openVoiceTable = useCallback((target: LocalizationTarget | null) => {
        if (!context || !target) return;
        const ui = context.services.get<UIService>(Services.UI);
        ui.getStore().openEditorTabInGroup(createVoiceEditorTab(target.code, target.title));
    }, [context]);

    const finishFromBuild = useCallback(() => {
        if (!tourRunningRef.current || buildCommitHandledRef.current) return;
        buildCommitHandledRef.current = true;
        tourRunningRef.current = false;
        const runId = activeRunId;
        setActiveRunId(null);
        setBusy(false);
        transitioningRef.current = false;
        setCompletionOpen(true);
        if (runId) {
            void clearTutorialSession(runId);
        }
    }, [activeRunId]);

    const prepareStep = useCallback(async (stepId: WorkspaceStepId, operation: number): Promise<boolean> => {
        if (!context) return false;
        if (stepId === "overview" || stepId === "scene-editor" || stepId === "commands") return true;
        if (stepId === "story-panel") {
            const panelReady = await showPanelWhenReady(STORY_PANEL_ID, operation);
            if (!panelReady || operationRef.current !== operation) return false;
            if (!(await ensureEntrySceneOpen(operation))) return false;
            return waitForElement('[data-tour="workspace-story-panel"]', operation);
        }
        if (stepId === "manual") {
            const panelReady = await showPanelWhenReady(STORY_ACTION_CREATOR_PANEL_ID, operation);
            return panelReady && waitForElement('[data-tour="workspace-command-manual"]', operation);
        }
        if (stepId === "run") {
            return waitForElement('[data-tour="workspace-run"]', operation, 2500);
        }
        if (stepId === "story-add-open") {
            if (!(await ensureStoryBaseline(operation))) return false;
            return waitForElement('[data-tour="story-add-row"]', operation);
        }
        if (stepId === "story-type") {
            return waitForElement('[data-story-insert-slot]', operation);
        }
        if (stepId === "character-open-create") {
            ensureCharacterBaseline();
            const panelReady = await showPanelWhenReady(CHARACTERS_PANEL_ID, operation);
            return panelReady && waitForElement('[data-tour="characters-add"]', operation);
        }
        if (stepId === "character-name") {
            return waitForElement('[data-tour="character-create-dialog"]', operation);
        }
        if (stepId === "character-row-click") {
            const id = newCharacterIdRef.current;
            return waitForElement(
                id ? `[data-character-id="${id}"]` : '[data-tour="workspace-characters-panel"]',
                operation,
            );
        }
        if (stepId === "character-pose-add") {
            const id = newCharacterIdRef.current;
            return waitForElement(
                id ? `[data-tour="character-editor"][data-character-editor-id="${id}"]` : '[data-tour="character-editor"]',
                operation,
            );
        }
        if (stepId === "character-pose-image") {
            return waitForElement('[data-tour="character-pose-change-image"]', operation);
        }
        if (stepId === "character-asset-group") {
            return waitForElement('[data-tour="asset-selector"]', operation);
        }
        if (stepId === "character-asset-pick") {
            return waitForElement(`[data-asset-id="${NARRA_ASSET_ID}"]`, operation);
        }
        if (stepId === "ui-surfaces") {
            const panelReady = await showPanelWhenReady(UI_SURFACES_PANEL_ID, operation);
            if (!panelReady || !openTitleSurface(operation)) return false;
            return waitForElement('[data-tour="workspace-ui-surfaces-panel"], [data-surface-card="narraleaf-studio:main-surface"]', operation);
        }
        if (stepId === "ui-editor") {
            return openTitleSurface(operation) && waitForElement(UI_EDITOR_SELECTOR, operation);
        }
        if (stepId === "ui-canvas") {
            return waitForElement(UI_CANVAS_SELECTOR, operation);
        }
        if (stepId === "bp-select-start") {
            if (!ensureBlueprintBaseline(operation)) return false;
            const panelReady = await showPanelWhenReady(PROPERTIES_PANEL_ID, operation);
            if (!panelReady || !openTitleSurface(operation)) return false;
            return waitForElement(START_OUTLINE_ROW_SELECTOR, operation);
        }
        if (stepId === "bp-interaction") {
            return waitForElement('[data-property-tab="interaction"]', operation);
        }
        if (stepId === "bp-entry") {
            return waitForElement(START_BLUEPRINT_ENTRY_SELECTOR, operation);
        }
        if (stepId === "bp-cleared") {
            return waitForElement(BLUEPRINT_EDITOR_SELECTOR, operation);
        }
        if (stepId === "bp-add-click" || stepId === "bp-add-start") {
            return waitForElement(BLUEPRINT_ADD_NODE_SELECTOR, operation);
        }
        if (stepId === "bp-search-click" || stepId === "bp-search-start") {
            return waitForElement(BLUEPRINT_SEARCH_SELECTOR, operation);
        }
        if (stepId === "bp-pick-click") {
            return waitForElement(SEARCH_CLICK_SELECTOR, operation);
        }
        if (stepId === "bp-pick-start") {
            return waitForElement(SEARCH_START_SELECTOR, operation);
        }
        if (stepId === "bp-place-click" || stepId === "bp-place-start") {
            return waitForElement(GHOST_NODE_SELECTOR, operation);
        }
        if (stepId === "bp-connect") {
            return waitForElement(BLUEPRINT_EDITOR_SELECTOR, operation);
        }
        if (stepId === "bp-start-story") {
            return waitForElement(START_GAME_STORY_PARAM_SELECTOR, operation);
        }
        if (stepId === "bp-start-scene") {
            return waitForElement(START_GAME_SCENE_PARAM_SELECTOR, operation);
        }
        if (stepId === "loc-panel") {
            const panelReady = await showPanelWhenReady(LOCALIZATION_PANEL_ID, operation);
            return panelReady && waitForElement('[data-tour="localization-locale-row"], [data-tour="workspace-localization-panel"]', operation);
        }
        if (stepId === "loc-table") {
            const target = localizationTarget ?? initializeLocalizationTarget();
            if (!target) return false;
            openLocalizationTable(target);
            return waitForElement(
                `[data-editor-tab-body="localization:table:${target.code}"], [data-table-toolbar="localization"]`,
                operation,
            );
        }
        if (stepId === "voice-panel") {
            const panelReady = await showPanelWhenReady(VOICE_PANEL_ID, operation);
            return panelReady && waitForElement('[data-tour="workspace-voice-panel"], [data-tour="voice-add-language"]', operation);
        }
        if (stepId === "voice-table") {
            const target = voiceTarget ?? await ensureVoiceTarget(operation);
            if (!target || operationRef.current !== operation) return false;
            openVoiceTable(target);
            return waitForElement(
                `[data-editor-tab-body="voice:table:${target.code}"], [data-tour="workspace-voice-table"]`,
                operation,
            );
        }
        if (stepId === "build-dialog") {
            if (!workspace) return false;
            if (buildDialogOpenedRef.current && !isVisible('[data-tour="build-dialog"]')) {
                buildDialogOpenedRef.current = false;
            }
            if (!buildDialogOpenedRef.current) {
                buildDialogOpenedRef.current = true;
                buildCommitHandledRef.current = false;
                await openBuildDialog(workspace, {
                    tutorial: true,
                    initialPage: "output",
                    onTutorialCommit: finishFromBuild,
                });
            }
            if (operationRef.current !== operation) {
                if (!tourRunningRef.current) {
                    context.services.get<UIService>(Services.UI).dialogs.closeAll();
                }
                return false;
            }
            const ready = await waitForElement('[data-tour="build-dialog"]', operation);
            if (!ready && operationRef.current === operation) buildDialogOpenedRef.current = false;
            return ready;
        }
        if (stepId === "build-commit") {
            return waitForElement('[data-tour="build-start"]', operation);
        }
        return false;
    }, [
        context,
        ensureEntrySceneOpen,
        ensureStoryBaseline,
        ensureCharacterBaseline,
        ensureBlueprintBaseline,
        ensureVoiceTarget,
        finishFromBuild,
        initializeLocalizationTarget,
        isVisible,
        localizationTarget,
        openLocalizationTable,
        openTitleSurface,
        openVoiceTable,
        showPanelWhenReady,
        voiceTarget,
        waitForElement,
        workspace,
    ]);

    const advanceToStep = useCallback(async (nextIndex: number) => {
        const nextStep = WORKSPACE_STEPS[nextIndex];
        if (!nextStep || transitioningRef.current) return;
        transitioningRef.current = true;
        const operation = operationRef.current + 1;
        operationRef.current = operation;
        setBusy(true);
        try {
            const prepared = await prepareStep(nextStep.id, operation);
            if (prepared && operationRef.current === operation) {
                setStepIndex(nextIndex);
            }
        } catch (error) {
            console.warn(`[Tutorial] Could not prepare step "${nextStep.id}":`, error);
        } finally {
            if (operationRef.current === operation) {
                transitioningRef.current = false;
                setBusy(false);
            }
        }
    }, [prepareStep]);

    /**
     * Step forward, pausing on a chapter boundary so the part-complete card runs before the next
     * part's first step is prepared. Starting the next part calls {@link advanceToStep} directly.
     */
    const goToStep = useCallback(async (nextIndex: number) => {
        const nextStep = WORKSPACE_STEPS[nextIndex];
        if (!nextStep) return;
        const fromStep = WORKSPACE_STEPS[stepIndex];
        if (fromStep && nextStep.chapter !== fromStep.chapter) {
            setChapterBreak({ nextIndex, fromChapter: fromStep.chapter });
            return;
        }
        await advanceToStep(nextIndex);
    }, [advanceToStep, stepIndex]);

    const startNextChapter = useCallback(() => {
        if (!chapterBreak) return;
        const nextIndex = chapterBreak.nextIndex;
        setChapterBreak(null);
        void advanceToStep(nextIndex);
    }, [advanceToStep, chapterBreak]);

    const exitTutorial = useCallback(() => {
        const runId = activeRunId;
        tourRunningRef.current = false;
        operationRef.current += 1;
        transitioningRef.current = false;
        setBusy(false);
        buildDialogOpenedRef.current = false;
        buildCommitHandledRef.current = false;
        if (context) {
            context.services.get<UIService>(Services.UI).dialogs.closeAll();
        }
        setActiveRunId(null);
        setChapterBreak(null);
        setCompletionOpen(false);
        if (runId) {
            void clearTutorialSession(runId);
        }
    }, [activeRunId, context]);

    const handleNext = useCallback(() => {
        void goToStep(stepIndex + 1);
    }, [goToStep, stepIndex]);

    const stepTargetSelector = useCallback((stepId: WorkspaceStepId): string | null => {
        switch (stepId) {
            case "overview":
                return null;
            case "story-panel":
                return '[data-tour="workspace-story-panel"]';
            case "scene-editor":
                return '[data-tour="workspace-scene-editor"]';
            case "commands":
                return '[data-tour="workspace-command-rows"]';
            case "manual":
                return '[data-tour="workspace-command-manual"]';
            case "run":
                return '[data-tour="workspace-run"]';
            case "story-add-open":
                return '[data-tour="story-add-row"]';
            case "story-type":
                return '[data-story-insert-slot]';
            case "character-open-create":
                return '[data-tour="characters-add"]';
            case "character-name":
                return '[data-tour="character-create-name"]';
            case "character-row-click":
                return newCharacterId ? `[data-character-id="${newCharacterId}"]` : '[data-tour="workspace-characters-panel"]';
            case "character-pose-add":
                return newCharacterId
                    ? `[data-tour="character-editor"][data-character-editor-id="${newCharacterId}"] [data-tour="character-poses-add"], [data-tour="character-poses-add"]`
                    : '[data-tour="character-poses-add"], [data-tour="character-editor"]';
            case "character-pose-image":
                return '[data-tour="character-pose-change-image"]';
            case "character-asset-group":
                return `[data-asset-group-id="${NARRA_GROUP_ID}"], [data-asset-id="${NARRA_ASSET_ID}"]`;
            case "character-asset-pick":
                return `[data-asset-id="${NARRA_ASSET_ID}"]`;
            case "ui-surfaces":
                return '[data-surface-card="narraleaf-studio:main-surface"]';
            case "ui-editor":
                return UI_EDITOR_SELECTOR;
            case "ui-canvas":
                return UI_CANVAS_SELECTOR;
            case "bp-select-start":
                return START_OUTLINE_ROW_SELECTOR;
            case "bp-interaction":
                return '[data-property-tab="interaction"]';
            case "bp-entry":
                return START_BLUEPRINT_ENTRY_SELECTOR;
            case "bp-cleared":
                return BLUEPRINT_EDITOR_SELECTOR;
            case "bp-add-click":
            case "bp-add-start":
                return BLUEPRINT_ADD_NODE_SELECTOR;
            case "bp-search-click":
            case "bp-search-start":
                return BLUEPRINT_SEARCH_SELECTOR;
            case "bp-pick-click":
                return SEARCH_CLICK_SELECTOR;
            case "bp-pick-start":
                return SEARCH_START_SELECTOR;
            case "bp-place-click":
            case "bp-place-start":
                return BLUEPRINT_CANVAS_SELECTOR;
            case "bp-connect":
                return BLUEPRINT_EDITOR_SELECTOR;
            case "bp-start-story":
                return START_GAME_STORY_PARAM_SELECTOR;
            case "bp-start-scene":
                return START_GAME_SCENE_PARAM_SELECTOR;
            case "loc-panel":
                return '[data-tour="localization-locale-row"]';
            case "loc-table":
                return localizationTarget
                    ? `[data-editor-tab-body="localization:table:${localizationTarget.code}"], [data-table-toolbar="localization"]`
                    : '[data-tour="workspace-localization-panel"]';
            case "voice-panel":
                return '[data-tour="voice-add-language"], [data-tour="workspace-voice-panel"]';
            case "voice-table":
                return voiceTarget
                    ? `[data-editor-tab-body="voice:table:${voiceTarget.code}"], [data-tour="workspace-voice-table"]`
                    : '[data-tour="workspace-voice-panel"]';
            case "build-dialog":
                return '[data-tour="build-dialog"]';
            case "build-commit":
                return '[data-tour="build-start"]';
            default:
                return null;
        }
    }, [localizationTarget, newCharacterId, voiceTarget]);

    const stepPlacementSelector = useCallback((stepId: WorkspaceStepId): string | null => {
        switch (stepId) {
            case "character-asset-group":
            case "character-asset-pick":
                return '[data-tour="asset-selector"]';
            case "bp-search-click":
            case "bp-pick-click":
            case "bp-search-start":
            case "bp-pick-start":
                return BLUEPRINT_MENU_SELECTOR;
            case "bp-start-story":
            case "bp-start-scene":
                return START_GAME_NODE_SELECTOR;
            default:
                return null;
        }
    }, []);

    const blueprintPort = useCallback((): TutorialBlueprintPort | null => {
        if (!context) return null;
        return context.services.get<LocalBlueprintService>(Services.LocalBlueprint) as unknown as TutorialBlueprintPort;
    }, [context]);

    const checkStepComplete = useCallback((stepId: WorkspaceStepId): boolean => {
        if (!context) return false;
        if (stepId === "story-add-open") {
            return isVisible("[data-story-insert-slot]");
        }
        if (stepId === "story-type") {
            const baseline = storyBaselineRef.current;
            if (!baseline) return false;
            const storyService = context.services.get<StoryService>(Services.Story);
            const scene = storyService.getLoadedStoryDocument(baseline.storyId)?.scenes[baseline.sceneId];
            if (!scene) return false;
            return Object.values(scene.blocks).some(block =>
                !baseline.blockIds.has(block.id) && Boolean(getTextSegment(block)?.value.trim()),
            );
        }
        if (stepId === "character-open-create") {
            return isVisible('[data-tour="character-create-dialog"]');
        }
        if (stepId === "character-name") {
            const id = findNewCharacterId();
            if (!id) return false;
            newCharacterIdRef.current = id;
            setNewCharacterId(previous => previous === id ? previous : id);
            return !isVisible('[data-tour="character-create-dialog"]');
        }
        if (stepId === "character-row-click") {
            const id = newCharacterIdRef.current;
            return Boolean(id && isVisible(`[data-tour="character-editor"][data-character-editor-id="${id}"]`));
        }
        if (stepId === "character-pose-add") {
            return isVisible('[data-tour="character-pose-change-image"]');
        }
        if (stepId === "character-pose-image") {
            return isVisible('[data-tour="asset-selector"]');
        }
        if (stepId === "character-asset-group") {
            return isVisible(`[data-asset-id="${NARRA_ASSET_ID}"]`);
        }
        if (stepId === "character-asset-pick") {
            const id = newCharacterIdRef.current;
            if (!id) return false;
            return Boolean(
                hostDocument?.querySelector(`[data-tour="character-editor"][data-character-editor-id="${id}"] [data-pose-asset-id="${NARRA_ASSET_ID}"]`)
                ?? hostDocument?.querySelector(`[data-pose-asset-id="${NARRA_ASSET_ID}"]`),
            );
        }
        if (stepId === "bp-select-start") {
            return isVisible(`${START_OUTLINE_ROW_SELECTOR}[aria-selected="true"]`);
        }
        if (stepId === "bp-interaction") {
            return isVisible(START_BLUEPRINT_ENTRY_SELECTOR);
        }
        if (stepId === "bp-entry") {
            const blueprintId = blueprintBaselineRef.current?.blueprintId;
            return Boolean(
                blueprintId
                && isVisible(`${BLUEPRINT_EDITOR_SELECTOR}[data-blueprint-id="${blueprintId}"]`),
            );
        }
        if (stepId === "bp-add-click" || stepId === "bp-add-start") {
            return isVisible(BLUEPRINT_MENU_SELECTOR);
        }
        if (stepId === "bp-search-click") {
            return isVisible(SEARCH_CLICK_SELECTOR);
        }
        if (stepId === "bp-search-start") {
            return isVisible(SEARCH_START_SELECTOR);
        }
        if (stepId === "bp-pick-click" || stepId === "bp-pick-start") {
            return isVisible(GHOST_NODE_SELECTOR);
        }
        const blueprintSnapshot = blueprintBaselineRef.current;
        if (stepId === "bp-place-click") {
            const port = blueprintPort();
            return Boolean(port && blueprintSnapshot && tutorialBlueprintHasNode(port, blueprintSnapshot, BLUEPRINT_NODE_TYPE_EVENT_HEAD_MOUSE_CLICK));
        }
        if (stepId === "bp-place-start") {
            const port = blueprintPort();
            return Boolean(port && blueprintSnapshot && tutorialBlueprintHasNode(port, blueprintSnapshot, BLUEPRINT_NODE_TYPE_GAME_START_STORY));
        }
        if (stepId === "bp-connect") {
            const port = blueprintPort();
            return Boolean(port && blueprintSnapshot && tutorialBlueprintHasStartConnection(port, blueprintSnapshot));
        }
        if (stepId === "bp-start-story" || stepId === "bp-start-scene") {
            const port = blueprintPort();
            if (!port || !blueprintSnapshot) return false;
            const target = tutorialBlueprintStartStoryTarget(port, blueprintSnapshot);
            if (stepId === "bp-start-story") return Boolean(target?.storyId);
            return Boolean(target?.storyId && target?.sceneId);
        }
        return false;
    }, [blueprintPort, context, findNewCharacterId, hostDocument, isVisible]);

    useEffect(() => {
        if (!activeRunId || busy || chapterBreak || transitioningRef.current || !currentStep.interactive) return;
        if (currentStep.id === "bp-cleared" || currentStep.id === "build-commit") return;
        let cancelled = false;
        let timer: number | undefined;
        const run = () => {
            if (cancelled || transitioningRef.current) return;
            if (checkStepComplete(currentStep.id)) {
                void goToStep(stepIndex + 1).finally(() => {
                    if (!cancelled) {
                        timer = hostWindow?.setTimeout(run, AUTO_CHECK_MS);
                    }
                });
                return;
            }
            timer = hostWindow?.setTimeout(run, AUTO_CHECK_MS);
        };
        run();
        return () => {
            cancelled = true;
            if (timer !== undefined) hostWindow?.clearTimeout(timer);
        };
    }, [activeRunId, busy, chapterBreak, checkStepComplete, currentStep, goToStep, hostWindow, stepIndex]);

    const closeFloatingLayers = useCallback(() => {
        if (!context) return;
        const ui = context.services.get<UIService>(Services.UI);
        ui.dialogs.closeAll();
    }, [context]);

    const restoreLocalSnapshots = useCallback(async () => {
        if (!context) return;
        const storyService = context.services.get<StoryService>(Services.Story);
        const storyBaseline = storyBaselineRef.current;
        if (storyBaseline) {
            const replaced = storyService.replaceScene(
                storyBaseline.storyId,
                storyBaseline.sceneId,
                cloneJson(storyBaseline.scene),
            );
            if (!replaced) {
                throw new Error("Could not restore the tutorial story scene");
            }
        }

        const characterBaseline = characterBaselineRef.current;
        if (characterBaseline) {
            const characterService = context.services.get<CharacterService>(Services.Character);
            for (const character of characterService.listCharacter()) {
                const id = character.profile.getId();
                if (!characterBaseline.has(id)) {
                    await characterService.deleteCharacter(id);
                }
            }
        }

        const blueprintBaseline = blueprintBaselineRef.current;
        if (blueprintBaseline) {
            const port = blueprintPort();
            if (!port) throw new Error("Could not restore the tutorial blueprint");
            restoreTutorialBlueprint(port, blueprintBaseline);
        }

        const voiceBaseline = voiceBaselineRef.current;
        if (voiceBaseline) {
            const voiceService = context.services.get<VoiceService>(Services.Voice);
            for (const locale of voiceService.getConfiguration().voicedLocales) {
                if (!voiceBaseline.has(locale.code)) {
                    await voiceService.removeLocale(locale.code);
                }
            }
        }
    }, [blueprintPort, context]);

    const restoreProject = useCallback(async () => {
        if (!context) return;
        setRestoreBusy(true);
        setRestoreError(null);
        closeFloatingLayers();
        try {
            await flushPendingSaves(context, { timeoutMs: 5000 }).catch(error => {
                console.warn("[Tutorial] Could not flush before restoring the project:", error);
            });

            const revision = vcsBaselineRef.current;
            if (revision) {
                try {
                    const vcs = context.services.get<VersionControlService>(Services.VersionControl);
                    await vcs.restoreRevision(revision, { label: "Tutorial baseline" });
                    setRestoreBusy(false);
                    hostWindow?.location.reload();
                    return;
                } catch (error) {
                    console.warn("[Tutorial] Revision restore failed, falling back to local snapshots:", error);
                }
            }

            await restoreLocalSnapshots();
            await flushPendingSaves(context, { timeoutMs: 5000 }).catch(error => {
                console.warn("[Tutorial] Could not flush the locally restored project:", error);
            });
            setRestoreBusy(false);
            hostWindow?.location.reload();
        } catch (error) {
            console.error("[Tutorial] Could not restore the project:", error);
            setRestoreBusy(false);
            setRestoreError(t("tutorial.completion.restoreFailed"));
        }
    }, [closeFloatingLayers, context, hostWindow, restoreLocalSnapshots, t]);

    const openDocumentation = useCallback(() => {
        void getInterface().app.openExternal(studioDocsUrl(locale)).catch(error => {
            console.warn("[Tutorial] Could not open the documentation:", error);
        });
    }, [locale]);

    const keepProject = useCallback(() => {
        setCompletionOpen(false);
        setRestoreError(null);
        storyBaselineRef.current = null;
        characterBaselineRef.current = null;
        voiceBaselineRef.current = null;
        blueprintBaselineRef.current = null;
        vcsBaselineRef.current = null;
    }, []);

    if (!activeRunId && !completionOpen) return null;
    const targetSelector = stepTargetSelector(currentStep.id);
    const chapterLabel = t("tutorial.chapterProgress", {
        current: tutorialChapterOrdinal(currentChapter.number, locale),
        name: t(currentChapter.titleKey),
    });
    const chapterBreakFrom = chapterBreak?.fromChapter
        ? CHAPTERS.find(chapter => chapter.id === chapterBreak.fromChapter) ?? null
        : null;
    const chapterBreakNextStep = chapterBreak ? WORKSPACE_STEPS[chapterBreak.nextIndex] : null;
    const chapterBreakNext = chapterBreakNextStep
        ? CHAPTERS.find(chapter => chapter.id === chapterBreakNextStep.chapter) ?? null
        : null;
    const chapterBreakLabel = chapterBreakFrom
        ? t("tutorial.chapterProgress", {
            current: tutorialChapterOrdinal(chapterBreakFrom.number, locale),
            name: t(chapterBreakFrom.titleKey),
        })
        : t("tutorial.chapterProgress", {
            current: tutorialChapterOrdinal(1, locale),
            name: t("tutorial.chapters.creatingProject"),
        });
    const chapterBreakNextLabel = chapterBreakNext
        ? t("tutorial.chapterComplete.next", {
            chapter: t("tutorial.chapterProgress", {
                current: tutorialChapterOrdinal(chapterBreakNext.number, locale),
                name: t(chapterBreakNext.titleKey),
            }),
        })
        : "";

    return (
        <>
            {activeRunId && chapterBreak ? (
                <TutorialOverlay
                    open
                    currentStep={chapterBreakFrom ? chapterSteps.length - 1 : PROJECT_CHAPTER_STEP_COUNT - 1}
                    totalSteps={chapterBreakFrom ? chapterSteps.length : PROJECT_CHAPTER_STEP_COUNT}
                    chapterLabel={chapterBreakLabel}
                    title={t("tutorial.chapterComplete.title")}
                    description={chapterBreakNextLabel}
                    nextLabel={t("tutorial.chapterComplete.startNext")}
                    onNext={startNextChapter}
                    onExit={exitTutorial}
                />
            ) : activeRunId ? (
                <TutorialOverlay
                    open
                    currentStep={chapterStepIndex}
                    totalSteps={chapterSteps.length}
                    chapterLabel={chapterLabel}
                    title={t(currentStep.titleKey)}
                    description={t(currentStep.descriptionKey)}
                    targetSelector={targetSelector}
                    placementSelector={stepPlacementSelector(currentStep.id)}
                    onNext={currentStep.interactive ? undefined : handleNext}
                    onExit={exitTutorial}
                    busy={busy}
                    interactive={Boolean(currentStep.interactive)}
                />
            ) : null}
            <TutorialCompleteDialog
                open={completionOpen}
                busy={restoreBusy}
                error={restoreError}
                onOpenDocs={openDocumentation}
                onKeep={keepProject}
                onRestore={() => { void restoreProject(); }}
            />
        </>
    );
}
