import { FileDetails, FileStat, FileEntry, DirectorySizeResult } from "@shared/utils/fs";
import { AppInfo } from "./app";
import type { TeamDeepLink } from "@shared/utils/teamDeepLink";
import type { ProjectTrustRecord } from "./projectTrust";
import type { AgentCallRequest, AgentCallResult, AgentFolderAccessAnswer, AgentFolderAccessRequest } from "../agent/protocol";
import type { AgentSettingsPatch, AgentSettingsSnapshot } from "../agent/settings";
import type { AgentCopyConfigKind, AgentMainActivity, AgentQuickState, AgentQuickTogglePatch } from "../agent/workspaceAccess";
import type { AgentClientId, AgentClientSetupInfo, AgentSkillInstallResult } from "../agent/clients";
import type { AgentPluginToolDescriptor } from "../agent/pluginTools";
import type { ProjectSessionHolder, ProjectSessionLockOutcome } from "./projectSession";
import type { StageCaptureRequest } from "../utils/stageCapture";
import { IPCMessageType, IPCType } from "./ipc";
import { FsRequestResult, PlatformInfo } from "./os";
import type { LibraryExchangeKind } from "../story/libraryExchange";
import type { FsTextEncoding } from "./textEncoding";
import { WindowAppType, WindowProps, WindowVisibilityStatus, WindowControlAbility, WindowCloseResults, WorkspaceViewRequest } from "./window";
import { GlobalStateKeys, GlobalStateValue } from "./state/globalState";
import type { MissingRecentProject, RecentProjectIcon } from "./state/appStateTypes";
import type { DevModeAgentAction, DevModeAgentResult } from "./devMode";
import { DevModeBlueprintDebugEventPayload, DevModeBundle, DevModeConsoleLogPayload, DevModeEntry, DevModeStatus, DevModeStoryRowHighlight, DevModeStoryRowOpenPayload, DevModeStoryRowOpenRequest, DevModeStoryRowPayload } from "./devMode";
import type { DevModePlaytestFeedbackRequest, WorkspacePlaytestFeedback } from "./devMode";
import type { GameRuntimeLaunchEntry, PreviewStatus } from "./gameRuntime";
import type { GameTestCommand, GameTestEventPayload, GameTestLaunchRequest, GameTestLaunchResult } from "./gameTest";
import type {
    BuildPreflightFinding,
    GameBuildRequest,
    GameBuildStateSnapshot,
    GamePatchExportRequest,
    LastGameBuildRun,
} from "./gameBuild";
import type { CommandLineRunEvent } from "./commandLineRun";
import type { BlueprintDebugEvent } from "./blueprint/debug";
import type { BlueprintOpenExternalRequest, BlueprintOpenExternalResult } from "./blueprint/externalLink";
import type { ExternalScriptEditor, ScriptOpenTargetId } from "./scriptEditors";
import type {
    GameProgressExportRequest,
    GameProgressExportResult,
    GameProgressImportResult,
} from "./gameProgress";
import type { BlueprintNetworkFetchRequest, BlueprintNetworkFetchResult } from "./blueprint/network";
import type { BlueprintPointerMoveRequest, BlueprintPointerMoveResult } from "./blueprint/pointer";
import type { DevModeSaveHeader, DevModeSaveProjectRef, DevModeSaveRecord } from "./devModeSave";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "./blueprint/screenshot";
import type { SaveCompatibilityStamp } from "./saveCompatibility";
import type { PreviewStudioBlueprintOpenPayload } from "./previewStudioBlueprintOpen";
import type { PluginPermissionGrantPayload, PluginPermissionGrantResult, PluginPermissionPromptResult } from "./pluginPermissions";
import type { FrameInputNotice } from "./frameInput";
import type {
    PluginApproveResult,
    PluginInstallResult,
    PluginListItem,
    RuntimePluginDescriptor,
    RuntimePluginExclusion,
    WorkspacePluginDescriptor,
} from "./plugins";
import type { CacheClearResult, CacheInventoryReport } from "./cacheInventory";
import type { UpdateState } from "@shared/constants/update";
import type { MediaConvertRequest, MediaConvertStateSnapshot } from "./mediaConvert";
import type { StudioTaskOverview } from "./studioTask";
import type { WeatherBakeSpec } from "../weather/model";
import type { MediaProbeOutcome } from "./mediaProbe";
import type { FontCoverageResult } from "@shared/typography/fontCoverage";
import type { OfficeReadResult } from "@shared/manuscript/officeRead";
import type { PluginRegistryFetchResult } from "./pluginRegistry";
import type { PuppetRuntimeInstallResult } from "./puppetRuntime";
import type { UITemplateBundle, UITemplateFetchResult, UITemplatePreview, UIThemePreview } from "./uiTemplateRegistry";
import type {
    ProjectTemplateAssetContent,
    ProjectTemplateDescriptor,
    ProjectTemplateInterfaceContent,
} from "./projectTemplate";
import type { RemoteAssetFetchResult, RemoteAssetValidators } from "./remoteAsset";
import type {
    AvailableSpellcheckDictionary,
    InstalledSpellcheckDictionary,
    SpellcheckRange,
    SpellcheckStatus,
} from "./spellcheck";
import type { AssetExportEntry, AssetExportFileEntry, AssetExportFileResult, AssetExportResult } from "./assetExport";
import type { AssetTransferEntry, AssetTransferOfferResult, AssetTransferRedeemResult } from "./assetTransfer";
import type { StudioClipboardKind } from "./studioClipboard";
import type { LocaleContribution } from "@shared/i18n";
import type {
    PrivilegedBashExecutePayload,
    PrivilegedBashExecuteResult,
    PrivilegedFileSystemCallPayload,
    PrivilegedFileSystemCallResult,
    PrivilegedPermissionRevokePluginPayload,
    PrivilegedPermissionRequestPayload,
} from "./privileged";
import type {
    PluginAgentApprovalNotice,
    PluginAgentToolCallPayload,
    PluginAgentToolCallResult,
    PluginAgentToolsCancelPayload,
    PluginAgentToolsFullAccessPayload,
    PluginAgentToolsListPayload,
    PluginAgentToolsState,
    PluginAgentToolsStatePayload,
    PluginAgentToolSummary,
    PluginNetworkCancelPayload,
    PluginNetworkFrame,
    PluginNetworkRequestPayload,
    PluginNetworkResponse,
    PluginSecretForgetPayload,
    PluginSecretListPayload,
    PluginSecretSetPayload,
    PluginSecretSetResult,
    PluginSecretSummary,
    PluginStorageListPayload,
    PluginStorageListResult,
    PluginStorageReadPayload,
    PluginStorageReadResult,
    PluginStorageRemovePayload,
    PluginStorageRemoveResult,
    PluginStorageWritePayload,
    PluginStorageWriteResult,
} from "./pluginCapabilities";
import type {
    EditMenuRole,
    MenuActionId,
    NativeMenuModel,
} from "./menu";
import type { PsdBakeRequest, PsdBakedLayer, PsdDocument } from "./psdImport";
import type {
    SigningCredential,
    MacSigningIdentity,
    SigningCredentialImport,
    SigningInspectResult,
} from "./signing";
import type {
    RevisionId,
    VcsAvailability,
    VcsBlobRequest,
    VcsCheckpointReason,
    VcsCommitOptions,
    VcsCommitResult,
    VcsConflictChoice,
    VcsHistoryEntry,
    VcsInitOptions,
    VcsMergeCompletion,
    VcsMergeDecision,
    VcsMergeDocument,
    VcsMergeResolveResult,
    VcsMergeState,
    VcsRepositoryInfo,
    VcsRestoreOptions,
    VcsRestoreResult,
    VcsPushResult,
    VcsLocalRepository,
    VcsServerDescription,
    VcsServerProbe,
    VcsPasswordSignInOutcome,
    VcsBrowserSignInOutcome,
    VcsDeviceSignInStart,
    VcsBrowserCallbackOutcome,
    VcsPublishOutcome,
    VcsProjectServerSession,
    VcsServerSession,
    VcsRevisionDiffResult,
    VcsStatus,
    VcsSyncResult,
    VcsAddServerOutcome,
    VcsSyncState,
    VcsThreeWayResult,
    VcsWorkingFileRead,
    VcsWorkingFileRequest,
    VcsWorkingTreeDiffResult,
} from "./vcs";
import type {
    TeamAttachment,
    TeamBuild,
    TeamCallOutcome,
    TeamConnection,
    TeamEventMessage,
    TeamStudioConfigOutcome,
    TeamStudioConfigRequest,
    TeamSubscribeOutcome,
    TeamUploadBuildRequest,
} from "./team";
import type { TeamTransferOutcome, TeamTransferRequest } from "./teamTransfer";

/**
 * The project's asset library as one Dev Mode window sees it: a URL per asset id, and what kind of
 * asset each one is.
 *
 * `types` is what lets a window warm an asset before anything draws it. A picture is warmed by
 * decoding it and a typeface by registering it, and a URL alone does not say which - the packaged
 * game reads the answer off its pack's manifest, and a Dev Mode window has no manifest. Values are
 * the library's own `AssetType` strings. Optional because an id the workspace resolved without
 * knowing its type is still worth a URL.
 */
export type AssetUrlDirectory = {
    urls: Record<string, string>;
    types?: Record<string, string>;
};

export enum IPCEventType {
    getPlatform = "getPlatform",
    appTerminate = "app.terminate",
    appReportRendererError = "app.reportRendererError",
    appWindowControl = "app.window.setControl",
    appDetachedWindowControl = "app.window.detachedControl",
    appWindowEditCommand = "app.window.editCommand",
    appWindowClose = "app.window.close",
    appWindowCloseWith = "app.window.closeWith",
    appWindowGetControl = "app.window.getControl",
    appWindowControlAbility = "app.window.getControlAbility",
    appWindowGetFullscreen = "app.window.getFullscreen",
    appWindowFullscreenChanged = "app.window.fullscreenChanged",
    appDeepLink = "app.deepLink",
    appTakeDeepLink = "app.takeDeepLink",
    appWindowProps = "app.window.props",
    appInfo = "app.info",
    appClaimExperimentalNotice = "app.claimExperimentalNotice",
    appWindowReady = "app.window.ready",
    appLaunchSettings = "app.settings.launchWindow",
    appCountWorkspaceWindows = "app.countWorkspaceWindows",
    appRequestWorkspaceView = "app.requestWorkspaceView",
    appOpenExternal = "app.openExternal",
    spellcheckConfigure = "app.spellcheck.configure",
    spellcheckClear = "app.spellcheck.clear",
    spellcheckStatus = "app.spellcheck.status",
    spellcheckCheck = "app.spellcheck.check",
    spellcheckSuggest = "app.spellcheck.suggest",
    spellcheckListInstalled = "app.spellcheck.listInstalled",
    spellcheckListAvailable = "app.spellcheck.listAvailable",
    spellcheckDownload = "app.spellcheck.download",
    spellcheckRemove = "app.spellcheck.remove",
    appPickBackgroundImage = "app.pickBackgroundImage",
    appReadBackgroundImage = "app.readBackgroundImage",
    appGlobalStateGet = "app.globalState.get",
    appGlobalStateSet = "app.globalState.set",
    appGlobalStateGetAll = "app.globalState.getAll",
    appGlobalStateChanged = "app.globalState.changed",
    appAddRecentProject = "app.addRecentProject",
    appRemoveRecentProject = "app.removeRecentProject",
    appRevealRecentProject = "app.revealRecentProject",
    appTrashRecentProject = "app.trashRecentProject",
    appCheckRecentProjects = "app.checkRecentProjects",
    appRecentProjectIcons = "app.recentProjectIcons",
    appSystemPath = "app.systemPath",
    appExportDiagnostics = "app.exportDiagnostics",
    appExportLogArchive = "app.exportLogArchive",
    appOpenLogsFolder = "app.openLogsFolder",
    appOpenThirdPartyNotices = "app.openThirdPartyNotices",
    appOpenPrivacyNotice = "app.openPrivacyNotice",
    appOpenLicensingNotice = "app.openLicensingNotice",
    appProbeDownloadSource = "app.probeDownloadSource",
    appCacheInventory = "app.cacheInventory",
    appCacheClear = "app.cacheClear",
    appGlobalStateDelete = "app.globalState.delete",
    appExportSettings = "app.exportSettings",
    appImportSettings = "app.importSettings",
    appExportLibraryItems = "app.exportLibraryItems",
    appImportLibraryItems = "app.importLibraryItems",
    appUpdateGetState = "app.update.getState",
    appUpdateCheck = "app.update.check",
    appUpdateDownload = "app.update.download",
    appUpdateInstall = "app.update.install",
    appUpdateCancel = "app.update.cancel",
    appUpdateStateChanged = "app.update.stateChanged",

    fsStat = "fs.stat",
    fsList = "fs.list",
    fsDetails = "fs.details",
    fsDirectorySize = "fs.directorySize",
    fsRequestRead = "fs.requestRead",
    fsRequestReadDir = "fs.requestReadDir",
    fsRequestWrite = "fs.requestWrite",
    fsEnsureRegularFile = "fs.ensureRegularFile",
    fsWriteFileNoFollow = "fs.writeFileNoFollow",
    fsCreateDir = "fs.createDir",
    fsDeleteFile = "fs.deleteFile",
    fsDeleteDir = "fs.deleteDir",
    fsRename = "fs.rename",
    fsCopyFile = "fs.copyFile",
    fsCopyDir = "fs.copyDir",
    fsMoveFile = "fs.moveFile",
    fsMoveDir = "fs.moveDir",
    fsFileExists = "fs.fileExists",
    fsDirExists = "fs.dirExists",
    fsIsFile = "fs.isFile",
    fsIsDir = "fs.isDir",
    fsSelectFile = "fs.selectFile",
    fsSelectDirectory = "fs.selectDirectory",
    fsGrantFileAccess = "fs.grantFileAccess",
    fsHash = "fs.hash",

    editorLaunch = "editor.launch",

    projectWizardLaunch = "projectWizard.launch",
    projectWizardSelectDirectory = "projectWizard.selectDirectory",
    projectWizardSelectPackage = "projectWizard.selectPackage",
    projectWizardGetDefaultDirectory = "projectWizard.getDefaultDirectory",
    projectWizardCreated = "projectWizard.created",
    projectWizardListAppIds = "projectWizard.listAppIds",
    
    workspaceLaunch = "workspace.launch",
    workspaceOpenRecent = "workspace.openRecent",
    workspaceIsProjectOpen = "workspace.isProjectOpen",
    workspaceSelectFolder = "workspace.selectFolder",
    workspaceClose = "workspace.close",
    workspaceReturnToLauncher = "workspace.returnToLauncher",
    psdOpen = "psd.open",
    psdRead = "psd.read",
    psdBake = "psd.bake",
    mediaProbe = "media.probe",
    fontProbeCoverage = "font.probeCoverage",
    manuscriptReadOffice = "manuscript.readOffice",
    manuscriptWriteDocx = "manuscript.writeDocx",
    manuscriptPrintPdf = "manuscript.printPdf",
    mediaConvertStart = "media.convert.start",
    mediaConvertCancel = "media.convert.cancel",
    mediaConvertGetStatus = "media.convert.getStatus",
    studioTasksGetOverview = "studioTasks.getOverview",
    studioTasksPrebakeWeather = "studioTasks.prebakeWeather",
    devModeResolveWeatherClip = "devMode.resolveWeatherClip",
    workspaceExportProjectPackage = "workspace.projectPackage.export",
    workspaceImportProjectPackage = "workspace.projectPackage.import",
    workspaceExportConsoleLogs = "workspace.console.exportLogs",
    workspaceSetRecoveryMode = "workspace.setRecoveryMode",
    workspaceAcquireSessionLock = "workspace.acquireSessionLock",
    workspaceSessionTakenOver = "workspace.sessionTakenOver",
    projectTrustQuery = "projectTrust.query",
    projectTrustGrant = "projectTrust.grant",
    projectTrustRevoke = "projectTrust.revoke",
    projectTrustList = "projectTrust.list",
    projectTrustForget = "projectTrust.forget",
    projectTrustPrompt = "projectTrust.prompt",
    workspaceOpenProjectFolder = "workspace.openProjectFolder",
    workspaceConfirmClose = "workspace.confirmClose",
    workspaceCloseProgress = "workspace.closeProgress",
    workspaceFlushPendingSaves = "workspace.flushPendingSaves",
    workspaceAgentCall = "workspace.agentCall",
    agentSettingsGet = "agent.settings.get",
    agentSettingsUpdate = "agent.settings.update",
    agentSettingsRegenerateToken = "agent.settings.regenerateToken",
    agentSettingsAddImportRoot = "agent.settings.addImportRoot",
    agentQuickState = "agent.quick.state",
    agentQuickToggle = "agent.quick.toggle",
    agentQuickStateChanged = "agent.quick.stateChanged",
    agentCopyConfig = "agent.quick.copyConfig",
    agentExportSkill = "agent.quick.exportSkill",
    agentRevealExportedSkill = "agent.quick.revealExportedSkill",
    agentClientSetup = "agent.setup.clientSetup",
    agentInstallSkill = "agent.setup.installSkill",
    workspaceAgentActivity = "workspace.agentActivity",
    agentReportPluginTools = "agent.reportPluginTools",
    agentRequestFolderAccess = "agent.requestFolderAccess",
    workspaceResolveAssetUrl = "workspace.resolveAssetUrl",
    workspaceResolveAllAssetUrls = "workspace.resolveAllAssetUrls",
    workspaceResolveImageAssetUrl = "workspace.resolveImageAssetUrl",
    workspaceReportWriteFreeze = "workspace.reportWriteFreeze",
    workspaceBlueprintNavigateFromPreview = "workspace.blueprint.navigateFromPreview",
    workspaceBlueprintDebugEvent = "workspace.blueprint.debugEvent",
    workspaceDevModeConsoleLog = "workspace.devMode.consoleLog",
    workspaceStoryRowHighlight = "workspace.storyRow.highlight",
    workspaceStoryRowOpen = "workspace.storyRow.open",
    /** A picture of a playtest moment, from Dev Mode, for the author to send to the team as a note. */
    workspacePlaytestFeedback = "workspace.playtestFeedback",
    
    devModeLaunch = "devMode.launch",
    devModeStop = "devMode.stop",
    devModeReload = "devMode.reload",
    devModeGetStatus = "devMode.getStatus",
    devModePayloadUpdate = "devMode.payload.update",
    devModeControlReload = "devMode.control.reload",
    devModeControlStartStory = "devMode.control.startStory",
    devModeControlError = "devMode.control.error",
    devModeResolveAssetUrl = "devMode.resolveAssetUrl",
    devModeResolveImageAssetUrl = "devMode.resolveImageAssetUrl",
    devModeResolveAllAssetUrls = "devMode.resolveAllAssetUrls",
    devModeOpenBlueprintInWorkspace = "devMode.openBlueprintInWorkspace",
    devModeForwardBlueprintDebugEvent = "devMode.blueprintDebug.forward",
    devModeForwardStoryRow = "devMode.storyRow.forward",
    devModeOpenStoryRowInWorkspace = "devMode.storyRow.openInWorkspace",
    /** Take a picture of this Dev Mode window and hand it to the project's workspace as a playtest note. */
    devModePlaytestFeedback = "devMode.playtestFeedback",
    devModeSaveWrite = "devMode.save.write",
    devModeSaveRead = "devMode.save.read",
    devModeSaveListIds = "devMode.save.listIds",
    devModeSaveListHeaders = "devMode.save.listHeaders",
    devModeSaveReadPreview = "devMode.save.readPreview",
    devModeSaveDelete = "devMode.save.delete",
    devModeDataReset = "devMode.data.reset",
    devModeWindowScaleOptions = "devMode.window.scaleOptions",
    devModeWindowSetStageSize = "devMode.window.setStageSize",
    devModeFullscreenGet = "devMode.fullscreen.get",
    devModeFullscreenSet = "devMode.fullscreen.set",
    devModeFullscreenChanged = "devMode.fullscreen.changed",
    devModeWindowFocusGet = "devMode.window.focusGet",
    devModeProcessMemory = "devMode.processMemory.read",
    devModeWindowFocusChanged = "devMode.window.focusChanged",
    devModeScreenshotSave = "devMode.screenshot.save",
    devModeScreenshotOpenFolder = "devMode.screenshot.openFolder",
    devModeStageCapture = "devMode.stage.capture",
    devModeWindowCloseRequested = "devMode.window.closeRequested",
    devModeAgentControl = "devMode.agent.control",
    devModeAgentDrive = "devMode.agent.drive",
    devModeAgentHoldChanged = "devMode.agent.holdChanged",
    devModeReveal = "devMode.reveal",
    devModeAgentTakeOver = "devMode.agent.takeOver",
    devModeAgentTakenOver = "devMode.agent.takenOver",
    devModeAgentHandBack = "devMode.agent.handBack",
    devModeAgentHandedBack = "devMode.agent.handedBack",
    devModeAgentTakeoverEnd = "devMode.agent.takeoverEnd",

    previewLaunch = "preview.launch",
    previewStop = "preview.stop",
    previewGetStatus = "preview.getStatus",
    previewResetData = "preview.resetData",

    gameTestLaunch = "gameTest.launch",
    gameTestStop = "gameTest.stop",
    /** Studio driving a test's game: start the story, advance, pick an option. */
    gameTestSendCommand = "gameTest.sendCommand",
    /** Pushed, unlike preview's polled status: event ordering is evidence a test reasons about. */
    workspaceGameTestEvent = "workspace.gameTest.event",

    gameBuildStart = "gameBuild.start",
    gameBuildCancel = "gameBuild.cancel",
    gameBuildGetStatus = "gameBuild.getStatus",
    gameBuildSelectOutputDir = "gameBuild.selectOutputDir",
    gameBuildPreflight = "gameBuild.preflight",
    gameBuildExportPatch = "gameBuild.exportPatch",
    gameBuildSelectPatchFile = "gameBuild.selectPatchFile",
    gameBuildSelectPatchBaseline = "gameBuild.selectPatchBaseline",
    gameBuildReadPatchBaseline = "gameBuild.readPatchBaseline",
    gameBuildReadLastRun = "gameBuild.readLastRun",
    gameBuildRevealOutput = "gameBuild.revealOutput",
    projectOpenScript = "project.openScript",
    projectListScriptEditors = "project.listScriptEditors",

    signingList = "signing.list",
    signingImport = "signing.import",
    signingRemove = "signing.remove",
    signingInspect = "signing.inspect",
    signingKeystoreAliases = "signing.keystoreAliases",
    signingMacIdentities = "signing.macIdentities",
    signingGeneratePlayerKey = "signing.generatePlayerKey",

    distributionCreateKey = "distribution.createKey",

    pluginBuildSecretSet = "pluginBuildSecret.set",
    pluginBuildSecretAvailable = "pluginBuildSecret.available",

    blueprintPersistenceGetAll = "blueprintPersistence.getAll",
    blueprintPersistenceGetValue = "blueprintPersistence.getValue",
    blueprintPersistenceSetValue = "blueprintPersistence.setValue",
    blueprintPersistenceRemoveValue = "blueprintPersistence.removeValue",
    blueprintNetworkFetch = "blueprintNetwork.fetch",
    blueprintPointerMove = "blueprintPointer.move",
    blueprintExternalLinkOpen = "blueprintExternalLink.open",
    blueprintExternalLinkOpenForPlugin = "blueprintExternalLink.openForPlugin",
    blueprintProgressWrite = "blueprintProgress.write",
    blueprintProgressRead = "blueprintProgress.read",

    serverTrustPrompt = "serverTrust.prompt",


    pluginPermissionPromptLaunch = "plugin.permissionPrompt.launch",
    pluginPermissionGrant = "plugin.permission.grant",
    pluginList = "plugin.list",
    pluginInstallLocal = "plugin.installLocal",
    pluginSetEnabled = "plugin.setEnabled",
    pluginApprove = "plugin.approve",
    pluginUninstall = "plugin.uninstall",
    pluginRevoke = "plugin.revoke",
    pluginWorkspaceList = "plugin.workspaceList",
    pluginRuntimeList = "plugin.runtimeList",
    pluginReportLoadError = "plugin.reportLoadError",
    pluginLocaleList = "plugin.localeList",
    pluginLocalesChanged = "plugin.localesChanged",
    pluginFrameInput = "plugin.frameInput",
    pluginRegistryFetch = "plugin.registryFetch",
    pluginRegistryIcon = "plugin.registryIcon",
    pluginInstallFromRegistry = "plugin.installFromRegistry",

    pluginAgentNetworkRequest = "pluginAgent.network.request",
    pluginAgentNetworkCancel = "pluginAgent.network.cancel",
    pluginAgentNetworkFrame = "pluginAgent.network.frame",
    pluginAgentSecretList = "pluginAgent.secret.list",
    pluginAgentSecretSet = "pluginAgent.secret.set",
    pluginAgentSecretForget = "pluginAgent.secret.forget",
    pluginAgentToolsList = "pluginAgent.tools.list",
    pluginAgentToolsCall = "pluginAgent.tools.call",
    pluginAgentToolsAwaiting = "pluginAgent.tools.awaiting",
    pluginAgentToolsState = "pluginAgent.tools.state",
    pluginAgentToolsFullAccess = "pluginAgent.tools.fullAccess",
    pluginAgentToolsCancel = "pluginAgent.tools.cancel",
    pluginStorageRead = "pluginStorage.read",
    pluginStorageWrite = "pluginStorage.write",
    pluginStorageRemove = "pluginStorage.remove",
    pluginStorageList = "pluginStorage.list",

    uiTemplateRegistryFetch = "uiTemplate.registryFetch",
    uiTemplateFetchBundle = "uiTemplate.fetchBundle",
    uiTemplateFetchPreviews = "uiTemplate.fetchPreviews",
    uiTemplateFetchThemePreviews = "uiTemplate.fetchThemePreviews",
    projectTemplateList = "projectTemplate.list",
    projectTemplateScaffold = "projectTemplate.scaffold",
    projectTemplateReadInterface = "projectTemplate.readInterface",
    projectTemplateReadAssets = "projectTemplate.readAssets",

    assetFetchRemote = "asset.fetchRemote",
    assetExportToFolder = "asset.exportToFolder",
    assetExportToFile = "asset.exportToFile",
    assetTransferOffer = "asset.transfer.offer",
    assetTransferRedeem = "asset.transfer.redeem",

    clipboardWriteEditorSelection = "clipboard.editorSelection.write",
    clipboardReadEditorSelection = "clipboard.editorSelection.read",
    clipboardReadPlainText = "clipboard.plainText.read",
    clipboardWritePlainText = "clipboard.plainText.write",
    clipboardWriteImage = "clipboard.image.write",

    puppetRuntimeInstallSdk = "puppetRuntime.installSdk",

    privilegedFsCall = "privileged.fs.call",
    privilegedPermissionRequest = "privileged.permission.request",
    privilegedPermissionRevokePlugin = "privileged.permission.revokePlugin",
    privilegedBashExecute = "privileged.bash.execute",

    menuAction = "app.menu.action",
    workspaceMenuSync = "workspace.menu.sync",
    workspaceReportLoadResult = "workspace.reportLoadResult",
    workspaceCommandLineRun = "workspace.commandLineRun",
    workspaceOpenView = "workspace.openView",
    settingsHighlight = "settings.highlight",

    vcsGetAvailability = "vcs.getAvailability",
    vcsGetInfo = "vcs.getInfo",
    vcsIsRepository = "vcs.isRepository",
    vcsInitRepository = "vcs.initRepository",
    vcsCommit = "vcs.commit",
    vcsCheckpoint = "vcs.checkpoint",
    vcsRestoreRevision = "vcs.restoreRevision",
    vcsGetStatus = "vcs.getStatus",
    vcsGetHistory = "vcs.getHistory",
    vcsReadBlob = "vcs.readBlob",
    vcsReadWorkingFile = "vcs.readWorkingFile",
    vcsReadRevisionDocuments = "vcs.readRevisionDocuments",
    vcsGetChangedPaths = "vcs.getChangedPaths",
    vcsDiffRevisions = "vcs.diffRevisions",
    vcsDiffWorkingTree = "vcs.diffWorkingTree",
    vcsGetThreeWay = "vcs.getThreeWay",
    vcsGetMergeBase = "vcs.getMergeBase",
    vcsGetMergeState = "vcs.getMergeState",
    vcsGetMergeDocument = "vcs.getMergeDocument",
    vcsResolveConflicts = "vcs.resolveConflicts",
    vcsCompleteMerge = "vcs.completeMerge",
    vcsUnresolveConflicts = "vcs.unresolveConflicts",
    vcsRestartConflicts = "vcs.restartConflicts",
    vcsAbortMerge = "vcs.abortMerge",
    vcsGetRemote = "vcs.getRemote",
    vcsSetRemote = "vcs.setRemote",
    vcsGetSyncState = "vcs.getSyncState",
    vcsGetServerSession = "vcs.getServerSession",
    vcsUseServerSession = "vcs.useServerSession",
    vcsSignOut = "vcs.signOut",
    vcsProbeServer = "vcs.probeServer",
    vcsListServers = "vcs.listServers",
    vcsAddServer = "vcs.addServer",
    vcsRefreshServer = "vcs.refreshServer",
    vcsForgetServer = "vcs.forgetServer",
    vcsSignInWithPassword = "vcs.signInWithPassword",
    vcsSignInWithBrowser = "vcs.signInWithBrowser",
    vcsCompleteBrowserSignIn = "vcs.completeBrowserSignIn",
    vcsStartDeviceSignIn = "vcs.startDeviceSignIn",
    vcsFinishDeviceSignIn = "vcs.finishDeviceSignIn",
    vcsCancelDeviceSignIn = "vcs.cancelDeviceSignIn",
    vcsPublishProject = "vcs.publishProject",
    vcsListLocalRepositories = "vcs.listLocalRepositories",
    vcsDetachRecentProject = "vcs.detachRecentProject",
    vcsTrustAuthority = "vcs.trustAuthority",
    vcsPush = "vcs.push",
    vcsSync = "vcs.sync",
    vcsClone = "vcs.clone",

    /**
     * The whole of the Team protocol's surface, and it is meant to stay this size.
     *
     * Everything the version-control side of a server needed arrived here as its own
     * event: a list of projects, one project, its history, the members, deleting one.
     * Five features, five events, and each of them an enum entry, a shape below, a
     * handler, a line of preload and a renderer type - roughly eight places for one
     * question. A protocol that is going to grow real features cannot be paid for at
     * that rate.
     *
     * So these five carry all of them. `teamCall` names a method the server declared and
     * hands back what it answered; `teamSubscribe` asks to be told about a topic and
     * `teamEvent` is how being told arrives. Adding a feature is a method on the server
     * and a hook in the renderer, and nothing in this file changes.
     *
     * What is deliberately given up: the shapes are not checked here. A call's parameters
     * and its answer are typed where the protocol is - see `@shared/types/team` - and
     * that is the trade. The alternative is this list growing a member per verb, which is
     * the thing being replaced.
     */
    teamOpen = "team.open",
    teamConnections = "team.connections",
    teamCall = "team.call",
    teamSubscribe = "team.subscribe",
    teamUnsubscribe = "team.unsubscribe",
    /** Pushed: something happened on a topic this window asked about. */
    teamEvent = "team.event",
    /** Pushed: a session opened, dropped, or was refused. */
    teamConnectionChanged = "team.connectionChanged",
    /**
     * Bytes, which is the one thing the five above cannot carry.
     *
     * ⚠ **A sixth, and deliberately the only one.** `teamCall` is a named method with JSON on
     * either side, and a file is none of that: it runs for minutes, says how far it has got, can be
     * stopped, and above all must never have its contents put through a message - the renderer may
     * not reach the network, and a file crossing here would be a copy of itself in a second heap on
     * its way to a third. So this carries a **path and a count**, never a byte, and the main
     * process does the reading, the writing and the connection.
     *
     * It is one event rather than four for {@link teamCall}'s reason: the action is named inside
     * it. Anything that has to move bytes to a server later - and there will be something - asks
     * here rather than adding a seventh.
     */
    teamTransfer = "team.transfer",
    /**
     * One account's avatar image, read by the main process and handed back as a `data:` URL.
     *
     * A server serves avatars only to a signed-in caller, and a renderer never touches the network
     * or the token, so the main process reads the image with the session's token and carries the
     * bytes across. The path is the `avatarUrl` the server put in a profile, and it is checked
     * against the one shape avatars are served under before anything is fetched.
     */
    teamAvatar = "team.avatar",
    /**
     * Put one artifact of the project's last build on its Team server, as a playable build.
     *
     * Names an artifact; never carries a byte. The path has to be one the project's own last build
     * recorded - a window cannot have any other file read off its disk and sent.
     */
    teamUploadBuild = "team.uploadBuild",
    /** How far an upload has got. Sent to the window that started it. */
    teamUploadProgress = "team.uploadProgress",
    /** Put one picture beside the project's comments on its Team server. Carries the picture as a `data:` URL. */
    teamUploadAttachment = "team.uploadAttachment",
    /**
     * Back the author's Studio settings up to a Team server, or read them back. The renderer composes
     * and reads the document; the main process only carries it, with the account's token.
     */
    teamStudioConfig = "team.studioConfig",
}

export type VoidRequestStatus = RequestStatus<void>;
export type RequestStatus<T> = {
    success: true;
    data: T;
    error?: never;
    code?: never;
} | {
    success: false;
    data?: never;
    /**
     * What went wrong, as a sentence. Written in English by whoever threw, and rendered verbatim
     * wherever no {@link code} identifies it - which is the right default for a backend refusal
     * that names its own remedy, and the wrong one for a situation the interface has words for.
     */
    error?: string;
    /**
     * A stable identifier for a failure the renderer is expected to recognise, when the thrower
     * gave itself one (`error.code`).
     *
     * Optional and additive: everything that threw a plain `Error` before still arrives with
     * `error` alone and is shown as it always was. It exists because the alternative is matching
     * on English prose - the renderer's only way to tell "nothing has changed since the last
     * version", which is an ordinary answer, from a real failure - and prose is what gets reworded.
     */
    code?: string;
};

/**
 * Which project's Dev Mode persistence store a request is about: the window's own, by path. The
 * identifier the store is named by is the main process's to read - see `DevModeSaveProjectRef`.
 */
export type BlueprintPersistenceProjectRef = {
    projectPath: string;
};

/**
 * Why a workspace is frozen, as it travels to main - the `kind` of the renderer's
 * `WorkspaceFreezeReason` and nothing else.
 *
 * Only the kind crosses, because main only needs it to pick the sentence it tells the author
 * ("leave the revision" vs "unfreeze"). The revision id and label are the renderer's business.
 * A third kind added to the reason will fail to compile at the reporting call site, which is the
 * right place to be asked what to say about it.
 *
 * `live-session` is the one kind main does **not** refuse operations for; the reasoning and the
 * predicate that says so are in `main/.../utils/workspaceFreeze.ts`.
 *
 * `taken-over` is the one kind main starts rather than learns about: its own heartbeat finds the
 * project claimed by another Studio and tells the window (`workspaceSessionTakenOver`), and the
 * window reports it back like any other freeze.
 */
export type WorkspaceFreezeKind = "revision" | "manual" | "merge" | "recovery" | "live-session" | "taken-over";

/**
 * Which part of the close a workspace is currently waiting on.
 *
 * The close is a sequence of waits the author cannot see - the last auto-saves going out, then
 * Lore writing the closing checkpoint, which is the long one - and until this existed the window
 * simply sat there for those seconds with the title bar still on screen.
 *
 * Named stages rather than a fraction because none of the steps can report a fraction: the
 * checkpoint is one call into the backend that answers when it answers. Naming what is happening
 * is the honest amount of detail, and it is also the part that answers "why is this taking so
 * long" - "recording a version" is a reason, "43%" is not.
 *
 * "switching" comes before the close rather than during it: when a project is opened in this
 * window, the replacement loads out of sight first, and this window is the only one on screen for
 * that wait. Everything after it is the close itself.
 */
export type WorkspaceCloseStage = "switching" | "saving" | "checkpoint" | "launcher";

/**
 * Which part of a renderer noticed a failure, so the log line says where to look.
 *
 * `boundary` is the window-level one - the whole page has been replaced by the crash screen.
 * `panel` is a single workspace region that failed on its own and left the rest of the window
 * working. `window` and `rejection` are the two failures React never sees: a script error that
 * reached the top of the stack, and a promise nobody attached a catch to.
 */
export type RendererErrorSource = "boundary" | "panel" | "window" | "rejection";

/** One renderer failure, flattened to strings before it leaves the window that saw it. */
export interface RendererErrorReport {
    source: RendererErrorSource;
    /** Names the failing region when the reporter has a name for it. */
    label: string | null;
    message: string;
    stack: string | null;
    /** React's own component stack, for the two boundary sources. */
    componentStack: string | null;
}

export type IPCEvents = {
    [IPCEventType.getPlatform]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: PlatformInfo;
    };
    [IPCEventType.appTerminate]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            err: string | null;
        },
        response: never;
    };
    /**
     * A renderer failure that did not take the process down: the report, not the reaction.
     *
     * The renderer keeps its own console in a ring buffer, but that buffer dies with the window -
     * and a window that has just crashed is one reload away from being gone. This puts the same
     * facts in `<userData>/logs/main.log`, which outlives every window, so "it crashed once
     * yesterday" is still answerable today.
     *
     * A message rather than a request on purpose: the reporter is a crash path, and a crash path
     * must not be able to hang waiting for a reply.
     */
    [IPCEventType.appReportRendererError]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: RendererErrorReport,
        response: never;
    };
    [IPCEventType.appWindowControl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            control: "minimize" | "maximize" | "unmaximize" | "close",
        },
        response: void;
    };
    /**
     * Run a built-in webContents editing command (copy/cut/paste/delete) on the sending window.
     * Used by the renderer when a native Edit-menu command routed to a surface action should
     * fall back to normal text editing because the user is in a text field.
     */
    /**
     * Drive one of the sending window's DETACHED windows (see `detachedWindowGuard`).
     *
     * A detached window is frameless and wears the editor's own title row as its title bar, so its
     * minimise / maximise / close buttons are drawn by the renderer - but that renderer is the
     * opener's, and every other window-control call resolves to "the window that sent this IPC".
     * Sent blind, those buttons would drive the workspace window instead of the one they are drawn
     * in. Hence the key: the popup names itself, and the main process looks it up among the
     * children of the sender, which is also what stops a window from reaching another's.
     */
    [IPCEventType.appDetachedWindowControl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** The detached window's key, as given to `window.open`'s frame name. */
            key: string,
            /** `status` only reads; the rest act and then report where the window ended up. */
            control: "status" | "minimize" | "toggleMaximize" | "close",
        },
        response: {
            status: WindowVisibilityStatus,
        };
    };
    [IPCEventType.appWindowEditCommand]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            command: EditMenuRole,
        },
        response: never;
    };
    [IPCEventType.appWindowClose]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {},
        response: never;
    };
    [IPCEventType.appWindowCloseWith]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            result: WindowCloseResults[WindowAppType];
        },
        response: never;
    };
    [IPCEventType.appWindowGetControl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            status: WindowVisibilityStatus,
        };
    };
    [IPCEventType.appWindowControlAbility]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: WindowControlAbility;
    };
    [IPCEventType.appWindowGetFullscreen]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            isFullscreen: boolean,
        };
    };
    [IPCEventType.appWindowFullscreenChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { isFullscreen: boolean },
        response: never;
    };
    /**
     * A `narraleaf://` link reached Studio while the home screen was open. Sent to the
     * launcher only; see `shared/utils/teamDeepLink.ts` for what a link may ask.
     */
    [IPCEventType.appDeepLink]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { link: TeamDeepLink },
        response: never;
    };
    /**
     * The link that opened the home screen, if one did — asked once as it mounts, because a
     * link that launched Studio arrives before there is a window to send it to.
     */
    [IPCEventType.appTakeDeepLink]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: { link: TeamDeepLink | null };
    };
    [IPCEventType.appWindowProps]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: WindowProps[WindowAppType];
    };
    [IPCEventType.appInfo]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: AppInfo;
    };
    /**
     * Ask whether this window is the one that shows the experimental warning, and take the answer
     * with it.
     *
     * A claim rather than a query: the warning belongs to the launch, not to the window, and in
     * development a workspace window reloads on every rebuild. The main process holds the latch, so
     * the second caller - a reloaded window, or a second project - is told no.
     */
    [IPCEventType.appClaimExperimentalNotice]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: { show: boolean };
    };
    [IPCEventType.appWindowReady]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {},
        response: never;
    };
    [IPCEventType.appLaunchSettings]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            props: WindowProps[WindowAppType.Settings];
        },
        response: void;
    };
    [IPCEventType.appCountWorkspaceWindows]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: {
            count: number;
        };
    };
    [IPCEventType.appRequestWorkspaceView]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            view: WorkspaceViewRequest;
        },
        response: {
            /** False when no workspace window was open to receive it. */
            delivered: boolean;
        };
    };
    [IPCEventType.appOpenExternal]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            url: string;
        },
        response: void;
    };
    /**
     * Tell the checker about this window's project: the language its script is written in, and the
     * words that project spells on purpose.
     *
     * This is how the main process learns the project dictionary. The document itself stays in the
     * renderer, which owns it; `DictionaryService` re-sends the list on load and after every edit,
     * and the words are held against this window - so two projects open at once do not see each
     * other's cast. Answers what spellchecking ended up doing, which is more than the caller asked
     * for: no dictionary may be installed for the language at all.
     */
    [IPCEventType.spellcheckConfigure]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            sourceLocale: string;
            words: string[];
        },
        response: SpellcheckStatus;
    };
    /** Forget this window's project words. Sent when a workspace closes or switches project. */
    [IPCEventType.spellcheckClear]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: void;
    };
    /** What spellchecking is doing now. Read by the Settings window, which has no project of its own. */
    [IPCEventType.spellcheckStatus]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: SpellcheckStatus;
    };
    /**
     * Check one run of plain text, answering the misspellings in it.
     *
     * In main rather than the renderer because the renderer has no thread to spare: this window's
     * document is `file://` and its scripts are `app://`, so a Web Worker cannot be started at all
     * (the same reason the Monaco integration is worker-free), and checking a scene on every
     * keystroke on the renderer's own thread is not acceptable.
     *
     * `start`/`end` are offsets into `text`, not DOM positions - the caller built the string and is
     * the only thing that can map a range back onto what it came from.
     */
    [IPCEventType.spellcheckCheck]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            text: string;
            language: string;
        },
        response: { ranges: SpellcheckRange[] };
    };
    /** Replacements for one misspelling, nearest first. At most {@link SPELLCHECK_MAX_SUGGESTIONS}. */
    [IPCEventType.spellcheckSuggest]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            word: string;
            language: string;
        },
        response: { suggestions: string[] };
    };
    /** The dictionaries on this machine. Read from the cache, so it needs no network. */
    [IPCEventType.spellcheckListInstalled]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: { languages: InstalledSpellcheckDictionary[] };
    };
    /** The dictionaries the registry offers, with their licences. Goes to the network. */
    [IPCEventType.spellcheckListAvailable]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: { entries: AvailableSpellcheckDictionary[] };
    };
    /**
     * Fetch one dictionary into the cache. Author-initiated only, and the bytes are refused unless
     * their sha256 is the one the index named.
     */
    [IPCEventType.spellcheckDownload]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            code: string;
        },
        response: { ok: boolean };
    };
    /** Delete one dictionary from the cache. `ok: false` means there was nothing there. */
    [IPCEventType.spellcheckRemove]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            code: string;
        },
        response: { ok: boolean };
    };
    [IPCEventType.appPickBackgroundImage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: {
            /** Stored filename inside userData/backgrounds, or null when the dialog was cancelled. */
            file: string | null;
        };
    };
    [IPCEventType.appReadBackgroundImage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            file: string;
        },
        response: {
            data: Uint8Array | null;
        };
    };
    [IPCEventType.appGlobalStateGet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            key: GlobalStateKeys;
        },
        response: {
            value: GlobalStateValue<GlobalStateKeys>;
        };
    };
    [IPCEventType.appGlobalStateSet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            key: GlobalStateKeys;
            value: GlobalStateValue<GlobalStateKeys>;
        },
        response: void;
    };
    [IPCEventType.appGlobalStateGetAll]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            settings: Record<string, any>;
        };
    };
    // Host -> renderer push: fired for every window whenever any global-state key
    // changes, so live views (e.g. the active i18n locale) can react in place.
    [IPCEventType.appGlobalStateChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: {
            key: GlobalStateKeys;
            value: GlobalStateValue<GlobalStateKeys>;
        },
        response: never;
    };
    [IPCEventType.appAddRecentProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            name: string;
            path: string;
        },
        response: void;
    };
    /**
     * Remove one entry. Takes the path rather than the resulting list: the main process owns the
     * read-modify-write, so a stale renderer snapshot cannot erase another window's changes.
     */
    [IPCEventType.appRemoveRecentProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: void;
    };
    /**
     * Show one remembered project's folder in the OS file manager.
     *
     * Takes a path, unlike its workspace counterpart, because the launcher has no project of its
     * own - the list is what it acts on. The host still refuses any path that is not in the
     * history, so this is a "reveal one of these", never a "reveal anything".
     */
    [IPCEventType.appRevealRecentProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: void;
    };
    /**
     * Move one remembered project's folder to the system trash and drop it from the history.
     *
     * The launcher's answer for a team project this machine is no longer signed in to: the copy
     * on the server is the shared one, so the local folder can go. The trash rather than a delete,
     * so a wrong click is recoverable from the file manager. Refused for a path that is not in the
     * history, and for a project a workspace window has open.
     */
    [IPCEventType.appTrashRecentProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: void;
    };
    /**
     * Open the project's scripts folder in whatever the author edits with.
     *
     * Studio deliberately has no script editor - `<project>/scripts/` is the one directory the disk
     * owns, and a second writer over those bytes is what that boundary exists to prevent - so
     * "open it where you edit it" is the honest affordance.
     *
     * The **folder**, with the file passed alongside it, because a script type-checks against the
     * tsconfig and declarations that sit in that folder: an editor opened on one file resolves
     * neither, and underlines the author's first line.
     *
     * Two guards, and both are needed. The project must be the window's own, so this cannot reach
     * another project's files; and the path must be one `isScriptSourcePath` accepts, so it cannot
     * reach anything but a `.ts` or `.js` file under `scripts/`, dependencies excluded. The
     * renderer therefore names a file the author already has open in Studio, never an arbitrary
     * path - and it names the target by id, never by command line.
     */
    [IPCEventType.projectOpenScript]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            /** Project-relative, always under `scripts/`. Absent to open the folder alone. */
            scriptRef?: string;
            /**
             * A detected editor's id, or `reveal` / `system`. Absent means the file manager, which
             * is the one target that works with nothing installed.
             */
            target?: ScriptOpenTargetId;
        },
        response: void;
    };
    /**
     * Which editors this machine can open the scripts folder in.
     *
     * Probed in the main process because only it can look at PATH. The answer is a list of ids and
     * display names; the renderer never learns a command line, and cannot ask for one.
     */
    [IPCEventType.projectListScriptEditors]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: ExternalScriptEditor[];
    };
    /**
     * Check every remembered project against the disk and report the ones that are gone.
     *
     * Takes no paths: the main process reads the history itself, so a renderer cannot use this to
     * probe arbitrary parts of the file system for existence.
     */
    [IPCEventType.appCheckRecentProjects]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            missing: MissingRecentProject[];
        };
    };
    /**
     * Every remembered project's own app icon, as a `data:` URL, for the ones that have one.
     *
     * Takes no paths, for the same reason its neighbour above does not: the main process reads the
     * history itself, so this cannot be pointed at a folder the user never opened as a project.
     * Projects without an icon are simply absent from the answer - the surface draws its monogram.
     */
    [IPCEventType.appRecentProjectIcons]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            icons: RecentProjectIcon[];
        };
    };
    [IPCEventType.appSystemPath]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            name: "desktop" | "home";
        },
        response: {
            path: string;
        };
    };
    /**
     * Write a support bundle - the caller's own report plus the main-process log tail - to a file
     * the user picks.
     *
     * The renderer supplies only the half it can see (what went wrong, what it had loaded, its own
     * recent console lines); the environment header and the log tail are read here, because
     * `<userData>/logs` is Studio storage that no renderer is granted. Exists on the base surface
     * rather than the workspace one on purpose: the window that most needs it is the one whose
     * workspace failed to start, and that window has no services to route a workspace call through.
     */
    [IPCEventType.appExportDiagnostics]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** Suggested file name, without a directory. Sanitized before use. */
            defaultFileName: string;
            /** The renderer's section of the bundle, already formatted. */
            report: string;
        },
        response: {
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
        };
    };
    /**
     * Write every log Studio has to one zip the user picks a place for (Help > Export Logs).
     *
     * Main reads what lives on disk: `<userData>/logs` whole, and, when the asking window has a
     * project open, the logs its Preview and test runs wrote inside `.nlstudio` plus the last build
     * record. The project is the window's own, read off its props, so the payload names no path.
     * The renderer adds only what it holds in memory, as text files it names; main files them under
     * `workspace/` and decides nothing else from those names.
     */
    [IPCEventType.appExportLogArchive]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** Suggested file name, without a directory. Sanitized before use. */
            defaultFileName: string;
            /** In-memory logs from the asking window, already formatted. */
            files: { name: string; content: string }[];
        },
        response: {
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
            /** How many files the archive holds, `environment.txt` included. */
            fileCount?: number;
        };
    };
    /**
     * Show the folder Studio's own logs are written to.
     *
     * Takes no path, which is the point: the folder is `app.getPath("logs")` as main knows it, so a
     * renderer that has been talked into asking can open that one folder and nothing else. The
     * export above answers "give me a file to send"; this answers "let me look at them myself".
     */
    [IPCEventType.appOpenLogsFolder]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: void;
    };
    /**
     * Open Studio's own third-party notice (`THIRD-PARTY-NOTICES.txt`) in the system's text editor.
     *
     * Takes no path for the reason the logs folder takes none: main names the one file itself, so
     * this cannot be used to open anything else.
     */
    [IPCEventType.appOpenThirdPartyNotices]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: void;
    };
    /**
     * Open Studio's privacy notice (`PRIVACY.md` / `PRIVACY.zh-CN.md` at the repository root) in the
     * system's text editor, in the interface language. Takes no path, like the notice above.
     */
    [IPCEventType.appOpenPrivacyNotice]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: void;
    };
    /** Open Studio's licensing notice (`LICENSING.md` / `LICENSING.zh-CN.md`), like the privacy notice. */
    [IPCEventType.appOpenLicensingNotice]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: void;
    };
    /**
     * Ask the host whether a mirror answers, for the Network settings panel.
     *
     * In main because the renderer never touches the network - not even to check a URL the user
     * typed. A HEAD that gets any HTTP response proves the host is there, which is the whole
     * question; the same reasoning `probePluginBuildDependency` gives for not treating a 405 as
     * an outage applies, so the status is reported rather than judged.
     */
    [IPCEventType.appProbeDownloadSource]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** The address to probe. Refused unless it parses as https. */
            url: string;
        };
        response: {
            /** True when the host answered at all, whatever it said. */
            reachable: boolean;
            /** HTTP status when there was a response. */
            status?: number;
            /** Transport-level failure, or why the URL was refused. */
            error?: string;
        };
    };
    /** Sizes of the caches Studio can throw away. Measured on demand; see `cacheInventory`. */
    [IPCEventType.appCacheInventory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: CacheInventoryReport;
    };
    /** Empty the named cache buckets. Ids the host does not know come back under `failed`. */
    [IPCEventType.appCacheClear]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { ids: string[] };
        response: CacheClearResult;
    };
    /**
     * Remove stored values, so the next read resolves the default.
     *
     * A separate channel from `set` because writing the default over a key is NOT the same
     * thing: the keys with no entry in GLOBAL_STATE_DEFAULTS resolve a fallback their reader
     * computes (a device locale, a clamped range), and only absence gets them there. Main
     * refuses anything on the protected list, so a renderer bug cannot take the project
     * history or the per-project statistics with it.
     */
    [IPCEventType.appGlobalStateDelete]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { keys: string[] };
        response: {
            /** Keys that had a stored value and no longer do. */
            deleted: string[];
            /** Keys refused because they are not preferences. */
            refused: string[];
        };
    };
    /**
     * The updater's current state. Requested once when a surface mounts; every change after that
     * arrives on `appUpdateStateChanged` rather than by polling, so a progress bar is showing the
     * downloader's own byte counts.
     */
    [IPCEventType.appUpdateGetState]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { state: UpdateState };
    };
    /** Ask whether a newer release exists. Never starts a download - see `appUpdateDownload`. */
    [IPCEventType.appUpdateCheck]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { state: UpdateState };
    };
    /**
     * Start downloading the offered installer, because the author pressed Download.
     *
     * Only needed when automatic downloads are off, or after a cancel: otherwise main starts the
     * download itself as soon as a check finds a version (`UPDATE_AUTO_DOWNLOAD_KEY`).
     */
    [IPCEventType.appUpdateDownload]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { state: UpdateState };
    };
    /** Quit and apply the update, then start Studio again. */
    [IPCEventType.appUpdateInstall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: void;
    };
    /** Stop the download or the preparing in progress. The version stays on offer. */
    [IPCEventType.appUpdateCancel]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { state: UpdateState };
    };
    /** Write a settings document to a file the user picks. See `@shared/utils/settingsDocument`. */
    [IPCEventType.appExportSettings]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            defaultFileName: string;
            /** The document, already composed and serialized by the renderer. */
            content: string;
        };
        response: { canceled: boolean; filePath?: string };
    };
    /** Read a settings document the user picks. Parsing and validation happen in the renderer. */
    [IPCEventType.appImportSettings]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { canceled: boolean; filePath?: string; content?: string };
    };
    /**
     * Write an exported library (transform presets, Story Motions) to a file the user picks.
     *
     * Shaped like {@link IPCEventType.appExportSettings}: the renderer composes the document, the
     * only path involved is the one the save dialog returned, so there is no grant to check. `kind`
     * decides nothing but the dialog's title - the file itself says what it holds.
     */
    [IPCEventType.appExportLibraryItems]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            kind: LibraryExchangeKind;
            defaultFileName: string;
            /** The document, already composed and serialized by the renderer. */
            content: string;
        };
        response: { canceled: boolean; filePath?: string };
    };
    /** Read an exported library the user picks. Parsing and validation happen in the renderer. */
    [IPCEventType.appImportLibraryItems]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { kind: LibraryExchangeKind };
        response: { canceled: boolean; filePath?: string; content?: string };
    };
} & IPCMenuEvents & IPCFsEvents & IPCEditorEvents & IPCProjectWizardEvents & IPCWorkspaceEvents & IPCDevModeEvents & IPCPreviewEvents & IPCGameTestEvents & IPCGameBuildEvents & IPCSigningEvents & IPCPluginBuildSecretEvents & IPCBlueprintPersistenceEvents & IPCPluginPermissionEvents & IPCPluginManagerEvents & IPCPluginAgentEvents & IPCUITemplateEvents & IPCAssetEvents & IPCPrivilegedEvents & IPCVcsEvents & IPCTeamEvents & IPCServerTrustEvents;

/**
 * Version control. Nearly every event carries `projectPath`, because the VCS runtime is keyed per
 * project and an event without it would be ambiguous the moment two projects are open.
 *
 * "Nearly", and the exceptions are worth naming rather than rounding off - a rule stated as
 * absolute invites a blanket check, and a blanket check would break them:
 *
 *  - {@link IPCEventType.vcsGetAvailability} asks about the host, not a project.
 *  - {@link IPCEventType.vcsTrustAuthority} is about the account's trust store, and is asked by
 *    the server-trust prompt, a window with no project.
 *
 * Nor does carrying one mean naming somebody else's is allowed. Most of these fields say "the
 * project I have open", which the main process already wrote into the window's props - the renderer
 * only holds the string because it read it back out - and `requireWindowProject` is how a handler
 * says so. {@link IPCEventType.vcsInitRepository} is the standing counter-example: the project
 * wizard legitimately names a directory that is not any window's project, so that one needs a
 * different kind of check rather than this one.
 *
 * Blobs cross as base64 rather than Buffer - structured clone would turn a
 * Buffer into a Uint8Array on the renderer side anyway, and base64 keeps the
 * contract explicit.
 */
export type IPCVcsEvents = {
    /**
     * Ask this FIRST. Version control is optional - there is no native build for
     * macOS Intel or Windows ARM64 - and every other VCS call fails on a host
     * without one. Branch the UI on this, do not probe by catching errors.
     */
    [IPCEventType.vcsGetAvailability]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: VcsAvailability;
    };
    [IPCEventType.vcsIsRepository]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: { isRepository: boolean };
    };
    [IPCEventType.vcsGetInfo]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsRepositoryInfo;
    };
    /**
     * Create the repository and its first commit. The one write here, and only
     * because nothing else works until it has happened - see vcsAction.ts.
     */
    [IPCEventType.vcsInitRepository]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; options?: VcsInitOptions },
        response: VcsRepositoryInfo;
    };
    /**
     * Record the working tree as a new revision.
     *
     * Long: it settles the renderer's auto-save debt, stages the whole project, commits,
     * and forces Lore's stores to disk before answering, because a commit reported before
     * that flush is a commit that may not survive the process. Await it, and show the
     * failure - "nothing has changed" arrives here as one, and it is the answer.
     */
    [IPCEventType.vcsCommit]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; options?: VcsCommitOptions },
        response: VcsCommitResult;
    };
    /**
     * Record a checkpoint - the same revision, labelled as one Studio took rather than
     * one the author asked for.
     *
     * `revision: null` means there was nothing to record: the project is not under
     * version control, this host has no backend, or the tree has not changed since the
     * last revision. None of those are failures, and an empty revision every interval
     * would make the history unreadable.
     */
    [IPCEventType.vcsCheckpoint]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; reason: VcsCheckpointReason },
        response: { revision: VcsCommitResult | null };
    };
    /**
     * Put the working tree back to one revision and record the result as a new one.
     *
     * The only call in this map that OVERWRITES the author's files, so two properties are part of the
     * contract rather than implementation detail: a checkpoint is taken before anything is written
     * (and a failure to take it aborts the whole thing), and nothing between the target revision and
     * the head is removed - restoring adds a revision, it never rewinds.
     *
     * Long, for the same reasons a commit is, twice over: it settles the renderer's save debt, reads
     * the revision (over the network on a project with a remote), commits a checkpoint, rewrites the
     * working tree, and commits again. The caller must leave the revision view and re-read every
     * document afterwards - the bytes under the editors have changed.
     */
    [IPCEventType.vcsRestoreRevision]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; revision: RevisionId; options?: VcsRestoreOptions },
        response: VcsRestoreResult;
    };
    /**
     * What changed in the working tree. NOT a pure read - the scan behind it records
     * newly discovered directories into staged state, so a caller that polls this on
     * a timer manufactures deletions the author never made (docs §4.17). Call it when
     * someone asks, never on a schedule.
     */
    [IPCEventType.vcsGetStatus]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsStatus;
    };
    /**
     * Revisions, newest first. `includeDetails` costs one backend call per revision -
     * there is no batch metadata verb - so it is opt-in, and entries come back without
     * a `kind` when it is off.
     *
     * That one call returns the whole metadata map, so the flag also fills in `message`,
     * `timestamp` and `author` at no extra cost. All four stay optional: a revision is
     * not obliged to carry any of them.
     */
    [IPCEventType.vcsGetHistory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; limit?: number; includeDetails?: boolean },
        response: { entries: VcsHistoryEntry[] };
    };
    [IPCEventType.vcsReadBlob]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: VcsBlobRequest,
        response: { contentBase64: string };
    };
    /**
     * The same file as the working tree holds it now - the other side of a comparison.
     *
     * Narrow on purpose: one versioned path, under a size ceiling, and nothing else. See
     * `managers/vcs/workingFile.ts` for what it refuses and why each refusal is a refusal
     * rather than an empty answer.
     */
    [IPCEventType.vcsReadWorkingFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: VcsWorkingFileRequest,
        response: VcsWorkingFileRead;
    };
    /**
     * Every document at one revision, in one round trip.
     *
     * Batched rather than one call per path because the first read of a revision on a
     * project with a remote goes to the network (docs/version-control.md §6). Omitting
     * `paths` asks for whatever the revision holds that looks like a document; naming
     * them asks for exactly those, and `contentBase64: null` means the revision does not
     * contain that path - which is an answer, not a failure.
     */
    [IPCEventType.vcsReadRevisionDocuments]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; revision: RevisionId; paths?: string[] },
        response: { documents: { path: string; contentBase64: string | null }[] };
    };
    [IPCEventType.vcsGetChangedPaths]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; from: RevisionId; to: RevisionId },
        response: { paths: string[] };
    };
    /**
     * What changed between two revisions, as changes rather than as bytes.
     *
     * Cached in the main process per pair, which it may be because revisions are immutable.
     * `complete: false` means a budget stopped it short and the surface has to say so;
     * `readFailure` means the bytes could not be fetched at all, which is a different fact
     * from "nothing changed" and looks identical if it is ignored.
     */
    [IPCEventType.vcsDiffRevisions]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; from: RevisionId; to: RevisionId },
        response: VcsRevisionDiffResult;
    };
    /**
     * What the author has changed since the last version.
     *
     * **Never cached anywhere**, because the working tree changes under Studio between any
     * two calls. It also SCANS (docs §4.17), so it must be asked because someone wants to
     * know and never on a timer - a poll manufactures deletions the author never made.
     */
    [IPCEventType.vcsDiffWorkingTree]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsWorkingTreeDiffResult;
    };
    [IPCEventType.vcsGetThreeWay]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; mine: RevisionId; theirs: RevisionId; path: string },
        response: VcsThreeWayResult;
    };
    [IPCEventType.vcsGetMergeBase]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; a: RevisionId; b: RevisionId },
        response: { base?: RevisionId };
    };
    /**
     * Whether a merge is open here, and which paths are still unsettled.
     *
     * Worth asking on project open and not only after a sync: a merge is repository
     * state and survives closing the window (docs §4.23-§4.24).
     */
    [IPCEventType.vcsGetMergeState]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsMergeState;
    };
    /**
     * The three-way merge of ONE conflicted document, change by change - tier two.
     *
     * A pure read of the three copies the merge left beside the file (docs §4.23); it records
     * nothing and remembers nothing, so a settled change and an unsettled one look the same here
     * exactly as they do everywhere else in a merge (§4.24).
     *
     * Every reason a document cannot be settled this way comes back as `blocked` rather than as a
     * failure: most paths have no spec, most specs have no `merge3`, and a spec that has one may
     * still refuse to write itself back. All three keep the path at tier one, visibly.
     */
    [IPCEventType.vcsGetMergeDocument]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; path: string },
        response: VcsMergeDocument;
    };
    /**
     * **Records nothing** - the merge stays open until a commit closes it. `mine` and
     * `theirs` overwrite the working tree, so re-read the paths afterwards.
     */
    [IPCEventType.vcsResolveConflicts]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; paths: string[]; choice: VcsConflictChoice },
        response: VcsMergeResolveResult;
    };
    /**
     * Take one side per path and close the merge with a commit - the whole of tier one, as ONE
     * operation.
     *
     * One call rather than "resolve, then commit" from the renderer, because the two halves must
     * not be interleavable: anything else that commits in between (the checkpoint timer) would
     * close the author's merge under a different message and a different kind.
     */
    [IPCEventType.vcsCompleteMerge]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; decisions: VcsMergeDecision[]; options?: VcsCommitOptions },
        response: VcsMergeCompletion;
    };
    [IPCEventType.vcsUnresolveConflicts]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; paths: string[] },
        response: VcsMergeResolveResult;
    };
    /** **Discards the working-tree bytes** for these paths and merges them again. */
    [IPCEventType.vcsRestartConflicts]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; paths: string[] },
        response: VcsMergeState;
    };
    /** **Writes the working tree** back to before the merge. Re-read every document. */
    [IPCEventType.vcsAbortMerge]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsMergeState;
    };
    /** Local read: the configured server, or null. Opens no socket. */
    [IPCEventType.vcsGetRemote]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: { url: string | null };
    };
    /** Local write: `null` disconnects. Does not contact the server. */
    [IPCEventType.vcsSetRemote]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; url: string | null },
        response: { url: string | null };
    };
    /** **Goes to the network** - up to ~2s when nothing answers. On demand only. */
    [IPCEventType.vcsGetSyncState]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsSyncState;
    };
    /**
     * Local read: the sign-in this project uses at its server, and the one it could.
     *
     * `session` is null for a project that does not use the sign-in held for its server - never
     * asked, or answered no - and that sign-in is then `available`, so an interface can offer it.
     */
    [IPCEventType.vcsGetServerSession]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsProjectServerSession;
    };
    /**
     * Ask the author, in a window of Studio's own, whether this project uses the sign-in held for
     * its server; answer with where that leaves it.
     *
     * The answer is the author's and the main process records it. Nothing in the payload can
     * stand in for it - the payload names the project, and only the window's own.
     *
     * `remoteOrigin` asks about a server the project is not connected to yet: the one an author has
     * just chosen for it, before anything on that server can be listed for this project. The answer
     * is then about that server. Absent means the project's own.
     */
    [IPCEventType.vcsUseServerSession]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; remoteOrigin?: string },
        response: VcsProjectServerSession;
    };
    /**
     * **Changes a setting of the operating system**, and is the only event here that does.
     *
     * Puts a server's certificate authority into this account's trust store, having been
     * asked to by somebody who was shown its fingerprint. Answered only to the server-trust
     * prompt, and only for the certificate that prompt was raised on: the main process opens
     * that window on its own record of what a probe found, so the press in it is the consent
     * and the file it names is the one whose fingerprint was shown. Any other window, and any
     * other file, is refused.
     *
     * The one event in this table with no `projectPath`, because it is the one that is not
     * about a project: an authority is trusted for the account, and the window that asks is
     * the server-trust prompt, which has no project of its own to name.
     */
    [IPCEventType.vcsTrustAuthority]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { certificatePath: string },
        response: { installed: boolean; output: string };
    };
    /**
     * Local: this project stops using the sign-in held for its server. The sign-in stays on the
     * machine for the projects that use it; `vcs.forgetServer` takes it off.
     */
    [IPCEventType.vcsSignOut]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: { session: null };
    };
    /**
     * Ask an `nlteam://` address what is behind it.
     *
     * **Goes to the network**, and is the first thing a wizard does. Takes no project and
     * writes nothing: an answer here is what the author is then shown and asked about.
     */
    [IPCEventType.vcsProbeServer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { address: string },
        response: VcsServerProbe;
    };
    /**
     * Every server this installation is signed in to.
     *
     * Takes no project: a session belongs to the machine rather than to a repository, and
     * Settings asks this with no project open at all.
     */
    [IPCEventType.vcsListServers]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: { servers: VcsServerSession[] };
    };
    /**
     * Exchange a username and password for a token, on a server that offers it.
     *
     * **Goes to the network**, and it is the one call here that carries no token — this
     * is where a token comes from. Takes the endpoint rather than a `remoteOrigin`,
     * because it is asked before this installation has any record of that server.
     *
     * The password is used by the call and kept by nothing.
     */
    [IPCEventType.vcsSignInWithPassword]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { authUrl: string; username: string; password: string; code?: string },
        response: VcsPasswordSignInOutcome;
    };
    /**
     * Sign in through the system browser, on a server that announces `oauth`.
     *
     * **Goes to the network and opens the browser**, then waits — up to five minutes —
     * for the person to approve there. Answers a token as the password sign-in does.
     */
    [IPCEventType.vcsSignInWithBrowser]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { authUrl: string };
        response: VcsBrowserSignInOutcome;
    };
    /**
     * Hand the waiting browser sign-in the address the browser was sent back to, pasted by
     * the person when the redirect did not reach Studio by itself. The waiting
     * `vcs.signInWithBrowser` call is what answers the token.
     */
    [IPCEventType.vcsCompleteBrowserSignIn]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: { callbackUrl: string };
        response: { outcome: VcsBrowserCallbackOutcome };
    };
    /**
     * Begin a device sign-in (RFC 8628) on a server that announces `oauth`: answers the code
     * to show and opens the page to type it on. The approval is collected by
     * `vcs.finishDeviceSignIn`.
     */
    [IPCEventType.vcsStartDeviceSignIn]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: { authUrl: string };
        response: VcsDeviceSignInStart;
    };
    /** Wait for the device sign-in under way to be approved, refused or run out. */
    [IPCEventType.vcsFinishDeviceSignIn]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: Record<string, never>;
        response: VcsBrowserSignInOutcome;
    };
    /** Stop waiting for the device sign-in under way. */
    [IPCEventType.vcsCancelDeviceSignIn]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: Record<string, never>;
        response: Record<string, never>;
    };
    /**
     * Put the project that is open on to a server: register it, connect it, send it.
     *
     * **Goes to the network three times and writes on both ends.** The opposite act to
     * the one above: that makes a new, empty repository on the server, and this puts the
     * repository the author already has where everybody else can reach it.
     *
     * `name` is what the project is called on the server, which is the last segment of
     * the address a collaborator clones by.
     *
     * The outcome answers for the first step alone; the other two refuse by throwing,
     * with the same sentences `vcs.setRemote` and `vcs.push` already refuse with.
     *
     * From a project's window `projectPath` must be that window's project, and the project has to
     * use the sign-in held for `remoteOrigin` - the author is asked if it does not. From a window
     * with no project it is the launcher publishing a project it has just made, which must have no
     * server yet and uses that sign-in from then on.
     */
    [IPCEventType.vcsPublishProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; remoteOrigin: string; name: string },
        response: VcsPublishOutcome;
    };
    /**
     * Sign in to a server named by the token rather than by a project.
     *
     * The token carries the address of the endpoint that issued it and of the server it is
     * good for, so pasting one is the whole of adding a server. `authUrl` and `remoteUrl`
     * are the corrections for a token that names neither, and are empty otherwise; an `authUrl`
     * the token does not name is refused rather than used.
     *
     * Made from a project's window, the sign-in is that project's answer to the sign-in question
     * and it uses the sign-in from then on. Made from anywhere else, it serves no project until one
     * is asked.
     *
     * `description` is what the probe a moment ago answered, passed on so that adding a
     * server does not reach the same address twice for the same sentence.
     */
    [IPCEventType.vcsAddServer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { authUrl: string; remoteUrl: string; token: string; description?: VcsServerDescription },
        response: VcsAddServerOutcome;
    };
    /**
     * Ask one server what it is now, and record the answer.
     *
     * **Goes to the network.** A session records what its server said the day it was
     * added, and a session added before Studio kept any of that has nothing to show but an
     * address; this is what fills it in. Nothing about the sign-in changes, and a server
     * that does not answer leaves its record as it was.
     */
    [IPCEventType.vcsRefreshServer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string },
        response: { servers: VcsServerSession[] };
    };
    /**
     * Which repositories this machine already holds, by id.
     *
     * A server lists its projects by repository id, and the only useful question about one
     * is whether the author already has it. Names cannot answer that - two projects share a
     * name, and a folder gets renamed - so this reports the id of every remembered project
     * together with the server it is configured against.
     *
     * **Reads `.lore/id` and `.lore/config.toml` as plain files and opens no repository.**
     * Lore's lock is exclusive and blocking, so a sweep that opened stores would hang on the
     * first project the author has open and take every later call with it. A project with
     * nothing readable is reported without an id rather than dropped.
     */
    [IPCEventType.vcsListLocalRepositories]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: { repositories: VcsLocalRepository[] };
    };
    /**
     * Turn a remembered team project into a personal one: take its server address off, from the
     * launcher, while no window has it open.
     *
     * Local. Nothing is sent and no version is touched; the project keeps its whole history and
     * simply stops naming a server. Refused for a path that is not in the history and for a
     * project a workspace window has open.
     */
    [IPCEventType.vcsDetachRecentProject]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { path: string },
        response: void;
    };
    /**
     * Take a server off this machine: the stored token and Studio's record of it.
     *
     * Projects pointed at that server keep their address. What they lose is the account,
     * which is what signing out means.
     */
    [IPCEventType.vcsForgetServer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string },
        response: { servers: VcsServerSession[] };
    };
    [IPCEventType.vcsPush]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsPushResult;
    };
    /** **Writes the working tree.** The caller must re-read every document afterwards. */
    [IPCEventType.vcsSync]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string },
        response: VcsSyncResult;
    };
    /**
     * No project session: there is no repository at `destination` until this finishes.
     *
     * From the wizard, which has no project, the copy is made with the sign-in held for that
     * server and the new project uses it. From a project's window the copy is anonymous.
     */
    [IPCEventType.vcsClone]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { url: string; destination: string },
        response: { root: string; branch: string; fileCount: number };
    };
};

/**
 * The Team protocol, as it crosses to a window.
 *
 * One pair of shapes for asking and one for being told, whatever the question is. See the
 * note on {@link IPCEventType.teamCall} for why this is five members rather than one per
 * feature, and `@shared/types/team` for what a method takes and answers.
 */
export type IPCTeamEvents = {
    [IPCEventType.teamOpen]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string },
        response: TeamConnection;
    };
    [IPCEventType.teamConnections]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: { connections: TeamConnection[] };
    };
    [IPCEventType.teamCall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string; method: string; params?: unknown },
        response: TeamCallOutcome;
    };
    [IPCEventType.teamSubscribe]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string; topic: string },
        response: TeamSubscribeOutcome;
    };
    [IPCEventType.teamUnsubscribe]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string; topic: string },
        response: void;
    };
    [IPCEventType.teamEvent]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: TeamEventMessage,
        response: never;
    };
    [IPCEventType.teamConnectionChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { connection: TeamConnection },
        response: never;
    };
    [IPCEventType.teamTransfer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: TeamTransferRequest,
        response: TeamTransferOutcome;
    };
    [IPCEventType.teamAvatar]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string; path: string },
        response: { dataUrl: string | null };
    };
    [IPCEventType.teamUploadBuild]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: TeamUploadBuildRequest,
        response: { build: TeamBuild };
    };
    [IPCEventType.teamUploadProgress]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { artifact: string; sent: number; total: number },
        response: never;
    };
    [IPCEventType.teamUploadAttachment]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { remoteOrigin: string; projectId: string; dataUrl: string },
        response: { attachment: TeamAttachment; url: string };
    };
    [IPCEventType.teamStudioConfig]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: TeamStudioConfigRequest,
        response: TeamStudioConfigOutcome;
    };
};

export type IPCFsEvents = {
    [IPCEventType.fsStat]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<FileStat>;
    };
    [IPCEventType.fsList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<FileEntry[]>;
    };
    [IPCEventType.fsDetails]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<FileDetails>;
    };
    [IPCEventType.fsDirectorySize]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<DirectorySizeResult>;
    };
    [IPCEventType.fsRequestRead]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
            raw: boolean;
            encoding?: FsTextEncoding;
        },
        response: FsRequestResult<string>; // a hash that can be used to fetch the file later
    };
    /**
     * Grant read access to a whole directory tree, served as `app://fs/{hash}/{relative/path}`.
     *
     * Studio-internal (not on the plugin privileged surface, same as `fsDirectorySize`): a directory
     * grant is a broader capability than the single-file grants plugins get, and its one consumer is
     * the model-bundle asset resolver, whose served URL has to be something the bundle's own
     * relative sibling references resolve against.
     */
    [IPCEventType.fsRequestReadDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<string>; // a hash the whole tree can be fetched under
    };
    [IPCEventType.fsRequestWrite]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
            raw: boolean;
            encoding?: FsTextEncoding;
        },
        response: FsRequestResult<string>;
    };
    [IPCEventType.fsEnsureRegularFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
            data: string;
            encoding?: BufferEncoding;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsWriteFileNoFollow]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
            data: string;
            encoding?: BufferEncoding;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsCreateDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsDeleteFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsDeleteDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsRename]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            oldPath: string;
            newName: string;
            isDir: boolean;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsCopyFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            src: string;
            dest: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsCopyDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            src: string;
            dest: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsMoveFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            src: string;
            dest: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsMoveDir]: { 
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            src: string;
            dest: string;
        },
        response: FsRequestResult<void>;
    };
    [IPCEventType.fsFileExists]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<boolean>;
    };
    [IPCEventType.fsDirExists]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<boolean>;
    };
    [IPCEventType.fsIsFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<boolean>;
    };
    [IPCEventType.fsIsDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<boolean>;
    };
    [IPCEventType.fsSelectFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            filters: string[];
            multiple: boolean;
        },
        response: FsRequestResult<string[]>;
    };
    [IPCEventType.fsSelectDirectory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            multiple: boolean;
        },
        response: FsRequestResult<string[]>;
    };
    [IPCEventType.fsGrantFileAccess]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            paths: string[];
        },
        response: FsRequestResult<string[]>;
    };
    [IPCEventType.fsHash]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        },
        response: FsRequestResult<string>;
    };
};

export type IPCEditorEvents = {
    [IPCEventType.editorLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            props: WindowProps[WindowAppType.Workspace];
            closeCurrentWindow: boolean;
        },
        response: void;
    };
};

export type IPCProjectWizardEvents = {
    /**
     * Raise the project wizard and wait for what comes out of it.
     *
     * The props are the window's, and they are what lets a caller open the wizard on a
     * question already answered - a package chosen in the file manager, a repository picked
     * off a server's list. Passing none opens it on its first page, which is what every
     * plain "New project" does.
     */
    [IPCEventType.projectWizardLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: WindowProps[WindowAppType.ProjectWizard],
        response: {
            created: boolean;
            projectPath: string;
        } | null;
    };
    [IPCEventType.projectWizardSelectDirectory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            dest: string | null;
        };
    };
    /**
     * Choose the `.nlspkg` an import unpacks, granting this window read access to it.
     *
     * Separate from the import itself, so the wizard can show what was chosen and let the author
     * change their mind before anything is unpacked. That grant is also the only way the path the
     * renderer hands back is usable: the import handler checks rather than grants.
     */
    [IPCEventType.projectWizardSelectPackage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            dest: string | null;
        };
    };
    [IPCEventType.projectWizardGetDefaultDirectory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            dir: string;
        };
    };
    /**
     * The wizard reports a project it has just written, so it opens as Studio's own.
     *
     * Answered for the wizard window only, and only for a folder that window was granted to write
     * and that now holds a project: the row this creates vouches for the project, and a vouch is
     * the one thing a window showing project content must never be able to send.
     */
    [IPCEventType.projectWizardCreated]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            recorded: boolean;
        };
    };
    /**
     * The app IDs the projects on this machine already use, for the wizard to keep a new one apart.
     *
     * Answered for the wizard window only. Always covers the projects Studio knows - the recent list
     * and the trust ledger - and the projects folder; `folders` adds folders this window was granted
     * to read (the one the author picked), whose projects are listed too. Names and IDs only: the
     * wizard names the project an ID belongs to, and needs nothing about where it is.
     */
    [IPCEventType.projectWizardListAppIds]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            folders: string[];
        };
        response: {
            projects: { appId: string; key: string; projectName: string }[];
        };
    };
};

export type IPCWorkspaceEvents = {
    [IPCEventType.workspaceLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            props: WindowProps[WindowAppType.Workspace];
            closeCurrentWindow?: boolean;
        },
        response: void;
    };
    [IPCEventType.workspaceOpenRecent]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            /** Close the calling window once the target is open - a "switch in this window". */
            replaceCurrentWindow?: boolean;
        };
        response: void;
    };
    /**
     * Whether a project already has a window of its own.
     *
     * Asked by a surface that would otherwise offer a choice of window: a project that is already
     * open is focused whichever answer it gets (`App.openProject`), so the choice would have one
     * outcome. Answered in main because the window list and the path identity that matches against
     * it both live there.
     */
    [IPCEventType.workspaceIsProjectOpen]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            open: boolean;
        };
    };
    [IPCEventType.psdOpen]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {};
        response: {
            filePath: string | null;
            document: PsdDocument | null;
        };
    };
    /**
     * Read the layer tree of a PSD the window may already read - the path is checked against the
     * window's file-system grants, never trusted. The non-dialog half of `psdOpen`, for an agent
     * that names a file inside the project or a directory the author allowed.
     */
    [IPCEventType.psdRead]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            filePath: string;
        };
        response: {
            document: PsdDocument;
        };
    };
    [IPCEventType.psdBake]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            request: PsdBakeRequest;
        };
        response: {
            layers: PsdBakedLayer[];
        };
    };
    /**
     * What is inside a media file, and whether the engine can play it. Read-only: it runs ffprobe
     * and nothing else, converts nothing, and writes nothing.
     */
    [IPCEventType.mediaProbe]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            path: string;
        };
        response: {
            outcome: MediaProbeOutcome;
        };
    };
    /**
     * What a font file can draw, read out of its own `cmap`.
     *
     * In the main process rather than the renderer for one reason that decides it: WOFF2 wraps the
     * whole font in a Brotli stream and a renderer has no Brotli decompressor, so a font in that
     * container simply cannot be read there. Doing it here also keeps a twenty-megabyte typeface out
     * of the renderer's heap - what crosses back is a list of code point ranges.
     *
     * Read-only, and every failure is an arm of the result rather than a rejection: the callers are
     * a lint rule that must finish its sweep and a panel that must draw its row.
     */
    [IPCEventType.fontProbeCoverage]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            path: string;
        };
        response: {
            result: FontCoverageResult;
        };
    };
    /**
     * Read the text of a Word document or a spreadsheet the author picked for a script import. In
     * main because both are zip archives and only main has zlib; what crosses back is paragraphs or
     * rows of text, never the archive.
     */
    [IPCEventType.manuscriptReadOffice]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            path: string;
        };
        response: {
            result: OfficeReadResult;
        };
    };
    /** Zip the XML parts of a readable script into a .docx at a path the author chose. */
    [IPCEventType.manuscriptWriteDocx]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            path: string;
            parts: { name: string; content: string }[];
        };
        response: Record<string, never>;
    };
    /**
     * Print a readable script's HTML to a PDF at a path the author chose. Rendered in a hidden
     * window with scripts off and every request refused, so the page can draw nothing it did not
     * carry inline.
     */
    [IPCEventType.manuscriptPrintPdf]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            path: string;
            html: string;
            footerHtml: string;
        };
        response: Record<string, never>;
    };
    /**
     * Convert one media file, in the shape `gameBuild` uses for a long task: `start` returns a job
     * id straight away, `getStatus` is polled while it runs, `cancel` stops it.
     *
     * Split into three calls rather than one long-running request because a request that does not
     * answer for four minutes cannot report progress and cannot be called off, and because the work
     * has to outlive a renderer that reloads.
     */
    [IPCEventType.mediaConvertStart]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            request: MediaConvertRequest;
        };
        response: {
            state: MediaConvertStateSnapshot;
        };
    };
    [IPCEventType.mediaConvertCancel]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            jobId: string;
        };
        response: {
            state: MediaConvertStateSnapshot;
        };
    };
    /**
     * What long work Studio is doing right now.
     *
     * Polled rather than pushed, like every other long task here: the work outlives any single
     * render, a reloading window has to be able to find out what is going on, and a renderer that
     * stopped listening must not leave main pushing into nothing.
     */
    /**
     * Produce the clip a weather seed describes, and grant this window a URL for it.
     *
     * Submitted at `blocking`, because someone pressed Run: if Studio already had the same bake in
     * flight speculatively, this adopts it rather than queueing behind it.
     */
    [IPCEventType.devModeResolveWeatherClip]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            spec: WeatherBakeSpec;
            /**
             * Which compile is asking, so the one before it can be dropped.
             *
             * A reload is a new compile, and the game that wanted the previous clip no longer exists
             * - which is exactly the case an author makes three of by typing three digits into a
             * parameter. Carried from the renderer rather than read off the session in main, because
             * only the renderer knows which bundle the rows being compiled came from.
             */
            attempt: string;
        };
        response: {
            url: string;
        };
    };
    [IPCEventType.studioTasksGetOverview]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: Record<string, never>;
        response: {
            overview: StudioTaskOverview;
        };
    };
    [IPCEventType.studioTasksPrebakeWeather]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            projectPath: string;
            specs: WeatherBakeSpec[];
        };
        response: Record<string, never>;
    };
    [IPCEventType.mediaConvertGetStatus]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            jobId: string;
        };
        response: {
            state: MediaConvertStateSnapshot;
        };
    };
    [IPCEventType.workspaceSelectFolder]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            path: string | null;
            /**
             * The chosen folder's repository facts, read without opening anything, when the
             * folder is a project. A caller can use this to tell whether a picked folder is a
             * team project whose server this machine has signed out of before opening it.
             */
            repository?: VcsLocalRepository;
        };
    };
    [IPCEventType.workspaceClose]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: void;
    };
    /**
     * Leave this project and go back to the home screen, rather than closing the window.
     *
     * A separate channel from {@link IPCEventType.workspaceClose} because the two are different
     * intents that happen to share their shutdown work: closing is "I am done with Studio for
     * now", returning is "I want to be somewhere else in Studio". Deciding between them from one
     * channel plus a preference is what used to make them mutually exclusive.
     */
    [IPCEventType.workspaceReturnToLauncher]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: void;
    };
    [IPCEventType.workspaceExportProjectPackage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            canceled: boolean;
            packagePath?: string;
            fileCount?: number;
            byteLength?: number;
            skippedCount?: number;
        };
    };
    /**
     * Unpack a chosen package into a chosen folder.
     *
     * Both paths are the caller's, and neither is granted here: the two pickers
     * (`projectWizardSelectPackage`, `projectWizardSelectDirectory`) are what give this window
     * access to them, and this handler only checks. A path the renderer was never given stays
     * unreadable, which is the whole point of asking for them separately.
     */
    [IPCEventType.workspaceImportProjectPackage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            packagePath: string;
            targetDir: string;
        },
        response: {
            projectPath: string;
            projectName?: string;
            fileCount?: number;
            byteLength?: number;
        };
    };
    [IPCEventType.workspaceExportConsoleLogs]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            defaultFileName: string;
            content: string;
        },
        response: {
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
        };
    };
    /**
     * Reopen this window as a recovery shell, or as an ordinary workspace again.
     *
     * A reload rather than a state change, and that is the feature rather than an implementation
     * detail: recovery mode is entered because what the renderer holds cannot be trusted, so the
     * renderer is what gets discarded. Resolves after the reload has been asked for, not after the
     * new one has booted - the caller is about to stop existing.
     *
     * `reason` is carried into the new window's props so the recovery panel can lead with whatever
     * sent the author here (usually the workspace init error, which the reload would otherwise
     * destroy).
     */
    [IPCEventType.workspaceSetRecoveryMode]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            enabled: boolean;
            reason?: string;
        },
        response: void;
    };
    /**
     * Take this window's project for this Studio, or find out which one already has it.
     *
     * Asked once more from inside the window, after `App.openProject` has already asked on its
     * behalf, and both are load-bearing: main's is what makes the claim before any window exists,
     * and this one is what a Retry on the error screen re-asks. A project this process already
     * holds answers immediately and touches no disk.
     *
     * The project is the window's own, never a path in the message.
     */
    [IPCEventType.workspaceAcquireSessionLock]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: ProjectSessionLockOutcome;
    };
    /**
     * Main telling a workspace that another NarraLeaf Studio has taken its project over.
     *
     * Sent when this Studio's own heartbeat finds somebody else's claim where its own used to be -
     * the other Studio judged this one gone (its heartbeat stood still for the whole staleness
     * window: a suspended process, a debugger stopped at a breakpoint, a disk that would not take
     * the write) and opened the project. From that moment the project is the other Studio's to
     * write, and this window has to stop at once: its in-memory documents are whole files that
     * would each be written back over whatever the other one saved.
     *
     * A message, not a request: the window stops writing on receipt, and main has nothing to wait
     * for. The project is the window's own; `holder` is the same three facts the lock screen shows.
     */
    [IPCEventType.workspaceSessionTakenOver]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: {
            holder: ProjectSessionHolder;
        };
        response: never;
    };
    /**
     * Whether this project may cause effects, asked of the only process that can answer.
     *
     * The renderer never decides this. A project's own code runs in a renderer - a puppet backend
     * is `import()`ed into it - so an answer computed there is an answer that code could have
     * influenced. Main holds the ledger and main is what refuses; what comes back here is used to
     * stop offering things, which is a courtesy rather than the boundary.
     */
    [IPCEventType.projectTrustQuery]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            trusted: boolean;
            record: ProjectTrustRecord | null;
        };
    };
    /**
     * The author vouches for a project that arrived from elsewhere.
     *
     * Answered for the Settings window only, as are the revoke and the list below. The workspace
     * is where a project's content is shown and, once trusted, where its code runs; a grant taken
     * from there would let the thing being judged answer the question. The status bar sends the
     * author to Settings instead.
     */
    [IPCEventType.projectTrustGrant]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            /** False when the project had no arrival on record, i.e. was already trusted. */
            changed: boolean;
        };
    };
    /**
     * Take a grant back, from the settings list.
     *
     * A workspace open on the project reloads, and a preview or Dev Mode session it was running
     * stops: what the author just said no to is the project's code running.
     */
    [IPCEventType.projectTrustRevoke]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            changed: boolean;
        };
    };
    /**
     * Delete a row from the settings list, decision and all.
     *
     * A project that was trusted stops being trusted, and an open workspace on it reloads as for a
     * revoke. `"covered"` is the refusal: a waiting row inside a trusted tree stays, because without
     * it the surrounding grant would cover the project.
     */
    [IPCEventType.projectTrustForget]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            result: "forgotten" | "unknown" | "covered";
        };
    };
    /** Everything the settings list shows: what was vouched for, and what is still waiting. */
    [IPCEventType.projectTrustList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: {
            trusted: ProjectTrustRecord[];
            distrusted: ProjectTrustRecord[];
        };
    };
    /**
     * A workspace asking to have the trust question put for its own project.
     *
     * No payload: the project is the window's, and the answer is not the window's either. The host
     * raises the prompt in a window of its own, writes the grant if the author agrees, reloads the
     * workspace, and answers with what the ledger now says.
     */
    [IPCEventType.projectTrustPrompt]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: {
            trusted: boolean;
        };
    };
    /**
     * Show this window's project folder in the OS file manager.
     *
     * Only ever the window's own project - the path is not a parameter - because "open a folder for
     * me" taking a renderer-supplied path is a way out of the sandbox, and every caller wants this
     * one folder anyway.
     */
    [IPCEventType.workspaceOpenProjectFolder]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: void;
    };
    /**
     * Asks the workspace to confirm closing, using its own in-app dialog rather than a native
     * message box. Driven from the main process, which owns the window's close guard.
     */
    [IPCEventType.workspaceConfirmClose]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {};
        response: RequestStatus<{ confirmed: boolean }>;
    };
    /**
     * Tells the workspace which stage of its own close is running, so it can say so on screen.
     *
     * A message rather than a request: main must not wait on the renderer to acknowledge a
     * progress note - the whole point of the note is that main is busy with something else - and a
     * workspace that never renders it still closes exactly as before.
     *
     * `stage: null` means the close was called off (the launcher failed to start, so the window
     * stays open) and the indicator should go away. The ordinary ending needs no message: the
     * window is destroyed, and the indicator with it.
     */
    [IPCEventType.workspaceCloseProgress]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: {
            stage: WorkspaceCloseStage | null;
        };
        response: never;
    };
    /**
     * Tells the workspace to write out every auto-save it still owes, and waits for it.
     *
     * The main process blocks the window close / the app quit on this reply, which is the whole
     * point: the renderer's debounced writes go out over IPC, and once the window is torn down there
     * is nothing left to carry them. `flushed: false` means the workspace could not persist
     * everything (it says which stores in its own console channel); main proceeds either way rather
     * than trapping the user in a window that will not close.
     */
    [IPCEventType.workspaceFlushPendingSaves]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {};
        /**
         * `teamManaged` says the project's documents are held by a Team server, whose saved versions
         * are its history: such a project records no checkpoints of its own, on close included.
         * Absent from a window with no workspace, which has nothing to check point anyway.
         */
        response: RequestStatus<{ flushed: boolean; teamManaged?: boolean }>;
    };
    /**
     * Carry out one agent tool call, or one of main's internal calls (`__state`, `__test`,
     * `__build`), in this workspace. See `@shared/agent/protocol`.
     *
     * The answer is always a `success: true` envelope around an `AgentCallResult`, refusals
     * included: a refusal is something the agent reads and acts on, and `success: false` is kept
     * for a workspace that could not run the call at all.
     */
    [IPCEventType.workspaceAgentCall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: AgentCallRequest;
        response: RequestStatus<AgentCallResult>;
    };
    /** Agent access as the Settings window shows it. Settings window only. */
    [IPCEventType.agentSettingsGet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: AgentSettingsSnapshot;
    };
    /** Change agent access; the endpoint starts, stops or moves at once. Settings window only. */
    [IPCEventType.agentSettingsUpdate]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: AgentSettingsPatch;
        response: AgentSettingsSnapshot;
    };
    /** Replace the bearer token; every client configured with the old one stops being let in. */
    [IPCEventType.agentSettingsRegenerateToken]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: AgentSettingsSnapshot;
    };
    /** Ask for a folder with the native picker and allow agents to import from it. */
    [IPCEventType.agentSettingsAddImportRoot]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: AgentSettingsSnapshot;
    };
    /**
     * The workspace's Agent menu: whether agent access is on, writes are allowed and the endpoint is
     * listening. Never the token or the address - see `@shared/agent/workspaceAccess`. Workspace and
     * Settings windows only.
     */
    [IPCEventType.agentQuickState]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: AgentQuickState;
    };
    /**
     * Flip agent access or write access from the Agent menu. Turning write access ON asks the author
     * in a native dialog first, because a workspace runs plugin code; turning anything off does not.
     * Answers the state as it is afterwards, unchanged when the author declined.
     */
    [IPCEventType.agentQuickToggle]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: AgentQuickTogglePatch;
        response: AgentQuickState;
    };
    /** Agent access changed (from Settings, from a menu, or the endpoint started or stopped). Sent to every workspace. */
    [IPCEventType.agentQuickStateChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: AgentQuickState;
        response: never;
    };
    /** Main writes one client configuration to the system clipboard; the configuration never crosses to the renderer. */
    [IPCEventType.agentCopyConfig]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { kind: AgentCopyConfigKind };
        response: { copied: true };
    };
    /**
     * Copy the bundled agent skill into `<picked folder>/NarraLeaf-Skills`, through a native folder
     * picker parented to the calling window. An existing non-empty folder is only written into after
     * a native confirmation.
     */
    [IPCEventType.agentExportSkill]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { canceled: true } | { canceled: false; path: string };
    };
    /** Show the folder the last skill export from this window wrote, in the system file manager. */
    [IPCEventType.agentRevealExportedSkill]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: { revealed: boolean };
    };
    /**
     * What first-run setup needs to connect an agent: the endpoint, the stdio command and where each
     * client's skill folder is. Settings and the launcher while first-run setup is open; never the token.
     */
    [IPCEventType.agentClientSetup]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>;
        response: AgentClientSetupInfo;
    };
    /**
     * Install the bundled skill for one agent application: copied into its skill folder, or written
     * as a zip through a save picker for a client that takes an upload. Same windows as above.
     */
    [IPCEventType.agentInstallSkill]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { client: AgentClientId };
        response: AgentSkillInstallResult;
    };
    /** One agent call main answered itself, for the workspace's Agent log. Fire-and-forget. */
    [IPCEventType.workspaceAgentActivity]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: AgentMainActivity;
        response: never;
    };
    /**
     * The agent tools this workspace's plugins have registered, the whole set, sent on every change.
     * Main lists them in `tools/list` and routes calls to them here; a window's tools go when it
     * closes. Read as untrusted (a workspace runs plugin code): main checks every descriptor and
     * keeps only the ones that fit `readAgentPluginToolDescriptor`.
     */
    [IPCEventType.agentReportPluginTools]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: { tools: AgentPluginToolDescriptor[] };
        response: never;
    };
    /**
     * An agent call this workspace is carrying out needs files outside the project and the allowed
     * folders. Main asks the author in a native dialog parented to this window (or grants at once
     * under full access) and answers which folders the window may now read. Refused unless
     * `callId` names a call main sent to this window and is still waiting on; the client name shown
     * in the dialog is main's record of that call. See `@shared/agent/protocol`.
     */
    [IPCEventType.agentRequestFolderAccess]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: AgentFolderAccessRequest;
        response: AgentFolderAccessAnswer;
    };
    [IPCEventType.workspaceResolveAssetUrl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {
            assetId: string;
            assetType?: string;
        };
        response: RequestStatus<{ url: string }>;
    };
    /**
     * Every asset in the project, resolved in one round trip, keyed by asset id.
     *
     * The per-asset request above answers one question at a time, and a story compile asks it about
     * a thousand times in a row - once per asset the script references, each awaited before the next
     * is sent. That is three IPC hops of latency multiplied by the size of the library, and it was
     * most of the time a Dev Mode launch took. Assets the resolver cannot answer for are left out
     * rather than reported: the caller falls back to the single-asset path for those.
     */
    [IPCEventType.workspaceResolveAllAssetUrls]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {};
        response: RequestStatus<AssetUrlDirectory>;
    };
    [IPCEventType.workspaceResolveImageAssetUrl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {
            assetId: string;
        };
        response: RequestStatus<{ url: string }>;
    };
    /**
     * The workspace telling main whether its project data is frozen right now.
     *
     * Main refuses the production build and the Preview runtime while it is - both are started in
     * main and reached by IPC, so a disabled button in the top bar does not stop them. Dev Mode is
     * allowed and runs the revision instead, which is why `revision`
     * travels with the kind.
     *
     * A message rather than a request: the renderer has nothing to do with the answer, and the
     * freeze changes on a human's timescale.
     */
    [IPCEventType.workspaceReportWriteFreeze]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            /** Null when this project's data may be written again. */
            reason: WorkspaceFreezeKind | null;
            /**
             * Which revision the workspace is showing, when `reason` is `"revision"`.
             *
             * Optional in the type and load-bearing in practice: Dev Mode compiles the revision the
             * author is looking at, so main needs the id and not only the fact of a freeze. A
             * `"revision"` freeze that arrives without one makes main REFUSE the launch rather than
             * fall back to the working tree - running the current game while the author is reading
             * version #1 is the failure this exists to prevent.
             */
            revision?: RevisionId;
        };
        response: never;
    };
    [IPCEventType.workspaceBlueprintNavigateFromPreview]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: PreviewStudioBlueprintOpenPayload;
        response: never;
    };
    [IPCEventType.workspaceBlueprintDebugEvent]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: BlueprintDebugEvent;
        response: never;
    };
    [IPCEventType.workspaceDevModeConsoleLog]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: DevModeConsoleLogPayload;
        response: never;
    };
    [IPCEventType.workspaceStoryRowHighlight]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: DevModeStoryRowHighlight;
        response: never;
    };
    [IPCEventType.workspaceStoryRowOpen]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: DevModeStoryRowOpenRequest;
        response: never;
    };
    [IPCEventType.workspacePlaytestFeedback]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: WorkspacePlaytestFeedback;
        response: never;
    };
};

export type IPCDevModeEvents = {
    [IPCEventType.devModeLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            entry: DevModeEntry;
            /**
             * Launched by an agent's `playtest_start`. The session is then held by the agent: its
             * window opens without taking the focus, takes no input from the author, hides rather than
             * closes when the author closes it, and is stopped after {@link DEV_MODE_AGENT_IDLE_MS}
             * without a play-test call. Refused (`DevModeAgentErrorCode.authorSession`) while the author
             * has a Dev Mode window of their own open. A launch without it hands the session back to
             * the author.
             */
            agent?: boolean;
            /** The agent's client as it introduced itself (`clientInfo.name`), for the window's notice. */
            agentClient?: string;
            /** Open the agent's window off screen: the author does not have Studio follow the agent. */
            agentHidden?: boolean;
        },
        response: {
            status: DevModeStatus;
        };
    };
    /**
     * Dev Mode is per-project, so stop/reload/getStatus all name the project they mean - without
     * it a workspace would drive (and report) whichever session happened to exist, which with two
     * projects open is somebody else's.
     */
    [IPCEventType.devModeStop]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            /** Stopped by an agent's `playtest_stop`: refused for a session the author started. */
            agent?: boolean;
        },
        response: {
            status: DevModeStatus;
        };
    };
    [IPCEventType.devModeReload]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            status: DevModeStatus;
        };
    };
    [IPCEventType.devModeGetStatus]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            status: DevModeStatus;
            /** The session is held by an agent; see `agent` on {@link IPCEventType.devModeLaunch}. */
            agentHeld: boolean;
        };
    };
    /**
     * The Dev Mode window → main: the author takes over the session an agent holds. The window becomes
     * theirs (input, closing, no idle limit) and the workspace pauses the agent
     * ({@link IPCEventType.devModeAgentTakenOver}).
     */
    [IPCEventType.devModeAgentTakeOver]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            takenOver: boolean;
        };
    };
    /** Main → the project's workspace: the author took Dev Mode over from the agent; pause the agent. */
    [IPCEventType.devModeAgentTakenOver]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: never;
    };
    /** The Dev Mode window → main: the author hands a session they took over back to the agent. */
    [IPCEventType.devModeAgentHandBack]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            handedBack: boolean;
        };
    };
    /** Main → the project's workspace: the author handed Dev Mode back; resume the agent. */
    [IPCEventType.devModeAgentHandedBack]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: never;
    };
    /** The workspace → main: the author resumed the agent from the status bar; stop offering the hand-back. */
    [IPCEventType.devModeAgentTakeoverEnd]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            ended: boolean;
        };
    };
    /** Show the project's Dev Mode window and bring it forward; the way to look at one an agent holds. */
    [IPCEventType.devModeReveal]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            revealed: boolean;
        };
    };
    /** Payload includes optional blueprint forward-compat fields on `DevModeBundle.ui` (M1+). */
    [IPCEventType.devModePayloadUpdate]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            bundle: DevModeBundle;
        },
        response: never;
    };
    /**
     * The stage sizes this Dev Mode window has room to offer, for `Get Window Scale Options`.
     *
     * The window belongs to Studio, so what a game asks about - the stage - is the window's content
     * minus whatever Studio draws around it. Only the renderer can measure that, so it sends it as
     * `chrome`; this side adds the frame the platform draws and the work area of the display the
     * window is on, and answers with the arithmetic a packaged game's shell answers with.
     */
    [IPCEventType.devModeWindowScaleOptions]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** The entry surface's design size: the coordinate space a scale step is a multiple of. */
            design: { width: number; height: number };
            /** Window content minus the box the stage is drawn into, in CSS pixels. */
            chrome: { width: number; height: number };
        },
        response: {
            scales: number[];
        };
    };
    /**
     * Size the stage inside this Dev Mode window, for `Set Window Scale` and `Set Window Size`.
     *
     * In pixels of stage, not of window, so the number a graph asks for is the number the author
     * sees the stage drawn at - the same thing the request means in a packaged game.
     */
    [IPCEventType.devModeWindowSetStageSize]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            width: number;
            height: number;
            chrome: { width: number; height: number };
        },
        response: void;
    };
    [IPCEventType.devModeFullscreenGet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            isFullscreen: boolean;
        };
    };
    [IPCEventType.devModeFullscreenSet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            fullscreen: boolean;
        },
        response: void;
    };
    [IPCEventType.devModeFullscreenChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            isFullscreen: boolean;
        },
        response: never;
    };
    /**
     * Whether the Dev Mode window has the author's attention, for `Is Window Focused` and for the
     * "mute when unfocused" preference.
     *
     * Asked of the main process rather than read off the page, exactly as the packaged game asks
     * its own: `document.hasFocus()` says no while Studio's own developer tools have the keyboard,
     * which is not what an author testing a blur handler means by "I have gone away".
     */
    [IPCEventType.devModeWindowFocusGet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            isFocused: boolean;
        };
    };
    /**
     * What the asking Dev Mode window's own renderer process holds in memory, for a runtime plugin
     * granted `process.memory`.
     *
     * The window's process only, and the reason is the whole design: every other process around it
     * is Studio's, so the packaged game's "every process of the app" would count Studio. Refused
     * for any other kind of window, which has no game in it to measure.
     */
    [IPCEventType.devModeProcessMemory]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            reading: import("./gameProcessMemory").GameProcessMemoryReading;
        };
    };
    [IPCEventType.devModeWindowFocusChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            isFocused: boolean;
        },
        response: never;
    };
    /**
     * Capture the Dev Mode window and write the picture, for the `Save Screenshot` node.
     *
     * The project is named rather than a path: where the file goes is this process's answer, and it
     * is the author's Dev Mode data for that project (the same per-project directory the Dev Mode
     * saves use), so testing a screenshot button leaves real files in a real folder and clearing
     * the project's player data takes them with it.
     */
    [IPCEventType.devModeScreenshotSave]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
        },
        response: BlueprintScreenshotResult;
    };
    [IPCEventType.devModeScreenshotOpenFolder]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
        },
        response: BlueprintOpenScreenshotsResult;
    };
    /**
     * Read the Dev Mode window's stage back from the compositor, for a save's picture - see
     * `@shared/utils/stageCapture`. Nothing is written: the picture goes back to the page, which
     * puts it in the save. Null when the window gave no frame, and the page then draws its own.
     */
    [IPCEventType.devModeStageCapture]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: StageCaptureRequest,
        response: { picture: string | null };
    };
    /**
     * Asks the Dev Mode renderer whether the window may close, giving its blueprints a chance to
     * intercept the close (On Window Close Requested). Driven from the main process, which owns the
     * window's close guard; `allow: false` cancels the close.
     */
    [IPCEventType.devModeWindowCloseRequested]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: {};
        response: RequestStatus<{ allow: boolean }>;
    };
    /**
     * An agent's play-test, from the workspace: capture the running game, or advance it. Main finds
     * the project's Dev Mode window and asks it ({@link IPCEventType.devModeAgentDrive}); a capture
     * the game cannot answer falls back to the window's pixels.
     */
    [IPCEventType.devModeAgentControl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: { projectPath: string; action: DevModeAgentAction };
        response: DevModeAgentResult;
    };
    /**
     * Main → the Dev Mode window: carry out one play-test action through the game's test controls.
     * A capture answers `png: ""` when the engine has no stage to photograph.
     */
    [IPCEventType.devModeAgentDrive]: {
        type: IPCMessageType.request,
        consumer: IPCType.Client,
        data: { action: DevModeAgentAction };
        response: RequestStatus<DevModeAgentResult>;
    };
    /**
     * Main → the Dev Mode window: whether an agent holds this session. While it does the page turns
     * away the author's own pointer and keys and says why; the agent's acts are synthetic events and
     * pass. Sent on every change and again once the window is ready.
     */
    [IPCEventType.devModeAgentHoldChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        /** `takenOver`: not held because the author took it over; the window offers to hand it back. */
        data: { held: boolean; client?: string; takenOver?: boolean };
        response: never;
    };
    [IPCEventType.devModeControlReload]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            revision: number;
        },
        response: never;
    };
    /**
     * Start this story now, in the Dev Mode window that is already open.
     *
     * The row play control in the story editor pressed while Dev Mode is running: the window is kept
     * and the run restarts in place. Sent immediately before the bundle it was compiled against, so
     * the window acts on the documents the author has just saved rather than on the ones it was
     * showing. `token` rises per session so a request cannot be acted on twice.
     */
    [IPCEventType.devModeControlStartStory]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            token: number;
            storyId: string;
            sceneId: string;
            startBlockId?: string;
            snapshotId?: string;
        },
        response: never;
    };
    [IPCEventType.devModeControlError]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: {
            message: string;
        },
        response: never;
    };
    [IPCEventType.devModeResolveAssetUrl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            assetId: string;
            assetType?: string;
        };
        response: {
            url: string;
        };
    };
    /** See {@link IPCEventType.workspaceResolveAllAssetUrls}; this is the Dev Mode window's door to it. */
    [IPCEventType.devModeResolveAllAssetUrls]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {};
        response: AssetUrlDirectory;
    };
    [IPCEventType.devModeResolveImageAssetUrl]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            assetId: string;
        };
        response: {
            url: string;
        };
    };
    [IPCEventType.devModeOpenBlueprintInWorkspace]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PreviewStudioBlueprintOpenPayload & {
            projectPath: string;
        };
        response: void;
    };
    [IPCEventType.devModeForwardBlueprintDebugEvent]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: DevModeBlueprintDebugEventPayload;
        response: never;
    };
    [IPCEventType.devModeForwardStoryRow]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: DevModeStoryRowPayload;
        response: never;
    };
    [IPCEventType.devModeOpenStoryRowInWorkspace]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: DevModeStoryRowOpenPayload;
        response: void;
    };
    [IPCEventType.devModePlaytestFeedback]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: DevModePlaytestFeedbackRequest;
        response: void;
    };
    [IPCEventType.devModeSaveWrite]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
            id: string;
            savedGame: unknown;
            capture?: string;
            metadata?: unknown;
            /** What produced the save. Absent leaves the record unstamped. */
            compatibility?: SaveCompatibilityStamp;
            /** Seconds of play behind the save. Absent leaves the record without a reading. */
            playtimeSeconds?: number;
        };
        response: void;
    };
    [IPCEventType.devModeSaveRead]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
            id: string;
        };
        response: {
            record: DevModeSaveRecord | null;
        };
    };
    [IPCEventType.devModeSaveListIds]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
        };
        response: {
            ids: string[];
        };
    };
    [IPCEventType.devModeSaveListHeaders]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
        };
        response: {
            headers: DevModeSaveHeader[];
        };
    };
    [IPCEventType.devModeSaveReadPreview]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
            id: string;
        };
        response: {
            capture: string | null;
        };
    };
    [IPCEventType.devModeSaveDelete]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
            id: string;
        };
        response: {
            deleted: boolean;
        };
    };
    /**
     * Clear one project's Dev Mode player data: every save slot and the persistence store behind
     * persistent variables, unlocks and read-text. The recovery path when the author's own game
     * poisons that state and crashes on launch, so it is a plain file operation that never boots the
     * game. The projectRef must be the one the game writes under, or a different store is cleared.
     */
    [IPCEventType.devModeDataReset]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: DevModeSaveProjectRef;
        };
        response: void;
    };
};

export type IPCPreviewEvents = {
    [IPCEventType.previewLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            entry: GameRuntimeLaunchEntry;
        };
        response: {
            status: PreviewStatus;
        };
    };
    [IPCEventType.previewStop]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            status: PreviewStatus;
        };
    };
    [IPCEventType.previewGetStatus]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            status: PreviewStatus;
        };
    };
    /**
     * Clear a project's Preview player data: the save slots and persistence file the preview runtime
     * keeps beside the compiled app. Refuses while a preview for the project is running - that
     * runtime is a separate process still writing to those files.
     */
    [IPCEventType.previewResetData]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: void;
    };
};

/**
 * Game processes owned by a *test* run, not by the author's Run button.
 *
 * Separate from `IPCPreviewEvents` on purpose. Preview answers one question - "is it running" - by
 * polling, which is enough for an author watching their own game; a test has to tell a window being
 * closed from a process dying, and has to see an uncaught error rather than read about one in a log
 * line. Folding that onto the preview calls would have made every preview consumer carry it.
 */
export type IPCGameTestEvents = {
    [IPCEventType.gameTestLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: GameTestLaunchRequest;
        response: GameTestLaunchResult;
    };
    [IPCEventType.gameTestStop]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            sessionId: string;
        };
        response: Record<string, never>;
    };
    [IPCEventType.gameTestSendCommand]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            sessionId: string;
            command: GameTestCommand;
        };
        /**
         * Whether the frame reached the game's control socket - not whether the game acted on it.
         * What it did is told by the events it pushes back, in order, alongside everything else.
         */
        response: { delivered: boolean };
    };
    [IPCEventType.workspaceGameTestEvent]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: GameTestEventPayload;
        // Required by `IPCConfiguration` even for a one-way push. Omitting it does not just weaken
        // this entry: `IPCEvents` stops satisfying the constraint every IPC generic is written
        // against, so every handler in main and every preload call fails to typecheck at once.
        response: never;
    };
};

export type IPCGameBuildEvents = {
    [IPCEventType.gameBuildStart]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            entry: GameRuntimeLaunchEntry;
            request: GameBuildRequest;
        };
        response: {
            state: GameBuildStateSnapshot;
        };
    };
    [IPCEventType.gameBuildCancel]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            state: GameBuildStateSnapshot;
        };
    };
    [IPCEventType.gameBuildGetStatus]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            state: GameBuildStateSnapshot;
        };
    };
    [IPCEventType.gameBuildSelectOutputDir]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            defaultPath?: string;
        };
        response: {
            path: string | null;
        };
    };
    /**
     * Produce a patch for a build of this project. Shares the build's session and
     * console: it compiles the same project into the same staging directory, so
     * the two cannot run at once and an author watching either watches the same
     * lines.
     */
    [IPCEventType.gameBuildExportPatch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            entry: GameRuntimeLaunchEntry;
            request: GamePatchExportRequest;
        };
        response: {
            state: GameBuildStateSnapshot;
        };
    };
    /**
     * The build a patch is measured against. A file dialog, not a folder one: what an
     * author has after a build is `resources/app.asar`, and a folder picker cannot
     * reach inside a package to it.
     */
    [IPCEventType.gameBuildSelectPatchBaseline]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            defaultPath?: string;
        };
        response: {
            path: string | null;
        };
    };
    /**
     * What a build folder says about itself, so the patch dialog can state which edition a patch
     * made against it installs into rather than asking the author to remember.
     *
     * Fails, with the reason, on a path that is not a build of a game: the export would fail on the
     * same path later, and hearing it while the folder is being chosen is the point.
     */
    [IPCEventType.gameBuildReadPatchBaseline]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            path: string;
        };
        response: {
            /**
             * The variant this build was compiled as, or null on a build made before builds stated
             * it. Null is not the release variant - it is "this build does not say", which is why
             * the dialog asks rather than assuming.
             */
            appTagId: string | null;
            /** The application name and version the build carries, for confirming it is the right one. */
            productName: string | null;
            version: string | null;
            /** When the build was compiled, ISO-8601. */
            builtAt: string | null;
            /**
             * Whether the build was made with a distribution key, and so can read a patch at all.
             * False for a build made before the project had one: the game ignores every patch, so
             * the dialog says so rather than letting one be exported for it unremarked.
             */
            acceptsPatches: boolean;
        };
    };
    /**
     * What this project's last run of the build pipeline came to, read off disk.
     *
     * Answers null for a project that has never been built, and for one whose record cannot be
     * read - a report has nothing useful to say about either, and neither is an error.
     */
    [IPCEventType.gameBuildReadLastRun]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            run: LastGameBuildRun | null;
        };
    };
    /**
     * Show the last run's output folder in the desktop's file manager.
     *
     * The caller names the project, never a folder: the path opened is the one the pipeline
     * recorded for itself. `revealed` is false where there is no run or it wrote nowhere.
     */
    [IPCEventType.gameBuildRevealOutput]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        };
        response: {
            revealed: boolean;
        };
    };
    /** Where to write a patch. Answers null when the author closes the dialog. */
    [IPCEventType.gameBuildSelectPatchFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            defaultPath?: string;
        };
        response: {
            path: string | null;
        };
    };
    [IPCEventType.gameBuildPreflight]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            request: GameBuildRequest;
        };
        response: {
            findings: BuildPreflightFinding[];
        };
    };
};

/**
 * The machine's code-signing credential vault.
 *
 * Passwords travel one way only. `import` carries the plain secrets the author
 * just typed up to the main process, which seals them immediately; no response
 * here ever carries a secret back, and there is deliberately no "read the
 * password" event. Unsealing happens in the main process alone, when a build
 * actually needs the material.
 */
export type IPCSigningEvents = {
    [IPCEventType.signingList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: {
            /** Redacted: metadata only, never a password. */
            credentials: SigningCredential[];
        };
    };
    /**
     * Import a credential: the material files are copied into the vault and the
     * secrets in the payload are sealed. The payload holds plain passwords - do
     * not log it, do not keep it, do not send it anywhere else.
     */
    [IPCEventType.signingImport]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            input: SigningCredentialImport;
        },
        response: {
            credential: SigningCredential;
        };
    };
    [IPCEventType.signingRemove]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            id: string;
        },
        response: {
            /** False when the id was already gone. */
            removed: boolean;
        };
    };
    /**
     * Mint a distribution key for a project that has none, or replace the one it
     * has. Minting happens here rather than in the renderer because the value is
     * produced by the protection component, which only the host process loads.
     *
     * The result is written straight into the project manifest by the caller and
     * is never shown: what the author sees is the date it was last replaced.
     */
    [IPCEventType.distributionCreateKey]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: {
            key: string;
        };
    };
    /**
     * Read the credential's certificate for display: subject, issuer, validity,
     * thumbprint. Never key material.
     */
    [IPCEventType.signingInspect]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            id: string;
        },
        response: SigningInspectResult;
    };
    /**
     * The signing keys inside a keystore the author has picked but not imported
     * yet, so the import form can offer them instead of asking for an alias
     * typed from memory. Same one-way traffic as `import`: the password goes up
     * and only the names come back.
     */
    [IPCEventType.signingKeystoreAliases]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** Absolute path the author picked; nothing is copied or kept. */
            file: string;
            /** Plain text - do not log it or keep it after the call. */
            storePassword: string;
        },
        response: {
            aliases: string[];
        };
    };
    /**
     * The code-signing identities in this Mac's keychains, so the import form can
     * offer them rather than asking for a certificate name typed from memory.
     * Empty on every other host, and on a Mac that holds none.
     */
    [IPCEventType.signingMacIdentities]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: Record<string, never>,
        response: {
            identities: MacSigningIdentity[];
        };
    };
    /**
     * Create a NarraLeaf Player publisher key: ask where to save the backup, write the new private
     * key there, then import that file into the vault. The key itself never crosses IPC; the
     * redacted credential comes back, or `null` when the author cancelled the save picker.
     */
    [IPCEventType.signingGeneratePlayerKey]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            label: string;
        },
        response: {
            credential: SigningCredential | null;
        };
    };
};

/**
 * Plugin build-config secrets, sealed in the same machine vault the signing
 * passwords live in.
 *
 * Two events, and there is deliberately no third. The value goes up once, when
 * the author types it, and what comes back is a handle - the project file stores
 * that. Nothing here reads a secret back: unsealing happens in the main process
 * alone, when a build needs the value, and a "read it" event would be the whole
 * point of the vault undone.
 */
export type IPCPluginBuildSecretEvents = {
    /**
     * Seal a value and answer the handle to store. The payload is plaintext - do
     * not log it, do not keep it, do not send it anywhere else.
     */
    [IPCEventType.pluginBuildSecretSet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** Plain text, one way only. */
            value: string;
            /**
             * The handle to fill in, when the project already refers to one and
             * the author is supplying the value on this machine. Omit to mint one.
             */
            handle?: string;
        },
        response: {
            /** What the project stores in place of the value. */
            handle: string;
            /** False when the OS keyring refused; the handle exists, the value was not stored. */
            available: boolean;
        };
    };
    /**
     * Whether the secret behind a handle is on this machine and can be unsealed.
     * False is the ordinary answer for a project a collaborator configured, and
     * means "set, not available here" rather than "empty".
     */
    [IPCEventType.pluginBuildSecretAvailable]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            handle: string;
        },
        response: {
            available: boolean;
        };
    };
};

export type IPCBlueprintPersistenceEvents = {
    [IPCEventType.blueprintPersistenceGetAll]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: BlueprintPersistenceProjectRef;
        },
        response: {
            values: Record<string, unknown>;
        };
    };
    [IPCEventType.blueprintPersistenceGetValue]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: BlueprintPersistenceProjectRef;
            key: string;
        },
        response: {
            value: unknown;
        };
    };
    [IPCEventType.blueprintPersistenceSetValue]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: BlueprintPersistenceProjectRef;
            key: string;
            value: unknown;
        },
        response: void;
    };
    [IPCEventType.blueprintPersistenceRemoveValue]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectRef: BlueprintPersistenceProjectRef;
            key: string;
        },
        response: void;
    };
    /**
     * One Fetch node request, issued from the main process on the Dev Mode preview's behalf.
     *
     * The renderer sends the request and never the decision: the handler reads the project's own
     * Allow HTTP setting off disk and refuses when it is off. Trusting a flag the renderer passed
     * would make this channel a way around the setting rather than a way to honour it.
     *
     * The project path, not a window handle, is what identifies whose setting applies - the same
     * shape `devModeNetworkPolicy` already uses.
     */
    [IPCEventType.blueprintNetworkFetch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            request: BlueprintNetworkFetchRequest;
        },
        response: {
            result: BlueprintNetworkFetchResult;
        };
    };
    /**
     * One Move Mouse node request, performed by the main process on the Dev Mode window's behalf.
     *
     * Here rather than in the renderer because the renderer cannot do it: positioning the system
     * cursor is a platform call, and the conversion from a point in the page to a point on the
     * desktop needs the window's own bounds and the display's scale factor. The renderer sends the
     * point in the page and nothing else.
     *
     * Always a success envelope, like the Fetch channel above: a host that cannot move the cursor
     * is a result the node branches on, not a Studio malfunction to raise a toast about.
     */
    [IPCEventType.blueprintPointerMove]: {
        type: IPCMessageType.request;
        consumer: IPCType.Host;
        data: {
            request: BlueprintPointerMoveRequest;
        };
        response: {
            result: BlueprintPointerMoveResult;
        };
    };
    /**
     * One Open Link node request, decided and performed by the main process on the Dev Mode
     * preview's behalf.
     *
     * The renderer sends the address and never the permission: the handler decides on the
     * address's scheme, exactly as the shipped game's main process does, which is what makes Dev
     * Mode behave like the shipped game rather than like a window with Studio's privileges behind
     * it.
     *
     * No `projectPath`, unlike the Fetch channel above. Whose request this is comes from the
     * window, which is where project trust is read; the field this used to carry was named by the
     * caller and read by nobody, and a payload field nothing consults is an invitation to guard the
     * wrong thing.
     */
    [IPCEventType.blueprintExternalLinkOpen]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            request: BlueprintOpenExternalRequest;
        },
        response: {
            result: BlueprintOpenExternalResult;
        };
    };
    /**
     * One runtime plugin's request to open an address, decided by the main process against that
     * plugin's own declared patterns.
     *
     * A channel of its own rather than a flag on the one above, because the two consult different
     * declarations and neither must be able to reach the other's. This one never looks at the
     * project's variant list, and the Open Link node never looks at a plugin's manifest.
     *
     * `pluginId` selects whose declaration applies; the handler reads it from the installed
     * plugin's manifest rather than taking any patterns from the renderer, which is what keeps this
     * a way to honour the declaration instead of a way around it.
     */
    [IPCEventType.blueprintExternalLinkOpenForPlugin]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
            request: BlueprintOpenExternalRequest;
        },
        response: {
            result: BlueprintOpenExternalResult;
        };
    };
    /**
     * The Export Progress node's request, in a Dev Mode preview.
     *
     * Dev Mode has to behave like the packaged game, so the write is made where the packaged game
     * makes it - in the process that owns the filesystem - and the file it writes is the very same
     * one, named by the key the build would carry. The renderer sends what the playthrough holds
     * and never which file: the handler derives the key from the project's own identity, exactly as
     * the pack compiler does, so a preview cannot be talked into writing another title's document.
     *
     * The project path, not a window handle, identifies whose progress this is - the same shape the
     * external-link channels above use.
     */
    [IPCEventType.blueprintProgressWrite]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
            request: GameProgressExportRequest;
        },
        response: {
            result: GameProgressExportResult;
        };
    };
    /** The Import Progress node's request, read by the same process and keyed the same way. */
    [IPCEventType.blueprintProgressRead]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            projectPath: string;
        },
        response: {
            result: GameProgressImportResult;
        };
    };
};

/**
 * The one question a server's certificate raises, asked in a window of its own.
 *
 * No project path: an authority is trusted for the account, not for a project, and the
 * window is raised from Settings as readily as from a workspace. The response says what
 * the machine now believes rather than which button was pressed - the install can be
 * refused by the operating system after the author has agreed.
 *
 * `props` says which authority the asking window means, and the main process uses it for that
 * alone: the window is raised on the main process's own record of what that window's last
 * `vcs.probeServer` found, and is not raised at all where that probe found no such authority.
 */
export type IPCServerTrustEvents = {
    [IPCEventType.serverTrustPrompt]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            props: WindowProps[WindowAppType.ServerTrustPrompt];
        },
        response: { trusted: boolean };
    };
};

export type IPCPluginPermissionEvents = {
    [IPCEventType.pluginPermissionPromptLaunch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            props: WindowProps[WindowAppType.PluginPermissionPrompt];
        },
        response: PluginPermissionPromptResult;
    };
    [IPCEventType.pluginPermissionGrant]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginPermissionGrantPayload,
        response: PluginPermissionGrantResult;
    };
};

export type IPCPluginManagerEvents = {
    [IPCEventType.pluginList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            plugins: PluginListItem[];
        };
    };
    [IPCEventType.pluginInstallLocal]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: PluginInstallResult;
    };
    [IPCEventType.pluginSetEnabled]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
            enabled: boolean;
        },
        response: PluginListItem;
    };
    [IPCEventType.pluginApprove]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
        },
        response: PluginApproveResult;
    };
    [IPCEventType.pluginUninstall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
        },
        response: void;
    };
    [IPCEventType.pluginRevoke]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
        },
        response: PluginListItem;
    };
    [IPCEventType.pluginWorkspaceList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            plugins: WorkspacePluginDescriptor[];
        };
    };
    [IPCEventType.pluginRuntimeList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            plugins: RuntimePluginDescriptor[];
            /**
             * Enabled runtime plugins this project does not run, and why. A Dev
             * Mode session is told so it can say it: the same selection decides
             * what a build carries, and a plugin dropped without a word is an
             * author watching a node do nothing.
             */
            excluded: RuntimePluginExclusion[];
        };
    };
    [IPCEventType.pluginReportLoadError]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
            error: string | null;
        },
        response: PluginListItem;
    };
    // Aggregated Studio language-pack contributions from every enabled plugin.
    // Any window may request these to populate the locale registry + picker.
    [IPCEventType.pluginLocaleList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: {
            contributions: LocaleContribution[];
        };
    };
    // Host -> renderer push: fired for every window when the enabled plugin set
    // changes, so each window re-fetches locale contributions and re-localizes.
    [IPCEventType.pluginLocalesChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: {
            version: number;
        },
        response: never;
    };
    // Host -> workspace page: input the page cannot see, because it landed inside a frame.
    [IPCEventType.pluginFrameInput]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: FrameInputNotice;
        response: never;
    };
    // Store: fetch the registry index (configured URL, else the official default).
    [IPCEventType.pluginRegistryFetch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: PluginRegistryFetchResult;
    };
    /**
     * Store: the plugin's thumbnail, as a `data:` URL, or null when it has none.
     *
     * The renderer sends an id, never a URL, and never fetches the image itself:
     * renderers do not talk to the network, so main resolves the address from
     * the index it trusts, checks the bytes, and caches them by version.
     */
    [IPCEventType.pluginRegistryIcon]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
        },
        response: { icon: string | null };
    };
    // Store: download + extract + install a registry plugin by id. The download
    // URL is taken from the freshly fetched index, never from the renderer. Lands
    // in `needsAuthorization`, exactly like a local-folder install.
    [IPCEventType.pluginInstallFromRegistry]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pluginId: string;
        },
        response: PluginInstallResult;
    };
    /**
     * Build a named puppet runtime out of an SDK archive the author supplied, into their project.
     *
     * In the host because it needs a bundler; see `managers/puppet/live2dRuntimeBuild.ts` for why the
     * adapter cannot simply be shipped. The renderer names the *runtime*, never the destination — the
     * host derives that from the project path, which it authorizes against the window's own file-system
     * grant, so a renderer cannot aim a megabyte of generated code anywhere it likes.
     */
    [IPCEventType.puppetRuntimeInstallSdk]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            /** A `KnownPuppetRuntimeId`; validated against the registry rather than trusted. */
            runtimeId: string;
            projectPath: string;
            /** The archive the author picked in a file dialog. Read, never written. */
            archivePath: string;
        },
        response: PuppetRuntimeInstallResult;
    };
};

export type IPCUITemplateEvents = {
    // Store: fetch the UI template registry index (configured URL, else the default).
    [IPCEventType.uiTemplateRegistryFetch]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: UITemplateFetchResult;
    };
    // Store: fetch one template's document pair + declared resources from the raw
    // blob directory the index came from. The paths come from the freshly fetched
    // index, never from the renderer. The renderer migrates and applies the result.
    [IPCEventType.uiTemplateFetchBundle]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            templateId: string;
        },
        response: UITemplateBundle;
    };
    // Store: fetch just the `UIDocument` of several templates, to draw their cards.
    // One call for the whole grid, so the index is fetched once rather than per card.
    [IPCEventType.uiTemplateFetchPreviews]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            templateIds: string[];
        },
        response: UITemplatePreview[];
    };
    // Store: fetch the poster image of each named theme, for the browse level.
    [IPCEventType.uiTemplateFetchThemePreviews]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            themeIds: string[];
        },
        response: UIThemePreview[];
    };

    // Bundled project templates: what this build ships, read from resources/.
    [IPCEventType.projectTemplateList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: ProjectTemplateDescriptor[];
    };
    // Copy one bundled template's content over a project the wizard just wrote.
    [IPCEventType.projectTemplateScaffold]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            templateId: string;
            projectPath: string;
            /**
             * The language the author said the story is written in.
             *
             * A template that writes its content in that language hands over that copy instead of
             * the base one, so what opens is a project authored in it rather than a translated one.
             */
            locale?: string;
            /**
             * Ids of the template's parts the author unticked (`@shared/project/templateParts`).
             * What they require goes with them; `leftOut` in the answer is the closed set.
             */
            leaveOut?: string[];
        },
        // `locales` are the language codes the scaffolded project ends up with a translation file
        // for; the creator registers them, because the registry lives in the `.nlproj` it is about
        // to write and a template never carries one. `dependencies` are the plugin ids the template
        // declares its content is built on, recorded into the same file for the same reason.
        // `contentLocale` is the language the content itself turned out to be written in, when a
        // variant was used.
        response: {
            filesCopied: number;
            locales: string[];
            dependencies: string[];
            contentLocale?: string;
            leftOut: string[];
        };
    };
    // Read one bundled template's interface documents, to bring a page out of it into an open
    // project. Read-only and the same for every author, like the list.
    [IPCEventType.projectTemplateReadInterface]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            templateId: string;
            /** Picks the template's own copy of its content written in that language, if it has one. */
            locale?: string;
        },
        response: ProjectTemplateInterfaceContent;
    };
    // Read some of a bundled template's own asset files, by id.
    [IPCEventType.projectTemplateReadAssets]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            templateId: string;
            locale?: string;
            assetIds: string[];
        },
        response: ProjectTemplateAssetContent[];
    };
};

export type IPCAssetEvents = {
    /**
     * Fetch the bytes behind a remote asset's URL, in main.
     *
     * The renderer supplies the address here, unlike the store events above — it is the one the
     * author typed into the import dialog, not one read out of untrusted data. What the boundary
     * buys is that the *request* is main's: the scheme allowlist, the size ceiling, the timeout and
     * the author's download rewrites all apply, and the renderer receives bytes instead of putting
     * a remote URL into the DOM.
     *
     * `validators` makes the request conditional, so refreshing an unchanged asset transfers
     * nothing and answers `not-modified`.
     */
    [IPCEventType.assetFetchRemote]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            url: string;
            validators?: RemoteAssetValidators;
        },
        response: RemoteAssetFetchResult;
    };
    /**
     * Copy library files out to a folder the author picks.
     *
     * The dialog and the copying both happen here rather than in the renderer, because a folder
     * chosen through `fsSelectDirectory` is granted *read* access only - a renderer-side copy into
     * it would be refused by the very policy that makes the picker safe. The renderer says which
     * files and what to call them; main decides whether it is allowed to read each source (the
     * window's existing grants, i.e. the project) and where under the chosen folder it may land.
     */
    [IPCEventType.assetExportToFolder]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            entries: AssetExportEntry[];
        },
        response: AssetExportResult;
    };
    /**
     * Copy one library file out under a name the author types in a save dialog.
     *
     * The single-file half of {@link IPCEventType.assetExportToFolder}: the file is named where
     * it is saved rather than dropped into a folder under the name the library holds. Main checks
     * the source against the window's grants and writes the copy itself, for the same reason the
     * folder export does - a path chosen through a picker never becomes a renderer write grant.
     */
    [IPCEventType.assetExportToFile]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            entry: AssetExportFileEntry;
        },
        response: AssetExportFileResult;
    };
    /**
     * Offer the files behind a copy to whichever window pastes it, and take back the token that
     * stands for them.
     *
     * Main checks the whole manifest against the calling window's own read access before minting
     * anything, so nothing becomes reachable that the copying project could not already read. The
     * token goes on the clipboard; the paths stay here.
     */
    [IPCEventType.assetTransferOffer]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            entries: AssetTransferEntry[];
        },
        response: AssetTransferOfferResult;
    };
    /**
     * Trade a token from a paste for read access to the files it stands for.
     *
     * A token this process did not mint - the offering window has closed, or the copy came from
     * another running Studio - answers `available: false`, which is an ordinary outcome and not a
     * failure. See `@shared/types/assetTransfer`.
     */
    [IPCEventType.assetTransferRedeem]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            token: string;
        },
        response: AssetTransferRedeemResult;
    };
    /**
     * Put an editor selection on the platform clipboard under Studio's own private format.
     *
     * `stored: false` answers a payload main declined to write - an unknown kind, or one over the
     * size ceiling. The copy still holds its in-window clipboard, so the gesture is not lost; only
     * its reach into other windows is. See `@shared/types/studioClipboard`.
     */
    [IPCEventType.clipboardWriteEditorSelection]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            kind: StudioClipboardKind;
            payload: string;
            operation?: "begin";
            publicationId?: number;
        },
        response: { stored: boolean; publicationId?: number };
    };
    /**
     * Read back whatever an editor selection format currently holds.
     *
     * `payload: null` is the ordinary answer whenever the clipboard holds something else - text from
     * another application, or nothing at all - and callers read it as "no editor selection here"
     * rather than as a failure.
     */
    [IPCEventType.clipboardReadEditorSelection]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            kind: StudioClipboardKind;
        },
        response: { payload: string | null };
    };
    /**
     * The clipboard's plain text, for an editor that accepts a text format on paste (the blueprint
     * canvas reads the blueprint text format). `text: null` when there is none, or when it is larger
     * than an editor selection may be.
     */
    [IPCEventType.clipboardReadPlainText]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {},
        response: { text: string | null };
    };
    /**
     * Plain text onto the clipboard, for an editor that copies a text format (the blueprint canvas's
     * Copy as Text). `stored: false` when main declined it: not a workspace window, empty, or larger
     * than an editor selection may be.
     */
    [IPCEventType.clipboardWritePlainText]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            text: string;
        },
        response: { stored: boolean };
    };
    /**
     * A PNG image onto the clipboard, for the blueprint canvas's Copy as Image. Base64 rather than raw
     * bytes because the IPC bridge is JSON-shaped. `stored: false` when main declined it: not a
     * workspace window, malformed or empty PNG, or larger than an editor selection may be.
     */
    [IPCEventType.clipboardWriteImage]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: {
            pngBase64: string;
        },
        response: { stored: boolean };
    };
};

export type IPCPrivilegedEvents = {
    [IPCEventType.privilegedFsCall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PrivilegedFileSystemCallPayload,
        response: PrivilegedFileSystemCallResult;
    };
    [IPCEventType.privilegedPermissionRequest]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PrivilegedPermissionRequestPayload,
        response: PluginPermissionPromptResult;
    };
    [IPCEventType.privilegedPermissionRevokePlugin]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PrivilegedPermissionRevokePluginPayload,
        response: void;
    };
    [IPCEventType.privilegedBashExecute]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PrivilegedBashExecutePayload,
        response: PrivilegedBashExecuteResult;
    };
};

/**
 * What a plugin may ask main to do beyond reading and writing files: send a request to an address
 * the author allowed, keep a secret the plugin never sees, call Studio's agent tools, and keep JSON
 * documents of its own outside the project.
 *
 * Every one carries the plugin's own actor and is checked against that plugin's grants, so a
 * window running several plugins tells them apart. See `@shared/types/pluginCapabilities`.
 */
export type IPCPluginAgentEvents = {
    /**
     * Send one request. Answers once the server has answered the head of it; the body follows as
     * {@link IPCEventType.pluginAgentNetworkFrame} messages to the same window.
     */
    [IPCEventType.pluginAgentNetworkRequest]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginNetworkRequestPayload,
        response: PluginNetworkResponse;
    };
    [IPCEventType.pluginAgentNetworkCancel]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginNetworkCancelPayload,
        response: void;
    };
    [IPCEventType.pluginAgentNetworkFrame]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: PluginNetworkFrame;
        response: never;
    };
    [IPCEventType.pluginAgentSecretList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginSecretListPayload,
        response: { secrets: PluginSecretSummary[] };
    };
    /** The author types the value in Studio's own window; it never crosses to the plugin. */
    [IPCEventType.pluginAgentSecretSet]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginSecretSetPayload,
        response: PluginSecretSetResult;
    };
    [IPCEventType.pluginAgentSecretForget]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginSecretForgetPayload,
        response: { forgotten: boolean };
    };
    [IPCEventType.pluginAgentToolsList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginAgentToolsListPayload,
        response: { tools: PluginAgentToolSummary[] };
    };
    /**
     * Call one tool. A tool that changes the project is put to the author first, so this may wait
     * for a person; a refusal is a result the caller reads, never a transport failure. The author
     * is asked in Studio's own agent access window, whichever plugin the call is from, and the
     * answer is that window's close result: there is no channel that carries one.
     */
    [IPCEventType.pluginAgentToolsCall]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginAgentToolCallPayload,
        response: PluginAgentToolCallResult;
    };
    /**
     * Main tells the page that one of a plugin's calls is waiting for the author. A notice and
     * nothing more: it names the plugin and the tool, and nothing in it can be sent back.
     */
    [IPCEventType.pluginAgentToolsAwaiting]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: PluginAgentApprovalNotice;
        response: never;
    };
    [IPCEventType.pluginAgentToolsState]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginAgentToolsStatePayload,
        response: PluginAgentToolsState;
    };
    [IPCEventType.pluginAgentToolsFullAccess]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginAgentToolsFullAccessPayload,
        response: PluginAgentToolsState;
    };
    [IPCEventType.pluginAgentToolsCancel]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginAgentToolsCancelPayload,
        response: { cancelled: number };
    };
    /**
     * The plugin's own documents on this machine, under the project the window has open. Never
     * inside the project tree: that is version controlled. See `PluginStorageRef`.
     */
    [IPCEventType.pluginStorageRead]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginStorageReadPayload,
        response: PluginStorageReadResult;
    };
    [IPCEventType.pluginStorageWrite]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginStorageWritePayload,
        response: PluginStorageWriteResult;
    };
    [IPCEventType.pluginStorageRemove]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginStorageRemovePayload,
        response: PluginStorageRemoveResult;
    };
    [IPCEventType.pluginStorageList]: {
        type: IPCMessageType.request,
        consumer: IPCType.Host,
        data: PluginStorageListPayload,
        response: PluginStorageListResult;
    };
};

export type IPCMenuEvents = {
    [IPCEventType.menuAction]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { action: MenuActionId },
        response: never;
    };
    /**
     * The renderer pushing its current, focus-filtered menu model up so the native menu bar can
     * mirror it. Sent on every registry/focus change; the main process rebuilds the menu when
     * the sending window is the focused one.
     */
    [IPCEventType.workspaceMenuSync]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: { model: NativeMenuModel },
        response: never;
    };
    [IPCEventType.workspaceReportLoadResult]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: { ok: boolean },
        response: never;
    };
    /**
     * A workspace opened by `--build` reporting on the build it was opened to run.
     *
     * One event for the whole run rather than one per kind of news: the log lines and the outcome
     * are one ordered stream that ends up in one report, and a second event would be a second thing
     * to keep in step. A message rather than a request, because the main process is listening to a
     * build rather than asking a question - a build takes minutes, and no reply timeout is the right
     * one for that.
     */
    [IPCEventType.workspaceCommandLineRun]: {
        type: IPCMessageType.message,
        consumer: IPCType.Host,
        data: CommandLineRunEvent,
        response: never;
    };
    /**
     * Main asking one workspace window to reveal a surface, on behalf of the Settings window.
     * Addressed to a single window: broadcasting would pop the same tab open in every workspace.
     */
    [IPCEventType.workspaceOpenView]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { view: WorkspaceViewRequest },
        response: never;
    };
    /**
     * Main telling the already-open Settings window which setting to reveal. Sent instead of
     * launching a second window when one is open, so "open settings at X" is idempotent.
     */
    [IPCEventType.settingsHighlight]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { highlight: string },
        response: never;
    };
    /**
     * Main pushing the updater's state to every open window.
     *
     * Broadcast rather than addressed: the Settings panel draws the detail, the launcher shows a
     * line beside the version number, and a workspace raises a notification - three surfaces that
     * must not disagree about whether an update is downloading.
     */
    [IPCEventType.appUpdateStateChanged]: {
        type: IPCMessageType.message,
        consumer: IPCType.Client,
        data: { state: UpdateState },
        response: never;
    };
};

