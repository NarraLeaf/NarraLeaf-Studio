import { resolveBuildTargets, isDesktopTarget, isMobileTarget, type GameBuildMobileTarget } from "./buildTargets";
export { isDesktopTarget, isMobileTarget, type GameBuildMobileTarget } from "./buildTargets";
import { refuseDistrustedOperation } from "../../utils/projectTrustGate";
import { projectHeldElsewhereRefusal } from "../../utils/projectSessionGate";
import crypto from "crypto";
import os from "os";
import { existsSync } from "fs";
import { unpatchedFsPromises as fs } from "../../../../utils/unpatchedFs";
import { readFile as readStudioFile } from "fs/promises";
import path from "path";
import { app as electronApp, safeStorage, shell, utilityProcess, type UtilityProcess } from "electron";
import { ASSET_ARCHIVE_FILENAME, ARCHIVE_READER_FILENAME, requirePrivateBindings, wrapPackKey } from "@narraleaf/bindings";
import { App } from "@/app/app";
import { CacheNamespace, UserDataNamespace } from "@shared/types/constants";
import { electronBuilderCacheRoot } from "../storage/cacheInventory";
import type { DevModeConsoleLogPayload } from "@shared/types/devMode";
import type { GameRuntimeLaunchEntry } from "@shared/types/gameRuntime";
import { assetCompressionDidSomething, currentGameBuildPlatform, deriveAndroidVersionCode, deriveGameAppId, deriveIosBundleVersion, hostBuildLimitsSentence, hostCanBuildFormat, hostCanBuildTarget, hostPackagesWithoutPlatformTools, iosAppDirectoryName, isDesktopBuildPlatform, mobileExportFileName, normalizeAndroidPackageName, normalizeGameBuildArch, normalizeIosBundleId, webExportDirName, webExportZipName, type AssetCompressionReport, type AssetCompressionTrackReport, type BuildPreflightFinding, type GameBuildArch, type GameBuildDesktopPlatform, type GameBuildFormat, type GameBuildMobilePlatform, type GameBuildPlatform, type GameBuildRequest, type GameBuildStateSnapshot, type GameBuildTarget, type GamePatchExportRequest, type GameBuildRunKind, type LastGameBuildRun, type ShippedAssetReport } from "@shared/types/gameBuild";
import type { StudioTaskProgress } from "@shared/types/studioTask";
import {
    buildPlayerIndexHtml,
    buildPlayerManifest,
    derivePlayerGameId,
    derivePlayerPublisher,
    playerExportFileName,
    readPlayerProjectSettings,
} from "@shared/player/playerPackage";
import {
    readAssetCompressionConfiguration,
    resolveAudioCompression,
    resolveImageCompression,
    resolveVideoCompression,
    type AssetCompressionConfiguration,
} from "@shared/types/assetCompression";
import { SIGNING_CREDENTIAL_PLATFORM, SIGNING_CREDENTIAL_SECRET_FIELDS, signingNotarizes, type ResolvedAppleNotarization, type ResolvedSigningMaterial, type SigningPlatform } from "@shared/types/signing";
import { resolveGameRuntimeInitialBackgroundColor } from "@shared/utils/gameRuntimeEntrySurface";
import { Fs } from "@shared/utils/fs";
import type { ProjectConfigData } from "@shared/utils/nlproj";
import {
    buildDependencyPlatformKey,
    checkBuildDependencies,
    checkIcon,
    checkOutputDir,
    collectBuildDependencyRequirements,
    collectSidecarRequirements,
    daysUntil,
    findGpgBinary,
    isValidProjectVersion,
    MIN_ICON_SIZE,
    readMobileOrientation,
    readProjectIdentifier,
    readProjectSigningIds,
    readProjectVersion,
    sidecarLosesExecBit,
    sidecarTargetPlatform,
    signingCredentialSupportedOnHost,
    signingExpiryCode,
    signingPlatformForTarget,
    signingReachesNetwork,
    unprotectedTargetCodes,
    type ProjectSigningIds,
} from "./preflight";
import { formatArtifactSizeReport, measureBuildArtifacts } from "./artifactSize";
import { layerDescriptor } from "./layerDescriptor";
import { readLastGameBuildRun, writeLastGameBuildRun } from "./lastRunRecord";
import { TrustedBuildOutputs, type TrustedBuildOutput } from "./trustedBuildOutput";
import { planFolderReveal } from "../../utils/folderReveal";
import { optimizeProjectImages } from "./optimizeAssetImages";
import { findResizableImages } from "@shared/build/imageResizeEligibility";
import { assembleDevModeBundleFromProjectPath } from "../devMode/pipeline/bundleAssembler";
import { readPublishedPluginData } from "../pluginRuntimeData";
import { compressProjectMedia } from "./compressAssetMedia";
import { openWebImageCodec } from "./webImageCodec";
import { findMacSigningIdentities, macIdentityPresent } from "./macSigningIdentity";
import { findSigntool } from "./signtoolDiscovery";
import { ensureDesktopIcon } from "./desktopIcons";
import type { CommandLineSigningCredential } from "../../commandLineSigning";
import { readIconSlotSizes, writeScaledIcons } from "./mobileIcons";
import { loadMobileShellTemplateForApp } from "./mobileShellTemplate";
import { resolveMobileSigningIdentity } from "./mobileSigningIdentity";
import { payloadExceedsLimit } from "../../../../buildWorker/mobile/runMobileRepack";
import { ANDROID_PROJECT_ICON_SLOTS, assertAndroidProjectDestinationAvailable } from "../../../../buildWorker/androidProject/generateAndroidProject";
import {
    collectAndroidProjectOutputFindings,
    resolveAndroidProjectOutputLayout,
    resolveArtifactBaseName,
    resolveBuildOutputDirectory,
    resolveDeclaredVersion,
} from "./androidProjectOutput";
import { resolveZsignTool, type ZsignTool } from "../../../../buildWorker/mobile/zsignTool";
import {
    parseProvisioningProfile,
    profileCoversBundleId,
    type ProvisioningProfile,
} from "../../../../buildWorker/mobile/provisioningProfile";
import { codecArchiveDir } from "../../../../buildWorker/codecBinary";
import { perTargetUnpackPattern } from "../../../../buildWorker/perTargetPayload";
import { ensureZigToolchain } from "../../../../buildWorker/zigToolchain";
import {
    describeElectronReleaseSource,
    electronReleasesForTarget,
    planElectronRelease,
    type ElectronReleaseSource,
} from "../../../../buildWorker/electronReleaseSource";
import type { MobileShellConfigV1 } from "@/buildWorker/mobile/mobileShellManifest";
import type { ShippedContentAuditReport } from "@/buildWorker/compileWorkerProtocol";

// Relative, not `@/`: the alias is resolved by esbuild and tsc but not by
// vitest, so a value import through it fails only under test.
import { asarUnpackedPath } from "../../../../buildWorker/asarUnpackedPath";
import { watchOutputGrowth } from "./outputGrowth";
import { electronLanguagesForGame } from "../../../../buildWorker/electronLanguages";
import { createAssetOverlay, OVERLAY_DESCRIPTOR_ENTRY, type ReaderBuildOptions } from "@narraleaf/bindings";
import { formatBytes } from "@shared/utils/formatBytes";
import { GAME_RUNTIME_BUNDLE_PACK_DELTA_ENTRY, GAME_RUNTIME_BUNDLE_PACK_ENTRY } from "@shared/utils/gameRuntimeBundle";
import type { GameRuntimePackV1, GameRuntimeProjectRevision } from "@shared/types/gameRuntime";
import { checkPatchEngine, describeBuildProvenance, describePatchEngineCheck } from "@shared/build/buildProvenance";
import { readDistributionKey } from "@shared/utils/distributionKey";
import { diffPack, PACK_DELTA_VERSION } from "@shared/utils/packDelta";
import { dlcArtifactFileName, dlcDirectoryName, resolveDlcDeliveryPath } from "@shared/utils/dlcDelivery";
import { PATCH_DIRECTORY_NAME, resolvePatchDeliveryPath } from "@shared/utils/patchDelivery";
import { dlcForAppTag, findDlc, type ProjectDlc } from "@shared/types/dlc";
import { readProjectDlcFromDir } from "../../utils/dlcFile";
import { openPayload, patchCarriesEntry } from "./patchPayload";
import { describeSealedPatch, describeUnreadSaveStory } from "./patchReport";
import { readBuildPayloadInWorker } from "./readBuildPayloadInWorker";
import { readProjectConfigFromDir } from "../../utils/projectConfigFile";
import { getMainLocale, getMainTranslator } from "../../i18n";
import { downloadFailureHints } from "./downloadFailureHint";
import { readProjectAppTagDocumentFromDir, readProjectAppTagsFromDir } from "../../utils/appTagsFile";
import {
    createEmptyAppTagDocument,
    hasAppTag,
    isBuiltinAppTagId,
    resolveAppTag,
    resolveAppTagPluginConfigValue,
    resolveAppTagAssetAxes,
    resolveAppTagReachableScenes,
    type AppTagPluginConfig,
    type ProjectAppTag,
    type ProjectAppTagDocument,
} from "@shared/types/appTag";
import type { NormalizedPluginManifestV2 } from "@shared/types/plugins";
import { collectPluginBuildConfigFields, pluginBuildConfigSlots } from "@shared/utils/pluginBuildConfig";
import { emitWorkspaceConsoleLog } from "../../utils/workspaceConsole";
import { refusesOperations } from "@shared/types/workspaceFreeze";
import { getWorkspaceFreeze, workspaceFrozenMessage } from "../../utils/workspaceFreeze";
import { certificateContainer, certificateExpiry, inspectCertificateFile } from "../security/certificateInspect";
import { SigningVault, type SecretSealer } from "../security/signingVault";
import {
    PLAYER_RUNTIME_FILE,
    type GameRuntimeArtifactCompileResult,
    type GameRuntimePluginSource,
    type OptimizedAssetFile,
} from "../preview/compiler/gameRuntimeArtifactCompiler";
import { compileGameRuntimeArtifactInWorker } from "../preview/compiler/compileGameRuntimeArtifactInWorker";
import { buildWebIndexHtml, WEB_APPLE_TOUCH_FILENAME, WEB_FAVICON_FILENAME } from "../preview/compiler/webShell";
import { resolvePlayerTileImages } from "../../../../buildWorker/packagePlayerGame";
import { formatPreviewProcessOutput } from "../preview/PreviewManager";
import { selectProjectRuntimePlugins, type RuntimePluginPackSelection } from "../preview/selectRuntimePlugins";
import type {
    GameBuildWorkerAndroidProjectJob,
    GameBuildWorkerAndroidSigning,
    GameBuildWorkerConfig,
    GameBuildWorkerFuses,
    GameBuildWorkerGpgSigning,
    GameBuildWorkerIosSigning,
    GameBuildWorkerMacSigning,
    GameBuildWorkerMobileJob,
    GameBuildWorkerOutboundMessage,
    GameBuildWorkerPlayerJob,
    GameBuildWorkerWindowsSigning,
} from "@/buildWorker/protocol";
import { currentDownloadRewrites } from "../downloadRewrites";
import { envForDownloadWorker } from "../downloadProxy";
import { DownloadTaskBridge } from "../tasks/downloadTasks";
import { BuilderDownloadWatcher } from "./builderDownloadLog";
import { collectVariantContentFindings } from "./variantContentPreflight";
import { collectProgressCarryFindings } from "./progressCarryPreflight";
import { gameThirdPartyNotices, THIRD_PARTY_NOTICES_FILENAME } from "./thirdPartyNotices";
import { packagingThreadPoolSize } from "../../../../buildWorker/buildLanes";

type BuildSession = {
    id: string;
    projectPath: string;
    snapshot: GameBuildStateSnapshot;
    worker: UtilityProcess | null;
    /**
     * Lets go of the weather bake this compile is sitting in, if it is.
     *
     * Separate from the worker above because it covers the window before that worker exists: the
     * clips are produced first, and a cancel arriving then used to reach nothing at all.
     */
    abandonWeatherBake: (() => void) | null;
    cancelled: boolean;
    /** Which pipeline this session is running, so the record it leaves says which. */
    kind: GameBuildRunKind;
    /**
     * The variant this run resolved to, filled in once it has. Blank until then, which is what a
     * run that failed before reading the project has to say - it never got as far as an edition.
     */
    appTagId?: string;
    appTagName: string;
    /** The checkpoint this run recorded, once it has; every snapshot after it carries it. */
    recordedRevision?: string;
    /**
     * What the compile carried out of the asset library, held until the run finishes so the
     * published snapshot can carry it.
     *
     * A run may compile more than once - the desktop targets and the web export are two compiles of
     * one request - and both narrow from the same bundle under the same variant, so the second
     * answer replaces the first rather than being merged with it.
     */
    assetReport: ShippedAssetReport | null;
    /**
     * What the two asset passes came to, held until the run finishes so the published snapshot can
     * carry it. Null until they have run, which is every run that failed before them.
     */
    assetCompression: AssetCompressionReport | null;
    /**
     * The codec image directories this run's compiles produced, one per output root, removed when
     * the run finishes successfully and left in place when it does not.
     *
     * Removed because nothing reads them again: each image is copied into its app dir during the
     * compile, and the next compile under the same root writes its own. They sit inside the
     * author's project folder and carry the title's material, so a finished run leaves none
     * behind. A failed run keeps them, because what the codec step produced is part of what there
     * is to look at when it is the step that failed.
     */
    codecScratch: string[];
    /**
     * When this run last showed that it was getting somewhere: a line on its log, a count in a step,
     * or the package it is writing grown on disk. Read by a command-line build whose workspace has
     * been quiet a long time, to tell a build that is busy from one that has stopped.
     */
    lastActivityAt: number;
};

/**
 * One asset pass's product: the files a compile copies in place of the author's, and the figures
 * the report states about them.
 */
type AssetPassOutcome = {
    files: Record<string, OptimizedAssetFile>;
    track: AssetCompressionTrackReport;
};

/** A pass that did nothing and a pass that could not run have the same figures to state. */
const NO_ASSET_COMPRESSION: AssetCompressionTrackReport = {
    stripped: 0,
    metadataBytes: 0,
    compressed: 0,
    beforeBytes: 0,
    afterBytes: 0,
};

/**
 * The player-facing copyright notice, as it is named in a shipped game.
 *
 * The all-caps stem is the convention every other project on a player's disk uses for this file
 * (COPYING, LICENSE, COPYRIGHT), and it is the whole reason such a file is findable at all.
 */
const COPYRIGHT_NOTICE_FILENAME = "COPYRIGHT.txt";
/** Reverse-domain identifiers usable as a bundle/app id verbatim. */
const APP_ID_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

type ElectronDistResolverApp = Pick<App, "isPackaged" | "resolveResource">;

/**
 * Locate the local Electron dist matching the host platform. Development runs
 * from node_modules/electron/dist (the running binary lives inside it);
 * packaged Studio ships the same dist as the embedded preview runner.
 */
export function resolveElectronDistDirForApp(
    app: ElectronDistResolverApp,
    currentExecutable = process.execPath,
): string {
    if (app.isPackaged()) {
        return app.resolveResource(path.join("preview-runner", "dist"));
    }
    if (process.platform === "darwin") {
        // <dist>/Electron.app/Contents/MacOS/Electron
        return path.resolve(currentExecutable, "..", "..", "..", "..");
    }
    // <dist>/electron[.exe]
    return path.dirname(currentExecutable);
}

/**
 * Whether the Electron installation Studio runs on can be the runtime a desktop target ships.
 *
 * Only when it is the same platform *and* the same architecture. The installation is one binary
 * for one machine, and electron-builder copies whatever directory it is given without asking what
 * it holds - so handing it the host's Electron for any other arch packages the host's binaries
 * under the target's name: a "Windows arm64" build that is an x64 program, an Intel-Mac build that
 * cannot start on an Intel Mac, a universal build whose two halves are the same arm64 app. Every
 * other target leaves `electronDist` unset, and the packaging worker downloads (and caches) the
 * release for exactly that platform and arch, checked against the sha256 Studio carries for it
 * (buildWorker/electronRelease.ts). `universal` is never a host arch, so it always downloads.
 */
export function hostElectronServesTarget(
    target: { platform: GameBuildDesktopPlatform; arch: GameBuildArch },
    hostPlatform: GameBuildDesktopPlatform = currentGameBuildPlatform(),
    hostArch: string = process.arch,
): boolean {
    return target.platform === hostPlatform && target.arch === hostArch;
}

/** What a build is about to download for the targets the host's Electron cannot serve. */
export type ElectronDownloadPlan = {
    /** `<platform> <arch>` of every target whose runtime is downloaded. */
    targets: string[];
    /** The folder address the archives are served from. */
    address: string;
    /** What chose that address. */
    source: ElectronReleaseSource;
};

/**
 * The Electron downloads a selection of desktop targets needs, or null when the host's own Electron
 * serves all of them.
 *
 * Throws what `planElectronRelease` throws - a mirror that is not https, an archive this Studio
 * carries no checksum for - so a build that cannot get its runtime is refused before it compiles
 * anything. The worker plans each archive again when it fetches it, from the same setting and the
 * same environment, and that plan is the one that decides; this one is the early answer.
 */
export function planElectronDownloads(
    desktopTargets: ReadonlyArray<{ platform: GameBuildDesktopPlatform; arch?: GameBuildArch }>,
    hostPlatform: GameBuildDesktopPlatform,
    mirror: string | undefined,
    options: {
        electronVersion?: string;
        hostArch?: string;
        env?: NodeJS.ProcessEnv;
        checksums?: Readonly<Record<string, string>>;
    } = {},
): ElectronDownloadPlan | null {
    const version = options.electronVersion ?? process.versions.electron;
    const downloading = desktopTargets
        .map(target => ({ platform: target.platform, arch: normalizeGameBuildArch(target.platform, target.arch) }))
        .filter(target => !hostElectronServesTarget(target, hostPlatform, options.hostArch));
    const plans = downloading.flatMap(target => electronReleasesForTarget(target.platform, target.arch)
        .map(release => planElectronRelease({
            version,
            platform: release.platform,
            arch: release.arch,
            ...(mirror ? { mirror } : {}),
            ...(options.env ? { env: options.env } : {}),
            ...(options.checksums ? { checksums: options.checksums } : {}),
        })));
    if (plans.length === 0) {
        return null;
    }
    return {
        targets: downloading.map(target => `${target.platform} ${target.arch}`),
        address: plans[0].url.slice(0, plans[0].url.lastIndexOf("/") + 1),
        source: plans[0].source,
    };
}

// Moved to @shared/types/gameBuild so the build dialog derives the displayed
// app id with the same function that packages it. Re-exported here for callers
// that already knew this address.
export { deriveGameAppId };

/**
 * Hardening fuse set for shipped games; not user-configurable. Two of the fuses answer to what the
 * build actually is rather than being fixed, and both parameters exist for that reason.
 *
 * `hasSigningIdentity` gates asar integrity validation. That fuse hard-quits the app on any
 * post-package mutation of app.asar - real tamper-evidence when a trusted signature seals the
 * embedded hash, but on an ad-hoc/unsigned build it is downside-only: an attacker just recomputes
 * the hash and re-signs ad-hoc, while ordinary players get a silent hard-crash if antivirus, disk
 * corruption or an updater ever touches the archive. It also does not cover the asset payload,
 * which ships outside the asar with its own protection. So it stays off until real code signing is
 * configured, at which point it earns its keep. (Linux has no asar-integrity support regardless.)
 *
 *
 * `debuggable` is the experimental `debuggable-build` condition and answers over the top of the
 * signing question: an artifact meant to be inspected cannot carry a fuse that hard-quits it the
 * moment a debugger rewrites anything in the archive. It reaches here only from an unpackaged
 * Studio launched with the mode's flags (BaseApp.getExperimentalState), so no build an author makes
 * can be one.
 *
 * `sealed` takes that back. A protected game refuses a debugging switch however it is marked, so
 * there is nothing to attach to the packaged artifact and no reason to give up its tamper-evidence
 * - and integrity is exactly what makes editing the marker into the archive expensive, which is the
 * edit this whole area exists to price out.
 */
export function gameFusesForPlatform(
    platform: GameBuildDesktopPlatform,
    hasSigningIdentity: boolean,
    debuggable = false,
    sealed = false,
): GameBuildWorkerFuses {
    return {
        /*
         * Off, always.
         *
         * `ELECTRON_RUN_AS_NODE` turns the game's executable into a general Node interpreter that
         * runs whatever script is named on its command line, with the app's own native modules
         * loadable and none of the main script's guards on the way - including the one route that
         * steps around asar integrity, because nothing loads the app at all.
         *
         * It used to follow the build, because a `kind: "node"` plugin sidecar started by spawning
         * the game's binary with that variable set. Those run as utility processes now, which
         * Electron starts itself: they read their frames from `process.parentPort` rather than
         * stdin, which is the one thing a utility process cannot have. So no build needs the fuse
         * and none gets it. See `src/runtime/main/sidecarUtilityProcess.ts`.
         */
        runAsNode: false,
        // Left off deliberately: a game stores no Chromium cookies (saves and
        // persistence are its own JSON stores), and enabling OS cookie
        // encryption makes the first launch prompt for keychain/secret-store
        // access - a bad first impression for zero security gain here.
        enableCookieEncryption: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableEmbeddedAsarIntegrityValidation: (!debuggable || sealed) && hasSigningIdentity && platform !== "linux",
        onlyLoadAppFromAsar: true,
        grantFileProtocolExtraPrivileges: false,
        resetAdHocDarwinSignature: platform === "macos",
    };
}

/** The signing material a build resolved, by the slot the project selected it under. */
export type ResolvedBuildSigning = Partial<Record<SigningPlatform, ResolvedSigningMaterial>>;

/**
 * Whether a desktop target ships with a real code signature, which is what
 * `gameFusesForPlatform` turns asar integrity validation on for.
 *
 * Windows and macOS can both answer yes; Linux never can. Its "signing" is
 * detached GPG signatures over the artifacts - distribution integrity, not an
 * OS-enforced signature over the binary - and Electron has no asar-integrity
 * support there regardless.
 */
export function hasSigningIdentityForPlatform(
    platform: GameBuildDesktopPlatform,
    signing: ResolvedBuildSigning,
): boolean {
    switch (platform) {
        case "windows":
            return Boolean(signing.windows);
        case "macos":
            return Boolean(signing.macos);
        case "linux":
            return false;
    }
}

/**
 * Whether every password this material needs actually came back unsealed. A
 * `null` means the keyring refused (it is unavailable, or the credential was
 * imported under a different OS account) - never that the password is empty.
 *
 * Exhaustive rather than defaulting to true: a new credential kind with a secret
 * must state its answer here, or a build would carry a null password into the
 * worker and fail somewhere far less legible.
 */
export function signingSecretsResolved(material: ResolvedSigningMaterial): boolean {
    switch (material.kind) {
        case "windows-pfx":
            return material.password !== null;
        case "android-keystore":
            return material.storePassword !== null && material.keyPassword !== null;
        case "ios-apple":
        case "macos-apple":
            return material.p12Password !== null;
        case "windows-store":
        case "windows-azure":
        case "macos-keychain":
        case "linux-gpg":
        case "player-ed25519":
            return true;
    }
}

/**
 * Map an unsealed credential onto what electron-builder needs for Authenticode.
 * Returns null when the credential is not a Windows one, or when its password
 * never came back - callers check `signingSecretsResolved` first so they can say
 * which of the two happened.
 */
export function toWorkerWindowsSigning(
    material: ResolvedSigningMaterial,
    options: { signtoolPath?: string } = {},
): GameBuildWorkerWindowsSigning | null {
    // The timestamp server is left unset throughout: electron-builder's own
    // default (DigiCert) is the same one we would name, and no credential kind
    // carries an override to honour yet.
    const common = options.signtoolPath ? { signtoolPath: options.signtoolPath } : {};
    switch (material.kind) {
        case "windows-pfx":
            return material.password === null
                ? null
                : { source: "pfx", certificateFile: material.file, certificatePassword: material.password, ...common };
        case "windows-store":
            return {
                source: "certificate-store",
                ...(material.subjectName ? { certificateSubjectName: material.subjectName } : {}),
                ...(material.sha1 ? { certificateSha1: material.sha1 } : {}),
                ...common,
            };
        case "windows-azure":
            return {
                source: "azure",
                endpoint: material.endpoint,
                codeSigningAccountName: material.codeSigningAccountName,
                certificateProfileName: material.certificateProfileName,
                publisherName: material.publisherName,
            };
        default:
            return null;
    }
}

/**
 * Map an unsealed credential onto what electron-builder needs to sign a macOS
 * build, and to notarize it when the credential carries the key for that.
 *
 * Returns null for a credential that is not a macOS one, or whose .p12 password
 * never came back - callers check `signingSecretsResolved` first so they can say
 * which of the two happened.
 */
export function toWorkerMacSigning(material: ResolvedSigningMaterial): GameBuildWorkerMacSigning | null {
    // The vault refuses a partial set at import, so all three fields are here or
    // none are; this re-reads them rather than trusting that, because the index
    // is a file on the author's disk.
    const notarization = signingNotarizes(material as Partial<ResolvedAppleNotarization>)
        ? {
            notarization: {
                keyFile: (material as ResolvedAppleNotarization).notaryKeyFile as string,
                keyId: (material as ResolvedAppleNotarization).notaryKeyId as string,
                issuerId: (material as ResolvedAppleNotarization).notaryIssuerId as string,
            },
        }
        : {};
    switch (material.kind) {
        case "macos-keychain":
            return { source: "keychain", identity: material.identity, ...notarization };
        case "macos-apple":
            return material.p12Password === null
                ? null
                : {
                    source: "p12",
                    certificateFile: material.p12File,
                    certificatePassword: material.p12Password,
                    ...notarization,
                };
        default:
            return null;
    }
}

/** Map an unsealed credential onto the GPG identity the artifact signatures use. */
export function toWorkerGpgSigning(material: ResolvedSigningMaterial): GameBuildWorkerGpgSigning | null {
    if (material.kind !== "linux-gpg") {
        return null;
    }
    return { keyId: material.keyId, ...(material.gpgPath ? { gpgPath: material.gpgPath } : {}) };
}

/** Map an unsealed credential onto the Android release keystore the repack signs with. */
export function toWorkerAndroidSigning(material: ResolvedSigningMaterial): GameBuildWorkerAndroidSigning | null {
    if (material.kind !== "android-keystore"
        || material.storePassword === null
        || material.keyPassword === null) {
        return null;
    }
    return {
        keystoreFile: material.file,
        alias: material.alias,
        storePassword: material.storePassword,
        keyPassword: material.keyPassword,
    };
}

/**
 * The path of the resolved iOS signing tool, or a build failure.
 *
 * Throws rather than returning null: by the time this is asked, the author has
 * chosen an Apple credential, and quietly emitting an unsigned .ipa - a package
 * iOS refuses to install - is the one outcome worse than stopping. Preflight
 * asks the same question while the dialog is open, so this is the backstop
 * rather than the usual path.
 */
export function iosSigningToolPathFrom(tool: ZsignTool): string {
    if (!tool.available) {
        throw new Error(`This build asks for a signed iOS package, but ${tool.detail}.`);
    }
    return tool.path;
}

/**
 * Map an unsealed credential onto the Apple identity the .ipa is signed with.
 *
 * `toolPath` comes in rather than being looked up here so this stays a pure
 * mapping, but it is not optional: a job that asks for a signed .ipa without a
 * tool to sign it with should never reach the worker.
 */
export function toWorkerIosSigning(
    material: ResolvedSigningMaterial,
    toolPath: string,
): GameBuildWorkerIosSigning | null {
    if (material.kind !== "ios-apple" || material.p12Password === null) {
        return null;
    }
    return {
        p12File: material.p12File,
        p12Password: material.p12Password,
        provisioningProfileFile: material.provisioningProfileFile,
        toolPath,
    };
}

/**
 * Electron's keyring. Wrapped in functions rather than passed as methods so the
 * vault's own guards catch a host where `safeStorage` is unavailable, instead of
 * this module throwing at import time.
 */
const electronSealer: SecretSealer = {
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (plainText: string) => safeStorage.encryptString(plainText),
    decryptString: (encrypted: Buffer) => safeStorage.decryptString(encrypted),
};

export class GameBuildManager {
    private readonly sessions = new Map<string, BuildSession>();
    /** Lazily built: the vault needs a user-data dir, which a test double has no reason to provide. */
    private signingVaultCache: SigningVault | null = null;
    /**
     * Credentials `--build-signing` handed this launch, by platform. Empty for every launch that
     * did not, which is every launch with a person in it.
     */
    private commandLineSigning = new Map<SigningPlatform, CommandLineSigningCredential>();
    /** Build settings `--build-setting` gave this launch, read ahead of the profile's. */
    private commandLineSettings: Record<string, string> = {};
    /**
     * Where each project's last run wrote, in this process's own keeping; see `trustedBuildOutput.ts`.
     * It asks for the data directory when a run first finishes, which a test double that finishes
     * none has no reason to provide.
     */
    private readonly lastOutputs = new TrustedBuildOutputs(() => this.app.getUserDataDir());

    constructor(private readonly app: App) {}

    /**
     * Take the credentials and settings a command-line build was launched with.
     *
     * Called once, before anything is checked or built, and by that one caller only - see
     * `CommandLineBuildRun`. Kept on the manager rather than threaded through `preflight` and
     * `start` because both of them have to see it and they are reached separately: a check pass
     * that said "unsigned" about a build that then signed would be worse than either answer.
     *
     * Nothing here is written to disk. The credentials are unsealed material held for the length of
     * the process, and the settings are read instead of the profile's rather than into it.
     */
    public useCommandLineBuildOverrides(input: {
        signing: readonly CommandLineSigningCredential[];
        settings: Record<string, string>;
    }): void {
        this.commandLineSigning = new Map(input.signing.map(credential => [credential.platform, credential]));
        this.commandLineSettings = { ...input.settings };
    }

    public getStatus(projectPath: string): GameBuildStateSnapshot {
        return this.sessions.get(this.projectKey(projectPath))?.snapshot ?? { status: "idle", progress: null };
    }

    /**
     * When the build of this project last showed it was getting somewhere, or null when no build of
     * it is running.
     *
     * More than its log: a step that counts what it has done, and a packaging step that is writing a
     * file, are both progress without a line. The second is the one that matters - an archiver
     * compressing gigabytes says nothing for as long as it takes.
     */
    public lastActivity(projectPath: string): number | null {
        const session = this.sessions.get(this.projectKey(projectPath));
        if (!session || session.snapshot.status === "done" || session.snapshot.status === "error") {
            return null;
        }
        return session.lastActivityAt;
    }

    /**
     * Run the build's own checks without building, so the dialog can show what
     * would go wrong before the user commits. Advisory only: `run` re-checks
     * everything and stays the authority (see preflight.ts).
     *
     * Deliberately NOT refused while the workspace is frozen. It starts no work
     * and writes nothing - `checkOutputDir` probes with `access`, the vault
     * answers `secretsAvailable` without unsealing - so there is nothing for a
     * freeze to be inconsistent with, and refusing would replace the dialog's
     * findings with an error about a build nobody asked for yet.
     * {@link start} is where the refusal belongs.
     *
     * Not refused for a distrusted project either, which is the closer call:
     * `checkBuildDependencies` sends a HEAD to each build dependency a shipping
     * plugin declares, so this is not purely local. It stays open because the
     * addresses come from plugins the author installed on this machine rather
     * than from the project, and because the alternatives are worse - skipping
     * the probe would report no gaps, which reads as a clean bill of health for
     * a check that never ran. The build those findings describe is refused in
     * {@link start} regardless.
     */
    public async preflight(projectPath: string, request: GameBuildRequest): Promise<BuildPreflightFinding[]> {
        const normalizedProjectPath = path.resolve(projectPath);
        const projectConfig = await readProjectConfigFromDir(normalizedProjectPath).catch(() => null);
        // Reported rather than swallowed: `start` reads the same file strictly and refuses the build,
        // so a check pass that answered "no variants" would clear a build that then dies on the file
        // it never mentioned. The identity readings below fall back to the project's own values,
        // which is all there is left to describe.
        // The whole document, not just the tag list: the values plugins asked for live at its root,
        // and the variant being built inherits them.
        let appTagDocument: ProjectAppTagDocument = createEmptyAppTagDocument();
        let variantsUnreadable: string | null = null;
        try {
            appTagDocument = await readProjectAppTagDocumentFromDir(normalizedProjectPath);
        } catch (error) {
            variantsUnreadable = error instanceof Error ? error.message : String(error);
        }
        const variant = resolveAppTag(appTagDocument.tags, request.appTagId);
        const overrides = variant.overrides;
        const hostPlatform = currentGameBuildPlatform();
        const { targets, desktopTargets, mobileTargets, mobilePackageTargets, androidProjectTarget, packagingTargets } = resolveBuildTargets(request.targets);
        const findings: BuildPreflightFinding[] = [];

        if (targets.length === 0) {
            findings.push({ code: "no-targets", severity: "error", section: "targets" });
        }
        for (const target of desktopTargets) {
            if (!hostCanBuildTarget(hostPlatform, target.platform)) {
                findings.push({
                    code: "unbuildable-platform",
                    severity: "error",
                    section: "targets",
                    detail: { platform: target.platform },
                });
                continue;
            }
            for (const format of target.formats) {
                if (!hostCanBuildFormat(hostPlatform, target.platform, format)) {
                    findings.push({
                        code: "unbuildable-format",
                        severity: "error",
                        section: "targets",
                        detail: { platform: target.platform, format },
                    });
                }
            }
        }
        const crossTargets = desktopTargets.filter(
            target => target.platform !== hostPlatform && hostCanBuildTarget(hostPlatform, target.platform),
        );
        if (crossTargets.length > 0) {
            findings.push({
                code: "cross-build-download",
                severity: "warning",
                section: "targets",
                detail: { platforms: crossTargets.map(target => target.platform).join(", ") },
            });
        }

        // Every identity check below judges what this build will actually carry, which is the
        // selected variant's value where it states one. Checking the project's value instead would
        // clear a build whose variant sets an unusable version, and flag one whose variant fixes it.
        const productName = overrides.displayName ?? projectConfig?.name?.trim() ?? "";
        const version = overrides.version ?? readProjectVersion(projectConfig);
        const identifier = overrides.identifier ?? readProjectIdentifier(projectConfig);
        if (variantsUnreadable) {
            findings.push({
                code: "variants-unreadable",
                severity: "error",
                section: "identity",
                detail: { reason: variantsUnreadable },
            });
        }
        if (!version) {
            findings.push({ code: "version-missing", severity: "warning", section: "identity" });
        } else if (!isValidProjectVersion(version)) {
            findings.push({
                code: "version-invalid",
                severity: "error",
                section: "identity",
                detail: { version },
            });
        } else if (mobileTargets.some(target => target.platform === "android")
            && deriveAndroidVersionCode(version) === null) {
            // A version semver accepts but Android cannot encode blocks only
            // the Android target - the same project still builds elsewhere.
            findings.push({
                code: "version-uncodable",
                severity: "error",
                section: "identity",
                detail: { version },
            });
        }
        const derivedFrom = productName || path.basename(normalizedProjectPath);
        if (!identifier) {
            findings.push({
                code: "identifier-missing",
                severity: "warning",
                section: "identity",
                detail: { appId: deriveGameAppId(undefined, derivedFrom) },
            });
        }
        if (targets.some(target => target.platform === "player") && !derivePlayerPublisher({
            publisherId: readPlayerProjectSettings(projectConfig?.app).publisherId,
            author: typeof projectConfig?.metadata?.author === "string" ? projectConfig.metadata.author : "",
        })) {
            findings.push({ code: "player-publisher-missing", severity: "warning", section: "identity" });
        }
        const appId = deriveGameAppId(identifier, derivedFrom);
        // Both mobile platforms normalize the app id, by opposite rules - the
        // shipped id can differ from the one shown everywhere else, so say so
        // rather than let them find out from the installed app's details.
        if (mobileTargets.some(target => target.platform === "android")) {
            const applicationId = normalizeAndroidPackageName(appId);
            if (applicationId !== appId) {
                findings.push({
                    code: "appid-android-adjusted",
                    severity: "warning",
                    section: "identity",
                    detail: { appId, applicationId },
                });
            }
        }
        if (mobileTargets.some(target => target.platform === "ios")) {
            const bundleId = normalizeIosBundleId(appId);
            if (bundleId !== appId) {
                findings.push({
                    code: "bundleid-ios-adjusted",
                    severity: "warning",
                    section: "identity",
                    detail: { appId, bundleId },
                });
            }
        }
        // Only icons for platforms actually being built are worth reporting.
        // "Missing" is reported once rather than per platform: with one master
        // behind every target, five copies of the same sentence said nothing
        // five times.
        const iconChecks = await Promise.all(
            [...desktopTargets, ...mobileTargets].map(async target => ({
                platform: target.platform,
                check: await checkIcon(normalizedProjectPath, projectConfig, target.platform),
            })),
        );
        if (iconChecks.length > 0 && iconChecks.every(({ check }) => check.status === "missing")) {
            findings.push({ code: "icon-missing", severity: "warning", section: "identity" });
        }
        for (const { platform, check } of iconChecks) {
            if (check.status === "unusable") {
                findings.push({
                    code: "icon-unusable",
                    severity: "warning",
                    section: "identity",
                    detail: { platform },
                });
                continue;
            }
            if (check.status !== "ok") {
                continue;
            }
            if (check.lowResolution) {
                findings.push({
                    code: "icon-low-resolution",
                    severity: "warning",
                    section: "identity",
                    detail: { platform, minimum: String(MIN_ICON_SIZE) },
                });
            }
            // An un-baked icon still ships, but it skipped the per-platform
            // recipe - no inset, and on iOS no flattening - so what lands on
            // the device is not what the panel drew.
            if (!check.baked) {
                findings.push({
                    code: "icon-stale",
                    severity: "warning",
                    section: "identity",
                    detail: { platform },
                });
            }
        }

        // What this variant's cut points come to. Skipped for the release variant from inside, which
        // is what keeps the ordinary build from reading every story document; see the module header
        // for why these three are findings here rather than gates in the build's own chain.
        //
        // Only when the document was readable: the reading below would resolve to the release
        // variant, and clearing a demo's findings because its variant record could not be opened is
        // the one answer this must not give.
        if (!variantsUnreadable) {
            findings.push(...await collectVariantContentFindings({
                projectPath: normalizedProjectPath,
                appTagId: request.appTagId,
                appTagDocument,
            }));
        }

        const pluginSelection = await this.selectRuntimePlugins(normalizedProjectPath, projectConfig);
        if (pluginSelection.errors.length > 0) {
            findings.push({
                code: "plugins-invalid",
                severity: "error",
                section: "content",
                detail: { errors: pluginSelection.errors.join("\n") },
            });
        }
        // Only desktop targets carry a plugin's native binaries, so only they
        // can need a build dependency fetched.
        const binaryPlatformKeys = [...new Set(desktopTargets.map(target => buildDependencyPlatformKey(
            target.platform,
            normalizeGameBuildArch(target.platform, target.arch),
        )))];
        const dependencyGaps = await checkBuildDependencies(
            this.app.getCacheRootDir(),
            collectBuildDependencyRequirements(
                pluginSelection.selected.map(source => source.manifest),
                binaryPlatformKeys,
            ),
            currentDownloadRewrites(),
        );
        for (const gap of dependencyGaps) {
            findings.push({
                code: "build-dependency-unavailable",
                severity: "error",
                section: "content",
                detail: {
                    plugin: gap.pluginId,
                    dependency: gap.dependencyId,
                    platform: gap.platformKey,
                    url: gap.target.url,
                    reason: gap.reason,
                    path: gap.cachePath,
                },
            });
        }
        // Sidecars are the other half of the same story: what a plugin ships as
        // a native program, per platform. A platform it declares nothing for is
        // a supported shape (the runtime degrades), but the author has to hear
        // about it before the build, not from a player.
        for (const requirement of collectSidecarRequirements(
            pluginSelection.selected.map(source => source.manifest),
            binaryPlatformKeys,
        )) {
            if (!requirement.target) {
                findings.push({
                    code: "sidecar-target-missing",
                    severity: "warning",
                    section: "content",
                    detail: {
                        plugin: requirement.pluginId,
                        sidecar: requirement.sidecarId,
                        platform: requirement.platformKey,
                    },
                });
                continue;
            }
            if (sidecarLosesExecBit(requirement, hostPlatform)) {
                findings.push({
                    code: "sidecar-crossbuild-exec-bit",
                    severity: "error",
                    section: "targets",
                    detail: {
                        plugin: requirement.pluginId,
                        sidecar: requirement.sidecarId,
                        platform: requirement.platformKey,
                        targetPlatform: sidecarTargetPlatform(requirement.platformKey),
                    },
                });
            }
        }
        // Every enabled installed plugin, not the runtime selection above. The two differ: the
        // selection is the plugins that ship *inside* the game, so a plugin with no runtime entry -
        // one that only does something at build time - is not in it. Its fields still appear on the
        // dialog's page, which folds the installed list, and a field the dialog marks required has
        // to be a field the checks insist on, or the marker is a promise nothing keeps.
        findings.push(...await this.pluginConfigPreflight(
            (await this.app.pluginManager.listPlugins())
                .filter(plugin => plugin.enabled)
                .map(plugin => plugin.manifest),
            [...new Set(targets.map(target => target.platform))],
            variant,
            appTagDocument.pluginConfig ?? {},
        ));
        if (this.encryptAssetsEnabled(projectConfig)) {
            for (const code of unprotectedTargetCodes(targets.map(target => target.platform))) {
                findings.push({ code, severity: "warning", section: "content" });
            }
        }
        // Read through the same reader the build applies the key with, so the dialog and the build
        // cannot disagree about whether there is one. Desktop targets only: the web export and the
        // mobile packages read no patch whether or not there is a key.
        if (desktopTargets.length > 0 && !readDistributionKey(projectConfig?.app)) {
            findings.push({ code: "distribution-key-missing", severity: "warning", section: "content" });
        }
        findings.push(...await collectProgressCarryFindings({
            projectPath: normalizedProjectPath,
            platforms: targets.map(target => target.platform),
        }));
        // The steps that change what the player sees and hears. Each is opt-in,
        // but a switch turned on months ago is a switch nobody remembers, and this
        // is the last moment before it is applied. One finding per track, because
        // an author who allowed it for their voice recordings has said nothing
        // about their artwork. Every target, because the policy is about the
        // material rather than about where it lands; the silent half of the
        // pipeline stays silent, since it cannot alter the game.
        //
        // The number each one carries is what the encoder is actually given, not
        // the position of a slider: an author in advanced mode set that figure
        // themselves, and showing them a scale they are not using would be worse
        // than showing them nothing.
        const compression = this.assetCompressionConfig(projectConfig);
        const images = resolveImageCompression(compression);
        if (images.enabled) {
            findings.push({
                code: "lossy-images",
                severity: "warning",
                section: "content",
                detail: { setting: String(images.quality) },
            });
        }
        const audio = resolveAudioCompression(compression);
        if (audio.enabled) {
            findings.push({
                code: "lossy-audio",
                severity: "warning",
                section: "content",
                detail: { setting: String(audio.bitrateKbps) },
            });
        }
        const video = resolveVideoCompression(compression);
        if (video.enabled) {
            findings.push({
                code: "lossy-video",
                severity: "warning",
                section: "content",
                detail: { setting: String(video.crf) },
            });
        }
        if (mobilePackageTargets.length > 0) {
            findings.push(...await this.mobilePreflight(normalizedProjectPath));
        }
        findings.push(...await this.signingPreflight(
            projectConfig,
            packagingTargets,
            hostPlatform,
            normalizeIosBundleId(appId),
        ));

        const outputDir = resolveBuildOutputDirectory(normalizedProjectPath, request.outputDir);
        const outputCheck = await checkOutputDir(outputDir);
        if (outputCheck === "not-writable") {
            findings.push({
                code: "output-not-writable",
                severity: "error",
                section: "output",
                detail: { outputDir },
            });
        } else if (outputCheck === "not-empty") {
            findings.push({ code: "output-not-empty", severity: "warning", section: "output" });
        }
        if (androidProjectTarget) {
            const layout = resolveAndroidProjectOutputLayout({
                projectConfig,
                projectPath: normalizedProjectPath,
                requestedOutputDir: request.outputDir,
                variant,
            });
            findings.push(...await collectAndroidProjectOutputFindings(layout));
        }
        return findings;
    }

    /**
     * Kick off a build and return immediately; progress streams to the
     * workspace console and the renderer polls getStatus. One build per
     * project at a time.
     *
     * Refuses while the workspace is frozen. The Build control is already
     * disabled there, but a build is IPC straight into this method - a
     * keybinding, a plugin, a stale renderer or a second window can still ask,
     * and this is the only place that can say no.
     */
    public start(projectPath: string, entry: GameRuntimeLaunchEntry, request: GameBuildRequest): GameBuildStateSnapshot {
        const normalizedProjectPath = path.resolve(projectPath);
        const key = this.projectKey(normalizedProjectPath);
        const existing = this.sessions.get(key);
        if (existing && isActiveStatus(existing.snapshot.status)) {
            return existing.snapshot;
        }
        const session: BuildSession = {
            id: crypto.randomUUID(),
            projectPath: normalizedProjectPath,
            snapshot: {
                status: "preparing",
                // Nothing to count. Preparing is a handful of single answers - the project's
                // configuration, the variant, the credentials this build needs - rather than a
                // pass over a list, so there is no denominator to report. The first count of a
                // run arrives with the asset passes, once compiling has begun.
                progress: null,
                startedAt: Date.now(),
                // Deduplicated: one platform can appear as several targets (a zip and an installer
                // are two entries), and the snapshot names what is being built, not how many ways.
                platforms: [...new Set(request.targets.map(target => target.platform))],
            },
            worker: null,
            abandonWeatherBake: null,
            cancelled: false,
            kind: "build",
            appTagName: "",
            assetReport: null,
            assetCompression: null,
            codecScratch: [],
            lastActivityAt: Date.now(),
        };
        this.sessions.set(key, session);
        // Another Studio having the project is refused the same way and for a kindred reason: the
        // build writes into the project folder, which is that Studio's to write. See
        // `projectSessionGate`. The pure form, so the line below is the only one the console gets.
        const refusedBuild = refuseDistrustedOperation(this.app, normalizedProjectPath, "production build")
            ?? projectHeldElsewhereRefusal(this.app, normalizedProjectPath, "production build");
        if (refusedBuild) {
            // Same shape as the frozen refusal below, and for the same reason: recorded on the
            // session so the dialog shows it, emitted verbatim rather than through failSession,
            // whose "build failed:" prefix would send the author looking for a broken toolchain.
            session.snapshot = {
                status: "error",
                progress: null,
                startedAt: session.snapshot.startedAt,
                finishedAt: Date.now(),
                platforms: session.snapshot.platforms,
                error: refusedBuild,
            };
            this.emit(session, { level: "error", source: "Build", message: refusedBuild });
            return session.snapshot;
        }
        const frozen = getWorkspaceFreeze(normalizedProjectPath);
        if (frozen !== null && refusesOperations(frozen)) {
            const message = workspaceFrozenMessage(frozen, "production build");
            // Refused before anything happens - before the checkpoint, before the
            // compile. Recorded on the session so the build dialog shows the
            // reason, and emitted verbatim rather than through failSession, whose
            // "build failed:" prefix would send the author looking for a broken
            // toolchain instead of at the revision they are reading.
            session.snapshot = {
                status: "error",
                progress: null,
                startedAt: session.snapshot.startedAt,
                finishedAt: Date.now(),
                platforms: session.snapshot.platforms,
                error: message,
            };
            this.emit(session, { level: "error", source: "Build", message });
            return session.snapshot;
        }
        void this.run(session, entry, request).catch(error => {
            this.failSession(session, error instanceof Error ? error.message : String(error));
        });
        return session.snapshot;
    }

    public cancel(projectPath: string): GameBuildStateSnapshot {
        const session = this.sessions.get(this.projectKey(projectPath));
        if (!session || !isActiveStatus(session.snapshot.status)) {
            return session?.snapshot ?? { status: "idle", progress: null };
        }
        session.cancelled = true;
        // Before the worker, because for the length of a bake there IS no worker: the clips a pack
        // carries are produced first, and an author who pressed Cancel during one used to watch the
        // build report itself cancelled while the encoder ran on to the end.
        session.abandonWeatherBake?.();
        session.abandonWeatherBake = null;
        if (session.worker) {
            session.worker.kill();
            session.worker = null;
        }
        this.failSession(session, "Build cancelled");
        this.emit(session, { level: "warning", source: "Build", message: "build cancelled" });
        return session.snapshot;
    }


    /**
     * Produce a patch for a build of this project.
     *
     * Shares the build's session, console and cancel deliberately: it compiles the
     * same project into the same staging directory, so two of them at once would
     * be two writers of one directory - and an author watching either is watching
     * the same console. It is not a build, though, and produces none of a build's
     * output: no installer, no signature, no platform.
     */
    public exportPatch(
        projectPath: string,
        entry: GameRuntimeLaunchEntry,
        request: GamePatchExportRequest,
    ): GameBuildStateSnapshot {
        const normalizedProjectPath = path.resolve(projectPath);
        const key = this.projectKey(normalizedProjectPath);
        const existing = this.sessions.get(key);
        if (existing && isActiveStatus(existing.snapshot.status)) {
            return existing.snapshot;
        }
        const session: BuildSession = {
            id: crypto.randomUUID(),
            projectPath: normalizedProjectPath,
            snapshot: { status: "preparing", progress: null, startedAt: Date.now(), platforms: [] },
            worker: null,
            abandonWeatherBake: null,
            cancelled: false,
            kind: "patch",
            appTagName: "",
            assetReport: null,
            assetCompression: null,
            codecScratch: [],
            lastActivityAt: Date.now(),
        };
        this.sessions.set(key, session);
        const refusedPatch = refuseDistrustedOperation(this.app, normalizedProjectPath, "patch export")
            ?? projectHeldElsewhereRefusal(this.app, normalizedProjectPath, "patch export");
        if (refusedPatch) {
            // Same shape as the frozen refusal below, and for the same reason: recorded on the
            // session so the dialog shows it, emitted verbatim rather than through failSession,
            // whose "build failed:" prefix would send the author looking for a broken toolchain.
            session.snapshot = {
                status: "error",
                progress: null,
                startedAt: session.snapshot.startedAt,
                finishedAt: Date.now(),
                platforms: session.snapshot.platforms,
                error: refusedPatch,
            };
            this.emit(session, { level: "error", source: "Build", message: refusedPatch });
            return session.snapshot;
        }
        const frozen = getWorkspaceFreeze(normalizedProjectPath);
        if (frozen !== null && refusesOperations(frozen)) {
            const message = workspaceFrozenMessage(frozen, "patch export");
            session.snapshot = {
                status: "error",
                progress: null,
                startedAt: session.snapshot.startedAt,
                finishedAt: Date.now(),
                platforms: [],
                error: message,
            };
            this.emit(session, { level: "error", source: "Build", message });
            return session.snapshot;
        }
        void this.runPatchExport(session, entry, request).catch(error => {
            this.failSession(session, error instanceof Error ? error.message : String(error));
        });
        return session.snapshot;
    }

    private async runPatchExport(
        session: BuildSession,
        entry: GameRuntimeLaunchEntry,
        request: GamePatchExportRequest,
    ): Promise<void> {
        requirePrivateBindings("Patch and DLC export");
        const projectPath = session.projectPath;
        this.emit(session, { level: "info", source: "Build", message: "patch export started" });

        // The same mark a build leaves, for the same reason: a patch is a thing a player installs
        // and can report a bug against, so the state it came out of has to be one the author can
        // return to. Without the checkpoint the head would name a revision the working tree has
        // moved on from, and the pack below would be pointing at the wrong project.
        const projectRevision = await this.checkpointBeforeBuild(session);

        const projectConfig = await readProjectConfigFromDir(projectPath).catch(() => null);
        const debuggable = this.reportDebuggableBuild(session, this.encryptAssetsEnabled(projectConfig));
        // Read before the variant, because a DLC decides which variant this is: the record is the
        // one place that says where the DLC belongs, and letting the dialog say it too would make
        // "sealed for the demo, declared for the release" a state an author could reach.
        const dlc = await this.resolveExportedDlc(projectPath, request);
        const appTag = await this.resolveBuildVariant(
            session,
            projectPath,
            dlc ? { appTagId: dlc.attachTo } : request,
        );
        // The edition the file installs into, not the one whose content it carries: what a reader of
        // the record wants to know is which builds this run produced something for.
        this.noteRunVariant(session, appTag);
        // What the patch carries, which is not always the edition it attaches to. The identity below
        // stays with `appTag` - it is what decides whether the player's build can open the file at
        // all - while everything about the payload is read from this one.
        // A DLC adds content to the edition it attaches to; it is never the other edition's content
        // carried across, which is what the second variant is for.
        const contentTag = !dlc && request.contentAppTagId?.trim() && request.contentAppTagId.trim() !== appTag.id
            ? await this.resolveBuildVariant(session, projectPath, { appTagId: request.contentAppTagId })
            : appTag;
        const appTagDocument = await readProjectAppTagDocumentFromDir(projectPath).catch(() => null);
        const declaredScenes = resolveAppTagReachableScenes(contentTag, appTagDocument?.reachableScenes);
        const assetAxes = resolveAppTagAssetAxes(contentTag, appTagDocument?.assetAxes);
        const identity = this.resolveIdentity(session, projectConfig, projectPath, appTag);
        if (contentTag.id !== appTag.id) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `patch carries the "${contentTag.name}" content for the "${appTag.name}" build`,
            });
        } else if (request.baselineFromBuild && !request.baselineAppDir && !dlc) {
            // Both sides of the comparison are the same edition of the same project, so the file
            // produced is a valid patch that changes nothing. Said here rather than refused: the
            // export still runs, and an author testing the delivery path has a reason to want it.
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `the content and the build this patch updates are both "${appTag.name}", `
                    + "so this patch carries no changes",
            });
        }

        // Without a key there is nothing to seal a patch with, and nothing in any
        // shipped build that could read one. Said as the thing the author does
        // next, because it is one action in a place they have not been yet.
        const distributionKey = readDistributionKey(projectConfig?.app);
        if (!distributionKey) {
            throw new Error(
                "This project has no distribution key, so a patch cannot be made for it. "
                + "Create one in Project > Project, then build again - only builds made after that can accept patches.",
            );
        }
        const distribution = { key: distributionKey, titleId: identity.appId };

        const pluginSelection = await this.selectRuntimePlugins(projectPath, projectConfig);
        if (pluginSelection.errors.length > 0) {
            throw new Error(`Plugin validation failed:\n${pluginSelection.errors.join("\n")}`);
        }
        // The same protection setting the build used, because that is what decides
        // how an asset is named inside the payload. A patch whose entries were
        // named the other way would carry every asset under a name nothing asks
        // for, and would apply cleanly while changing nothing.
        const protectAssets = this.encryptAssetsEnabled(projectConfig);

        session.snapshot = { ...session.snapshot, status: "compiling" };
        // The same re-encoding the build applied. Without it every optimized image
        // would read as changed against the build being patched, and the patch
        // would carry the author's whole art library back to a player who already
        // has it - under the extension the pack no longer names.
        const assetReplacements = await this.optimizeAssets(session, projectPath, projectConfig, pluginSelection.selected);
        this.ensureNotCancelled(session);

        /**
         * The build this patch updates, compiled here rather than named on disk.
         *
         * What an author who is shipping an edition upgrade or a DLC has is the project, not a copy
         * of the edition the player installed - and that edition is reproducible from the project,
         * so asking them to keep one around was asking them to keep something the export can make.
         * A folder they did name wins: it is the build that actually shipped, while this one is the
         * project as it stands now.
         *
         * Compiled with the DLC left out and under the edition the patch installs into, so what the
         * comparison below reports as changed is exactly what this patch adds.
         */
        const builtBaseline = !request.baselineAppDir && request.baselineFromBuild
            ? await this.compilePatchBaseline(session, {
                projectPath,
                entry,
                appTag,
                appTagDocument,
                runtimePlugins: pluginSelection.selected,
                debuggable,
                identity,
                distribution,
                projectConfig,
                assetReplacements,
                protectAssets,
            })
            : null;
        const baselineAppDir = request.baselineAppDir || builtBaseline;

        let contentAudit: ShippedContentAuditReport | null = null;
        const artifact = await compileGameRuntimeArtifactInWorker(this.app, {
            projectPath,
            entry,
            runtimeDistDir: path.join(this.app.getDistDir(), "runtime"),
            runtimeVersion: this.readRuntimeVersion(),
            ...(projectRevision ? { projectRevision } : {}),
            outputRoot: path.join(projectPath, ".nlstudio", "build", "patch"),
            runtimePlugins: pluginSelection.selected,
            mode: "production",
            // Matches the build it patches: a patch that turned the marker off would put a pack
            // into a debuggable install that refuses the switch the install was made for.
            ...(debuggable ? { debuggable: true } : {}),
            // The content's variant, so a scene this edition drops stays dropped and a line reading
            // the variant folds the way that edition's build folded it.
            appTag: { id: contentTag.id, name: contentTag.name },
            declaredScenes,
            assetAxes,
            // The payload a player receives, so it plans a scene drop and refuses a
            // graph it cannot fold - exactly as the build it patches did.
            packaging: true,
            // The base game's content plus this one DLC's, so the difference from the build being
            // updated is exactly what the DLC adds. An ordinary patch gets the base game's alone.
            includedDlc: dlc ? [dlc.id] : [],
            locale: getMainLocale(this.app),
            protectAssets,
            appId: identity.appId,
            productName: identity.productName,
            ...(identity.identifier ? { identifier: identity.identifier } : {}),
            distribution,
            // The platforms this project builds for, so a plugin's platform-scoped
            // configuration resolves to the same answer it did in the build. A
            // patch has no targets of its own to read it from.
            ...(patchPlatforms(projectConfig).length > 0 ? { platforms: patchPlatforms(projectConfig) } : {}),
            hostCacheRoot: this.app.getCacheRootDir(),
            downloadRewrites: currentDownloadRewrites(),
            assetReplacements,
        }, {
            onStart: worker => { session.worker = worker; },
            onProgress: progress => this.reportProgress(session, progress),
            onWeatherBake: abandon => { session.abandonWeatherBake = abandon; },
            cancelled: () => session.cancelled,
            onAudit: report => { contentAudit = report; },
        });
        session.worker = null;
        this.noteCodecScratch(session, artifact);
        this.emit(session, {
            level: "info",
            source: "Build",
            message: `game compiled (${artifact.copiedAssetCount} asset(s))`,
        });
        this.reportBuildProvenance(session, artifact.pack);
        this.reportShippedAssets(session, artifact.assetReport ?? null, pluginSelection.selected);
        this.reportShippedContentAudit(session, contentAudit);
        this.ensureNotCancelled(session);

        session.snapshot = { ...session.snapshot, status: "packaging" };
        // Always inside the delivery folder: that folder is what the author ships and what the
        // player ends up with, so a file written loose beside it would be one nobody can deliver.
        // The name comes from the DLC's id rather than from the dialog, because it is the name the
        // player sees beside their game and the author has already chosen it once.
        const outputFile = dlc
            ? resolveDlcDeliveryPath(
                path.join(path.dirname(request.outputFile), dlcArtifactFileName(dlc.id)),
                process.platform,
                path.join,
                path.dirname,
                path.basename,
            )
            : resolvePatchDeliveryPath(request.outputFile, path.join, path.dirname, path.basename);
        const summary = await this.sealPatch(
            session,
            artifact.appDir,
            artifact.codecImageDir,
            request,
            baselineAppDir,
            outputFile,
            distribution,
            dlc,
            appTag.id,
        );
        this.ensureNotCancelled(session);

        const outputDir = path.dirname(outputFile);
        // Measured like a build's artifacts and for the same reason: what a patch came to is the
        // first thing an author checks about one, and a finished run that could not say would be
        // the only one of the two that cannot.
        const artifactSizes = await measureBuildArtifacts([outputFile]);
        await this.finishSession(session, {
            status: "done",
            progress: null,
            startedAt: session.snapshot.startedAt,
            finishedAt: Date.now(),
            platforms: [],
            artifacts: [outputFile],
            artifactSizes,
            outputDir,
            ...(session.assetReport ? { assetReport: session.assetReport } : {}),
            ...(session.assetCompression ? { assetCompression: session.assetCompression } : {}),
        });
        const folder = dlc ? dlcDirectoryName(process.platform) : PATCH_DIRECTORY_NAME;
        this.emit(session, {
            level: "success",
            source: "Build",
            message: `${dlc ? "DLC" : "patch"} written: ${folder}/${path.basename(outputFile)} (${summary})`,
        });
        this.emit(session, {
            level: "info",
            source: "Build",
            message: dlc
                ? `deliver the ${folder} folder as this DLC's download; it lands in the game's own folder`
                : `deliver it by zipping the ${folder} folder; a player extracts it into the game's own folder`,
        });
        if (request.openWhenDone !== false) {
            void this.revealOutput(outputDir, [outputFile]);
        }
    }

    /**
     * Compile the build a patch is measured against.
     *
     * Not a build in any sense the author sees: nothing is packaged, signed or given an icon, and
     * the directory is overwritten by the next export. It exists to be read entry by entry and
     * compared, so it has to be compiled the way the shipped build was - the same protection
     * setting, the same identity, the same image re-encoding - or every entry would read as changed
     * and the patch would carry the whole game.
     *
     * Its own staging directory, never the one the payload compiles into: that one holds the patch
     * being made, and comparing a compile against itself produces a patch that installs and changes
     * nothing.
     */
    /**
     * Every DLC of the variant this build is, sealed against the payload the build just made.
     *
     * One folder per DLC rather than one folder holding all of them, because a storefront uploads a
     * folder as one download: a shared folder would put every DLC into whichever one the author
     * uploaded first, and the player would receive content they did not buy. The folder inside it is
     * the delivery folder, so the ContentRoot an author points at is `dlc/<id>` and what lands in
     * the game's own folder is `DLC/<id>_DLC.pak`.
     *
     * Nothing here fails the build. A project with no distribution key, a variant with no DLC, one
     * DLC that will not compile - each is reported and the others carry on, because the installers
     * are already written and refusing them now would throw away a build that worked.
     */
    private async buildVariantDlc(
        session: BuildSession,
        options: {
            projectPath: string;
            entry: GameRuntimeLaunchEntry;
            appTag: ProjectAppTag;
            appTagDocument: ProjectAppTagDocument | null;
            runtimePlugins: RuntimePluginPackSelection["selected"];
            debuggable: boolean;
            identity: { appId: string; productName: string; identifier?: string };
            projectConfig: ProjectConfigData | null;
            assetReplacements: Record<string, OptimizedAssetFile>;
            protectAssets: boolean;
            /** The payload this build produced - what a player has before installing any of these. */
            baselineAppDir: string;
            outputDir: string;
            /** The revision the build these attach to was made from; see the field on the pack. */
            projectRevision?: GameRuntimeProjectRevision;
        },
    ): Promise<string[]> {
        const { appTag, identity, projectPath } = options;
        const dlcs = dlcForAppTag(await readProjectDlcFromDir(projectPath).catch(() => []), appTag.id);
        if (dlcs.length === 0) {
            return [];
        }
        const distributionKey = readDistributionKey(options.projectConfig?.app);
        if (!distributionKey) {
            // The same sentence the patch export refuses with, said as a thing to go and do - but a
            // note here rather than a refusal: the game itself built fine.
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `${dlcs.length} DLC not built: this project has no distribution key. `
                    + "Create one in Project > Project, then build again.",
            });
            return [];
        }
        const distribution = { key: distributionKey, titleId: identity.appId };
        const declaredScenes = resolveAppTagReachableScenes(appTag, options.appTagDocument?.reachableScenes);
        const assetAxes = resolveAppTagAssetAxes(appTag, options.appTagDocument?.assetAxes);

        const written: string[] = [];
        for (const dlc of dlcs) {
            this.ensureNotCancelled(session);
            this.emit(session, { level: "info", source: "Build", message: `building DLC "${dlc.name}"` });
            const artifact = await compileGameRuntimeArtifactInWorker(this.app, {
                projectPath,
                entry: options.entry,
                runtimeDistDir: path.join(this.app.getDistDir(), "runtime"),
                runtimeVersion: this.readRuntimeVersion(),
                ...(options.projectRevision ? { projectRevision: options.projectRevision } : {}),
                // Per DLC, so one compile cannot be handed the previous one's leftovers.
                outputRoot: path.join(projectPath, ".nlstudio", "build", "dlc", dlc.id),
                runtimePlugins: options.runtimePlugins,
                mode: "production",
                ...(options.debuggable ? { debuggable: true } : {}),
                appTag: { id: appTag.id, name: appTag.name },
                declaredScenes,
                assetAxes,
                packaging: true,
                // The base game plus this one DLC, so the difference from the build above is exactly
                // what this DLC adds.
                includedDlc: [dlc.id],
                locale: getMainLocale(this.app),
                protectAssets: options.protectAssets,
                appId: identity.appId,
                productName: identity.productName,
                ...(identity.identifier ? { identifier: identity.identifier } : {}),
                distribution,
                ...(patchPlatforms(options.projectConfig).length > 0
                    ? { platforms: patchPlatforms(options.projectConfig) }
                    : {}),
                hostCacheRoot: this.app.getCacheRootDir(),
                downloadRewrites: currentDownloadRewrites(),
                assetReplacements: options.assetReplacements,
            }, {
                onStart: worker => { session.worker = worker; },
                onProgress: progress => this.reportProgress(session, progress),
                onWeatherBake: abandon => { session.abandonWeatherBake = abandon; },
                cancelled: () => session.cancelled,
            });
            session.worker = null;
            this.noteCodecScratch(session, artifact);
            this.ensureNotCancelled(session);

            const outputFile = resolveDlcDeliveryPath(
                path.join(options.outputDir, "dlc", dlc.id, dlcArtifactFileName(dlc.id)),
                process.platform,
                path.join,
                path.dirname,
                path.basename,
            );
            const summary = await this.sealPatch(
                session,
                artifact.appDir,
                artifact.codecImageDir,
                { outputFile, name: dlc.name },
                options.baselineAppDir,
                outputFile,
                distribution,
                dlc,
                appTag.id,
            );
            written.push(outputFile);
            this.emit(session, {
                level: "success",
                source: "Build",
                message: `DLC written: ${path.relative(options.outputDir, outputFile)} (${summary})`,
            });
        }
        this.emit(session, {
            level: "info",
            source: "Build",
            message: "each DLC folder is one download: upload dlc/<id> as that DLC's content",
        });
        return written;
    }

    private async compilePatchBaseline(
        session: BuildSession,
        options: {
            projectPath: string;
            entry: GameRuntimeLaunchEntry;
            appTag: ProjectAppTag;
            appTagDocument: ProjectAppTagDocument | null;
            runtimePlugins: RuntimePluginPackSelection["selected"];
            debuggable: boolean;
            identity: { appId: string; productName: string; identifier?: string };
            distribution: { key: string; titleId: string };
            projectConfig: ProjectConfigData | null;
            assetReplacements: Record<string, OptimizedAssetFile>;
            protectAssets: boolean;
        },
    ): Promise<string> {
        const { appTag, identity } = options;
        this.emit(session, {
            level: "info",
            source: "Build",
            message: `building the "${appTag.name}" game to compare against`,
        });
        const artifact = await compileGameRuntimeArtifactInWorker(this.app, {
            projectPath: options.projectPath,
            entry: options.entry,
            runtimeDistDir: path.join(this.app.getDistDir(), "runtime"),
            runtimeVersion: this.readRuntimeVersion(),
            outputRoot: path.join(options.projectPath, ".nlstudio", "build", "patch-baseline"),
            runtimePlugins: options.runtimePlugins,
            mode: "production",
            ...(options.debuggable ? { debuggable: true } : {}),
            appTag: { id: appTag.id, name: appTag.name },
            declaredScenes: resolveAppTagReachableScenes(appTag, options.appTagDocument?.reachableScenes),
            assetAxes: resolveAppTagAssetAxes(appTag, options.appTagDocument?.assetAxes),
            packaging: true,
            // Read back entry by entry, then left for the next export to overwrite. Nothing here is
            // delivered, which is what lets the audit be skipped - see `forComparison`.
            forComparison: true,
            // No DLC, whatever this export is. The game a player has before installing this file is
            // the game without it, and that is the only thing worth comparing against.
            includedDlc: [],
            locale: getMainLocale(this.app),
            protectAssets: options.protectAssets,
            appId: identity.appId,
            productName: identity.productName,
            ...(identity.identifier ? { identifier: identity.identifier } : {}),
            distribution: options.distribution,
            ...(patchPlatforms(options.projectConfig).length > 0
                ? { platforms: patchPlatforms(options.projectConfig) }
                : {}),
            hostCacheRoot: this.app.getCacheRootDir(),
            downloadRewrites: currentDownloadRewrites(),
            assetReplacements: options.assetReplacements,
        }, {
            onStart: worker => { session.worker = worker; },
            onProgress: progress => this.reportProgress(session, progress),
            onWeatherBake: abandon => { session.abandonWeatherBake = abandon; },
            cancelled: () => session.cancelled,
        });
        session.worker = null;
        this.noteCodecScratch(session, artifact);
        this.ensureNotCancelled(session);
        return artifact.appDir;
    }

    /**
     * Say what this patch does to saves players already have.
     *
     * Two counts, never one. They are different events for a player: an action anchor that is gone
     * stops the save opening and says so, while an element anchor that is gone is not detected at
     * all - the state that pointed at it is dropped and the game plays on with a stage that is
     * quietly wrong. A single number would let an author read the second as the first.
     *
     * Best effort by construction: the comparison runs the story compiler, and a project that fails
     * to compile here has already failed the build's own gates. A problem reading it costs the
     * warning, not the patch.
     */
    private async reportSaveAnchorDamage(
        session: BuildSession,
        before: GameRuntimePackV1,
        after: GameRuntimePackV1,
    ): Promise<void> {
        let diff: SaveAnchorDiff;
        try {
            diff = await loadSaveAnchorComparer()(before, after);
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `could not check what this patch does to existing saves: ${error instanceof Error ? error.message : String(error)}`,
            });
            return;
        }

        const describe = (losses: { anchor: string; where: string }[]): string => {
            // Places, not ids: an author can open a scene. The id is in the anchor and helps nobody
            // reading a console line.
            const places = [...new Set(losses.map(loss => loss.where))];
            const shown = places.slice(0, SAVE_ANCHOR_PLACES_SHOWN).join(", ");
            return places.length > SAVE_ANCHOR_PLACES_SHOWN
                ? `${shown} and ${places.length - SAVE_ANCHOR_PLACES_SHOWN} more`
                : shown;
        };

        if (diff.refusesToLoad.length > 0) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `${diff.refusesToLoad.length} place(s) a save can stop at no longer exist: `
                    + `saves that stopped there will refuse to load once this patch is installed (${describe(diff.refusesToLoad)})`,
            });
        }
        if (diff.loadsWithHazard.length > 0) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `${diff.loadsWithHazard.length} element(s) a save can hold state for no longer exist: `
                    + `those saves will load, and what they remembered about these is dropped without a word (${describe(diff.loadsWithHazard)})`,
            });
        }
        for (const unread of diff.unread) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: describeUnreadSaveStory(unread),
            });
        }
        if (diff.refusesToLoad.length === 0 && diff.loadsWithHazard.length === 0 && diff.unread.length === 0) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "saves made against the previous build still resolve",
            });
        }
    }

    /**
     * Seal the freshly compiled payload into one patch file, carrying only what
     * the baseline does not already have.
     *
     * The game's content - the story, the pages, the translations, the compiled scripts - travels
     * as the difference from the baseline rather than as a pack of its own, so that two patches
     * installed on one build both take effect. A baseline that predates that reads a whole pack and
     * nothing else, and gets one.
     */
    /**
     * The toolchain the codec is compiled with, for the callers that run outside
     * the compile worker.
     *
     * Same rule as the compile: it is fetched once and cached, and not getting it
     * stops the work rather than quietly producing something weaker. A patch that
     * was sealed the other way is not a lesser patch - it is a file the game will
     * not open at all.
     */
    private async titleCompileOptions(workDir: string, reason: string): Promise<ReaderBuildOptions> {
        try {
            const compiler = await ensureZigToolchain({
                cacheRoot: this.app.getCacheRootDir(),
                ...(this.readStringSetting("build.zigMirror")
                    ? { mirror: this.readStringSetting("build.zigMirror") as string }
                    : {}),
                rewrites: currentDownloadRewrites(),
            });
            // The archive is named rather than left to the package: see
            // codecArchiveDir, which is what makes this work inside a packaged
            // Studio at all.
            return { compiler, workDir, archiveDir: codecArchiveDir() };
        } catch (error) {
            throw new Error(
                `${reason} could not compile this title's content codec: `
                + `${error instanceof Error ? error.message : String(error)}. `
                + "Install a C toolchain and build again, or turn it off.",
            );
        }
    }

    private async sealPatch(
        session: BuildSession,
        appDir: string,
        /**
         * Where the codec this process seals with is compiled: the codec image directory of the
         * compile that produced `appDir`, which the run removes once it has succeeded.
         */
        codecScratchDir: string,
        request: GamePatchExportRequest,
        /**
         * The build being updated, already resolved: the folder the author named, or the one the
         * export compiled for them. One value rather than two readings of the request, so the two
         * ways of arriving at a baseline cannot behave differently from here on.
         */
        baselineAppDir: string | null | undefined,
        outputFile: string,
        distribution: { key: string; titleId: string },
        dlc: ProjectDlc | null,
        appTagId: string,
    ): Promise<string> {
        const payload = await openPayload(appDir);
        let baseline: Map<string, string> | null = null;
        /**
         * The pack of the build being patched, kept past the reader that produced it.
         *
         * It is what the patch states its content changes against, so that installing this patch
         * beside another one leaves both installed rather than the later file deciding the whole
         * story, every page and every translation on its own.
         */
        let baselinePack: GameRuntimePackV1 | null = null;
        if (baselineAppDir) {
            /*
             * Read in the compile worker, which has exited by the time the answer arrives. The
             * baseline is the build folder the author named or a staging folder this export
             * compiled, and either is built into again later: read here, it would stay held - a
             * packaged build's archive by Electron's asar patch, a sealed one's reader as a loaded
             * module - and the next build into it would fail until Studio exited.
             */
            const previous = await readBuildPayloadInWorker(this.app, baselineAppDir, { digests: true })
                .catch(async (error: unknown) => {
                    await payload.close().catch(() => undefined);
                    throw new Error(
                        `Could not read the build this patch is for at ${baselineAppDir}: `
                        + `${error instanceof Error ? error.message : String(error)}`,
                    );
                });
            baseline = new Map(previous.digests ?? []);
            baselinePack = previous.pack;
            // Before anything is written: what this patch does to saves is the author's to know
            // while they can still decide not to ship it. A warning, never a refusal - a patch
            // that breaks saves is sometimes exactly the patch an author means to make, and a
            // gate here would teach them to turn the whole check off.
            await this.reportSaveAnchorDamage(session, previous.pack, payload.pack);
            // Beside it because it answers the other half of the same question: whether the game
            // this file lands in is the game the content was made for. Saves are about the
            // player's progress, the engine is about the code that will read it.
            this.emit(session, {
                source: "Build",
                ...describePatchEngineCheck(checkPatchEngine(previous.pack, payload.pack)),
            });
        } else {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "no previous build to compare against, so nothing was checked about existing saves",
            });
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "this patch replaces the game content whole; what another patch installed beside it changes there is not kept",
            });
        }

        try {
            await fs.mkdir(path.dirname(outputFile), { recursive: true });
            /*
             * Sealed with a codec compiled for this title, exactly as the build
             * being patched was.
             *
             * A patch is opened by the installed game's OWN binary, and that
             * binary carries a binding compiled into it. Sealing with the codec
             * this package ships - which is what happened here until the base
             * build started compiling its own - produces a file the game refuses
             * to read, with no sign of trouble at the point it was made. The two
             * halves have to be built the same way or the patch is dead on
             * arrival.
             *
             * Compiled in this run's scratch directory, never beside the file.
             * The folder the file is written into is the folder the author
             * ships, and the codec compiled here stays loaded in this process,
             * so on Windows it cannot be deleted until Studio exits: left beside
             * the patch, it went out to players inside the zipped folder.
             */
            await fs.mkdir(codecScratchDir, { recursive: true });
            const writer = await createAssetOverlay(outputFile, {
                projectMaterial: distribution.key,
                titleId: distribution.titleId,
            }, await this.titleCompileOptions(codecScratchDir, "Exporting a patch"));
            // A negative order is a patch the author means to sit under the others.
            const descriptor = layerDescriptor({ name: request.name, order: request.order, dlc, appTagId });
            await writer.add(OVERLAY_DESCRIPTOR_ENTRY, Buffer.from(JSON.stringify(descriptor), "utf-8"));

            /*
             * What this patch changes about the game's content, rather than a pack of its own.
             *
             * Only for a build that says it composes them. A build made before that reads one name
             * and one only, so a patch that carried a delta to it would install and change nothing
             * about the story - which is the failure this whole seam has to avoid. Such a build
             * gets the whole pack, exactly as it always did.
             */
            const composesDeltas = (baselinePack?.addOns?.packDeltaVersion ?? 0) >= PACK_DELTA_VERSION;
            // Counted for the last line beside the files, because a patch that rewrites a line of
            // dialogue carries only these and one that swaps a picture carries only files. Null for
            // a patch that carries its content as a file like any other.
            let contentChanges: number | null = null;
            if (baselinePack && composesDeltas) {
                const delta = diffPack(baselinePack, payload.pack);
                await writer.add(
                    GAME_RUNTIME_BUNDLE_PACK_DELTA_ENTRY,
                    Buffer.from(JSON.stringify(delta), "utf-8"),
                );
                contentChanges = delta.ops.length;
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: delta.ops.length > 0
                        ? `${delta.ops.length} content change(s) carried; other patches installed beside this one keep theirs`
                        : "no content changes; this patch carries files only",
                });
            } else if (baselinePack) {
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: "the build this patch updates predates layered content, so the patch carries the "
                        + "game content whole; what another patch changes there is not kept",
                });
            }

            let carried = 0;
            let skipped = 0;
            for (const name of payload.names) {
                if (name === OVERLAY_DESCRIPTOR_ENTRY || name === GAME_RUNTIME_BUNDLE_PACK_DELTA_ENTRY) {
                    // A payload cannot carry either name, but a future one that did
                    // would collide with what was written above rather than being
                    // noticed, so both are dropped here instead.
                    continue;
                }
                if (name === GAME_RUNTIME_BUNDLE_PACK_ENTRY && baselinePack && composesDeltas) {
                    // The delta above says everything this pack would, addressed so that a patch
                    // beside this one keeps its own changes. Carrying both would hand the reader two
                    // answers, and the whole one is the answer that erases the other patch.
                    continue;
                }
                const data = await payload.read(name);
                const digest = crypto.createHash("sha256").update(data).digest("base64");
                if (!patchCarriesEntry(name, digest, baseline)) {
                    skipped++;
                    continue;
                }
                await writer.add(name, data);
                carried++;
            }
            await writer.finalize();
            const { size: bytes } = await fs.stat(outputFile);

            // Entries the baseline had and this compile does not are left where
            // they are: a patch adds and shadows, it never removes. Harmless -
            // the new descriptor names none of them - but worth a line, because
            // an author who expected the install to shrink should hear why it
            // did not.
            if (baseline) {
                const dropped = [...baseline.keys()].filter(name => !payload.names.includes(name)).length;
                if (dropped > 0) {
                    this.emit(session, {
                        level: "info",
                        source: "Build",
                        message: `${dropped} entr${dropped === 1 ? "y" : "ies"} the build no longer uses stay in the installed copy; a patch adds, it does not remove`,
                    });
                }
            }
            return describeSealedPatch({ contentChanges, carried, skipped: baseline ? skipped : null, bytes });
        } finally {
            await payload.close().catch(() => undefined);
        }
    }

    /**
     * Record a checkpoint before the run touches anything, and read back the revision it leaves the
     * project standing on.
     *
     * One of the three unconditional checkpoints: a build is the moment an author most
     * wants a mark in the history, because it is what they will come back to when the
     * shipped thing is wrong. It writes into the output directory, which the author is
     * free to point inside the project.
     *
     * The revision goes into the pack, which is what makes coming back to it possible from a copy a
     * player is holding rather than only from the author's own history. Reading it here rather than
     * taking the checkpoint's own answer is deliberate: an unchanged tree records no revision and
     * still stands on one, and that head describes the project just as truthfully.
     *
     * Best effort, and silent when there is nothing to do: a project with no repository,
     * a host with no backend, and an unchanged tree all answer "no revision" rather than
     * failing. A version control problem must never be the reason a build does not run.
     *
     * A checkpoint that FAILED answers nothing at all, rather than the head. The head is only the
     * state this artifact was compiled from because the checkpoint has just put the working tree
     * into it; without that, naming it would be pointing an author at a revision that is not what
     * they shipped.
     */
    private async checkpointBeforeBuild(session: BuildSession): Promise<GameRuntimeProjectRevision | null> {
        try {
            const result = await this.app.getVcsManager().checkpoint(session.projectPath, "build");
            if (result) {
                session.recordedRevision = result.revision;
                session.snapshot = this.stampRun(session, session.snapshot);
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `version control checkpoint ${result.revision.slice(0, 12)}`,
                });
            }
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `could not record a version control checkpoint: ${error instanceof Error ? error.message : String(error)}`,
            });
            return null;
        }
        try {
            // `getInfo` opens a session, and opening one on a directory that is not a repository is
            // how it reports that - so the question is asked first, the same way the checkpoint asks
            // it, instead of reading a thrown error as an answer.
            const vcs = this.app.getVcsManager();
            if (!(await vcs.isRepository(session.projectPath))) {
                return null;
            }
            const info = await vcs.getInfo(session.projectPath);
            return info.head ? { id: info.head, number: info.headNumber } : null;
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "could not read which version this run was made from, so the artifact will not say: "
                    + `${error instanceof Error ? error.message : String(error)}`,
            });
            return null;
        }
    }

    private async run(session: BuildSession, entry: GameRuntimeLaunchEntry, request: GameBuildRequest): Promise<void> {
        const projectPath = session.projectPath;
        this.emit(session, { level: "info", source: "Build", message: "production build started" });

        const projectRevision = await this.checkpointBeforeBuild(session);

        const projectConfig = await readProjectConfigFromDir(projectPath).catch(() => null);
        const debuggable = this.reportDebuggableBuild(session, this.encryptAssetsEnabled(projectConfig));
        const hostPlatform = currentGameBuildPlatform();
        const { targets, desktopTargets, mobileTargets, mobilePackageTargets, androidProjectTarget, packagingTargets, webTarget, webFormats, playerTarget, playerFormats, unknownTargets } = resolveBuildTargets(request.targets);
        if (targets.length === 0) {
            throw new Error("No build targets selected");
        }
        if (unknownTargets.length > 0) {
            throw new Error(`Unknown build platform(s): ${unknownTargets.map(t => String(t.platform)).join(", ")}`);
        }
        if (webTarget && webFormats.length === 0) {
            throw new Error("The web target has no usable format (expected zip or dir)");
        }
        if (playerTarget && playerFormats.length === 0) {
            throw new Error("The player target has no usable format (expected nlgame)");
        }
        // Defense in depth: the dialog already hides unbuildable platforms, but a
        // stored selection carried across hosts (or any non-UI caller) could still
        // ask for one. Fail early and clearly rather than deep inside electron-builder.
        // (The web target builds everywhere and needs no check.)
        const unbuildable = desktopTargets.flatMap(target => target.formats
            .filter(format => !hostCanBuildFormat(hostPlatform, target.platform, format))
            .map(format => `${target.platform} ${format}`));
        if (unbuildable.length > 0) {
            throw new Error(`Cannot build ${unbuildable.join(", ")} on this machine. ${hostBuildLimitsSentence(hostPlatform)}`);
        }
        // Read once, here, and planned before the compile: a mirror that is refused, or an archive
        // this Studio carries no checksum for, fails the build either way, and after several minutes
        // of packing assets is a worse time to learn it.
        const electronMirror = this.readElectronMirror();
        const electronDownloads = planElectronDownloads(desktopTargets, hostPlatform, electronMirror);
        if (mobilePackageTargets.length > 0) {
            requirePrivateBindings("Android and iOS packaging");
        }
        if (desktopTargets.length > 0 && this.encryptAssetsEnabled(projectConfig)) {
            requirePrivateBindings("Asset protection");
        }
        if (desktopTargets.length > 0 && readDistributionKey(projectConfig?.app)) {
            requirePrivateBindings("Patchable distribution builds");
        }
        const appTag = await this.resolveBuildVariant(session, projectPath, request);
        this.noteRunVariant(session, appTag);
        // What the author says each mechanism the build cannot read can start. Read here rather than
        // inside the compile because both compiles below are the same game under one variant, and two
        // reads of the same file could straddle a write.
        const appTagDocument = await readProjectAppTagDocumentFromDir(projectPath).catch(() => null);
        const declaredScenes = resolveAppTagReachableScenes(appTag, appTagDocument?.reachableScenes);
        // Where this edition sits on each build-time asset axis, off the same read for the reason
        // above: two reads could straddle a write and produce a package whose art and whose story
        // came from different versions of the same decision.
        const assetAxes = resolveAppTagAssetAxes(appTag, appTagDocument?.assetAxes);
        const identity = this.resolveIdentity(session, projectConfig, projectPath, appTag);
        const outputDir = resolveBuildOutputDirectory(projectPath, request.outputDir);
        const androidProjectOutput = androidProjectTarget
            ? resolveAndroidProjectOutputLayout({
                projectConfig,
                projectPath,
                requestedOutputDir: request.outputDir,
                variant: appTag,
            })
            : null;
        if (androidProjectOutput) {
            // Refuse before compiling or writing another format. The worker and
            // writer repeat this check so stale preflight or a direct caller
            // cannot overwrite an existing folder.
            await assertAndroidProjectDestinationAvailable(
                androidProjectOutput.outputDir,
                androidProjectOutput.outputName,
            );
        }
        // Everything the credentials this build needs unseals to. Resolved here,
        // before the compile: a credential this machine cannot use fails the
        // build either way, and finding out after several minutes of packing
        // assets is a worse way to learn it. See resolveSigningForBuild for why
        // a problem with a configured credential throws rather than degrades.
        const signing = await this.resolveSigningForBuild(session, projectConfig, packagingTargets);
        // Build-level rather than per-target: the detached signatures cover
        // every artifact this build writes, whatever platform produced it.
        const gpgSigning = signing.linux ? toWorkerGpgSigning(signing.linux) : null;

        const pluginSelection = await this.selectRuntimePlugins(projectPath, projectConfig);
        if (pluginSelection.errors.length > 0) {
            throw new Error(`Plugin validation failed:\n${pluginSelection.errors.join("\n")}`);
        }
        // Here rather than beside the copyright notice below, where it is shipped: a Studio whose
        // notice documents are missing cannot package any game, and that is better learnt before
        // the compile than after it.
        const thirdPartyNotices = await this.writeThirdPartyNotices(projectPath, {
            runtimeDistDir: path.join(this.app.getDistDir(), "runtime"),
            plugins: pluginSelection.selected,
            desktop: desktopTargets.length > 0,
            web: Boolean(webTarget) || Boolean(playerTarget) || mobileTargets.length > 0,
        });
        // Only a desktop package seals its payload. The web export cannot (its files are served
        // over HTTP by nature), and the mobile packages keep that same site in a container whose
        // key ships inside them, which is a format rather than a protection. Both are reported to
        // the author below rather than quietly built as if they were covered.
        const protectAssets = desktopTargets.length > 0 && this.encryptAssetsEnabled(projectConfig);
        if (protectAssets) {
            this.emit(session, { level: "info", source: "Build", message: "asset protection enabled; sealing pack" });
        }
        // The project's own key, folded against the identity this build ships under
        // so two editions never resolve to the same material. Independent of
        // protection: a build carries it to be patchable later, whether or not its
        // payload is sealed. Absent until the author mints one, and then this build
        // is simply one that can never be patched - which is what every build was
        // before the key existed.
        const distributionKey = readDistributionKey(projectConfig?.app);
        const distribution = distributionKey
            ? { key: distributionKey, titleId: identity.appId }
            : undefined;
        if (distribution && desktopTargets.length > 0) {
            this.emit(session, { level: "info", source: "Build", message: "distribution key applied; this build can accept patches" });
        }
        if ((webTarget || playerTarget) && this.encryptAssetsEnabled(projectConfig)) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "asset protection does not apply to the web export or a Player game package; their files ship unprotected",
            });
        }
        if (mobileTargets.length > 0 && this.encryptAssetsEnabled(projectConfig)) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "asset protection does not apply to Android or iOS packages or an exported Android project",
            });
        }
        this.ensureNotCancelled(session);

        session.snapshot = { ...session.snapshot, status: "compiling" };
        // Before either compile, so both carry the same bytes for an asset and a
        // protected pack is optimized like an unprotected one. See optimizeAssets.
        const assetReplacements = await this.optimizeAssets(session, projectPath, projectConfig, pluginSelection.selected);
        this.ensureNotCancelled(session);
        const runtimeDistDir = path.join(this.app.getDistDir(), "runtime");
        const runtimeVersion = this.readRuntimeVersion();
        let desktopArtifact: GameRuntimeArtifactCompileResult | null = null;
        // One compiled app dir serves every desktop target in the request, and
        // the parts of it that are machine code cannot be the same in each -
        // so the compile stages them per target and the packaging step brings
        // the right ones to the app root. See buildWorker/perTargetPayload.ts.
        const desktopPlatformKeys = [...new Set(desktopTargets.map(target => buildDependencyPlatformKey(
            target.platform,
            normalizeGameBuildArch(target.platform, target.arch),
        )))];

        let contentAudit: ShippedContentAuditReport | null = null;
        if (desktopTargets.length > 0) {
            // Off the main thread: sealing a protected pack is many seconds of
            // synchronous native-codec CPU. session.worker tracks the compile so
            // cancel() kills it, same as the packaging worker below.
            desktopArtifact = await compileGameRuntimeArtifactInWorker(this.app, {
                projectPath,
                entry,
                runtimeDistDir,
                runtimeVersion,
                // What the player's copy can be traced back to. Both compiles below get it: the
                // desktop package and the web/mobile one are one project state shipped twice.
                ...(projectRevision ? { projectRevision } : {}),
                outputRoot: path.join(projectPath, ".nlstudio", "build", "staging"),
                runtimePlugins: pluginSelection.selected,
                mode: "production",
                ...(debuggable ? { debuggable: true } : {}),
                // What the story documents in this pack are folded against. Both compiles below get
                // it: the desktop pack and the web/mobile one are the same game under one variant.
                appTag: { id: appTag.id, name: appTag.name },
                declaredScenes,
                assetAxes,
                // The one compile that produces something a player receives, so the one that plans a
                // scene drop and refuses a graph it cannot fold.
                packaging: true,
                // None of them: this is the package a player buys first. Stated rather than left
                // out, because absent means "every DLC the project has" - which for a base build
                // would be the author's whole extra content shipped inside the thing they sell
                // separately.
                includedDlc: [],
                // The compile can refuse this build (a blueprint whose variant test does not come out
                // a constant), and that sentence is the author's to read.
                locale: getMainLocale(this.app),
                protectAssets,
                appId: identity.appId,
                productName: identity.productName,
                ...(identity.identifier ? { identifier: identity.identifier } : {}),
                ...(distribution ? { distribution } : {}),
                platformKeys: desktopPlatformKeys,
                // Every desktop target this one pack serves. A plugin's platform-scoped build config
                // resolves against it: one platform selected is one answer, several are an answer
                // only when the author gave them all the same value.
                platforms: [...new Set(desktopTargets.map(target => target.platform))],
                // The compile runs in a utility process, so the build dependency
                // cache root travels with the input rather than being read from
                // Electron on the far side.
                hostCacheRoot: this.app.getCacheRootDir(),
                downloadRewrites: currentDownloadRewrites(),
                // Where the compiler for a protected build is fetched from. Same
                // shape as the Electron mirror above and read the same way: a
                // setting, because an environment variable would be a second place
                // to configure one thing that only this product reads.
                ...(this.readStringSetting("build.zigMirror")
                    ? { zigMirror: this.readStringSetting("build.zigMirror") as string }
                    : {}),
                assetReplacements,
            }, {
                onStart: worker => { session.worker = worker; },
                onProgress: progress => this.reportProgress(session, progress),
                onWeatherBake: abandon => { session.abandonWeatherBake = abandon; },
                cancelled: () => session.cancelled,
                onAudit: report => { contentAudit = report; },
            });
            session.worker = null;
            this.noteCodecScratch(session, desktopArtifact);
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `game compiled (${desktopArtifact.copiedAssetCount} asset(s))`,
            });
            this.reportShippedContentAudit(session, contentAudit);
            this.ensureNotCancelled(session);
        }
        // The mobile shells serve the very same static site the web target
        // exports, so both read one compile. Selecting web and Android together
        // must not compile the game twice.
        let webArtifact: GameRuntimeArtifactCompileResult | null = null;
        // The web package is a second artifact, not a second reading of the first: it is written
        // loose where the desktop one may be sealed, and it is what a browser and both mobile
        // shells serve. A narrowed package that nothing checked is the dangerous half of trimming
        // whichever package it is, so this one is audited on its own terms.
        let webContentAudit: ShippedContentAuditReport | null = null;
        if (webTarget || playerTarget || mobileTargets.length > 0) {
            webArtifact = await compileGameRuntimeArtifactInWorker(this.app, {
                projectPath,
                entry,
                runtimeDistDir,
                runtimeVersion,
                ...(projectRevision ? { projectRevision } : {}),
                outputRoot: path.join(projectPath, ".nlstudio", "build", "staging-web"),
                runtimePlugins: pluginSelection.selected,
                mode: "production",
                appTag: { id: appTag.id, name: appTag.name },
                declaredScenes,
                assetAxes,
                packaging: true,
                // None of them: this is the package a player buys first. Stated rather than left
                // out, because absent means "every DLC the project has" - which for a base build
                // would be the author's whole extra content shipped inside the thing they sell
                // separately.
                includedDlc: [],
                locale: getMainLocale(this.app),
                // The browser export and both mobile repacks read this one compile, so all three are
                // what a platform-scoped plugin field has to agree across.
                platforms: [
                    ...new Set([
                        ...(webTarget || playerTarget ? ["web" as const] : []),
                        ...mobileTargets.map(target => target.platform),
                    ]),
                ],
                shell: "web",
                assetReplacements,
            }, {
                onStart: worker => { session.worker = worker; },
                onProgress: progress => this.reportProgress(session, progress),
                onWeatherBake: abandon => { session.abandonWeatherBake = abandon; },
                cancelled: () => session.cancelled,
                onAudit: report => { webContentAudit = report; },
            });
            session.worker = null;
            this.noteCodecScratch(session, webArtifact);
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `${webTarget ? "web export" : playerTarget ? "Player package site" : "game site"} compiled (${webArtifact.copiedAssetCount} asset(s))`,
            });
            this.reportShippedContentAudit(session, webContentAudit, webTarget ? "web export" : playerTarget ? "Player package" : "game site");
            this.ensureNotCancelled(session);
        }
        // From one compile only: both read the same project under the same variant, so the second
        // has nothing to say that the first did not.
        for (const notice of (desktopArtifact ?? webArtifact)?.notices ?? []) {
            this.emit(session, { level: "info", source: "Build", message: notice });
        }
        this.reportBuildProvenance(session, (desktopArtifact ?? webArtifact)?.pack ?? null);
        // Stated rather than assumed: a build that could not compile its codec for
        // this title does not reach here at all - it stops with a message saying
        // so - and the line is what tells the author which of the two they have.
        if (desktopArtifact?.codecCompiledForTitle) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "the content codec is compiled for this title; no other build can open its content",
            });
        }
        // Same rule, and the same reason: what the library came to is a fact about the project under
        // this variant, not about which package was written from it.
        this.reportShippedAssets(
            session,
            (desktopArtifact ?? webArtifact)?.assetReport ?? null,
            pluginSelection.selected,
        );
        // The player-facing notice, written once and shipped by every target that has a place to
        // put it. Into the web site's root directly, since that root IS what gets served; for the
        // desktop packages it is handed to electron-builder as an extra file, which is what puts
        // it beside the executable rather than inside the asar where nobody could open it.
        const copyrightFile = await this.writeCopyrightNotice(projectPath, projectConfig);
        if (copyrightFile && webArtifact) {
            await fs.copyFile(copyrightFile, path.join(webArtifact.appDir, COPYRIGHT_NOTICE_FILENAME));
        }
        // The third-party notice goes to the same two places, and always: the runtime's npm
        // packages are inside every game whatever the project says, and their licences ask for
        // their notices to travel with every copy.
        if (thirdPartyNotices.web && webArtifact) {
            await fs.copyFile(thirdPartyNotices.web, path.join(webArtifact.appDir, THIRD_PARTY_NOTICES_FILENAME));
        }
        /**
         * The Player package, described here rather than in the worker: identity, publisher and
         * the author's quick-start choice are all things this process already resolved for the
         * rest of the build. The worker only overlays the manifest and the player entry document.
         */
        let playerJob: GameBuildWorkerPlayerJob | null = null;
        if (playerTarget && webArtifact) {
            const settings = readPlayerProjectSettings(projectConfig?.app);
            const author = typeof projectConfig?.metadata?.author === "string"
                ? projectConfig.metadata.author
                : "";
            const gameId = derivePlayerGameId({
                publisherId: settings.publisherId,
                identifier: identity.identifier,
                author,
                projectName: projectConfig?.name ?? identity.productName,
            });
            const favicon = await fs.access(path.join(webArtifact.appDir, WEB_FAVICON_FILENAME))
                .then(() => true)
                .catch(() => false);
            /**
             * Tile artwork is project content, not a game asset, so it goes into this package
             * alone, read from where the project keeps it. The paths in the manifest are package-relative
             * and are what the launcher draws; a missing or unreadable file leaves that tile to the
             * launcher's generated fallback rather than failing an otherwise complete export.
             */
            const icons: { tile?: string; wide?: string; large?: string } = favicon
                ? { tile: WEB_FAVICON_FILENAME }
                : {};
            const tiles = await resolvePlayerTileImages({
                projectRoot: projectPath,
                ...(settings.tiles ? { tiles: settings.tiles } : {}),
            });
            for (const warning of tiles.warnings) {
                this.emit(session, { level: "warning", source: "Build", message: warning });
            }
            Object.assign(icons, tiles.icons);
            const manifest = buildPlayerManifest({
                gameId,
                title: identity.productName,
                author,
                version: identity.version,
                allowQuickStart: settings.allowQuickStart,
                ...(Object.keys(icons).length > 0 ? { icons } : {}),
            });
            const indexHtml = buildPlayerIndexHtml(
                await fs.readFile(path.join(webArtifact.appDir, "index.html"), "utf-8"),
            );
            const playerSigning = signing.player?.kind === "player-ed25519" ? signing.player : null;
            playerJob = {
                sourceDir: webArtifact.appDir,
                fileName: playerExportFileName(identity.artifactBaseName, identity.version),
                manifest,
                indexHtml,
                // Studio's own file, which an installed Studio keeps inside its archive.
                playerScript: await readStudioFile(path.join(runtimeDistDir, PLAYER_RUNTIME_FILE), "utf-8"),
                ...(Object.keys(tiles.files).length > 0 ? { extraFiles: tiles.files } : {}),
                ...(playerSigning ? { signingKeyFile: playerSigning.keyFile } : {}),
            };
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `Player package identity: ${gameId}`,
            });
        }
        this.ensureNotCancelled(session);

        this.emit(session, { level: "info", source: "Build", message: "packaging..." });

        const binariesMirror = this.readStringSetting("build.electronBuilderBinariesMirror");
        if (binariesMirror) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `installer tooling will be downloaded from ${binariesMirror}`,
            });
        }
        // The host's own Electron serves only a target that matches it in platform *and* arch
        // (hostElectronServesTarget); every other desktop target downloads its own. Where from is
        // said here for the build as a whole, and again by the worker for each archive it fetches.
        if (electronDownloads) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `cross-building for ${electronDownloads.targets.join(", ")}; Electron ${process.versions.electron} `
                    + `is downloaded on first use (cached afterwards) from ${electronDownloads.address} `
                    + `(${describeElectronReleaseSource(electronDownloads.source)}) and checked against the sha256 `
                    + "this Studio carries for it",
            });
        }
        const workerConfig: GameBuildWorkerConfig = {
            ...(desktopArtifact ? { appDir: desktopArtifact.appDir } : {}),
            outputDir,
            appId: identity.appId,
            productName: identity.productName,
            artifactBaseName: identity.artifactBaseName,
            electronVersion: process.versions.electron,
            ...(identity.copyright ? { copyright: identity.copyright } : {}),
            ...(copyrightFile ? { copyrightFile } : {}),
            ...(thirdPartyNotices.desktop ? { thirdPartyNoticesFile: thirdPartyNotices.desktop } : {}),
            ...(electronMirror ? { electronMirror } : {}),
            ...(binariesMirror ? { electronBuilderBinariesMirror: binariesMirror } : {}),
            hostCacheRoot: this.app.getCacheRootDir(),
            downloadRewrites: currentDownloadRewrites(),
            asarUnpack: buildAsarUnpackPatterns(protectAssets),
            electronLanguages: electronLanguagesForGame(projectConfig?.app),
            ...(gpgSigning ? { gpg: gpgSigning } : {}),
            targets: await Promise.all(desktopTargets.map(async target => ({
                platform: target.platform,
                platformKey: buildDependencyPlatformKey(
                    target.platform,
                    normalizeGameBuildArch(target.platform, target.arch),
                ),
                formats: target.formats,
                arch: normalizeGameBuildArch(target.platform, target.arch),
                fuses: gameFusesForPlatform(
                    target.platform,
                    hasSigningIdentityForPlatform(target.platform, signing),
                    debuggable,
                    protectAssets,
                ),
                ...(hostElectronServesTarget(
                    { platform: target.platform, arch: normalizeGameBuildArch(target.platform, target.arch) },
                    hostPlatform,
                )
                    ? { electronDist: resolveElectronDistDirForApp(this.app) }
                    : {}),
                ...(hostPackagesWithoutPlatformTools(hostPlatform, target.platform)
                    ? { hostElectronDist: resolveElectronDistDirForApp(this.app) }
                    : {}),
                ...await this.resolveTargetIcon(session, projectPath, projectConfig, target.platform),
                ...await this.resolveDesktopTargetSigning(session, target.platform, signing),
            }))),
            ...(webTarget && webArtifact ? {
                web: {
                    sourceDir: webArtifact.appDir,
                    formats: webFormats,
                    dirName: webExportDirName(identity.artifactBaseName, identity.version),
                    zipName: webExportZipName(identity.artifactBaseName, identity.version),
                },
            } : {}),
            ...(playerJob ? { player: playerJob } : {}),
            ...(mobilePackageTargets.length > 0 && webArtifact ? {
                mobile: await this.buildMobileJob(session, {
                    projectPath,
                    projectConfig,
                    identity,
                    targets: mobilePackageTargets,
                    site: webArtifact,
                    signing,
                }),
            } : {}),
            ...(androidProjectOutput && androidProjectTarget && webArtifact ? {
                androidProject: await this.buildAndroidProjectJob(session, {
                    projectPath,
                    projectConfig,
                    identity,
                    site: webArtifact,
                    outputName: androidProjectOutput.outputName,
                }),
            } : {}),
        };

        // Cancel may have landed during the async icon resolution above, while
        // no worker existed to kill; don't fork one in that case.
        this.ensureNotCancelled(session);
        session.snapshot = { ...session.snapshot, status: "packaging" };
        const artifacts = await this.runWorker(session, workerConfig);
        // A cancel that raced the worker's completion must win over "done".
        this.ensureNotCancelled(session);
        // After the installers, not before: the DLC files are compared against the payload this
        // build just made, so they cannot be produced until there is one.
        if (request.includeDlc && desktopArtifact) {
            artifacts.push(...await this.buildVariantDlc(session, {
                projectPath,
                entry,
                appTag,
                appTagDocument,
                runtimePlugins: pluginSelection.selected,
                debuggable,
                identity,
                projectConfig,
                assetReplacements,
                protectAssets,
                baselineAppDir: desktopArtifact.appDir,
                outputDir,
                // The same revision the game itself carries. A DLC is a separate download a player
                // can report a bug against on its own, and it came out of this one project state.
                ...(projectRevision ? { projectRevision } : {}),
            }));
            this.ensureNotCancelled(session);
        }
        // Measured before the snapshot is published so the console line below and anything else
        // reading the finished build report the same numbers off one walk of the output. Sizing is
        // best-effort and cannot reject, so a build that packaged successfully still finishes here.
        const artifactSizes = await measureBuildArtifacts(artifacts);
        await this.finishSession(session, {
            status: "done",
            progress: null,
            startedAt: session.snapshot.startedAt,
            finishedAt: Date.now(),
            platforms: session.snapshot.platforms,
            artifacts,
            artifactSizes,
            outputDir,
            ...(session.assetReport ? { assetReport: session.assetReport } : {}),
            ...(session.assetCompression ? { assetCompression: session.assetCompression } : {}),
        });
        this.emit(session, {
            level: "success",
            source: "Build",
            message: artifacts.length > 0
                ? "build finished:\n"
                    + formatArtifactSizeReport(artifactSizes, session.projectPath, getMainTranslator(this.app))
                : `build finished: ${path.relative(session.projectPath, outputDir)}`,
        });
        // Absent (older stored selections, non-UI callers) keeps the pre-setting
        // behaviour of always revealing.
        if (request.openWhenDone !== false) {
            void this.revealOutput(outputDir, artifacts);
        }
    }

    /**
     * What this project's last run came to, read off disk rather than out of a session.
     *
     * The session is gone by the time an author opens yesterday's report, and the record is what
     * outlives it.
     *
     * ⚠ **For showing, never for acting on.** The file sits inside the project, where the project's
     * own window may write and where a file arriving from a server can land, so every path in it is
     * something a person reads and nothing more. A path that is opened or uploaded comes from
     * {@link lastBuildOutput}.
     */
    public readLastRun(projectPath: string): Promise<LastGameBuildRun | null> {
        return readLastGameBuildRun(path.resolve(projectPath));
    }

    /**
     * Where this project's last run wrote and what it produced, as this pipeline itself recorded it.
     *
     * Kept in Studio's own data rather than read out of the project, so it is the one account of a
     * build that nothing but the pipeline could have written. Null for a project with no run on
     * record - one never built, or last built by a Studio from before this record was kept - and
     * every caller treats that the way it treats "no build yet".
     */
    public lastBuildOutput(projectPath: string): Promise<TrustedBuildOutput | null> {
        return this.lastOutputs.recall(projectPath);
    }

    /**
     * Show the last run's output folder in the desktop's file manager.
     *
     * The caller names only the project, and the folder comes from {@link lastBuildOutput} - not
     * from the record beside the project, which anything able to write into the project folder can
     * rewrite. The only paths that reach the shell here are ones a build this process ran chose
     * for itself, which is the same folder the build already reveals when it finishes.
     *
     * False when there is no run, the run wrote nowhere, or what it wrote is no longer a folder
     * that may be shown: a report with no folder to show is a button that does nothing rather than
     * an error to report.
     */
    public async revealLastOutput(projectPath: string): Promise<boolean> {
        const output = await this.lastBuildOutput(projectPath);
        const outputDir = output?.outputDir?.trim();
        if (!output || !outputDir) {
            return false;
        }
        return this.revealOutput(outputDir, output.artifacts);
    }

    /**
     * Ask the desktop to show a build's output folder, and say whether it was asked.
     *
     * ⚠ **Never in a form the desktop might run.** The desktop *runs* a file it is told to open -
     * an executable, a script, a shortcut - and on macOS it runs a folder that is an application
     * bundle too. The folder is one the project's stored build settings chose, so what is asked of
     * the desktop is worked out in `folderReveal.ts`: what the run produced is shown selected in the
     * folder, which starts nothing anywhere, and the folder itself is opened only where there is
     * nothing to select, only off macOS, and only as the real directory it is.
     *
     * Best effort beyond that: surfacing the output folder must never fail a build.
     */
    private async revealOutput(outputDir: string, artifacts: readonly string[]): Promise<boolean> {
        const reveal = await planFolderReveal(outputDir, process.platform, artifacts);
        if (reveal === null) {
            return false;
        }
        try {
            if (reveal.how === "select") {
                shell.showItemInFolder(reveal.path);
            } else {
                void shell.openPath(reveal.path).catch(() => undefined);
            }
        } catch {
            // Nothing was shown, and that is all there is to say about it.
        }
        return true;
    }

    /**
     * Resolve the configured app icon for a target platform into a worker
     * `iconPath`. An absent or corrupt icon falls back to NarraLeaf's mark - an
     * icon that is merely smaller than the platform's largest slot still ships,
     * upscaled, because a blurry version of the author's icon beats a packaged
     * game wearing somebody else's logo.
     *
     * What goes to the worker is the platform's own container (`.ico`, `.icns`)
     * rather than the PNG: handed a PNG, electron-builder converts it by
     * starting a second Electron, which is fatal on a machine with no window
     * server. See `desktopIcons.ts`. Linux keeps the PNG, which is already the
     * format its target asks for.
     *
     * A conversion that fails ships no icon at all rather than falling back to
     * the PNG. The fallback would be the packager's converter, which is the one
     * thing this must never reach - and an Electron-branded build is a visible
     * fault somebody notices, where a build that died two minutes later on an
     * opaque packager error is not.
     */
    private async resolveTargetIcon(
        session: BuildSession,
        projectPath: string,
        projectConfig: ProjectConfigData | null,
        platform: GameBuildDesktopPlatform,
    ): Promise<{ iconPath?: string }> {
        const icon = await checkIcon(projectPath, projectConfig, platform);
        const fallback = this.app.getDefaultGameIconPath();
        const sources: string[] = [];
        if (icon.status === "ok") {
            if (icon.lowResolution) {
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: `the ${platform} icon is smaller than ${MIN_ICON_SIZE}×${MIN_ICON_SIZE}; `
                        + "it ships upscaled",
                });
            }
            sources.push(icon.iconPath);
        } else {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: (icon.status === "missing"
                    ? `no ${platform} app icon configured; `
                    : `the ${platform} icon could not be read; `)
                    + (fallback ? "using the NarraLeaf icon" : "using the default Electron icon"),
            });
        }
        if (fallback) {
            sources.push(fallback);
        }

        for (const [index, sourceIconPath] of sources.entries()) {
            try {
                const converted = await ensureDesktopIcon({ sourceIconPath, platform, projectPath });
                if (!converted.passedThrough && !converted.reused) {
                    this.emit(session, {
                        level: "info",
                        source: "Build",
                        message: `wrote the ${platform} app icon as `
                            + `${path.extname(converted.iconPath)} (${path.basename(sourceIconPath)})`,
                    });
                }
                return { iconPath: converted.iconPath };
            } catch (error) {
                // The last candidate is Studio's own mark; failing on that is a
                // broken installation rather than a project problem, and either
                // way the build goes on without an icon.
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: `the ${platform} app icon could not be converted `
                        + `(${error instanceof Error ? error.message : String(error)}); `
                        + (index === sources.length - 1
                            ? "using the default Electron icon"
                            : "falling back to the NarraLeaf icon"),
                });
            }
        }
        return {};
    }

    /**
     * The signing block a desktop target carries into electron-builder. Windows
     * and macOS; Linux has no OS-level signature to carry, as
     * `hasSigningIdentityForPlatform` sets out.
     *
     * Throws rather than dropping the block if the material will not map - by
     * this point resolveSigningForBuild has already matched the credential to
     * the platform, so a null here means the two disagree about what a
     * credential for it is, and silently shipping unsigned is the one outcome an
     * author who configured signing must never get.
     */
    private async resolveDesktopTargetSigning(
        session: BuildSession,
        platform: GameBuildDesktopPlatform,
        signing: ResolvedBuildSigning,
    ): Promise<{ signing?: GameBuildWorkerWindowsSigning | GameBuildWorkerMacSigning }> {
        if (platform === "windows" && signing.windows) {
            // The host probe belongs here rather than in the worker: which
            // signtool exists is a fact about this machine, and the worker is
            // handed answers.
            const signtoolPath = await findSigntool();
            const material = toWorkerWindowsSigning(signing.windows, { ...(signtoolPath ? { signtoolPath } : {}) });
            if (!material) {
                throw new Error("The Windows signing credential could not be prepared for this build.");
            }
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "the Windows build is code signed, so asar integrity validation is enabled; "
                    + "signing contacts a timestamp server",
            });
            return { signing: material };
        }
        if (platform === "macos" && signing.macos) {
            const material = toWorkerMacSigning(signing.macos);
            if (!material) {
                throw new Error("The macOS signing credential could not be prepared for this build.");
            }
            this.emit(session, {
                level: "info",
                source: "Build",
                message: "the macOS build is code signed, so asar integrity validation is enabled"
                    + (material.notarization
                        // Said before the build rather than after: notarization
                        // is a round trip to Apple that routinely takes minutes,
                        // and a packaging step that appears to have hung is the
                        // thing an author reaches for the cancel button over.
                        ? "; it will also be notarized, which uploads the app to Apple and can take several minutes"
                        : "; it will not be notarized, so Gatekeeper still warns on first launch"),
            });
            return { signing: material };
        }
        return {};
    }

    /**
     * The mobile-only preflight checks: that the templates this Studio ships are
     * actually there, and that the payload can fit. What identity the package is
     * signed with belongs to signingPreflight, which answers it for every
     * platform in one place.
     */
    private async mobilePreflight(projectPath: string): Promise<BuildPreflightFinding[]> {
        const findings: BuildPreflightFinding[] = [];
        try {
            await loadMobileShellTemplateForApp(this.app);
        } catch (error) {
            // A broken install or a Studio/template mismatch: nothing else about
            // a mobile build matters until it is fixed, so report the reason
            // verbatim rather than a generic "cannot build".
            findings.push({
                code: "mobile-template-missing",
                severity: "error",
                section: "content",
                detail: { reason: error instanceof Error ? error.message : String(error) },
            });
        }
        // The compiled site always contains at least the project's assets, so
        // assets alone exceeding the ceiling means the package certainly will.
        // Inferring the other way is not sound (compression, protection and the
        // runtime all move the number), so a payload under the bar says nothing
        // and reports nothing - the worker still enforces the real limit on the
        // real bytes.
        const assetBytes = (await Fs.directorySize(path.join(projectPath, "assets"))).totalBytes;
        if (payloadExceedsLimit(assetBytes)) {
            findings.push({
                code: "mobile-payload-too-large",
                severity: "error",
                section: "content",
                detail: { size: `${(assetBytes / 1024 ** 3).toFixed(2)} GiB` },
            });
        }
        return findings;
    }

    /**
     * What the plugins shipping in this build asked the author for, held against what the variant
     * being built actually has.
     *
     * `manifests` are the plugins the build already selected, so a value is only ever demanded for a
     * plugin whose code is in the package: a field belonging to a plugin this project does not ship
     * is not a question about this build. The dialog offers the fields of every enabled plugin, which
     * is the wider set - so it can ask for a value nothing here insists on, and never the reverse.
     * Resolution goes through {@link resolveAppTagPluginConfigValue}, the same fold the dialog reads,
     * so a value the author sees filled in is the value this judges.
     *
     * Nothing here reads a secret. A `secret` field's stored value is a handle, and the only question
     * asked of the vault is whether the value behind it can be unsealed on this machine.
     */
    private async pluginConfigPreflight(
        manifests: readonly NormalizedPluginManifestV2[],
        platforms: readonly GameBuildPlatform[],
        variant: ProjectAppTag,
        projectPluginConfig: AppTagPluginConfig,
    ): Promise<BuildPreflightFinding[]> {
        const fields = collectPluginBuildConfigFields(
            // The caller has already dropped the disabled ones, which is what the fold reads.
            manifests.map(manifest => ({ pluginId: manifest.id, enabled: true, manifest })),
            platforms,
        );
        const findings: BuildPreflightFinding[] = [];
        const vault = this.signingVault();

        for (const slot of pluginBuildConfigSlots(fields, platforms)) {
            const { field } = slot;
            const resolved = resolveAppTagPluginConfigValue(
                variant,
                projectPluginConfig,
                field,
                slot.platform,
            );
            // What this one value has to be filled in for: the platform it is keyed by, or every
            // platform of the build where one value covers them all. Never empty - a build with no
            // targets declares no fields at all - so the message reads the same either way.
            const affects = (slot.platform ? [slot.platform] : platforms).join(", ");
            if (!resolved.value) {
                if (field.required) {
                    findings.push({
                        code: "plugin-config-missing",
                        severity: "error",
                        section: "plugins",
                        detail: { plugin: field.pluginName, field: field.label, platforms: affects },
                    });
                }
                continue;
            }
            // A handle whose secret was sealed on another machine. The project carries the handle and
            // never the value, so this is the ordinary state of a project a collaborator configured.
            // A manager with no vault (a test double) says nothing rather than guessing.
            if (field.type === "secret" && vault && !(await vault.pluginSecretAvailable(resolved.value))) {
                findings.push({
                    code: "plugin-secret-unavailable",
                    severity: "error",
                    section: "plugins",
                    detail: { plugin: field.pluginName, field: field.label, platforms: affects },
                });
            }
        }
        return findings;
    }

    /**
     * Everything preflight can say about signing, in one place: what the project
     * asked for, whether this machine can deliver it, and - when it asked for
     * nothing - the standing caveats of shipping unsigned.
     *
     * A credential given on the command line counts as configured and overrides
     * the project's choice for that platform, which is what makes a build agent
     * able to sign a project whose author configured signing on their own machine
     * (where the credential id means something) and not on this one.
     *
     * `secretsAvailable` answers the only question preflight has about a vault
     * password without producing one; the certificate checks below do have to
     * unseal, which is why they are the last thing done and why nothing they
     * touch is emitted.
     */
    private async signingPreflight(
        projectConfig: ProjectConfigData | null,
        targets: GameBuildTarget[],
        hostPlatform: GameBuildDesktopPlatform,
        iosBundleId: string,
    ): Promise<BuildPreflightFinding[]> {
        const findings: BuildPreflightFinding[] = [];
        const ids = readProjectSigningIds(projectConfig);
        const vault = this.signingVault();
        const configured = (slot: SigningPlatform | null): boolean =>
            slot !== null && (this.commandLineSigning.has(slot) || Boolean(ids[slot]));

        // The unsigned caveats are conditional: they describe a platform nobody
        // pointed at a credential. Once one is configured, whatever is wrong with
        // it is reported instead, and repeating "this is unsigned" would be
        // plainly false.
        const unsignedDesktop = targets.filter(isDesktopTarget)
            .some(target => !configured(signingPlatformForTarget(target.platform)));
        if (unsignedDesktop) {
            findings.push({ code: "unsigned", severity: "warning", section: "signing" });
        }
        if (targets.some(target => target.platform === "android") && !configured("android")) {
            findings.push({ code: "unsigned-android", severity: "warning", section: "signing" });
        }
        if (targets.some(target => target.platform === "ios") && !configured("ios")) {
            // Not the same caveat as Android's: an .ipa without a signature
            // cannot be installed at all, so this is a prerequisite the author
            // must act on, not a limitation they can ignore.
            findings.push({ code: "unsigned-ios", severity: "warning", section: "signing" });
        }
        if (targets.some(target => target.platform === "player") && !configured("player")) {
            // Installs fine; what it gives up is the Player's key pinning, which is the only thing
            // that tells a player an "update" came from someone else.
            findings.push({ code: "unsigned-player", severity: "warning", section: "signing" });
        }

        const slots = new Set(
            targets.map(target => signingPlatformForTarget(target.platform))
                .filter((slot): slot is SigningPlatform => slot !== null),
        );
        // Checked whenever one is configured, not only alongside a Linux target:
        // the GPG signatures cover every artifact, and resolveSigningForBuild
        // will go looking for this credential on the same terms.
        if (configured("linux")) {
            slots.add("linux");
        }
        for (const platform of slots) {
            const found = await this.preflightSigningCredential(vault, ids, platform);
            if (found.status === "none") {
                continue;
            }
            if (found.status === "missing") {
                findings.push({
                    code: "signing-credential-missing",
                    severity: "error",
                    section: "signing",
                    detail: { platform },
                });
                continue;
            }
            if (found.sealed) {
                // Reported, and not the end of it: everything below is about the
                // credential and the selection rather than about the password, and
                // an author whose keyring is unavailable still needs to hear that
                // their APK-only build cannot go to Play.
                findings.push({
                    code: "signing-secret-unavailable",
                    severity: "error",
                    section: "signing",
                    detail: { platform },
                });
            }
            findings.push(...await this.credentialPreflight({
                material: found.material,
                platform,
                hostPlatform,
                targets,
                iosBundleId,
            }));
        }
        return findings;
    }

    /**
     * The credential a platform will sign with, or which way it is not there.
     *
     * The command line is asked first and answers outright: a credential handed over that way
     * arrived as plain material, so neither of the vault-shaped failures can apply to it.
     */
    private async preflightSigningCredential(
        vault: SigningVault | null,
        ids: ProjectSigningIds,
        platform: SigningPlatform,
    ): Promise<
        | { status: "none" }
        | { status: "missing" }
        | { status: "ready"; material: ResolvedSigningMaterial; sealed: boolean }
    > {
        const supplied = this.commandLineSigning.get(platform);
        if (supplied) {
            return { status: "ready", material: supplied.material, sealed: false };
        }
        const id = ids[platform];
        if (!id) {
            return { status: "none" };
        }
        // The id is deliberately absent from every finding this feeds: it is an
        // opaque internal handle, and the author knows their credentials by the
        // label they gave them.
        const credential = vault ? await vault.get(id).catch(() => null) : null;
        // A credential of the wrong kind counts as "not here" rather than
        // earning its own code: the dialog only ever offers the kinds a platform
        // can use, so this is a hand-edited or stale config, and what the author
        // has to do about it is the same either way.
        if (!vault || !credential || SIGNING_CREDENTIAL_PLATFORM[credential.kind] !== platform) {
            return { status: "missing" };
        }
        const sealed = SIGNING_CREDENTIAL_SECRET_FIELDS[credential.kind].length > 0
            && !await vault.secretsAvailable(id).catch(() => false);
        // Caught rather than allowed to escape: a credentials.json missing a field it declares is a
        // credential nobody can use, and it used to take the whole check pass down with it.
        const material = await vault.resolveMaterial(id).catch(() => null);
        return material ? { status: "ready", material, sealed } : { status: "missing" };
    }

    /**
     * Everything preflight can say about a credential it has in hand, whichever side gave it to it.
     *
     * Above this, the vault and the command line differ in how a credential is found and in how it
     * can fail to be. From here down a credential is a credential, and one set of checks is what
     * keeps a build agent from being held to a different standard than the dialog.
     */
    private async credentialPreflight(input: {
        material: ResolvedSigningMaterial;
        platform: SigningPlatform;
        hostPlatform: GameBuildDesktopPlatform;
        targets: GameBuildTarget[];
        iosBundleId: string;
    }): Promise<BuildPreflightFinding[]> {
        const { material, platform, hostPlatform, targets, iosBundleId } = input;
        const findings: BuildPreflightFinding[] = [];
        if (!signingCredentialSupportedOnHost(material.kind, hostPlatform)) {
            findings.push({
                code: "signing-host-unsupported",
                severity: "error",
                section: "signing",
                detail: { platform, host: hostPlatform },
            });
        }
        if (signingReachesNetwork(material)) {
            findings.push({
                code: "signing-needs-network",
                severity: "warning",
                section: "signing",
                detail: { platform },
            });
        }
        if (material.kind === "linux-gpg"
            && !await findGpgBinary({ ...(material.gpgPath ? { configuredPath: material.gpgPath } : {}) })) {
            findings.push({
                code: "signing-tool-missing",
                severity: "error",
                section: "signing",
                detail: { platform, tool: "gpg" },
            });
        }
        if (material.kind === "macos-keychain" && hostPlatform === "macos") {
            findings.push(...await this.macIdentityPreflight(material.identity));
        }
        findings.push(...await this.signingExpiryPreflight(material, platform));
        if (platform === "android" && androidLacksPlayPackage(targets)) {
            // Signed, and still not publishable on Play - which is exactly the
            // assumption a release keystore invites. Read off the selected
            // formats (which `targets` carries) rather than off the platform
            // alone: turning the AAB format on is the fix, so a selection that
            // already has it must stop saying this.
            findings.push({ code: "signing-android-not-play", severity: "warning", section: "signing" });
        }
        if (platform === "ios" && targets.some(target => target.platform === "ios")) {
            findings.push(...await this.iosProfilePreflight(
                material.kind === "ios-apple" ? material.provisioningProfileFile : null,
                iosBundleId,
            ));
        }
        return findings;
    }

    /**
     * Whether the Apple credential's provisioning profile actually covers the
     * app this build produces.
     *
     * Worth checking here rather than only at signing time: the signing step is
     * the last thing a mobile build does, so a profile issued for a different
     * app id costs the author the entire build before saying so. The signer
     * still refuses on its own - this is the early warning, not the guard.
     *
     * A profile that cannot be read at all is left to the signer to report: it
     * has the file open anyway and its error names the actual parse failure,
     * which is more use than "something is wrong with your profile".
     */
    private async iosProfilePreflight(
        profilePath: string | null,
        bundleId: string,
    ): Promise<BuildPreflightFinding[]> {
        if (!profilePath) {
            return [];
        }
        let profile: ProvisioningProfile;
        try {
            profile = parseProvisioningProfile(await fs.readFile(profilePath));
        } catch {
            return [];
        }
        const coverage = profileCoversBundleId(profile, bundleId);
        if (coverage.matches) {
            return [];
        }
        return [{
            code: "signing-ios-profile-mismatch",
            severity: "error",
            section: "signing",
            detail: { bundleId, profileAppId: profile.applicationIdentifier },
        }];
    }

    /**
     * Whether the keychain identity a macOS credential names is on this machine,
     * and whether it is the kind that produces a distributable app.
     *
     * Only reachable on a macOS host - `security` exists nowhere else, and the
     * host check upstream has already reported that as its own finding, so this
     * would otherwise report "your certificate is missing" on a machine that
     * simply cannot look.
     */
    private async macIdentityPreflight(identity: string): Promise<BuildPreflightFinding[]> {
        const identities = await findMacSigningIdentities();
        if (!macIdentityPresent(identities, identity)) {
            // Ask the wider question before blaming the author for a missing
            // file: `-v` also hides a certificate that *is* installed but has
            // expired or whose chain is broken, and sending someone to look for
            // something they already have is the worse of the two wrong answers.
            const all = await findMacSigningIdentities({ validOnly: false });
            return [{
                code: macIdentityPresent(all, identity)
                    ? "signing-macos-identity-unusable"
                    : "signing-macos-identity-missing",
                severity: "error",
                section: "signing",
                detail: { identity },
            }];
        }
        // A warning rather than an error: the build genuinely succeeds and the
        // .app genuinely runs on the machine that made it. What it will not do is
        // pass Gatekeeper anywhere else, and an author testing locally may know
        // that and mean it.
        const matched = identities.filter(candidate => candidate.name === identity
            || candidate.sha1 === identity.trim().toUpperCase()
            || candidate.name.includes(identity.trim()));
        if (matched.length > 0 && !matched.some(candidate => candidate.developerId)) {
            return [{
                code: "signing-macos-not-developer-id",
                severity: "warning",
                section: "signing",
                detail: { identity: matched[0].name },
            }];
        }
        return [];
    }

    /** Where the vendored iOS signing tool lives on this machine. */
    private async resolveIosSigningToolPath(): Promise<string> {
        return iosSigningToolPathFrom(await resolveZsignTool(this.app));
    }

    /**
     * The expiry findings for one credential's certificate.
     *
     * Every certificate worth checking here lives inside a PKCS#12 or a JKS,
     * whose certificate bags are encrypted under the store password - which is
     * why this takes unsealed material rather than a credential. The passwords
     * are dropped when the call returns; what comes back is
     * `SigningInspectResult`, which by its type carries only certificate facts.
     *
     * A credential whose certificate this process cannot reach at all - one in
     * the Windows certificate store, or in Azure - has no container and is
     * skipped. Its expiry is the signing tool's business, not ours.
     */
    private async signingExpiryPreflight(
        material: ResolvedSigningMaterial,
        platform: SigningPlatform,
    ): Promise<BuildPreflightFinding[]> {
        const container = certificateContainer(material);
        if (!container) {
            return [];
        }
        const inspected = await inspectCertificateFile(container.file, container.secrets).catch(() => null);
        if (!inspected?.available) {
            return [];
        }
        const { certificate } = inspected;
        const code = signingExpiryCode(certificateExpiry(certificate));
        if (!code) {
            return [];
        }
        return [{
            code,
            severity: code === "signing-credential-expiring" ? "warning" : "error",
            section: "signing",
            detail: {
                platform,
                notBefore: isoDate(certificate.notBefore),
                notAfter: isoDate(certificate.notAfter),
                days: String(daysUntil(certificate.notAfter)),
            },
        }];
    }

    /**
     * The machine's credential vault, or null when this manager has no storage
     * to read it from (a test double). Machine-level, so one instance serves
     * every project this manager builds.
     */
    private signingVault(): SigningVault | null {
        if (this.signingVaultCache) {
            return this.signingVaultCache;
        }
        try {
            const root = this.app.storageManager.getNamespacePath(UserDataNamespace.Signing);
            this.signingVaultCache = new SigningVault({ root, sealer: electronSealer });
        } catch {
            return null;
        }
        return this.signingVaultCache;
    }

    /**
     * Unseal the credentials this build needs, one per platform the request
     * covers. **The only place a build holds a password**, and the reason every
     * failure below throws rather than degrades: an author who configured signing
     * and got an unsigned artifact anyway would not find out until their players
     * did.
     *
     * Nothing here reaches `emit` with a value read out of the vault. The console
     * gets the credential's label, which is the author's own words for it.
     */
    private async resolveSigningForBuild(
        session: BuildSession,
        projectConfig: ProjectConfigData | null,
        targets: GameBuildTarget[],
    ): Promise<ResolvedBuildSigning> {
        const ids = readProjectSigningIds(projectConfig);
        const needed = new Set(
            targets.map(target => signingPlatformForTarget(target.platform))
                .filter((slot): slot is SigningPlatform => slot !== null),
        );
        // The GPG slot is not tied to the target that shares its name: its
        // detached signatures go beside every artifact this build writes. So it
        // is resolved whenever the author configured one, whether or not a Linux
        // target is in the request - which is the only way it is reachable at
        // all from a Windows host, where a Linux target cannot be built.
        if (ids.linux || this.commandLineSigning.has("linux")) {
            needed.add("linux");
        }
        const slots = [...needed].filter(slot => this.commandLineSigning.has(slot) || ids[slot]);
        if (slots.length === 0) {
            return {};
        }
        const signing: ResolvedBuildSigning = {};
        for (const platform of slots) {
            // The command line wins over the project's selection. A project's id
            // names a credential in the vault of the machine its author works on,
            // which on a build agent is a handle to nothing; a job that carried
            // its own credential in meant to sign with it.
            const supplied = this.commandLineSigning.get(platform);
            if (supplied) {
                signing[platform] = supplied.material;
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `signing the ${platform} build with the credential given on the command line`
                        + ` (${supplied.kind})`,
                });
                continue;
            }
            // Looked up lazily: a run whose every slot came from the command line
            // has no business failing because this machine has no vault.
            const vault = this.signingVault();
            if (!vault) {
                throw new Error(
                    "This project is configured to sign its builds, but the credential vault is unavailable.",
                );
            }
            const id = ids[platform]!;
            const credential = await vault.get(id);
            if (!credential) {
                throw new Error(
                    `No signing credential for ${platform} on this machine. Import it in the build dialog's `
                    + "Signing section, or clear the selection to build unsigned.",
                );
            }
            if (SIGNING_CREDENTIAL_PLATFORM[credential.kind] !== platform) {
                throw new Error(
                    `The credential "${credential.label}" cannot sign a ${platform} build. Pick one for ${platform}.`,
                );
            }
            const material = await vault.resolveMaterial(id);
            if (!material || !signingSecretsResolved(material)) {
                throw new Error(
                    `The password for "${credential.label}" could not be read on this machine. It is sealed with the `
                    + "system keyring, so importing it again under this user account restores access.",
                );
            }
            signing[platform] = material;
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `signing the ${platform} build with "${credential.label}"`,
            });
        }
        return signing;
    }

    /**
     * Assemble the editable Android project job. The template is the official
     * Studio-Shell Android source staged by prepare-android-project-template.js
     * under resources/android-project; this pass only supplies the per-project
     * identity, icons, content and shell configuration.
     */
    private async buildAndroidProjectJob(
        session: BuildSession,
        input: {
            projectPath: string;
            projectConfig: ProjectConfigData | null;
            identity: { appId: string; productName: string; artifactBaseName: string; version: string };
            site: GameRuntimeArtifactCompileResult;
            outputName: string;
        },
    ): Promise<GameBuildWorkerAndroidProjectJob> {
        const { identity, site } = input;
        const applicationId = normalizeAndroidPackageName(identity.appId);
        if (applicationId !== identity.appId) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `the app id ${identity.appId} is not a valid Android package name; exporting as ${applicationId}`,
            });
        }
        const versionCode = deriveAndroidVersionCode(identity.version);
        if (versionCode === null) {
            throw new Error(
                `Version "${identity.version}" cannot be encoded as an Android version code. `
                + "Each of major, minor and patch must fit its budget (major ≤ 2099, minor and patch ≤ 999).",
            );
        }
        const orientation = readMobileOrientation(input.projectConfig);
        const hasFavicon = await fs.access(path.join(site.appDir, WEB_FAVICON_FILENAME)).then(() => true).catch(() => false);
        const hasAppleTouchIcon = await fs.access(path.join(site.appDir, WEB_APPLE_TOUCH_FILENAME)).then(() => true).catch(() => false);
        const icons = await this.resolveAndroidProjectIcons(session, {
            projectPath: input.projectPath,
            projectConfig: input.projectConfig,
        });
        return {
            templateDir: this.app.resolveResource("android-project"),
            sourceDir: site.appDir,
            outputName: input.outputName,
            applicationId,
            productName: identity.productName,
            versionName: identity.version,
            versionCode,
            orientation,
            backgroundColor: resolveGameRuntimeInitialBackgroundColor(site.pack),
            indexHtmlOverride: buildWebIndexHtml(site.pack, { hasFavicon, hasAppleTouchIcon, variant: "mobile" }),
            iconPngBySlot: icons,
        };
    }

    /** Scale the configured Android icon into the slots the source template references. */
    private async resolveAndroidProjectIcons(
        session: BuildSession,
        input: { projectPath: string; projectConfig: ProjectConfigData | null },
    ): Promise<Record<string, string>> {
        const icon = await checkIcon(input.projectPath, input.projectConfig, "android");
        let sourceIconPath = icon.status === "ok" ? icon.iconPath : null;
        if (!sourceIconPath) {
            sourceIconPath = this.app.getDefaultGameIconPath(false);
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: (icon.status === "missing"
                    ? "no android app icon configured; "
                    : "the android icon could not be read; ")
                    + (sourceIconPath ? "using the NarraLeaf icon" : "the Android project needs an icon"),
            });
        }
        if (!sourceIconPath) throw new Error("No Android app icon is available for the exported project");
        const slots = ANDROID_PROJECT_ICON_SLOTS.map(slot => ({ slot: slot.slot, width: slot.width, height: slot.width }));
        const outputDir = path.join(input.projectPath, ".nlstudio", "build", "android-project-icons");
        return writeScaledIcons(sourceIconPath, slots, outputDir);
    }

    /**
     * Assemble the mobile repack job: everything the worker cannot decide for
     * itself. The identity normalizations, the version code, the signing
     * identity and the scaled icons are all resolved here, so the worker only
     * moves bytes (and so a normalization that changes the author's app id can
     * be reported on the console, where they will see it).
     */
    private async buildMobileJob(
        session: BuildSession,
        input: {
            projectPath: string;
            projectConfig: ProjectConfigData | null;
            identity: { appId: string; productName: string; artifactBaseName: string; version: string };
            /**
             * The mobile targets as selected, formats and all - not just their
             * platforms: Android's two packages are formats of one target, so
             * which of them to write is part of the selection.
             */
            targets: GameBuildMobileTarget[];
            site: GameRuntimeArtifactCompileResult;
            /** Credentials this build already unsealed; the mobile slots may be empty. */
            signing: ResolvedBuildSigning;
        },
    ): Promise<GameBuildWorkerMobileJob> {
        const template = await loadMobileShellTemplateForApp(this.app);
        this.emit(session, {
            level: "info",
            source: "Build",
            message: `using the ${template.variant} shell template`,
        });
        const { identity, site } = input;
        const orientation = readMobileOrientation(input.projectConfig);
        // The key the payload container is sealed under. Fresh per build and kept nowhere, because
        // nothing later needs it: the shell reads it from shell-config.json, in the same package as
        // the payload it opens - which is also why the container is a format rather than a
        // protection. Independent of the project's protection switch: every mobile build is packed
        // this way, as every desktop build is packed into its own format.
        const contentKey = wrapPackKey(crypto.randomBytes(32));
        const shellConfig: MobileShellConfigV1 = {
            schemaVersion: template.manifest.shellConfigSchemaVersion,
            orientation,
            // Same pre-boot background the entry document paints, so the native
            // window and the document agree on the first frame.
            backgroundColor: resolveGameRuntimeInitialBackgroundColor(site.pack),
            // Plain in the bootstrap file, which is what the shell reads before it can decode.
            contentKey,
        };
        // The mobile shells serve the compiled web site, so its icon files are
        // already staged; the entry document just has to reference the ones
        // that exist.
        const hasFavicon = await fileExists(path.join(site.appDir, WEB_FAVICON_FILENAME));
        const hasAppleTouchIcon = await fileExists(path.join(site.appDir, WEB_APPLE_TOUCH_FILENAME));

        const job: GameBuildWorkerMobileJob = {
            sourceDir: site.appDir,
            contentKey,
            templateManifest: template.manifest,
            productName: identity.productName,
            appDirBaseName: iosAppDirectoryName(identity.artifactBaseName, identity.appId),
            orientation,
            indexHtmlOverride: buildWebIndexHtml(site.pack, { hasFavicon, hasAppleTouchIcon, variant: "mobile" }),
            shellConfigJson: JSON.stringify(shellConfig),
        };

        const androidTarget = input.targets.find(target => target.platform === "android");
        if (androidTarget) {
            const outputs = androidOutputNames(androidTarget.formats, identity.artifactBaseName, identity.version);
            // Mirrors the web target's own refusal: a platform selected with no
            // format it can actually emit would otherwise pack the whole payload
            // and write nothing.
            if (!outputs.apk && !outputs.aab) {
                throw new Error("The Android target has no usable format (expected apk or aab)");
            }
            const applicationId = normalizeAndroidPackageName(identity.appId);
            if (applicationId !== identity.appId) {
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: `the app id ${identity.appId} is not a valid Android package name; `
                        + `packaging as ${applicationId}`,
                });
            }
            const versionCode = deriveAndroidVersionCode(identity.version);
            if (versionCode === null) {
                throw new Error(
                    `Version "${identity.version}" cannot be encoded as an Android version code. `
                    + "Each of major, minor and patch must fit its budget (major ≤ 2099, minor and patch ≤ 999).",
                );
            }
            const releaseKeystore = input.signing.android ? toWorkerAndroidSigning(input.signing.android) : null;
            if (releaseKeystore) {
                // The one thing an author must know before they hand this build
                // to a player who already has the previous one: Android refuses
                // an update whose signer changed, with a message ("app not
                // installed") that says nothing about why.
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: "the Android build is signed with your release keystore instead of the local debug "
                        + "identity; a device that has a debug-signed build of this game must uninstall it first."
                        + (outputs.aab
                            ? " The same keystore signs the .aab, and Google Play registers it as this app's "
                                + "upload key."
                            : " The .apk is for sideloading and for stores that take APKs; turn on the AAB "
                                + "format to publish on Google Play."),
                });
            }
            job.android = {
                templateApkPath: template.androidTemplatePath,
                outputs,
                applicationId,
                versionName: identity.version,
                versionCode,
                signingIdentity: await resolveMobileSigningIdentity(this.app.getUserDataDir()),
                ...(releaseKeystore ? { signing: releaseKeystore } : {}),
                ...await this.resolveMobileIcons(session, {
                    projectPath: input.projectPath,
                    projectConfig: input.projectConfig,
                    platform: "android",
                    templatePath: template.androidTemplatePath,
                    slots: template.manifest.android.iconSlots,
                }),
            };
        }

        if (input.targets.some(target => target.platform === "ios")) {
            const bundleId = normalizeIosBundleId(identity.appId);
            if (bundleId !== identity.appId) {
                this.emit(session, {
                    level: "warning",
                    source: "Build",
                    message: `the app id ${identity.appId} is not a valid iOS bundle identifier; `
                        + `packaging as ${bundleId}`,
                });
            }
            const bundleVersion = deriveIosBundleVersion(identity.version);
            const appleIdentity = input.signing.ios
                ? toWorkerIosSigning(input.signing.ios, await this.resolveIosSigningToolPath())
                : null;
            job.ios = {
                templateAppZipPath: template.iosTemplatePath,
                outputName: mobileExportFileName("ios", "ipa", identity.artifactBaseName, identity.version),
                bundleId,
                shortVersionString: bundleVersion,
                bundleVersion,
                ...(appleIdentity ? { signing: appleIdentity } : {}),
                ...await this.resolveMobileIcons(session, {
                    projectPath: input.projectPath,
                    projectConfig: input.projectConfig,
                    platform: "ios",
                    templatePath: template.iosTemplatePath,
                    // The .app.zip prefixes every entry with the .app dir, while
                    // the manifest's slots are relative to it.
                    entryPrefix: `${template.manifest.ios.appDirName}/`,
                    slots: template.manifest.ios.iconSlots,
                }),
            };
        }
        return job;
    }

    /**
     * Scale the configured app icon into this template's icon slots. A missing
     * or corrupt icon is a warning, not a failure: the repack then leaves the
     * shell's placeholder icons in place, mirroring how a desktop build falls
     * back to the default Electron icon. A merely small one still ships, for
     * the reason given on resolveTargetIcon.
     */
    private async resolveMobileIcons(
        session: BuildSession,
        input: {
            projectPath: string;
            projectConfig: ProjectConfigData | null;
            platform: GameBuildMobilePlatform;
            templatePath: string;
            slots: string[];
            entryPrefix?: string;
        },
    ): Promise<{ iconPngBySlot?: Record<string, string> }> {
        // iOS must ship an icon with no alpha channel at all, so its fallback is
        // the pre-flattened NarraLeaf mark and its scaled slots get the channel
        // stripped after nativeImage re-adds it.
        const opaque = input.platform === "ios";
        const icon = await checkIcon(input.projectPath, input.projectConfig, input.platform);
        let sourceIconPath = icon.status === "ok" ? icon.iconPath : null;
        if (!sourceIconPath) {
            sourceIconPath = this.app.getDefaultGameIconPath(opaque);
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: (icon.status === "missing"
                    ? `no ${input.platform} app icon configured; `
                    : `the ${input.platform} icon could not be read; `)
                    + (sourceIconPath ? "using the NarraLeaf icon" : "using the shell's placeholder icon"),
            });
            if (!sourceIconPath) {
                return {};
            }
        }
        const slots = readIconSlotSizes(await fs.readFile(input.templatePath), input.slots, input.entryPrefix);
        const iconPngBySlot = await writeScaledIcons(
            sourceIconPath,
            slots,
            path.join(input.projectPath, ".nlstudio", "build", "mobile-icons", input.platform),
            { opaque },
        );
        return { iconPngBySlot };
    }

    /**
     * Where to fork the packaging worker from.
     *
     * Packaged, this is deliberately the `app.asar.unpacked` copy rather than
     * the archive path everything else in Studio uses: the worker disables
     * Electron's asar patch as its first statement (see enableNoAsar.ts), and a
     * process started from inside the archive can then resolve none of its own
     * dependencies. Forking it from the real path is what makes the ordinary
     * upward walk to `app.asar.unpacked/node_modules` work.
     *
     * The existence check is here because the alternative is silence: drop
     * `dist/main/buildWorker.js` from `asarUnpack` and packaging still succeeds,
     * Studio still starts, and only an author clicking Build ever finds out.
     */
    private resolveWorkerPath(): string {
        const packedPath = path.join(this.app.getDistDir(), "main", "buildWorker.js");
        const unpackedPath = asarUnpackedPath(packedPath);
        if (unpackedPath === null) {
            return packedPath;
        }
        if (!existsSync(unpackedPath)) {
            throw new Error(
                `Packaging worker is missing from the unpacked resources: ${unpackedPath}. `
                + "It must be listed in asarUnpack (electron-builder.yml).",
            );
        }
        return unpackedPath;
    }

    private async runWorker(session: BuildSession, config: GameBuildWorkerConfig): Promise<string[]> {
        // The build.electronMirror setting drives only the large Electron dist
        // download, which the worker makes itself (buildWorker/electronRelease.ts). The separate
        // NSIS/AppImage/7za toolchain download reads ELECTRON_BUILDER_BINARIES_MIRROR,
        // whose URL layout differs - so it is NOT synthesized from the same
        // string. It has a setting of its own, build.electronBuilderBinariesMirror,
        // which travels in the config and which the worker turns into that variable
        // around packaging (withBinariesMirrorEnv); with the setting empty, whatever
        // the host's environment says is inherited here and used as before.
        const downloadEnv = await envForDownloadWorker(process.env);
        return new Promise<string[]>((resolve, reject) => {
            if (session.cancelled) {
                reject(new Error("Build cancelled"));
                return;
            }
            // Inside the executor so a missing worker rejects the build like any
            // other failure, rather than throwing out of a non-async method.
            const workerPath = this.resolveWorkerPath();
            const worker = utilityProcess.fork(workerPath, [], {
                serviceName: "narraleaf-game-build",
                stdio: "pipe",
                // ELECTRON_BUILDER_CACHE is the only way to move the toolchain downloads:
                // winCodeSign, NSIS and AppImage are fetched inside app-builder.exe, which reads
                // that variable and nothing Studio can pass it. Left unset they land in
                // `%LOCALAPPDATA%/electron-builder/Cache` and the platform equivalents - several
                // hundred megabytes Studio downloaded, in a directory that names neither Studio nor
                // the project it was for. (A cross-platform target's Electron is not among them: the
                // worker fetches that through `@electron/get`, into that library's own cache.)
                //
                // `electronBuilderCacheRoot` returns the author's own value when they have
                // exported one, so this assignment cannot override a host that has deliberately
                // pointed every electron-builder on it somewhere shared.
                env: {
                    ...downloadEnv,
                    ELECTRON_BUILDER_CACHE: electronBuilderCacheRoot(this.app.getCacheRootDir()),
                    // A zip is compressed in pieces on zlib's thread pool (see parallelZip), which has
                    // four threads unless this says otherwise before the worker starts. An author who
                    // has set it themselves keeps their value.
                    UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE ?? String(packagingThreadPoolSize()),
                },
            });
            session.worker = worker;
            // Everything this build pulls off a network, on the status bar for as long as it takes.
            // Two sources feed it: the worker says so directly for the files it fetches itself, and
            // the watcher reads electron-builder's own log for the ones it starts without asking -
            // an Electron distribution, the installer tooling - which nothing in that process can
            // observe from the inside. See builderDownloadLog.ts.
            const downloads = new DownloadTaskBridge(this.app.getTaskScheduler(), session.id);
            const watcher = new BuilderDownloadWatcher(event => downloads.accept(event));
            // The packaging step's long silences are an archiver or an installer compiler writing
            // one big file, and the file growing is the only sign of it. See lastActivity.
            const stopWatchingOutput = watchOutputGrowth(config.outputDir, () => {
                session.lastActivityAt = Date.now();
            });
            let settled = false;
            const settle = (fn: () => void) => {
                if (settled) {
                    return;
                }
                settled = true;
                stopWatchingOutput();
                session.worker = null;
                // A killed worker sends no closing line for whatever it was in the middle of
                // fetching, so the end of the packaging step is what closes those - otherwise a
                // cancelled build would leave the strip claiming a download forever. A step count
                // it was in the middle of ends the same way.
                downloads.endAll();
                this.reportProgress(session, null);
                fn();
            };
            worker.stdout?.on("data", chunk => this.emitProcessOutput(session, "info", chunk, watcher));
            worker.stderr?.on("data", chunk => this.emitProcessOutput(session, "warning", chunk, watcher));
            worker.on("message", (message: GameBuildWorkerOutboundMessage) => {
                if (message.type === "log") {
                    this.emit(session, { level: message.level, source: "Build", message: message.message });
                    return;
                }
                if (message.type === "download") {
                    downloads.accept(message.event);
                    return;
                }
                if (message.type === "progress") {
                    this.reportProgress(session, message.progress);
                    return;
                }
                if (message.type === "done") {
                    worker.kill();
                    settle(() => resolve(message.artifacts));
                    return;
                }
                worker.kill();
                settle(() => reject(new Error(message.message)));
            });
            worker.on("exit", code => {
                settle(() => reject(new Error(
                    session.cancelled ? "Build cancelled" : `Packaging worker exited unexpectedly (code ${code})`,
                )));
            });
            worker.once("spawn", () => {
                worker.postMessage({ type: "start", config });
            });
        });
    }

    /**
     * The variant this build is.
     *
     * An id naming a variant the project does not have throws instead of falling back to release.
     * The author picked a variant by name; producing the release identity under that name is a build
     * that lies about what it is, and every check downstream would agree with it.
     *
     * The whole tag rather than just its overrides, because the variant decides three different
     * things: the overrides state the build's identity, the name is half of what the artifacts are
     * called (see {@link gameBuildArtifactBaseName}), and the name is also what the story documents
     * are folded against (`AppTag == "Demo"`). Handing back one of the three would leave the others
     * reading the tag again somewhere else, and a build whose identity, whose file names and whose
     * story disagreed about which variant it is is exactly the failure this is all about.
     */
    /**
     * The DLC this export is for, or null for an ordinary patch.
     *
     * Refuses an id the project does not have rather than falling back to "no DLC": the fallback
     * would produce a perfectly good patch under a DLC's name, holding none of its content.
     */
    private async resolveExportedDlc(
        projectPath: string,
        request: GamePatchExportRequest,
    ): Promise<ProjectDlc | null> {
        const requested = request.dlcId?.trim();
        if (!requested) {
            return null;
        }
        const dlc = findDlc(await readProjectDlcFromDir(projectPath), requested);
        if (!dlc) {
            throw new Error(`The project has no DLC "${requested}". Pick one in the DLC dialog.`);
        }
        return dlc;
    }

    private async resolveBuildVariant(
        session: BuildSession,
        projectPath: string,
        // Only the field it reads, so a patch export - which is not a build and
        // carries no targets - resolves its variant through this same one place.
        request: { appTagId?: string },
    ): Promise<ProjectAppTag> {
        const appTags = await readProjectAppTagsFromDir(projectPath);
        const requested = request.appTagId?.trim();
        if (requested && !hasAppTag(appTags, requested)) {
            throw new Error(`The project has no build variant "${requested}". Pick one in the build dialog.`);
        }
        const tag = resolveAppTag(appTags, requested);
        if (!isBuiltinAppTagId(tag.id)) {
            this.emit(session, { level: "info", source: "Build", message: `building the "${tag.name}" variant` });
        }
        return tag;
    }

    private resolveIdentity(
        session: BuildSession,
        projectConfig: ProjectConfigData | null,
        projectPath: string,
        variant: ProjectAppTag,
    ): {
        appId: string;
        productName: string;
        identifier?: string;
        artifactBaseName: string;
        version: string;
        copyright?: string;
    } {
        const overrides = variant.overrides;
        // What the project itself is called. Kept apart from the product name below, because the
        // artifacts are named from this and the edition, never from a variant's renamed application.
        const projectName = projectConfig?.name?.trim()
            || path.basename(projectPath)
            || "NarraLeaf Game";
        // The variant's value wherever it states one. Only these three: everything else about a
        // build - icons, signing, what the pack contains - is the project's and is shared by every
        // variant of it. `??` on all three: an override is absent or it is a value, and `||` would
        // have made an empty one mean "inherited" for one key and not for the others.
        const productName = overrides.displayName ?? projectName;
        const version = resolveDeclaredVersion(projectConfig, variant);
        if (version && !isValidProjectVersion(version)) {
            throw new Error(
                `Project version "${version}" is not a valid semantic version. Fix it in the project settings.`,
            );
        }
        if (!version) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "project has no version; building as 0.0.0",
            });
        }
        const identifier = overrides.identifier ?? readProjectIdentifier(projectConfig);
        const appId = deriveGameAppId(identifier, productName);
        if (!identifier) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `project has no identifier; using app id ${appId}`,
            });
        }
        const rawCopyright = projectConfig?.metadata?.copyright;
        const copyright = typeof rawCopyright === "string" && rawCopyright.trim()
            ? rawCopyright.trim()
            : undefined;
        return {
            appId,
            productName,
            ...(identifier ? { identifier } : {}),
            artifactBaseName: resolveArtifactBaseName(projectConfig, projectPath, variant),
            // Same fallback electron-builder applies via the app manifest, so
            // web artifact names line up with the desktop ones.
            version: version ?? "0.0.0",
            ...(copyright ? { copyright } : {}),
        };
    }

    private async selectRuntimePlugins(
        projectPath: string,
        projectConfig: ProjectConfigData | null,
    ): Promise<RuntimePluginPackSelection> {
        const installed = (await this.app.pluginManager.listPlugins()).map(plugin => ({
            id: plugin.pluginId,
            version: plugin.manifest.version,
            enabled: plugin.enabled,
        }));
        return selectProjectRuntimePlugins({
            dependencies: projectConfig?.dependencies,
            available: await this.app.pluginManager.listRuntimePluginPackSources(),
            installed,
        });
    }

    private encryptAssetsEnabled(projectConfig: ProjectConfigData | null): boolean {
        return (projectConfig?.app as { security?: { encryptAssets?: unknown } } | undefined)?.security?.encryptAssets === true;
    }

    private assetCompressionConfig(projectConfig: ProjectConfigData | null): AssetCompressionConfiguration {
        return readAssetCompressionConfiguration(projectConfig?.app);
    }

    /**
     * Stage the project's copyright notice, and answer with the path, or null when it has none.
     *
     * Written to a file rather than passed around as a string because both consumers want a file:
     * the web export copies it into the site root, and electron-builder's `extraFiles` takes a
     * source path. It lands under the project's own build scratch directory, which is already
     * where every other intermediate goes.
     *
     * A project with nothing to say ships no file at all. An empty `COPYRIGHT.txt` beside a game
     * is worse than none - it reads as a notice somebody forgot to fill in.
     */
    private async writeCopyrightNotice(
        projectPath: string,
        projectConfig: ProjectConfigData | null,
    ): Promise<string | null> {
        const raw = projectConfig?.metadata?.copyrightText;
        const text = typeof raw === "string" ? raw.trim() : "";
        if (!text) {
            return null;
        }
        const target = path.join(projectPath, ".nlstudio", "build", COPYRIGHT_NOTICE_FILENAME);
        await fs.mkdir(path.dirname(target), { recursive: true });
        // A trailing newline because this is a text file a player may open in anything, and the
        // one thing every reader of one expects is that the last line ends.
        await fs.writeFile(target, `${text}\n`, "utf-8");
        return target;
    }

    /**
     * Stage the third-party notice for each kind of package this build writes, and answer with
     * their paths: `desktop` for the Electron packages, `web` for the site the web export and both
     * mobile packages serve. They differ because the two carry different runtime files (see
     * thirdPartyNotices.ts). A kind the build does not write is null.
     *
     * Files for the reason the copyright notice is one, beside it in the build scratch directory.
     */
    private async writeThirdPartyNotices(
        projectPath: string,
        input: {
            runtimeDistDir: string;
            plugins: readonly GameRuntimePluginSource[];
            desktop: boolean;
            web: boolean;
        },
    ): Promise<{ desktop: string | null; web: string | null }> {
        const dir = path.join(projectPath, ".nlstudio", "build");
        const write = async (shell: "electron" | "web", fileName: string): Promise<string> => {
            const text = await gameThirdPartyNotices({
                runtimeDistDir: input.runtimeDistDir,
                shell,
                plugins: input.plugins,
                studioVersion: electronApp.getVersion(),
            });
            const target = path.join(dir, fileName);
            await fs.mkdir(dir, { recursive: true });
            await fs.writeFile(target, text, "utf-8");
            return target;
        };
        return {
            desktop: input.desktop ? await write("electron", THIRD_PARTY_NOTICES_FILENAME) : null,
            web: input.web ? await write("web", `web-${THIRD_PARTY_NOTICES_FILENAME}`) : null,
        };
    }

    /**
     * Re-encode what the project ships once, before anything is compiled, and
     * answer with the file each compile should copy in place of the author's.
     *
     * Ahead of the compiles rather than over their output, because a protected
     * desktop pack seals every asset as it copies it and leaves nothing to
     * rewrite afterwards. Doing it first is what makes protection change nothing
     * about what an author ships, and lets one pass serve the desktop pack, the
     * site the browser and both mobile shells are built from, and a patch made
     * later - all carrying identical bytes for an asset.
     *
     * Two passes behind one table. They fail independently and neither is fatal:
     * a host whose codec window will not open still compresses its audio, a host
     * with no FFmpeg still re-encodes its images, and a host missing both builds
     * exactly what it built before.
     */
    private async optimizeAssets(
        session: BuildSession,
        projectPath: string,
        projectConfig: ProjectConfigData | null,
        runtimePlugins: RuntimePluginPackSelection["selected"],
    ): Promise<Record<string, OptimizedAssetFile>> {
        const config = this.assetCompressionConfig(projectConfig);
        // Only a size cap needs to know how an image is drawn, and working it out assembles the story.
        const resizableImageIds = resolveImageCompression(config).maxDimension !== null
            ? await this.findResizableImages(session, projectPath, runtimePlugins)
            : undefined;
        const images = await this.optimizeImages(session, projectPath, config, resizableImageIds);
        const media = await this.compressMedia(session, projectPath, config);
        // Two passes, two counts, one after the other: each reads its own half of the library and
        // neither knows the other's length before it runs, so the readout fills twice rather than
        // once. Summing them would mean walking both libraries up front to produce a number that
        // is only the same number, later.
        //
        // Cleared here rather than by either pass, because what follows them is the compile.
        this.reportProgress(session, null);
        const compression: AssetCompressionReport = { images: images.track, media: media.track };
        // Recorded only when there is something to state. A project of PNGs an encoder cannot
        // improve on gets a report page with no compression section, rather than one stating four
        // zeroes and inviting an author to work out what went wrong.
        session.assetCompression = assetCompressionDidSomething(compression) ? compression : null;
        return { ...images.files, ...media.files };
    }

    /**
     * The images the size cap may shrink: every place they are used draws them at a size their
     * pixels do not decide (`findResizableImages`).
     *
     * Read from the story as the release edition assembles it with every DLC carried - the most any
     * package of this project draws - and the published data of the plugins it ships. Any edition
     * draws a subset of that, so an image resizable here is resizable in each of them.
     *
     * Never fatal, and never optimistic: a story that cannot be assembled here will refuse the
     * compile with its own words a moment later, and until then every image keeps its size.
     */
    private async findResizableImages(
        session: BuildSession,
        projectPath: string,
        runtimePlugins: RuntimePluginPackSelection["selected"],
    ): Promise<Set<string>> {
        // The author's scripts are bundled as part of assembling, and that output is nobody's here.
        const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "nls-image-uses-"));
        try {
            const bundle = await assembleDevModeBundleFromProjectPath({
                projectPath,
                bundleId: crypto.randomUUID(),
                revision: 1,
                scriptOutput: { directory: scratch, toUrl: filePath => path.basename(filePath) },
            });
            const pluginData = await Promise.all(runtimePlugins.map(plugin => readPublishedPluginData({
                projectPath,
                manifest: plugin.manifest,
            })));
            return findResizableImages({ bundle, extra: pluginData });
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "could not work out which images are drawn at a size their pixels do not decide, "
                    + "so the maximum image size shrinks none of them: "
                    + (error instanceof Error ? error.message : String(error)),
            });
            return new Set();
        } finally {
            await fs.rm(scratch, { recursive: true, force: true }).catch(() => undefined);
        }
    }

    /**
     * Sound and video, through the vendored FFmpeg.
     *
     * Never fatal. With both switches off it still runs, because taking the
     * studio's name out of a recording is not a decision an author makes - but it
     * then needs no encoder at all, so a host without one is never asked for one
     * and says nothing about a step it was never asked to take.
     */
    private async compressMedia(
        session: BuildSession,
        projectPath: string,
        config: AssetCompressionConfiguration,
    ): Promise<AssetPassOutcome> {
        try {
            const result = await compressProjectMedia({
                projectPath,
                cacheDir: path.join(this.app.getCacheRootDir(), CacheNamespace.CompressedMedia),
                config,
                app: this.app,
                log: (level, message) => this.emit(session, { level, source: "Build", message }),
                cancelled: () => session.cancelled,
                onProgress: (done, total) => this.reportProgress(session, { done, total, unit: "file" }),
            });
            if (result.stripped > 0) {
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `processing metadata for ${result.stripped} media file(s)...`,
                });
            }
            if (result.converted > 0) {
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `running media compression on ${result.converted} file(s)...`,
                });
            }
            return {
                files: result.media,
                track: {
                    stripped: result.stripped,
                    metadataBytes: result.metadataBytes,
                    compressed: result.converted,
                    beforeBytes: result.beforeBytes,
                    afterBytes: result.afterBytes,
                },
            };
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "could not compress the audio and video, so they ship as they are: "
                    + (error instanceof Error ? error.message : String(error)),
            });
            return { files: {}, track: NO_ASSET_COMPRESSION };
        }
    }

    /**
     * Images, through hidden Chromium windows - as many as the machine has cores
     * to encode in; see `optimizeProjectImages`.
     *
     * Never fatal. This is an improvement on a build that already works, so a
     * codec window that will not open - a headless host, a broken GPU sandbox -
     * costs the author some bytes and a warning, not their build.
     */
    private async optimizeImages(
        session: BuildSession,
        projectPath: string,
        config: AssetCompressionConfiguration,
        resizableImageIds: ReadonlySet<string> | undefined,
    ): Promise<AssetPassOutcome> {
        try {
            const result = await optimizeProjectImages({
                projectPath,
                cacheDir: path.join(this.app.getCacheRootDir(), CacheNamespace.OptimizedImages),
                config,
                openCodec: pages => openWebImageCodec(path.join(this.app.getUserDataDir(), "build-codec"), { pages }),
                ...(resizableImageIds ? { resizableImageIds } : {}),
                log: (level, message) => this.emit(session, { level, source: "Build", message }),
                cancelled: () => session.cancelled,
                onProgress: (done, total) => this.reportProgress(session, { done, total, unit: "file" }),
            });
            if (result.stripped > 0) {
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `processing metadata for ${result.stripped} image(s)...`,
                });
            }
            if (result.converted > 0) {
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `running image compression on ${result.converted} image(s)...`,
                });
            }
            if (result.keptAtSize > 0) {
                const more = result.keptAtSize - result.keptAtSizeNames.length;
                this.emit(session, {
                    level: "info",
                    source: "Build",
                    message: `${result.keptAtSize} image(s) over the maximum image size keep their size, `
                        + "because they are drawn at their own pixels, as character sprites are: "
                        + result.keptAtSizeNames.map(name => `"${name}"`).join(", ")
                        + (more > 0 ? ` and ${more} more` : ""),
                });
            }
            return {
                files: result.images,
                track: {
                    stripped: result.stripped,
                    metadataBytes: result.metadataBytes,
                    compressed: result.converted,
                    beforeBytes: result.beforeBytes,
                    afterBytes: result.afterBytes,
                    ...(result.keptAtSize > 0 ? { keptAtSize: result.keptAtSize } : {}),
                },
            };
        } catch (error) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "could not compress the images, so they ship as they are: "
                    + (error instanceof Error ? error.message : String(error)),
            });
            return { files: {}, track: NO_ASSET_COMPRESSION };
        }
    }

    /**
     * Report the shipped-content audit, and stop the build if the package cannot answer for itself.
     *
     * This is the only check in the build that reads what was *produced* rather than what was
     * authored. An edition that removes content decides what to keep by reading the ids written in
     * the bytes it ships; the audit then runs the story compiler over those same bytes and asks the
     * package for every asset that compiler wants. The two are deliberately different methods of
     * arriving at the same set, because a check that repeated the packer's own reasoning would agree
     * with it whatever it did.
     *
     * A failure here is never the author's mistake to fix in the story - it is a package that would
     * play until the moment the missing thing was needed - so it stops the build rather than warning.
     */
    /**
     * Whether this build ships as a debuggable artifact, said out loud in the build console.
     *
     * The console is the one place an artifact's origin is still visible after the fact, and the
     * difference this makes to the output - no asar integrity, a runtime that will attach - is not
     * one anybody can see by looking at the file.
     */
    private reportDebuggableBuild(session: BuildSession, sealed: boolean): boolean {
        if (!this.app.hasExperimentalCondition("debuggable-build")) {
            return false;
        }
        if (sealed) {
            // Half the condition, and the half that is kept is the useful one. A protected game
            // refuses a debugging switch (see `honoursDebuggableMarker`), so the packaged artifact
            // is no more inspectable than a production one - which is also why it keeps asar
            // integrity here rather than giving up the fuse for a capability it will not have.
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: "experimental condition debuggable-build: this project protects its assets, "
                    + "so the packaged game still refuses a debugging switch and keeps asar "
                    + "integrity. Run the built app directory directly to attach to it. Do not "
                    + "distribute it.",
            });
            return true;
        }
        this.emit(session, {
            level: "warning",
            source: "Build",
            message: "experimental condition debuggable-build: this artifact ships without asar "
                + "integrity validation and starts under a remote-debugging switch. Do not distribute it.",
        });
        return true;
    }

    /**
     * Say what this build left out of the asset library, and hold the list for the finished build.
     *
     * Two lines at most, because the console is not where four hundred asset names belong: the
     * count and what leaving them out saved. The list itself travels on the snapshot, where a
     * report an author opens can show it.
     *
     * The plugin line is the one blind spot in this whole mechanism said out loud. An asset ships
     * because its id occurs in the bytes that ship; a plugin that builds an id while the game runs
     * writes that id nowhere, so nothing here can see the reference. It is a warning rather than a
     * refusal because the plugins that declare this capability are mostly reading assets the story
     * already names, and refusing would mean no project with one could ever be built.
     */
    private reportShippedAssets(
        session: BuildSession,
        report: ShippedAssetReport | null,
        plugins: readonly GameRuntimePluginSource[],
    ): void {
        if (!report) {
            return;
        }
        session.assetReport = report;
        if (report.excluded.length === 0 && report.excludedCharacters.length === 0) {
            return;
        }
        this.emit(session, {
            level: "info",
            source: "Build",
            message: `${report.excluded.length} asset(s) are not referenced by this build and were `
                + `left out, saving ${formatBytes(report.excludedBytes)}`,
        });
        if (report.excludedCharacters.length > 0) {
            this.emit(session, {
                level: "info",
                source: "Build",
                message: `${report.excludedCharacters.length} character(s) are not referenced by this `
                    + `build and were left out: ${report.excludedCharacters.map(entry => entry.name).join(", ")}`,
            });
        }
        const assetPlugins = plugins
            .filter(plugin => plugin.manifest.contributes.runtimeCapabilities?.includes("assets"))
            .map(plugin => plugin.manifest.name ?? plugin.manifest.id);
        if (assetPlugins.length > 0) {
            this.emit(session, {
                level: "warning",
                source: "Build",
                message: `${assetPlugins.join(", ")} can request assets while the game runs; an asset `
                    + "only that plugin names is not in the package. Name it somewhere the build can "
                    + "read to keep it.",
            });
        }
    }

    private reportShippedContentAudit(
        session: BuildSession,
        report: ShippedContentAuditReport | null,
        /** Which package was read, where a build writes more than one. */
        subject = "package",
    ): void {
        if (!report) {
            return;
        }
        for (const failure of report.failures) {
            this.emit(session, {
                level: "error",
                source: "Build",
                message: failure.reason === "missing"
                    ? `${failure.origin} needs an asset this build did not package (${failure.assetId})`
                    : `${failure.origin} needs an asset whose bytes are not in the package (${failure.assetId})`,
            });
        }
        for (const storyError of report.storyErrors) {
            this.emit(session, {
                level: "error",
                source: "Build",
                message: `the packaged story ${storyError.story} could not be read back: ${storyError.message}`,
            });
        }
        const problems = report.failures.length + report.storyErrors.length;
        if (problems > 0) {
            throw new Error(
                `Build stopped: the packaged game is missing ${problems} thing(s) it asks for. See the console.`,
            );
        }
        this.emit(session, {
            level: "info",
            source: "Build",
            message: `content check passed (${report.checkedAssetCount} asset(s) resolved in the ${subject})`,
        });
    }

    /**
     * Write down what this run came to, and only then publish the finished snapshot.
     *
     * That order is the whole point: a window watching the status sees `done` and opens the report,
     * so the record has to be on disk before the status says so. Publishing first would leave a
     * window in which the finished run reads as "there is no report".
     */
    private async finishSession(session: BuildSession, snapshot: GameBuildStateSnapshot): Promise<void> {
        const stamped = this.stampRun(session, snapshot);
        if (stamped.status === "done") {
            await this.discardCodecScratch(session);
        }
        await this.recordRun(session, stamped);
        session.snapshot = stamped;
    }

    /**
     * Write a run down twice: the report beside the project, and what it produced in this
     * process's own keeping.
     *
     * The second is what "show the output folder" and "upload this build" go by - see
     * `trustedBuildOutput.ts` for why the first cannot be. Every terminal snapshot comes through
     * here, so a run that failed replaces the output of the one before it with nothing, which is
     * what the report beside the project says as well.
     */
    private async recordRun(session: BuildSession, snapshot: GameBuildStateSnapshot): Promise<void> {
        const remembered = this.lastOutputs.remember(session.projectPath, {
            outputDir: snapshot.outputDir?.trim() || null,
            artifacts: snapshot.artifacts ?? [],
        });
        await writeLastGameBuildRun(session.projectPath, this.runRecord(session, snapshot));
        await remembered;
    }

    /** Remember where one of this run's compiles produced its codec images; see `codecScratch`. */
    private noteCodecScratch(session: BuildSession, artifact: GameRuntimeArtifactCompileResult): void {
        if (!session.codecScratch.includes(artifact.codecImageDir)) {
            session.codecScratch.push(artifact.codecImageDir);
        }
    }

    /**
     * Remove the codec images a successful run produced.
     *
     * Best effort and silent on the build console: the run has already succeeded, and a file that
     * will not go is not a fact about the game. It is written to the application log instead, and
     * the next successful run under the same root removes it.
     *
     * Entry by entry rather than in one recursive call, because one entry can be refused while the
     * rest can go: the codec a patch is sealed with is compiled in this process and stays loaded in
     * it, and on Windows a loaded image cannot be deleted until the process exits. One recursive
     * removal stops at the first refusal and leaves the entries after it behind as well.
     */
    private async discardCodecScratch(session: BuildSession): Promise<void> {
        for (const dir of session.codecScratch) {
            let entries: string[];
            try {
                entries = await fs.readdir(dir);
            } catch {
                // Nothing there: a compile that needed no images, or a directory already gone.
                continue;
            }
            const refused: string[] = [];
            for (const entry of entries) {
                try {
                    await fs.rm(path.join(dir, entry), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
                } catch {
                    refused.push(entry);
                }
            }
            if (refused.length > 0) {
                this.app.logger.warn(`[Build] left in ${dir} until nothing holds it: ${refused.join(", ")}`);
                continue;
            }
            await fs.rmdir(dir).catch(() => undefined);
        }
        session.codecScratch = [];
    }

    /**
     * Say what this run can be traced back to, off the pack it just produced.
     *
     * Read from the pack rather than from the values that went into it, so that what the console
     * says and what the artifact carries cannot differ. `null` is a run that compiled nothing, which
     * has no artifact to describe.
     */
    private reportBuildProvenance(session: BuildSession, pack: GameRuntimePackV1 | null): void {
        if (!pack) {
            return;
        }
        this.emit(session, { level: "info", source: "Build", message: describeBuildProvenance(pack) });
    }

    /**
     * Carry onto a snapshot what the run learned about itself: its variant and its checkpoint.
     *
     * Done here rather than at each of the places that assemble a terminal snapshot: each is settled
     * once per run and recorded on the session, and every terminal snapshot goes through this or
     * {@link failSession}. A run that never got as far as either says nothing, which is the truthful
     * answer for a build that failed on its first gate.
     */
    private stampRun(session: BuildSession, snapshot: GameBuildStateSnapshot): GameBuildStateSnapshot {
        return {
            ...snapshot,
            ...(session.appTagName ? { variant: session.appTagName } : {}),
            ...(session.recordedRevision ? { recordedRevision: session.recordedRevision } : {}),
        };
    }

    private runRecord(session: BuildSession, snapshot: GameBuildStateSnapshot): LastGameBuildRun {
        return {
            kind: session.kind,
            ...(session.appTagId ? { appTagId: session.appTagId } : {}),
            appTagName: session.appTagName,
            cancelled: session.cancelled,
            state: snapshot,
        };
    }

    /**
     * Publish how far through a countable step this run is, onto the snapshot the window polls.
     *
     * Every producer goes through here - the asset passes on this process, and both workers over
     * their protocols - so there is one place that decides what a build's readout says, and one
     * place to look when it says something wrong. `null` is the ordinary state: it means the build
     * is somewhere that has no denominator, which is most of a build, and it must be published
     * rather than left behind by whatever counted last.
     */
    private reportProgress(session: BuildSession, progress: StudioTaskProgress | null): void {
        session.snapshot = { ...session.snapshot, progress };
        session.lastActivityAt = Date.now();
    }

    /** The variant this run resolved to, kept for the record it will leave behind. */
    private noteRunVariant(session: BuildSession, variant: ProjectAppTag): void {
        session.appTagName = variant.name;
        if (!isBuiltinAppTagId(variant.id)) {
            session.appTagId = variant.id;
        }
    }

    private ensureNotCancelled(session: BuildSession): void {
        if (session.cancelled) {
            throw new Error("Build cancelled");
        }
    }

    private failSession(session: BuildSession, message: string): void {
        if (session.snapshot.status === "done") {
            return;
        }
        session.snapshot = this.stampRun(session, {
            status: "error",
            // A run that stopped counts nothing. A fraction left over from the step it stopped in
            // would go on describing a pass that ended when the build did.
            progress: null,
            startedAt: session.snapshot.startedAt,
            finishedAt: Date.now(),
            platforms: session.snapshot.platforms,
            error: message,
        });
        if (!session.cancelled) {
            this.app.logger.error("[Build] failed", message);
            this.emit(session, { level: "error", source: "Build", message: `build failed: ${message}` });
            for (const hint of downloadFailureHints(message, getMainTranslator(this.app))) {
                this.emit(session, { level: "warning", source: "Build", message: hint });
            }
        }
        // Not awaited, unlike the finished path: this is reached from synchronous callers - the
        // cancel handler answers with the snapshot it just set - and a failed run is not one anybody
        // is about to open a report for in the same instant.
        void this.recordRun(session, session.snapshot);
    }

    /**
     * One chunk of a worker's standard output: printed to the build console, and - when a watcher is
     * given - read for the downloads electron-builder starts on its own account.
     *
     * The raw chunk goes to the watcher rather than the formatted message, because the formatting
     * trims the blank lines that mark where one line ends and the next begins.
     */
    private emitProcessOutput(
        session: BuildSession,
        level: DevModeConsoleLogPayload["level"],
        chunk: Buffer,
        watcher?: BuilderDownloadWatcher,
    ): void {
        watcher?.read(chunk.toString("utf-8"));
        const message = formatPreviewProcessOutput(chunk);
        if (!message) {
            return;
        }
        this.emit(session, { level, source: "Build", message });
    }

    private emit(session: BuildSession, payload: DevModeConsoleLogPayload): void {
        session.lastActivityAt = Date.now();
        emitWorkspaceConsoleLog(this.app, session.projectPath, payload);
    }

    private readRuntimeVersion(): string {
        try {
            return this.app.getAppInfo().version;
        } catch {
            return "0.0.0";
        }
    }

    /**
     * Optional Electron download mirror for cross builds; "" / unset leaves it to the environment's
     * mirror, and without one to the official source. Refused unless it is https: see
     * `planElectronRelease`.
     */
    private readElectronMirror(): string | undefined {
        return this.readStringSetting("build.electronMirror");
    }

    /**
     * A configured, non-empty string setting, or undefined.
     *
     * `--build-setting` is read first and wins outright, including when it gives an empty value:
     * that is how a command line says "the official source" about a mirror the profile has set, and
     * falling through to the profile would leave no way to say it.
     *
     * Guarded because a build must not fail over a store read: an unreadable setting means the
     * official source, which is the same thing an unconfigured one means.
     */
    private readStringSetting(key: string): string | undefined {
        const given = this.commandLineSettings[key];
        if (given !== undefined) {
            return given.trim() ? given.trim() : undefined;
        }
        try {
            const value = this.app.getGlobalState().get(key);
            return typeof value === "string" && value.trim() ? value.trim() : undefined;
        } catch {
            return undefined;
        }
    }

    private projectKey(projectPath: string): string {
        return path.resolve(projectPath);
    }
}

/**
 * The date half of an ISO timestamp, for a message about a certificate's
 * validity window. The time of day is noise there, and a raw ISO string with a
 * `T` and a `Z` in it reads like a machine talking.
 */
function isoDate(timestamp: string): string {
    return timestamp.slice(0, 10);
}

async function fileExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath);
        return true;
    } catch {
        return false;
    }
}

function isActiveStatus(status: GameBuildStateSnapshot["status"]): boolean {
    return status === "preparing" || status === "compiling" || status === "packaging";
}

/**
 * What the repack writes for the Android target, keyed by format. A selection
 * rather than two jobs: both packages come out of one pass over one payload,
 * signed with one credential, so the expensive half of the build is shared.
 *
 * A format Android does not offer is ignored here exactly as the artifact
 * preview ignores it, which is what leaves "neither" possible - the caller
 * refuses that case rather than guessing which package was meant.
 */
export function androidOutputNames(
    formats: GameBuildFormat[],
    artifactBaseName: string,
    version: string,
): { apk?: string; aab?: string } {
    return {
        ...(formats.includes("apk")
            ? { apk: mobileExportFileName("android", "apk", artifactBaseName, version) }
            : {}),
        ...(formats.includes("aab")
            ? { aab: mobileExportFileName("android", "aab", artifactBaseName, version) }
            : {}),
    };
}

/**
 * Whether a selection earns the "this cannot go to Google Play" warning: an
 * Android target producing an APK and no AAB.
 *
 * Conditional rather than standing, because the store is now reachable from
 * here. Selecting both says nothing - the author already has the upload
 * package - and an AAB alone says nothing either, since the APK is what the
 * warning is about. Only the apk-only selection has something left to say, and
 * what it says is actionable: turn the other format on.
 */
export function androidLacksPlayPackage(targets: GameBuildTarget[]): boolean {
    const android = targets.find(target => target.platform === "android");
    if (!android) {
        return false;
    }
    return android.formats.includes("apk") && !android.formats.includes("aab");
}

/**
 * Only payload that must exist as a real file on disk leaves the asar. The
 * sealed pair does: the codec addon is dlopen'ed by the OS loader, and it then
 * reads the bundle through its own native file I/O - neither goes through
 * Electron's asar-aware fs. bindings.js (the addon's loader sidecar) and icons
 * (consumed by native image/shell APIs) stay loose for the same reason.
 * Unencrypted assets have no such constraint: the runtime reads them with
 * readFile/stat/ranged createReadStream, which Electron serves from inside
 * app.asar transparently - so they ship in the archive instead of as a loose
 * per-file tree on disk.
 *
 * Plugin sidecars are unconditional: an executable image and the shared
 * libraries beside it are opened by the OS loader, which knows nothing of asar,
 * so a sidecar packed into the archive could never be spawned. The pattern is
 * listed even for projects with no sidecar - electron-builder ignores a glob
 * that matches nothing, and a conditional here would be one more thing to keep
 * in step with the compiler.
 */
function buildAsarUnpackPatterns(sealed: boolean): string[] {
    // koffi's addon has to be a real file on disk to be loaded, so it cannot stay inside the
    // archive - the same reason bindings.js is here. It ships as a plain `koffi/` directory rather
    // than under `node_modules`, which electron-builder reserves for the dependency tree it builds
    // itself and drops everything else from.
    const patterns = ["bindings.js", "icons/**", "sidecars/**", "koffi/**"];
    if (sealed) {
        patterns.push(ASSET_ARCHIVE_FILENAME, ARCHIVE_READER_FILENAME);
    }
    /*
     * And the staging area, which holds nothing but machine code the OS loader
     * opens - that is what it is for. It needs saying separately because these
     * patterns are matched against the path a file is read FROM, while the
     * spellings above describe where a file is written TO, and a staged file is
     * read from one place and written to the other.
     */
    patterns.push(perTargetUnpackPattern());
    return patterns;
}

/**
 * The desktop platforms this project builds for, from the selection the build
 * dialog stored.
 *
 * A patch has no targets of its own, but the payload it carries includes each
 * plugin's platform-scoped configuration, which resolves against the set of
 * platforms one artifact serves. Reading the project's own last answer keeps a
 * patch's descriptor saying what the build's said; with no stored selection the
 * set is empty, which is the same as any caller that passes none.
 */
function patchPlatforms(projectConfig: ProjectConfigData | null): GameBuildPlatform[] {
    const stored = (projectConfig?.app as { build?: { platforms?: unknown } } | undefined)?.build?.platforms;
    if (!Array.isArray(stored)) {
        return [];
    }
    const platforms = stored.filter((platform): platform is GameBuildPlatform =>
        typeof platform === "string" && isDesktopBuildPlatform(platform as GameBuildDesktopPlatform));
    return [...new Set(platforms)];
}

/** How many places a save-damage line names before it starts counting instead. */
const SAVE_ANCHOR_PLACES_SHOWN = 4;

/** What the comparison answers. Declared here because its own module is in the other alias map. */
type SaveAnchorDiff = {
    refusesToLoad: { anchor: string; where: string }[];
    loadsWithHazard: { anchor: string; where: string }[];
    unread: { story: string; message: string; build: "previous" | "new" }[];
};

/**
 * Reach the save-anchor comparison, which lives in the audit bundle beside this one.
 *
 * Loaded through a computed path for the same reason the compile worker loads that bundle that way:
 * it is built with the renderer's aliases, and a static import would pull it into this bundle where
 * `@/` means the main tree instead. A missing bundle is a Studio defect and throws - the caller
 * turns that into a warning, because a patch is still a patch when this check cannot run.
 */
function loadSaveAnchorComparer(): (before: GameRuntimePackV1, after: GameRuntimePackV1) => Promise<SaveAnchorDiff> {
    const modulePath = path.join(__dirname, "contentAudit.js");
    const audit = require(modulePath) as {
        compareSaveAnchors(before: GameRuntimePackV1, after: GameRuntimePackV1): Promise<SaveAnchorDiff>;
    };
    return audit.compareSaveAnchors;
}
