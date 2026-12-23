import { Namespace } from "@shared/types/ipc";
import type { TeamDeepLink } from "@shared/utils/teamDeepLink";
import { IPCEventType, RequestStatus } from "@shared/types/ipcEvents";
import { EditMenuRole, MenuActionId, NativeMenuModel } from "@shared/types/menu";
import type { FsTextEncoding } from "@shared/types/textEncoding";
import type { AgentCallRequest, AgentCallResult, AgentFolderAccessRequest } from "@shared/agent/protocol";
import type { AgentSettingsPatch, AgentSettingsSnapshot } from "@shared/agent/settings";
import type { AgentCopyConfigKind, AgentMainActivity, AgentQuickState, AgentQuickTogglePatch } from "@shared/agent/workspaceAccess";
import type { AgentPluginToolDescriptor } from "@shared/agent/pluginTools";
import type { AgentClientId } from "@shared/agent/clients";
import type { LibraryExchangeKind } from "@shared/story/libraryExchange";
import type { AssetUrlDirectory, BlueprintPersistenceProjectRef, RendererErrorReport, WorkspaceCloseStage, WorkspaceFreezeKind } from "@shared/types/ipcEvents";
import type { BlueprintNetworkFetchRequest, BlueprintNetworkFetchResult } from "@shared/types/blueprint/network";
import type { BlueprintPointerMoveRequest, BlueprintPointerMoveResult } from "@shared/types/blueprint/pointer";
import type { BlueprintOpenExternalRequest, BlueprintOpenExternalResult } from "@shared/types/blueprint/externalLink";
import type { ExternalScriptEditor, ScriptOpenTargetId } from "@shared/types/scriptEditors";
import type {
    GameProgressExportRequest,
    GameProgressExportResult,
    GameProgressImportResult,
} from "@shared/types/gameProgress";
import { GlobalStateKeys, GlobalStateValue } from "@shared/types/state/globalState";
import type { MissingRecentProject, RecentProjectIcon } from "@shared/types/state/appStateTypes";
import { WindowAppType, WindowControlAbility, WindowProps, WindowCloseResults, WorkspaceViewRequest } from "@shared/types/window";
import type { DevModeBlueprintDebugEventPayload, DevModeEntry, DevModeStatus, DevModeBundle, DevModeConsoleLogPayload, DevModeStoryRowHighlight, DevModeStoryRowOpenPayload, DevModeStoryRowOpenRequest, DevModeStoryRowPayload, DevModePlaytestFeedbackRequest, WorkspacePlaytestFeedback } from "@shared/types/devMode";
import type { DevModeAgentAction, DevModeAgentResult } from "@shared/types/devMode";
import type { GameRuntimeLaunchEntry, PreviewStatus } from "@shared/types/gameRuntime";
import type { GameProcessMemoryReading } from "@shared/types/gameProcessMemory";
import type { GameTestCommand, GameTestEventPayload, GameTestLaunchRequest, GameTestLaunchResult } from "@shared/types/gameTest";
import type {
    BuildPreflightFinding,
    GameBuildRequest,
    GameBuildStateSnapshot,
    GamePatchExportRequest,
    LastGameBuildRun,
} from "@shared/types/gameBuild";
import type { CommandLineRunEvent } from "@shared/types/commandLineRun";
import type { MediaConvertRequest, MediaConvertStateSnapshot } from "@shared/types/mediaConvert";
import type { StudioTaskOverview } from "@shared/types/studioTask";
import type { StudioClipboardKind } from "@shared/types/studioClipboard";
import type { WeatherBakeSpec } from "@shared/weather/model";
import type {
    MacSigningIdentity,
    SigningCredential,
    SigningCredentialImport,
    SigningInspectResult,
} from "@shared/types/signing";
import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import type { DevModeSaveHeader, DevModeSaveProjectRef, DevModeSaveRecord } from "@shared/types/devModeSave";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import type { StageCaptureRequest } from "@shared/utils/stageCapture";
import type { SaveCompatibilityStamp } from "@shared/types/saveCompatibility";
import type { PreviewStudioBlueprintOpenPayload } from "@shared/types/previewStudioBlueprintOpen";
import type { PluginPermissionDecision, PluginPermissionRequest } from "@shared/types/pluginPermissions";
import type { FrameInputNotice } from "@shared/types/frameInput";
import type { ServerTrustPromptProps } from "@shared/types/serverTrust";
import type { PrivilegedActor, PrivilegedWriteBatchEntry } from "@shared/types/privileged";
import type {
    PluginAgentApprovalNotice,
    PluginAgentToolCall,
    PluginNetworkFrame,
    PluginNetworkRequest,
    PluginSecretSetRequest,
    PluginStorageRef,
} from "@shared/types/pluginCapabilities";
import type { RemoteAssetValidators } from "@shared/types/remoteAsset";
import type { AssetExportEntry, AssetExportFileEntry } from "@shared/types/assetExport";
import type { AssetTransferEntry } from "@shared/types/assetTransfer";

import type { UpdateState } from "@shared/constants/update";
import type { VcsServerProbe } from "@shared/types/vcs";
import type { ProjectSessionHolder } from "@shared/types/projectSession";
import type {
    TeamAttachment,
    TeamBuild,
    TeamUploadBuildRequest,
    TeamStudioConfigOutcome,
    TeamStudioConfigRequest,
    TeamCallOutcome,
    TeamConnection,
    TeamEventMessage,
    TeamSubscribeOutcome,
} from "@shared/types/team";
import type { TeamTransferOutcome, TeamTransferRequest } from "@shared/types/teamTransfer";
import type { RevisionId, VcsAddServerOutcome, VcsLocalRepository, VcsServerDescription, VcsAvailability, VcsCheckpointReason, VcsCommitOptions, VcsCommitResult, VcsConflictChoice, VcsHistoryEntry, VcsInitOptions, VcsMergeCompletion, VcsMergeDecision, VcsMergeDocument, VcsMergeResolveResult, VcsMergeState, VcsPasswordSignInOutcome, VcsBrowserSignInOutcome, VcsDeviceSignInStart, VcsBrowserCallbackOutcome, VcsProjectServerSession, VcsPublishOutcome, VcsRepositoryInfo, VcsPushResult, VcsRestoreOptions, VcsRestoreResult, VcsRevisionDiffResult, VcsServerSession, VcsStatus, VcsSyncResult, VcsSyncState, VcsThreeWayResult, VcsWorkingFileRead, VcsWorkingTreeDiffResult } from "@shared/types/vcs";
import type {
    RendererAgentBridgeBootstrapInterface,
    RendererAgentBridgeInterface,
    RendererGlobalBridge,
    RendererPreloadedInterface,
    RendererPrivilegedBootstrapInterface,
    RendererPrivilegedInterface,
} from "@shared/types/renderer";
import { IPCClient } from "./ipcClient";
import { webUtils } from "electron";

export const ipcClient = new IPCClient(Namespace.NarraLeafStudio);

let privilegedBridgeHardened = false;

function deniedAfterHarden<T>(): Promise<RequestStatus<T>> {
    return Promise.resolve({
        success: false,
        error: "Privileged renderer IPC is no longer available from the global bridge",
    });
}

function createPrivilegedBridge(guarded: boolean): RendererPrivilegedInterface {
    const invoke = <T,>(event: IPCEventType, data: unknown): Promise<RequestStatus<T>> => {
        if (guarded && privilegedBridgeHardened) {
            return deniedAfterHarden<T>();
        }
        return ipcClient.invoke(event as never, data as never) as Promise<RequestStatus<T>>;
    };

    return {
        fs: {
            selectFile: (actor: PrivilegedActor, filters: string[], multiple: boolean, title?: string) =>
                invoke(IPCEventType.privilegedFsCall, {
                    actor,
                    operation: "selectFile",
                    filters,
                    multiple,
                    ...(title === undefined ? {} : { title }),
                }),
            selectSaveFile: (actor: PrivilegedActor, defaultFileName: string, filters: string[]) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "selectSaveFile", defaultFileName, filters }),
            stat: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "stat", path }),
            list: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "list", path }),
            details: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "details", path }),
            requestRead: (actor: PrivilegedActor, path: string, encoding: FsTextEncoding) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestRead", path, encoding, raw: false }),
            requestReadRaw: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestRead", path, raw: true }),
            requestWrite: (actor: PrivilegedActor, path: string, encoding: FsTextEncoding) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestWrite", path, encoding, raw: false }),
            requestWriteRaw: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestWrite", path, raw: true }),
            requestReadManyRaw: (actor: PrivilegedActor, paths: string[]) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestReadMany", paths, raw: true }),
            requestWriteBatch: (actor: PrivilegedActor, entries: PrivilegedWriteBatchEntry[]) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "requestWriteBatch", entries }),
            ensureRegularFile: (actor: PrivilegedActor, path: string, data: string, encoding: BufferEncoding = "utf-8") =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "ensureRegularFile", path, data, encoding }),
            writeFileNoFollow: (actor: PrivilegedActor, path: string, data: string, encoding: BufferEncoding = "utf-8") =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "writeFileNoFollow", path, data, encoding }),
            writeFileNoFollowOrCreate: (actor: PrivilegedActor, path: string, data: string, encoding: BufferEncoding = "utf-8") =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "writeFileNoFollowOrCreate", path, data, encoding }),
            createDir: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "createDir", path }),
            deleteFile: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "deleteFile", path }),
            deleteDir: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "deleteDir", path }),
            rename: (actor: PrivilegedActor, oldPath: string, newName: string, isDir: boolean) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "rename", oldPath, newName, isDir }),
            copyFile: (actor: PrivilegedActor, src: string, dest: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "copyFile", src, dest }),
            copyDir: (actor: PrivilegedActor, src: string, dest: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "copyDir", src, dest }),
            moveFile: (actor: PrivilegedActor, src: string, dest: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "moveFile", src, dest }),
            moveDir: (actor: PrivilegedActor, src: string, dest: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "moveDir", src, dest }),
            isFileExists: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "fileExists", path }),
            isDirExists: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "dirExists", path }),
            isFile: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "isFile", path }),
            isDir: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "isDir", path }),
            hash: (actor: PrivilegedActor, path: string) =>
                invoke(IPCEventType.privilegedFsCall, { actor, operation: "hash", path }),
        },
        permissions: {
            request: (actor: PrivilegedActor, request: PluginPermissionRequest) =>
                invoke(IPCEventType.privilegedPermissionRequest, { actor, request }),
            revokePlugin: (actor: PrivilegedActor, pluginId: string) =>
                invoke(IPCEventType.privilegedPermissionRevokePlugin, { actor, pluginId }),
        },
        bash: {
            execute: (actor: PrivilegedActor, command: string, cwd?: string) =>
                invoke(IPCEventType.privilegedBashExecute, { actor, command, cwd }),
        },
        agent: {
            network: {
                request: (actor: PrivilegedActor, request: PluginNetworkRequest) =>
                    invoke(IPCEventType.pluginAgentNetworkRequest, { actor, request }),
                cancel: (actor: PrivilegedActor, requestId: string) =>
                    invoke(IPCEventType.pluginAgentNetworkCancel, { actor, requestId }),
                /**
                 * Every frame of every plugin's requests reaches this listener; the plugin's own
                 * binding of the facade keeps the ones that are its own. A plugin has no way to
                 * subscribe to the raw channel itself: the preload world is isolated from the page.
                 */
                onFrame: (handler: (frame: PluginNetworkFrame) => void) =>
                    ipcClient.onMessage(IPCEventType.pluginAgentNetworkFrame, handler),
            },
            secrets: {
                list: (actor: PrivilegedActor) => invoke(IPCEventType.pluginAgentSecretList, { actor }),
                set: (actor: PrivilegedActor, request: PluginSecretSetRequest) =>
                    invoke(IPCEventType.pluginAgentSecretSet, { actor, request }),
                forget: (actor: PrivilegedActor, name: string) =>
                    invoke(IPCEventType.pluginAgentSecretForget, { actor, name }),
            },
            tools: {
                list: (actor: PrivilegedActor) => invoke(IPCEventType.pluginAgentToolsList, { actor }),
                call: (actor: PrivilegedActor, call: PluginAgentToolCall) =>
                    invoke(IPCEventType.pluginAgentToolsCall, { actor, call }),
                onAwaitingApproval: (handler: (notice: PluginAgentApprovalNotice) => void) =>
                    ipcClient.onMessage(IPCEventType.pluginAgentToolsAwaiting, handler),
                state: (actor: PrivilegedActor) => invoke(IPCEventType.pluginAgentToolsState, { actor }),
                setFullAccess: (actor: PrivilegedActor, on: boolean) =>
                    invoke(IPCEventType.pluginAgentToolsFullAccess, { actor, on }),
                cancel: (actor: PrivilegedActor) => invoke(IPCEventType.pluginAgentToolsCancel, { actor }),
            },
        },
        storage: {
            read: (actor: PrivilegedActor, ref: PluginStorageRef) =>
                invoke(IPCEventType.pluginStorageRead, { actor, ref }),
            write: (actor: PrivilegedActor, ref: PluginStorageRef, value: unknown) =>
                invoke(IPCEventType.pluginStorageWrite, { actor, ref, value }),
            remove: (actor: PrivilegedActor, ref: PluginStorageRef) =>
                invoke(IPCEventType.pluginStorageRemove, { actor, ref }),
            list: (actor: PrivilegedActor, namespace: string) =>
                invoke(IPCEventType.pluginStorageList, { actor, namespace }),
        },
    };
}

const privilegedRuntimeBridge = createPrivilegedBridge(false);
const privilegedBootstrapBridge: RendererPrivilegedBootstrapInterface = {
    ...createPrivilegedBridge(true),
    acquire: () => {
        if (privilegedBridgeHardened) {
            throw new Error("Privileged renderer IPC has already been hardened");
        }
        return privilegedRuntimeBridge;
    },
    harden: () => {
        privilegedBridgeHardened = true;
    },
    isHardened: () => privilegedBridgeHardened,
};

/**
 * The workspace's half of agent access: answering the calls main routes to the window, reporting
 * the plugin tools it has, and asking for folders mid-call.
 *
 * Handed out once, to Studio's own renderer bootstrap (`renderer/lib/app/bridge.ts`), which takes
 * it before the page has loaded anything else and then hardens the bridge - before any plugin
 * module is imported. Plugin code shares the page's realm, and on the global bridge these were
 * plugin code's too: `onAgentCall` listens with `ipcRenderer.on`, so a second listener saw every
 * agent call, arguments and all, and main took whichever reply came first; `reportPluginTools`
 * let it advertise tools under any name; `requestFolderAccess` let it ask for folders on an agent's
 * behalf. None of the three is on the global bridge any more, and the one copy of them lives in a
 * module plugin code cannot import - which is true only while that window is built as one classic
 * script: an ES module chunk can be imported by its address. `SINGLE_FILE_APPS` in
 * `project/build/rendererChunks.js` and `pluginHostBundles.test.ts` hold that.
 */
let agentBridgeAcquired = false;
let agentBridgeHardened = false;

const agentBridge: RendererAgentBridgeInterface = {
    onAgentCall: (handler: (request: AgentCallRequest) => Promise<RequestStatus<AgentCallResult>>) =>
        ipcClient.onRequest(IPCEventType.workspaceAgentCall, handler),
    reportPluginTools: (tools: readonly AgentPluginToolDescriptor[]) =>
        ipcClient.send(IPCEventType.agentReportPluginTools, { tools: [...tools] }),
    requestFolderAccess: (request: AgentFolderAccessRequest) =>
        ipcClient.invoke(IPCEventType.agentRequestFolderAccess, { callId: request.callId, paths: [...request.paths] }),
};

const agentBridgeBootstrap: RendererAgentBridgeBootstrapInterface = {
    acquire: () => {
        if (agentBridgeHardened) {
            throw new Error("The agent bridge has already been hardened");
        }
        if (agentBridgeAcquired) {
            throw new Error("The agent bridge has already been acquired");
        }
        agentBridgeAcquired = true;
        return agentBridge;
    },
    harden: () => {
        agentBridgeHardened = true;
    },
    isHardened: () => agentBridgeHardened,
};

export const IPCInterface: RendererPreloadedInterface = {
    getPlatform: () => ipcClient.invoke(IPCEventType.getPlatform, {}),
    getAppInfo: () => ipcClient.invoke(IPCEventType.appInfo, {}),
    claimExperimentalNotice: () => ipcClient.invoke(IPCEventType.appClaimExperimentalNotice, {}),
    getWindowProps: <T extends WindowAppType>(): Promise<RequestStatus<WindowProps[T]>> => ipcClient.invoke(IPCEventType.appWindowProps, {}) as Promise<RequestStatus<WindowProps[T]>>,
    terminate: async (err?: string) => ipcClient.send(IPCEventType.appTerminate, { err: err ?? null }),
    reportError: (report: RendererErrorReport) => ipcClient.send(IPCEventType.appReportRendererError, report),
    window: {
        ready: () => ipcClient.send(IPCEventType.appWindowReady, {}),
        close: () => ipcClient.send(IPCEventType.appWindowClose, {}),
        closeWith: <T extends WindowAppType = WindowAppType>(result: WindowCloseResults[T]) => ipcClient.send(IPCEventType.appWindowCloseWith, { result }),
        editCommand: (command: EditMenuRole) => ipcClient.send(IPCEventType.appWindowEditCommand, { command }),
        control: {
            minimize: () => ipcClient.invoke(IPCEventType.appWindowControl, { control: "minimize" }),
            maximize: () => ipcClient.invoke(IPCEventType.appWindowControl, { control: "maximize" }),
            unmaximize: () => ipcClient.invoke(IPCEventType.appWindowControl, { control: "unmaximize" }),
            close: () => ipcClient.invoke(IPCEventType.appWindowControl, { control: "close" }),
            status: () => ipcClient.invoke(IPCEventType.appWindowGetControl, {}),
            ability: () => ipcClient.invoke(IPCEventType.appWindowControlAbility, {}) as Promise<RequestStatus<WindowControlAbility>>,
            getFullscreen: () => ipcClient.invoke(IPCEventType.appWindowGetFullscreen, {}),
            onFullscreenChanged: (handler: (payload: { isFullscreen: boolean }) => void) =>
                ipcClient.onMessage(IPCEventType.appWindowFullscreenChanged, handler),
        },
        /**
         * The same controls, for a window this one detached part of itself into. Named rather than
         * implicit: a detached popup sends IPC through its opener, so `control.close()` from the
         * buttons drawn in it would close this window instead.
         */
        detachedControl: (key: string, control: "status" | "minimize" | "toggleMaximize" | "close") =>
            ipcClient.invoke(IPCEventType.appDetachedWindowControl, { key, control }),
    },
    fs: {
        stat: (path: string) => ipcClient.invoke(IPCEventType.fsStat, { path }),
        list: (path: string) => ipcClient.invoke(IPCEventType.fsList, { path }),
        details: (path: string) => ipcClient.invoke(IPCEventType.fsDetails, { path }),
        directorySize: (path: string) => ipcClient.invoke(IPCEventType.fsDirectorySize, { path }),
        requestRead: (path: string, encoding: FsTextEncoding) => ipcClient.invoke(IPCEventType.fsRequestRead, { path, encoding, raw: false }),
        requestReadRaw: (path: string) => ipcClient.invoke(IPCEventType.fsRequestRead, { path, raw: true }),
        requestReadDir: (path: string) => ipcClient.invoke(IPCEventType.fsRequestReadDir, { path }),
        requestWrite: (path: string, encoding: FsTextEncoding) => ipcClient.invoke(IPCEventType.fsRequestWrite, { path, encoding, raw: false }),
        requestWriteRaw: (path: string) => ipcClient.invoke(IPCEventType.fsRequestWrite, { path, raw: true }),
        ensureRegularFile: (path: string, data: string, encoding: BufferEncoding = "utf-8") => ipcClient.invoke(IPCEventType.fsEnsureRegularFile, { path, data, encoding }),
        writeFileNoFollow: (path: string, data: string, encoding: BufferEncoding = "utf-8") => ipcClient.invoke(IPCEventType.fsWriteFileNoFollow, { path, data, encoding }),
        createDir: (path: string) => ipcClient.invoke(IPCEventType.fsCreateDir, { path }),
        deleteFile: (path: string) => ipcClient.invoke(IPCEventType.fsDeleteFile, { path }),
        deleteDir: (path: string) => ipcClient.invoke(IPCEventType.fsDeleteDir, { path }),
        rename: (oldPath: string, newName: string, isDir: boolean) => ipcClient.invoke(IPCEventType.fsRename, { oldPath, newName, isDir }),
        copyFile: (src: string, dest: string) => ipcClient.invoke(IPCEventType.fsCopyFile, { src, dest }),
        copyDir: (src: string, dest: string) => ipcClient.invoke(IPCEventType.fsCopyDir, { src, dest }),
        moveFile: (src: string, dest: string) => ipcClient.invoke(IPCEventType.fsMoveFile, { src, dest }),
        moveDir: (src: string, dest: string) => ipcClient.invoke(IPCEventType.fsMoveDir, { src, dest }),
        isFileExists: (path: string) => ipcClient.invoke(IPCEventType.fsFileExists, { path }),
        isDirExists: (path: string) => ipcClient.invoke(IPCEventType.fsDirExists, { path }),
        isFile: (path: string) => ipcClient.invoke(IPCEventType.fsIsFile, { path }),
        isDir: (path: string) => ipcClient.invoke(IPCEventType.fsIsDir, { path }),
        selectFile: (filters: string[], multiple: boolean) => ipcClient.invoke(IPCEventType.fsSelectFile, { filters, multiple }),
        selectDirectory: (multiple: boolean) => ipcClient.invoke(IPCEventType.fsSelectDirectory, { multiple }),
        grantFileAccessForFiles: (files: ArrayLike<File>) => grantFileAccessForFiles(files),
        hash: (path: string) => ipcClient.invoke(IPCEventType.fsHash, { path }),
        getPathForFile: (file: File) => getPathForFile(file),
    },
    selectProjectDirectory: () => ipcClient.invoke(IPCEventType.projectWizardSelectDirectory, {}),
    selectProjectPackage: () => ipcClient.invoke(IPCEventType.projectWizardSelectPackage, {}),
    registerCreatedProject: (projectPath: string) =>
        ipcClient.invoke(IPCEventType.projectWizardCreated, { projectPath }),
    listLocalAppIds: (folders: string[]) =>
        ipcClient.invoke(IPCEventType.projectWizardListAppIds, { folders }),
    
    // Workspace
    selectFolder: () => ipcClient.invoke(IPCEventType.workspaceSelectFolder, {}),
    openPsd: () => ipcClient.invoke(IPCEventType.psdOpen, {}),
    readPsd: (filePath: string) => ipcClient.invoke(IPCEventType.psdRead, { filePath }),
    bakePsd: (request) => ipcClient.invoke(IPCEventType.psdBake, { request }),
    probeMedia: (path: string) => ipcClient.invoke(IPCEventType.mediaProbe, { path }),
    probeFontCoverage: (path: string) => ipcClient.invoke(IPCEventType.fontProbeCoverage, { path }),
    manuscript: {
        readOffice: (path: string) => ipcClient.invoke(IPCEventType.manuscriptReadOffice, { path }),
        writeDocx: (path: string, parts: { name: string; content: string }[]) =>
            ipcClient.invoke(IPCEventType.manuscriptWriteDocx, { path, parts }),
        printPdf: (path: string, html: string, footerHtml: string) =>
            ipcClient.invoke(IPCEventType.manuscriptPrintPdf, { path, html, footerHtml }),
    },
    /** What long work Studio is doing. See `@shared/types/studioTask`. */
    studioTasks: {
        getOverview: () =>
            ipcClient.invoke(IPCEventType.studioTasksGetOverview, {}) as Promise<RequestStatus<{ overview: StudioTaskOverview }>>,
        prebakeWeather: (projectPath: string, specs: WeatherBakeSpec[]) =>
            ipcClient.invoke(IPCEventType.studioTasksPrebakeWeather, { projectPath, specs }) as Promise<RequestStatus<Record<string, never>>>,
    },
    mediaConvert: {
        start: (request: MediaConvertRequest) =>
            ipcClient.invoke(IPCEventType.mediaConvertStart, { request }) as Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>,
        cancel: (jobId: string) =>
            ipcClient.invoke(IPCEventType.mediaConvertCancel, { jobId }) as Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>,
        getStatus: (jobId: string) =>
            ipcClient.invoke(IPCEventType.mediaConvertGetStatus, { jobId }) as Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>,
    },
    workspace: {
        getDefaultProjectDirectory: () => ipcClient.invoke(IPCEventType.projectWizardGetDefaultDirectory, {}),
        launch: (props: WindowProps[WindowAppType.Workspace], closeCurrentWindow?: boolean) =>
            ipcClient.invoke(IPCEventType.workspaceLaunch, { props, closeCurrentWindow }),
        openRecent: (projectPath: string, replaceCurrentWindow?: boolean) =>
            ipcClient.invoke(IPCEventType.workspaceOpenRecent, { projectPath, replaceCurrentWindow }),
        isProjectOpen: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.workspaceIsProjectOpen, { projectPath }),
        close: () => ipcClient.invoke(IPCEventType.workspaceClose, {}),
        returnToLauncher: () => ipcClient.invoke(IPCEventType.workspaceReturnToLauncher, {}),
        exportProjectPackage: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.workspaceExportProjectPackage, { projectPath }),
        importProjectPackage: (packagePath: string, targetDir: string) =>
            ipcClient.invoke(IPCEventType.workspaceImportProjectPackage, { packagePath, targetDir }),
        exportConsoleLogs: (defaultFileName: string, content: string) =>
            ipcClient.invoke(IPCEventType.workspaceExportConsoleLogs, { defaultFileName, content }),
        setRecoveryMode: (enabled: boolean, reason?: string) =>
            ipcClient.invoke(IPCEventType.workspaceSetRecoveryMode, { enabled, reason }),
        acquireSessionLock: () =>
            ipcClient.invoke(IPCEventType.workspaceAcquireSessionLock, {}),
        onSessionTakenOver: (handler: (holder: ProjectSessionHolder) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceSessionTakenOver, data => handler(data.holder)),
        openProjectFolder: () =>
            ipcClient.invoke(IPCEventType.workspaceOpenProjectFolder, {}),
        onConfirmClose: (handler: () => Promise<RequestStatus<{ confirmed: boolean }>>) =>
            ipcClient.onRequest(IPCEventType.workspaceConfirmClose, handler),
        onFlushPendingSaves: (handler: () => Promise<RequestStatus<{ flushed: boolean }>>) =>
            ipcClient.onRequest(IPCEventType.workspaceFlushPendingSaves, handler),
        onCloseProgress: (handler: (stage: WorkspaceCloseStage | null) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceCloseProgress, (data) => handler(data.stage)),
        onResolveAssetUrl: (handler: (payload: { assetId: string; assetType?: string }) => Promise<RequestStatus<{ url: string }>>) =>
            ipcClient.onRequest(IPCEventType.workspaceResolveAssetUrl, handler),
        onResolveImageAssetUrl: (handler: (payload: { assetId: string }) => Promise<RequestStatus<{ url: string }>>) =>
            ipcClient.onRequest(IPCEventType.workspaceResolveImageAssetUrl, handler),
        onResolveAllAssetUrls: (handler: () => Promise<RequestStatus<AssetUrlDirectory>>) =>
            ipcClient.onRequest(IPCEventType.workspaceResolveAllAssetUrls, handler),
        onBlueprintNavigateFromPreview: (handler: (payload: PreviewStudioBlueprintOpenPayload) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceBlueprintNavigateFromPreview, handler),
        onMenuAction: (handler: (action: MenuActionId) => void) =>
            ipcClient.onMessage(IPCEventType.menuAction, (data) => handler(data.action)),
        syncNativeMenu: (model: NativeMenuModel) =>
            ipcClient.send(IPCEventType.workspaceMenuSync, { model }),
        reportLoadResult: (ok: boolean) =>
            ipcClient.send(IPCEventType.workspaceReportLoadResult, { ok }),
        reportCommandLineRun: (event: CommandLineRunEvent) =>
            ipcClient.send(IPCEventType.workspaceCommandLineRun, event),
        reportWriteFreeze: (reason: WorkspaceFreezeKind | null, revision?: RevisionId) =>
            ipcClient.send(IPCEventType.workspaceReportWriteFreeze, { reason, revision }),
        onOpenViewRequest: (handler: (view: WorkspaceViewRequest) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceOpenView, (data) => handler(data.view)),
    },

    /**
     * The project-trust ledger. Reading is what the interface uses to stop offering things;
     * granting and revoking are the author changing their mind. None of it enforces anything -
     * the refusals live in main, beside the operations they refuse.
     */
    agent: {
        getSettings: () => ipcClient.invoke(IPCEventType.agentSettingsGet, {}),
        updateSettings: (patch: AgentSettingsPatch) => ipcClient.invoke(IPCEventType.agentSettingsUpdate, patch),
        regenerateToken: () => ipcClient.invoke(IPCEventType.agentSettingsRegenerateToken, {}),
        addImportRoot: () => ipcClient.invoke(IPCEventType.agentSettingsAddImportRoot, {}),
        getQuickState: () => ipcClient.invoke(IPCEventType.agentQuickState, {}),
        quickToggle: (patch: AgentQuickTogglePatch) => ipcClient.invoke(IPCEventType.agentQuickToggle, patch),
        onQuickStateChanged: (handler: (state: AgentQuickState) => void) =>
            ipcClient.onMessage(IPCEventType.agentQuickStateChanged, handler),
        copyConfig: (kind: AgentCopyConfigKind) => ipcClient.invoke(IPCEventType.agentCopyConfig, { kind }),
        exportSkill: () => ipcClient.invoke(IPCEventType.agentExportSkill, {}),
        revealExportedSkill: () => ipcClient.invoke(IPCEventType.agentRevealExportedSkill, {}),
        clientSetup: () => ipcClient.invoke(IPCEventType.agentClientSetup, {}),
        installSkill: (client: AgentClientId) => ipcClient.invoke(IPCEventType.agentInstallSkill, { client }),
        onActivity: (handler: (activity: AgentMainActivity) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceAgentActivity, handler),
    },
    agentBridge: agentBridgeBootstrap,
    projectTrust: {
        query: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.projectTrustQuery, { projectPath }),
        grant: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.projectTrustGrant, { projectPath }),
        revoke: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.projectTrustRevoke, { projectPath }),
        list: () => ipcClient.invoke(IPCEventType.projectTrustList, {}),
        forget: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.projectTrustForget, { projectPath }),
        prompt: () => ipcClient.invoke(IPCEventType.projectTrustPrompt, {}),
    },
    app: {
        launchSettings: (props: WindowProps[WindowAppType.Settings]) => ipcClient.invoke(IPCEventType.appLaunchSettings, { props }),
        onSettingsHighlight: (handler: (highlight: string) => void) =>
            ipcClient.onMessage(IPCEventType.settingsHighlight, (data) => handler(data.highlight)),
        countWorkspaceWindows: () => ipcClient.invoke(IPCEventType.appCountWorkspaceWindows, {}),
        requestWorkspaceView: (view: WorkspaceViewRequest) => ipcClient.invoke(IPCEventType.appRequestWorkspaceView, { view }),
        openExternal: (url: string) => ipcClient.invoke(IPCEventType.appOpenExternal, { url }),
        spellcheck: {
            configure: (sourceLocale: string, words: string[]) =>
                ipcClient.invoke(IPCEventType.spellcheckConfigure, { sourceLocale, words }),
            clear: () => ipcClient.invoke(IPCEventType.spellcheckClear, {}),
            getStatus: () => ipcClient.invoke(IPCEventType.spellcheckStatus, {}),
            check: (text: string, language: string) =>
                ipcClient.invoke(IPCEventType.spellcheckCheck, { text, language }),
            suggest: (word: string, language: string) =>
                ipcClient.invoke(IPCEventType.spellcheckSuggest, { word, language }),
            listInstalled: () => ipcClient.invoke(IPCEventType.spellcheckListInstalled, {}),
            listAvailable: () => ipcClient.invoke(IPCEventType.spellcheckListAvailable, {}),
            download: (code: string) => ipcClient.invoke(IPCEventType.spellcheckDownload, { code }),
            remove: (code: string) => ipcClient.invoke(IPCEventType.spellcheckRemove, { code }),
        },
        pickBackgroundImage: () => ipcClient.invoke(IPCEventType.appPickBackgroundImage, {}),
        readBackgroundImage: (file: string) => ipcClient.invoke(IPCEventType.appReadBackgroundImage, { file }),
        // The props go over. They used to be dropped here - the signature took them and the
        // call sent `{}` - so `packagePath` reached the wizard only from a main-process call
        // site, and any renderer trying to open the wizard on something got the first page.
        launchProjectWizard: (props: WindowProps[WindowAppType.ProjectWizard]) =>
            ipcClient.invoke(IPCEventType.projectWizardLaunch, props ?? {}) as Promise<RequestStatus<WindowCloseResults[WindowAppType.ProjectWizard]>>,
        promptServerTrust: (props: ServerTrustPromptProps) => ipcClient.invoke(IPCEventType.serverTrustPrompt, { props }),
        takeDeepLink: () => ipcClient.invoke(IPCEventType.appTakeDeepLink, {}),
        onDeepLink: (handler: (payload: { link: TeamDeepLink }) => void) =>
            ipcClient.onMessage(IPCEventType.appDeepLink, handler),
        state: {
            getGlobalState: <K extends GlobalStateKeys>(key: K) => ipcClient.invoke(IPCEventType.appGlobalStateGet, { key }) as Promise<RequestStatus<{value: GlobalStateValue<K>}>>,
            setGlobalState: <K extends GlobalStateKeys>(key: K, value: GlobalStateValue<K>) => ipcClient.invoke(IPCEventType.appGlobalStateSet, { key, value }) as Promise<RequestStatus<void>>,
            getAllGlobalState: () =>
                ipcClient.invoke(IPCEventType.appGlobalStateGetAll, {}) as Promise<RequestStatus<{ settings: Record<string, any> }>>,
            deleteGlobalState: (keys: string[]) =>
                ipcClient.invoke(IPCEventType.appGlobalStateDelete, { keys }) as Promise<RequestStatus<{ deleted: string[]; refused: string[] }>>,
            onGlobalStateChanged: (handler: (change: { key: GlobalStateKeys; value: any }) => void) =>
                ipcClient.onMessage(IPCEventType.appGlobalStateChanged, handler),
        },
        addRecentProject: (name: string, path: string) =>
            ipcClient.invoke(IPCEventType.appAddRecentProject, { name, path }) as Promise<RequestStatus<void>>,
        removeRecentProject: (path: string) =>
            ipcClient.invoke(IPCEventType.appRemoveRecentProject, { path }) as Promise<RequestStatus<void>>,
        revealRecentProject: (path: string) =>
            ipcClient.invoke(IPCEventType.appRevealRecentProject, { path }) as Promise<RequestStatus<void>>,
        trashRecentProject: (path: string) =>
            ipcClient.invoke(IPCEventType.appTrashRecentProject, { path }) as Promise<RequestStatus<void>>,
        /**
         * Hand the project's scripts folder to whatever the author edits with.
         *
         * The folder, with the file alongside it - a script resolves its types from the folder. See
         * `projectScriptAction.ts`.
         */
        openScript: (projectPath: string, scriptRef?: string, target?: ScriptOpenTargetId) =>
            ipcClient.invoke(IPCEventType.projectOpenScript, { projectPath, scriptRef, target }) as Promise<RequestStatus<void>>,
        /** Which editors this machine can open that folder in. */
        listScriptEditors: () =>
            ipcClient.invoke(IPCEventType.projectListScriptEditors, {}) as Promise<RequestStatus<ExternalScriptEditor[]>>,
        checkRecentProjects: () =>
            ipcClient.invoke(IPCEventType.appCheckRecentProjects, {}) as Promise<RequestStatus<{ missing: MissingRecentProject[] }>>,
        recentProjectIcons: () =>
            ipcClient.invoke(IPCEventType.appRecentProjectIcons, {}) as Promise<RequestStatus<{ icons: RecentProjectIcon[] }>>,
        getSystemPath: (name: "desktop" | "home") =>
            ipcClient.invoke(IPCEventType.appSystemPath, { name }) as Promise<RequestStatus<{ path: string }>>,
        exportDiagnostics: (defaultFileName: string, report: string) =>
            ipcClient.invoke(IPCEventType.appExportDiagnostics, { defaultFileName, report }),
        exportLogArchive: (defaultFileName: string, files: { name: string; content: string }[]) =>
            ipcClient.invoke(IPCEventType.appExportLogArchive, { defaultFileName, files }),
        openLogsFolder: () =>
            ipcClient.invoke(IPCEventType.appOpenLogsFolder, {}) as Promise<RequestStatus<void>>,
        openThirdPartyNotices: () =>
            ipcClient.invoke(IPCEventType.appOpenThirdPartyNotices, {}) as Promise<RequestStatus<void>>,
        openPrivacyNotice: () =>
            ipcClient.invoke(IPCEventType.appOpenPrivacyNotice, {}) as Promise<RequestStatus<void>>,
        openLicensingNotice: () =>
            ipcClient.invoke(IPCEventType.appOpenLicensingNotice, {}) as Promise<RequestStatus<void>>,
        probeDownloadSource: (url: string) =>
            ipcClient.invoke(IPCEventType.appProbeDownloadSource, { url }),
        getCacheInventory: () =>
            ipcClient.invoke(IPCEventType.appCacheInventory, {}),
        clearCaches: (ids: string[]) =>
            ipcClient.invoke(IPCEventType.appCacheClear, { ids }),
        exportSettings: (defaultFileName: string, content: string) =>
            ipcClient.invoke(IPCEventType.appExportSettings, { defaultFileName, content }),
        importSettings: () =>
            ipcClient.invoke(IPCEventType.appImportSettings, {}),
        exportLibraryItems: (kind: LibraryExchangeKind, defaultFileName: string, content: string) =>
            ipcClient.invoke(IPCEventType.appExportLibraryItems, { kind, defaultFileName, content }),
        importLibraryItems: (kind: LibraryExchangeKind) =>
            ipcClient.invoke(IPCEventType.appImportLibraryItems, { kind }),
        update: {
            getState: () => ipcClient.invoke(IPCEventType.appUpdateGetState, {}),
            check: () => ipcClient.invoke(IPCEventType.appUpdateCheck, {}),
            download: () => ipcClient.invoke(IPCEventType.appUpdateDownload, {}),
            install: () => ipcClient.invoke(IPCEventType.appUpdateInstall, {}),
            cancel: () => ipcClient.invoke(IPCEventType.appUpdateCancel, {}),
            onStateChanged: (handler: (state: UpdateState) => void) =>
                ipcClient.onMessage(IPCEventType.appUpdateStateChanged, (data) => handler(data.state)),
        },
    },

    devMode: {
        launch: (projectPath: string, entry: DevModeEntry, options?: { agent?: boolean; agentClient?: string; agentHidden?: boolean }) =>
            ipcClient.invoke(IPCEventType.devModeLaunch, {
                projectPath,
                entry,
                ...(options?.agent ? { agent: true } : {}),
                ...(options?.agent && options.agentClient ? { agentClient: options.agentClient } : {}),
                ...(options?.agent && options.agentHidden ? { agentHidden: true } : {}),
            }) as Promise<RequestStatus<{ status: DevModeStatus }>>,
        takeOverFromAgent: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeAgentTakeOver, { projectPath }) as Promise<RequestStatus<{ takenOver: boolean }>>,
        onAgentTakenOver: (handler: (payload: { projectPath: string }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeAgentTakenOver, handler),
        handBackToAgent: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeAgentHandBack, { projectPath }) as Promise<RequestStatus<{ handedBack: boolean }>>,
        onAgentHandedBack: (handler: (payload: { projectPath: string }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeAgentHandedBack, handler),
        endAgentTakeover: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeAgentTakeoverEnd, { projectPath }) as Promise<RequestStatus<{ ended: boolean }>>,
        reveal: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeReveal, { projectPath }) as Promise<RequestStatus<{ revealed: boolean }>>,
        stop: (projectPath: string, options?: { agent?: boolean }) =>
            ipcClient.invoke(IPCEventType.devModeStop, { projectPath, ...(options?.agent ? { agent: true } : {}) }) as Promise<RequestStatus<{ status: DevModeStatus }>>,
        reload: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeReload, { projectPath }) as Promise<RequestStatus<{ status: DevModeStatus }>>,
        getStatus: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.devModeGetStatus, { projectPath }) as Promise<RequestStatus<{ status: DevModeStatus; agentHeld: boolean }>>,
        getWindowScaleOptions: (
            design: { width: number; height: number },
            chrome: { width: number; height: number },
        ) =>
            ipcClient.invoke(IPCEventType.devModeWindowScaleOptions, { design, chrome }) as Promise<RequestStatus<{ scales: number[] }>>,
        setStageSize: (
            width: number,
            height: number,
            chrome: { width: number; height: number },
        ) =>
            ipcClient.invoke(IPCEventType.devModeWindowSetStageSize, { width, height, chrome }) as Promise<RequestStatus<void>>,
        getFullscreen: () =>
            ipcClient.invoke(IPCEventType.devModeFullscreenGet, {}) as Promise<RequestStatus<{ isFullscreen: boolean }>>,
        setFullscreen: (fullscreen: boolean) =>
            ipcClient.invoke(IPCEventType.devModeFullscreenSet, { fullscreen }) as Promise<RequestStatus<void>>,
        onFullscreenChanged: (handler: (payload: { isFullscreen: boolean }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeFullscreenChanged, handler),
        getWindowFocused: () =>
            ipcClient.invoke(IPCEventType.devModeWindowFocusGet, {}) as Promise<RequestStatus<{ isFocused: boolean }>>,
        readProcessMemory: () =>
            ipcClient.invoke(IPCEventType.devModeProcessMemory, {}) as Promise<RequestStatus<{
                reading: GameProcessMemoryReading;
            }>>,
        onWindowFocusChanged: (handler: (payload: { isFocused: boolean }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeWindowFocusChanged, handler),
        saveScreenshot: (projectRef: DevModeSaveProjectRef) =>
            ipcClient.invoke(IPCEventType.devModeScreenshotSave, { projectRef }) as Promise<RequestStatus<BlueprintScreenshotResult>>,
        openScreenshotsFolder: (projectRef: DevModeSaveProjectRef) =>
            ipcClient.invoke(IPCEventType.devModeScreenshotOpenFolder, { projectRef }) as Promise<RequestStatus<BlueprintOpenScreenshotsResult>>,
        captureStage: (request: StageCaptureRequest) =>
            ipcClient.invoke(IPCEventType.devModeStageCapture, request) as Promise<RequestStatus<{ picture: string | null }>>,
        onCloseRequested: (handler: () => Promise<RequestStatus<{ allow: boolean }>>) =>
            ipcClient.onRequest(IPCEventType.devModeWindowCloseRequested, handler),
        agentControl: (projectPath: string, action: DevModeAgentAction) =>
            ipcClient.invoke(IPCEventType.devModeAgentControl, { projectPath, action }) as Promise<RequestStatus<DevModeAgentResult>>,
        onAgentDrive: (handler: (payload: { action: DevModeAgentAction }) => Promise<RequestStatus<DevModeAgentResult>>) =>
            ipcClient.onRequest(IPCEventType.devModeAgentDrive, handler),
        onAgentHoldChanged: (handler: (payload: { held: boolean; client?: string; takenOver?: boolean }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeAgentHoldChanged, handler),
        onPayloadUpdate: (handler: (payload: { bundle: DevModeBundle }) => void) =>
            ipcClient.onMessage(IPCEventType.devModePayloadUpdate, handler),
        onControlReload: (handler: (payload: { revision: number }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeControlReload, handler),
        onControlStartStory: (
            handler: (payload: {
                token: number;
                storyId: string;
                sceneId: string;
                startBlockId?: string;
                snapshotId?: string;
            }) => void,
        ) => ipcClient.onMessage(IPCEventType.devModeControlStartStory, handler),
        onControlError: (handler: (payload: { message: string }) => void) =>
            ipcClient.onMessage(IPCEventType.devModeControlError, handler),
        onConsoleLog: (handler: (payload: DevModeConsoleLogPayload) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceDevModeConsoleLog, handler),
        onBlueprintDebugEvent: (handler: (event: BlueprintDebugEvent) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceBlueprintDebugEvent, handler),
        forwardBlueprintDebugEvent: (payload: DevModeBlueprintDebugEventPayload) =>
            ipcClient.send(IPCEventType.devModeForwardBlueprintDebugEvent, payload),
        forwardStoryRow: (payload: DevModeStoryRowPayload) =>
            ipcClient.send(IPCEventType.devModeForwardStoryRow, payload),
        onStoryRowHighlight: (handler: (payload: DevModeStoryRowHighlight) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceStoryRowHighlight, handler),
        openStoryRowInWorkspace: (payload: DevModeStoryRowOpenPayload) =>
            ipcClient.invoke(IPCEventType.devModeOpenStoryRowInWorkspace, payload) as Promise<RequestStatus<void>>,
        onStoryRowOpen: (handler: (payload: DevModeStoryRowOpenRequest) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceStoryRowOpen, handler),
        /** Take a picture of this Dev Mode window and hand it to the project's workspace as a playtest note. */
        sendPlaytestFeedback: (payload: DevModePlaytestFeedbackRequest) =>
            ipcClient.invoke(IPCEventType.devModePlaytestFeedback, payload) as Promise<RequestStatus<void>>,
        /** A playtest note's picture arrived from Dev Mode. Workspace side. */
        onPlaytestFeedback: (handler: (payload: WorkspacePlaytestFeedback) => void) =>
            ipcClient.onMessage(IPCEventType.workspacePlaytestFeedback, handler),
        resolveWeatherClip: (spec: WeatherBakeSpec, attempt: string) =>
            ipcClient.invoke(IPCEventType.devModeResolveWeatherClip, { spec, attempt }) as Promise<RequestStatus<{ url: string }>>,
        resolveAssetUrl: (assetId: string, assetType?: string) =>
            ipcClient.invoke(IPCEventType.devModeResolveAssetUrl, { assetId, assetType }) as Promise<RequestStatus<{ url: string }>>,
        resolveImageAssetUrl: (assetId: string) =>
            ipcClient.invoke(IPCEventType.devModeResolveImageAssetUrl, { assetId }) as Promise<RequestStatus<{ url: string }>>,
        resolveAllAssetUrls: () =>
            ipcClient.invoke(IPCEventType.devModeResolveAllAssetUrls, {}) as Promise<RequestStatus<AssetUrlDirectory>>,
        openBlueprintInWorkspace: (payload: PreviewStudioBlueprintOpenPayload & { projectPath: string }) =>
            ipcClient.invoke(IPCEventType.devModeOpenBlueprintInWorkspace, payload) as Promise<RequestStatus<void>>,
        save: {
            write: (
                projectRef: DevModeSaveProjectRef,
                id: string,
                savedGame: unknown,
                capture?: string,
                metadata?: unknown,
                compatibility?: SaveCompatibilityStamp,
                playtimeSeconds?: number,
            ) =>
                ipcClient.invoke(IPCEventType.devModeSaveWrite, {
                    projectRef,
                    id,
                    savedGame,
                    capture,
                    metadata,
                    compatibility,
                    playtimeSeconds,
                }) as Promise<RequestStatus<void>>,
            read: (projectRef: DevModeSaveProjectRef, id: string) =>
                ipcClient.invoke(IPCEventType.devModeSaveRead, { projectRef, id }) as Promise<RequestStatus<{ record: DevModeSaveRecord | null }>>,
            listIds: (projectRef: DevModeSaveProjectRef) =>
                ipcClient.invoke(IPCEventType.devModeSaveListIds, { projectRef }) as Promise<RequestStatus<{ ids: string[] }>>,
            listHeaders: (projectRef: DevModeSaveProjectRef) =>
                ipcClient.invoke(IPCEventType.devModeSaveListHeaders, { projectRef }) as Promise<RequestStatus<{ headers: DevModeSaveHeader[] }>>,
            readPreview: (projectRef: DevModeSaveProjectRef, id: string) =>
                ipcClient.invoke(IPCEventType.devModeSaveReadPreview, { projectRef, id }) as Promise<RequestStatus<{ capture: string | null }>>,
            delete: (projectRef: DevModeSaveProjectRef, id: string) =>
                ipcClient.invoke(IPCEventType.devModeSaveDelete, { projectRef, id }) as Promise<RequestStatus<{ deleted: boolean }>>,
        },
        // Clear every Dev Mode save slot and the persistence store for one project. The recovery
        // path when the author's own game poisons that state and crashes on launch.
        resetData: (projectRef: DevModeSaveProjectRef) =>
            ipcClient.invoke(IPCEventType.devModeDataReset, { projectRef }) as Promise<RequestStatus<void>>,
    },

    preview: {
        launch: (projectPath: string, entry: GameRuntimeLaunchEntry) =>
            ipcClient.invoke(IPCEventType.previewLaunch, { projectPath, entry }) as Promise<RequestStatus<{ status: PreviewStatus }>>,
        stop: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.previewStop, { projectPath }) as Promise<RequestStatus<{ status: PreviewStatus }>>,
        getStatus: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.previewGetStatus, { projectPath }) as Promise<RequestStatus<{ status: PreviewStatus }>>,
        // Clear the Preview save slots and persistence file. Refuses in the main process while a
        // preview for the project is running.
        resetData: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.previewResetData, { projectPath }) as Promise<RequestStatus<void>>,
    },

    /**
     * Game processes owned by a test run.
     *
     * No `getStatus`, unlike `preview`: everything a test needs to know arrives on `onEvent`, in
     * order. A polled status cannot tell the two exits a test cares about apart - the author closing
     * the window and the process dying - which is the reason this namespace exists next to `preview`
     * rather than inside it. A launch that is refused (frozen workspace, a session already running,
     * a failed compile) still resolves successfully, carrying `{ok:false, reason}`.
     */
    gameTest: {
        launch: (request: GameTestLaunchRequest) =>
            ipcClient.invoke(IPCEventType.gameTestLaunch, request) as Promise<RequestStatus<GameTestLaunchResult>>,
        stop: (projectPath: string, sessionId: string) =>
            ipcClient.invoke(IPCEventType.gameTestStop, { projectPath, sessionId }) as Promise<RequestStatus<void>>,
        sendCommand: (projectPath: string, sessionId: string, command: GameTestCommand) =>
            ipcClient.invoke(IPCEventType.gameTestSendCommand, { projectPath, sessionId, command }) as
                Promise<RequestStatus<{ delivered: boolean }>>,
        onEvent: (handler: (payload: GameTestEventPayload) => void) =>
            ipcClient.onMessage(IPCEventType.workspaceGameTestEvent, handler),
    },

    /**
     * Version control. Reads, the writes that produce a revision (`initRepository`, `commit`,
     * `checkpoint`), and `restoreRevision` - the only one that overwrites the author's files.
     * Merge, which is the write that needs a conflict story, is still deliberately absent.
     * Blobs arrive base64-encoded - decode at the call site that needs bytes.
     */
    vcs: {
        /** Ask first: VCS is optional and absent on macOS Intel / Windows ARM64. */
        getAvailability: () =>
            ipcClient.invoke(IPCEventType.vcsGetAvailability, {}) as Promise<RequestStatus<VcsAvailability>>,
        isRepository: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsIsRepository, { projectPath }) as Promise<RequestStatus<{ isRepository: boolean }>>,
        getInfo: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetInfo, { projectPath }) as Promise<RequestStatus<VcsRepositoryInfo>>,
        /** Creates `.lore/` in the project and commits it. The author's decision, never Studio's. */
        initRepository: (projectPath: string, options?: VcsInitOptions) =>
            ipcClient.invoke(IPCEventType.vcsInitRepository, { projectPath, options }) as Promise<RequestStatus<VcsRepositoryInfo>>,
        /**
         * Scans the working tree. On demand only: the scan records newly found
         * directories into staged state, so polling it invents deletions (§4.17).
         */
        getStatus: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetStatus, { projectPath }) as Promise<RequestStatus<VcsStatus>>,
        /**
         * Flushes the renderer's pending saves, stages, commits, and forces Lore's
         * stores to disk before answering. Slow by nature; await it and show the error.
         */
        commit: (projectPath: string, options?: VcsCommitOptions) =>
            ipcClient.invoke(IPCEventType.vcsCommit, { projectPath, options }) as Promise<RequestStatus<VcsCommitResult>>,
        /** Same pipeline, labelled a checkpoint. `revision: null` = nothing to record. */
        checkpoint: (projectPath: string, reason: VcsCheckpointReason) =>
            ipcClient.invoke(IPCEventType.vcsCheckpoint, { projectPath, reason }) as Promise<RequestStatus<{ revision: VcsCommitResult | null }>>,
        /**
         * Write one revision's content over the working tree and record it as a new revision.
         *
         * The only call here that touches the author's files. It checkpoints first (and aborts if
         * it cannot), and it never removes a revision - `#12` restored at `#61` produces `#62`.
         * The caller must leave any revision view and re-read every document afterwards.
         */
        restoreRevision: (projectPath: string, revision: RevisionId, options?: VcsRestoreOptions) =>
            ipcClient.invoke(IPCEventType.vcsRestoreRevision, { projectPath, revision, options }) as Promise<RequestStatus<VcsRestoreResult>>,
        /**
         * `includeDetails` costs one call per revision; leave it off unless the details
         * are shown. One call carries the kind, message, timestamp and author together.
         */
        getHistory: (projectPath: string, limit?: number, includeDetails?: boolean) =>
            ipcClient.invoke(IPCEventType.vcsGetHistory, { projectPath, limit, includeDetails }) as Promise<RequestStatus<{ entries: VcsHistoryEntry[] }>>,
        readBlob: (projectPath: string, revision: RevisionId, path: string) =>
            ipcClient.invoke(IPCEventType.vcsReadBlob, { projectPath, revision, path }) as Promise<RequestStatus<{ contentBase64: string }>>,
        /** The same file on disk now. `refusal` = it is real and too large to hand over. */
        readWorkingFile: (projectPath: string, path: string) =>
            ipcClient.invoke(IPCEventType.vcsReadWorkingFile, { projectPath, path }) as Promise<RequestStatus<VcsWorkingFileRead>>,
        /** Every document at one revision in one round trip; `contentBase64: null` = absent there. */
        readRevisionDocuments: (projectPath: string, revision: RevisionId, paths?: string[]) =>
            ipcClient.invoke(IPCEventType.vcsReadRevisionDocuments, { projectPath, revision, paths }) as Promise<RequestStatus<{ documents: { path: string; contentBase64: string | null }[] }>>,
        getChangedPaths: (projectPath: string, from: RevisionId, to: RevisionId) =>
            ipcClient.invoke(IPCEventType.vcsGetChangedPaths, { projectPath, from, to }) as Promise<RequestStatus<{ paths: string[] }>>,
        /** Changes between two revisions. Cached in main - sound only because revisions are immutable. */
        diffRevisions: (projectPath: string, from: RevisionId, to: RevisionId) =>
            ipcClient.invoke(IPCEventType.vcsDiffRevisions, { projectPath, from, to }) as Promise<RequestStatus<VcsRevisionDiffResult>>,
        /** Changes since the last version. Never cached, and never on a timer - it scans (docs §4.17). */
        diffWorkingTree: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsDiffWorkingTree, { projectPath }) as Promise<RequestStatus<VcsWorkingTreeDiffResult>>,
        getThreeWay: (projectPath: string, mine: RevisionId, theirs: RevisionId, path: string) =>
            ipcClient.invoke(IPCEventType.vcsGetThreeWay, { projectPath, mine, theirs, path }) as Promise<RequestStatus<VcsThreeWayResult>>,
        getMergeBase: (projectPath: string, a: RevisionId, b: RevisionId) =>
            ipcClient.invoke(IPCEventType.vcsGetMergeBase, { projectPath, a, b }) as Promise<RequestStatus<{ base?: RevisionId }>>,
        /** Is a merge open here? Repository state, so ask on project open, not only after a sync. */
        getMergeState: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetMergeState, { projectPath }) as Promise<RequestStatus<VcsMergeState>>,
        /**
         * Tier two: the three-way merge of ONE conflicted document, change by change.
         *
         * Reads the three copies the merge left beside the file; records nothing. `blocked` set
         * means this path stays at tier one and says why - not every document can be settled this
         * way, and the difference has to be visible rather than a missing control.
         */
        getMergeDocument: (projectPath: string, path: string) =>
            ipcClient.invoke(IPCEventType.vcsGetMergeDocument, { projectPath, path }) as Promise<RequestStatus<VcsMergeDocument>>,
        /** Settles paths; records nothing. `mine`/`theirs` rewrite the working tree - re-read them. */
        resolveConflicts: (projectPath: string, paths: string[], choice: VcsConflictChoice) =>
            ipcClient.invoke(IPCEventType.vcsResolveConflicts, { projectPath, paths, choice }) as Promise<RequestStatus<VcsMergeResolveResult>>,
        /** Takes one side per path AND commits, as one act. Writes files: re-read afterwards. */
        completeMerge: (projectPath: string, decisions: VcsMergeDecision[], options?: VcsCommitOptions) =>
            ipcClient.invoke(IPCEventType.vcsCompleteMerge, { projectPath, decisions, options }) as Promise<RequestStatus<VcsMergeCompletion>>,
        unresolveConflicts: (projectPath: string, paths: string[]) =>
            ipcClient.invoke(IPCEventType.vcsUnresolveConflicts, { projectPath, paths }) as Promise<RequestStatus<VcsMergeResolveResult>>,
        /** Merges these paths again, discarding the working-tree bytes for them. */
        restartConflicts: (projectPath: string, paths: string[]) =>
            ipcClient.invoke(IPCEventType.vcsRestartConflicts, { projectPath, paths }) as Promise<RequestStatus<VcsMergeState>>,
        /** Full rollback to before the merge (measured). Re-read every document afterwards. */
        abortMerge: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsAbortMerge, { projectPath }) as Promise<RequestStatus<VcsMergeState>>,
        /** Local read - no socket. Null means the project has no server. */
        getRemote: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetRemote, { projectPath }) as Promise<RequestStatus<{ url: string | null }>>,
        /** Local write - does NOT contact the server. `null` disconnects. */
        setRemote: (projectPath: string, url: string | null) =>
            ipcClient.invoke(IPCEventType.vcsSetRemote, { projectPath, url }) as Promise<RequestStatus<{ url: string | null }>>,
        /** Goes to the network; ~2s when nothing answers. On demand only, never on a timer. */
        getSyncState: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetSyncState, { projectPath }) as Promise<RequestStatus<VcsSyncState>>,
        /** Local read - no socket. `session` null means this project uses no sign-in there. */
        getServerSession: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsGetServerSession, { projectPath }) as Promise<RequestStatus<VcsProjectServerSession>>,
        /** Raises Studio's own sign-in question for this project; the answer is recorded by the host. */
        useServerSession: (projectPath: string, remoteOrigin?: string) =>
            ipcClient.invoke(
                IPCEventType.vcsUseServerSession,
                remoteOrigin === undefined ? { projectPath } : { projectPath, remoteOrigin },
            ) as Promise<RequestStatus<VcsProjectServerSession>>,
        /** Changes the machine's trust store. Only a certificate Studio wrote is eligible. */
        trustAuthority: (certificatePath: string) =>
            ipcClient.invoke(IPCEventType.vcsTrustAuthority, { certificatePath }) as Promise<RequestStatus<{ installed: boolean; output: string }>>,
        signOut: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsSignOut, { projectPath }) as Promise<RequestStatus<{ session: null }>>,
        /** Goes to the network. Reads one address and says what is behind it. */
        probeServer: (address: string) =>
            ipcClient.invoke(IPCEventType.vcsProbeServer, { address }) as Promise<RequestStatus<VcsServerProbe>>,
        /** Local read, and no project: servers belong to the machine. */
        listServers: () =>
            ipcClient.invoke(IPCEventType.vcsListServers, {}) as Promise<RequestStatus<{ servers: VcsServerSession[] }>>,
        /** Goes to the network. Both addresses may be empty: the token usually carries them. */
        addServer: (authUrl: string, remoteUrl: string, token: string, description?: VcsServerDescription) =>
            ipcClient.invoke(IPCEventType.vcsAddServer, { authUrl, remoteUrl, token, description }) as Promise<RequestStatus<VcsAddServerOutcome>>,
        /** Goes to the network. Records what the server says it is; changes no sign-in. */
        refreshServer: (remoteOrigin: string) =>
            ipcClient.invoke(IPCEventType.vcsRefreshServer, { remoteOrigin }) as Promise<RequestStatus<{ servers: VcsServerSession[] }>>,
        forgetServer: (remoteOrigin: string) =>
            ipcClient.invoke(IPCEventType.vcsForgetServer, { remoteOrigin }) as Promise<RequestStatus<{ servers: VcsServerSession[] }>>,
        /**
         * Goes to the network, carrying no token because this is where one comes from.
         * The password reaches the main process and is kept by neither side.
         */
        signInWithPassword: (authUrl: string, username: string, password: string, code?: string) =>
            ipcClient.invoke(IPCEventType.vcsSignInWithPassword, code === undefined ? { authUrl, username, password } : { authUrl, username, password, code }) as Promise<RequestStatus<VcsPasswordSignInOutcome>>,
        signInWithBrowser: (authUrl: string) =>
            ipcClient.invoke(IPCEventType.vcsSignInWithBrowser, { authUrl }) as Promise<RequestStatus<VcsBrowserSignInOutcome>>,
        completeBrowserSignIn: (callbackUrl: string) =>
            ipcClient.invoke(IPCEventType.vcsCompleteBrowserSignIn, { callbackUrl }) as Promise<RequestStatus<{ outcome: VcsBrowserCallbackOutcome }>>,
        startDeviceSignIn: (authUrl: string) =>
            ipcClient.invoke(IPCEventType.vcsStartDeviceSignIn, { authUrl }) as Promise<RequestStatus<VcsDeviceSignInStart>>,
        finishDeviceSignIn: () =>
            ipcClient.invoke(IPCEventType.vcsFinishDeviceSignIn, {}) as Promise<RequestStatus<VcsBrowserSignInOutcome>>,
        cancelDeviceSignIn: () =>
            ipcClient.invoke(IPCEventType.vcsCancelDeviceSignIn, {}) as Promise<RequestStatus<Record<string, never>>>,
        /**
         * Put this project on to a server: register it, connect it, send it.
         *
         * **Goes to the network three times and writes on both ends.** Slow, and the
         * only call here that changes what a server holds AND what this project's
         * config says in one press.
         */
        publishProject: (projectPath: string, remoteOrigin: string, name: string) =>
            ipcClient.invoke(IPCEventType.vcsPublishProject, { projectPath, remoteOrigin, name }) as Promise<RequestStatus<VcsPublishOutcome>>,
        /** Local, and no project: two plain file reads over the machine's own history. */
        listLocalRepositories: () =>
            ipcClient.invoke(IPCEventType.vcsListLocalRepositories, {}) as Promise<RequestStatus<{ repositories: VcsLocalRepository[] }>>,
        detachRecentProject: (path: string) =>
            ipcClient.invoke(IPCEventType.vcsDetachRecentProject, { path }) as Promise<RequestStatus<void>>,
        push: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsPush, { projectPath }) as Promise<RequestStatus<VcsPushResult>>,
        /** Writes the working tree: re-read every document once this resolves. */
        sync: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.vcsSync, { projectPath }) as Promise<RequestStatus<VcsSyncResult>>,
        /** Destination must be an empty (or missing) folder. */
        clone: (url: string, destination: string) =>
            ipcClient.invoke(IPCEventType.vcsClone, { url, destination }) as Promise<RequestStatus<{ root: string; branch: string; fileCount: number }>>,
    },

    /**
     * The Team protocol: what a server can be asked, and how it says something happened.
     *
     * Five entries, and it stays five. `call` names a method the server declared it
     * serves - the names are in `@shared/types/team` - and the parameters and the answer
     * are that method's business rather than this file's. Every screen that reads a
     * server goes through `lib/team`, which types both ends of one call in one place.
     *
     * `onEvent` is the half the old API could not do at all. A server pushes on a topic
     * this window subscribed to, so a comment somebody else wrote appears without anybody
     * reopening anything.
     *
     * The token never comes near here. It stays sealed in the main process, which is what
     * makes a call, and what crosses back is the answer.
     */
    team: {
        /** Open a session with one server. Answers with where it stands, not when it is ready. */
        open: (remoteOrigin: string) =>
            ipcClient.invoke(IPCEventType.teamOpen, { remoteOrigin }) as Promise<RequestStatus<TeamConnection>>,
        /** Where every server Studio knows about stands. Local: opens nothing. */
        connections: () =>
            ipcClient.invoke(IPCEventType.teamConnections, {}) as Promise<RequestStatus<{ connections: TeamConnection[] }>>,
        /** Goes to the server, over the session. Opens one first if there is none. */
        call: (remoteOrigin: string, method: string, params?: unknown) =>
            ipcClient.invoke(IPCEventType.teamCall, { remoteOrigin, method, params }) as Promise<RequestStatus<TeamCallOutcome>>,
        /** Ask to be told about a topic. Held for this window, and dropped when it closes. */
        subscribe: (remoteOrigin: string, topic: string) =>
            ipcClient.invoke(IPCEventType.teamSubscribe, { remoteOrigin, topic }) as Promise<RequestStatus<TeamSubscribeOutcome>>,
        unsubscribe: (remoteOrigin: string, topic: string) =>
            ipcClient.invoke(IPCEventType.teamUnsubscribe, { remoteOrigin, topic }) as Promise<RequestStatus<void>>,
        /** Something happened on a topic this window asked about. */
        onEvent: (handler: (message: TeamEventMessage) => void) =>
            ipcClient.onMessage(IPCEventType.teamEvent, handler),
        /** A session opened, dropped, or was refused. Sent to every window. */
        onConnectionChanged: (handler: (payload: { connection: TeamConnection }) => void) =>
            ipcClient.onMessage(IPCEventType.teamConnectionChanged, handler),
        /**
         * Move a file between this project and a server, or ask how far one has got.
         *
         * ⚠ Names a path; never carries a byte. The reading, the writing and the connection all
         * happen in the main process - see `@shared/types/teamTransfer`.
         */
        transfer: (request: TeamTransferRequest) =>
            ipcClient.invoke(IPCEventType.teamTransfer, request) as Promise<RequestStatus<TeamTransferOutcome>>,
        /**
         * Back Studio's settings up to a server, or read them back. Settings and the launcher only;
         * the document is composed and checked here, and only carried by the main process.
         */
        studioConfig: (request: TeamStudioConfigRequest) =>
            ipcClient.invoke(IPCEventType.teamStudioConfig, request) as Promise<RequestStatus<TeamStudioConfigOutcome>>,
        /** An account's avatar, as a `data:` URL, or null. `path` is the profile's `avatarUrl`. */
        avatar: (remoteOrigin: string, path: string) =>
            ipcClient.invoke(IPCEventType.teamAvatar, { remoteOrigin, path }) as Promise<RequestStatus<{ dataUrl: string | null }>>,
        /**
         * Put one artifact of this project's last build on its server. Names a path; the main
         * process holds it to the artifacts the last build recorded and does the reading.
         */
        uploadBuild: (request: TeamUploadBuildRequest) =>
            ipcClient.invoke(IPCEventType.teamUploadBuild, request) as Promise<RequestStatus<{ build: TeamBuild }>>,
        /** How far an upload this window started has got. */
        onUploadProgress: (handler: (payload: { artifact: string; sent: number; total: number }) => void) =>
            ipcClient.onMessage(IPCEventType.teamUploadProgress, handler),
        /** Put one picture (a `data:` URL) beside this project's comments on its server. */
        uploadAttachment: (remoteOrigin: string, projectId: string, dataUrl: string) =>
            ipcClient.invoke(IPCEventType.teamUploadAttachment, { remoteOrigin, projectId, dataUrl }) as Promise<RequestStatus<{ attachment: TeamAttachment; url: string }>>,
    },

    gameBuild: {
        start: (projectPath: string, entry: GameRuntimeLaunchEntry, request: GameBuildRequest) =>
            ipcClient.invoke(IPCEventType.gameBuildStart, { projectPath, entry, request }) as Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>,
        cancel: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.gameBuildCancel, { projectPath }) as Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>,
        getStatus: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.gameBuildGetStatus, { projectPath }) as Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>,
        selectOutputDir: (defaultPath?: string) =>
            ipcClient.invoke(IPCEventType.gameBuildSelectOutputDir, { defaultPath }) as Promise<RequestStatus<{ path: string | null }>>,
        preflight: (projectPath: string, request: GameBuildRequest) =>
            ipcClient.invoke(IPCEventType.gameBuildPreflight, { projectPath, request }) as Promise<RequestStatus<{ findings: BuildPreflightFinding[] }>>,
        exportPatch: (projectPath: string, entry: GameRuntimeLaunchEntry, request: GamePatchExportRequest) =>
            ipcClient.invoke(IPCEventType.gameBuildExportPatch, { projectPath, entry, request }) as Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>,
        selectPatchFile: (defaultPath?: string) =>
            ipcClient.invoke(IPCEventType.gameBuildSelectPatchFile, { defaultPath }) as Promise<RequestStatus<{ path: string | null }>>,
        selectPatchBaseline: (defaultPath?: string) =>
            ipcClient.invoke(IPCEventType.gameBuildSelectPatchBaseline, { defaultPath }) as Promise<RequestStatus<{ path: string | null }>>,
        readLastRun: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.gameBuildReadLastRun, { projectPath }) as Promise<RequestStatus<{ run: LastGameBuildRun | null }>>,
        revealOutput: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.gameBuildRevealOutput, { projectPath }) as Promise<RequestStatus<{ revealed: boolean }>>,
        readPatchBaseline: (path: string) =>
            ipcClient.invoke(IPCEventType.gameBuildReadPatchBaseline, { path }) as Promise<RequestStatus<{
                appTagId: string | null;
                productName: string | null;
                version: string | null;
                builtAt: string | null;
                acceptsPatches: boolean;
            }>>,
    },

    /**
     * The project's distribution key. Minting is the only operation - nothing
     * reads it back, because the project manifest already holds it and no screen
     * ever shows it.
     */
    distribution: {
        createKey: () =>
            ipcClient.invoke(IPCEventType.distributionCreateKey, {}) as Promise<RequestStatus<{ key: string }>>,
    },

    /**
     * The machine's code-signing credential vault. Nothing here returns a
     * password: `import` sends the plain secrets up once and everything else
     * deals in the redacted credential.
     */
    signing: {
        list: () =>
            ipcClient.invoke(IPCEventType.signingList, {}) as Promise<RequestStatus<{ credentials: SigningCredential[] }>>,
        /** `input` holds plain passwords. Do not log it or keep it after the call. */
        import: (input: SigningCredentialImport) =>
            ipcClient.invoke(IPCEventType.signingImport, { input }) as Promise<RequestStatus<{ credential: SigningCredential }>>,
        remove: (id: string) =>
            ipcClient.invoke(IPCEventType.signingRemove, { id }) as Promise<RequestStatus<{ removed: boolean }>>,
        inspect: (id: string) =>
            ipcClient.invoke(IPCEventType.signingInspect, { id }) as Promise<RequestStatus<SigningInspectResult>>,
        /** `storePassword` is plain text. Do not log it or keep it after the call. */
        keystoreAliases: (file: string, storePassword: string) =>
            ipcClient.invoke(IPCEventType.signingKeystoreAliases, { file, storePassword }) as Promise<RequestStatus<{ aliases: string[] }>>,
        /** The code-signing identities in this Mac's keychains; empty on other hosts. */
        macIdentities: () =>
            ipcClient.invoke(IPCEventType.signingMacIdentities, {}) as Promise<RequestStatus<{ identities: MacSigningIdentity[] }>>,
        /** Generate a Player publisher key, saving a backup where the author picks. `null` when cancelled. */
        generatePlayerKey: (label: string) =>
            ipcClient.invoke(IPCEventType.signingGeneratePlayerKey, { label }) as Promise<RequestStatus<{ credential: SigningCredential | null }>>,
    },

    /**
     * Plugin build-config secrets, in the same machine vault. The value goes up
     * once and a handle comes back; there is no way to read a value back out.
     */
    pluginBuildSecret: {
        /** `value` is plain text. Do not log it or keep it after the call. */
        set: (value: string, handle?: string) =>
            ipcClient.invoke(IPCEventType.pluginBuildSecretSet, { value, handle }) as Promise<
                RequestStatus<{ handle: string; available: boolean }>
            >,
        /** False means "set, but not on this machine" as well as "never set". */
        available: (handle: string) =>
            ipcClient.invoke(IPCEventType.pluginBuildSecretAvailable, { handle }) as Promise<
                RequestStatus<{ available: boolean }>
            >,
    },

    blueprintPersistence: {
        getAll: (projectRef: BlueprintPersistenceProjectRef) =>
            ipcClient.invoke(IPCEventType.blueprintPersistenceGetAll, { projectRef }) as Promise<RequestStatus<{ values: Record<string, unknown> }>>,
        getValue: (projectRef: BlueprintPersistenceProjectRef, key: string) =>
            ipcClient.invoke(IPCEventType.blueprintPersistenceGetValue, { projectRef, key }) as Promise<RequestStatus<{ value: unknown }>>,
        setValue: (projectRef: BlueprintPersistenceProjectRef, key: string, value: unknown) =>
            ipcClient.invoke(IPCEventType.blueprintPersistenceSetValue, { projectRef, key, value }) as Promise<RequestStatus<void>>,
        removeValue: (projectRef: BlueprintPersistenceProjectRef, key: string) =>
            ipcClient.invoke(IPCEventType.blueprintPersistenceRemoveValue, { projectRef, key }) as Promise<RequestStatus<void>>,
    },

    blueprintNetwork: {
        fetch: (projectPath: string, request: BlueprintNetworkFetchRequest) =>
            ipcClient.invoke(IPCEventType.blueprintNetworkFetch, { projectPath, request }) as Promise<
                RequestStatus<{ result: BlueprintNetworkFetchResult }>
            >,
    },

    blueprintPointer: {
        move: (request: BlueprintPointerMoveRequest) =>
            ipcClient.invoke(IPCEventType.blueprintPointerMove, { request }) as Promise<
                RequestStatus<{ result: BlueprintPointerMoveResult }>
            >,
    },

    blueprintExternalLink: {
        open: (request: BlueprintOpenExternalRequest) =>
            ipcClient.invoke(IPCEventType.blueprintExternalLinkOpen, { request }) as Promise<
                RequestStatus<{ result: BlueprintOpenExternalResult }>
            >,
        openForPlugin: (pluginId: string, request: BlueprintOpenExternalRequest) =>
            ipcClient.invoke(IPCEventType.blueprintExternalLinkOpenForPlugin, { pluginId, request }) as Promise<
                RequestStatus<{ result: BlueprintOpenExternalResult }>
            >,
    },

    blueprintProgress: {
        write: (projectPath: string, request: GameProgressExportRequest) =>
            ipcClient.invoke(IPCEventType.blueprintProgressWrite, { projectPath, request }) as Promise<
                RequestStatus<{ result: GameProgressExportResult }>
            >,
        read: (projectPath: string) =>
            ipcClient.invoke(IPCEventType.blueprintProgressRead, { projectPath }) as Promise<
                RequestStatus<{ result: GameProgressImportResult }>
            >,
    },

    pluginPermissions: {
        request: (request: PluginPermissionRequest) =>
            ipcClient.invoke(IPCEventType.pluginPermissionPromptLaunch, { props: { request } }),
        grant: (request: PluginPermissionRequest, decision: PluginPermissionDecision) =>
            ipcClient.invoke(IPCEventType.pluginPermissionGrant, { request, decision }),
    },

    plugins: {
        list: () => ipcClient.invoke(IPCEventType.pluginList, {}),
        installLocal: () => ipcClient.invoke(IPCEventType.pluginInstallLocal, {}),
        setEnabled: (pluginId: string, enabled: boolean) =>
            ipcClient.invoke(IPCEventType.pluginSetEnabled, { pluginId, enabled }),
        approve: (pluginId: string) =>
            ipcClient.invoke(IPCEventType.pluginApprove, { pluginId }),
        uninstall: (pluginId: string) =>
            ipcClient.invoke(IPCEventType.pluginUninstall, { pluginId }),
        revoke: (pluginId: string) =>
            ipcClient.invoke(IPCEventType.pluginRevoke, { pluginId }),
        getWorkspacePlugins: () =>
            ipcClient.invoke(IPCEventType.pluginWorkspaceList, {}),
        getRuntimePlugins: () =>
            ipcClient.invoke(IPCEventType.pluginRuntimeList, {}),
        reportLoadError: (pluginId: string, error: string | null) =>
            ipcClient.invoke(IPCEventType.pluginReportLoadError, { pluginId, error }),
        getLocaleContributions: () =>
            ipcClient.invoke(IPCEventType.pluginLocaleList, {}),
        onLocalesChanged: (handler: (change: { version: number }) => void) =>
            ipcClient.onMessage(IPCEventType.pluginLocalesChanged, handler),
        onFrameInput: (handler: (notice: FrameInputNotice) => void) =>
            ipcClient.onMessage(IPCEventType.pluginFrameInput, handler),
        registryFetch: () =>
            ipcClient.invoke(IPCEventType.pluginRegistryFetch, {}),
        registryIcon: (pluginId: string) =>
            ipcClient.invoke(IPCEventType.pluginRegistryIcon, { pluginId }),
        installFromRegistry: (pluginId: string) =>
            ipcClient.invoke(IPCEventType.pluginInstallFromRegistry, { pluginId }),
    },

    uiTemplates: {
        registryFetch: () =>
            ipcClient.invoke(IPCEventType.uiTemplateRegistryFetch, {}),
        fetchBundle: (templateId: string) =>
            ipcClient.invoke(IPCEventType.uiTemplateFetchBundle, { templateId }),
        fetchPreviews: (templateIds: string[]) =>
            ipcClient.invoke(IPCEventType.uiTemplateFetchPreviews, { templateIds }),
        fetchThemePreviews: (themeIds: string[]) =>
            ipcClient.invoke(IPCEventType.uiTemplateFetchThemePreviews, { themeIds }),
    },

    projectTemplates: {
        list: () =>
            ipcClient.invoke(IPCEventType.projectTemplateList, {}),
        scaffold: (templateId: string, projectPath: string, locale?: string, leaveOut?: string[]) =>
            ipcClient.invoke(IPCEventType.projectTemplateScaffold, { templateId, projectPath, locale, leaveOut }),
        readInterface: (templateId: string, locale?: string) =>
            ipcClient.invoke(IPCEventType.projectTemplateReadInterface, { templateId, locale }),
        readAssets: (templateId: string, assetIds: string[], locale?: string) =>
            ipcClient.invoke(IPCEventType.projectTemplateReadAssets, { templateId, assetIds, locale }),
    },

    assets: {
        fetchRemote: (url: string, validators?: RemoteAssetValidators) =>
            ipcClient.invoke(IPCEventType.assetFetchRemote, { url, validators }),
        exportToFolder: (entries: AssetExportEntry[]) =>
            ipcClient.invoke(IPCEventType.assetExportToFolder, { entries }),
        exportToFile: (entry: AssetExportFileEntry) =>
            ipcClient.invoke(IPCEventType.assetExportToFile, { entry }),
        transfer: {
            offer: (entries: AssetTransferEntry[]) =>
                ipcClient.invoke(IPCEventType.assetTransferOffer, { entries }),
            redeem: (token: string) =>
                ipcClient.invoke(IPCEventType.assetTransferRedeem, { token }),
        },
    },

    clipboard: {
        beginUiPublication: (kind: "ui-elements" | "ui-surfaces") =>
            ipcClient.invoke(IPCEventType.clipboardWriteEditorSelection, { kind, payload: "", operation: "begin" }),
        writeEditorSelection: (kind: StudioClipboardKind, payload: string, publicationId?: number) =>
            ipcClient.invoke(IPCEventType.clipboardWriteEditorSelection, { kind, payload, publicationId }),
        readEditorSelection: (kind: StudioClipboardKind) =>
            ipcClient.invoke(IPCEventType.clipboardReadEditorSelection, { kind }),
        readPlainText: () =>
            ipcClient.invoke(IPCEventType.clipboardReadPlainText, {}),
        writePlainText: (text: string) =>
            ipcClient.invoke(IPCEventType.clipboardWritePlainText, { text }),
        writeImage: (pngBase64: string) =>
            ipcClient.invoke(IPCEventType.clipboardWriteImage, { pngBase64 }),
    },

    puppetRuntimes: {
        installSdk: (runtimeId: string, projectPath: string, archivePath: string) =>
            ipcClient.invoke(IPCEventType.puppetRuntimeInstallSdk, { runtimeId, projectPath, archivePath }),
    },

    privileged: privilegedBootstrapBridge,
};

/**
 * The page's global: the bridge above, handed out once and then closed. See
 * `RendererGlobalBridge` for why the bridge itself is no longer on the global.
 *
 * Once, not "until hardened": the first caller is Studio's bootstrap, which runs before the page
 * has loaded anything else, so a second caller is never Studio.
 */
let globalBridgeAcquired = false;
let globalBridgeHardened = false;

export const GlobalBridge: RendererGlobalBridge = {
    acquire: () => {
        if (globalBridgeHardened) {
            throw new Error("The renderer bridge has already been hardened");
        }
        if (globalBridgeAcquired) {
            throw new Error("The renderer bridge has already been acquired");
        }
        globalBridgeAcquired = true;
        return IPCInterface;
    },
    harden: () => {
        globalBridgeHardened = true;
    },
    isHardened: () => globalBridgeHardened,
};

function getPathForFile(file: File): string {
    try {
        return webUtils.getPathForFile(file);
    } catch {
        return "";
    }
}

function grantFileAccessForFiles(files: ArrayLike<File>) {
    if (!files || typeof files.length !== "number") {
        return ipcClient.invoke(IPCEventType.fsGrantFileAccess, { paths: [] });
    }

    const paths = Array.from(files)
        .map(file => getPathForFile(file))
        .filter((path): path is string => path.length > 0);

    return ipcClient.invoke(IPCEventType.fsGrantFileAccess, { paths });
}
