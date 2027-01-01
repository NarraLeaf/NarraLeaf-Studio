import type { DownloadProgressEvent } from "@shared/types/downloadProgress";
import type { DownloadRewriteRule } from "@shared/types/downloadSource";
import type { StudioTaskProgress } from "@shared/types/studioTask";
import type {
    GameBuildArch,
    GameBuildDesktopPlatform,
    GameBuildFormat,
} from "@shared/types/gameBuild";
import type { MobileShellManifest, MobileShellOrientation } from "./mobile/mobileShellManifest";
import type { SigningIdentity } from "./mobile/signingIdentity";
import type { PlayerGameManifest } from "@shared/player/playerPackage";

/**
 * Message protocol between GameBuildManager (main process) and the packaging
 * worker (utility process). The worker only ever sees plain JSON: every path
 * and option is resolved by the manager before the fork.
 */

/**
 * Signing material, already resolved.
 *
 * The vault (`managers/security/signingVault.ts`) is the only thing that can
 * unseal a password, and it runs in the main process; by the time anything here
 * exists, the manager has looked up the credential, unsealed its secrets and
 * turned every vault-relative name into an absolute path. The worker just uses
 * what it is handed - it never learns a credential id, never reads
 * credentials.json, and never decides whether to sign.
 *
 * These carry plain passwords, so nothing that receives one may log it. The
 * worker's log channel goes straight to the author's console.
 *
 * The blocks sit where their consumer reads them, which is four places:
 * `GameBuildWorkerTarget.signing` (Windows, inside electron-builder),
 * `GameBuildWorkerConfig.gpg` (detached signatures over every finished
 * artifact), and `mobile.android.signing` / `mobile.ios.signing` (inside the
 * repack, after the package is assembled).
 */

/** What both signtool-driven Windows paths share. */
type WindowsSigntoolCommon = {
    /**
     * RFC 3161 timestamp authority. A timestamp is what keeps a signature valid
     * after the certificate expires - and it is a network call, which preflight
     * warns about. Unset leaves electron-builder's own default.
     */
    rfc3161TimeStampServer?: string;
    /**
     * Absolute path of the signtool.exe to use, exported as SIGNTOOL_PATH.
     * Unset lets electron-builder download its own Windows Kits bundle, which
     * needs a network. Resolved by the manager (a host probe, not a decision
     * the worker can make); the discovery itself lands with the Windows batch.
     */
    signtoolPath?: string;
};

/**
 * Windows Authenticode. The three sources are mutually exclusive by
 * construction: electron-builder refuses to combine `win.signtoolOptions` with
 * `win.azureSignOptions` (it silently prefers Azure), so a union rather than one
 * flat record with optional halves.
 */
export type GameBuildWorkerWindowsSigning =
    | (WindowsSigntoolCommon & {
        /** A PFX file and its password -> `win.signtoolOptions.certificateFile`/`certificatePassword`. */
        source: "pfx";
        certificateFile: string;
        certificatePassword: string;
    })
    | (WindowsSigntoolCommon & {
        /**
         * A certificate already in the Windows certificate store, typically on a
         * hardware token or HSM -> `win.signtoolOptions.certificateSubjectName`
         * or `certificateSha1`. At least one of the two is set; signing this way
         * only works from Windows.
         */
        source: "certificate-store";
        certificateSubjectName?: string;
        certificateSha1?: string;
    })
    | {
        /**
         * Azure Trusted Signing -> `win.azureSignOptions`. The Entra credentials
         * are NOT here: the Azure tooling reads them from the host environment
         * itself, and Studio deliberately does not hold them.
         */
        source: "azure";
        endpoint: string;
        codeSigningAccountName: string;
        certificateProfileName: string;
        publisherName: string;
    };

/**
 * App Store Connect API credentials for notarization, when the macOS credential
 * carries them. Present or absent as a whole - the vault refuses a partial set.
 *
 * These reach @electron/notarize only as environment variables, because that is
 * the only interface it has: `MacTargetHelper.getNotarizeOptions` reads
 * `APPLE_API_KEY`/`APPLE_API_KEY_ID`/`APPLE_API_ISSUER` off `process.env` and
 * takes nothing from the configuration. See `withNotarizationEnv`.
 */
export type GameBuildWorkerNotarization = {
    /** Absolute path of the vault's copy of the .p8 private key. */
    keyFile: string;
    keyId: string;
    issuerId: string;
};

/**
 * macOS code signing, mapped onto electron-builder's `mac` options.
 *
 * Two sources, and they are exclusive for the same reason the Windows ones are:
 * `mac.identity` names a certificate to look up, while `cscLink` supplies one to
 * import into a throwaway keychain. Setting both means the lookup runs against a
 * keychain that the import may or may not have populated yet, so the union makes
 * choosing exactly one the only thing that can be expressed.
 *
 * Notarization hangs off either source, since it is about the finished .app and
 * not about where the key came from.
 */
export type GameBuildWorkerMacSigning =
    | {
        /** A certificate in the host's keychain -> `mac.identity`. macOS hosts only. */
        source: "keychain";
        identity: string;
        notarization?: GameBuildWorkerNotarization;
    }
    | {
        /** A .p12 to import -> `mac.cscLink` + `mac.cscKeyPassword`. */
        source: "p12";
        certificateFile: string;
        certificatePassword: string;
        notarization?: GameBuildWorkerNotarization;
    };

/**
 * The GPG identity for detached signatures over the finished artifacts. Only a
 * key id: the private key stays in the host's gpg-agent and Studio never sees
 * it, which is why this block has no password.
 */
export type GameBuildWorkerGpgSigning = {
    /** `gpg --local-user <keyId>`. */
    keyId: string;
    /** Absolute gpg binary; unset means the one on PATH. */
    gpgPath?: string;
};

/**
 * An Android release keystore. Unlike the other platforms the container is
 * handed over unopened - reading PKCS#12/JKS lives in the worker beside the APK
 * signer that consumes the key - so both passwords travel with it.
 */
export type GameBuildWorkerAndroidSigning = {
    /** Absolute path of the vault's copy (.p12 / .jks / .keystore). */
    keystoreFile: string;
    /** Which entry in the keystore to sign with. */
    alias: string;
    storePassword: string;
    keyPassword: string;
};

/**
 * An Apple signing identity. The .p12 must carry its issuing chain, not just
 * the leaf certificate: a signer given only the leaf cannot build the chain the
 * signature needs and fails outright.
 */
export type GameBuildWorkerIosSigning = {
    /** Absolute path of the vault's copy of the .p12. */
    p12File: string;
    p12Password: string;
    /** Absolute path of the vault's copy of the .mobileprovision to embed. */
    provisioningProfileFile: string;
    /**
     * Absolute path of the vendored signing tool, resolved by the manager like
     * every other path here.
     *
     * Worth stating why it is not worked out in the worker: the tool lives
     * beside the app under `resources/`, and where that is differs between a dev
     * checkout and a packaged install. A worker-side derivation would be a
     * second copy of knowledge the manager already has, and its packaged branch
     * is precisely the one that cannot be exercised outside a real installer -
     * so a change to the packaging layout would break signed iOS builds in a
     * release and nowhere before it.
     */
    toolPath: string;
};

export type GameBuildWorkerFuses = {
    runAsNode: boolean;
    enableCookieEncryption: boolean;
    enableNodeOptionsEnvironmentVariable: boolean;
    enableNodeCliInspectArguments: boolean;
    enableEmbeddedAsarIntegrityValidation: boolean;
    onlyLoadAppFromAsar: boolean;
    grantFileProtocolExtraPrivileges: boolean;
    resetAdHocDarwinSignature: boolean;
};

export type GameBuildWorkerTarget = {
    platform: GameBuildDesktopPlatform;
    formats: GameBuildFormat[];
    /** The single arch to package for; see GameBuildTarget.arch for why one. */
    arch: GameBuildArch;
    /**
     * `<platform>-<arch>`, the name this target's machine code was staged under.
     *
     * Computed by the manager rather than spelled again here, because it has to
     * match the name the compile used exactly and two independent spellings of
     * one key is how the koffi copy shipped nothing for a year.
     */
    platformKey: string;
    /** Electron fuse set for this platform's binaries. */
    fuses: GameBuildWorkerFuses;
    /**
     * Local Electron dist to package from. Only set when the target matches
     * the host in platform and arch (hostElectronServesTarget); every other
     * target leaves it unset, and the worker fetches and verifies the release
     * archive for it (electronRelease.ts). Either way, what of it ships is
     * decided by electronRuntimeFiles.ts rather than by what the directory
     * holds.
     */
    electronDist?: string;
    /**
     * The host's own Electron installation, for a target this host packages without the target
     * platform's tools (`hostPackagesWithoutPlatformTools`). Studio's packager has electron-builder
     * lay the game's payload out as an app for the host, which needs no download, and takes the
     * payload from there; see crossHost/packWithoutPlatformTools.ts. Unset for every other target.
     */
    hostElectronDist?: string;
    /**
     * Absolute path of the app icon for this platform, already in the format
     * that platform's packager wants - `.ico` for Windows, `.icns` for macOS, a
     * PNG for Linux. Unset falls back to the default Electron icon.
     *
     * The conversion is Studio's rather than electron-builder's on purpose:
     * handed a PNG for a platform that wants a container, electron-builder runs
     * its converter with `process.execPath`, which inside Studio starts a second
     * Electron and fails on any machine with no window server. See
     * `desktopIcons.ts`.
     */
    iconPath?: string;
    /**
     * Code signing for this target's binaries and installers, done inside
     * electron-builder. Windows and macOS targets only; Linux packages carry no
     * OS-level signature at all - their integrity ships as the detached GPG
     * signatures in `GameBuildWorkerConfig.gpg`.
     *
     * The two arms are told apart by `signing.source`, and the worker checks the
     * target's platform before reading either: a Windows block reaching a macOS
     * target would put a `win` section into a macOS configuration, which is the
     * shape of a build that silently signs nothing.
     */
    signing?: GameBuildWorkerWindowsSigning | GameBuildWorkerMacSigning;
};

/**
 * Web export packaging job. The compiled static site is finished as-is -
 * no electron-builder involved: "dir" copies it into the output directory,
 * "zip" archives it (site files at the archive root, ready to upload).
 */
export type GameBuildWorkerWebJob = {
    /** Compiled static-site dir (output of the web artifact compile). */
    sourceDir: string;
    /** Subset of ["zip", "dir"]. */
    formats: GameBuildFormat[];
    /** Folder name (under outputDir) the "dir" format is copied to. */
    dirName: string;
    /** File name (under outputDir) the "zip" format is written to. */
    zipName: string;
};

/**
 * NarraLeaf Player package job. It wraps the same compiled site the web target exports, adding
 * `manifest.json` and pointing `index.html` at `player.js`; nothing is recompiled.
 */
export type GameBuildWorkerPlayerJob = {
    /** Compiled static-site dir - the same web compile the web target uses. */
    sourceDir: string;
    /** File name (under outputDir) the `.nlgame` is written to. */
    fileName: string;
    /** Generated from the project and variant; the worker only serializes it. */
    manifest: PlayerGameManifest;
    /** The web entry document, already re-pointed at `player.js`. */
    indexHtml: string;
    /** The source of `player.js`: the compiled site is shared, and only this package loads it. */
    playerScript: string;
    /** Files only this package carries (tile artwork): package path to absolute path. */
    extraFiles?: Record<string, string>;
    /**
     * Absolute path of the Player publisher key (PKCS#8 PEM) to sign the package with, inside the
     * vault's material directory or wherever `--build-signing` named. Absent for an unsigned package.
     */
    signingKeyFile?: string;
};

/**
 * Mobile repack job. Both platforms share one job because they share the
 * compiled site and every piece of identity derived from it; each block is
 * present only when that platform was selected.
 *
 * Everything the repack cannot decide for itself is resolved by the manager
 * before the fork: the signing identity, the version code, the normalized
 * package name / bundle id, and the scaled icons (nativeImage is a main-process
 * API). The worker only reads files and moves bytes.
 */
export type GameBuildWorkerMobileJob = {
    /** Compiled static-site dir - the same web compile the web target uses. */
    sourceDir: string;
    /**
     * The key every payload file is sealed under at repack time, and that is written into
     * shell-config.json for the shell's decoder. The container is the format a mobile package
     * keeps its content in - it is applied to every mobile build - and not a protection: the key
     * ships inside the package it opens. The compiled site on disk (`sourceDir`, shared with the
     * web target) is never touched; the sealing happens as bytes are read into the package.
     */
    contentKey: string;
    /** The shell template contract, already validated by the manager. */
    templateManifest: MobileShellManifest;
    /** Home-screen name (Android label / CFBundleDisplayName) and .app dir name. */
    productName: string;
    /** Sanitized, path-safe base for the `Payload/<name>.app` directory. */
    appDirBaseName: string;
    orientation: MobileShellOrientation;
    /**
     * The mobile variant of index.html, injected over the compiled site's copy.
     * Passed rather than re-compiled so the shared staging-web dir stays exactly
     * what the web target ships.
     */
    indexHtmlOverride: string;
    /** shell-config.json payload, written verbatim into the template. */
    shellConfigJson: string;
    android?: {
        /** Template APK for the variant the manager picked (release/debug). */
        templateApkPath: string;
        /**
         * The packages to write under outputDir, keyed by format, each already
         * named. Both are formats of the one Android target and share
         * everything above - the payload, the identity, the icons and the
         * signing credential - so they are a selection here rather than two
         * jobs; producing both must not cost a second payload pass.
         *
         * At least one is present: the manager refuses an Android target with
         * neither, the same way it refuses a web target with no usable format.
         */
        outputs: {
            /** Installs on a device: sideloading, and stores that take APKs. */
            apk?: string;
            /** The upload Google Play accepts. */
            aab?: string;
        };
        /** Already through normalizeAndroidPackageName. */
        applicationId: string;
        /** android:versionName - the project's raw semver. */
        versionName: string;
        /** android:versionCode - monotonic integer from deriveAndroidVersionCode. */
        versionCode: number;
        /** Icon slot (zip entry path) → absolute path of the scaled PNG. */
        iconPngBySlot?: Record<string, string>;
        /**
         * The sideload-only debug identity, always present. Used when `signing`
         * is absent, and only then.
         */
        signingIdentity: SigningIdentity;
        /**
         * The author's own release keystore, when the project points at one. It
         * replaces `signingIdentity` rather than adding to it: an APK carries
         * one signer, and installing over a build signed by the other identity
         * fails on the device until the old one is uninstalled.
         *
         * One credential covers both outputs. The APK is signed with Signature
         * Scheme v2 (what the device verifies) and the AAB with JAR v1 (what
         * Play registers as the upload key); the key material is the same, so
         * there is deliberately no second signing slot here.
         */
        signing?: GameBuildWorkerAndroidSigning;
    };
    ios?: {
        templateAppZipPath: string;
        outputName: string;
        /** Already through normalizeIosBundleId. */
        bundleId: string;
        /** Numeric three-part version; shared with bundleVersion. */
        shortVersionString: string;
        bundleVersion: string;
        /** Icon slot (path relative to the .app) → absolute path of the scaled PNG. */
        iconPngBySlot?: Record<string, string>;
        /**
         * The Apple identity to sign the .ipa with. Absent leaves the package
         * unsigned - which iOS will not install, but which is still the useful
         * artifact for someone who signs it themselves afterwards.
         */
        signing?: GameBuildWorkerIosSigning;
    };
};

/**
 * Editable Android Studio / Gradle project job. Unlike the mobile repack this
 * needs no shell template, private binding or signing material: it writes the
 * game site into the project template and commits one complete folder.
 */
export type GameBuildWorkerAndroidProjectJob = {
    /** Studio's shipped project template directory. */
    templateDir: string;
    /** Compiled static-site directory, never modified. */
    sourceDir: string;
    /** Folder name under outputDir; the manager and artifact preview share it. */
    outputName: string;
    /** Already through normalizeAndroidPackageName. */
    applicationId: string;
    productName: string;
    /** Raw semver, also android:versionName. */
    versionName: string;
    /** Monotonic integer from deriveAndroidVersionCode. */
    versionCode: number;
    orientation: MobileShellOrientation;
    backgroundColor: string;
    /** The mobile variant of index.html, written over the site's copy only in the archive. */
    indexHtmlOverride: string;
    /** Launcher icon slot → absolute path of the scaled PNG. */
    iconPngBySlot: Record<string, string>;
};

export type GameBuildWorkerConfig = {
    /**
     * Compiled staging app dir (contains package.json + runtime + payload).
     * Required whenever `targets` is non-empty; a web-only build has none.
     */
    appDir?: string;
    /** Absolute directory artifacts are written into. */
    outputDir: string;
    appId: string;
    productName: string;
    /** Sanitized, path-safe artifact base name. */
    artifactBaseName: string;
    electronVersion: string;
    /** Copyright line embedded in the binaries; unset leaves it to electron-builder. */
    copyright?: string;
    /**
     * Absolute path to the project's `COPYRIGHT.txt`, shipped beside the executable.
     *
     * An extra file rather than part of the app dir: the app dir becomes `app.asar`, and a notice
     * a player is meant to read cannot live inside an archive. Unset when the project has none.
     */
    copyrightFile?: string;
    /**
     * Absolute path to the game's `THIRD-PARTY-NOTICES.txt`, shipped beside the executable where
     * Electron's own licence files already are, for the reason `copyrightFile` is an extra file.
     * Every desktop build has one.
     */
    thirdPartyNoticesFile?: string;
    /**
     * `build.electronMirror`: where the Electron release archives for targets the host's Electron
     * cannot serve are downloaded from. Unset leaves it to the environment's mirror, and without
     * one to the official releases. See electronReleaseSource.ts.
     */
    electronMirror?: string;
    /**
     * Download mirror for electron-builder's toolchain binaries (winCodeSign, NSIS, AppImage,
     * 7za); empty = official. A separate field from `electronMirror` because their URL layouts
     * differ - which is exactly why this used to be reachable only through an environment
     * variable a Studio user had no way to set.
     */
    electronBuilderBinariesMirror?: string;
    /**
     * Studio's cache root, for the toolchains Studio's own packager fetches without electron-builder
     * (the AppImage runtime on a Windows host). The same value the compile worker gets.
     */
    hostCacheRoot?: string;
    /** The author's download rewrites, applied by those same fetches; see downloadRewrites.ts. */
    downloadRewrites?: DownloadRewriteRule[];
    /** Glob patterns kept outside the asar as real files. */
    asarUnpack: string[];
    /**
     * The Chromium locale packs to keep in `locales/`, derived from the languages the project
     * offers (see `electronLanguages.ts`). Never empty - an app with no locale pack does not
     * start - and always includes the `en-US` Chromium falls back to.
     */
    electronLanguages: string[];
    /** Desktop packaging jobs, one per platform (electron-builder). */
    targets: GameBuildWorkerTarget[];
    /**
     * GPG identity for the detached signatures over the finished artifacts.
     * Build-level rather than per-target because the signatures cover every
     * artifact the build produced, not only the Linux ones - even though the
     * project selects this credential under its "linux" slot, which is where
     * the format's own conventions (SHA256SUMS + .asc) come from.
     */
    gpg?: GameBuildWorkerGpgSigning;
    /** Optional web export job, packaged without electron-builder. */
    web?: GameBuildWorkerWebJob;
    /** Optional NarraLeaf Player package job, packaged without electron-builder. */
    player?: GameBuildWorkerPlayerJob;
    /** Optional mobile repack job, packaged without electron-builder. */
    mobile?: GameBuildWorkerMobileJob;
    /** Optional editable Android project export. */
    androidProject?: GameBuildWorkerAndroidProjectJob;
};

export type GameBuildWorkerStartMessage = {
    type: "start";
    config: GameBuildWorkerConfig;
};

export type GameBuildWorkerLogMessage = {
    type: "log";
    level: "info" | "warning" | "error";
    message: string;
};

/**
 * A file this worker is pulling down, so the window can show that the build is waiting on a network
 * rather than merely being slow.
 *
 * Separate from the log channel because it is not prose: it carries a byte count the main process
 * turns into a task, and the words an author reads are picked there, in the language that window is
 * showing. What electron-builder downloads on its own account does not come through here - nothing
 * in this process can see those - and is read off the worker's own output instead.
 */
export type GameBuildWorkerDownloadMessage = {
    type: "download";
    event: DownloadProgressEvent;
};

/**
 * How far through a countable step of the packaging this worker is, or `null` for a stretch that
 * has no denominator.
 *
 * Most of what this worker does is one call into electron-builder per target, which reports nothing
 * back until it has finished; those stretches send `null` and the window shows a sweep. The steps
 * either side of them - protecting a mobile payload file by file, precompressing the site, hashing
 * and signing the finished artifacts - all know how much work they have before they start, and
 * those count.
 */
export type GameBuildWorkerProgressMessage = {
    type: "progress";
    progress: StudioTaskProgress | null;
};

export type GameBuildWorkerDoneMessage = {
    type: "done";
    /** Absolute paths of the artifacts electron-builder reported. */
    artifacts: string[];
};

export type GameBuildWorkerErrorMessage = {
    type: "error";
    message: string;
};

export type GameBuildWorkerInboundMessage = GameBuildWorkerStartMessage;

export type GameBuildWorkerOutboundMessage =
    | GameBuildWorkerLogMessage
    | GameBuildWorkerDownloadMessage
    | GameBuildWorkerProgressMessage
    | GameBuildWorkerDoneMessage
    | GameBuildWorkerErrorMessage;
