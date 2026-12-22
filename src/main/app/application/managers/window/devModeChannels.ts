import { IPCEventType } from "@shared/types/ipcEvents";

/**
 * The channels a Dev Mode window is answered on.
 *
 * A Dev Mode window runs the game in its own page: the story, the blueprints, the author's scripts
 * and the runtime entries of the project's plugins all share one realm with the Studio code drawn
 * around them. The preload hands the bridge to Studio's bootstrap once and closes it, which keeps
 * it away from the game for as long as nothing in the page lets go of it - and this process does
 * not take that on trust. A shipped game is answered on the three dozen channels its own shell
 * registers; a preview is answered on the ones below, and to every other channel it is a window
 * that never asked.
 *
 * What is here is what a preview does, not what it could be argued to need. Each entry has a
 * caller in the Dev Mode bundle, named beside it; `devModeChannels.test.ts` reads the Dev Mode
 * sources and fails when one of them calls a channel that is not listed, so a new call arrives
 * here on purpose rather than as a refusal an author meets mid-playtest.
 *
 * Being listed opens the channel and nothing more: every handler still checks the project the
 * request names against the window's own, and the ones a game has no business using in full
 * (global state, the file system) are narrowed again for this kind of window where they are
 * handled.
 */
export const DEV_MODE_CHANNELS: ReadonlySet<IPCEventType> = new Set<IPCEventType>([
    // --- The window itself: what every Studio window's frame asks for. ---
    IPCEventType.getPlatform,                       // renderApp
    IPCEventType.appInfo,                           // renderApp
    IPCEventType.appWindowProps,                    // renderApp: which project this preview is of
    IPCEventType.appWindowReady,                    // RenderingStatusAnnouncer
    IPCEventType.appWindowControl,                  // title bar: minimise, maximise, close
    IPCEventType.appWindowGetControl,               // title bar
    IPCEventType.appWindowControlAbility,           // title bar
    IPCEventType.appWindowGetFullscreen,            // useWindowFullscreen
    IPCEventType.appWindowClose,                    // crash screen
    IPCEventType.appTerminate,                      // a page that cannot start, or cannot draw its crash screen
    IPCEventType.appReportRendererError,            // crash recovery: the failure goes to main.log
    IPCEventType.appExportDiagnostics,              // crash screen: "save a report", through a dialog
    IPCEventType.appGlobalStateGet,                 // the settings a preview shows; see `windowStateReach.ts`
    IPCEventType.appGlobalStateSet,                 // the project's breakpoints; see `windowStateReach.ts`

    // --- Loading the game. ---
    IPCEventType.devModeResolveAllAssetUrls,        // the story compile, in one pass
    IPCEventType.devModeResolveAssetUrl,            // fonts, model bundles, assets named at run time
    IPCEventType.devModeResolveWeatherClip,         // the story compile: a weather row's clip
    IPCEventType.pluginRuntimeList,                 // the runtime entries of the project's plugins
    IPCEventType.pluginLocaleList,                  // interface strings contributed by plugins
    IPCEventType.fsList,                            // the author's drawing runtimes; see `devModePuppetHost.ts`
    IPCEventType.fsRequestRead,                     // the same

    // --- What a shipped game asks its own shell for. ---
    IPCEventType.devModeSaveWrite,
    IPCEventType.devModeSaveRead,
    IPCEventType.devModeSaveListIds,
    IPCEventType.devModeSaveListHeaders,
    IPCEventType.devModeSaveReadPreview,
    IPCEventType.devModeSaveDelete,
    IPCEventType.blueprintPersistenceGetAll,
    IPCEventType.blueprintPersistenceGetValue,
    IPCEventType.blueprintPersistenceSetValue,
    IPCEventType.blueprintPersistenceRemoveValue,
    IPCEventType.blueprintProgressWrite,
    IPCEventType.blueprintProgressRead,
    IPCEventType.blueprintNetworkFetch,
    IPCEventType.blueprintPointerMove,
    IPCEventType.blueprintExternalLinkOpen,
    IPCEventType.blueprintExternalLinkOpenForPlugin,
    IPCEventType.devModeFullscreenGet,
    IPCEventType.devModeFullscreenSet,
    IPCEventType.devModeWindowFocusGet,
    IPCEventType.devModeWindowScaleOptions,
    IPCEventType.devModeWindowSetStageSize,
    IPCEventType.devModeScreenshotSave,
    IPCEventType.devModeScreenshotOpenFolder,
    IPCEventType.devModeStageCapture,
    IPCEventType.devModeProcessMemory,

    // --- The preview's own tools: what it tells the workspace that opened it. ---
    IPCEventType.devModeReload,
    IPCEventType.devModeStop,
    IPCEventType.devModeForwardStoryRow,            // the play head, for the story editor
    IPCEventType.devModeOpenStoryRowInWorkspace,
    IPCEventType.devModeForwardBlueprintDebugEvent, // the blueprint debugger
    IPCEventType.devModeOpenBlueprintInWorkspace,
    IPCEventType.devModePlaytestFeedback,
    IPCEventType.devModeAgentTakeOver,              // the author takes the game back from an agent
    IPCEventType.devModeAgentHandBack,
]);
