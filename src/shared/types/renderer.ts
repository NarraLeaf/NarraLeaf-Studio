import type { ProjectTrustRecord } from "./projectTrust";
import type { TeamDeepLink } from "@shared/utils/teamDeepLink";
import type { AgentCallRequest, AgentCallResult, AgentFolderAccessAnswer, AgentFolderAccessRequest } from "../agent/protocol";
import type { AgentSettingsPatch, AgentSettingsSnapshot } from "../agent/settings";
import type { AgentCopyConfigKind, AgentMainActivity, AgentQuickState, AgentQuickTogglePatch } from "../agent/workspaceAccess";
import type { AgentClientId, AgentClientSetupInfo, AgentSkillInstallResult } from "../agent/clients";
import type { AgentPluginToolDescriptor } from "../agent/pluginTools";
import type { ProjectSessionHolder, ProjectSessionLockOutcome } from "./projectSession";
import type { ExternalScriptEditor, ScriptOpenTargetId } from "./scriptEditors";
import { FileDetails, FileStat, FileEntry, DirectorySizeResult } from "@shared/utils/fs";
import { AppInfo } from "./app";
import { RendererInterfaceKey } from "./constants";
import type { LibraryExchangeKind } from "../story/libraryExchange";
import { AssetUrlDirectory, BlueprintPersistenceProjectRef, RendererErrorReport, RequestStatus, WorkspaceCloseStage, WorkspaceFreezeKind } from "./ipcEvents";
import type { BlueprintNetworkFetchRequest, BlueprintNetworkFetchResult } from "./blueprint/network";
import type { BlueprintPointerMoveRequest, BlueprintPointerMoveResult } from "./blueprint/pointer";
import type { BlueprintOpenExternalRequest, BlueprintOpenExternalResult } from "./blueprint/externalLink";
import type {
    GameProgressExportRequest,
    GameProgressExportResult,
    GameProgressImportResult,
} from "./gameProgress";
import type { MediaConvertRequest, MediaConvertStateSnapshot } from "./mediaConvert";
import type { StudioTaskOverview } from "./studioTask";
import type { WeatherBakeSpec } from "../weather/model";
import type { MediaProbeOutcome } from "./mediaProbe";
import type { OfficeReadResult } from "@shared/manuscript/officeRead";
import type { FontCoverageResult } from "@shared/typography/fontCoverage";
import type { PsdBakeRequest, PsdBakedLayer, PsdDocument } from "./psdImport";
import { EditMenuRole, MenuActionId, NativeMenuModel } from "./menu";
import { FsRequestResult, PlatformInfo } from "./os";
import type { FsTextEncoding } from "./textEncoding";
import { WindowAppType, WindowProps, WindowVisibilityStatus, WindowControlAbility, WindowCloseResults, WorkspaceViewRequest } from "./window";
import { GlobalStateValue } from "./state/globalState";
import { GlobalStateKeys } from "./state/globalState";
import type { MissingRecentProject, RecentProjectIcon } from "./state/appStateTypes";
import { DevModeBlueprintDebugEventPayload, DevModeBundle, DevModeConsoleLogPayload, DevModeEntry, DevModeStatus, DevModeStoryRowHighlight, DevModeStoryRowOpenPayload, DevModeStoryRowOpenRequest, DevModeStoryRowPayload } from "./devMode";
import type { DevModeAgentAction, DevModeAgentResult, DevModePlaytestFeedbackRequest, WorkspacePlaytestFeedback } from "./devMode";
import type { GameRuntimeLaunchEntry, PreviewStatus } from "./gameRuntime";
import type { GameProcessMemoryReading } from "./gameProcessMemory";
import type { GameTestCommand, GameTestEventPayload, GameTestLaunchRequest, GameTestLaunchResult } from "./gameTest";
import type {
    BuildPreflightFinding,
    GameBuildRequest,
    GameBuildStateSnapshot,
    GamePatchExportRequest,
    LastGameBuildRun,
} from "./gameBuild";
import type { CommandLineRunEvent } from "./commandLineRun";
import type {
    MacSigningIdentity,
    SigningCredential,
    SigningCredentialImport,
    SigningInspectResult,
} from "./signing";
import type { BlueprintDebugEvent } from "./blueprint/debug";
import type { ServerTrustPromptProps } from "./serverTrust";
import type { DevModeSaveHeader, DevModeSaveProjectRef, DevModeSaveRecord } from "./devModeSave";
import type {
    BlueprintOpenScreenshotsResult,
    BlueprintScreenshotResult,
} from "./blueprint/screenshot";
import type { StageCaptureRequest } from "../utils/stageCapture";
import type { SaveCompatibilityStamp } from "./saveCompatibility";
import type { PreviewStudioBlueprintOpenPayload } from "./previewStudioBlueprintOpen";
import type {
    PluginPermissionDecision,
    PluginPermissionGrantResult,
    PluginPermissionPromptResult,
    PluginPermissionRequest,
} from "./pluginPermissions";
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
import type { PluginRegistryFetchResult } from "./pluginRegistry";
import type { PuppetRuntimeInstallResult } from "./puppetRuntime";
import type { UITemplateBundle, UITemplateFetchResult, UITemplatePreview, UIThemePreview } from "./uiTemplateRegistry";
import type {
    ProjectTemplateAssetContent,
    ProjectTemplateDescriptor,
    ProjectTemplateInterfaceContent,
} from "./projectTemplate";
import type { RemoteAssetFetchResult, RemoteAssetValidators } from "./remoteAsset";
import type { AssetExportEntry, AssetExportFileEntry, AssetExportFileResult, AssetExportResult } from "./assetExport";
import type { AssetTransferEntry, AssetTransferOfferResult, AssetTransferRedeemResult } from "./assetTransfer";
import type { StudioClipboardKind } from "./studioClipboard";
import type {
    AvailableSpellcheckDictionary,
    InstalledSpellcheckDictionary,
    SpellcheckRange,
    SpellcheckStatus,
} from "./spellcheck";
import type {
    PrivilegedActor,
    PrivilegedBashExecuteResult,
    PrivilegedWriteBatchEntry,
} from "./privileged";
import type {
    PluginAgentApprovalRequest,
    PluginAgentApprovalResponse,
    PluginAgentToolCall,
    PluginAgentToolCallResult,
    PluginAgentToolsState,
    PluginAgentToolSummary,
    PluginNetworkFrame,
    PluginNetworkRequest,
    PluginNetworkResponse,
    PluginSecretSetRequest,
    PluginSecretSetResult,
    PluginSecretSummary,
    PluginStorageListResult,
    PluginStorageReadResult,
    PluginStorageRef,
    PluginStorageRemoveResult,
    PluginStorageWriteResult,
} from "./pluginCapabilities";
import { AppEventToken } from "./app";
import type { LocaleContribution } from "@shared/i18n";
import type { VcsServerProbe } from "./vcs";
import type {
    TeamCallOutcome,
    TeamConnection,
    TeamEventMessage,
    TeamSubscribeOutcome,
    TeamAttachment,
    TeamBuild,
    TeamUploadBuildRequest,
    TeamStudioConfigOutcome,
    TeamStudioConfigRequest,
} from "./team";
import type { TeamTransferOutcome, TeamTransferRequest } from "./teamTransfer";
import type { RevisionId, VcsAddServerOutcome, VcsLocalRepository, VcsServerDescription, VcsAvailability, VcsCheckpointReason, VcsCommitOptions, VcsCommitResult, VcsConflictChoice, VcsHistoryEntry, VcsInitOptions, VcsMergeCompletion, VcsMergeDecision, VcsMergeDocument, VcsMergeResolveResult, VcsMergeState, VcsPasswordSignInOutcome, VcsBrowserSignInOutcome, VcsDeviceSignInStart, VcsBrowserCallbackOutcome, VcsProjectServerSession, VcsPublishOutcome, VcsRepositoryInfo, VcsPushResult, VcsRestoreOptions, VcsRestoreResult, VcsRevisionDiffResult, VcsServerSession, VcsSignInOutcome, VcsStatus, VcsSyncResult, VcsSyncState, VcsThreeWayResult, VcsWorkingFileRead, VcsWorkingTreeDiffResult } from "./vcs";

export interface RendererPrivilegedInterface {
    fs: {
        /** `title` titles the native picker; omitting it keeps the historical default. */
        selectFile(actor: PrivilegedActor, filters: string[], multiple: boolean, title?: string): Promise<RequestStatus<FsRequestResult<string[]>>>;
        /** Native save dialog; resolves to the chosen path, or null when cancelled. */
        selectSaveFile(actor: PrivilegedActor, defaultFileName: string, filters: string[]): Promise<RequestStatus<FsRequestResult<string | null>>>;
        stat(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<FileStat>>>;
        list(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<FileEntry[]>>>;
        details(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<FileDetails>>>;
        requestRead(actor: PrivilegedActor, path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>>;
        requestReadRaw(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        requestWrite(actor: PrivilegedActor, path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>>;
        requestWriteRaw(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        /** One grant per file in one round trip; see `PrivilegedFileSystemCall`'s `requestReadMany`. */
        requestReadManyRaw(actor: PrivilegedActor, paths: string[]): Promise<RequestStatus<FsRequestResult<(string | null)[]>>>;
        /** One grant for N files; see `PrivilegedFileSystemCall`'s `requestWriteBatch`. */
        requestWriteBatch(actor: PrivilegedActor, entries: PrivilegedWriteBatchEntry[]): Promise<RequestStatus<FsRequestResult<string>>>;
        ensureRegularFile(actor: PrivilegedActor, path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>>;
        writeFileNoFollow(actor: PrivilegedActor, path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>>;
        /** See `PrivilegedFileSystemCall`'s `writeFileNoFollowOrCreate`. */
        writeFileNoFollowOrCreate(actor: PrivilegedActor, path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>>;
        createDir(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        deleteFile(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        deleteDir(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        rename(actor: PrivilegedActor, oldPath: string, newName: string, isDir: boolean): Promise<RequestStatus<FsRequestResult<void>>>;
        copyFile(actor: PrivilegedActor, src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        copyDir(actor: PrivilegedActor, src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        moveFile(actor: PrivilegedActor, src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        moveDir(actor: PrivilegedActor, src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        isFileExists(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isDirExists(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isFile(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isDir(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        hash(actor: PrivilegedActor, path: string): Promise<RequestStatus<FsRequestResult<string>>>;
    };
    permissions: {
        request(actor: PrivilegedActor, request: PluginPermissionRequest): Promise<RequestStatus<PluginPermissionPromptResult>>;
        revokePlugin(actor: PrivilegedActor, pluginId: string): Promise<RequestStatus<void>>;
    };
    bash: {
        execute(actor: PrivilegedActor, command: string, cwd?: string): Promise<RequestStatus<PrivilegedBashExecuteResult>>;
    };
    /**
     * What a plugin may ask main to do for an agent it runs itself. Studio's own code does not use
     * this: the plugin's binding of the facade reaches it, and each call carries the plugin's actor.
     *
     * `network.onFrame` is the one subscription here. Main pushes a response body to the window as
     * it arrives, and Studio's bootstrap hands each frame to the plugin it is for.
     */
    agent: {
        network: {
            request(actor: PrivilegedActor, request: PluginNetworkRequest): Promise<RequestStatus<PluginNetworkResponse>>;
            cancel(actor: PrivilegedActor, requestId: string): Promise<RequestStatus<void>>;
            onFrame(handler: (frame: PluginNetworkFrame) => void): AppEventToken;
        };
        secrets: {
            list(actor: PrivilegedActor): Promise<RequestStatus<{ secrets: PluginSecretSummary[] }>>;
            set(actor: PrivilegedActor, request: PluginSecretSetRequest): Promise<RequestStatus<PluginSecretSetResult>>;
            forget(actor: PrivilegedActor, name: string): Promise<RequestStatus<{ forgotten: boolean }>>;
        };
        tools: {
            list(actor: PrivilegedActor): Promise<RequestStatus<{ tools: PluginAgentToolSummary[] }>>;
            call(actor: PrivilegedActor, call: PluginAgentToolCall): Promise<RequestStatus<PluginAgentToolCallResult>>;
            onApproval(handler: (request: PluginAgentApprovalRequest) => void): AppEventToken;
            respondApproval(actor: PrivilegedActor, response: PluginAgentApprovalResponse): Promise<RequestStatus<void>>;
            state(actor: PrivilegedActor): Promise<RequestStatus<PluginAgentToolsState>>;
            setFullAccess(actor: PrivilegedActor, on: boolean): Promise<RequestStatus<PluginAgentToolsState>>;
            cancel(actor: PrivilegedActor): Promise<RequestStatus<{ cancelled: number }>>;
        };
    };
    /**
     * The plugin's own documents on this machine, under the project the window has open. Not
     * project content: the store is outside the project tree. Every call carries the plugin's
     * actor, and main keeps each plugin's documents apart by it.
     */
    storage: {
        read(actor: PrivilegedActor, ref: PluginStorageRef): Promise<RequestStatus<PluginStorageReadResult>>;
        write(actor: PrivilegedActor, ref: PluginStorageRef, value: unknown): Promise<RequestStatus<PluginStorageWriteResult>>;
        remove(actor: PrivilegedActor, ref: PluginStorageRef): Promise<RequestStatus<PluginStorageRemoveResult>>;
        list(actor: PrivilegedActor, namespace: string): Promise<RequestStatus<PluginStorageListResult>>;
    };
}

export interface RendererPrivilegedBootstrapInterface extends RendererPrivilegedInterface {
    acquire(): RendererPrivilegedInterface;
    harden(): void;
    isHardened(): boolean;
}

/**
 * The agent calls a workspace answers, and the two requests it makes while answering one.
 *
 * Not on the global bridge: plugin code shares the workspace's page, so these are acquired once by
 * Studio's renderer bootstrap before anything else loads (`RendererAgentBridgeBootstrapInterface`),
 * and the bridge refuses every later acquisition. See `preload/ipc/interface.ts`.
 */
export interface RendererAgentBridgeInterface {
    /**
     * Answer the agent calls main routes to this window (`@shared/agent/protocol`). The handler
     * must always resolve - a refusal is `success: true` around `{ ok: false }` - because a
     * handler that throws never replies, and main then waits out its whole timeout.
     */
    onAgentCall(handler: (request: AgentCallRequest) => Promise<RequestStatus<AgentCallResult>>): AppEventToken;
    /** The agent tools this workspace's plugins registered, the whole set. Main lists them in `tools/list`. */
    reportPluginTools(tools: readonly AgentPluginToolDescriptor[]): void;
    /**
     * During an agent call: ask main to let this window read the folders holding `paths`. Main
     * puts it to the author in Studio's agent access window (or grants at once under full access);
     * folders still unanswered after about a minute come back `pending`.
     */
    requestFolderAccess(request: AgentFolderAccessRequest): Promise<RequestStatus<AgentFolderAccessAnswer>>;
}

export interface RendererAgentBridgeBootstrapInterface {
    /** The agent bridge, once. Throws on a second call, and after {@link harden}. */
    acquire(): RendererAgentBridgeInterface;
    harden(): void;
    isHardened(): boolean;
}

export interface RendererPreloadedInterface {
    // Basic Information
    getPlatform(): Promise<RequestStatus<PlatformInfo>>;
    getAppInfo(): Promise<RequestStatus<AppInfo>>;
    /**
     * Claim the once-per-launch experimental warning. Answers true to the first workspace window
     * that asks and false to everything after it.
     */
    claimExperimentalNotice(): Promise<RequestStatus<{ show: boolean }>>;
    getWindowProps<T extends WindowAppType>(): Promise<RequestStatus<WindowProps[T]>>;
    terminate(err?: string): Promise<void>;
    /**
     * Record a renderer failure in the main-process log, which outlives this window.
     *
     * Reporting only. Nothing about what the window does next is decided here - that is the
     * caller's business, and most callers keep running.
     */
    reportError(report: RendererErrorReport): void;

    // Window
    window: {
        ready(): void;
        close(): void;
        closeWith<T extends WindowAppType = WindowAppType>(result: WindowCloseResults[T]): void;
        editCommand(command: EditMenuRole): void;
        control: {
            minimize(): Promise<RequestStatus<void>>;
            maximize(): Promise<RequestStatus<void>>;
            unmaximize(): Promise<RequestStatus<void>>;
            close(): Promise<RequestStatus<void>>;
            status(): Promise<RequestStatus<{ status: WindowVisibilityStatus }>>;
            ability(): Promise<RequestStatus<WindowControlAbility>>;
            /** Current fullscreen state of this window (macOS hides the traffic lights in fullscreen). */
            getFullscreen(): Promise<RequestStatus<{ isFullscreen: boolean }>>;
            onFullscreenChanged(handler: (payload: { isFullscreen: boolean }) => void): AppEventToken;
        };
        /**
         * The same controls, for a window this one detached part of itself into (see
         * `detachedWindowGuard` in the main process). Named rather than implicit: a detached popup
         * sends IPC through its opener, so `control.close()` from the buttons drawn in that popup
         * would close the window it was detached FROM.
         */
        detachedControl(
            key: string,
            control: "status" | "minimize" | "toggleMaximize" | "close",
        ): Promise<RequestStatus<{ status: WindowVisibilityStatus }>>;
    };

    // File System
    fs: {
        stat(path: string): Promise<RequestStatus<FsRequestResult<FileStat>>>;
        list(path: string): Promise<RequestStatus<FsRequestResult<FileEntry[]>>>;
        details(path: string): Promise<RequestStatus<FsRequestResult<FileDetails>>>;
        /**
         * Total the bytes of a directory tree in one round trip. Studio-internal (not on the plugin
         * privileged surface): the asset overview reads it instead of walking with per-file IPC, and
         * it shares the build's own measurement - see {@link Fs.directorySize}.
         */
        directorySize(path: string): Promise<RequestStatus<FsRequestResult<DirectorySizeResult>>>;
        requestRead(path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>>;
        requestReadRaw(path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        /**
         * Grant read access to a directory tree, served as `app://fs/{hash}/{relative/path}`.
         * Studio-internal (not on the plugin privileged surface) - see the IPC event's note.
         */
        requestReadDir(path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        requestWrite(path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>>;
        requestWriteRaw(path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        ensureRegularFile(path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>>;
        writeFileNoFollow(path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>>;
        createDir(path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        deleteFile(path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        deleteDir(path: string): Promise<RequestStatus<FsRequestResult<void>>>;
        rename(oldPath: string, newName: string, isDir: boolean): Promise<RequestStatus<FsRequestResult<void>>>;
        copyFile(src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        copyDir(src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        moveFile(src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        moveDir(src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>>;
        isFileExists(path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isDirExists(path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isFile(path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        isDir(path: string): Promise<RequestStatus<FsRequestResult<boolean>>>;
        selectFile(filters: string[], multiple: boolean): Promise<RequestStatus<FsRequestResult<string[]>>>;
        selectDirectory(multiple: boolean): Promise<RequestStatus<FsRequestResult<string[]>>>;
        grantFileAccessForFiles(files: ArrayLike<File>): Promise<RequestStatus<FsRequestResult<string[]>>>;
        hash(path: string): Promise<RequestStatus<FsRequestResult<string>>>;
        getPathForFile(file: File): string;
    };

    selectProjectDirectory(): Promise<RequestStatus<{ dest: string | null }>>;
    /** Pick the `.nlspkg` an import unpacks; the chosen file becomes readable to this window. */
    selectProjectPackage(): Promise<RequestStatus<{ dest: string | null }>>;
    /**
     * Report a project the wizard has just written, so it opens as Studio's own rather than
     * waiting for the author to trust it. Answered for the wizard window only.
     */
    registerCreatedProject(projectPath: string): Promise<RequestStatus<{ recorded: boolean }>>;
    /**
     * The app IDs the projects on this machine already use, with each project's name, for a new
     * project's ID to be kept apart from. `folders` adds folders this window may read. Answered for
     * the wizard window only.
     */
    listLocalAppIds(folders: string[]): Promise<RequestStatus<{ projects: { appId: string; key: string; projectName: string }[] }>>;

    // Workspace
    selectFolder(): Promise<RequestStatus<{ path: string | null; repository?: VcsLocalRepository }>>;
    /** Pick a PSD through the native dialog and read its layer tree. */
    openPsd(): Promise<RequestStatus<{ filePath: string | null; document: PsdDocument | null }>>;
    /** Read the layer tree of a PSD at a path this window may already read (no dialog). */
    readPsd(filePath: string): Promise<RequestStatus<{ document: PsdDocument }>>;
    /** Bake the chosen layers to full-canvas PNGs. */
    bakePsd(request: PsdBakeRequest): Promise<RequestStatus<{ layers: PsdBakedLayer[] }>>;
    /**
     * What is inside a media file, and whether the engine can play it as it stands.
     *
     * Read-only: it runs ffprobe and returns a verdict. Converting anything is a separate,
     * explicit step.
     */
    probeMedia(path: string): Promise<RequestStatus<{ outcome: MediaProbeOutcome }>>;
    /**
     * What a font file can draw, read out of its own `cmap` in the main process.
     *
     * There rather than here because WOFF2 needs a Brotli decompressor, which a renderer has
     * not got, and because what comes back is a range list rather than a thirty-megabyte face.
     */
    probeFontCoverage(path: string): Promise<RequestStatus<{ result: FontCoverageResult }>>;
    /** Script documents: read a .docx/.xlsx for import, write a .docx or a PDF for export. */
    manuscript: {
        readOffice(path: string): Promise<RequestStatus<{ result: OfficeReadResult }>>;
        writeDocx(path: string, parts: { name: string; content: string }[]): Promise<RequestStatus<Record<string, never>>>;
        printPdf(path: string, html: string, footerHtml: string): Promise<RequestStatus<Record<string, never>>>;
    };
    /**
     * Converting a media file, polled the way a production build is.
     *
     * `start` answers with a job id as soon as the process is up; `getStatus` carries progress while
     * it runs and the outcome once it stops; `cancel` stops it and removes the partial file. A job
     * id that means nothing here answers `idle`, which is also what a job answers once it has aged
     * out of the main process's memory.
     */
    /**
     * What long work Studio is doing right now, in one value.
     *
     * Polled, like every other long task: the work outlives any single render, and a window that was
     * reloading while something ran has to be able to find out what it is.
     */
    studioTasks: {
        getOverview(): Promise<RequestStatus<{ overview: StudioTaskOverview }>>;
        /** Speculative: have these clips ready before a run asks for them. Resolves on submission. */
        prebakeWeather(projectPath: string, specs: WeatherBakeSpec[]): Promise<RequestStatus<Record<string, never>>>;
    };
    mediaConvert: {
        start(request: MediaConvertRequest): Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>;
        cancel(jobId: string): Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>;
        getStatus(jobId: string): Promise<RequestStatus<{ state: MediaConvertStateSnapshot }>>;
    };
    workspace: {
        launch(props: WindowProps[WindowAppType.Workspace], closeCurrentWindow?: boolean): Promise<RequestStatus<void>>;
        /**
         * Open a recent project by path, focusing an already-open window instead of duplicating it.
         * With `replaceCurrentWindow`, the calling window is closed once the target opens - a
         * "switch in this window" rather than opening alongside.
         */
        openRecent(projectPath: string, replaceCurrentWindow?: boolean): Promise<RequestStatus<void>>;
        /**
         * Whether this project already has a window. Opening it would focus that window rather than
         * open anything, so a surface that asks the author which window to use asks this first and
         * skips the question when the answer is yes.
         */
        isProjectOpen(projectPath: string): Promise<RequestStatus<{ open: boolean }>>;
        close(): Promise<RequestStatus<void>>;
        /**
         * Leave the project and go back to the home screen. Unlike {@link close}, the launcher is
         * always what comes next - this window is not being closed so much as stepped out of.
         */
        returnToLauncher(): Promise<RequestStatus<void>>;
        getDefaultProjectDirectory(): Promise<RequestStatus<{ dir: string }>>;
        exportProjectPackage(projectPath: string): Promise<RequestStatus<{
            canceled: boolean;
            packagePath?: string;
            fileCount?: number;
            byteLength?: number;
            skippedCount?: number;
        }>>;
        importProjectPackage(packagePath: string, targetDir: string): Promise<RequestStatus<{
            projectPath: string;
            projectName?: string;
            fileCount?: number;
            byteLength?: number;
        }>>;
        exportConsoleLogs(defaultFileName: string, content: string): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
        }>>;
        /**
         * Reopen this window as a recovery shell (`true`) or as an ordinary workspace (`false`).
         *
         * Reloads the window, so the caller does not outlive the call. Nothing is flushed on the way
         * in - see the handler - which is why the surface offering this has to ask the author first
         * when the workspace actually came up.
         */
        setRecoveryMode(enabled: boolean, reason?: string): Promise<RequestStatus<void>>;
        /**
         * Take this window's project for this Studio, or find out which one already has it.
         *
         * Answered from the window's own props, so it needs no argument and cannot be pointed
         * anywhere else. A refusal means this window may not write anything belonging to the
         * project - not a normalised document, not an auto-save, not a checkpoint.
         */
        acquireSessionLock(): Promise<RequestStatus<ProjectSessionLockOutcome>>;
        /**
         * Another NarraLeaf Studio has taken this window's project over. From receipt, nothing this
         * window holds may be written - see `workspace.sessionTakenOver`.
         */
        onSessionTakenOver(handler: (holder: ProjectSessionHolder) => void): AppEventToken;
        /** Reveal this window's project folder in the OS file manager. */
        openProjectFolder(): Promise<RequestStatus<void>>;
        onConfirmClose(handler: () => Promise<RequestStatus<{ confirmed: boolean }>>): AppEventToken;
        /**
         * Write out every pending auto-save and report whether it all landed. Main blocks the close
         * or the quit on the reply, so this must be registered on mount rather than with the
         * workspace context - see the note on `onConfirmClose`.
         */
        onFlushPendingSaves(handler: () => Promise<RequestStatus<{ flushed: boolean }>>): AppEventToken;
        /**
         * Follow the close the main process is running on this window's behalf, so the workspace
         * can show what it is waiting on. `null` means the close was called off and the window is
         * staying. Registered on mount for the same reason as the two handlers above.
         */
        onCloseProgress(handler: (stage: WorkspaceCloseStage | null) => void): AppEventToken;
        onResolveAssetUrl(handler: (payload: { assetId: string; assetType?: string }) => Promise<RequestStatus<{ url: string }>>): AppEventToken;
        onResolveImageAssetUrl(handler: (payload: { assetId: string }) => Promise<RequestStatus<{ url: string }>>): AppEventToken;
        onResolveAllAssetUrls(handler: () => Promise<RequestStatus<{ urls: Record<string, string> }>>): AppEventToken;
        onBlueprintNavigateFromPreview(handler: (payload: PreviewStudioBlueprintOpenPayload) => void): AppEventToken;
        onMenuAction(handler: (action: MenuActionId) => void): AppEventToken;
        syncNativeMenu(model: NativeMenuModel): void;
        /**
         * Tell the main process whether this workspace actually loaded its project. Replace-style
         * launches (`closeCurrentWindow`/`replaceOpener`) only retire the opener on `ok: true` -
         * a window showing the "not a project" screen must not have consumed the window it came from.
         */
        reportLoadResult(ok: boolean): void;
        /**
         * Report on the build this workspace was opened by `--build` to run: each console line as
         * it is written, then the outcome. Sent by nothing else - a workspace somebody opened has
         * no command-line build to report on.
         */
        reportCommandLineRun(event: CommandLineRunEvent): void;
        /**
         * Tell main whether this workspace's project data is frozen; null means it is writable.
         *
         * Main refuses the production build and Preview while it is - it starts both itself, so the
         * disabled controls in the top bar are affordance, not enforcement. Reported on every change
         * AND once at startup: the renderer's latch is module-level and not persisted, so a window
         * that reloads mid-freeze has to clear what main still believes.
         *
         * `revision` accompanies a `"revision"` freeze, because Dev Mode is not refused - it compiles
         * that revision, and main cannot find it from the kind alone. Omitting it makes main refuse the
         * launch instead of running the working tree.
         */
        reportWriteFreeze(reason: WorkspaceFreezeKind | null, revision?: RevisionId): void;
        /** Main asking this workspace to reveal a surface on the Settings window's behalf. */
        onOpenViewRequest(handler: (view: WorkspaceViewRequest) => void): AppEventToken;
    };

    // Project trust
    /**
     * Whether a project may cause effects, and the author's answer.
     *
     * Reading is a courtesy to the interface - it is how a control stops being offered. The
     * refusals themselves are in main, beside the operations they refuse, because the code being
     * judged runs in a renderer and a renderer's belief is not a boundary.
     */
    /**
     * Agent access (the MCP endpoint). The settings calls are refused outside the Settings window:
     * they decide whether an outside program may change a project, and they hand out its token. The
     * `quick` calls below them are the workspace's Agent menu, and carry no secret.
     */
    agent: {
        getSettings(): Promise<RequestStatus<AgentSettingsSnapshot>>;
        updateSettings(patch: AgentSettingsPatch): Promise<RequestStatus<AgentSettingsSnapshot>>;
        regenerateToken(): Promise<RequestStatus<AgentSettingsSnapshot>>;
        /** Opens the native folder picker; a cancelled picker answers the unchanged settings. */
        addImportRoot(): Promise<RequestStatus<AgentSettingsSnapshot>>;
        /**
         * The Agent menu's narrow view, for workspace windows: three booleans, never the token or the
         * address. See `@shared/agent/workspaceAccess`.
         */
        getQuickState(): Promise<RequestStatus<AgentQuickState>>;
        /**
         * Turning agent access or write access on asks the author in Studio's agent access window; a
         * declined question answers the unchanged state. Switching off is never asked.
         */
        quickToggle(patch: AgentQuickTogglePatch): Promise<RequestStatus<AgentQuickState>>;
        onQuickStateChanged(handler: (state: AgentQuickState) => void): AppEventToken;
        /** Main writes the configuration to the system clipboard; only the fact that it did comes back. */
        copyConfig(kind: AgentCopyConfigKind): Promise<RequestStatus<{ copied: true }>>;
        /** Native folder picker, then a copy of the bundled skill into `<folder>/NarraLeaf-Skills`. */
        exportSkill(): Promise<RequestStatus<{ canceled: true } | { canceled: false; path: string }>>;
        /** Reveal what the last `exportSkill` from this window wrote. */
        revealExportedSkill(): Promise<RequestStatus<{ revealed: boolean }>>;
        /** First-run setup's view: the endpoint, the stdio command and each client's skill folder. Never the token. */
        clientSetup(): Promise<RequestStatus<AgentClientSetupInfo>>;
        /** Install the bundled skill for one agent application. */
        installSkill(client: AgentClientId): Promise<RequestStatus<AgentSkillInstallResult>>;
        /** A call main answered itself, for the Agent log. */
        onActivity(handler: (activity: AgentMainActivity) => void): AppEventToken;
    };
    /** Acquired once by Studio's renderer bootstrap; see {@link RendererAgentBridgeInterface}. */
    agentBridge: RendererAgentBridgeBootstrapInterface;
    projectTrust: {
        query(projectPath: string): Promise<RequestStatus<{
            trusted: boolean;
            record: ProjectTrustRecord | null;
        }>>;
        grant(projectPath: string): Promise<RequestStatus<{ changed: boolean }>>;
        /** A workspace open on the project reloads, and what the project was running stops. */
        revoke(projectPath: string): Promise<RequestStatus<{ changed: boolean }>>;
        list(): Promise<RequestStatus<{
            trusted: ProjectTrustRecord[];
            distrusted: ProjectTrustRecord[];
        }>>;
        /**
         * Delete the project's row from the list. A trusted project stops being trusted, and a
         * workspace open on it reloads; `"covered"` is a waiting row inside a trusted project, kept.
         */
        forget(projectPath: string): Promise<RequestStatus<{ result: "forgotten" | "unknown" | "covered" }>>;
        /**
         * Put the trust question for this window's own project, in a window of Studio's own. The
         * host writes the grant and reloads this window if the author agrees; the answer is what
         * the ledger says afterwards.
         */
        prompt(): Promise<RequestStatus<{ trusted: boolean }>>;
    };

    // App
    app: {
        /**
         * Open the Settings window, or focus the one already open. `props.highlight` names a
         * setting (or category) key to reveal; an existing window is told about it through
         * {@link onSettingsHighlight} rather than a second window being stacked on top.
         */
        launchSettings(props: WindowProps[WindowAppType.Settings]): Promise<RequestStatus<void>>;
        /** Settings window only: another window asked this one to reveal a setting. */
        onSettingsHighlight(handler: (highlight: string) => void): AppEventToken;
        /** Open workspace-window count - gates settings actions that need a workspace to act in. */
        countWorkspaceWindows(): Promise<RequestStatus<{ count: number }>>;
        /**
         * Ask one workspace window (the focused one, else the first) to reveal a surface that only
         * exists there. `delivered: false` means no workspace was open to receive it.
         */
        requestWorkspaceView(view: WorkspaceViewRequest): Promise<RequestStatus<{ delivered: boolean }>>;
        /** Open an http(s) URL in the system browser (other schemes are refused). */
        openExternal(url: string): Promise<RequestStatus<void>>;
        /**
         * Studio's own spellchecker, which runs in the main process.
         *
         * It is here rather than in the renderer for two reasons that both hold whatever the
         * renderer does about them. The dictionaries are downloaded, and every remote byte in this
         * app goes through main. And the checking itself needs a thread the renderer does not have:
         * the window document is `file://` while its scripts are `app://`, so no Web Worker can be
         * started, and a scene checked on every keystroke on the renderer's own thread is a stutter
         * the author feels.
         *
         * The project dictionary is a document the workspace owns; {@link configure} is only how its
         * words reach the checker.
         */
        spellcheck: {
            /** Tell the checker about this project: the language of its script, and the words it keeps. */
            configure(sourceLocale: string, words: string[]): Promise<RequestStatus<SpellcheckStatus>>;
            /** Forget this window's project words, so the next project does not inherit them. */
            clear(): Promise<RequestStatus<void>>;
            /** What spellchecking is doing now, including every language a dictionary is installed for. */
            getStatus(): Promise<RequestStatus<SpellcheckStatus>>;
            /**
             * The misspellings in one run of plain text. `start`/`end` are offsets into `text`; the
             * caller maps them back onto whatever it built the string from.
             */
            check(text: string, language: string): Promise<RequestStatus<{ ranges: SpellcheckRange[] }>>;
            /** Replacements for one misspelling, nearest first, at most five. */
            suggest(word: string, language: string): Promise<RequestStatus<{ suggestions: string[] }>>;
            /** The dictionaries on this machine. No network. */
            listInstalled(): Promise<RequestStatus<{ languages: InstalledSpellcheckDictionary[] }>>;
            /** The dictionaries the registry offers, with their licences. Goes to the network. */
            listAvailable(): Promise<RequestStatus<{ entries: AvailableSpellcheckDictionary[] }>>;
            /** Fetch one dictionary into the cache. Author-initiated, and sha256-verified. */
            download(code: string): Promise<RequestStatus<{ ok: boolean }>>;
            /** Delete one dictionary from the cache. */
            remove(code: string): Promise<RequestStatus<{ ok: boolean }>>;
        };
        /** Pick + store a custom background image; returns the stored filename (null = cancelled). */
        pickBackgroundImage(): Promise<RequestStatus<{ file: string | null }>>;
        /** Read a stored background image's bytes (basename lookup only). */
        readBackgroundImage(file: string): Promise<RequestStatus<{ data: Uint8Array | null }>>;
        launchProjectWizard(props: WindowProps[WindowAppType.ProjectWizard]): Promise<RequestStatus<WindowCloseResults[WindowAppType.ProjectWizard]>>;
        /**
         * Ask the author whether a server is trusted, and answer with what the machine
         * believes afterwards.
         *
         * On `app` rather than `vcs` because it needs no project: the window opens over
         * Settings and over a workspace alike, and trust belongs to the account. Resolves
         * once the window is gone; a window closed without an answer resolves `false`.
         */
        promptServerTrust(props: ServerTrustPromptProps): Promise<RequestStatus<{ trusted: boolean }>>;
        /** The `narraleaf://` link that opened the home screen, if one did. Handed over once. */
        takeDeepLink(): Promise<RequestStatus<{ link: TeamDeepLink | null }>>;
        /** A `narraleaf://` link that arrived while the home screen was up. */
        onDeepLink(handler: (payload: { link: TeamDeepLink }) => void): AppEventToken;
        state: {
            getGlobalState<K extends GlobalStateKeys>(key: K): Promise<RequestStatus<{ value: GlobalStateValue<K> }>>;
            setGlobalState<K extends GlobalStateKeys>(key: K, value: GlobalStateValue<K>): Promise<RequestStatus<void>>;
            getAllGlobalState(): Promise<RequestStatus<{ settings: Record<string, any> }>>;
            /**
             * Remove stored values so the next read resolves the default. Not the same as writing
             * the default: several keys resolve a fallback only when nothing is stored at all.
             * Keys that are not preferences (the project history, per-project statistics) are
             * refused by the host and come back under `refused`.
             */
            deleteGlobalState(keys: string[]): Promise<RequestStatus<{ deleted: string[]; refused: string[] }>>;
            /**
             * Subscribe to global-state changes broadcast by the main process. A delete arrives
             * as a change whose `value` is undefined - resolve it through the setting's default
             * rather than storing it.
             */
            onGlobalStateChanged(handler: (change: { key: GlobalStateKeys; value: any }) => void): AppEventToken;
        };
        addRecentProject(name: string, path: string): Promise<RequestStatus<void>>;
        /** Removes by path; the main process owns the read-modify-write. */
        removeRecentProject(path: string): Promise<RequestStatus<void>>;
        /** Move a remembered project's folder to the trash and drop it from the history. */
        trashRecentProject(path: string): Promise<RequestStatus<void>>;
        /** Shows a remembered project's folder in the OS file manager. Paths outside the history are refused. */
        revealRecentProject(path: string): Promise<RequestStatus<void>>;
        /**
         * Hand the project's scripts folder to whatever the author edits with.
         *
         * Studio has no script editor: `<project>/scripts/` is the one directory the disk owns, and
         * a second writer over those bytes is what that boundary exists to prevent. The folder is
         * what is opened - a script resolves its types from the tsconfig and declarations in it -
         * with the file passed alongside so the editor lands on it. The host refuses any project but
         * this window's, any path but a script under `scripts/`, and any target but one it offered.
         */
        openScript(projectPath: string, scriptRef?: string, target?: ScriptOpenTargetId): Promise<RequestStatus<void>>;
        /** Which editors this machine can open that folder in. Reads PATH; opens nothing. */
        listScriptEditors(): Promise<RequestStatus<ExternalScriptEditor[]>>;
        /** Which remembered projects are no longer on disk. Reports only; removes nothing. */
        checkRecentProjects(): Promise<RequestStatus<{ missing: MissingRecentProject[] }>>;
        /** Each remembered project's own app icon as a `data:` URL. Projects without one are absent. */
        recentProjectIcons(): Promise<RequestStatus<{ icons: RecentProjectIcon[] }>>;
        getSystemPath(name: "desktop" | "home"): Promise<RequestStatus<{ path: string }>>;
        /**
         * Write a support bundle - `report` plus the environment header and the main-process log
         * tail - to a file the user picks. On the base surface rather than `workspace` so a window
         * whose workspace failed to start can still call it.
         */
        exportDiagnostics(defaultFileName: string, report: string): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
        }>>;
        /**
         * Write every log Studio has to one zip the user picks a place for: the log folder whole,
         * this window's project's run logs, and the in-memory `files` this window formats itself.
         */
        exportLogArchive(defaultFileName: string, files: { name: string; content: string }[]): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
            byteLength?: number;
            fileCount?: number;
        }>>;
        /**
         * Show the log folder itself, for reading rather than for handing over. Takes no path: the
         * folder is the one main knows, which is what keeps this from being a general "open a
         * directory" call.
         */
        openLogsFolder(): Promise<RequestStatus<void>>;
        /**
         * Open Studio's third-party notice in the system's text editor. Takes no path: the file is
         * the one main knows, in the app's resources.
         */
        openThirdPartyNotices(): Promise<RequestStatus<void>>;
        openPrivacyNotice(): Promise<RequestStatus<void>>;
        openLicensingNotice(): Promise<RequestStatus<void>>;
        /**
         * Whether a download mirror answers. In the host because the renderer never opens a
         * network connection of its own, a URL the user just typed included.
         */
        probeDownloadSource(url: string): Promise<RequestStatus<{
            reachable: boolean;
            status?: number;
            error?: string;
        }>>;
        /** Sizes of the caches Studio can throw away. Measured on demand, so this is not instant. */
        getCacheInventory(): Promise<RequestStatus<CacheInventoryReport>>;
        /** Empty the named buckets; ids this build does not know come back under `failed`. */
        clearCaches(ids: string[]): Promise<RequestStatus<CacheClearResult>>;
        /** Write a settings document to a file the user picks. */
        exportSettings(defaultFileName: string, content: string): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
        }>>;
        /** Read a settings document the user picks; parsing happens in the renderer. */
        importSettings(): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
            content?: string;
        }>>;
        /** Write an exported library - transform presets, Story Motions - to a file the user picks. */
        exportLibraryItems(kind: LibraryExchangeKind, defaultFileName: string, content: string): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
        }>>;
        /** Read an exported library the user picks; parsing happens in the renderer. */
        importLibraryItems(kind: LibraryExchangeKind): Promise<RequestStatus<{
            canceled: boolean;
            filePath?: string;
            content?: string;
        }>>;
        /**
         * Software updates. The renderer only ever *asks* - what an update is, whether one can be
         * installed on this host, and how far a download has got are all decided in main
         * (`UpdateManager`) and pushed through `onStateChanged`.
         */
        update: {
            /** One snapshot, for a surface that just mounted. Changes arrive on `onStateChanged`. */
            getState(): Promise<RequestStatus<{ state: UpdateState }>>;
            /** Ask whether a newer release exists. Never starts a download. */
            check(): Promise<RequestStatus<{ state: UpdateState }>>;
            /** Start the transfer. Main starts it itself unless automatic downloads are off. */
            download(): Promise<RequestStatus<{ state: UpdateState }>>;
            /** Quit, apply the update and start Studio again. */
            install(): Promise<RequestStatus<void>>;
            /** Stop the download or the preparing in progress. */
            cancel(): Promise<RequestStatus<{ state: UpdateState }>>;
            onStateChanged(handler: (state: UpdateState) => void): AppEventToken;
        };
    };

    devMode: {
        /** `agent`: launched by an agent's play-test, which then holds the session (see `IPCEventType.devModeLaunch`). */
        launch(projectPath: string, entry: DevModeEntry, options?: { agent?: boolean; agentClient?: string }): Promise<RequestStatus<{ status: DevModeStatus }>>;
        /** From the Dev Mode window: the author takes over the session an agent holds. */
        takeOverFromAgent(projectPath: string): Promise<RequestStatus<{ takenOver: boolean }>>;
        /** In the workspace: the author took this project's Dev Mode over from the agent. */
        onAgentTakenOver(handler: (payload: { projectPath: string }) => void): AppEventToken;
        /** From the Dev Mode window: hand a session the author took over back to the agent. */
        handBackToAgent(projectPath: string): Promise<RequestStatus<{ handedBack: boolean }>>;
        /** In the workspace: the author handed this project's Dev Mode back to the agent. */
        onAgentHandedBack(handler: (payload: { projectPath: string }) => void): AppEventToken;
        /** From the workspace: the author resumed the agent another way; the window stops offering the hand-back. */
        endAgentTakeover(projectPath: string): Promise<RequestStatus<{ ended: boolean }>>;
        /** Show the project's Dev Mode window and bring it forward. */
        reveal(projectPath: string): Promise<RequestStatus<{ revealed: boolean }>>;
        /** Dev Mode is per-project; these name the project rather than acting on "whatever runs". */
        stop(projectPath: string): Promise<RequestStatus<{ status: DevModeStatus }>>;
        reload(projectPath: string): Promise<RequestStatus<{ status: DevModeStatus }>>;
        getStatus(projectPath: string): Promise<RequestStatus<{ status: DevModeStatus; agentHeld: boolean }>>;
        /**
         * The stage inside the Dev Mode window, sized the way a packaged game sizes its own.
         *
         * `chrome` is the window's content minus the box the stage is drawn into, which only the
         * renderer can measure - the window is Studio's, and what Studio draws around the stage is
         * not part of what a game is asking about.
         */
        getWindowScaleOptions(
            design: { width: number; height: number },
            chrome: { width: number; height: number },
        ): Promise<RequestStatus<{ scales: number[] }>>;
        setStageSize(
            width: number,
            height: number,
            chrome: { width: number; height: number },
        ): Promise<RequestStatus<void>>;
        /** Fullscreen state of the Dev Mode window itself. */
        getFullscreen(): Promise<RequestStatus<{ isFullscreen: boolean }>>;
        setFullscreen(fullscreen: boolean): Promise<RequestStatus<void>>;
        onFullscreenChanged(handler: (payload: { isFullscreen: boolean }) => void): AppEventToken;
        /**
         * Whether the Dev Mode window has the author's attention, from the process that owns it.
         *
         * The page's own `hasFocus` is a different question: it is false while Studio's developer
         * tools hold the keyboard, and an author with the console open has not gone anywhere.
         */
        getWindowFocused(): Promise<RequestStatus<{ isFocused: boolean }>>;
        onWindowFocusChanged(handler: (payload: { isFocused: boolean }) => void): AppEventToken;
        /**
         * What this window's own renderer process holds in memory, for a runtime plugin granted
         * `process.memory`. The window's process only: everything around it is Studio's.
         */
        readProcessMemory(): Promise<RequestStatus<{ reading: GameProcessMemoryReading }>>;
        /** Capture this window and write the picture into the project's Dev Mode data. */
        saveScreenshot(projectRef: DevModeSaveProjectRef): Promise<RequestStatus<BlueprintScreenshotResult>>;
        openScreenshotsFolder(
            projectRef: DevModeSaveProjectRef,
        ): Promise<RequestStatus<BlueprintOpenScreenshotsResult>>;
        /**
         * Read this window's stage back from the compositor for a save's picture: a JPEG data URL,
         * or null when the window gave no frame. See `@shared/utils/stageCapture`.
         */
        captureStage(request: StageCaptureRequest): Promise<RequestStatus<{ picture: string | null }>>;
        onCloseRequested(handler: () => Promise<RequestStatus<{ allow: boolean }>>): AppEventToken;
        /**
         * Workspace: ask the project's running Dev Mode game to capture itself or advance, for an
         * agent's play-test. Refused when no Dev Mode window is open for the project.
         */
        agentControl(projectPath: string, action: DevModeAgentAction): Promise<RequestStatus<DevModeAgentResult>>;
        /** Dev Mode window: answer the play-test actions main forwards to it. */
        onAgentDrive(handler: (payload: { action: DevModeAgentAction }) => Promise<RequestStatus<DevModeAgentResult>>): AppEventToken;
        /** Whether an agent holds this Dev Mode window's session; sent on every change and once the window is ready. */
        onAgentHoldChanged(handler: (payload: { held: boolean; client?: string; takenOver?: boolean }) => void): AppEventToken;
        onPayloadUpdate(handler: (payload: { bundle: DevModeBundle }) => void): AppEventToken;
        onControlReload(handler: (payload: { revision: number }) => void): AppEventToken;
        /**
         * Start this story in the window that is already open, replacing whatever is playing. Sent
         * immediately before the bundle it was compiled against; `token` rises per request.
         */
        onControlStartStory(handler: (payload: {
            token: number;
            storyId: string;
            sceneId: string;
            startBlockId?: string;
            snapshotId?: string;
        }) => void): AppEventToken;
        onControlError(handler: (payload: { message: string }) => void): AppEventToken;
        onConsoleLog(handler: (payload: DevModeConsoleLogPayload) => void): AppEventToken;
        onBlueprintDebugEvent(handler: (event: BlueprintDebugEvent) => void): AppEventToken;
        forwardBlueprintDebugEvent(payload: DevModeBlueprintDebugEventPayload): void;
        forwardStoryRow(payload: DevModeStoryRowPayload): void;
        onStoryRowHighlight(handler: (payload: DevModeStoryRowHighlight) => void): AppEventToken;
        /**
         * Open a story row in the workspace and bring that window forward. Unlike `forwardStoryRow`
         * this is a deliberate navigation — it opens the scene editor if it is not already open — so
         * it is only ever called from something the author clicked.
         */
        openStoryRowInWorkspace(payload: DevModeStoryRowOpenPayload): Promise<RequestStatus<void>>;
        /** Workspace side of {@link openStoryRowInWorkspace}. */
        onStoryRowOpen(handler: (payload: DevModeStoryRowOpenRequest) => void): AppEventToken;
        /** Take a picture of this Dev Mode window and hand it to the project's workspace as a playtest note. */
        sendPlaytestFeedback(payload: DevModePlaytestFeedbackRequest): Promise<RequestStatus<void>>;
        /** Workspace side of {@link sendPlaytestFeedback}. */
        onPlaytestFeedback(handler: (payload: WorkspacePlaytestFeedback) => void): AppEventToken;
        resolveAssetUrl(assetId: string, assetType?: string): Promise<RequestStatus<{ url: string }>>;
        /**
         * Produce the clip a weather seed describes, and grant this window a URL for it.
         *
         * `attempt` names the compile asking. Clips wanted by an earlier one and not by this are
         * dropped rather than left to finish, which is what stops an edited parameter from queueing
         * a bake per keystroke.
         */
        resolveWeatherClip(spec: WeatherBakeSpec, attempt: string): Promise<RequestStatus<{ url: string }>>;
        resolveImageAssetUrl(assetId: string): Promise<RequestStatus<{ url: string }>>;
        /** Every asset the workspace can resolve, in one round trip, keyed by asset id. */
        resolveAllAssetUrls(): Promise<RequestStatus<AssetUrlDirectory>>;
        openBlueprintInWorkspace(
            payload: PreviewStudioBlueprintOpenPayload & { projectPath: string },
        ): Promise<RequestStatus<void>>;
        save: {
            write(
                projectRef: DevModeSaveProjectRef,
                id: string,
                savedGame: unknown,
                capture?: string,
                metadata?: unknown,
                compatibility?: SaveCompatibilityStamp,
                playtimeSeconds?: number,
            ): Promise<RequestStatus<void>>;
            read(
                projectRef: DevModeSaveProjectRef,
                id: string,
            ): Promise<RequestStatus<{ record: DevModeSaveRecord | null }>>;
            listIds(projectRef: DevModeSaveProjectRef): Promise<RequestStatus<{ ids: string[] }>>;
            listHeaders(projectRef: DevModeSaveProjectRef): Promise<RequestStatus<{ headers: DevModeSaveHeader[] }>>;
            readPreview(projectRef: DevModeSaveProjectRef, id: string): Promise<RequestStatus<{ capture: string | null }>>;
            delete(projectRef: DevModeSaveProjectRef, id: string): Promise<RequestStatus<{ deleted: boolean }>>;
        };
        /** Clear every Dev Mode save slot and the persistence store for one project. */
        resetData(projectRef: DevModeSaveProjectRef): Promise<RequestStatus<void>>;
    };

    preview: {
        launch(projectPath: string, entry: GameRuntimeLaunchEntry): Promise<RequestStatus<{ status: PreviewStatus }>>;
        stop(projectPath: string): Promise<RequestStatus<{ status: PreviewStatus }>>;
        getStatus(projectPath: string): Promise<RequestStatus<{ status: PreviewStatus }>>;
        /** Clear the Preview save slots and persistence file; refuses while a preview is running. */
        resetData(projectPath: string): Promise<RequestStatus<void>>;
    };

    /**
     * Game processes owned by a test run.
     *
     * No `getStatus`: everything a test needs to know arrives on `onEvent`, in order. A polled
     * status could not distinguish the two exits a test cares about, which is the reason this
     * namespace exists next to `preview` rather than inside it.
     */
    gameTest: {
        launch(request: GameTestLaunchRequest): Promise<RequestStatus<GameTestLaunchResult>>;
        stop(projectPath: string, sessionId: string): Promise<RequestStatus<void>>;
        /**
         * Drive the session's game. `delivered` says the frame reached its control socket, never
         * that the game acted on it - what it did comes back through `onEvent`, in order with
         * everything else the game says.
         */
        sendCommand(
            projectPath: string,
            sessionId: string,
            command: GameTestCommand,
        ): Promise<RequestStatus<{ delivered: boolean }>>;
        onEvent(handler: (payload: GameTestEventPayload) => void): AppEventToken;
    };

    /**
     * Version control. Reads, plus the writes that only ever add a revision:
     * `initRepository`, `commit` and `checkpoint`. None of them can reach a conflict -
     * they extend the author's own branch and never move the working tree - so none
     * waits on a resolve UI. Merge and restore, which do move it, are still absent.
     * Every call is per project - Studio is one-project-one-window and the VCS
     * runtime is keyed by project path.
     */
    vcs: {
        /**
         * Ask first. Version control is optional - no native build exists for
         * macOS Intel or Windows ARM64 - and every other call below fails on a
         * host without one. Branch the UI on this; do not probe with try/catch.
         */
        getAvailability(): Promise<RequestStatus<VcsAvailability>>;
        isRepository(projectPath: string): Promise<RequestStatus<{ isRepository: boolean }>>;
        getInfo(projectPath: string): Promise<RequestStatus<VcsRepositoryInfo>>;
        /**
         * Create the repository and commit the working set into it. Fails when the
         * directory already has one. Always the author's explicit act: it writes
         * `.lore/` into their project and takes an exclusive, BLOCKING lock on it.
         */
        initRepository(projectPath: string, options?: VcsInitOptions): Promise<RequestStatus<VcsRepositoryInfo>>;
        /**
         * Working-tree changes since the last commit. On demand only - the scan
         * behind it records newly discovered directories into staged state, so a
         * timer that calls it reports deletions the author never made (§4.17).
         */
        getStatus(projectPath: string): Promise<RequestStatus<VcsStatus>>;
        /**
         * Record the working tree as a new revision: the window's pending saves are
         * flushed, the project is staged, committed, and the backend's stores are
         * forced to disk before this answers. Long; await it and show the failure.
         * "Nothing has changed" is one of those failures, and it is the answer.
         */
        commit(projectPath: string, options?: VcsCommitOptions): Promise<RequestStatus<VcsCommitResult>>;
        /**
         * The same pipeline, labelled a checkpoint. `revision: null` means there was
         * nothing to record - no repository, no backend, or an unchanged tree - which
         * is a success, because an empty revision per interval is not history.
         */
        checkpoint(projectPath: string, reason: VcsCheckpointReason): Promise<RequestStatus<{ revision: VcsCommitResult | null }>>;
        /**
         * Write one revision's content over the working tree and record it as a new revision.
         *
         * The only call on this surface that changes the author's files, and three properties are
         * part of the contract rather than implementation detail:
         *
         *  - a checkpoint is committed BEFORE anything is written, and a failure to take one aborts
         *    the restore rather than proceeding;
         *  - no revision is removed - restoring `#12` onto a project at `#61` produces `#62`, and
         *    `#13`..`#61` are all still there;
         *  - only paths under version control are touched, in either direction. `.nlstudio/`,
         *    `editor/cache`, `dist` and `.lore/` are outside the operation.
         *
         * Long: two commit pipelines plus a rewrite of the whole versioned tree. The caller must
         * leave any revision view and re-read every document once it resolves - the bytes under the
         * editors are no longer the ones they were read from.
         */
        restoreRevision(projectPath: string, revision: RevisionId, options?: VcsRestoreOptions): Promise<RequestStatus<VcsRestoreResult>>;
        /**
         * `includeDetails` costs one call per revision; leave it off unless the details are
         * shown. One call carries `kind`, `message`, `timestamp` and `author` together -
         * which is why the flag is named for all four rather than for the kind alone.
         */
        getHistory(projectPath: string, limit?: number, includeDetails?: boolean): Promise<RequestStatus<{ entries: VcsHistoryEntry[] }>>;
        /** File contents at a revision, base64-encoded. */
        readBlob(projectPath: string, revision: RevisionId, path: string): Promise<RequestStatus<{ contentBase64: string }>>;
        /**
         * The same file as the working tree holds it now, base64-encoded.
         *
         * The comparison's other side, and narrow by design: one repository-relative path, under
         * version control, under a size ceiling. `refusal: "tooLarge"` with no content is an
         * answer about a file that is really there. A path outside the project or outside version
         * control is a failure instead, because no comparison can name one.
         */
        readWorkingFile(projectPath: string, path: string): Promise<RequestStatus<VcsWorkingFileRead>>;
        /**
         * Every document at one revision, base64-encoded, in one round trip.
         *
         * `contentBase64: null` means the revision does not contain that path - which is
         * an answer and not a failure: a document added after the revision has to put its
         * editor in the same "missing, use defaults" state as at project open. Omit
         * `paths` to get whatever the revision holds that looks like a document.
         *
         * Batched because the first read of a revision on a project with a remote goes to
         * the network (docs/version-control.md §6). Await it and show progress.
         */
        readRevisionDocuments(projectPath: string, revision: RevisionId, paths?: string[]): Promise<RequestStatus<{ documents: { path: string; contentBase64: string | null }[] }>>;
        getChangedPaths(projectPath: string, from: RevisionId, to: RevisionId): Promise<RequestStatus<{ paths: string[] }>>;
        /**
         * What changed between two revisions, as changes rather than as bytes.
         *
         * Answered from a cache in the main process when the same pair was asked before, which is
         * sound because revisions are immutable. Read `tier` on every diff before deciding how to
         * draw it: a `structural` diff is the JSON paths whose values differ, with nothing in the
         * picture that knows what they mean, and drawing it like a `semantic` one tells the author
         * a generated id changing is a change they made. `complete: false` and `readFailure` both
         * have to be shown - the first is a truncated list, the second is an empty one that means
         * the opposite of "nothing changed".
         */
        diffRevisions(projectPath: string, from: RevisionId, to: RevisionId): Promise<RequestStatus<VcsRevisionDiffResult>>;
        /**
         * What the author has changed since the last version.
         *
         * **Never cache the result, and never poll this.** The working tree has already moved on by
         * the time it resolves, and the status read underneath scans - a scan that finds a new
         * directory records it into staged state, so polling manufactures deletions of things that
         * never existed (docs/version-control.md §4.17).
         */
        diffWorkingTree(projectPath: string): Promise<RequestStatus<VcsWorkingTreeDiffResult>>;
        /** base/mine/theirs for a merge. A missing `base` is an add/add, not an empty file. */
        getThreeWay(projectPath: string, mine: RevisionId, theirs: RevisionId, path: string): Promise<RequestStatus<VcsThreeWayResult>>;
        getMergeBase(projectPath: string, a: RevisionId, b: RevisionId): Promise<RequestStatus<{ base?: RevisionId }>>;
        /**
         * Whether this project is in the middle of a merge, and which paths are still open.
         *
         * **Ask on project open, not only after a sync.** A merge lives in the repository
         * and outlives the window: an author who closes Studio on a conflicted sync reopens
         * onto the same unfinished merge, and nothing in memory remembers it. Cheap and
         * local - a non-scanning status read plus a walk of the versioned working set.
         *
         * `conflicts` is empty for a merge with nothing left to decide, which is NOT the
         * same as `inProgress: false` - the merge is open until it is committed or
         * abandoned.
         */
        getMergeState(projectPath: string): Promise<RequestStatus<VcsMergeState>>;
        /**
         * Tier two: the three-way merge of ONE conflicted document, change by change.
         *
         * Built from the three copies the merge left beside the file, so it needs no revision
         * graph and no base lookup. Records nothing and remembers nothing - the choices taken on
         * it live in the window that asked, exactly as the whole-file ones do.
         *
         * **`blocked` is a normal answer and must be drawn.** Most paths have no spec, most specs
         * have no three-way merge yet, and one that has one may still refuse to write itself back;
         * all three keep the path at tier one, and hiding the row would make "Studio cannot do
         * this here" indistinguishable from "there is nothing left to decide here".
         */
        getMergeDocument(projectPath: string, path: string): Promise<RequestStatus<VcsMergeDocument>>;
        /**
         * Settle conflicted paths by taking one side, or by taking the working tree as it is.
         *
         * **Records nothing.** Settling is not committing: the merge stays open until
         * `commit` closes it, which is what lets the author decide one file, look, and then
         * decide the next.
         *
         * `mine` and `theirs` OVERWRITE the working tree for those paths, so re-read every
         * document named - an editor still holding the pre-merge bytes writes them straight
         * back over the side the author just chose. `working-tree` writes nothing and
         * accepts the bytes on disk verbatim, which is how an answer neither side wrote
         * gets settled: write the file first, then call this.
         */
        resolveConflicts(projectPath: string, paths: string[], choice: VcsConflictChoice): Promise<RequestStatus<VcsMergeResolveResult>>;
        /**
         * Take one side per path and close the merge with a commit.
         *
         * The whole of "take one side, whole", as ONE operation: settling and recording are a
         * single queued act so that nothing - notably the checkpoint timer - can commit the
         * author's merge in between under its own message and kind.
         *
         * **This writes the author's files** (each side overwrites its path) and then records a
         * revision, so the caller carries a restore's obligations: hold the workspace in its
         * view, release before leaving it, and re-read every document once it resolves.
         *
         * A path left out of `decisions` that the merge has not settled makes the commit fail
         * with the backend's own sentence, which names the path.
         */
        completeMerge(projectPath: string, decisions: VcsMergeDecision[], options?: VcsCommitOptions): Promise<RequestStatus<VcsMergeCompletion>>;
        /** Undo a choice. All three sides are still on disk, so it costs nothing. */
        unresolveConflicts(projectPath: string, paths: string[]): Promise<RequestStatus<VcsMergeResolveResult>>;
        /**
         * Merge these paths again from scratch, DISCARDING the working-tree bytes for them.
         *
         * Unresolving takes a decision back; this throws the edits away as well. Re-read
         * every path named.
         */
        restartConflicts(projectPath: string, paths: string[]): Promise<RequestStatus<VcsMergeState>>;
        /**
         * Abandon the merge and put the working tree back to before it started.
         *
         * A COMPLETE rollback - measured, not hoped for: every file back to its pre-merge
         * content and the merge's leftovers deleted. It writes the author's files, so
         * re-read every document once it resolves.
         */
        abortMerge(projectPath: string): Promise<RequestStatus<VcsMergeState>>;
        /**
         * The server this project synchronises with, or null when it has none.
         *
         * A LOCAL read: it reads the repository's own config and opens no socket, so it
         * is safe to ask whenever a panel needs to know which controls to offer. Whether
         * that server can be reached is a different, slower question - `getSyncState`.
         */
        getRemote(projectPath: string): Promise<RequestStatus<{ url: string | null }>>;
        /**
         * Point the project at a server, or disconnect it by passing null.
         *
         * Deliberately does not contact it. Configuring and reaching are separate acts,
         * so this works with the network down and answers immediately.
         */
        setRemote(projectPath: string, url: string | null): Promise<RequestStatus<{ url: string | null }>>;
        /**
         * Where this branch stands against its server.
         *
         * **The one call on this surface that waits on a network**: up to ~2s when
         * nothing answers, which is measured rather than estimated. Only ever call it
         * because someone asked, or right after an operation that changed the answer -
         * never on project open and never on a timer. An unreachable server answers
         * `remoteAvailable: false`; that is information, not an error.
         */
        getSyncState(projectPath: string): Promise<RequestStatus<VcsSyncState>>;
        /**
         * The sign-in this project uses at its server, and the one it could.
         *
         * A LOCAL read - no socket - so a panel may ask it on open. `session` is null on a
         * project whose server does not ask who is calling, which is every bare `loreserver`,
         * and on one that does not use the sign-in held for its server - never asked, or
         * answered no - which then comes back as `available`.
         */
        getServerSession(projectPath: string): Promise<RequestStatus<VcsProjectServerSession>>;
        /**
         * Ask whether this project uses the sign-in held for its server.
         *
         * The question goes up in a window of Studio's own and the main process records the
         * answer; what comes back is where the project stands afterwards. Asks even where the
         * answer was once no - calling this is the author asking again.
         *
         * `remoteOrigin` asks about a server the project is not connected to yet, and the answer is
         * then about that server.
         */
        useServerSession(projectPath: string, remoteOrigin?: string): Promise<RequestStatus<VcsProjectServerSession>>;
        /**
         * Sign this installation in to this project's server with a token its operator
         * issued.
         *
         * **Goes to the network**, and to two different places: the sign-in endpoint,
         * then the server itself so the answer can say whether the two ends can work
         * together. Failures carry a coded reason rather than a sentence, because the
         * backend reports four unrelated transport problems with one string.
         *
         * The token is handed on and forgotten. It is not stored by Studio and does not
         * come back in the response.
         */
        signIn(projectPath: string, authUrl: string, token: string): Promise<RequestStatus<VcsSignInOutcome>>;
        /**
         * Put a server's certificate authority into this account's trust store.
         *
         * **Changes a setting of the operating system**, which nothing else on this
         * interface does. Only a certificate Studio itself wrote is eligible.
         *
         * Names no project, unlike the rest of this section: an authority is trusted for
         * the account, and the window that asks is the server-trust prompt, which has no
         * project of its own.
         */
        trustAuthority(certificatePath: string): Promise<RequestStatus<{ installed: boolean; output: string }>>;
        /**
         * Stop this project using the sign-in held for its server. Local.
         *
         * Per project: the sign-in stays on this machine for the projects that use it, and
         * taking it off altogether is `forgetServer`.
         */
        signOut(projectPath: string): Promise<RequestStatus<{ session: null }>>;
        /**
         * Ask an `nlteam://` address what is behind it.
         *
         * **Goes to the network.** The first step of adding a server, and the only one
         * that happens before the author has decided anything: the answer says whether
         * to carry on, to ask about a certificate, or to say nothing was there.
         */
        probeServer(address: string): Promise<RequestStatus<VcsServerProbe>>;
        /**
         * Every server this installation is signed in to. A local read, and the only
         * one of these calls that takes no project.
         *
         * Settings is the caller: servers belong to the machine, so they are listed and
         * managed with no project open.
         */
        listServers(): Promise<RequestStatus<{ servers: VcsServerSession[] }>>;
        /**
         * Sign in to the server a token names, rather than to a project's server.
         *
         * **Goes to the network.** Pass empty strings for the two addresses: a token
         * carries both, and they are asked for only after this answers that it does not.
         *
         * `description` is what `probeServer` just answered. Passing it is how the server
         * keeps its own name without this reaching the same address a second time.
         */
        addServer(
            authUrl: string,
            remoteUrl: string,
            token: string,
            description?: VcsServerDescription,
        ): Promise<RequestStatus<VcsAddServerOutcome>>;
        /**
         * Ask one server what it is now. **Goes to the network.**
         *
         * Records the name, version and capabilities it answers with, and nothing else:
         * the account and the addresses are untouched, so this is not a sign-in. A server
         * added before Studio kept any of that is what this exists for. One that does not
         * answer leaves its record as it was.
         */
        refreshServer(remoteOrigin: string): Promise<RequestStatus<{ servers: VcsServerSession[] }>>;
        /** Take a server off this machine, token and record together. Local. */
        forgetServer(remoteOrigin: string): Promise<RequestStatus<{ servers: VcsServerSession[] }>>;
        /**
         * Exchange a username and password for a token, where a server offers it.
         *
         * **Goes to the network, and carries no token** - this is where one comes from,
         * so it names the endpoint rather than a server this installation already knows.
         * Hand the token straight to {@link addServer}; it is the same kind an operator
         * would have minted, so nothing after this point differs by how it arrived.
         *
         * A server says one thing about credentials however they were wrong, so the
         * outcome says `refused` and nothing more precise. Do not keep the password.
         */
        signInWithPassword(
            authUrl: string,
            username: string,
            password: string,
            code?: string,
        ): Promise<RequestStatus<VcsPasswordSignInOutcome>>;
        /**
         * Sign in through the system browser, on a server that announces `oauth`.
         *
         * Opens the server's approval page and waits for the person to finish there (up to
         * five minutes). Hand the token to {@link addServer} exactly as a password sign-in's.
         */
        signInWithBrowser(authUrl: string): Promise<RequestStatus<VcsBrowserSignInOutcome>>;
        /**
         * Hand the waiting {@link signInWithBrowser} the address the browser was sent back
         * to, when that redirect did not reach Studio by itself.
         */
        completeBrowserSignIn(callbackUrl: string): Promise<RequestStatus<{ outcome: VcsBrowserCallbackOutcome }>>;
        /** Begin a device sign-in: the code to show, and the page it is typed on (opened too). */
        startDeviceSignIn(authUrl: string): Promise<RequestStatus<VcsDeviceSignInStart>>;
        /** Wait for the device sign-in {@link startDeviceSignIn} began. Answers as {@link signInWithBrowser} does. */
        finishDeviceSignIn(): Promise<RequestStatus<VcsBrowserSignInOutcome>>;
        /** Stop waiting for that device sign-in. */
        cancelDeviceSignIn(): Promise<RequestStatus<Record<string, never>>>;
        /**
         * Put this project on a server: register it, connect it, send it.
         *
         * **Goes to the network, and writes on both ends.** It is the only way a project
         * reaches a server: a repository made there and never filled is one that cannot be
         * fetched, so Studio writes the project first and registers what it wrote.
         */
        publishProject(
            projectPath: string,
            remoteOrigin: string,
            name: string,
        ): Promise<RequestStatus<VcsPublishOutcome>>;
        /**
         * Which repositories this machine already holds, by id. Local.
         *
         * The answer to "do I already have this one" for a project a server lists. Keyed on
         * the repository id and never on the name, because two projects share a name and a
         * folder gets renamed.
         *
         * **Reads `.lore/id` and `.lore/config.toml` as files; opens no repository.** Lore's
         * lock is exclusive and blocking, so a sweep that opened stores would never return
         * on the first project the author already has open.
         */
        listLocalRepositories(): Promise<RequestStatus<{ repositories: VcsLocalRepository[] }>>;
        /**
         * Take a remembered project's server address off, from the launcher. Local.
         *
         * Refused while a workspace window has the project open.
         */
        detachRecentProject(path: string): Promise<RequestStatus<void>>;
        /**
         * Send this branch's revisions to the server. Writes nothing locally, so a
         * failure leaves the project exactly as it was.
         *
         * A diverged branch fails with the backend's own sentence, which names the
         * remedy: sync first, then push again. `alreadyPushed` is a SUCCESS.
         */
        push(projectPath: string): Promise<RequestStatus<VcsPushResult>>;
        /**
         * Bring the server's revisions down into the working tree.
         *
         * **Changes the author's files**, with the same obligation a restore carries:
         * re-read every document once it resolves, or an editor still holding the
         * pre-sync version will write it back over what arrived.
         *
         * Refused when the working tree is dirty - a sync of a diverged branch merges,
         * and a merge must not land on uncommitted work. `conflicts` non-empty is a
         * SUCCESS that must stop the caller: the tree is already written and Studio has
         * no way to resolve them yet.
         */
        sync(projectPath: string): Promise<RequestStatus<VcsSyncResult>>;
        /**
         * Copy a repository from a server into a local folder, which must be empty or
         * absent. The only call here with no `projectPath`: there is no project at the
         * destination until it finishes.
         */
        clone(url: string, destination: string): Promise<RequestStatus<{ root: string; branch: string; fileCount: number }>>;
    };

    /**
     * The Team protocol: everything a server can be asked, and how it says something changed.
     *
     * Deliberately five members however many things a server can do. `call` names a method
     * the server declared it serves, and what that method takes and answers is typed in
     * `@shared/types/team` rather than here. Nothing in a renderer should reach this
     * directly - `lib/team` wraps each call so the parameters and the answer are typed
     * together in one place.
     */
    team: {
        /**
         * Open a session with one server, and say where it stands.
         *
         * Answers at once, usually with `connecting`. What tells a screen it is ready is
         * {@link onConnectionChanged}; waiting here would be a screen that hangs on a
         * server that is switched off.
         */
        open(remoteOrigin: string): Promise<RequestStatus<TeamConnection>>;
        /** Where every server Studio knows about stands. Local; opens nothing. */
        connections(): Promise<RequestStatus<{ connections: TeamConnection[] }>>;
        /** Ask a server something, over its session. Opens one if there is none. */
        call(remoteOrigin: string, method: string, params?: unknown): Promise<RequestStatus<TeamCallOutcome>>;
        /**
         * Ask to be told about a topic.
         *
         * Held for this window and dropped when it closes, so a screen that forgets to
         * unsubscribe costs nothing beyond its own lifetime. The sequence that comes back
         * says where the topic stood; anything other than the number last seen means read
         * the collection again.
         */
        subscribe(remoteOrigin: string, topic: string): Promise<RequestStatus<TeamSubscribeOutcome>>;
        unsubscribe(remoteOrigin: string, topic: string): Promise<RequestStatus<void>>;
        /** Something happened on a topic this window asked about. */
        onEvent(handler: (message: TeamEventMessage) => void): AppEventToken;
        /** A session opened, dropped, or was refused. Sent to every window. */
        onConnectionChanged(handler: (payload: { connection: TeamConnection }) => void): AppEventToken;
        /**
         * Move a file between this project and a server, or ask how far one has got.
         *
         * ⚠ Names a path; never carries a byte. The reading, the writing and the connection all
         * happen in the main process - see `@shared/types/teamTransfer`.
         */
        transfer(request: TeamTransferRequest): Promise<RequestStatus<TeamTransferOutcome>>;
        /**
         * An account's avatar, as a `data:` URL, or null where it has none or it could not be read.
         * `path` is the `avatarUrl` the server put in a profile; the token stays in the main process.
         */
        avatar(remoteOrigin: string, path: string): Promise<RequestStatus<{ dataUrl: string | null }>>;
        /**
         * Back Studio's settings up to a server, or read them back. Settings and the launcher only;
         * the renderer composes and checks the document, the main process only carries it.
         */
        studioConfig(request: TeamStudioConfigRequest): Promise<RequestStatus<TeamStudioConfigOutcome>>;
        /**
         * Put one artifact of this project's last build on its server. Names a path; the main
         * process holds it to the artifacts the last build recorded and does the reading.
         */
        uploadBuild(request: TeamUploadBuildRequest): Promise<RequestStatus<{ build: TeamBuild }>>;
        /** How far an upload this window started has got. */
        onUploadProgress(handler: (payload: { artifact: string; sent: number; total: number }) => void): AppEventToken;
        /** Put one picture (a `data:` URL) beside this project's comments on its server. */
        uploadAttachment(remoteOrigin: string, projectId: string, dataUrl: string): Promise<RequestStatus<{ attachment: TeamAttachment; url: string }>>;
    };

    gameBuild: {
        start(projectPath: string, entry: GameRuntimeLaunchEntry, request: GameBuildRequest): Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>;
        cancel(projectPath: string): Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>;
        getStatus(projectPath: string): Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>;
        selectOutputDir(defaultPath?: string): Promise<RequestStatus<{ path: string | null }>>;
        /** Run the build's checks without building; advisory, `start` re-checks. */
        preflight(projectPath: string, request: GameBuildRequest): Promise<RequestStatus<{ findings: BuildPreflightFinding[] }>>;
        /**
         * Produce a patch for a build of this project. Reports through the same
         * snapshot `getStatus` polls and the same console `start` writes to,
         * because it is the same session - the two cannot run at once.
         */
        exportPatch(
            projectPath: string,
            entry: GameRuntimeLaunchEntry,
            request: GamePatchExportRequest,
        ): Promise<RequestStatus<{ state: GameBuildStateSnapshot }>>;
        /** Where to write a patch; null when the author closes the dialog. */
        selectPatchFile(defaultPath?: string): Promise<RequestStatus<{ path: string | null }>>;
        /** The build a patch is measured against - a package file, not a folder. */
        selectPatchBaseline(defaultPath?: string): Promise<RequestStatus<{ path: string | null }>>;
        /**
         * What this project's last run of the build pipeline came to. Null for a project that has
         * never been built.
         */
        readLastRun(projectPath: string): Promise<RequestStatus<{ run: LastGameBuildRun | null }>>;
        /**
         * Show the last run's output folder in the desktop's file manager. The folder is the one
         * the pipeline recorded; this names only the project.
         */
        revealOutput(projectPath: string): Promise<RequestStatus<{ revealed: boolean }>>;
        /**
         * What a build folder says about itself: the variant it was compiled as, the application
         * name and version it carries, and when it was built. Fails, with the reason, on a path
         * that holds no game.
         */
        readPatchBaseline(path: string): Promise<RequestStatus<{
            appTagId: string | null;
            productName: string | null;
            version: string | null;
            builtAt: string | null;
            /** False when the build was made without a distribution key, so it reads no patch. */
            acceptsPatches: boolean;
        }>>;
    };

    /**
     * The machine's code-signing credential vault. Machine-level, not per
     * project: a project only ever stores a credential id, so opening it
     * elsewhere leaves the id dangling until the same credential is imported
     * there.
     *
     * No call returns a password. `import` is the one direction a secret
     * travels - up, once, straight into the OS keyring.
     */
    /**
     * The project's distribution key: the one value that ties a shipped build to
     * the project that made it, so an add-on produced later can be read by that
     * build and recognised as coming from the same place.
     *
     * Minting is the only operation. Nothing reads it back — it lives in the
     * project manifest, travels with the project, and is never shown.
     */
    distribution: {
        /**
         * Mint a key. Replacing an existing one is the caller's decision and its
         * consequence: builds already shipped under the old key stop accepting
         * add-ons made after the replacement.
         */
        createKey(): Promise<RequestStatus<{ key: string }>>;
    };
    signing: {
        /** Redacted credentials: metadata only. */
        list(): Promise<RequestStatus<{ credentials: SigningCredential[] }>>;
        /**
         * File fields are absolute paths the author picked; the vault copies each
         * one in. Secret fields are plain text - do not log the payload or hold
         * it after the call resolves.
         */
        import(input: SigningCredentialImport): Promise<RequestStatus<{ credential: SigningCredential }>>;
        remove(id: string): Promise<RequestStatus<{ removed: boolean }>>;
        /** Certificate subject / issuer / validity / thumbprint, for display. */
        inspect(id: string): Promise<RequestStatus<SigningInspectResult>>;
        /**
         * The signing keys inside a keystore the author has picked but not
         * imported yet, so the import form can offer them. `storePassword` is
         * plain text and travels the same one way `import` does.
         */
        keystoreAliases(file: string, storePassword: string): Promise<RequestStatus<{ aliases: string[] }>>;
        /**
         * The code-signing identities in this Mac's keychains, so the import form
         * can offer them rather than asking for a certificate name typed out by
         * hand. Empty on every other host. Names certificates only - no key
         * material is read.
         */
        macIdentities(): Promise<RequestStatus<{ identities: MacSigningIdentity[] }>>;
        /** Generate a Player publisher key, saving a backup where the author picks. `null` when cancelled. */
        generatePlayerKey(label: string): Promise<RequestStatus<{ credential: SigningCredential | null }>>;
    };

    /**
     * Plugin build-config secrets, in the same machine vault the signing
     * passwords live in. The value goes up once and a handle comes back; there is
     * no entry that reads a value out.
     */
    pluginBuildSecret: {
        /**
         * Seal `value` and answer the handle the project stores. Pass `handle` to
         * fill in one the project already refers to. `value` is plain text - do
         * not log it or hold it after the call resolves.
         */
        set(value: string, handle?: string): Promise<RequestStatus<{ handle: string; available: boolean }>>;
        /**
         * Whether the secret behind a handle is on this machine. False is the
         * ordinary answer for a project a collaborator configured, and means
         * "set, not available here" rather than "empty".
         */
        available(handle: string): Promise<RequestStatus<{ available: boolean }>>;
    };

    blueprintPersistence: {
        getAll(projectRef: BlueprintPersistenceProjectRef): Promise<RequestStatus<{ values: Record<string, unknown> }>>;
        getValue(projectRef: BlueprintPersistenceProjectRef, key: string): Promise<RequestStatus<{ value: unknown }>>;
        setValue(projectRef: BlueprintPersistenceProjectRef, key: string, value: unknown): Promise<RequestStatus<void>>;
        removeValue(projectRef: BlueprintPersistenceProjectRef, key: string): Promise<RequestStatus<void>>;
    };

    blueprintNetwork: {
        /**
         * One Fetch node request, issued by the main process for a Dev Mode preview.
         *
         * `projectPath` decides whose Allow HTTP setting applies; the handler reads it off disk
         * rather than taking the renderer's word for it.
         */
        fetch(
            projectPath: string,
            request: BlueprintNetworkFetchRequest,
        ): Promise<RequestStatus<{ result: BlueprintNetworkFetchResult }>>;
    };

    blueprintPointer: {
        /**
         * One Move Mouse node request, performed by the main process for a Dev Mode preview.
         *
         * The point is in CSS pixels from the top-left of the web contents. The window it belongs
         * to is the one that sent it - the renderer never names a window, and could not usefully:
         * the only position it can speak about is a position inside itself.
         */
        move(request: BlueprintPointerMoveRequest): Promise<RequestStatus<{ result: BlueprintPointerMoveResult }>>;
    };

    blueprintExternalLink: {
        /**
         * One Open Link node request, decided and performed by the main process for a Dev Mode
         * preview.
         *
         * Only the address crosses. The handler decides on its scheme, as the shipped game's main
         * process does, and takes whose request it is from the window - so a preview refuses
         * exactly what the shipped game refuses, and a distrusted project refuses it here first.
         */
        open(
            request: BlueprintOpenExternalRequest,
        ): Promise<RequestStatus<{ result: BlueprintOpenExternalResult }>>;
        /**
         * One runtime plugin's request, decided against that plugin's declared patterns.
         *
         * No project path: a plugin's declaration is the plugin's, identical in every project it is
         * installed into, so the project is not what decides this one.
         */
        openForPlugin(
            pluginId: string,
            request: BlueprintOpenExternalRequest,
        ): Promise<RequestStatus<{ result: BlueprintOpenExternalResult }>>;
    };

    blueprintProgress: {
        /**
         * One Export Progress node request, performed by the main process for a Dev Mode preview.
         *
         * `projectPath` decides which title's document is written; the handler derives the key from
         * the project's identity rather than taking one from the renderer, so a preview writes the
         * same file the shipped build would and can reach no other.
         */
        write(
            projectPath: string,
            request: GameProgressExportRequest,
        ): Promise<RequestStatus<{ result: GameProgressExportResult }>>;
        /** One Import Progress node request, read from the same file and keyed the same way. */
        read(projectPath: string): Promise<RequestStatus<{ result: GameProgressImportResult }>>;
    };

    pluginPermissions: {
        request(request: PluginPermissionRequest): Promise<RequestStatus<PluginPermissionPromptResult>>;
        grant(
            request: PluginPermissionRequest,
            decision: PluginPermissionDecision,
        ): Promise<RequestStatus<PluginPermissionGrantResult>>;
    };

    plugins: {
        list(): Promise<RequestStatus<{ plugins: PluginListItem[] }>>;
        installLocal(): Promise<RequestStatus<PluginInstallResult>>;
        setEnabled(pluginId: string, enabled: boolean): Promise<RequestStatus<PluginListItem>>;
        approve(pluginId: string): Promise<RequestStatus<PluginApproveResult>>;
        uninstall(pluginId: string): Promise<RequestStatus<void>>;
        revoke(pluginId: string): Promise<RequestStatus<PluginListItem>>;
        getWorkspacePlugins(): Promise<RequestStatus<{ plugins: WorkspacePluginDescriptor[] }>>;
        getRuntimePlugins(): Promise<RequestStatus<{
            plugins: RuntimePluginDescriptor[];
            /** Enabled runtime plugins this project leaves out, and why. */
            excluded: RuntimePluginExclusion[];
        }>>;
        reportLoadError(pluginId: string, error: string | null): Promise<RequestStatus<PluginListItem>>;
        getLocaleContributions(): Promise<RequestStatus<{ contributions: LocaleContribution[] }>>;
        onLocalesChanged(handler: (change: { version: number }) => void): AppEventToken;
        registryFetch(): Promise<RequestStatus<PluginRegistryFetchResult>>;
        /** A store thumbnail as a `data:` URL, fetched and cached by main. Null when there is none. */
        registryIcon(pluginId: string): Promise<RequestStatus<{ icon: string | null }>>;
        installFromRegistry(pluginId: string): Promise<RequestStatus<PluginInstallResult>>;
    };

    uiTemplates: {
        registryFetch(): Promise<RequestStatus<UITemplateFetchResult>>;
        fetchBundle(templateId: string): Promise<RequestStatus<UITemplateBundle>>;
        /** Documents only, for the store's cards. See {@link UITemplatePreview}. */
        fetchPreviews(templateIds: string[]): Promise<RequestStatus<UITemplatePreview[]>>;
        /** Theme poster images, for the browse level. */
        fetchThemePreviews(themeIds: string[]): Promise<RequestStatus<UIThemePreview[]>>;
    };

    /** Project templates bundled with this build (resources/templates). */
    projectTemplates: {
        list(): Promise<RequestStatus<ProjectTemplateDescriptor[]>>;
        /** `locale` picks the template's own copy of its content written in that language, if it has one. */
        scaffold(templateId: string, projectPath: string, locale?: string, leaveOut?: string[]): Promise<RequestStatus<{ filesCopied: number; locales: string[]; dependencies: string[]; contentLocale?: string; leftOut: string[] }>>;
        /** A template's interface documents, to bring a page out of it into an open project. */
        readInterface(templateId: string, locale?: string): Promise<RequestStatus<ProjectTemplateInterfaceContent>>;
        /** A template's own asset files, by id. An id the template does not ship is left out. */
        readAssets(templateId: string, assetIds: string[], locale?: string): Promise<RequestStatus<ProjectTemplateAssetContent[]>>;
    };

    assets: {
        /**
         * The bytes behind a remote asset's URL, fetched by main.
         *
         * The only way a renderer may obtain them: renderers do not talk to the network, so neither
         * `fetch()` nor an `<img src>` pointed at a project's remote URL is allowed. Pass
         * `validators` from the asset's record to make the request conditional — an unchanged asset
         * then answers `not-modified` and transfers nothing.
         */
        fetchRemote(url: string, validators?: RemoteAssetValidators): Promise<RequestStatus<RemoteAssetFetchResult>>;

        /**
         * Ask for a folder and copy the named library files into it.
         *
         * The dialog belongs to this call: a folder the renderer picks for itself is granted read
         * access only, so the copying has to happen on the side that can widen the grant. Cancelling
         * the dialog is a success carrying `canceled: true`, not a failure.
         */
        exportToFolder(entries: AssetExportEntry[]): Promise<RequestStatus<AssetExportResult>>;

        /**
         * Ask where to save one library file, and write it there.
         *
         * The single-file half of {@link exportToFolder}: the author names the file in the dialog
         * instead of taking the name the library holds. Main writes the copy for the same reason,
         * and cancelling is a success carrying `canceled: true`. Bundle assets are directories and
         * belong on `exportToFolder`.
         */
        exportToFile(entry: AssetExportFileEntry): Promise<RequestStatus<AssetExportFileResult>>;

        /**
         * Moving an asset's bytes between two workspace windows of one Studio process.
         *
         * A window may read only its own project, so a paste into another project cannot open the
         * files the copied rows reference. `offer` asks main to vouch for a manifest the copying
         * window can read and hands back a token to put on the clipboard; `redeem` trades that token
         * for read access to exactly those files. Bytes and paths never cross on the clipboard, and
         * a token main did not mint answers `available: false` rather than failing - see
         * `@shared/types/assetTransfer`.
         */
        transfer: {
            offer(entries: AssetTransferEntry[]): Promise<RequestStatus<AssetTransferOfferResult>>;
            redeem(token: string): Promise<RequestStatus<AssetTransferRedeemResult>>;
        };
    };

    /**
     * The platform clipboard, for the editor selections that move between project windows.
     *
     * One project per window means one renderer process per window, so an editor's own clipboard
     * cannot leave the window that filled it. These two put the selection where every window can
     * reach it, under a private format name. `stored: false` and `payload: null` are ordinary
     * answers - a payload main declined, or a clipboard holding something else - and neither is a
     * failure. See `@shared/types/studioClipboard`.
     */
    clipboard: {
        beginUiPublication(kind: "ui-elements" | "ui-surfaces"): Promise<RequestStatus<{ stored: boolean; publicationId?: number }>>;
        writeEditorSelection(kind: StudioClipboardKind, payload: string, publicationId?: number): Promise<RequestStatus<{ stored: boolean }>>;
        readEditorSelection(kind: StudioClipboardKind): Promise<RequestStatus<{ payload: string | null }>>;
        /** The clipboard's plain text; `null` when it holds none. Read by the blueprint canvas's text paste. */
        readPlainText(): Promise<RequestStatus<{ text: string | null }>>;
        /** Put plain text on the clipboard, replacing what is there. Written by the blueprint canvas's Copy as Text. */
        writePlainText(text: string): Promise<RequestStatus<{ stored: boolean }>>;
        /** Put a base64 PNG image on the clipboard, replacing what is there. Written by the blueprint canvas's Copy as Image. */
        writeImage(pngBase64: string): Promise<RequestStatus<{ stored: boolean }>>;
    };

    /**
     * Author-supplied 2D model runtimes. Studio-internal and deliberately *not* on the plugin facade:
     * this writes a megabyte of generated code into the project, and a plugin has no business asking
     * for that.
     */
    puppetRuntimes: {
        /**
         * Compile a named runtime from the SDK archive at `archivePath` into the project.
         *
         * Only for runtimes whose registry entry offers `sdk-zip`; the host refuses the rest. There is
         * no matching verb for a prebuilt adapter — that is a directory copy plus a trial load, both of
         * which the renderer can already do (see `installPrebuiltPuppetRuntime`).
         */
        installSdk(
            runtimeId: string,
            projectPath: string,
            archivePath: string,
        ): Promise<RequestStatus<PuppetRuntimeInstallResult>>;
    };

    privileged: RendererPrivilegedBootstrapInterface;
}

/**
 * What the page's global holds: not the bridge, but the one way to take it.
 *
 * ⚠ **Plugin code shares the page's realm**, so anything on the global is plugin code's too, and
 * Electron defines the exposed property so it cannot be deleted. The bridge used to sit there in
 * full: a plugin whose manifest asked for nothing could list, read, write and delete every file the
 * window could reach, all through calls main had no way to tell from Studio's own. Now Studio's
 * bootstrap (`renderer/lib/app/bridge.ts`) takes it once, before the page has loaded anything but
 * Studio, and hardens this before the first plugin module is imported - after which the global
 * answers nothing at all, and a plugin has the facade its permissions were checked against.
 */
export interface RendererGlobalBridge {
    acquire(): RendererPreloadedInterface;
    harden(): void;
    isHardened(): boolean;
}

declare global {
    interface Window {
        [RendererInterfaceKey]: RendererGlobalBridge;
    }
}
