import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type PointerEvent as ReactPointerEvent,
    type SetStateAction,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { AGENT_HOLD_SHIELD_ATTRIBUTE, prepareWindowCapture } from "../agentHoldShield";
import { useDevModeReadOnly } from "../devModeReadOnly";
import { Bug, Camera, Check, ChevronsRight, ExternalLink, EyeOff } from "lucide-react";
import { StageViewportFrame } from "@/lib/ui-editor/runtime/app/StageViewportFrame";
import { GAME_STAGE_BASE_CLASS_NAME } from "@/lib/ui-editor/runtime/app/gameStageBase";
import { StageLetterbox } from "@/lib/ui-editor/runtime/app/StageLetterbox";
import type { ElementRendererRegistry } from "@/lib/ui-editor/runtime/ElementRendererRegistry";
import type { UIDocument, UISurface } from "@shared/types/ui-editor/document";
import type { DevModeBundle, DevModeEntry } from "@shared/types/devMode";
import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import { GLOBAL_MAIN_OWNER_KEY } from "@shared/blueprint/ownerKey";
import type { BlueprintPersistenceProjectRef } from "@shared/types/ipcEvents";
import type { DevModeSaveProjectRef } from "@shared/types/devModeSave";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import type { StageCaptureRequest } from "@shared/utils/stageCapture";
import { getInterface } from "@/lib/app/bridge";
import { AppHost, AppProtocol } from "@shared/types/constants";
import { useTranslation } from "@/lib/i18n";
import { useFloatingLayer } from "@/lib/components/layout";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import type { BlueprintRuntimeCore } from "@/lib/ui-editor/runtime/game/useBlueprintRuntimeCore";
import type { WidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import {
    BlueprintRuntimeDebugPanel,
    DEFAULT_OUTPUT_LOG_LEVELS,
    type BlueprintOutputLogLevel,
} from "./BlueprintRuntimeDebugPanel";
import { DevModeWidgetHighlight } from "./DevModeWidgetHighlight";
import { DevModeSafeAreaOverlay } from "./DevModeSafeAreaOverlay";
import { isSafeAreaPresetId } from "@/lib/ui-editor/preview/surfacePreviewFrames";
import { DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG } from "@shared/types/gameRuntime";
import { StoryRuntimeDebugPanel } from "./StoryRuntimeDebugPanel";
import { SavesDebugPanel } from "./SavesDebugPanel";
import { BlueprintDebuggerProvider } from "./debugger/BlueprintDebuggerContext";
import { BlueprintDebuggerOverlay } from "./debugger/BlueprintDebuggerOverlay";
import { BlueprintDebuggerPanel } from "./debugger/BlueprintDebuggerPanel";
import type { DevModePanelChrome } from "./DevModePanelChrome";
import { GameApp, type GameAppTestControls } from "@/lib/ui-editor/runtime/app/GameApp";
import { browserPlaytestClock, runAgentDriveAction } from "../agentPlaytestDrive";
import type {
    GameAppBootAction,
    GameAppCompositeView,
    GameAppFrameContext,
    GameAppHost,
    GameAppOverlayContext,
    GameAppSaveBridge,
    GameAppSaveStore,
    GameAppStoryRuntimeBridge,
} from "@/lib/ui-editor/runtime/app/GameAppHost";
import { RuntimePluginHostController } from "@/lib/ui-editor/runtime/plugins/runtimePluginHostController";
import { locatePlayHeadRow, type StoryRowLocation } from "./storyRuntimeDebugModel";
import { LayerStackPanel } from "./LayerStackPanel";
import { RuntimeIssueStrip } from "./RuntimeIssueStrip";
import { RuntimeIssuesPanel } from "./RuntimeIssuesPanel";
import {
    appendRuntimeIssue,
    runtimeIssueForAgent,
    assetResolutionIssues,
    blueprintDebugEventIssue,
    locateRuntimeIssue,
    reconcileRuntimeIssues,
    runtimeIssueKey,
    runtimePluginFailureIssue,
    type LocatedRuntimeIssue,
} from "./runtimeIssueModel";
import { reportableRuntimePluginExclusions } from "./runtimePluginExclusions";
import { AssetResolutionLedger, type AssetResolutionReporter } from "@/lib/ui-editor/runtime/assetResolution";
import { formatKeybinding } from "@/lib/workspace/services/ui/keybindingFormat";
import { isMacPlatform } from "@/lib/app/platform";
import { useDevModeRuntimePlugins } from "../hooks/useDevModeRuntimePlugins";
import type { DevModeLaunchRequest } from "../hooks/useDevModePayload";
import { devModeAssetPrewarmKey } from "@shared/devMode/assetRevision";
import { resolveDevModeViewportSize } from "./devModeViewport";
import { WINDOW_SCALE_DESIGN } from "@shared/types/appWindow";
import { currentWindowScale, scaledDesign } from "@shared/utils/windowGeometry";
import { createDevModePuppetHost, listDevModePuppetBackendModules } from "../devModePuppetHost";
import { registerDevModePuppetHost } from "@/lib/ui-editor/runtime/game/surfacePuppetHosts";
import { clearDevModeAssetUrls, publishDevModeAssetUrls } from "@/lib/ui-editor/runtime/devModeAssetUrls";
import { BootScreenView } from "@/lib/ui-editor/runtime/app/BootScreenView";
import { useDevModeInterfaceWarmup } from "./useDevModeInterfaceWarmup";
import { resolveSurfaceInitialBackgroundColor } from "@shared/utils/gameRuntimeEntrySurface";
import { pluginDisplayName } from "@shared/utils/pluginDisplayText";
import { bootScreenAccent } from "@/lib/ui-editor/runtime/app/bootScreenAccent";

type DevModeContentProps = {
    bundle: DevModeBundle | null;
    entry: DevModeEntry | null;
    /** A story this window has been asked to start in place; see {@link DevModeLaunchRequest}. */
    launchRequest: DevModeLaunchRequest | null;
    projectPath: string | null;
    surface: UISurface | null;
    surfaceId: string;
    rendererRegistry: ElementRendererRegistry;
    scale: number;
    handleAspectUpdate: (metrics: { scale: number }) => void;
    sessionError: string | null;
    onDismissSessionError: () => void;
};

/**
 * One panel per SUBJECT. `issues` is what has gone wrong, `story` the running story, `interface` the
 * running UI, `layers` everything on screen at once and who owns input, `saves` what is on disk and
 * the project-wide persistent store, `debugger` stopped execution — the last one is separate because
 * a thing that halts the game and decides what gets recorded is an instrument, not a subject.
 */
type DevModeDebugPanelId = "none" | "issues" | "interface" | "layers" | "story" | "saves" | "debugger";

/**
 * Toggles the debug FAB back after it has been hidden.
 *
 * The menu item that hides it shows this chord beside itself, which is the whole reason hiding is
 * safe to offer: the author reads the way back at the moment they take the button away. `mod+` is
 * the shape the run area's other binding already uses (fast-forward is `mod+arrowright`).
 */
const DEBUG_FAB_TOGGLE_BINDING = "mod+shift+d";

/** Fast-forward to the next choice — shown beside its menu item for the same reason. */
const FAST_FORWARD_BINDING = "mod+arrowright";

/**
 * Open the playing line in the workspace story editor. Bound as well as listed because this is the
 * step an author takes over and over: read a line, go and edit it, come back to a reloaded game.
 * Reaching it through a menu every time is the part that makes the loop expensive.
 */
const LOCATE_STORY_ROW_BINDING = "mod+shift+l";
const PLAYTEST_FEEDBACK_BINDING = "mod+shift+f";

/** The debug button's menu rows, for the keyboard walk its floating layer gives it. */
const DEVTOOLS_MENU_ITEM_SELECTOR = '[role="menuitem"]';

/** Nothing acknowledged yet. One frozen instance so a reset is not a new object every time. */
const NO_ACKNOWLEDGED_KEYS: ReadonlySet<string> = new Set();

/** Width the debug drawer takes off the stage while it is open. */
const DEBUG_PANEL_WIDTH = 380;

/** Gap kept between a floating panel and the edge of the run area, and the clamp it is held to. */
const FLOAT_PANEL_MARGIN = 16;

/**
 * How tall a floating panel is: tall enough to read a timeline in, short enough that it can still be
 * moved vertically. `h-full` would be a panel that floats and cannot be dragged out of the way in
 * the one axis that matters.
 */
const FLOAT_PANEL_HEIGHT = `min(560px, calc(100% - ${FLOAT_PANEL_MARGIN * 2}px))`;

/** Position of a floating panel inside the run area; `null` means "still at the default anchor". */
type FloatPanelPosition = { x: number; y: number } | null;

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

/**
 * The box a floating panel is clamped inside, and where the panel currently sits in it.
 *
 * Read off the DOM rather than tracked in state on purpose: the run area is the panel's own
 * `offsetParent`, so this is the same box the browser positions it against, and it stays correct
 * whether the panel is anchored by `right` (its default) or by an explicit `left` from a drag.
 */
function measureFloatBounds(panel: HTMLElement | null): {
    left: number;
    top: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
} | null {
    const parent = panel?.offsetParent as HTMLElement | null;
    if (!panel || !parent) {
        return null;
    }
    const area = parent.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    return {
        left: box.x - area.x,
        top: box.y - area.y,
        minX: FLOAT_PANEL_MARGIN,
        maxX: Math.max(FLOAT_PANEL_MARGIN, area.width - box.width - FLOAT_PANEL_MARGIN),
        minY: FLOAT_PANEL_MARGIN,
        maxY: Math.max(FLOAT_PANEL_MARGIN, area.height - box.height - FLOAT_PANEL_MARGIN),
    };
}

/** Studio-only debug tools: floating action button, tools menu, and the live-debug panels. */
function DevModeDebugOverlay(props: {
    core: BlueprintRuntimeCore;
    bundle: DevModeBundle;
    uidoc: UIDocument;
    activeSurfaceId: string;
    widgetRuntimeStore: WidgetRuntimeStateStore;
    projectPath: string | null;
    fastForwardToNextChoice: () => Promise<void>;
    storyRuntime: GameAppStoryRuntimeBridge;
    /** Save slots for the Saves panel, on the game's own Save/Load paths. */
    saves: GameAppSaveBridge;
    /** The composite stack for the Layers panel, with input ownership already resolved. */
    composite: GameAppCompositeView;
    /** Owned by DevModeContent so the drawer survives a game-session remount (every timeline jump). */
    activePanel: DevModeDebugPanelId;
    setActivePanel: (update: (previous: DevModeDebugPanelId) => DevModeDebugPanelId) => void;
    /** Dock/float mode, owned at the same level and for the same reason as `activePanel`. */
    panelFloating: boolean;
    setPanelFloating: Dispatch<SetStateAction<boolean>>;
    floatPosition: FloatPanelPosition;
    setFloatPosition: Dispatch<SetStateAction<FloatPanelPosition>>;
    /** Which log levels the Output list shows AND records; owned above for the reason below. */
    outputLogLevels: ReadonlySet<BlueprintOutputLogLevel>;
    setOutputLogLevels: Dispatch<SetStateAction<ReadonlySet<BlueprintOutputLogLevel>>>;
    /** Everything that has gone wrong, for the Issues panel. Owned above, and cleared on reload. */
    sessionError: string | null;
    onDismissSessionError: () => void;
    issues: readonly LocatedRuntimeIssue[];
    onDismissIssue: (id: string) => void;
    onDismissAllIssues: () => void;
    /** Whether the debug FAB is hidden for this window; same owner and reason as `activePanel`. */
    fabHidden: boolean;
    setFabHidden: Dispatch<SetStateAction<boolean>>;
    /** Safe-area preset the stage overlay is drawing; owned above, picked in the Interface panel. */
    safeAreaId: string | null;
    setSafeAreaId: Dispatch<SetStateAction<string | null>>;
}) {
    const {
        core, bundle, uidoc, activeSurfaceId, widgetRuntimeStore, projectPath, fastForwardToNextChoice, storyRuntime,
        saves, composite,
        activePanel, setActivePanel,
        panelFloating, setPanelFloating, floatPosition, setFloatPosition,
        outputLogLevels, setOutputLogLevels,
        sessionError, onDismissSessionError, issues, onDismissIssue, onDismissAllIssues,
        fabHidden, setFabHidden,
        safeAreaId, setSafeAreaId,
    } = props;
    const { t } = useTranslation();
    const [devtoolsMenuOpen, setDevtoolsMenuOpen] = useState(false);
    const [fastForwarding, setFastForwarding] = useState(false);
    const readOnly = useDevModeReadOnly();
    /** The row the play head is on, kept current by the effect below. Null while nothing is playing. */
    const [playHeadRow, setPlayHeadRow] = useState<StoryRowLocation | null>(null);
    /** Set when the workspace could not be pointed at the row; cleared whenever the menu opens. */
    const [locateFailed, setLocateFailed] = useState(false);
    const [feedbackFailed, setFeedbackFailed] = useState(false);
    const devtoolsFabRef = useRef<HTMLButtonElement>(null);
    const devtoolsMenuRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    /** Where the panel is being dragged to right now; `null` whenever no drag is in flight. */
    const [dragPosition, setDragPosition] = useState<FloatPanelPosition>(null);
    /**
     * The widget the drawer is currently pointing at, drawn over the stage. Owned here because the
     * highlight is a sibling of the panel that asks for it, not a child of it.
     */
    const [highlightedElementId, setHighlightedElementId] = useState<string | null>(null);
    /** Tears down an in-flight title-bar drag (also on unmount, so no listener outlives the panel). */
    const endDragRef = useRef<(() => void) | null>(null);
    useEffect(() => () => endDragRef.current?.(), []);
    const activeFloatPosition = dragPosition ?? floatPosition;

    /**
     * Arm verbose capture from the author's log-level choice.
     *
     * Verbose tracing is dropped at the DebugBridge unless something asks for it (it fires at least
     * twice per executed node), so the level selection has to drive what is RECORDED and not just
     * what the Output list shows.
     *
     * That is why this lives out here beside the stage rather than in the panel that owns the
     * checkbox. The panel is unmounted the moment the drawer is closed, and it used to turn capture
     * off on the way out: closing the drawer silently stopped recording, and every verbose event
     * emitted while it was closed was gone for good — a view deciding what the session records.
     *
     * There is deliberately no cleanup that turns it off. Each GameApp session builds its own
     * DebugBridge (`useBlueprintRuntimeCore`) and the old one is discarded with the session, so the
     * only thing an off-on-unmount could do is reintroduce the same bug one level up. Re-running on
     * `core.debug` is what re-arms the NEW bridge after a timeline jump, which is the same reason
     * `activePanel` is hoisted (see its declaration).
     */
    useEffect(() => {
        core.debug.setVerboseCaptureEnabled(outputLogLevels.has("verbose"));
    }, [core.debug, outputLogLevels]);

    /** The row the running story is on, or null while nothing is playing. */
    const readPlayHeadRow = useCallback(
        () => locatePlayHeadRow(
            bundle.storyLibrary?.documents,
            storyRuntime.getStoryContext(),
            storyRuntime.getActionIdBindings(),
            storyRuntime.getCurrentActionId(),
        ),
        [bundle, storyRuntime],
    );

    // Mirror the play head to the workspace story editor (row highlight) whenever a story runs, even
    // with the debug panels closed. Coalesced to one forward per frame; the workspace reveals the row
    // in-place without stealing focus, and quietly ignores it when no matching editor is open.
    //
    // The same pass keeps `playHeadRow` current, which is what tells the menu whether there is a line
    // to open. Held rather than read on render because the play head advances outside React, and a
    // menu item that says "no line" while a line is on screen is worse than no item at all. The
    // click re-reads it anyway (see `handleLocateStoryRow`), so this state decides the affordance,
    // never the destination.
    useEffect(() => {
        let raf = 0;
        let last: StoryRowLocation | null = null;
        const flush = (): void => {
            raf = 0;
            const located = readPlayHeadRow();
            // Compared field by field rather than through a joined key: the three ids are opaque
            // strings, and any separator picked for them is a separator one of them could contain.
            if (
                located?.storyId === last?.storyId
                && located?.sceneId === last?.sceneId
                && located?.blockId === last?.blockId
            ) {
                return;
            }
            last = located;
            setPlayHeadRow(located);
            if (!located || !projectPath) {
                return;
            }
            try {
                getInterface().devMode.forwardStoryRow({ projectPath, ...located });
            } catch (error) {
                console.warn("[DevMode] failed to forward story row", error);
            }
        };
        // Seeded rather than waiting for the next action: a session sitting on a line — paused at a
        // choice, or freshly restored — has a play head the menu has to know about already.
        flush();
        const unsubscribe = storyRuntime.subscribeCurrentAction(() => {
            if (!raf) {
                raf = requestAnimationFrame(flush);
            }
        });
        return () => {
            if (raf) {
                cancelAnimationFrame(raf);
            }
            unsubscribe();
        };
    }, [projectPath, storyRuntime, readPlayHeadRow]);

    /**
     * Open the line that is playing in the workspace story editor, and bring that window forward.
     *
     * Deliberately the rude channel — it opens a tab and takes focus — because it only ever runs
     * because the author asked for it. The quiet one is the highlight forwarded above.
     *
     * The row is read at click time, not taken from `playHeadRow`: the two are the same value for
     * all but the frame the head moves in, and the one the author is looking at is the one on
     * screen now.
     */
    const handleLocateStoryRow = useCallback(async () => {
        const located = readPlayHeadRow();
        if (!projectPath || !located) {
            return;
        }
        setLocateFailed(false);
        const result = await getInterface().devMode.openStoryRowInWorkspace({ projectPath, ...located });
        if (!result.success) {
            // Said in the menu, and the menu is opened to say it: this window has no other surface to
            // report from, and a chord that quietly does nothing is the one failure mode worth
            // spending two lines on. A hidden button has no menu, and stays hidden — what may cover
            // the game is the author's decision, not a failure's.
            setLocateFailed(true);
            setDevtoolsMenuOpen(true);
            return;
        }
        setDevtoolsMenuOpen(false);
    }, [projectPath, readPlayHeadRow]);

    /**
     * Take a picture of the game and hand it to the project's workspace as a playtest note.
     *
     * This window has no Team reach of its own, so it only takes the picture: the workspace asks for
     * the note, puts the picture on the server and opens the thread, anchored at the line playing now
     * when there is one. The menu is closed first, and a frame let go by, so the picture is of the
     * game rather than of the menu over it.
     */
    const handlePlaytestFeedback = useCallback(async () => {
        if (!projectPath) {
            return;
        }
        setDevtoolsMenuOpen(false);
        setFeedbackFailed(false);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const result = await getInterface().devMode.sendPlaytestFeedback({ projectPath, row: readPlayHeadRow() });
        if (!result.success) {
            setFeedbackFailed(true);
            setDevtoolsMenuOpen(true);
        }
    }, [projectPath, readPlayHeadRow]);

    const handleFastForward = useCallback(async () => {
        setDevtoolsMenuOpen(false);
        if (fastForwarding || readOnly) {
            return;
        }
        setFastForwarding(true);
        try {
            await fastForwardToNextChoice();
        } catch {
            // No game running, or the run was interrupted — a debug affordance, so swallow quietly.
        } finally {
            setFastForwarding(false);
        }
    }, [fastForwarding, fastForwardToNextChoice, readOnly]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            // Ctrl/Cmd + → : fast-forward to the next choice. Not from a text field, where the same
            // keys move the caret to the end of the line - a variable's value being edited in the
            // debug drawer jumped the story instead.
            const inTextField = e.target instanceof Element
                && e.target.closest("input, textarea, [contenteditable=\"true\"], [role=\"textbox\"]") !== null;
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === "ArrowRight" && !inTextField) {
                e.preventDefault();
                void handleFastForward();
            }
            // Ctrl/Cmd + Shift + D : show or hide the debug button. Listened for whether or not it
            // is currently hidden, because getting it BACK is the only thing this binding is for.
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "d") {
                e.preventDefault();
                setDevtoolsMenuOpen(false);
                setFabHidden(previous => !previous);
            }
            // Ctrl/Cmd + Shift + L : open the playing line in Studio. Listened for while the button
            // is hidden too — it is an author's shortcut back to the editor, not a debug tool.
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
                e.preventDefault();
                void handleLocateStoryRow();
            }
            // Ctrl/Cmd + Shift + F : a playtest note - a picture of the game, sent to the workspace.
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
                e.preventDefault();
                void handlePlaytestFeedback();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleFastForward, handleLocateStoryRow, handlePlaytestFeedback, setFabHidden]);

    useEffect(() => {
        if (!devtoolsMenuOpen) {
            return;
        }
        const onPointerDown = (e: PointerEvent) => {
            const t = e.target as Node;
            if (devtoolsFabRef.current?.contains(t)) {
                return;
            }
            if (devtoolsMenuRef.current?.contains(t)) {
                return;
            }
            setDevtoolsMenuOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => document.removeEventListener("pointerdown", onPointerDown, true);
    }, [devtoolsMenuOpen]);

    // The debug button's menu: focus goes to its first live item, the arrows walk it, Escape closes
    // it and nothing else, and closing it hands focus back to the button.
    useFloatingLayer({
        open: devtoolsMenuOpen,
        onClose: () => setDevtoolsMenuOpen(false),
        panelRef: devtoolsMenuRef,
        ownerRefs: [devtoolsFabRef],
        itemSelector: DEVTOOLS_MENU_ITEM_SELECTOR,
    });

    // Escape closes the open drawer. Heard last, on the window's bubble phase, and only for a key
    // nothing else has answered: an Escape that closed one of the drawer's own menus or dropdowns
    // (each a floating layer, which stops the key) or reverted a field in it (which prevents it) is
    // spent there and must not take the whole drawer with it. Nothing is stopped here either, so the
    // game, which listens to this window's keys too, still hears every Escape it would have.
    useEffect(() => {
        if (activePanel === "none") {
            return;
        }
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || e.defaultPrevented || isImeKeyEvent(e)) {
                return;
            }
            setActivePanel(() => "none");
            e.preventDefault();
        };
        // An Escape aimed at nothing in particular - the focus on the page itself, as it is after
        // a click on the game - is taken here, before the game hears it: it closed the drawer and,
        // in the same press, opened the game's pause menu behind it. Keys aimed at the drawer's own
        // fields and menus still take the bubble path above.
        const onKeyDownCapture = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || e.defaultPrevented || isImeKeyEvent(e)) {
                return;
            }
            const target = e.target;
            if (target !== document.body && target !== document.documentElement) {
                return;
            }
            setActivePanel(() => "none");
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keydown", onKeyDownCapture, true);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("keydown", onKeyDownCapture, true);
        };
    }, [activePanel, setActivePanel]);

    /**
     * Drag a floating panel by its title bar.
     *
     * Real pointer input: `pointerdown` on the title bar, then `pointermove` / `pointerup` on the
     * window. HTML5 `draggable` is not an option here — in this repo it needs a `.nl-drag-source`
     * opt-in, and it would be dragging a *thing* rather than moving a window-like panel.
     *
     * Two details that are not incidental:
     *  - the window listeners are registered in the CAPTURE phase, so a `stopPropagation` anywhere
     *    inside the running game (whose stage is directly under the panel) cannot swallow the drag;
     *  - the live position is the overlay's OWN state and is handed to the owner only on release, so
     *    a drag re-renders the panel and not GameApp — the whole running game — per pointermove.
     */
    const handleTitleBarPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        if (!panelFloating || event.button !== 0) {
            return;
        }
        // Never steal a press aimed at a control that lives in the title bar (the snapshot select,
        // the mode toggle). Those are not drag handles.
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, [role="button"], [role="switch"], select, input, textarea, [role="combobox"], [role="listbox"]')) {
            return;
        }
        const bounds = measureFloatBounds(panelRef.current);
        if (!bounds) {
            return;
        }
        endDragRef.current?.();

        const startX = event.clientX;
        const startY = event.clientY;
        let moved: { x: number; y: number } | null = null;

        const onMove = (move: PointerEvent): void => {
            // Clamped every frame, not just at the end: the panel has to stay inside the run area
            // for the whole gesture, or "drag it past the edge" briefly shows a half-off panel.
            const next = {
                x: clamp(bounds.left + (move.clientX - startX), bounds.minX, bounds.maxX),
                y: clamp(bounds.top + (move.clientY - startY), bounds.minY, bounds.maxY),
            };
            moved = next;
            setDragPosition(next);
        };
        const detach = (): void => {
            window.removeEventListener("pointermove", onMove, true);
            window.removeEventListener("pointerup", onUp, true);
            window.removeEventListener("pointercancel", onUp, true);
            endDragRef.current = null;
        };
        function onUp(): void {
            detach();
            // A press with no movement is a click on the title bar, not a drag: leave the position
            // alone rather than pinning the panel to wherever it happened to already be. Both
            // updates land in one render, so handing the position over never flickers.
            if (moved) {
                setFloatPosition(moved);
            }
            setDragPosition(null);
        }

        endDragRef.current = detach;
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onUp, true);
        // Suppress the text selection a press-and-drag across the title would otherwise start.
        event.preventDefault();
    }, [panelFloating, setFloatPosition]);

    // Keep a dragged panel inside the run area when the area itself changes (window resize, the
    // session-error banner appearing). Only ever pulls the panel back in; it never moves one that
    // still fits.
    useEffect(() => {
        const panel = panelRef.current;
        const parent = panel?.offsetParent as HTMLElement | null;
        if (!panelFloating || !panel || !parent || typeof ResizeObserver === "undefined") {
            return;
        }
        const reclamp = (): void => {
            setFloatPosition(previous => {
                const bounds = measureFloatBounds(panelRef.current);
                if (!previous || !bounds) {
                    return previous;
                }
                const x = clamp(previous.x, bounds.minX, bounds.maxX);
                const y = clamp(previous.y, bounds.minY, bounds.maxY);
                return x === previous.x && y === previous.y ? previous : { x, y };
            });
        };
        const observer = new ResizeObserver(reclamp);
        observer.observe(parent);
        return () => observer.disconnect();
    }, [panelFloating, activePanel, setFloatPosition]);

    const panelChrome = useMemo<DevModePanelChrome>(() => ({
        floating: panelFloating,
        onToggleFloating: () => setPanelFloating(previous => !previous),
        onTitleBarPointerDown: handleTitleBarPointerDown,
    }), [panelFloating, setPanelFloating, handleTitleBarPointerDown]);

    /**
     * The drawer's subjects, in menu order.
     *
     * One list rather than a menu tuple beside an aria-label switch: the panel's accessible name IS
     * the name the author picked it by, and two places deriving it separately is how one of them
     * ends up naming a panel the drawer is no longer showing.
     */
    const panels = useMemo(
        () => ([
            // First because it is the one an author is sent to rather than one they go looking for:
            // the strip at the top of the window opens it.
            ["issues", t("devMode.issues.title")],
            ["story", t("devMode.runtime.title")],
            ["interface", t("devMode.devtools.title")],
            // Beside Interface: the same running UI, read as a stack rather than as a tree.
            ["layers", t("devMode.layers.title")],
            ["saves", t("devMode.saves.title")],
            ["debugger", t("devMode.debugger.title")],
        ] as [Exclude<DevModeDebugPanelId, "none">, string][]),
        [t],
    );
    const activePanelLabel = panels.find(([id]) => id === activePanel)?.[1] ?? "";

    /**
     * Whether there is a line to open. A story that is not running has none, and neither does a
     * window with no project behind it (the workspace is named by path).
     */
    const canLocateRow = playHeadRow !== null && projectPath !== null;

    // Rendered once for the platform rather than per item: the chord a menu shows has to be the one
    // the key handler above actually listens for, and `mod` is not what either of them is called.
    const shortcuts = useMemo(() => {
        const mac = isMacPlatform();
        return {
            fastForward: formatKeybinding(FAST_FORWARD_BINDING, mac),
            hideFab: formatKeybinding(DEBUG_FAB_TOGGLE_BINDING, mac),
            locateRow: formatKeybinding(LOCATE_STORY_ROW_BINDING, mac),
            feedback: formatKeybinding(PLAYTEST_FEEDBACK_BINDING, mac),
        };
    }, []);

    return (
        <BlueprintDebuggerProvider
            session={core.debugSession}
            blueprintDocument={bundle.ui.localBlueprints}
            projectPath={projectPath}
        >
            <AnimatePresence>
                {activePanel !== "none" ? (
                    // Docked, this is a flex SIBLING of the stage, not an overlay: the stage yields
                    // the width and re-fits (StageViewportFrame measures its own box), so opening the
                    // panel never crops what is being debugged. Floating, the very same element goes
                    // out of flow — which is what hands the width back to the stage, again by the
                    // frame measuring itself rather than by anyone computing a width for it.
                    //
                    // One element across both modes, and one key: two elements cross-fading would put
                    // two `role="complementary"` boxes in the DOM at once, and everything that looks
                    // the panel up — assistive tech included — takes the first one it finds.
                    <motion.div
                        key={activePanel}
                        ref={panelRef}
                        role="complementary"
                        aria-label={activePanelLabel}
                        className={
                            panelFloating
                                // Floating, the panel is separated from the stage under it by a
                                // plain `border` rather than a `ring`. A ring is drawn as another
                                // `box-shadow` layer, which is the property the panel's own drop
                                // shadow already uses; a border is a property of its own, and it is
                                // part of the box `overflow-hidden` clips the body to.
                                ? "pointer-events-auto absolute z-30 overflow-hidden rounded-lg border border-edge-strong shadow-2xl"
                                : "pointer-events-auto relative z-30 h-full shrink-0 overflow-hidden"
                        }
                        style={panelFloating
                            ? {
                                height: FLOAT_PANEL_HEIGHT,
                                top: activeFloatPosition ? activeFloatPosition.y : FLOAT_PANEL_MARGIN,
                                // Anchored to the trailing edge until it is dragged — the corner it
                                // was docked at, and the one place a 380px panel is guaranteed not to
                                // sit on top of the stage it is there to observe. Both edges are
                                // always written, so switching anchors is a value change rather than
                                // a property React has to remember to remove.
                                left: activeFloatPosition ? activeFloatPosition.x : "auto",
                                right: activeFloatPosition ? "auto" : FLOAT_PANEL_MARGIN,
                            }
                            : undefined}
                        // Only the box animates; the body inside keeps its full width so the panel's
                        // own layout does not reflow on the way in.
                        initial={{ width: 0 }}
                        animate={{ width: DEBUG_PANEL_WIDTH }}
                        exit={{ width: 0 }}
                        transition={{ type: "tween", duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    >
                        <div className="absolute inset-y-0 right-0" style={{ width: DEBUG_PANEL_WIDTH }}>
                            {activePanel === "issues" ? (
                                <RuntimeIssuesPanel
                                    sessionError={sessionError}
                                    onDismissSessionError={onDismissSessionError}
                                    issues={issues}
                                    onDismissIssue={onDismissIssue}
                                    onDismissAllIssues={onDismissAllIssues}
                                    projectPath={projectPath}
                                    className="h-full min-h-0 w-full"
                                    chrome={panelChrome}
                                />
                            ) : activePanel === "debugger" ? (
                                <BlueprintDebuggerPanel className="h-full min-h-0 w-full" chrome={panelChrome} />
                            ) : activePanel === "layers" ? (
                                <LayerStackPanel
                                    composite={composite}
                                    className="h-full min-h-0 w-full"
                                    chrome={panelChrome}
                                />
                            ) : activePanel === "story" ? (
                                <StoryRuntimeDebugPanel
                                    storyRuntime={storyRuntime}
                                    scopeBridge={core.scopeBridge}
                                    bundle={bundle}
                                    projectPath={projectPath}
                                    className="h-full min-h-0 w-full"
                                    chrome={panelChrome}
                                />
                            ) : activePanel === "saves" ? (
                                <SavesDebugPanel
                                    saves={saves}
                                    storyRuntime={storyRuntime}
                                    scopeBridge={core.scopeBridge}
                                    bundle={bundle}
                                    className="h-full min-h-0 w-full"
                                    chrome={panelChrome}
                                />
                            ) : (
                                <BlueprintRuntimeDebugPanel
                                    debug={core.debug}
                                    blueprintDocument={bundle.ui.localBlueprints}
                                    uiDocument={uidoc}
                                    activeSurfaceId={activeSurfaceId}
                                    scopeBridge={core.scopeBridge}
                                    widgetRuntimeStore={widgetRuntimeStore}
                                    projectPath={projectPath}
                                    outputLogLevels={outputLogLevels}
                                    setOutputLogLevels={setOutputLogLevels}
                                    onHighlightElement={setHighlightedElementId}
                                    safeAreaId={safeAreaId}
                                    setSafeAreaId={setSafeAreaId}
                                    className="h-full min-h-0 w-full"
                                    chrome={panelChrome}
                                />
                            )}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            {/* Hidden means gone, not faded: a ghost circle still sits on top of the game, which is
                the complaint. The chord in the menu item is the way back, and it is listened for
                above whether the button is on screen or not. */}
            <div className={`pointer-events-none absolute inset-0 z-40 ${fabHidden ? "hidden" : ""}`}>
                <div className="pointer-events-auto absolute bottom-3 left-3">
                    <div className="relative flex w-11 flex-col items-start">
                        {devtoolsMenuOpen ? (
                            // 18rem, not the 15rem that fitted when every item was a one-word panel
                            // name: the two action items carry a sentence AND a chord, and measured
                            // against all three locales the shorter box cut the label in half.
                            <div
                                ref={devtoolsMenuRef}
                                role="menu"
                                aria-label={t("devMode.devtools.menuAria")}
                                className="absolute bottom-full left-0 z-10 mb-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-md border border-edge bg-surface-overlay py-1 shadow-lg"
                            >
                                {/* First, and above the panels: this is the one an author reaches
                                    for while READING a line rather than while debugging one — the
                                    step back to the editor that the whole edit-and-reload loop is
                                    made of. Disabled rather than hidden while nothing is playing,
                                    so the menu does not change shape between two runs. */}
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={!canLocateRow}
                                    className={`flex w-full cursor-default items-center gap-2 px-3 py-2 text-left text-xs transition-colors ${
                                        canLocateRow
                                            ? "text-fg-muted hover:bg-fill hover:text-fg"
                                            : "text-fg-subtle"
                                    }`}
                                    onClick={() => { void handleLocateStoryRow(); }}
                                >
                                    <span
                                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                                        aria-hidden
                                    >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {t("devMode.devtools.locateRow")}
                                    </span>
                                    <span className="shrink-0 text-2xs text-fg-subtle">{shortcuts.locateRow}</span>
                                </button>
                                {locateFailed ? (
                                    <p className="px-3 pb-1.5 text-2xs text-fg-subtle">
                                        {t("devMode.openInStudioFailed")}
                                    </p>
                                ) : null}
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={projectPath === null}
                                    className={`flex w-full cursor-default items-center gap-2 px-3 py-2 text-left text-xs transition-colors ${
                                        projectPath !== null
                                            ? "text-fg-muted hover:bg-fill hover:text-fg"
                                            : "text-fg-subtle"
                                    }`}
                                    onClick={() => { void handlePlaytestFeedback(); }}
                                >
                                    <span
                                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                                        aria-hidden
                                    >
                                        <Camera className="h-3.5 w-3.5" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {t("devMode.devtools.playtestFeedback")}
                                    </span>
                                    <span className="shrink-0 text-2xs text-fg-subtle">{shortcuts.feedback}</span>
                                </button>
                                {feedbackFailed ? (
                                    <p className="px-3 pb-1.5 text-2xs text-fg-subtle">
                                        {t("devMode.openInStudioFailed")}
                                    </p>
                                ) : null}
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={fastForwarding || readOnly}
                                    className={`flex w-full cursor-default items-center gap-2 px-3 py-2 text-left text-xs transition-colors ${
                                        fastForwarding || readOnly
                                            ? "text-fg-subtle"
                                            : "text-fg-muted hover:bg-fill hover:text-fg"
                                    }`}
                                    onClick={() => { void handleFastForward(); }}
                                >
                                    <span
                                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                                        aria-hidden
                                    >
                                        <ChevronsRight className="h-3.5 w-3.5" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {fastForwarding
                                            ? t("devMode.devtools.skipToNextChoiceBusy")
                                            : t("devMode.devtools.skipToNextChoice")}
                                    </span>
                                    <span className="shrink-0 text-2xs text-fg-subtle">{shortcuts.fastForward}</span>
                                </button>
                                {panels.map(([id, label]) => {
                                    const open = activePanel === id;
                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            role="menuitem"
                                            aria-pressed={open}
                                            className={`flex w-full cursor-default items-center gap-2 px-3 py-2 text-left text-xs transition-colors ${
                                                open
                                                    ? "bg-fill-strong text-fg"
                                                    : "text-fg-muted hover:bg-fill hover:text-fg"
                                            }`}
                                            onClick={() => {
                                                setActivePanel(prev => (prev === id ? "none" : id));
                                                setDevtoolsMenuOpen(false);
                                            }}
                                        >
                                            <span
                                                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                                                aria-hidden
                                            >
                                                {open ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                                            </span>
                                            <span className="min-w-0 flex-1 truncate">{label}</span>
                                        </button>
                                    );
                                })}
                                {/* Below the rule because it is not another view of the game: it
                                    takes the button itself away. */}
                                <div className="my-1 h-px bg-edge" aria-hidden />
                                <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full cursor-default items-center gap-2 px-3 py-2 text-left text-xs text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                                    onClick={() => {
                                        setDevtoolsMenuOpen(false);
                                        setFabHidden(true);
                                    }}
                                >
                                    <span
                                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                                        aria-hidden
                                    >
                                        <EyeOff className="h-3.5 w-3.5" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{t("devMode.devtools.hide")}</span>
                                    <span className="shrink-0 text-2xs text-fg-subtle">{shortcuts.hideFab}</span>
                                </button>
                            </div>
                        ) : null}
                        <button
                            ref={devtoolsFabRef}
                            type="button"
                            className="pointer-events-auto flex h-11 w-11 shrink-0 cursor-default items-center justify-center rounded-full border border-edge bg-surface-overlay shadow-md outline-none transition-colors duration-150 hover:border-edge-strong hover:bg-surface-raised hover:shadow-lg"
                            aria-label={devtoolsMenuOpen ? t("devMode.devtools.closeMenu") : t("devMode.devtools.openMenu")}
                            aria-expanded={devtoolsMenuOpen}
                            aria-haspopup="menu"
                            onClick={() => {
                                setLocateFailed(false);
                                setDevtoolsMenuOpen(prev => !prev);
                            }}
                        >
                            <Bug className="h-5 w-5 text-fg-muted" aria-hidden />
                        </button>
                    </div>
                </div>
            </div>

            {/* Over the stage, and over the drawer: while stopped, the graph is the window. */}
            <BlueprintDebuggerOverlay />

            {/* Last, and above everything else here: a highlight that something else can cover is a
                highlight that fails on exactly the widget worth pointing at. */}
            <DevModeWidgetHighlight elementId={readOnly ? null : highlightedElementId} />
        </BlueprintDebuggerProvider>
    );
}

export function DevModeContent(props: DevModeContentProps) {
    const readOnly = useDevModeReadOnly();
    const { t, locale } = useTranslation();
    const {
        bundle,
        entry,
        launchRequest,
        projectPath,
        surface,
        rendererRegistry,
        scale,
        handleAspectUpdate,
        sessionError,
        onDismissSessionError,
    } = props;

    // A "story" launch entry (a row's ▶ in the story editor) boots straight into the game at that
    // scene/row; everything else boots to the app surface (the menu). Mirrors how the packaged
    // runtime honors a story entry.
    const bootAction = useMemo<GameAppBootAction>(() => {
        if (entry?.kind === "story") {
            return {
                kind: "story",
                storyId: entry.storyId,
                sceneId: entry.sceneId,
                startBlockId: entry.blockId,
                snapshotId: entry.snapshotId,
            };
        }
        return { kind: "surface" };
    }, [entry]);

    // The path alone. The stores are named by the project's identifier when it has one, but the main
    // process reads that out of this window's own project rather than taking it from here.
    const projectRef = useMemo<BlueprintPersistenceProjectRef & DevModeSaveProjectRef | null>(
        () => (projectPath ? { projectPath } : null),
        [projectPath],
    );

    const persistenceAdapter = useMemo(() => {
        if (!projectRef) {
            return null;
        }
        return {
            getAll: async () => {
                const result = await getInterface().blueprintPersistence.getAll(projectRef);
                if (!result.success) {
                    throw new Error(result.error ?? "Failed to read Blueprint persistent values");
                }
                return result.data.values;
            },
            getValue: async (key: string) => {
                const result = await getInterface().blueprintPersistence.getValue(projectRef, key);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to read Blueprint persistent value "${key}"`);
                }
                return result.data.value;
            },
            setValue: async (key: string, value: unknown) => {
                const result = await getInterface().blueprintPersistence.setValue(projectRef, key, value);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to write Blueprint persistent value "${key}"`);
                }
            },
            removeValue: async (key: string) => {
                const result = await getInterface().blueprintPersistence.removeValue(projectRef, key);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to remove Blueprint persistent value "${key}"`);
                }
            },
        };
    }, [projectRef]);

    const log = useCallback<GameAppHost["log"]>((level, message) => {
        if (level === "error") {
            console.error(message);
        } else if (level === "warning") {
            console.warn(message);
        } else {
            console.info(message);
        }
    }, []);

    /** The last boot phase written out, so a phase that reports its progress writes only one line. */
    const bootPhaseLoggedRef = useRef<string | null>(null);
    /**
     * The boot's latest report, for the loading state a story launch waits in.
     *
     * Kept only until the first frame: after that nothing reads it, and a phase reported by a later
     * reload must not bring a loading state back over a game already on screen.
     */
    const [bootProgress, setBootProgress] = useState<{ firstFrame: boolean; loaded?: number; total?: number }>({
        firstFrame: false,
    });
    /**
     * Where the boot's phases go in the window an author watches their game start in.
     *
     * Two places. A launch into a story waits under the loading state until the boot's first frame,
     * and the story's own warm-up is the phase that counts. A launch onto the interface does not
     * wait for the story at all - the interface is up once its own screen is warm (see
     * `useDevModeInterfaceWarmup`) - so there the phases are only written to Output, next to the rest
     * of the run, where "why does my game take four seconds to start" is asked.
     */
    const reportBootProgress = useCallback<NonNullable<GameAppHost["onBootProgress"]>>(progress => {
        setBootProgress(previous => (previous.firstFrame
            ? previous
            : { firstFrame: progress.phase === "firstFrame", loaded: progress.loaded, total: progress.total }));
        if (bootPhaseLoggedRef.current === progress.phase) {
            return;
        }
        bootPhaseLoggedRef.current = progress.phase;
        log("info", `[DevMode] boot: ${progress.phase} at ${Math.round(progress.at)}ms`);
    }, [log]);

    /**
     * Failures the running game reported, located against the story that is open.
     *
     * Kept here rather than inside the banner because a bundle reload has to clear it: the issues
     * describe rows in a document that has just been replaced, and a stale "line 37" pointing into
     * the previous revision is worse than no line at all.
     */
    const [runtimeIssues, setRuntimeIssues] = useState<readonly LocatedRuntimeIssue[]>([]);
    /** The same list, for an agent's play-test, which reads it from outside a render. */
    const runtimeIssuesRef = useRef<readonly LocatedRuntimeIssue[]>([]);
    runtimeIssuesRef.current = runtimeIssues;
    /**
     * What the strip has already announced.
     *
     * Taking the strip down is an acknowledgement and NOT a delete — the Issues panel keeps every
     * entry, and clearing the report is a deliberate act performed there. So the two need separate
     * state, and this is the half the strip owns.
     *
     * Held as problem KEYS rather than entry ids because a row inside a loop reports the same
     * failure on every pass, each report being a new entry (`appendRuntimeIssue` collapses them by
     * exactly this key). Acknowledging by entry would put the strip back a frame after it was
     * dismissed, for the whole time the loop runs.
     */
    const [acknowledgedKeys, setAcknowledgedKeys] = useState<ReadonlySet<string>>(NO_ACKNOWLEDGED_KEYS);
    const [acknowledgedSessionError, setAcknowledgedSessionError] = useState<string | null>(null);
    // A plain counter, not a timestamp: two issues reported inside the same millisecond would share
    // a key, and React would treat the second as the first.
    const issueSeqRef = useRef(0);
    const bundleRef = useRef(bundle);
    bundleRef.current = bundle;
    const reportIssue = useCallback<NonNullable<GameAppHost["reportIssue"]>>(issue => {
        const current = bundleRef.current;
        if (!current) {
            return;
        }
        issueSeqRef.current += 1;
        const located = locateRuntimeIssue(current, issue, `issue-${issueSeqRef.current}`);
        setRuntimeIssues(previous => appendRuntimeIssue(previous, located));
    }, []);

    /**
     * The blueprint debug stream, which this window both forwards and reads.
     *
     * Reading it is the half that was missing. A node that threw emitted `execution.error` and
     * nothing else: the event went over IPC to the Workspace console in the OTHER window, so a Game
     * UI failure — a quick menu button, a dialogue box, a choice list — left this window saying
     * "nothing has failed" while the button did nothing. The author's only signal was the silence.
     *
     * Both halves stay: the Workspace console is where an author reads a whole session's trace, and
     * the Issues panel is where they are told something is wrong right now.
     */
    const onDebugEvent = useCallback((event: BlueprintDebugEvent) => {
        const issue = blueprintDebugEventIssue(event, t, {
            globalBlueprintId: bundleRef.current?.ui.localBlueprints.ownerRecords[GLOBAL_MAIN_OWNER_KEY]?.blueprintId,
        });
        if (issue) {
            reportIssue(issue);
        }
        if (!projectPath) {
            return;
        }
        try {
            getInterface().devMode.forwardBlueprintDebugEvent({ projectPath, event });
        } catch (error) {
            console.warn("[DevMode] failed to forward blueprint debug event", error);
        }
    }, [projectPath, reportIssue, t]);
    /**
     * Pictures the running game asked for and did not get, from every widget on every surface.
     *
     * Kept as a ledger of failing drawings rather than appended as they come, because unlike every
     * other report here this kind can END: a picture that failed can be drawn after all - the value
     * bound to it changed, the page was revisited after the file came back - and an issue left behind
     * for a picture now on screen is a report of something that is not happening. So the ledger is
     * read whole after each change, and what it no longer holds is retired from the list.
     */
    const [assetLedger] = useState(() => new AssetResolutionLedger());
    /** The keys this window last put in the list for it, which is what a retirement is measured from. */
    const assetIssueKeysRef = useRef<ReadonlySet<string>>(new Set());
    const translateRef = useRef(t);
    translateRef.current = t;
    const publishAssetIssues = useCallback(() => {
        const current = bundleRef.current;
        if (!current) {
            return;
        }
        const located = assetResolutionIssues(
            assetLedger.failures(),
            current.storyLibrary?.assetNames,
            translateRef.current,
        ).map(issue => locateRuntimeIssue(current, issue, ""));
        const previous = assetIssueKeysRef.current;
        const next = new Map(located.map(issue => [runtimeIssueKey(issue), issue]));
        assetIssueKeysRef.current = new Set(next.keys());
        const retired = new Set([...previous].filter(key => !next.has(key)));
        const arrived: LocatedRuntimeIssue[] = [];
        for (const [key, issue] of next) {
            if (!previous.has(key)) {
                issueSeqRef.current += 1;
                arrived.push({ ...issue, id: `issue-${issueSeqRef.current}` });
            }
        }
        if (retired.size === 0 && arrived.length === 0) {
            return;
        }
        setRuntimeIssues(list => reconcileRuntimeIssues(list, retired, arrived));
    }, [assetLedger]);
    /**
     * A new bundle starts with an empty list.
     *
     * A layout effect, because the game below reports while its own effects run: a script that did
     * not compile is reported the moment the new bundle is mounted. Children's effects run before
     * their parent's, so a reset in an ordinary effect came after that report and wiped it, and a
     * script broken by a save was in the list only once Dev Mode had been stopped and started.
     * Every layout effect in the tree runs before any ordinary one.
     */
    useLayoutEffect(() => {
        setRuntimeIssues([]);
        setAcknowledgedKeys(NO_ACKNOWLEDGED_KEYS);
        setAcknowledgedSessionError(null);
        assetIssueKeysRef.current = new Set();
    }, [bundle?.bundleId, bundle?.revision]);
    const reportAssetResolution = useCallback<AssetResolutionReporter>(report => {
        if (assetLedger.apply(report)) {
            publishAssetIssues();
        }
    }, [assetLedger, publishAssetIssues]);
    /**
     * After the reset above, on the same bundle change: put back what is still failing on screen. An
     * ordinary effect, so the drawings the new bundle took down have been released by now.
     *
     * A drawing that is still failing does not report again (nothing about it changed), so without
     * this a hot reload - every save in Studio - would silently drop a picture that is still blank.
     * Failures whose drawings are gone are forgotten here, like every other issue on a reload.
     */
    useEffect(() => {
        assetLedger.forgetReleased();
        publishAssetIssues();
    }, [assetLedger, bundle?.bundleId, bundle?.revision, publishAssetIssues]);
    const dismissIssue = useCallback((id: string) => {
        setRuntimeIssues(previous => previous.filter(issue => issue.id !== id));
    }, []);
    const dismissAllIssues = useCallback(() => setRuntimeIssues([]), []);

    // Acknowledgement follows the list down: a problem cleared from the panel is no longer
    // acknowledged, so the strip speaks up again if it comes back. Without this, an entry dismissed
    // by hand would be silently muted for the rest of the session.
    useEffect(() => {
        setAcknowledgedKeys(previous => {
            if (previous.size === 0) {
                return previous;
            }
            const live = new Set(runtimeIssues.map(runtimeIssueKey));
            const next = new Set([...previous].filter(key => live.has(key)));
            return next.size === previous.size ? previous : next;
        });
    }, [runtimeIssues]);

    /** The failures the strip still has to announce, and the session error if it has not seen it. */
    const pendingIssues = useMemo(
        () => runtimeIssues.filter(issue => !acknowledgedKeys.has(runtimeIssueKey(issue))),
        [runtimeIssues, acknowledgedKeys],
    );
    const pendingSessionError = sessionError !== null && sessionError !== acknowledgedSessionError
        ? sessionError
        : null;
    const dismissStrip = useCallback(() => {
        setAcknowledgedKeys(new Set(runtimeIssues.map(runtimeIssueKey)));
        setAcknowledgedSessionError(sessionError);
    }, [runtimeIssues, sessionError]);

    /**
     * The whole library, resolved once per bundle so a compile does not have to ask asset by asset.
     *
     * Keyed by asset id alone, which is what the resolver keys on: the type is a hint that picks a
     * bucket to look in first, and an id belongs to exactly one asset whichever way it is reached.
     * Refilled when an asset file moves, because a grant token is derived from the file's size and
     * modification time - an asset the author replaced mints a different one, and the old URL 404s.
     *
     * Which is the ONLY thing that invalidates it, so the key is the bundle's asset revision rather
     * than its bundle revision (see `DevModeBundle.assetRevision`). Every reload used to redo the
     * pass, and the pass is seconds of work on a project with a thousand assets - paid on every save
     * of a line of dialogue, which cannot change a single URL. An asset id this map has never heard
     * of still resolves one at a time through `resolveStoryAssetUrl`, so a newly added asset needs no
     * refill either. A bundle that states no asset revision (a host that does not watch files) falls
     * back to the bundle revision, which is what this always did.
     */
    const assetUrlsRef = useRef<Map<string, string>>(new Map());
    const assetUrlPrewarmRef = useRef<{ revision: string; done: Promise<void> } | null>(null);

    /**
     * Take the published map away the moment the assets under it may have moved.
     *
     * A grant token is derived from the file's size and modification time, so an asset the author
     * replaced mints a different one and the URL in the map 404s. The map is refilled by the next
     * prewarm, which happens when the next compile asks for it - and between the reload and that
     * moment, a widget reading a stale URL would draw nothing. Cleared here rather than left to
     * expire, so the fallback for that window is the single-asset route, which is what every widget
     * used before the map existed.
     */
    const assetPrewarmKey = bundle ? devModeAssetPrewarmKey(bundle) : "";
    useEffect(() => {
        clearDevModeAssetUrls();
        assetUrlPrewarmRef.current = null;
    }, [assetPrewarmKey]);

    const prewarmStoryAssetUrls = useCallback<NonNullable<GameAppHost["prewarmStoryAssetUrls"]>>(() => {
        const current = bundleRef.current;
        const revision = current ? devModeAssetPrewarmKey(current) : "";
        const existing = assetUrlPrewarmRef.current;
        if (existing && existing.revision === revision) {
            return existing.done;
        }
        const done = (async () => {
            const result = await getInterface().devMode.resolveAllAssetUrls().catch(() => null);
            if (!result?.success) {
                // Not an error the author can act on, and not one the run has to stop for: every
                // asset is still reachable one at a time, which is how this worked before.
                assetUrlsRef.current = new Map();
                publishDevModeAssetUrls(assetUrlsRef.current);
                return;
            }
            assetUrlsRef.current = new Map(Object.entries(result.data.urls));
            const assetTypes = new Map(Object.entries(result.data.types ?? {}));
            // Published to the window, not kept for the compile alone. Every widget that draws a
            // picture used to ask the main process for a grant of its own, so the same file arrived
            // under one URL here and a different one there - one round trip per widget, and nothing
            // warmed in advance could be the thing the interface then drew. See `devModeAssetUrls`.
            publishDevModeAssetUrls(assetUrlsRef.current, assetTypes);
        })();
        assetUrlPrewarmRef.current = { revision, done };
        return done;
    }, []);

    const resolveStoryAssetUrl = useCallback<GameAppHost["resolveStoryAssetUrl"]>(async (assetId, assetType) => {
        const prewarmed = assetUrlsRef.current.get(assetId);
        if (prewarmed) {
            return prewarmed;
        }
        const result = await getInterface().devMode.resolveAssetUrl(assetId, assetType);
        if (!result.success || !result.data?.url) {
            throw new Error(result.error ?? `Failed to resolve asset: ${assetId}`);
        }
        return result.data.url;
    }, []);

    /**
     * The clip a weather seed describes, produced now if it does not exist yet.
     *
     * Submitted at `blocking` on the other side, because someone pressed Run: if Studio had already
     * started the same bake speculatively, this adopts the one in flight rather than queueing behind
     * it, and the wait is whatever was left of it.
     *
     * Returns null rather than throwing when it cannot be made. A missing clip is a scene that plays
     * without its weather and says so in the diagnostics; the story itself still runs, which is the
     * difference between a seed that failed and a session that will not start.
     *
     * The bundle it belongs to travels with it, because a clip is wanted by a compile rather than by
     * a session: a reload means the game that asked is gone, and its bake - for a density the author
     * has already typed over - should stop rather than hold the queue. Read off the ref for the same
     * reason everything else here is: the host object is captured by plugin setup and has to outlive
     * every revision, so it cannot be rebuilt per bundle.
     */
    const resolveWeatherClip = useCallback<NonNullable<GameAppHost["resolveWeatherClip"]>>(async spec => {
        const current = bundleRef.current;
        const result = await getInterface().devMode.resolveWeatherClip(
            spec,
            current ? `${current.bundleId}:${current.revision}` : "",
        );
        return result.success && result.data?.url ? result.data.url : null;
    }, []);

    /**
     * Author-supplied puppet backends, read straight out of the open project.
     *
     * The reading itself lives in `devModePuppetHost.ts` because a Surface `nl.puppet` widget needs the
     * identical lookup with no stage in sight, and two copies would drift with only this one exercised
     * by launching a story.
     */
    const listPuppetBackendModules = useCallback(
        () => listDevModePuppetBackendModules(projectPath),
        [projectPath],
    );

    /**
     * The same lookup, published for anything in this window that is not the stage.
     *
     * A Surface puppet widget is mounted deep inside a `GameApp` surface tree that knows nothing about
     * this component, so it reads the resolver out of a module-level registry rather than receiving it
     * — the shape `getGameRuntimeBridge()` and `resolveCharacterAvatarAssetUrl()` already use. Torn
     * down on project change so a relaunch against a different project cannot be served by the previous
     * one's grants.
     */
    useEffect(
        () => registerDevModePuppetHost(createDevModePuppetHost(projectPath)),
        [projectPath],
    );

    const requireProjectRef = useCallback((operation: string): DevModeSaveProjectRef => {
        if (!projectRef) {
            throw new Error(`${operation}: project is not available`);
        }
        return projectRef;
    }, [projectRef]);

    /**
     * The Fetch node's request, handed to the main process.
     *
     * The project path travels with it because the handler reads the project's own Allow HTTP
     * setting off disk rather than trusting anything sent from here - this window is the one the
     * setting is meant to constrain.
     */
    const networkFetch = useCallback<NonNullable<GameAppHost["networkFetch"]>>(async request => {
        if (!projectPath) {
            return {
                outcome: "networkError",
                status: 0,
                body: null,
                error: "Fetch: no project is open",
            };
        }
        const result = await getInterface().blueprintNetwork.fetch(projectPath, request);
        if (!result.success) {
            // The channel itself failed, which is Studio malfunctioning rather than the request
            // failing. Reported on the node's error branch anyway: the graph has to go somewhere.
            return {
                outcome: "networkError",
                status: 0,
                body: null,
                error: result.error ?? "Fetch failed",
            };
        }
        return result.data.result;
    }, [projectPath]);

    /**
     * The Move Mouse family's request, handed to the main process.
     *
     * No project path: unlike Fetch and Open Link there is nothing on disk to check it against. The
     * act is bounded by the window instead - the handler converts the point against the window that
     * sent it and clamps it to that window's own content box, so this cannot reach past the preview.
     */
    const movePointer = useCallback<NonNullable<GameAppHost["movePointer"]>>(async request => {
        const result = await getInterface().blueprintPointer.move(request);
        if (!result.success) {
            return { outcome: "failed", error: result.error ?? "Move Mouse failed" };
        }
        return result.data.result;
    }, []);

    /**
     * The Open Link node's request, handed to the main process.
     *
     * Only the address travels: the handler decides on its scheme, exactly as the shipped game's
     * main process does, and reads project trust off this window rather than off anything sent
     * from here. Nothing here consults Studio's own external-link path.
     */
    const openExternal = useCallback<NonNullable<GameAppHost["openExternal"]>>(async request => {
        const result = await getInterface().blueprintExternalLink.open(request);
        if (!result.success) {
            // The channel itself failed, which is Studio malfunctioning rather than the link being
            // refused. Reported on the node's failure branch anyway: the graph has to go somewhere.
            return { outcome: "failed", error: result.error ?? "Open Link failed" };
        }
        return result.data.result;
    }, []);

    /**
     * The two Progress nodes' requests, handed to the main process.
     *
     * The project path travels with them because the handler derives the title's progress key from
     * the project's own identity - the same key the pack compiler would put in a build - so a
     * preview reads and writes the file the shipped game will. Nothing here names a path.
     */
    const exportProgress = useCallback<NonNullable<GameAppHost["exportProgress"]>>(async request => {
        if (!projectPath) {
            return { outcome: "failed", error: "Export Progress: no project is open" };
        }
        const result = await getInterface().blueprintProgress.write(projectPath, request);
        if (!result.success) {
            // The channel itself failed, which is Studio malfunctioning rather than the write being
            // refused. Reported on the node's failure branch anyway: the graph has to go somewhere.
            return { outcome: "failed", error: result.error ?? "Export Progress failed" };
        }
        return result.data.result;
    }, [projectPath]);

    const importProgress = useCallback<NonNullable<GameAppHost["importProgress"]>>(async () => {
        if (!projectPath) {
            return { outcome: "failed", document: null, error: "Import Progress: no project is open" };
        }
        const result = await getInterface().blueprintProgress.read(projectPath);
        if (!result.success) {
            return { outcome: "failed", document: null, error: result.error ?? "Import Progress failed" };
        }
        return result.data.result;
    }, [projectPath]);

    /**
     * Dev Mode writes through the main process into the project's own directory, which is a
     * filesystem: nothing reclaims it, and a graph testing the web export's answer here would be
     * testing the wrong shell. Constant, so it takes no dependencies.
     */
    const storageDurability = useCallback<NonNullable<GameAppHost["storageDurability"]>>(
        async () => "durable",
        [],
    );

    const saveStore = useMemo<GameAppSaveStore>(() => ({
        write: async (id, savedGame, capture, metadata, compatibility, playtimeSeconds) => {
            const ref = requireProjectRef("Save Game");
            const result = await getInterface().devMode.save.write(
                ref,
                id,
                savedGame,
                capture,
                metadata,
                compatibility,
                playtimeSeconds,
            );
            if (!result.success) {
                throw new Error(result.error ?? `Save Game failed: ${id}`);
            }
        },
        read: async id => {
            const ref = requireProjectRef("Load Save");
            const result = await getInterface().devMode.save.read(ref, id);
            if (!result.success) {
                throw new Error(result.error ?? `Load Save failed: ${id}`);
            }
            return result.data.record ?? null;
        },
        readPreview: async id => {
            const ref = requireProjectRef("Get Save Preview");
            const result = await getInterface().devMode.save.readPreview(ref, id);
            if (!result.success) {
                throw new Error(result.error ?? `Get Save Preview failed: ${id}`);
            }
            return result.data.capture;
        },
        remove: async id => {
            const ref = requireProjectRef("Delete Save");
            const result = await getInterface().devMode.save.delete(ref, id);
            if (!result.success) {
                throw new Error(result.error ?? `Delete Save failed: ${id}`);
            }
        },
        listIds: async () => {
            const ref = requireProjectRef("List Saves");
            const result = await getInterface().devMode.save.listIds(ref);
            if (!result.success) {
                throw new Error(result.error ?? "List Saves failed");
            }
            return result.data.ids;
        },
        listHeaders: async () => {
            const ref = requireProjectRef("List Saves");
            const result = await getInterface().devMode.save.listHeaders(ref);
            if (!result.success) {
                throw new Error(result.error ?? "List Saves failed");
            }
            return result.data.headers;
        },
    }), [requireProjectRef]);

    const quitApplication = useCallback(async (): Promise<void> => {
        if (!projectPath) {
            throw new Error("Quit failed: no project");
        }
        // Names its own project: another project's Dev Mode session may be running alongside.
        const result = await getInterface().devMode.stop(projectPath);
        if (!result.success) {
            throw new Error(result.error ?? "Quit failed");
        }
    }, [projectPath]);

    /**
     * Start the game over in this window, for the cases a running build cannot correct itself -
     * today, the player changing the language mid-playthrough (see `localeRestart`).
     *
     * A session reload rather than a process relaunch, because the process here is Studio: a shipped
     * game restarting means its own window going down and coming back, and the equivalent of that
     * for an author is this window's game restarting, not their editor closing. It is the very same
     * reload a file save triggers - the project is recompiled and the environment remounted from
     * boot - so the author sees what a player would see, from the same code path they already rely
     * on. Stopping and relaunching instead cannot work from here: the stop takes this window with
     * it, and nothing would be left to ask for the launch.
     */
    const restartApplication = useCallback(async (): Promise<void> => {
        if (!projectPath) {
            throw new Error("Restart failed: no project");
        }
        const result = await getInterface().devMode.reload(projectPath);
        if (!result.success) {
            throw new Error(result.error ?? "Restart failed");
        }
    }, [projectPath]);

    /**
     * The box the stage is fitted into, and what Studio draws around it.
     *
     * The window is Studio's: its content is a top bar, whatever the debug drawer is taking, and
     * the stage in what is left. A game asking to be sized is asking about the stage, so every
     * answer here is about this box - `Get Window Size` reports it, `Set Window Size` sets it, and
     * the main process is told what to add back before it sizes the window.
     *
     * Read on demand rather than observed. Nothing here runs on a frame budget (these are blueprint
     * calls), the drawer changes the box while the author works, and a measurement kept in state
     * would be one render behind the thing it is describing.
     */
    const stageAreaRef = useRef<HTMLDivElement | null>(null);
    const readStageArea = useCallback((): { width: number; height: number } | null => {
        const rect = stageAreaRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) {
            return null;
        }
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
    }, []);
    const readStudioChrome = useCallback((): { width: number; height: number } => {
        const area = readStageArea();
        if (!area) {
            return { width: 0, height: 0 };
        }
        return {
            width: Math.max(0, Math.round(window.innerWidth - area.width)),
            height: Math.max(0, Math.round(window.innerHeight - area.height)),
        };
    }, [readStageArea]);

    /**
     * The design size a scale step is a multiple of: the entry surface's, as the shipped shell
     * takes it. A surface of some other size letterboxes inside the result, there as here.
     */
    const designSize = useMemo(
        () => (surface ? { width: surface.designSize.width, height: surface.designSize.height } : null),
        [surface],
    );

    const getWindowScaleOptions = useCallback(async (): Promise<number[]> => {
        if (!designSize) {
            return [];
        }
        const result = await getInterface().devMode.getWindowScaleOptions(designSize, readStudioChrome());
        if (!result.success) {
            throw new Error(result.error ?? "Get Window Scale Options failed");
        }
        return result.data.scales;
    }, [designSize, readStudioChrome]);

    const getWindowSize = useCallback(async (): Promise<{ width: number; height: number }> => {
        return readStageArea() ?? designSize ?? { width: 0, height: 0 };
    }, [designSize, readStageArea]);

    const setWindowSize = useCallback(async (width: number, height: number): Promise<void> => {
        const result = await getInterface().devMode.setStageSize(width, height, readStudioChrome());
        if (!result.success) {
            throw new Error(result.error ?? "Set Window Size failed");
        }
    }, [readStudioChrome]);

    const getWindowScale = useCallback(async (): Promise<number> => {
        const area = readStageArea();
        return area && designSize ? currentWindowScale(designSize, area) : WINDOW_SCALE_DESIGN;
    }, [designSize, readStageArea]);

    const setWindowScale = useCallback(async (scale: number): Promise<void> => {
        if (!designSize || !Number.isFinite(scale) || scale <= 0) {
            return;
        }
        const size = scaledDesign(designSize, scale);
        await setWindowSize(size.width, size.height);
    }, [designSize, setWindowSize]);

    const getFullscreen = useCallback(async (): Promise<boolean> => {
        const result = await getInterface().devMode.getFullscreen();
        if (!result.success) {
            throw new Error(result.error ?? "Get Fullscreen failed");
        }
        return result.data.isFullscreen;
    }, []);

    const setFullscreen = useCallback(async (fullscreen: boolean): Promise<void> => {
        const result = await getInterface().devMode.setFullscreen(fullscreen);
        if (!result.success) {
            throw new Error(result.error ?? "Set Fullscreen failed");
        }
    }, []);

    const subscribeFullscreenChanged = useCallback((listener: (isFullscreen: boolean) => void): (() => void) => {
        const token = getInterface().devMode.onFullscreenChanged(({ isFullscreen }) => listener(isFullscreen));
        return () => token.cancel();
    }, []);

    // The Dev Mode window's close guard lives in the main process, which blocks the close until we
    // answer. The blueprint's decision comes from GameApp, which registers below once it is ready.
    // Registered on mount rather than with the host, so closing while the game is still starting up
    // never hangs on a listener that does not exist yet — it just agrees to close.
    //
    // A set, not a single slot: runtime plugins observe the same request, and a second registration
    // must not silently unseat the blueprint decider. All handlers are asked and the close proceeds
    // only if every one agrees, which leaves the single-decider case byte-for-byte as it was.
    const closeListenersRef = useRef(new Set<() => Promise<boolean> | boolean>());
    useEffect(() => {
        const listeners = closeListenersRef.current;
        const token = getInterface().devMode.onCloseRequested(async () => {
            const allows = await Promise.all(Array.from(listeners).map(async listener => {
                try {
                    return await listener();
                } catch (error) {
                    // A failing close handler must not trap the window open.
                    console.error("[DevMode] Window close handler failed, allowing close:", error);
                    return true;
                }
            }));
            return { success: true, data: { allow: allows.every(allow => allow !== false) } };
        });
        return () => token.cancel();
    }, []);

    // An agent's play-test drives this game the way a test harness drives a standalone run: through
    // the test controls GameApp publishes once a story could be started (`GameAppTestControls`), so
    // every advance is the click a player makes. Registered on mount; what it does between the
    // clicks - one step is one line, every wait bounded - is `agentPlaytestDrive`.
    const testControlsRef = useRef<GameAppTestControls | null>(null);
    const onTestControlsChanged = useCallback((controls: GameAppTestControls | null) => {
        testControlsRef.current = controls;
    }, []);
    useEffect(() => {
        const token = getInterface().devMode.onAgentDrive(async ({ action }) => {
            const answer = await runAgentDriveAction(() => testControlsRef.current, action, browserPlaytestClock, undefined, {
                // What the issue strip counts, so an agent hears about the warnings the author sees.
                readIssues: () => runtimeIssuesRef.current.map(runtimeIssueForAgent),
                // The title page before any story ran: no controls yet, but the game box is there.
                findGameRoot: () => document.querySelector("[data-nl-game-root]"),
            });
            // Main photographs the window itself next: the agent notice must not be in that picture.
            if (answer.success && answer.data.kind === "capture" && !answer.data.png) {
                await prepareWindowCapture();
            }
            return answer;
        });
        return () => token.cancel();
    }, []);

    const subscribeCloseRequested = useCallback((listener: () => Promise<boolean> | boolean): (() => void) => {
        const listeners = closeListenersRef.current;
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, []);

    // The project reference arrives with the Dev Mode payload, while runtime plugins load on mount.
    // Backends therefore resolve it lazily: a plugin that reads storage during setup waits for the
    // payload instead of failing on a null project.
    const projectRefRef = useRef<DevModeSaveProjectRef | null>(null);
    const projectRefWaitersRef = useRef(new Set<(ref: DevModeSaveProjectRef) => void>());
    useEffect(() => {
        projectRefRef.current = projectRef;
        if (!projectRef) {
            return;
        }
        const waiters = Array.from(projectRefWaitersRef.current);
        projectRefWaitersRef.current.clear();
        for (const resolve of waiters) {
            resolve(projectRef);
        }
    }, [projectRef]);
    const awaitProjectRef = useCallback((): Promise<DevModeSaveProjectRef> => {
        const current = projectRefRef.current;
        if (current) {
            return Promise.resolve(current);
        }
        return new Promise(resolve => {
            projectRefWaitersRef.current.add(resolve);
        });
    }, []);

    /**
     * Whether this window has the author's attention.
     *
     * Asked of the main process, which is what makes the answer here the answer a packaged game
     * gives: `document.hasFocus()` is false while Studio's own developer tools hold the keyboard,
     * and an author with the console open has not gone anywhere.
     */
    const isWindowFocused = useCallback(async (): Promise<boolean> => {
        const result = await getInterface().devMode.getWindowFocused();
        if (!result.success) {
            throw new Error(result.error ?? "Is Window Focused failed");
        }
        return result.data.isFocused;
    }, []);

    const subscribeWindowFocusChanged = useCallback((listener: (isFocused: boolean) => void): (() => void) => {
        const token = getInterface().devMode.onWindowFocusChanged(({ isFocused }) => listener(isFocused));
        return () => token.cancel();
    }, []);

    /**
     * The screenshot pair, against this window's own web contents.
     *
     * The project is what travels, never a path: the main process puts the file in this project's
     * Dev Mode data, so an author testing a screenshot button gets a real file in a real folder and
     * "reset this project's player data" takes it away again.
     */
    const saveScreenshot = useCallback(async (): Promise<BlueprintScreenshotResult> => {
        const result = await getInterface().devMode.saveScreenshot(await awaitProjectRef());
        if (!result.success) {
            return { outcome: "failed", path: null, error: result.error ?? "Save Screenshot failed" };
        }
        return result.data;
    }, [awaitProjectRef]);

    const openScreenshotsFolder = useCallback(async (): Promise<BlueprintOpenScreenshotsResult> => {
        const result = await getInterface().devMode.openScreenshotsFolder(await awaitProjectRef());
        if (!result.success) {
            return { outcome: "failed", path: null, error: result.error ?? "Open Screenshots Folder failed" };
        }
        return result.data;
    }, [awaitProjectRef]);

    /**
     * A save's picture, read back from this window's compositor by the main process, as the packaged
     * game's is - so an auto-save costs the author's window what it costs a player's. Null sends the
     * game back to drawing its own.
     */
    const captureStage = useCallback(async (request: StageCaptureRequest): Promise<string | null> => {
        const result = await getInterface().devMode.captureStage(request);
        return result.success ? result.data.picture : null;
    }, []);

    // Runtime plugin capability backends for the Dev Mode window. Built once and kept stable:
    // plugin setup captures these objects, and they have to outlive every bundle revision and
    // in-window relaunch.
    const pluginHost = useMemo(() => new RuntimePluginHostController({
        persistence: {
            getAll: async () => {
                const result = await getInterface().blueprintPersistence.getAll(await awaitProjectRef());
                if (!result.success) {
                    throw new Error(result.error ?? "Failed to read plugin storage");
                }
                return result.data.values;
            },
            getValue: async key => {
                const result = await getInterface().blueprintPersistence.getValue(await awaitProjectRef(), key);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to read plugin storage key "${key}"`);
                }
                return result.data.value;
            },
            setValue: async (key, value) => {
                const result = await getInterface().blueprintPersistence.setValue(await awaitProjectRef(), key, value);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to write plugin storage key "${key}"`);
                }
            },
            removeValue: async key => {
                const result = await getInterface().blueprintPersistence.removeValue(await awaitProjectRef(), key);
                if (!result.success) {
                    throw new Error(result.error ?? `Failed to remove plugin storage key "${key}"`);
                }
            },
        },
        saves: {
            // The Dev Mode window always mounts a game app, which attaches the
            // write and load paths once it is up.
            writable: true,
            listIds: async () => {
                const result = await getInterface().devMode.save.listIds(await awaitProjectRef());
                if (!result.success) {
                    throw new Error(result.error ?? "List Saves failed");
                }
                return result.data.ids;
            },
            readMetadata: async id => {
                const result = await getInterface().devMode.save.read(await awaitProjectRef(), id);
                if (!result.success) {
                    throw new Error(result.error ?? `Read Save failed: ${id}`);
                }
                const record = result.data.record;
                if (!record) {
                    return null;
                }
                const updatedAt = Date.parse(record.metadata.updatedAt ?? "");
                return {
                    id: record.metadata.id ?? id,
                    ...(Number.isFinite(updatedAt) ? { updatedAt } : {}),
                    ...(record.metadata.user === undefined ? {} : { metadata: record.metadata.user }),
                };
            },
        },
        // No `assets` backend on purpose: Dev Mode resolves asset ids over IPC, and the capability
        // is a synchronous `url(assetId)`. A shell that cannot answer synchronously must leave the
        // namespace absent rather than hand out a URL it has to guess.
        //
        // Process memory narrowed to this window's own renderer: every other process around it -
        // Studio's main process, its GPU process, its other windows - is Studio's, and a reading
        // that counted them would describe Studio rather than the game.
        processMemory: async () => {
            const result = await getInterface().devMode.readProcessMemory();
            if (!result.success) {
                throw new Error(result.error ?? "Reading process memory failed");
            }
            return result.data.reading;
        },
        subscribeFullscreenChanged: listener => {
            const token = getInterface().devMode.onFullscreenChanged(({ isFullscreen }) => listener(isFullscreen));
            return () => token.cancel();
        },
        // Observers only: a plugin never gets to veto the close, so this handler always agrees and
        // the blueprint decider stays the only thing that can cancel one.
        subscribeCloseRequested: listener => subscribeCloseRequested(() => {
            listener();
            return true;
        }),
        // Forwarded, never decided here. The main process looks the plugin up in the install
        // registry and checks that plugin's own declared patterns - the same manifest the packaged
        // game reads out of its pack - so a preview opens exactly what the shipped game opens.
        navigation: {
            openExternal: async (ownerPluginId, request) => {
                const result = await getInterface().blueprintExternalLink
                    .openForPlugin(ownerPluginId, request);
                if (!result.success) {
                    // The channel failed, which is Studio malfunctioning rather than the address
                    // being refused. Reported as a failure so a plugin tells the two apart.
                    return { outcome: "failed", error: result.error ?? "Open Link failed" };
                }
                return result.data.result;
            },
        },
        log: (level, message) => {
            if (level === "error") {
                console.error(`[DevMode] ${message}`);
            } else if (level === "warning") {
                console.warn(`[DevMode] ${message}`);
            } else {
                console.info(`[DevMode] ${message}`);
            }
        },
    }), [awaitProjectRef, subscribeCloseRequested]);
    useEffect(() => pluginHost.bindShellEvents(), [pluginHost]);

    // Runtime plugin entries must be registered before the game boots so
    // plugin blueprint nodes and widget renderers resolve at execution time.
    // Failed plugins are logged and skipped; they never block the game.
    const runtimePlugins = useDevModeRuntimePlugins(rendererRegistry, pluginHost);
    /**
     * Whether what this window lights up on is its interface, or a story.
     *
     * A story row's launch - or one the host asked for while the window was coming up - opens on the
     * stage at that row. Drawing the interface ahead of it would light the window up on a title
     * screen nobody asked for, cold, with buttons live on it, for as long as the story takes to
     * compile and warm - seconds on a real project - and then cover it.
     */
    const opensOnInterface = bootAction.kind === "surface" && !launchRequest;
    /**
     * The screen this window opens on, warmed before it is shown - see `useDevModeInterfaceWarmup`.
     *
     * Only for a launch that opens on its interface. A story row's launch (or one the host asked for
     * while the window was coming up) covers the interface with the stage from the first frame, and
     * the story has a warm-up of its own.
     */
    const interfaceWarmup = useDevModeInterfaceWarmup({
        bundle,
        surface,
        enabled: opensOnInterface,
        prewarmAssetUrls: prewarmStoryAssetUrls,
        log,
    });

    /**
     * Say which plugins this project uses and leaves out, and why.
     *
     * The session runs the set a build carries, which means a plugin the project does not depend on
     * does not run here either - and the only thing an author would otherwise see is the node they
     * placed drawn as an unknown-node stub. The report names the plugin and the panel this is fixed
     * from, because the fix is a dependency rescan and not anything in the graph.
     *
     * Only for a plugin the project actually refers to (see `reportableRuntimePluginExclusions`). An
     * enabled plugin the project has nothing to do with is left out without a word: there is nothing
     * missing from the game, and nothing a rescan could change.
     *
     * Waits for the bundle: whether the project uses a plugin is read off it, reports are located
     * against it, and the plugin list is answered before the payload arrives about as often as after
     * it. Read again for every bundle, so a plugin the author starts using during the session is
     * reported by the reload that carries it.
     */
    useEffect(() => {
        if (!bundle) {
            return;
        }
        const reportable = reportableRuntimePluginExclusions({
            excluded: runtimePlugins.excluded,
            runningPluginIds: runtimePlugins.running,
            bundle,
        });
        for (const entry of reportable) {
            const pluginName = pluginDisplayName({ name: entry.pluginName, localized: entry.localized }, locale);
            reportIssue({
                level: "warning",
                origin: "plugin",
                pluginName,
                message: t(
                    entry.reason === "unusable"
                        ? "devMode.issues.pluginUnusable"
                        : "devMode.issues.pluginNotDeclared",
                    { plugin: pluginName },
                ),
            });
        }
    }, [bundle, locale, reportIssue, runtimePlugins.excluded, runtimePlugins.running, t]);

    /**
     * Say which of the plugins this project does run failed to load.
     *
     * The same silence the exclusions above were reported to end, arriving by a different route: a
     * plugin the project depends on, selected for this session, whose entry threw on import or in
     * `setup`. Its nodes and widgets are never registered, so they draw as unknown-node stubs - the
     * author sees a graph that has stopped working and nothing saying the plugin is why.
     *
     * An error rather than a warning, unlike an exclusion: an excluded plugin is a project that has
     * not declared it, which is a state the author can be in on purpose, while an entry that threw
     * is broken code.
     */
    useEffect(() => {
        if (!bundle) {
            return;
        }
        for (const failure of runtimePlugins.errors) {
            const pluginName = failure.pluginName
                && pluginDisplayName({ name: failure.pluginName, localized: failure.localized }, locale);
            reportIssue(runtimePluginFailureIssue({ pluginName, error: failure.error }, t));
        }
    }, [bundle, locale, reportIssue, runtimePlugins.errors, t]);

    const host = useMemo<GameAppHost | null>(() => {
        if (!bundle || !surface) {
            return null;
        }
        return {
            id: "DevMode",
            bundle,
            sessionKey: `${bundle.bundleId}:${bundle.revision}:${surface.id}`,
            entrySurfaceId: surface.id,
            // As the assembly resolved it for the variant this session runs as, which is the same
            // read a pack makes. A session that ends where the build ends is the point: the page an
            // author wrote for the end of their story is otherwise only reachable by packaging one.
            endingSurfaceId: bundle.endingSurfaceId,
            // What the assembly says it carried, which for a Dev Mode run is exactly what the
            // author ticked in Run - none of them until they do. The fallback is for a bundle
            // assembled by a host that named no selection at all (a test, an older session): it
            // carried every story, so every DLC with content is installed.
            installedDlcIds: bundle.installedDlc ?? [...new Set(
                (bundle.storyLibrary?.index.stories ?? [])
                    .map(story => story.dlcId?.trim())
                    .filter((id): id is string => Boolean(id)),
            )],
            // The same gate a packaged game's warm-up holds: nothing boots, listens for keys or runs
            // `appBoot` under a loading state the player cannot see through.
            ready: runtimePlugins.ready && interfaceWarmup.ready,
            onBootProgress: reportBootProgress,
            bootAction,
            // Only when there is one: a host field that is always present but usually null would put
            // an empty object in every render's dependency comparison for the sake of the rare press.
            ...(launchRequest ? { launchRequest } : {}),
            persistenceAdapter,
            onDebugEvent,
            debuggerEnabled: true,
            disposeMessage: "Dev Mode runtime disposed",
            log,
            reportIssue,
            reportAssetResolution,
            resolveStoryAssetUrl,
            // Dev Mode shows its interface without waiting for the story to compile and warm, when
            // the interface is what it opens on; see GameAppHost for what that trades away. A story
            // launch waits for its stage instead, under the loading state.
            surfacesBeforeStoryBoot: opensOnInterface,
            prewarmStoryAssetUrls,
            resolveWeatherClip,
            saveStore,
            listPuppetBackendModules,
            quitApplication,
            restartApplication,
            getWindowScaleOptions,
            getWindowScale,
            setWindowScale,
            getWindowSize,
            setWindowSize,
            getFullscreen,
            setFullscreen,
            subscribeFullscreenChanged,
            isWindowFocused,
            subscribeWindowFocusChanged,
            saveScreenshot,
            openScreenshotsFolder,
            captureStage,
            subscribeCloseRequested,
            networkFetch,
            movePointer,
            openExternal,
            exportProgress,
            importProgress,
            storageDurability,
        };
    }, [
        bootAction,
        bundle,
        launchRequest,
        getFullscreen,
        getWindowScaleOptions,
        getWindowScale,
        setWindowScale,
        getWindowSize,
        setWindowSize,
        log,
        networkFetch,
        movePointer,
        openExternal,
        storageDurability,
        exportProgress,
        importProgress,
        onDebugEvent,
        persistenceAdapter,
        quitApplication,
        restartApplication,
        listPuppetBackendModules,
        reportBootProgress,
        reportIssue,
        reportAssetResolution,
        resolveStoryAssetUrl,
        prewarmStoryAssetUrls,
        resolveWeatherClip,
        runtimePlugins.ready,
        interfaceWarmup.ready,
        opensOnInterface,
        saveStore,
        setFullscreen,
        subscribeFullscreenChanged,
        isWindowFocused,
        subscribeWindowFocusChanged,
        saveScreenshot,
        openScreenshotsFolder,
        captureStage,
        subscribeCloseRequested,
        surface,
    ]);

    const getScale = useCallback(() => scale, [scale]);

    /**
     * Safe-area device preset for this window, `null` = off.
     *
     * Scoped to the Dev Mode session and nothing wider: seeded once from the launch entry (only the
     * UI editor's canvas launch button sends one) and then owned by the Interface panel's picker.
     * Never written back — the editor's canvas frame and what this window is showing are two
     * separate decisions, and a window that silently rewrote the editor's choice would be the more
     * surprising of the two.
     *
     * Owned here for the same reason as `activePanel` below: the panel that draws the picker is
     * unmounted whenever the drawer closes, and a timeline jump remounts the whole session.
     * Declared above `renderFrame` because that callback lists it as a dependency.
     */
    const [safeAreaId, setSafeAreaId] = useState<string | null>(null);
    const safeAreaSeededRef = useRef(false);
    useEffect(() => {
        // `entry` arrives a tick after mount (it comes from the window props), so this cannot be a
        // `useState` initializer. Seeded once: after that the picker owns the value, and a re-render
        // carrying the same entry must not undo the author's choice.
        if (safeAreaSeededRef.current || !entry) {
            return;
        }
        safeAreaSeededRef.current = true;
        if (entry.kind === "surface" && isSafeAreaPresetId(entry.safeAreaId)) {
            setSafeAreaId(entry.safeAreaId ?? null);
        }
    }, [entry]);

    /**
     * The project's stage fit, forwarded on the launch entry by both launch paths.
     *
     * Dev Mode crops for real rather than approximating it: this window exists to show the author
     * what a player gets, and an author who cannot see the crop until they build a phone package
     * cannot iterate on where it lands. A pack that predates the field reads as `contain`.
     */
    const stageViewport = useMemo(() => {
        const config = entry?.kind === "surface" ? entry.viewport : undefined;
        const resolved = config ?? DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG;
        return {
            fit: resolved.fit,
            cropAnchor: { x: resolved.cropAnchorX, y: resolved.cropAnchorY },
        };
    }, [entry]);

    const renderFrame = useCallback((ctx: GameAppFrameContext) => {
        const viewportSize = resolveDevModeViewportSize({
            activeSurfaceDesignSize: ctx.activeSurface.designSize,
            gameViewport: ctx.gameViewport,
        });
        return (
            <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
                {/* The box the stage is fitted into, and the one the window-size capabilities
                    answer for. Measured from here rather than from the frame inside it: this is the
                    element whose size the drawer and the top bar actually decide. */}
                {/* `isolate`: the game's own stacking stays inside this box, under the shield. */}
                <div className="isolate min-h-0 min-w-0 flex-1" ref={stageAreaRef}>
                    <StageViewportFrame
                        designSize={viewportSize}
                        onRenderScaleChange={value => handleAspectUpdate({ scale: value })}
                        fit={stageViewport.fit}
                        cropAnchor={stageViewport.cropAnchor}
                        // From the bundle, as the shipped game reads it, so a reload after the author
                        // changes the setting repaints the bars here too.
                        backdrop={<StageLetterbox config={bundle?.letterbox} />}
                        // The ground the shipped game's stage sits on, so what the stage inherits here
                        // is what it inherits in a player's window, not this window's theme.
                        outerClassName={GAME_STAGE_BASE_CLASS_NAME}
                    >
                        {ctx.children}
                        {/* Inside the box, so it covers the stage and not the letterbox bars. */}
                        <DevModeSafeAreaOverlay
                            designSize={viewportSize}
                            safeAreaId={readOnly ? null : safeAreaId}
                            mobileOrientation={entry?.kind === "surface" ? entry.mobileOrientation : undefined}
                        />
                    </StageViewportFrame>
                </div>
                {readOnly ? (
                    // Over the game only, while an agent holds the session: it takes every pointer
                    // event there, the hover included, so the author can watch without moving the
                    // game. The debug button and panels sit outside this box and stay usable, in
                    // their read-only form. Transparent: the window's notice says why.
                    <div
                        {...{ [AGENT_HOLD_SHIELD_ATTRIBUTE]: "" }}
                        aria-hidden
                        className="absolute inset-0 z-10 cursor-not-allowed"
                        onContextMenu={event => event.preventDefault()}
                    />
                ) : null}
            </div>
        );
    }, [bundle?.letterbox, entry, handleAspectUpdate, safeAreaId, stageViewport, readOnly]);

    const renderPlaceholder = useCallback(() => (
        <div className="flex flex-1 items-center justify-center text-sm text-fg-muted">
            {t("devMode.surfaceUnavailable")}
        </div>
    ), [t]);

    // Which debug drawer is open is a property of the window, not of the game session: a timeline
    // jump relaunches the session, and state owned by the overlay itself would close the very panel
    // the jump was made from.
    const [activePanel, setActivePanel] = useState<DevModeDebugPanelId>("none");
    // Docked or floating, and where a floating panel was last dropped. Same owner, same reason:
    // both have to outlive closing the drawer and outlive the session remount a timeline jump
    // causes, or the mode silently resets under the author every time they jump. Deliberately NOT
    // persisted across Dev Mode windows — that is the snapshot selector's level of memory, and the
    // card scopes it there.
    const [panelFloating, setPanelFloating] = useState(false);
    const [floatPosition, setFloatPosition] = useState<FloatPanelPosition>(null);
    /**
     * Which log levels the Output list shows — and, for `verbose`, what the session RECORDS.
     *
     * Owned here rather than in the panel that draws the checkboxes, because it is not a view
     * setting: turning verbose on arms capture at the DebugBridge, and a choice that decides what
     * gets recorded cannot belong to a view that is unmounted every time the drawer is closed. See
     * the effect in `DevModeDebugOverlay` for what closing it used to cost. Hoisted to the same
     * owner as `activePanel` and for the same second reason: a timeline jump replaces the whole
     * session, and a selection that reset there would silently stop recording mid-investigation.
     */
    const [outputLogLevels, setOutputLogLevels] = useState<ReadonlySet<BlueprintOutputLogLevel>>(
        () => new Set(DEFAULT_OUTPUT_LOG_LEVELS),
    );
    /**
     * Whether the debug button is hidden, for this window and no longer.
     *
     * Same owner as `activePanel` so a timeline jump does not put it back under an author who just
     * took it away, and deliberately not persisted: a Dev Mode window that opens with no visible way
     * into the debug tools is a window whose only affordance is a chord nobody has been shown yet.
     */
    const [fabHidden, setFabHidden] = useState(false);

    /**
     * The strip's way in.
     *
     * Deliberately does not put a hidden debug button back: hiding it was a decision about what may
     * cover the game, and the drawer this opens closes on Escape like every other panel here.
     */
    const openIssues = useCallback(() => setActivePanel("issues"), []);

    const renderOverlays = useCallback((ctx: GameAppOverlayContext) => {
        if (!ctx.core || !ctx.activeSurface || !bundle) {
            return null;
        }
        return (
            <DevModeDebugOverlay
                core={ctx.core}
                bundle={bundle}
                uidoc={bundle.ui.uidoc}
                activeSurfaceId={ctx.activeSurface.id}
                widgetRuntimeStore={ctx.widgetRuntimeStore}
                projectPath={projectPath}
                fastForwardToNextChoice={ctx.fastForwardToNextChoice}
                storyRuntime={ctx.storyRuntime}
                saves={ctx.saves}
                composite={ctx.composite}
                activePanel={activePanel}
                setActivePanel={setActivePanel}
                panelFloating={panelFloating}
                setPanelFloating={setPanelFloating}
                floatPosition={floatPosition}
                setFloatPosition={setFloatPosition}
                outputLogLevels={outputLogLevels}
                setOutputLogLevels={setOutputLogLevels}
                sessionError={sessionError}
                onDismissSessionError={onDismissSessionError}
                issues={runtimeIssues}
                onDismissIssue={dismissIssue}
                onDismissAllIssues={dismissAllIssues}
                fabHidden={fabHidden}
                setFabHidden={setFabHidden}
                safeAreaId={safeAreaId}
                setSafeAreaId={setSafeAreaId}
            />
        );
    }, [
        bundle,
        projectPath,
        activePanel,
        panelFloating,
        floatPosition,
        outputLogLevels,
        sessionError,
        onDismissSessionError,
        runtimeIssues,
        dismissIssue,
        dismissAllIssues,
        fabHidden,
        safeAreaId,
    ]);

    // The colour the screen it opens on arrives in, by the rule a packaged game's window uses - so the
    // reveal is the interface appearing rather than the stage changing colour.
    const bootBackground = resolveSurfaceInitialBackgroundColor(surface ?? undefined, bundle?.brand);
    const bootAccent = useMemo(() => bootScreenAccent(bootBackground), [bootBackground]);
    // Null once the window may light up. What it waits for depends on what it opens on.
    const bootScreenProgress = opensOnInterface
        ? (interfaceWarmup.ready ? null : { loaded: interfaceWarmup.loaded, total: interfaceWarmup.total })
        : (bootProgress.firstFrame ? null : { loaded: bootProgress.loaded, total: bootProgress.total });

    if (!bundle) {
        return (
            <div className="flex h-full w-full min-h-0 flex-col overflow-hidden">
                {/* No session, so no drawer: the strip carries the failure itself here. */}
                <RuntimeIssueStrip
                    sessionError={pendingSessionError}
                    issues={pendingIssues}
                    onDismiss={dismissStrip}
                    onOpenIssues={null}
                />
                <div className="flex flex-1 items-center justify-center text-sm text-fg-muted">
                    {t("devMode.waitingPayload")}
                </div>
            </div>
        );
    }

    if (!surface || !host) {
        return (
            <div className="flex h-full w-full min-h-0 flex-col overflow-hidden">
                <RuntimeIssueStrip
                    sessionError={pendingSessionError}
                    issues={pendingIssues}
                    onDismiss={dismissStrip}
                    onOpenIssues={null}
                />
                <div className="flex flex-1 items-center justify-center text-sm text-fg-muted">
                    {t("devMode.surfaceUnavailable")}
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-full w-full min-h-0 flex-col overflow-hidden">
            {/* One line, never more: what went wrong is read in the Issues panel this opens, which
                takes width from the stage instead of height off the top of it. */}
            <RuntimeIssueStrip
                sessionError={pendingSessionError}
                issues={pendingIssues}
                onDismiss={dismissStrip}
                onOpenIssues={openIssues}
            />
            {/* Stage and debug drawer are siblings in one row: GameApp renders the frame and the
                overlays next to each other, so the drawer takes width from the stage instead of
                covering it. The FAB layer inside the overlays is still absolute, against this box. */}
            <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <GameApp
                    host={host}
                    rendererRegistry={rendererRegistry}
                    getScale={getScale}
                    renderFrame={renderFrame}
                    renderPlaceholder={renderPlaceholder}
                    renderOverlays={renderOverlays}
                    pluginHost={pluginHost}
                    onTestControlsChanged={onTestControlsChanged}
                />
                {/* Over the stage and nothing else: the strip above stays readable, because a session
                    that fails while it warms has to be able to say so. The interface mounts under it
                    and warms with it, so what is revealed has already painted. */}
                {bootScreenProgress ? (
                    <BootScreenView
                        background={bootBackground}
                        accent={bootAccent}
                        progress={bootScreenProgress}
                        placement="contained"
                    />
                ) : null}
            </div>
        </div>
    );
}
