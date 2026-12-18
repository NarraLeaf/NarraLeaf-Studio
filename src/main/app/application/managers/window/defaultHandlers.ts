import { IPCEventType } from "@shared/types/ipcEvents";
import { IPCHandler } from "./handlers/IPCHandler";
import { ProjectListScriptEditorsHandler, ProjectOpenScriptHandler } from "./handlers/projectScriptAction";
import { AppGlobalStateGetAllHandler, AppGlobalStateGetHandler, AppGlobalStateSetHandler, AppAddRecentProjectHandler, AppRemoveRecentProjectHandler, AppRevealRecentProjectHandler, AppTrashRecentProjectHandler, AppCheckRecentProjectsHandler, AppRecentProjectIconsHandler, AppClaimExperimentalNoticeHandler, AppInfoHandler, AppOpenExternalHandler, AppPickBackgroundImageHandler, AppPlatformInfoHandler, AppReadBackgroundImageHandler, AppReportRendererErrorHandler, AppTerminateHandler, AppWindowControlHandler, AppDetachedWindowControlHandler, AppWindowCloseHandler, AppWindowCloseWithHandler, AppWindowEditCommandHandler, AppWindowGetControlHandler, AppWindowGetFullscreenHandler, AppTakeDeepLinkHandler, AppWindowReadyHandler, AppWindowControlAbilityHandler, AppPropsHandler, AppSystemPathHandler, AppExportDiagnosticsHandler, AppExportLogArchiveHandler, AppOpenLogsFolderHandler, AppOpenThirdPartyNoticesHandler, AppOpenPrivacyNoticeHandler, AppOpenLicensingNoticeHandler, AppProbeDownloadSourceHandler, AppCacheInventoryHandler, AppCacheClearHandler, AppGlobalStateDeleteHandler, AppExportSettingsHandler, AppImportSettingsHandler, AppExportLibraryItemsHandler, AppImportLibraryItemsHandler } from "./handlers/appAction";
import { AppCountWorkspaceWindowsHandler, AppRequestWorkspaceViewHandler, AppSettingsWindowLaunchHandler } from "./handlers/settingAction";
import {
    SpellcheckCheckHandler,
    SpellcheckClearHandler,
    SpellcheckConfigureHandler,
    SpellcheckDownloadHandler,
    SpellcheckListAvailableHandler,
    SpellcheckListInstalledHandler,
    SpellcheckRemoveHandler,
    SpellcheckStatusHandler,
    SpellcheckSuggestHandler,
} from "./handlers/spellcheckAction";
import { AppUpdateCancelHandler, AppUpdateCheckHandler, AppUpdateDownloadHandler, AppUpdateGetStateHandler, AppUpdateInstallHandler } from "./handlers/updateAction";
import {
    FsStatHandler, FsListHandler, FsDetailsHandler, FsDirectorySizeHandler, FsRequestReadHandler, FsRequestReadDirHandler, FsRequestWriteHandler,
    FsCreateDirHandler, FsEnsureRegularFileHandler, FsWriteFileNoFollowHandler, FsDeleteFileHandler, FsDeleteDirHandler, FsRenameHandler,
    FsCopyFileHandler, FsCopyDirHandler, FsMoveFileHandler, FsMoveDirHandler,
    FsFileExistsHandler, FsDirExistsHandler, FsIsFileHandler, FsIsDirHandler,
    FsSelectFileHandler, FsSelectDirectoryHandler, FsGrantFileAccessHandler, FsHashHandler,
} from "./handlers/fsAction";
import {
    VcsGetAvailabilityHandler, VcsIsRepositoryHandler, VcsGetInfoHandler, VcsGetHistoryHandler, VcsReadBlobHandler,
    VcsReadWorkingFileHandler,
    VcsReadRevisionDocumentsHandler, VcsGetChangedPathsHandler, VcsGetThreeWayHandler, VcsGetMergeBaseHandler,
    VcsDiffRevisionsHandler, VcsDiffWorkingTreeHandler,
    VcsInitRepositoryHandler,
    VcsGetStatusHandler, VcsCommitHandler, VcsCheckpointHandler, VcsRestoreRevisionHandler,
    VcsGetRemoteHandler, VcsSetRemoteHandler, VcsGetSyncStateHandler, VcsPushHandler, VcsSyncHandler, VcsCloneHandler,
    VcsGetServerSessionHandler, VcsSignInHandler, VcsSignOutHandler, VcsTrustAuthorityHandler,
    VcsProbeServerHandler, VcsListServersHandler, VcsAddServerHandler, VcsRefreshServerHandler, VcsForgetServerHandler,
    VcsSignInWithPasswordHandler, VcsSignInWithBrowserHandler, VcsCompleteBrowserSignInHandler,
    VcsStartDeviceSignInHandler,
    VcsFinishDeviceSignInHandler,
    VcsCancelDeviceSignInHandler, VcsPublishProjectHandler,
    VcsListLocalRepositoriesHandler,
    VcsDetachRecentProjectHandler,
    VcsGetMergeStateHandler, VcsGetMergeDocumentHandler, VcsResolveConflictsHandler, VcsCompleteMergeHandler, VcsUnresolveConflictsHandler,
    VcsRestartConflictsHandler, VcsAbortMergeHandler,
} from "./handlers/vcsAction";
import { VcsUseServerSessionHandler } from "./handlers/vcsServerSessionAction";
import {
    TeamAvatarHandler,
    TeamStudioConfigHandler,
    TeamUploadAttachmentHandler,
    TeamUploadBuildHandler,
    TeamCallHandler,
    TeamConnectionsHandler,
    TeamOpenHandler,
    TeamSubscribeHandler,
    TeamTransferHandler,
    TeamUnsubscribeHandler,
} from "./handlers/teamAction";
import { ProjectWizardLaunchHandler, ProjectWizardSelectDirectoryHandler, ProjectWizardGetDefaultDirectoryHandler, ProjectWizardListAppIdsHandler } from "./handlers/projectWizardAction";
import { ProjectWizardCreatedHandler } from "./handlers/projectWizardCreatedAction";
import {
    ProjectWizardSelectPackageHandler,
    WorkspaceExportProjectPackageHandler,
    WorkspaceImportProjectPackageHandler,
} from "./handlers/projectPackageAction";
import { PsdBakeHandler, PsdOpenHandler, PsdReadHandler } from "./handlers/psdImport";
import {
    MediaConvertCancelHandler,
    MediaConvertGetStatusHandler,
    MediaConvertStartHandler,
    MediaProbeHandler,
} from "./handlers/mediaAction";
import { FontCoverageProbeHandler } from "./handlers/fontAction";
import { ManuscriptPrintPdfHandler, ManuscriptReadOfficeHandler, ManuscriptWriteDocxHandler } from "./handlers/manuscriptAction";
import { StudioTasksGetOverviewHandler, StudioTasksPrebakeWeatherHandler } from "./handlers/studioTaskAction";
import {
    ProjectTrustQueryHandler,
    ProjectTrustGrantHandler,
    ProjectTrustRevokeHandler,
    ProjectTrustListHandler,
    ProjectTrustForgetHandler,
    ProjectTrustPromptHandler,
} from "./handlers/projectTrustAction";
import { WorkspaceLaunchHandler, WorkspaceOpenRecentHandler, WorkspaceIsProjectOpenHandler, WorkspaceSelectFolderHandler, WorkspaceCloseHandler, WorkspaceReturnToLauncherHandler, WorkspaceExportConsoleLogsHandler, WorkspaceMenuSyncHandler, WorkspaceReportLoadResultHandler, WorkspaceCommandLineRunHandler, WorkspaceSetRecoveryModeHandler, WorkspaceAcquireSessionLockHandler, WorkspaceOpenProjectFolderHandler } from "./handlers/workspaceAction";
import { WorkspaceReportWriteFreezeHandler } from "./handlers/workspaceFreezeAction";
import {
    DevModeFullscreenGetHandler,
    DevModeFullscreenSetHandler,
    DevModeWindowFocusGetHandler,
    DevModeProcessMemoryHandler,
    DevModeScreenshotSaveHandler,
    DevModeStageCaptureHandler,
    DevModeAgentControlHandler,
    DevModeRevealHandler,
    DevModeAgentTakeOverHandler,
    DevModeAgentHandBackHandler,
    DevModeAgentTakeoverEndHandler,
    DevModeScreenshotOpenFolderHandler,
    DevModeWindowScaleOptionsHandler,
    DevModeWindowSetStageSizeHandler,
    DevModeGetStatusHandler,
    DevModeLaunchHandler,
    DevModeOpenBlueprintInWorkspaceHandler,
    DevModeReloadHandler,
    DevModeStopHandler,
    DevModeResolveAssetUrlHandler,
    DevModeResolveAllAssetUrlsHandler,
    DevModeResolveWeatherClipHandler,
    DevModeResolveImageAssetUrlHandler,
    DevModeForwardBlueprintDebugEventHandler,
    DevModeForwardStoryRowHandler,
    DevModeOpenStoryRowInWorkspaceHandler,
    DevModePlaytestFeedbackHandler,
} from "./handlers/devModeAction";
import {
    DevModeSaveDeleteHandler,
    DevModeSaveListHeadersHandler,
    DevModeSaveListIdsHandler,
    DevModeSaveReadHandler,
    DevModeSaveReadPreviewHandler,
    DevModeSaveWriteHandler,
} from "./handlers/devModeSaveAction";
import { DevModeDataResetHandler } from "./handlers/devModeDataResetAction";
import {
    PreviewGetStatusHandler,
    PreviewLaunchHandler,
    PreviewResetDataHandler,
    PreviewStopHandler,
} from "./handlers/previewAction";
import {
    GameTestLaunchHandler,
    GameTestSendCommandHandler,
    GameTestStopHandler,
} from "./handlers/gameTestAction";
import {
    GameBuildCancelHandler,
    GameBuildGetStatusHandler,
    GameBuildPreflightHandler,
    GameBuildSelectOutputDirHandler,
    GameBuildExportPatchHandler,
    GameBuildSelectPatchFileHandler,
    GameBuildSelectPatchBaselineHandler,
    GameBuildReadPatchBaselineHandler,
    GameBuildReadLastRunHandler,
    GameBuildRevealOutputHandler,
    GameBuildStartHandler,
} from "./handlers/gameBuildAction";
import {
    PluginBuildSecretAvailableHandler,
    PluginBuildSecretSetHandler,
    SigningImportHandler,
    SigningInspectHandler,
    SigningKeystoreAliasesHandler,
    SigningListHandler,
    SigningMacIdentitiesHandler,
    SigningGeneratePlayerKeyHandler,
    SigningRemoveHandler,
} from "./handlers/signingAction";
import { DistributionCreateKeyHandler } from "./handlers/distributionAction";
import { PluginPermissionGrantHandler, PluginPermissionPromptLaunchHandler } from "./handlers/pluginPermissionAction";
import { ServerTrustPromptHandler } from "./handlers/serverTrustAction";
import {
    PluginApproveHandler,
    PluginInstallFromRegistryHandler,
    PluginInstallLocalHandler,
    PluginListHandler,
    PluginLocaleListHandler,
    PluginRegistryFetchHandler,
    PluginRegistryIconHandler,
    PluginReportLoadErrorHandler,
    PluginRevokeHandler,
    PluginRuntimeListHandler,
    PluginSetEnabledHandler,
    PluginUninstallHandler,
    PluginWorkspaceListHandler,
} from "./handlers/pluginManagerAction";
import {
    UITemplateFetchBundleHandler,
    UITemplateFetchPreviewsHandler,
    UITemplateFetchThemePreviewsHandler,
    UITemplateRegistryFetchHandler,
} from "./handlers/uiTemplateAction";
import {
    ProjectTemplateListHandler,
    ProjectTemplateReadAssetsHandler,
    ProjectTemplateReadInterfaceHandler,
    ProjectTemplateScaffoldHandler,
} from "./handlers/projectTemplateAction";
import { AssetExportToFileHandler, AssetExportToFolderHandler, AssetFetchRemoteHandler } from "./handlers/assetAction";
import { AssetTransferOfferHandler, AssetTransferRedeemHandler } from "./handlers/assetTransferAction";
import {
    ClipboardReadEditorSelectionHandler,
    ClipboardReadPlainTextHandler,
    ClipboardWriteEditorSelectionHandler,
    ClipboardWriteImageHandler,
    ClipboardWritePlainTextHandler,
} from "./handlers/clipboardAction";
import { PuppetRuntimeInstallSdkHandler } from "./handlers/puppetRuntimeAction";
import {
    BlueprintPersistenceGetAllHandler,
    BlueprintPersistenceGetValueHandler,
    BlueprintPersistenceRemoveValueHandler,
    BlueprintPersistenceSetValueHandler,
} from "./handlers/blueprintPersistenceAction";
import { BlueprintNetworkFetchHandler } from "./handlers/blueprintNetworkAction";
import { BlueprintPointerMoveHandler } from "./handlers/blueprintPointerAction";
import {
    BlueprintExternalLinkOpenForPluginHandler,
    BlueprintExternalLinkOpenHandler,
} from "./handlers/blueprintExternalLinkAction";
import {
    BlueprintProgressReadHandler,
    BlueprintProgressWriteHandler,
} from "./handlers/blueprintProgressAction";
import {
    PrivilegedBashExecuteHandler,
    PrivilegedFsCallHandler,
    PrivilegedPermissionRevokePluginHandler,
    PrivilegedPermissionRequestHandler,
} from "./handlers/privilegedAction";
import {
    AgentSettingsAddImportRootHandler,
    AgentSettingsGetHandler,
    AgentSettingsRegenerateTokenHandler,
    AgentSettingsUpdateHandler,
} from "./handlers/agentSettingsAction";
import {
    AgentCopyConfigHandler,
    AgentExportSkillHandler,
    AgentClientSetupHandler,
    AgentInstallSkillHandler,
    AgentQuickStateHandler,
    AgentReportPluginToolsHandler,
    AgentQuickToggleHandler,
    AgentRequestFolderAccessHandler,
    AgentRevealExportedSkillHandler,
} from "./handlers/agentQuickAction";
import {
    PluginStorageListHandler,
    PluginStorageReadHandler,
    PluginStorageRemoveHandler,
    PluginStorageWriteHandler,
} from "./handlers/pluginStorageAction";
import {
    PluginAgentNetworkCancelHandler,
    PluginAgentNetworkRequestHandler,
    PluginAgentSecretForgetHandler,
    PluginAgentSecretListHandler,
    PluginAgentSecretSetHandler,
    PluginAgentToolsCallHandler,
    PluginAgentToolsCancelHandler,
    PluginAgentToolsApprovalResponseHandler,
    PluginAgentToolsFullAccessHandler,
    PluginAgentToolsListHandler,
    PluginAgentToolsStateHandler,
} from "./handlers/pluginAgentAction";

/**
 * All default IPC handlers. Handlers are stateless - they receive the target
 * window on every handle() call - so the app instantiates this list once and
 * routes requests to the right window by sender.
 */
export function createDefaultIPCHandlers(): IPCHandler<IPCEventType>[] {
    return [
        new AppPlatformInfoHandler(),
        new AppInfoHandler(),

        new AppPropsHandler(),
        new AppWindowControlHandler(),
        new AppDetachedWindowControlHandler(),
        new AppWindowCloseHandler(),
        new AppWindowEditCommandHandler(),
        new AppWindowCloseWithHandler(),
        new AppWindowGetControlHandler(),
        new AppWindowGetFullscreenHandler(),
        new AppTakeDeepLinkHandler(),
        new AppWindowControlAbilityHandler(),
        new AppWindowReadyHandler(),
        new AppTerminateHandler(),
        new AppReportRendererErrorHandler(),
        new AppGlobalStateGetHandler(),
        new AppGlobalStateSetHandler(),
        new AppGlobalStateGetAllHandler(),
        new AppAddRecentProjectHandler(),
        new AppRemoveRecentProjectHandler(),
        new AppRevealRecentProjectHandler(),
        new AppTrashRecentProjectHandler(),
        new ProjectOpenScriptHandler(),
        new ProjectListScriptEditorsHandler(),
        new AppCheckRecentProjectsHandler(),
        new AppRecentProjectIconsHandler(),
        new AppSystemPathHandler(),
        new AppExportDiagnosticsHandler(),
        new AppExportLogArchiveHandler(),
        new AppOpenLogsFolderHandler(),
        new AppOpenThirdPartyNoticesHandler(),
        new AppOpenPrivacyNoticeHandler(),
        new AppOpenLicensingNoticeHandler(),
        new AppProbeDownloadSourceHandler(),
        new AppCacheInventoryHandler(),
        new AppCacheClearHandler(),
        new AppGlobalStateDeleteHandler(),
        new AppExportSettingsHandler(),
        new AppImportSettingsHandler(),
        new AppExportLibraryItemsHandler(),
        new AppImportLibraryItemsHandler(),

        new AppUpdateGetStateHandler(),
        new AppUpdateCheckHandler(),
        new AppUpdateDownloadHandler(),
        new AppUpdateInstallHandler(),
        new AppUpdateCancelHandler(),

        new AppSettingsWindowLaunchHandler(),
        new AppCountWorkspaceWindowsHandler(),
        new AppRequestWorkspaceViewHandler(),
        new AppOpenExternalHandler(),
        new AppPickBackgroundImageHandler(),
        new AppReadBackgroundImageHandler(),

        // Spellchecker handlers
        new SpellcheckConfigureHandler(),
        new SpellcheckClearHandler(),
        new SpellcheckStatusHandler(),
        new SpellcheckCheckHandler(),
        new SpellcheckSuggestHandler(),
        new SpellcheckListInstalledHandler(),
        new SpellcheckListAvailableHandler(),
        new SpellcheckDownloadHandler(),
        new SpellcheckRemoveHandler(),

        // Project wizard handlers
        new ProjectWizardLaunchHandler(),
        new ProjectWizardSelectDirectoryHandler(),
        new ProjectWizardSelectPackageHandler(),
        new ProjectWizardGetDefaultDirectoryHandler(),
        new ProjectWizardListAppIdsHandler(),
        new ProjectWizardCreatedHandler(),

        // Workspace handlers
        new WorkspaceLaunchHandler(),
        new WorkspaceOpenRecentHandler(),
        new WorkspaceIsProjectOpenHandler(),
        new WorkspaceSelectFolderHandler(),
        new PsdOpenHandler(),
        new PsdReadHandler(),
        new PsdBakeHandler(),
        new MediaProbeHandler(),
        new FontCoverageProbeHandler(),
        new ManuscriptReadOfficeHandler(),
        new ManuscriptWriteDocxHandler(),
        new ManuscriptPrintPdfHandler(),
        new MediaConvertStartHandler(),
        new MediaConvertCancelHandler(),
        new MediaConvertGetStatusHandler(),
        new StudioTasksGetOverviewHandler(),
        new StudioTasksPrebakeWeatherHandler(),
        new DevModeResolveWeatherClipHandler(),
        new WorkspaceCloseHandler(),
        new WorkspaceReturnToLauncherHandler(),
        new WorkspaceExportProjectPackageHandler(),
        new WorkspaceImportProjectPackageHandler(),
        new WorkspaceExportConsoleLogsHandler(),
        new WorkspaceMenuSyncHandler(),
        new WorkspaceSetRecoveryModeHandler(),
        new WorkspaceAcquireSessionLockHandler(),
        new ProjectTrustQueryHandler(),
        new ProjectTrustGrantHandler(),
        new ProjectTrustRevokeHandler(),
        new ProjectTrustListHandler(),
        new ProjectTrustForgetHandler(),
        new ProjectTrustPromptHandler(),
        new AgentSettingsGetHandler(),
        new AgentSettingsUpdateHandler(),
        new AgentSettingsRegenerateTokenHandler(),
        new AgentSettingsAddImportRootHandler(),
        new AgentQuickStateHandler(),
        new AgentReportPluginToolsHandler(),
        new AgentQuickToggleHandler(),
        new AgentCopyConfigHandler(),
        new AgentExportSkillHandler(),
        new AgentClientSetupHandler(),
        new AgentInstallSkillHandler(),
        new AgentRevealExportedSkillHandler(),
        new AgentRequestFolderAccessHandler(),
        new AppClaimExperimentalNoticeHandler(),
        new WorkspaceOpenProjectFolderHandler(),
        new WorkspaceReportLoadResultHandler(),
        new WorkspaceCommandLineRunHandler(),
        new WorkspaceReportWriteFreezeHandler(),

        // Dev mode handlers
        new DevModeLaunchHandler(),
        new DevModeStopHandler(),
        new DevModeReloadHandler(),
        new DevModeGetStatusHandler(),
        new DevModeFullscreenGetHandler(),
        new DevModeFullscreenSetHandler(),
        new DevModeWindowFocusGetHandler(),
        new DevModeProcessMemoryHandler(),
        new DevModeScreenshotSaveHandler(),
        new DevModeAgentControlHandler(),
        new DevModeRevealHandler(),
        new DevModeAgentTakeOverHandler(),
        new DevModeAgentHandBackHandler(),
        new DevModeAgentTakeoverEndHandler(),
        new DevModeScreenshotOpenFolderHandler(),
        new DevModeStageCaptureHandler(),
        new DevModeWindowScaleOptionsHandler(),
        new DevModeWindowSetStageSizeHandler(),
        new DevModeOpenBlueprintInWorkspaceHandler(),
        new DevModeForwardBlueprintDebugEventHandler(),
        new DevModeForwardStoryRowHandler(),
        new DevModeOpenStoryRowInWorkspaceHandler(),
        new DevModePlaytestFeedbackHandler(),
        new DevModeResolveAssetUrlHandler(),
        new DevModeResolveAllAssetUrlsHandler(),
        new DevModeResolveImageAssetUrlHandler(),
        new DevModeSaveWriteHandler(),
        new DevModeSaveReadHandler(),
        new DevModeSaveListIdsHandler(),
        new DevModeSaveListHeadersHandler(),
        new DevModeSaveReadPreviewHandler(),
        new DevModeSaveDeleteHandler(),
        new DevModeDataResetHandler(),

        // Preview runtime handlers
        new PreviewLaunchHandler(),
        new PreviewStopHandler(),
        new PreviewGetStatusHandler(),
        new PreviewResetDataHandler(),

        // Game sessions owned by a test run (not by the Run button)
        new GameTestLaunchHandler(),
        new GameTestSendCommandHandler(),
        new GameTestStopHandler(),

        // Production game build handlers
        new GameBuildStartHandler(),
        new GameBuildCancelHandler(),
        new GameBuildGetStatusHandler(),
        new GameBuildSelectOutputDirHandler(),
        new GameBuildExportPatchHandler(),
        new GameBuildSelectPatchFileHandler(),
        new GameBuildSelectPatchBaselineHandler(),
        new GameBuildReadPatchBaselineHandler(),
        new GameBuildReadLastRunHandler(),
        new GameBuildRevealOutputHandler(),
        new GameBuildPreflightHandler(),

        // Code-signing credential vault (machine-level; no handler returns a secret)
        new SigningListHandler(),
        new SigningImportHandler(),
        new SigningRemoveHandler(),
        new DistributionCreateKeyHandler(),
        new SigningInspectHandler(),
        new SigningKeystoreAliasesHandler(),
        new SigningMacIdentitiesHandler(),
        new SigningGeneratePlayerKeyHandler(),

        // Plugin build-config secrets (same vault; the value goes up, a handle comes back)
        new PluginBuildSecretSetHandler(),
        new PluginBuildSecretAvailableHandler(),

        // Blueprint persistent variable storage handlers
        new BlueprintPersistenceGetAllHandler(),
        new BlueprintPersistenceGetValueHandler(),
        new BlueprintPersistenceSetValueHandler(),
        new BlueprintPersistenceRemoveValueHandler(),

        // Blueprint network handler (the Fetch node)
        new BlueprintNetworkFetchHandler(),
        new BlueprintPointerMoveHandler(),

        // Blueprint external link handler (the Open Link node)
        new BlueprintExternalLinkOpenHandler(),
        new BlueprintExternalLinkOpenForPluginHandler(),

        // Blueprint progress handlers (the Export/Import Progress nodes)
        new BlueprintProgressWriteHandler(),
        new BlueprintProgressReadHandler(),

        // The server trust question, in a window of its own
        new ServerTrustPromptHandler(),

        // Plugin permission handlers
        new PluginPermissionPromptLaunchHandler(),
        new PluginPermissionGrantHandler(),
        new PluginListHandler(),
        new PluginInstallLocalHandler(),
        new PluginSetEnabledHandler(),
        new PluginApproveHandler(),
        new PluginUninstallHandler(),
        new PluginRevokeHandler(),
        new PluginWorkspaceListHandler(),
        new PluginRuntimeListHandler(),
        new PluginReportLoadErrorHandler(),
        new PluginLocaleListHandler(),
        new PluginRegistryFetchHandler(),
        new PluginRegistryIconHandler(),
        new PluginInstallFromRegistryHandler(),
        new UITemplateRegistryFetchHandler(),
        new UITemplateFetchBundleHandler(),
        new UITemplateFetchPreviewsHandler(),
        new UITemplateFetchThemePreviewsHandler(),
        new ProjectTemplateListHandler(),
        new ProjectTemplateScaffoldHandler(),
        new ProjectTemplateReadInterfaceHandler(),
        new ProjectTemplateReadAssetsHandler(),
        new AssetFetchRemoteHandler(),
        new AssetExportToFolderHandler(),
        new AssetExportToFileHandler(),
        new AssetTransferOfferHandler(),
        new AssetTransferRedeemHandler(),
        new ClipboardWriteEditorSelectionHandler(),
        new ClipboardReadEditorSelectionHandler(),
        new ClipboardReadPlainTextHandler(),
        new ClipboardWritePlainTextHandler(),
        new ClipboardWriteImageHandler(),
        new PuppetRuntimeInstallSdkHandler(),

        // Actor-aware privileged facade handlers
        new PrivilegedFsCallHandler(),
        new PrivilegedPermissionRequestHandler(),
        new PrivilegedPermissionRevokePluginHandler(),
        new PrivilegedBashExecuteHandler(),

        // What a plugin may ask main to do for an agent it runs itself
        new PluginAgentNetworkRequestHandler(),
        new PluginAgentNetworkCancelHandler(),
        new PluginAgentSecretListHandler(),
        new PluginAgentSecretSetHandler(),
        new PluginAgentSecretForgetHandler(),
        new PluginAgentToolsListHandler(),
        new PluginAgentToolsCallHandler(),
        new PluginAgentToolsApprovalResponseHandler(),
        new PluginAgentToolsStateHandler(),
        new PluginAgentToolsFullAccessHandler(),
        new PluginAgentToolsCancelHandler(),
        new PluginStorageReadHandler(),
        new PluginStorageWriteHandler(),
        new PluginStorageRemoveHandler(),
        new PluginStorageListHandler(),

        // File system handlers
        new FsStatHandler(),
        new FsListHandler(),
        new FsDetailsHandler(),
        new FsDirectorySizeHandler(),
        new FsRequestReadHandler(),
        new FsRequestReadDirHandler(),
        new FsRequestWriteHandler(),
        new FsEnsureRegularFileHandler(),
        new FsWriteFileNoFollowHandler(),
        new FsCreateDirHandler(),
        new FsDeleteFileHandler(),
        new FsDeleteDirHandler(),
        new FsRenameHandler(),
        new FsCopyFileHandler(),
        new FsCopyDirHandler(),
        new FsMoveFileHandler(),
        new FsMoveDirHandler(),
        new FsFileExistsHandler(),
        new FsDirExistsHandler(),
        new FsIsFileHandler(),
        new FsIsDirHandler(),
        new FsSelectFileHandler(),
        new FsSelectDirectoryHandler(),
        new FsGrantFileAccessHandler(),
        new FsHashHandler(),

        // Version control (reads, the writes that only ever add a revision, and restore -
        // the one that overwrites the working tree. See docs/version-control.md)
        new VcsGetAvailabilityHandler(),
        new VcsIsRepositoryHandler(),
        new VcsGetInfoHandler(),
        new VcsInitRepositoryHandler(),
        new VcsCommitHandler(),
        new VcsCheckpointHandler(),
        new VcsRestoreRevisionHandler(),
        new VcsGetStatusHandler(),
        new VcsGetHistoryHandler(),
        new VcsReadBlobHandler(),
        new VcsReadWorkingFileHandler(),
        new VcsReadRevisionDocumentsHandler(),
        new VcsGetChangedPathsHandler(),
        new VcsDiffRevisionsHandler(),
        new VcsDiffWorkingTreeHandler(),
        new VcsGetThreeWayHandler(),
        new VcsGetMergeBaseHandler(),
        new VcsGetMergeStateHandler(),
        new VcsGetMergeDocumentHandler(),
        new VcsResolveConflictsHandler(),
        new VcsCompleteMergeHandler(),
        new VcsUnresolveConflictsHandler(),
        new VcsRestartConflictsHandler(),
        new VcsAbortMergeHandler(),
        new VcsGetRemoteHandler(),
        new VcsSetRemoteHandler(),
        new VcsGetServerSessionHandler(),
        new VcsUseServerSessionHandler(),
        new VcsSignInHandler(),
        new VcsProbeServerHandler(),
        new VcsListServersHandler(),
        // The Team protocol, whole. See ./handlers/teamAction.ts for why this is five
        // entries and stays five however many features the protocol grows.
        new TeamOpenHandler(),
        new TeamConnectionsHandler(),
        new TeamCallHandler(),
        new TeamSubscribeHandler(),
        new TeamUnsubscribeHandler(),
        // The sixth, and the only one that carries bytes rather than a question.
        new TeamTransferHandler(),
        // An account's face, read with the session's token. See TeamAvatarHandler.
        new TeamAvatarHandler(),
        // A build of this project, or a picture beside its comments, put on its server.
        new TeamUploadBuildHandler(),
        new TeamUploadAttachmentHandler(),
        // Studio's own settings kept with the account, from Settings. See TeamStudioConfigHandler.
        new TeamStudioConfigHandler(),
    new VcsSignInWithPasswordHandler(),
    new VcsSignInWithBrowserHandler(),
    new VcsCompleteBrowserSignInHandler(),
    new VcsStartDeviceSignInHandler(),
    new VcsFinishDeviceSignInHandler(),
    new VcsCancelDeviceSignInHandler(),
        new VcsPublishProjectHandler(),
        new VcsListLocalRepositoriesHandler(),
        new VcsDetachRecentProjectHandler(),
        new VcsAddServerHandler(),
        new VcsRefreshServerHandler(),
        new VcsForgetServerHandler(),
        new VcsSignOutHandler(),
        new VcsTrustAuthorityHandler(),
        new VcsGetSyncStateHandler(),
        new VcsPushHandler(),
        new VcsSyncHandler(),
        new VcsCloneHandler(),
    ] as IPCHandler<IPCEventType>[];
}
