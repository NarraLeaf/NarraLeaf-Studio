import type { SaveCompatibilityStamp } from "@shared/types/saveCompatibility";
import type { WeatherBakeSpec } from "@shared/weather/model";
import type { ReactNode } from "react";
import type { LiveGame } from "narraleaf-react";
import type { DevModeBundle } from "@shared/types/devMode";
import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import type { BlueprintOpenExternalRequest, BlueprintOpenExternalResult } from "@shared/types/blueprint/externalLink";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import type {
    GameProgressExportRequest,
    GameProgressExportResult,
    GameProgressImportResult,
} from "@shared/types/gameProgress";
import type { BlueprintNetworkFetchRequest, BlueprintNetworkFetchResult } from "@shared/types/blueprint/network";
import type { BlueprintPointerMoveRequest, BlueprintPointerMoveResult } from "@shared/types/blueprint/pointer";
import type { GameMenuModel } from "@shared/types/gameMenu";
import type { GameStorageDurability } from "@shared/types/gameRuntime";
import type { UIStageSlotId, UISurface } from "@shared/types/ui-editor/document";
import type { BlueprintPersistentStoreAdapter } from "@/lib/ui-editor/blueprint-runtime/ScopeStoreBridge";
import type { BlueprintRuntimeCore } from "@/lib/ui-editor/runtime/game/useBlueprintRuntimeCore";
import type { WidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import type { NlrActionIdBinding, StoryAssetKind } from "@/lib/ui-editor/runtime/game/storyCompiler";
import type { PuppetBackendModuleSource } from "@/lib/ui-editor/runtime/game/puppetBackendHost";
import type { AssetResolutionReporter } from "@/lib/ui-editor/runtime/assetResolution";
import type { StageCaptureRequest } from "@shared/utils/stageCapture";
import type { GameBootProgress } from "./bootTiming";
import type { SaveLoadOutcome } from "./saveLoad";

export type GameAppLogLevel = "info" | "warning" | "error";

/**
 * How a runtime issue was traced back to a story row — which is also how much the attribution is
 * worth, so a host can say so rather than presenting a guess as a fact:
 *
 *  - `compile`: the compiler named the block itself while translating it. Exact.
 *  - `playHead`: the row the engine was last executing when the failure surfaced. Right for anything
 *    that throws while a row is running, and a near miss for anything asynchronous — the row named
 *    is where playback WAS, which is a real place to start looking and not a claim about the cause.
 *  - `session`: nothing was running that could be blamed (a boot failure, a reload failure). No row.
 *  - `interface`: a Game UI blueprint threw. It has no story row at all — the author was not writing
 *    a story when they wrote it — so the place it names is a SURFACE (see
 *    {@link GameAppRuntimeIssue.surfaceId}) and the row fields stay empty.
 *  - `plugin`: something about a plugin, rather than about anything the author wrote. The place it
 *    names is the plugin (see {@link GameAppRuntimeIssue.pluginName}); there is no row and no
 *    surface, because the fact is about the session rather than about a drawing in it.
 */
export type GameAppIssueOrigin = "compile" | "playHead" | "session" | "interface" | "plugin";

/**
 * A runtime failure with its authored origin attached. See {@link GameAppHost.reportIssue}.
 *
 * `blockId` is a Studio block id, deliberately not a scene id or a line number: the runtime knows
 * which block it was compiling or running and nothing beyond that. Turning a block into "line 37 of
 * Scene 2" needs the story document, which only a host with the project open has — so the runtime
 * reports the fact and the host does the locating.
 */
export type GameAppRuntimeIssue = {
    level: Extract<GameAppLogLevel, "warning" | "error">;
    message: string;
    origin: GameAppIssueOrigin;
    /** Studio story block this came from; absent when nothing could be attributed. */
    blockId?: string;
    /**
     * UI surface this came from — the other kind of place a failure can have, and the only one an
     * `interface` issue has. Carried as an id for the same reason `blockId` is: the runtime knows
     * which surface it was running and nothing about what the author named it.
     */
    surfaceId?: string;
    /**
     * The plugin this is about, by the name its manifest gives it — the third kind of place a
     * failure can have, and the only one a `plugin` issue has.
     *
     * A name rather than an id, unlike the two fields above, and for the reason they are ids: what
     * is reported is what the reporter knows. A row and a surface are named by a document the host
     * has to look them up in; a plugin arrives already carrying the name its author gave it.
     */
    pluginName?: string;
    /** The underlying stack, when there was one. Kept for the cases a location cannot explain. */
    stack?: string;
};

/** Raw save record as stored by the host (Studio IPC or the game runtime bridge). */
export type GameAppSaveRecord = {
    savedGame: unknown;
    metadata: {
        user?: unknown;
        /** ISO timestamps written by the store; absent on records it could not stamp. */
        createdAt?: string;
        updatedAt?: string;
        /**
         * The slot's picture as a data URL, absent when the write asked for none or the capture
         * failed. The same bytes {@link GameAppSaveStore.readPreview} hands back - declared here
         * because a caller that already holds the record should not read it a second time to see
         * whether there is one.
         */
        capture?: string;
        /** What produced the save; absent on records written before the stamp existed. */
        compatibility?: SaveCompatibilityStamp;
        /** Seconds of play behind the save; absent on records written before playtime was tracked. */
        playtimeSeconds?: number;
    };
};

/** Host-side raw save storage. Game-level logic (serialize, capture, reveal) stays in GameApp. */
export type GameAppSaveStore = {
    write(
        id: string,
        savedGame: unknown,
        capture: string | undefined,
        metadata: unknown,
        /** What produced the save; omitted leaves the record unstamped. See `saveCompatibility`. */
        compatibility?: SaveCompatibilityStamp,
        /**
         * Seconds of play behind the save; omitted leaves the record without a reading.
         *
         * A shell that drops this still type-checks - a trailing optional parameter always does -
         * so `savePlaytimeForwarding.test` reads the shells as text instead.
         */
        playtimeSeconds?: number,
    ): Promise<void>;
    read(id: string): Promise<GameAppSaveRecord | null>;
    readPreview(id: string): Promise<string | null | undefined>;
    remove(id: string): Promise<void>;
    listIds(): Promise<string[]>;
    /**
     * Every slot's header, in one go.
     *
     * Separate from {@link listIds} because deciding what a save screen may offer needs more than
     * an id and much less than a record: reading each slot through {@link read} would carry a whole
     * serialized playthrough and a base64 screenshot per slot across a process boundary, every time
     * a menu opens, to look at three fields.
     */
    listHeaders(): Promise<GameAppSaveHeader[]>;
};

/** One slot as a listing sees it. */
export type GameAppSaveHeader = {
    id: string;
    /** The record's own clock, when the shell's header carries it. Player's continues read these. */
    createdAt?: string;
    updatedAt?: string;
    /** Absent on records written before the stamp existed. */
    compatibility?: SaveCompatibilityStamp;
    /** Seconds of play behind the save; absent on records written before playtime was tracked. */
    playtimeSeconds?: number;
};

/** What the boot preload should do once the NLR environment can mount. */
export type GameAppBootAction =
    | {
          kind: "story";
          storyId: string;
          sceneId: string;
          /** Row to enter the game at (row-precise "play from here"); omitted = the scene start. */
          startBlockId?: string;
          /** Scene Snapshot whose variable values seed the launch (Phase 2); omitted = declared defaults. */
          snapshotId?: string;
      }
    | { kind: "surface" }
    /**
     * NarraLeaf Player asked to resume the most recent save. `saveId` is the host's choice when it
     * already read the slot table; absent means "read the newest header and load it".
     */
    | { kind: "continue"; saveId?: string };

/**
 * Everything the shared game app orchestrator needs from its host
 * (Studio Dev Mode or the standalone game runtime). Hosts must keep the
 * object identity stable across renders except when a field's value
 * genuinely changes (build it with useMemo).
 */
export type GameAppHost = {
    /** Console/debug log label, e.g. "DevMode" or "Runtime". */
    id: string;
    bundle: DevModeBundle;
    /**
     * Navigation session key. Entries from another session are dropped from
     * the visible set (Dev Mode live reload). Hosts without live reload use
     * a value that only changes when the bundle changes.
     */
    sessionKey: string;
    /** Surface the navigation stack starts on; null falls back to the document's entry page. */
    entrySurfaceId: string | null | undefined;
    /**
     * Surface to show when the running story falls off the end, resolved for the variant this build
     * was produced as. Blank or absent keeps the behaviour every build had before it existed: the
     * story stops and the stage stays where it is.
     *
     * A host supplies it from what it was given, never from a default. There is no page to fall back
     * on - a screen nobody authored is worse than no screen - and a demo whose cut point IS its
     * ending may legitimately want the stage left alone.
     */
    endingSurfaceId?: string | null;
    /**
     * The DLC installed beside this build, by the ids the author gave them.
     *
     * A host supplies it from what it was given. The packaged game reads it off the pack the layer
     * stack composed - a DLC is a file beside the game, so what is installed is what was found. Dev
     * Mode passes every DLC the project has, because it carries every story the project has: an
     * author testing there is looking at the whole game, not at one edition of it.
     *
     * Absent is "none", which is what a build with nothing beside it means and what the editor
     * preview means.
     */
    installedDlcIds?: readonly string[];
    /**
     * Draw the surfaces as soon as they can be drawn, instead of holding the loading screen
     * until the story environment has booted.
     *
     * Off by default, and it has to be: a shipped game shows nothing until its opening scene is
     * warm, which is what makes Start Game instant and keeps a title screen from painting before
     * `gameReady` has run the graphs behind it.
     *
     * Dev Mode turns it on when it opens on its interface. Half of what Dev Mode is for is looking
     * at the interface, and compiling the story and warming its first scene is the longest part of
     * its boot - MEASURED at 2.3s of 3.3s on a full-length project, all of it behind a dark loading
     * page. With this on the surfaces are up as soon as their own screen is warm and the story boots
     * behind them. What it costs is the guarantee: press Start before the environment is ready and
     * the press waits for it. A Dev Mode launch into a story leaves it off - the window opens on the
     * stage, and drawing the interface ahead of it would only show a title nobody asked for.
     */
    surfacesBeforeStoryBoot?: boolean;
    /**
     * How far the boot has got, phase by phase, for a shell that wants to say so.
     *
     * The same boundaries the game app writes to the page's performance timeline - see
     * {@link GameBootProgress} - handed over as they happen. A packaged game draws its loading
     * state from this: without it a player watches a black window for as long as the story takes to
     * compile and warm, with nothing on screen to say the game is coming.
     *
     * Every host declares it, including the ones that draw nothing. A capability the Dev Mode window
     * lacks is a capability an author cannot see working in the window they test in, and a boot is
     * exactly the thing they would be testing; what Dev Mode does with the phases is put them in its
     * Output panel, where "why does my game take four seconds to start" is asked.
     *
     * Called during the boot and once more when the first frame has painted (`firstFrame`), which is
     * the signal to take a loading state away. Never called again after that - a hot reload restarts
     * the story, not the boot.
     */
    onBootProgress?: (progress: GameBootProgress) => void;
    /** Gate for boot side effects (appBoot, NLR boot preload, keyboard). Preview: pack+assets ready. */
    ready: boolean;
    /** What the NLR boot preload does: direct story launch or menu (default scene preheat). */
    bootAction: GameAppBootAction;
    /**
     * A story the host wants started NOW, replacing whatever is playing.
     *
     * Dev Mode's row play control, pressed while its window is already open: the window is kept and
     * the run restarts in place rather than the whole window being rebuilt around a new
     * {@link bootAction}. It arrives together with the recompiled bundle the launch was made from,
     * so the app that acts on it is already holding the documents the author just edited.
     *
     * `token` rises with each request, and only a request whose token has not been acted on starts a
     * run - so a re-render, a StrictMode double-invoke or a bundle that arrives twice cannot start
     * the same story twice. Omitted by hosts that never relaunch in place (the packaged game, the
     * story preview): for them, a launch is a boot.
     */
    launchRequest?: {
        token: number;
        storyId: string;
        sceneId: string;
        /** Row to enter at (row-precise "play from here"); omitted = the scene start. */
        startBlockId?: string;
        /** Scene Snapshot whose variable values seed the launch; omitted = declared defaults. */
        snapshotId?: string;
        /**
         * The bundle revision the host was showing when this request reached it, or null/absent when
         * it was showing none.
         *
         * The request and the bundle it was compiled from can arrive separately, and this is what
         * says they have not both arrived yet: acting while {@link GameAppHost.bundle} still carries
         * this revision would start the story against the documents the launch has already replaced,
         * and the reload that then brought them would take the run straight back over it.
         */
        afterRevision?: number | null;
    };
    persistenceAdapter: BlueprintPersistentStoreAdapter | null;
    onDebugEvent?: (event: BlueprintDebugEvent) => void;
    /**
     * Install the blueprint breakpoint debugger for this session. Only Dev Mode sets it; a
     * packaged game and the workspace story preview leave it off, so nothing in those builds can
     * stop a graph at a node. See `useBlueprintRuntimeCore`.
     */
    debuggerEnabled?: boolean;
    disposeMessage: string;
    log: (level: GameAppLogLevel, message: string) => void;
    /**
     * The same failures `log` carries, plus where in the author's story they came from.
     *
     * `log` takes a string, so everything a host could use to point at the offending row — the block
     * the compiler blamed, the row the play head was on — was being flattened into prose and thrown
     * away. A stack trace tells an author which of OUR functions threw; it never tells them that
     * line 37's `/show` names a character that no longer exists, which is the only fact they can act
     * on. This channel exists so a host that HAS the story open can say that.
     *
     * Optional, and additive: every issue reported here is also logged, so a host that omits this
     * (the packaged game — it has no editor to point into) loses nothing it had before.
     */
    reportIssue?: (issue: GameAppRuntimeIssue) => void;
    /**
     * The stage stopped drawing for good: a render failure inside the engine's `Player` reached the
     * engine's own error boundary, which replaces the whole stage - dialogue and on-stage interface
     * included - with a fallback of its own for the rest of the session. That fallback is a white box
     * with an English sentence and no way out, so a shell with a crash screen of its own takes the game
     * there instead, which says what happened in the player's language and offers the restart.
     *
     * Called after the failure has been reported the usual way (`log`, `reportIssue`), for the running
     * session only. Omitted by Dev Mode, which keeps the failure in its Problems panel with the row that
     * raised it and keeps its debugging tools on screen, and by the story preview.
     */
    stageCrashed?: (error: Error, componentStack: string | null) => void;
    /**
     * What became of each asset a widget on a surface asked for - drawn, not asked for, or failed
     * and at which step - and when that drawing goes away.
     *
     * Without it a picture that could not be had was a blank space and nothing else: the reason
     * stayed in the widget's own state, no console line, no issue. Facts rather than sentences,
     * because the sentence depends on the project's asset table (is the asset gone, or only
     * unreadable?), which the host has and the widget does not. Dev Mode keeps a ledger of the
     * failures and puts them in the issue list; the packaged game writes one log line per failure.
     *
     * Widgets reach it through `AssetResolutionReporterContext`, which the app provides from this.
     * Reports arrive when an outcome changes, never per render.
     */
    reportAssetResolution?: AssetResolutionReporter;
    resolveStoryAssetUrl: (
        assetId: string,
        assetType?: StoryAssetKind,
    ) => Promise<string | null | undefined> | string | null | undefined;
    /**
     * Get whatever {@link GameAppHost.resolveStoryAssetUrl} needs ready before a compile asks it
     * about a thousand assets one after another.
     *
     * A compile resolves as it walks the script, so every asset costs a full round trip to whatever
     * answers for it before the next one is sent. A host whose resolver is a local lookup (the
     * packaged game reads its own pack) has nothing to prepare and omits this; a host that has to
     * ask another window implements it and pays for the whole library once.
     *
     * Awaited by the compile and expected to be idempotent: a caller that asks twice for the same
     * bundle gets the same promise back rather than a second pass.
     */
    prewarmStoryAssetUrls?: () => Promise<void>;
    /**
     * The clip a weather seed describes, produced if it does not exist yet.
     *
     * Optional, and its absence is a real state rather than an oversight: a host that cannot produce
     * one (nothing to spawn an encoder with) compiles a story whose weather rows are left out with a
     * diagnostic, which is a scene that plays without weather rather than one that will not start.
     *
     * Takes a whole spec rather than a seed, because the SIZE is the host's question - it follows the
     * project's stage, which the compiler has no business knowing.
     */
    resolveWeatherClip?: (
        spec: WeatherBakeSpec,
    ) => Promise<string | null | undefined> | string | null | undefined;
    saveStore: GameAppSaveStore;
    /**
     * The author-supplied drawing backends for the engine's puppet seam, if this host can serve
     * any. Studio ships no renderer for animated characters and cannot: the ones authors want are
     * licensed in terms a source-available application cannot meet, so the author brings their own
     * and the host's only job is to find it. Where it looks is the host's business — a Dev Mode
     * window reads the open project, a packaged game reads what was published with it.
     *
     * Omitted by hosts with nowhere to look. Rejecting is fine: the game starts without puppets,
     * and any puppet on stage degrades to an empty box (see `loadPuppetBackends`).
     */
    listPuppetBackendModules?: () => Promise<PuppetBackendModuleSource[]>;
    quitApplication: () => Promise<void>;
    /**
     * Start this shell over: end it and bring it back, from the top.
     *
     * Asked for exactly one reason today - the player changed the language while a playthrough was
     * running, which invalidates far more than the strings still to be shown (see `localeRestart`).
     * Nothing about it is language-specific: it is "this build cannot fix itself in place, put it
     * back to boot".
     *
     * What "restart" means is the shell's business and the shells differ honestly. The packaged
     * desktop game relaunches its process. The web export reloads the page, which is the same act
     * for a shell that IS a page. Dev Mode reloads its session, which recompiles the project and
     * restarts the environment in that window - the author gets what a player would get without
     * Studio itself going down around them.
     *
     * Omitted by hosts with nothing to restart (the workspace story preview). A language change
     * mid-run then applies without one, which leaves the session showing two languages until it
     * ends - reported at the point it happens, because a host that quietly did nothing would look
     * exactly like one where the restart failed.
     */
    restartApplication?: () => Promise<void>;
    /**
     * Keep the display awake, or let it sleep again.
     *
     * Asked for while the story advances on its own - see `displayAwake`, which decides when.
     * Nothing waits on it: a shell that could not take the block plays exactly as before.
     *
     * Omitted by hosts that are not a game a player is sitting in front of: Dev Mode and the
     * workspace story preview are windows inside Studio, where the author is working rather than
     * watching, and a preview left running with auto on must not hold the machine's display.
     */
    setDisplayAwake?: (awake: boolean) => void;
    /**
     * The window sizes worth offering this player, as multiples of the game's design size.
     *
     * Measured by the shell against the display the window is on, because which multiples fit is a
     * fact about that screen and not about the project. Empty - or the whole capability absent -
     * where the shell has no window it can size, so a configuration screen built from it (see the
     * `Get Window Scale Options` node) draws no size row on the web export or in the story preview,
     * rather than drawing a control that does nothing.
     *
     * The Dev Mode window answers all five, and answers them about the STAGE: the window is
     * Studio's, so the size a graph asks for is the size the stage is drawn at and Studio's own
     * chrome is added back around it. An author reading their own size row there reads the list a
     * player would get on this machine, and the step they pick is the step they see.
     */
    getWindowScaleOptions?: () => Promise<number[]>;
    /**
     * Read and set the stage's size, as a multiple of the design size or in pixels.
     *
     * Any size, not only one from {@link windowScaleOptions}: that list is what a configuration
     * screen is built from, not a limit on what a game may ask for.
     */
    getWindowScale?: () => Promise<number>;
    setWindowScale?: (scale: number) => Promise<void>;
    getWindowSize?: () => Promise<{ width: number; height: number }>;
    setWindowSize?: (width: number, height: number) => Promise<void>;
    /** Application window fullscreen. Hosts without a real window (story preview) omit these. */
    getFullscreen?: () => Promise<boolean>;
    setFullscreen?: (fullscreen: boolean) => Promise<void>;
    /** Subscribe to fullscreen transitions; returns an unsubscribe function. */
    subscribeFullscreenChanged?: (listener: (isFullscreen: boolean) => void) => () => void;
    /**
     * Whether this shell's window is the one the player is working in.
     *
     * Asked of the shell rather than read off the page, and on the desktop shells that means the
     * process that owns the window: `document.hasFocus()` in a renderer and `BrowserWindow.
     * isFocused()` in the main process are two different questions with two different answers about
     * a window whose chrome is being dragged, and a game must not have both.
     *
     * Omitted by hosts with no window of their own (the story preview), where the node answers true.
     */
    isWindowFocused?: () => Promise<boolean>;
    /**
     * Subscribe to that changing; returns an unsubscribe function.
     *
     * Both or neither, and from the same place: a reader that says one thing and an event that says
     * another is worse than having only one of them.
     */
    subscribeWindowFocusChanged?: (listener: (isFocused: boolean) => void) => () => void;
    /**
     * Write a picture of the frame the player is looking at, and say where it went.
     *
     * Every desktop shell hands this to the process that owns its window, because the capture and
     * the file are both that process's to make. The web export declines: a page cannot picture the
     * window it is inside, and a file it produced would be a download the player has to accept.
     *
     * Where the file goes is the shell's answer, never the caller's - see
     * `@shared/types/blueprint/screenshot`. Omitted by hosts that can do neither, where the node
     * reports the platform has no screenshots rather than throwing.
     */
    saveScreenshot?: () => Promise<BlueprintScreenshotResult>;
    /**
     * A save's picture of the stage, read back from the compositor by the process that owns the
     * window: a JPEG data URL fitted to `maxEdge`, or null when no frame could be had.
     *
     * Every desktop shell supplies it, because the page can picture its stage only by cloning and
     * re-rasterising it - most of a second of the main thread per picture in a full-size game, a
     * stall the player sees each time an auto-save takes one (see `@shared/utils/stageCapture`).
     * The web export omits it and the game draws its own picture, as it always did; so does a
     * desktop shell whose window answered null.
     */
    captureStage?: (request: StageCaptureRequest) => Promise<string | null>;
    /** Open the folder those go in, for the same shells and omitted by the same ones. */
    openScreenshotsFolder?: () => Promise<BlueprintOpenScreenshotsResult>;
    /**
     * Put a menu bar on this shell's window, and hear which item the player picked.
     *
     * Both or neither: a bar nobody hears from is a row of words that do nothing. Omitted by every
     * host with no window chrome to hang one from - the web export (a page has no menu bar), the
     * story preview (no window of its own), and Dev Mode, whose window is Studio's and already
     * carries Studio's menu. The caller reads the absence as "this shell has no bar" and stops
     * there, which is what keeps a game from resolving a menu nobody will draw.
     *
     * The model handed over is already resolved - labels, ticks and grey-outs decided - because the
     * shell below is a process that must not learn what a save or a language is in order to draw a
     * word. See `@shared/types/gameMenu`.
     */
    setApplicationMenu?: (model: GameMenuModel) => Promise<void>;
    /** Subscribe to menu picks by item id; returns an unsubscribe function. */
    subscribeMenuCommand?: (listener: (itemId: string) => void) => () => void;
    /**
     * Subscribe to window-close requests (the user asked to close the window). The main process
     * holds the close open until the listener resolves: `true` lets the window close, `false`
     * cancels it. The listener runs the blueprint dispatch and reports whether a handler cancelled
     * the close. Returns an unsubscribe function. Hosts without a real window (story preview) omit it.
     */
    subscribeCloseRequested?: (listener: () => Promise<boolean> | boolean) => () => void;
    /**
     * Issue one Fetch node request. Where it goes is the host's business, and the three shells
     * differ: Dev Mode and the packaged desktop game hand it to their main process, which is the
     * only origin not subject to CORS and the only place the project's Allow HTTP setting can be
     * enforced; the web export has no main process and uses the browser's own `fetch`.
     *
     * Omitted by hosts with nowhere to send it (the workspace story preview). The node then reports
     * a `networkError` saying so, which is the same degradation the sound family takes when there is
     * no running game to play through.
     */
    networkFetch?: (request: BlueprintNetworkFetchRequest) => Promise<BlueprintNetworkFetchResult>;
    /**
     * Put the player's real cursor at a point in this window, for the Move Mouse family.
     *
     * The point is in CSS pixels from the top-left of the web contents, which is as far as the
     * renderer can usefully speak: where that lands on the desktop depends on where the window is
     * and how the display is scaled, and neither is knowable from a page. Every desktop shell hands
     * it to its main process for that reason, and the web export declines - a page cannot position
     * the pointer, and drawing a stand-in would be a different feature wearing this one's name.
     *
     * Omitted by hosts with nowhere to send it (the workspace story preview). The node then reports
     * `unsupported`, the same degradation {@link networkFetch} takes.
     */
    movePointer?: (request: BlueprintPointerMoveRequest) => Promise<BlueprintPointerMoveResult>;
    /**
     * Open one web address in the player's browser, for the Open Link node.
     *
     * Where the check happens is the host's business, and every shell puts it in the process that
     * performs the act: Dev Mode and the packaged desktop game hand the request to their main
     * process, the web export decides in the page because there is nothing else. What none of them
     * do is trust this side — the renderer says which address, never whether.
     *
     * Omitted by hosts with nowhere to send it (the workspace story preview). The node then reports
     * a failure saying so, the same degradation {@link networkFetch} takes.
     */
    openExternal?: (request: BlueprintOpenExternalRequest) => Promise<BlueprintOpenExternalResult>;
    /**
     * Write this playthrough into the title's progress document, for the Export Progress node.
     *
     * Where the file is, and whether there is one at all, is the host's business - and every shell
     * decides it in the process that performs the act: the packaged desktop game and Dev Mode hand
     * it to their main process, the web export refuses because a page has no shared file to write.
     * What none of them take from this side is the path: the renderer states what the playthrough
     * holds, and the shell resolves which title's document that is.
     *
     * Omitted by hosts with nowhere to write (the workspace story preview). The node then reports a
     * failure saying so, the same degradation {@link openExternal} takes.
     */
    exportProgress?: (request: GameProgressExportRequest) => Promise<GameProgressExportResult>;
    /** Read it back, for the Import Progress node. Omitted for the reason above. */
    importProgress?: () => Promise<GameProgressImportResult>;
    /**
     * Whether what this shell writes stays written, for the Check Storage Durability node.
     *
     * The packaged desktop game and Dev Mode answer `durable` - files in a directory nobody
     * reclaims - and the web export answers whatever grant the browser gave the page. Omitted by
     * hosts that write nowhere real (the workspace story preview), where the node leaves by
     * `Unknown`, which is what an environment that cannot answer means.
     */
    storageDurability?: () => Promise<GameStorageDurability>;
};

/** A read-only view of the current execution stacks (root + in-flight async branches). */
export type StoryRuntimeStackView = ReturnType<LiveGame["getStackSnapshot"]>;

/**
 * Read/write bridge over the running story's live runtime, handed to host debug overlays (the Dev
 * Mode story-runtime panel). Modeled on the blueprint `scopeBridge`: the overlay reads snapshots and
 * subscribes rather than touching the engine directly. All methods degrade to null / no-op when no
 * story game is currently running, and stay valid across in-window relaunches (the bridge follows
 * whichever LiveGame is live).
 */
export type GameAppStoryRuntimeBridge = {
    /** The running story's launch request (id, scene, and the row/snapshot it entered at), or null. */
    getStoryContext: () => {
        storyId: string;
        sceneId: string;
        startBlockId?: string;
        snapshotId?: string;
    } | null;
    /** action↔block bindings of the running compiled story (empty when none). */
    getActionIdBindings: () => readonly NlrActionIdBinding[];
    /**
     * Resolved Storable namespace names for the running story's scopes, exactly as they key the
     * save file's `game.store`. They carry the engine's own prefix (`persistent:` / `local:`), so a
     * reader of a save blob matches these strings rather than rebuilding one.
     *
     * `visited` is the reserved record of entered scenes and picked options (see `storyVisited.ts`).
     * It is not a variable scope an author writes to, but it travels inside the save alongside the
     * ones that are, and the Saves panel is where it becomes readable.
     */
    getVariableNamespaces: () => {
        saved: string | null;
        visited: string | null;
        sceneLocal: Record<string, string>;
    };
    /** Most recently executed action id (engine play head), or null before the first action. */
    getCurrentActionId: () => string | null;
    /**
     * Subscribe to the play head (`event:action.current`). Fires for every action, branch actions
     * included; filter by your own id set. Returns an unsubscribe function. Stable across relaunches.
     */
    subscribeCurrentAction: (listener: (actionId: string | null) => void) => () => void;
    /** Read-only execution-stack snapshot, or null when no game is running. */
    getStackSnapshot: () => StoryRuntimeStackView | null;
    /** Read a Storable namespace as a plain record of raw values, or null if absent / no game. */
    readStorableNamespace: (namespaceName: string) => Record<string, unknown> | null;
    /** Write a raw value into a Storable namespace (scene/saved scopes). No-op if the ns is absent. */
    writeStorableValue: (namespaceName: string, key: string, value: unknown) => boolean;
    /**
     * Studio block id → backlog token, for every line this session has actually played and that
     * the engine kept a restore snapshot for. Read from the live backlog on each call (it is the
     * single source of truth: it accumulates as playback advances and is trimmed by a restore), and
     * keyed back to blocks through the compiled action bindings. Empty when no game is running.
     */
    getPlayedBlockTokens: () => Record<string, string>;
    /**
     * Restore the running game to a played backlog line (see {@link getPlayedBlockTokens}): exact,
     * immediate and replay-free, because the entry carries its own state snapshot. Returns false
     * when no game runs, the token is unknown, or the engine build has no snapshot restore — the
     * caller then falls back to a cold {@link relaunch}.
     */
    restoreToHistoryToken: (token: string) => boolean;
    /**
     * Relaunch the current story in-window (cold jump, snapshot switch, scene launch). `sceneId`
     * defaults to the running scene; omitted `startBlockId` enters at the scene top; omitted
     * `snapshotId` uses declared defaults.
     */
    relaunch: (options: { sceneId?: string; startBlockId?: string; snapshotId?: string }) => Promise<void>;
};

/**
 * Save slots, for a host debug overlay that lists and loads them.
 *
 * Every method is the SAME call the game's own Save/Load nodes make, deliberately: the question the
 * Saves panel answers is "does this save still load", and a debug-only load path would answer it for
 * a code path no player ever takes.
 */
export type GameAppSaveBridge = {
    /**
     * Player slot ids - the authoring view, with reserved slots (autosaves, a plugin's quick save)
     * filtered out.
     */
    listIds: () => Promise<string[]>;
    /** The stored record as written: author metadata plus the serialized game. */
    read: (id: string) => Promise<GameAppSaveRecord | null>;
    /**
     * Load a save into the RUNNING game.
     *
     * Resolves whether or not the save was applied: a save the running story cannot take is refused
     * with the run left where it was, and {@link SaveLoadOutcome} says which happened. Nothing has
     * to be put back after a refusal, and relaunching after one would throw away the very run that
     * was preserved.
     */
    load: (id: string) => Promise<SaveLoadOutcome>;
    remove: (id: string) => Promise<void>;
};

/** What every row of the composite stack answers, page lane and layers alike. */
export type GameAppCompositeSlot = {
    /** The navigation key - a page entry's, or the layer's, which is also its runtime scope. */
    key: string;
    surfaceId: string;
    /** The surface's authored name. Null when the running bundle has no surface with that id. */
    surfaceName: string | null;
    /** Whether this slot takes pointer input this frame. */
    interactive: boolean;
    /** True for the one slot the keys belong to, and for no other. */
    keyboardOwner: boolean;
};

/** A layer of the composite stack, with the facts only a layer has. */
export type GameAppCompositeLayer = GameAppCompositeSlot & {
    modal: boolean;
    dismissible: boolean;
    /** Mutual-exclusion group, or null when the layer is in none. */
    group: string | null;
    /** The runtime scope that showed it; the layer closes when that scope does. */
    ownerScopeId: string;
    /**
     * Whether it is actually on screen.
     *
     * False for a layer the render dropped, which happens when the running bundle has no surface
     * with its id. The stack still holds it, so it still occupies its group and still answers
     * `isPresent`, while nothing about it is visible or clickable.
     */
    onScreen: boolean;
};

/** A layer waiting for its group to be given back. */
export type GameAppCompositeQueuedLayer = {
    key: string;
    surfaceId: string;
    surfaceName: string | null;
    modal: boolean;
    group: string | null;
    ownerScopeId: string;
};

/** One Game UI surface the story has on the stage. */
export type GameAppCompositeGameUi = {
    /** Its runtime scope: one per drawing of a choice list, one per surface otherwise. */
    key: string;
    surfaceId: string;
    /** The surface's authored name. */
    surfaceName: string;
    slotId: UIStageSlotId;
    /** Stepped off the screen, still mounted, because a page is drawn over the stage. */
    concealed: boolean;
    /**
     * The dialogue box put away by the player or a graph (`Hide Dialog`): transparent and still
     * mounted, until the engine brings it back on the next click on the stage. Always false for the
     * other slots.
     */
    hidden: boolean;
    /** Whether its controls take pointer input this frame. */
    interactive: boolean;
    /**
     * Whether it is one of the surfaces the keys reach while the stage owns them. False for a
     * display-only slot, which answers neither a pointer nor a key.
     */
    takesInput: boolean;
};

/** The game stage, while a game has it on screen. */
export type GameAppCompositeStage = {
    /** Whether a click on the stage reaches the story this frame. */
    interactive: boolean;
    /** True when the keys go to the Game UI on the stage, rather than to a page or a layer. */
    keyboardOwner: boolean;
    /** The Game UI surfaces mounted on the stage, bottom to top. */
    gameUi: readonly GameAppCompositeGameUi[];
};

/** A page the page stack holds and the screen does not draw. */
export type GameAppCompositeOffScreenPage = {
    key: string;
    surfaceId: string;
    surfaceName: string | null;
    /**
     * True for a page a running game took the screen from. It stays hidden until the game ends;
     * the others are under the page on screen and return as the pages above them close.
     */
    hiddenForGame: boolean;
};

/**
 * The whole composite, as the debug panel reads it.
 *
 * Assembled where the composite is assembled, and never recomputed by a reader: input ownership has
 * exactly one arbiter (`resolveCompositeInput`, and `resolveKeyboardOwnerLane` for whether the keys
 * reach anything at all), and a panel that worked out for itself who holds the keyboard would be
 * reporting its own second opinion at precisely the moment the author is trying to find out why the
 * first one is not what they expected.
 */
export type GameAppCompositeView = {
    /** The game stage and its Game UI, or null while no game has the stage on screen. */
    stage: GameAppCompositeStage | null;
    /** The page the page lane draws, or null while it draws none - a running game hides them all. */
    page: GameAppCompositeSlot | null;
    /** Pages on the page stack that are not on screen, bottom to top. */
    offScreenPages: readonly GameAppCompositeOffScreenPage[];
    /** Layers bottom to top. */
    layers: readonly GameAppCompositeLayer[];
    /** Queued layers in arrival order. */
    queued: readonly GameAppCompositeQueuedLayer[];
    /** True while a removed layer is still animating out. */
    exitPending: boolean;
};

/** Context handed to host-rendered overlays (e.g. the Dev Mode debug panel). */
export type GameAppOverlayContext = {
    core: BlueprintRuntimeCore | null;
    activeSurface: UISurface | null;
    widgetRuntimeStore: WidgetRuntimeStateStore;
    /**
     * Fast-forward the running game to the next menu, keeping full history. Rejects if no game is
     * currently running (see `requireActiveLiveGame`).
     */
    fastForwardToNextChoice: () => Promise<void>;
    /** Read/write bridge over the running story runtime for the story-runtime debug panel. */
    storyRuntime: GameAppStoryRuntimeBridge;
    /** Save-slot access for the Saves panel, on the game's own paths. */
    saves: GameAppSaveBridge;
    /** Everything on screen at once and who owns input, for the Layers panel. */
    composite: GameAppCompositeView;
};

/** Context handed to the host frame around the game content. */
export type GameAppFrameContext = {
    activeSurface: UISurface;
    gameViewport: { width: number; height: number } | null;
    children: ReactNode;
};
