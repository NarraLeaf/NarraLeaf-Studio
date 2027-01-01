import { legacyAsciiName, sanitizeProjectFileName } from "@shared/utils/nlproj";
import { playerExportFileName } from "@shared/player/playerPackage";
import type { StudioTaskProgress } from "@shared/types/studioTask";

/**
 * Production game build pipeline types shared between the main process,
 * preload bridge and workspace renderer.
 */

/**
 * Platforms a project can be packaged for. "player" is the multi-game launcher: it compiles the
 * same static site as "web" and wraps it in a `.nlgame` container instead of a folder or zip.
 */
export type GameBuildPlatform = "windows" | "macos" | "linux" | "web" | "player" | "android" | "ios";

/**
 * Mobile platforms repack a prebuilt WebView shell template (pure TS, offline);
 * like "web" they never touch electron-builder and have no CPU arch.
 */
export type GameBuildMobilePlatform = "android" | "ios";

/**
 * Desktop platforms package an Electron shell through electron-builder; the
 * "web" and "player" platforms emit a compiled site and the mobile platforms
 * repack a shell template - none of them touches the packager.
 */
export type GameBuildDesktopPlatform = Exclude<GameBuildPlatform, "web" | "player" | GameBuildMobilePlatform>;

/**
 * Distribution formats. "dir" is the unpacked folder (fast local check; for
 * web it is the deployable site folder), "zip" a portable archive, "nlgame" the
 * single-file package NarraLeaf Player installs, "apk"/"aab"/"ipa" the mobile
 * packages; the rest are per-platform installers.
 */
export type GameBuildFormat = "dir" | "zip" | "nlgame" | "nsis" | "dmg" | "appimage" | "apk" | "aab" | "ipa" | "android-project";

/**
 * The packages a mobile platform emits. Android has two, and they are formats
 * of the one platform rather than platforms of their own: the APK installs on a
 * device (sideloading, and the stores that take APKs), the AAB is the upload
 * Google Play accepts. Both come out of the same repack, off the same payload
 * and the same signing credential - only the container and the signature scheme
 * differ.
 */
export type GameBuildMobileFormat = "apk" | "aab" | "ipa";

/** The editable Android Studio project offered beside the installable packages. */
export type GameBuildAndroidProjectFormat = "android-project";

/** CPU architecture a desktop target is packaged for. "universal" is macOS-only. */
export type GameBuildArch = "x64" | "arm64" | "universal";

/**
 * One packaging job: a platform, the formats to emit, and (desktop only) the
 * single arch to emit them for.
 *
 * `arch` is deliberately ONE value rather than a list. electron-builder folds a
 * multi-arch NSIS request into a single installer and drops the `${arch}` macro
 * from the artifact name when it does (NsisTarget.buildInstaller passes
 * primaryArch = null unless exactly one arch was requested), which makes the
 * produced filenames unpredictable from the request alone and would break the
 * artifact preview. One arch per platform keeps that mapping total, and macOS
 * "universal" already covers the both-arches case.
 */
export type GameBuildTarget = {
    platform: GameBuildPlatform;
    formats: GameBuildFormat[];
    /**
     * Ignored for "web" and the mobile platforms: a static site has no CPU
     * arch, and the WebView shell templates are ABI-independent.
     */
    arch?: GameBuildArch;
};

export type GameBuildRequest = {
    targets: GameBuildTarget[];
    /**
     * Which build variant this build is. Absent, or the release id, means the project's own values.
     *
     * A variant states its own application name, identifier and version and inherits the rest, so
     * this is what decides the identity the artifacts carry. An id naming a variant the project does
     * not have is refused rather than fallen back on: falling back would ship the release identity
     * under the name of a variant the author selected, which is the one way this can be wrong
     * without anyone noticing.
     */
    appTagId?: string;
    /**
     * Absolute output directory for finished artifacts (chosen via the native
     * folder picker). When absent, defaults to "<project>/dist".
     */
    outputDir?: string;
    /**
     * Build this variant's DLC too, each into its own folder beside the installers.
     *
     * Here rather than in a command of its own because the build IS the baseline: a DLC file carries
     * the difference from the game a player installs, and that game is what this build just made. An
     * author who exports one later has to point at a build or have it compiled again; asked for
     * here, the comparison is against the exact bytes going out with it.
     *
     * Desktop only, and skipped with a line in the console when the project has no distribution key
     * or the variant has no DLC - none of those is a reason to fail a build that otherwise worked.
     */
    includeDlc?: boolean;
    /** Reveal the output folder when the build finishes. Defaults to true. */
    openWhenDone?: boolean;
};

/**
 * What to put in a patch, and where to write it.
 *
 * A patch is an export of payload, not a build: it produces no installer, signs
 * nothing, and targets no platform. It carries the parts of a fresh compile that
 * differ from the build it is for - the pack descriptor, which is what a new
 * scene arrives in, and the asset bytes that changed - sealed into one file the
 * shipped game reads beside itself.
 *
 * Desktop only. The web export serves its files over HTTP and has no support
 * binary to read a patch through, so there is nothing for a patch to attach to
 * there; the mobile shells repack that same web payload.
 */
export type GamePatchExportRequest = {
    /**
     * Which variant this patch is for. Absent, or the release id, means the
     * project's own values.
     *
     * Load-bearing rather than cosmetic: a variant is a separate title with its
     * own material, so a patch built under the wrong one cannot be opened by the
     * build the author meant it for - and says nothing at the time it is made.
     */
    appTagId?: string;
    /**
     * Which variant's content the patch carries. Absent means the same one it is
     * for, which is the ordinary patch: a fix for a build.
     *
     * The other case is the reason this is a second field. An edition shipped
     * without some of its content - an all-ages release, a demo - is patched with
     * the content of the edition that has it, and that patch still has to open on
     * the build the player owns. So the scenes, the folded variant conditions and
     * the art come from here, while the identity the patch is sealed under keeps
     * coming from {@link appTagId}.
     *
     * Every gate the build ran runs on this content: a patch cannot carry what a
     * build of the same edition would have refused.
     */
    contentAppTagId?: string;
    /**
     * The DLC this export is, or absent for an ordinary patch.
     *
     * Present turns three things at once, which is why it is one field rather than
     * three: the payload gains that DLC's stories (and only that one's), the file is
     * sealed for and named after the edition the DLC record attaches to rather than
     * anything the dialog says, and it is written under the DLC folder as
     * `<id>_DLC.pak`.
     *
     * Absent is the safe direction on purpose. An ordinary patch carries the base
     * game's content and no DLC's, so a patch cannot hand a player content they did
     * not buy by an author forgetting a field.
     */
    dlcId?: string;
    /**
     * The app directory of the build this patch is for, so the export can carry
     * only what changed. Absent means carry the whole payload: always correct,
     * and the answer when the author no longer has that build to point at.
     */
    baselineAppDir?: string;
    /**
     * Build the game this patch updates as part of the export, instead of naming one on disk.
     *
     * What gets built is the edition this patch installs into - {@link appTagId}, or the one a DLC
     * attaches to - with no DLC in it. It is compared against and then discarded, so the difference
     * between that edition and the content named in {@link contentAppTagId} is exactly what the
     * patch carries. That is what makes an edition upgrade, or a DLC, one action.
     *
     * The comparison is therefore against the project as it stands now. A patch for a build made
     * from an earlier state of the project names that build in {@link baselineAppDir} instead.
     *
     * Ignored where {@link baselineAppDir} is set: a build that exists answers the question better
     * than one derived from a project that has moved on since.
     */
    baselineFromBuild?: boolean;
    /** Absolute path of the file to write, chosen through the save dialog. */
    outputFile: string;
    /** The author's name for it, carried inside and shown in the game's log. */
    name?: string;
    /**
     * Where this patch sits among others on the same build; higher applies later.
     * Defaults to 0, which leaves the order to how the files were found.
     */
    order?: number;
    /** Reveal the file when the export finishes. Defaults to true. */
    openWhenDone?: boolean;
};

/**
 * Which build-dialog section a preflight finding belongs to.
 *
 * `plugins` is the one section whose page is not always on screen: it exists only where an installed
 * plugin declares a value for the platforms being built. That is safe because a finding in it can
 * only come from a declared field, which is the same fact that puts the page there.
 */
export type BuildPreflightSection = "targets" | "identity" | "content" | "plugins" | "signing" | "output";

/**
 * "error" blocks the build (the pipeline would throw); "warning" ships but
 * degrades something (a default icon, a derived app id).
 */
export type BuildPreflightSeverity = "error" | "warning";

export type BuildPreflightCode =
    | "no-targets"
    | "unbuildable-platform"
    /** A format this host cannot produce for a platform it otherwise builds (`hostBuildableFormats`). */
    | "unbuildable-format"
    | "version-invalid"
    | "version-missing"
    | "identifier-missing"
    // Neither a publisher id nor an author: every such game shares one publisher in NarraLeaf Player,
    // where two with the same identifier replace each other.
    | "player-publisher-missing"
    /**
     * The project's build variants are on disk but could not be read, so nothing here knows which
     * identity this build would carry. The build itself refuses the same file, so this is an error
     * rather than a note about a degraded reading.
     */
    | "variants-unreadable"
    | "icon-missing"
    | "icon-unusable"
    | "icon-low-resolution"
    | "icon-stale"
    | "plugins-invalid"
    /**
     * A plugin declared a value the build cannot ship without, and the variant being built has none.
     * Reported once per value asked for, so a field taking one value per platform names the platform
     * it is missing for.
     */
    | "plugin-config-missing"
    /**
     * A plugin secret the project names by handle whose value is not sealed on this machine. The
     * ordinary state of a project a collaborator configured - key material never travels with a
     * project - rather than a damaged one.
     */
    | "plugin-secret-unavailable"
    /**
     * A `/cut` row naming the variant being built that would take nothing with it - the last row of
     * its scene, or one below an unconditional jump. It reads on the page as an ending and produces
     * a package identical to the one without it, so the author believes their demo stops there while
     * every line of the book ships.
     */
    | "cut-point-inert"
    /**
     * The variant shortens the story and nobody has said what the player sees when it ends. The
     * story simply runs out of rows and the last frame stays on screen, which is what an author
     * discovers by playing the build to the end. Picking "show nothing" on the variant answers it.
     */
    | "variant-ending-missing"
    /**
     * The story parts into routes and only some of them end for this variant. Not a mistake by
     * itself - a demo may ship one route whole on purpose - so it ships, and says so.
     */
    | "variant-branch-uncut"
    | "build-dependency-unavailable"
    | "sidecar-target-missing"
    | "sidecar-crossbuild-exec-bit"
    | "web-unprotected"
    /** Asset protection is on and the build has a Player target, which carries the same site. */
    | "player-unprotected"
    /**
     * Asset protection is on and the build has an Android or iOS target. The mobile packages carry
     * the same site the web export does; their container is a packaging format whose key ships
     * inside the package, so nothing about them is protected.
     */
    | "mobile-unprotected"
    /**
     * The build has a desktop target and the project has no distribution key. The game it produces
     * can never read a patch, and that cannot be changed after it ships - so it is said here, the
     * last moment it can still be acted on, rather than when a patch is first attempted. Not a
     * refusal: a game its author never means to patch is a legitimate build.
     */
    | "distribution-key-missing"
    /**
     * The project carries progress between editions, and this target's shell cannot: a page has no
     * shared file to write, and the mobile shells serve that same page.
     */
    | "progress-carry-unsupported"
    // One per track, because turning compression on for recorded voice says
    // nothing about whether the artwork may be re-encoded too. Each carries the
    // quality it will use, since that is the part of the decision an author is
    // most likely to have forgotten.
    | "lossy-images"
    | "lossy-audio"
    | "lossy-video"
    | "mobile-template-missing"
    | "mobile-payload-too-large"
    | "version-uncodable"
    | "appid-android-adjusted"
    | "bundleid-ios-adjusted"
    // Reported only for a platform the project has NOT pointed at a signing
    // credential: once one is configured, the specific signing-* codes below
    // carry whatever is wrong with it instead.
    | "unsigned"
    | "unsigned-android"
    | "unsigned-ios"
    | "unsigned-player"
    // The project names a credential this machine does not hold - the expected
    // shape when a version-controlled project is opened somewhere else, since
    // the key material never travels with it.
    | "signing-credential-missing"
    | "signing-credential-expired"
    | "signing-credential-expiring"
    /** The password is on disk but cannot be unsealed here (keyring gone, or another OS account). */
    | "signing-secret-unavailable"
    /** Configured, but the host lacks the program that does the signing (gpg, the Azure module). */
    | "signing-tool-missing"
    /** The host cannot drive this credential at all - e.g. the Windows certificate store off Windows. */
    | "signing-host-unsupported"
    /** Signing reaches the network (timestamping, cloud signing, fetching signtool). */
    | "signing-needs-network"
    /**
     * The Android target is producing only an APK, which Google Play does not
     * accept. Reported against a configured release keystore, because that is
     * the point at which an author means to publish; selecting the AAB format
     * alongside answers it.
     */
    | "signing-android-not-play"
    | "signing-ios-profile-mismatch"
    /** The keychain identity the macOS credential names is not on this machine. */
    | "signing-macos-identity-missing"
    /**
     * The identity is in the keychain but `security` will not offer it: expired,
     * missing its private key, or not chaining to a trusted root. A distinct
     * code from "missing" because the author has to fix the certificate they
     * have rather than go looking for one they do not.
     */
    | "signing-macos-identity-unusable"
    /**
     * The macOS identity is not a `Developer ID Application` one, so Gatekeeper
     * will reject the result on a player's machine and Apple will refuse to
     * notarize it.
     */
    | "signing-macos-not-developer-id"
    | "cross-build-download"
    | "output-not-writable"
    | "output-not-empty"
    /** The Android source-project destination is occupied and is never overwritten. */
    | "android-project-output-exists";

/**
 * One thing the build would complain about, found before the user commits.
 * Carries a code plus interpolation values rather than a message: the console
 * renders English, the dialog renders the user's language from the same finding.
 */
export type BuildPreflightFinding = {
    code: BuildPreflightCode;
    severity: BuildPreflightSeverity;
    section: BuildPreflightSection;
    /** Values the message interpolates (platform name, bad version, …). */
    detail?: Record<string, string>;
};

/**
 * Where a run is.
 *
 * `checking` is the odd one out and deliberately so: it covers the pre-build checks, which run in
 * the window that asked for the build and finish before the main process is told anything. The main
 * process therefore never reports it - a poll of `getStatus` during it answers `idle`, because as
 * far as the pipeline is concerned nothing has been asked for yet.
 *
 * It exists because those checks can take real time (they read every story, every graph and every
 * asset the project has), and without a phase of their own the window had nothing to show for them:
 * the run was under way and every control still said no build was running.
 */
export type GameBuildStatus =
    | "idle"
    | "checking"
    | "preparing"
    | "compiling"
    | "packaging"
    | "done"
    | "error";

/**
 * What one produced artifact came to on disk.
 *
 * `bytes` is optional because measuring is best-effort: an artifact whose size cannot be read is
 * still reported, without a number. That is deliberately a different fact from `0` - an artifact
 * shown as "0 B" reads as an empty build output, and the whole point of this measurement is that a
 * wrong size is worse than no size.
 */
export type GameBuildArtifactSize = {
    /** Absolute path; matches the entry of `artifacts` this size belongs to. */
    path: string;
    /**
     * Total bytes. For an artifact that is a directory (the web export, a macOS `.app`) this is the
     * sum of the whole tree, not what `stat` reports for the directory entry itself.
     */
    bytes?: number;
};

/**
 * Bytes over the artifacts whose size could be read. Unmeasured artifacts contribute nothing rather
 * than zero, so the total never claims to cover something it could not see; pair it with the count
 * of measured artifacts when showing it.
 */
export function totalGameBuildArtifactBytes(sizes: GameBuildArtifactSize[]): number {
    return sizes.reduce((total, size) => total + (size.bytes ?? 0), 0);
}

/** One library asset, as this build treated it. */
export type ShippedAssetReportEntry = {
    id: string;
    /** The name the asset carries in the project, so a report names something an author can find. */
    name: string;
    /** The asset library shard it belongs to - image, audio, video, font, model and so on. */
    type: string;
    /**
     * Bytes: what the package carries for an included asset, what the project holds for an excluded
     * one. Absent where the size could not be read, which is a different fact from zero - an asset
     * shown as "0 B" reads as an empty file.
     */
    bytes?: number;
};

/**
 * What a packaging build carried out of the project's asset library, and what it left behind.
 *
 * Produced by the build that narrowed the library, so it describes one artifact rather than the
 * project: the same project built as another variant leaves out a different set. Absent from every
 * compile that carries the library whole - previews, tests, and the Dev Mode bundle.
 *
 * The excluded list is the half worth reading. An asset is excluded because its id occurs nowhere
 * in the bytes this build ships, which is usually an asset the project no longer uses and
 * occasionally one the game reaches by a route the build cannot see.
 */
export type ShippedAssetReport = {
    included: ShippedAssetReportEntry[];
    excluded: ShippedAssetReportEntry[];
    /**
     * Characters this build does not carry, by id and name.
     *
     * Listed beside the assets rather than folded into them because dropping a character is what
     * takes that character's whole wardrobe out of the package - reading the asset list alone would
     * leave an author counting portraits and wondering.
     */
    excludedCharacters: { id: string; name: string }[];
    includedBytes: number;
    excludedBytes: number;
};

/** Bytes over the entries whose size could be read; entries without one contribute nothing. */
export function totalShippedAssetBytes(entries: ShippedAssetReportEntry[]): number {
    return entries.reduce((total, entry) => total + (entry.bytes ?? 0), 0);
}

/**
 * What one of the build's two asset passes did, and what it took off the package.
 *
 * Two counts rather than one, because they describe different treatments of a file. A compressed
 * file was re-encoded; a stripped one ships as the format it was, with only the tags naming its
 * author, their studio and their working directory taken out. The byte figures are disjoint for the
 * same reason: a re-encoded file lost its tags as part of its own saving, so adding
 * {@link metadataBytes} to it would count them twice.
 *
 * None of it describes the project. Both passes read the library and write into Studio's cache, and
 * the files an author has on disk are the same afterwards as before.
 */
export type AssetCompressionTrackReport = {
    /** Files whose embedded metadata was removed and that were otherwise left as they were. */
    stripped: number;
    /** Bytes that removal took off those files. */
    metadataBytes: number;
    /** Files that were re-encoded, and whose re-encoded form the package carries. */
    compressed: number;
    /** What those re-encoded files came to before the pass, and after it. */
    beforeBytes: number;
    afterBytes: number;
    /**
     * Images over the maximum image size that kept their size, because something draws them at
     * their own pixels - a character sprite stands as tall as its file is. Images only, and absent
     * when there were none, which is every run without a size cap.
     */
    keptAtSize?: number;
};

/**
 * What the two passes ahead of the compiles came to, over the whole run.
 *
 * Apart from {@link ShippedAssetReport}, which answers a different question: that one states which
 * assets were carried, this one states what the carried ones weigh. It is also produced at a
 * different point - once per run, before any compile - so a run that compiles the desktop pack and
 * the web export reports one set of figures covering both.
 */
export type AssetCompressionReport = {
    images: AssetCompressionTrackReport;
    /** Audio and video, which share one pass and one encoder. */
    media: AssetCompressionTrackReport;
};

/** Bytes one pass took off the package, over both of its treatments. */
export function assetCompressionSavedBytes(track: AssetCompressionTrackReport): number {
    return Math.max(0, track.beforeBytes - track.afterBytes) + track.metadataBytes;
}

/** Whether a report has anything to state: a run that touched no file has no figures to show. */
export function assetCompressionDidSomething(report: AssetCompressionReport): boolean {
    return [report.images, report.media].some(track => track.compressed > 0 || track.stripped > 0);
}

/** Which pipeline produced a run: the production build, or a patch/DLC export. */
export type GameBuildRunKind = "build" | "patch";

/**
 * What the last run of this project's pipeline came to, kept on disk beside the build's own staging
 * directory.
 *
 * Written by the pipeline rather than assembled by whichever window happened to be watching: a
 * report an author opens the morning after describes a run no session is holding any more, so
 * something has to have written it down.
 *
 * It is a report and nothing else. The file sits inside the project, where the project's own window
 * may write and a file arriving from a server can land, so no path in it is opened or uploaded on
 * its word: "show in the file manager" and "upload this build" go by the main process's own record
 * of the run (`trustedBuildOutput.ts`), which names the same folder and files for an honest build.
 */
export type LastGameBuildRun = {
    kind: GameBuildRunKind;
    /** The variant it ran as. Absent means the release variant. */
    appTagId?: string;
    /**
     * The variant's name at the time of the run.
     *
     * Recorded rather than resolved from the id when the report is read: a variant can be renamed
     * or deleted afterwards, and what this run was is not a thing that changes later.
     */
    appTagName: string;
    /** True when the author stopped the run, which the pipeline reports as a failure. */
    cancelled: boolean;
    state: GameBuildStateSnapshot;
};

/** Snapshot returned by build.getStatus; the renderer polls this. */
export type GameBuildStateSnapshot = {
    status: GameBuildStatus;
    /**
     * How far through a countable step of the build this is, or `null` where there is nothing to
     * count.
     *
     * Stated rather than optional, because `null` is the answer for most of a build and it has to
     * be given rather than left out. A build is a sequence of stretches and only some have a
     * denominator before they begin: re-encoding the project's images is N images, protecting a
     * mobile payload is N files, hashing what was produced is N artifacts. Handing electron-builder
     * a target is one promise that returns minutes later, and the only number available around it
     * is the target count - over targets that differ by orders of magnitude, which would be an
     * interpolation rather than a measurement.
     *
     * So this fills while a step is counting and empties back to `null` when the next stretch
     * cannot be counted. It says nothing about how far the build as a whole has left to go: no
     * phase of it knows that.
     *
     * The same vocabulary the rest of Studio's long work reports in (see `StudioTaskProgress`),
     * because a second progress type would be a second set of rules about when a number may be
     * shown at all.
     */
    progress: StudioTaskProgress | null;
    startedAt?: number;
    finishedAt?: number;
    /**
     * Platforms this build was asked to produce, deduplicated in request order. Carried on the
     * snapshot rather than left to the caller because the renderer only ever sees the snapshot -
     * the dashboard archives finished builds off this poll and has no other route to the request.
     *
     * Absent on the idle snapshot, which describes no build.
     */
    platforms?: GameBuildPlatform[];
    /** Absolute paths of produced artifacts (installers/archives/app dirs). */
    artifacts?: string[];
    /**
     * What each of those artifacts came to on disk, in `artifacts` order.
     *
     * Carried on the snapshot rather than left in the console line that prints it, because the
     * console line is not the only place an author meets a finished build - anything polling the
     * status can show what was shipped without walking the output folder a second time.
     *
     * Absent on any snapshot that is not a finished build, and an individual entry may carry no
     * size (see {@link GameBuildArtifactSize}).
     */
    artifactSizes?: GameBuildArtifactSize[];
    /** Absolute output directory of the finished build. */
    outputDir?: string;
    /**
     * The variant this run was made as, by the name the author gave it.
     *
     * Stamped onto the terminal snapshot from the session, because the run resolves its variant long
     * before it assembles one. The renderer only ever sees the snapshot, and the dashboard archives
     * finished runs off this poll - so a variant left on the session is a variant no record can
     * carry.
     *
     * Absent on the idle snapshot and on a run that failed before it resolved one.
     */
    variant?: string;
    /**
     * The version control checkpoint this run recorded before it started, when it recorded one.
     *
     * The main process records it, so the window has no other way to hear that the project now
     * stands on a new version - and everything in it that states the version (the status bar, the
     * version rail) went on naming the old one until the project was reopened.
     */
    recordedRevision?: string;
    /**
     * What this build carried out of the asset library, and what it left behind.
     *
     * Absent until a build has narrowed one, which is every packaging build and no preview. Where a
     * run compiles more than once - the desktop targets and the web export are two compiles of one
     * request - this is the last compile's answer; both narrow from the same bundle under the same
     * variant, so the two agree about the library.
     */
    assetReport?: ShippedAssetReport;
    /**
     * What the asset passes took off the package before anything was compiled.
     *
     * Absent from any run that reached no asset pass, and from one whose passes found nothing to
     * do. Reported here rather than in the console, which states the steps a build takes; the
     * figures are the outcome of those steps and belong with the rest of the run's numbers.
     */
    assetCompression?: AssetCompressionReport;
    error?: string;
};

export const GAME_BUILD_FORMATS_BY_PLATFORM: Record<GameBuildPlatform, GameBuildFormat[]> = {
    windows: ["zip", "nsis", "dir"],
    macos: ["zip", "dmg", "dir"],
    linux: ["zip", "appimage", "dir"],
    web: ["zip", "dir"],
    player: ["nlgame"],
    android: ["apk", "aab", "android-project"],
    ios: ["ipa"],
};

/**
 * Explicit membership tests instead of `platform !== "web"`: these are type
 * predicates, whose bodies TypeScript never checks - when the platform union
 * grew, every "not web means desktop" site silently misrouted mobile targets
 * into the electron-builder path. Keeping the one exhaustive answer here.
 */
export function isDesktopBuildPlatform(platform: GameBuildPlatform): platform is GameBuildDesktopPlatform {
    return platform === "windows" || platform === "macos" || platform === "linux";
}

export function isMobileBuildPlatform(platform: GameBuildPlatform): platform is GameBuildMobilePlatform {
    return platform === "android" || platform === "ios";
}

/** The multi-game launcher's package target: a compiled site in a `.nlgame` container. */
export function isPlayerBuildPlatform(platform: GameBuildPlatform): platform is "player" {
    return platform === "player";
}

/** Reverse-domain identifiers usable as a bundle/app id verbatim. */
const APP_ID_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/**
 * Derive the packager app id from the project identifier. An identifier that is
 * already reverse-domain is used as-is; anything else (including a bare name
 * like "demo") is sanitized under the NarraLeaf namespace.
 *
 * Shared rather than mirrored: the build dialog shows the user which app id
 * their game will ship with, and a second implementation would quietly disagree
 * with the one that actually packages.
 *
 * Spelled through `legacyAsciiName`, whose output never changes: without an
 * identifier this id is derived from the project's name, and the players' save
 * folder, the mobile package ids and the installer's GUID all follow it.
 */
export function deriveGameAppId(identifier: string | undefined, projectName: string): string {
    const trimmed = identifier?.trim();
    if (trimmed && APP_ID_PATTERN.test(trimmed)) {
        return trimmed;
    }
    const sanitized = legacyAsciiName(trimmed || projectName)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "game";
    return `com.narraleaf.games.${sanitized}`;
}

/**
 * Archs offered per desktop platform, in display order.
 *
 * **This is where the author's game runs, not where Studio runs. Do not "tidy" the two into
 * agreement.**
 *
 * Studio itself is no longer shipped for Intel Macs: three of its subsystems have no darwin-x64
 * implementation and two of them are upstream gaps we cannot close (@lore-vcs publishes only
 * `sdk-arm64-apple-darwin`, so version control - a core feature - is simply missing; zsign publishes
 * no macOS x64 asset, so iOS signing is missing; our LGPL FFmpeg is compiled host-arch-only, so
 * media conversion is missing). See .github/workflows/release.yml.
 *
 * None of that touches this table. A game packaged on Apple Silicon still ships for Intel Macs, and
 * must keep doing so - that is a large installed base of *players*, who are not running Studio.
 * Nothing in the pipeline needs an Intel Mac to produce it either: @narraleaf/bindings vendors a
 * prebuilt `darwin-x64` bindings.node, and Electron's own x64 runtime is downloaded by
 * electron-builder. `macos: [..., "x64", ...]` is therefore load-bearing, and gameBuild.test.ts
 * asserts it stays.
 */
export const GAME_BUILD_ARCHS_BY_PLATFORM: Record<GameBuildDesktopPlatform, GameBuildArch[]> = {
    windows: ["x64", "arm64"],
    macos: ["arm64", "x64", "universal"],
    linux: ["x64", "arm64"],
};

/**
 * The arch a target starts on: the host's own arch when packaging for the host
 * platform, x64 (the broadest player base) for a cross build. Mirrors what the
 * pipeline hardcoded before arch became selectable.
 */
export function defaultGameBuildArch(
    platform: GameBuildDesktopPlatform,
    hostPlatform: GameBuildDesktopPlatform,
    hostArch: string,
): GameBuildArch {
    if (platform !== hostPlatform) {
        // A macOS app made off a Mac goes to Macs of both kinds, none of which its maker can try it
        // on, and an Apple-silicon Mac only runs an Intel app once Rosetta is installed. Universal
        // runs on every Mac.
        return platform === "macos" ? "universal" : "x64";
    }
    return hostArch === "arm64" ? "arm64" : "x64";
}

/** Keep only archs the platform actually offers, falling back to its first. */
export function normalizeGameBuildArch(platform: GameBuildDesktopPlatform, arch: unknown): GameBuildArch {
    const allowed = GAME_BUILD_ARCHS_BY_PLATFORM[platform];
    return allowed.find(candidate => candidate === arch) ?? allowed[0];
}

/**
 * electron-builder's `${os}` macro - Platform.buildConfigurationKey. Note
 * Windows is "win", not "windows".
 */
const BUILDER_OS_TOKEN: Record<GameBuildDesktopPlatform, string> = {
    windows: "win",
    macos: "mac",
    linux: "linux",
};

/**
 * electron-builder's `${ext}` macro, per installer/archive format. The mobile
 * formats never reach the desktop naming path (they are named by
 * `mobileExportFileName`); they are listed to keep the map total.
 */
const BUILDER_EXT_TOKEN: Record<Exclude<GameBuildFormat, "dir">, string> = {
    zip: "zip",
    nlgame: "nlgame",
    nsis: "exe",
    dmg: "dmg",
    appimage: "AppImage",
    apk: "apk",
    aab: "aab",
    ipa: "ipa",
    // Listed only to keep the map total; project export never reaches electron-builder.
    "android-project": "android-project",
};

/**
 * What every artifact of a build is named from.
 *
 * Derived from the project's own name and the variant's name, deliberately not from a variant's
 * overridden `displayName`: the file names a project and an edition of it, while `displayName` names
 * the application a player installs. Two variants that rename the application to the same thing
 * still write different files, and - the reason this exists - a variant that overrides nothing no
 * longer writes byte-identical file names to the release build, which silently overwrote it when
 * both were built into one output folder.
 *
 * `null` is the release variant, whose artifacts are named from the project alone. Its names are
 * therefore exactly what they were before variants existed.
 *
 * Both names keep the script they were written in (`放課後-体験版`), made safe for a file system
 * by `sanitizeProjectFileName`. The build dialog predicts every artifact from this and the
 * packaging worker writes every artifact from it, so the two cannot disagree.
 */
export function gameBuildArtifactBaseName(projectName: string, variantName: string | null): string {
    const base = sanitizeProjectFileName(projectName);
    return variantName === null ? base : `${base}-${sanitizeProjectFileName(variantName)}`;
}

/** Characters every tool that opens a package accepts in a path segment. */
const PORTABLE_PATH_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * The name of the `.app` directory inside an IPA.
 *
 * The one name in a package that no player and no author reads - the home screen shows the
 * bundle's display name, and the IPA file itself carries the artifact name - so it is kept to ASCII
 * rather than trusting every tool that unpacks, re-signs or uploads an IPA with a Unicode path: the
 * artifact name where that is ASCII already (`My-Game`), otherwise the last segment of the app id,
 * which comes from the identifier the author typed.
 */
export function iosAppDirectoryName(artifactBaseName: string, appId: string): string {
    if (PORTABLE_PATH_SEGMENT.test(artifactBaseName)) {
        return artifactBaseName;
    }
    const fromAppId = appId.split(".").pop() ?? "";
    return PORTABLE_PATH_SEGMENT.test(fromAppId) ? fromAppId : "App";
}

/**
 * The artifactName pattern handed to electron-builder. Lives here (rather than
 * inline in the packaging worker) because the build dialog predicts filenames
 * from the same rules: two copies would drift the moment either side changed.
 */
export function gameBuildArtifactNamePattern(artifactBaseName: string): string {
    return `${artifactBaseName}-\${version}-\${os}-\${arch}.\${ext}`;
}

/** Folder the web export's "dir" format is written to, under the output dir. */
export function webExportDirName(artifactBaseName: string, version: string): string {
    return `${artifactBaseName}-${version}-web`;
}

/** File the web export's "zip" format is written to, under the output dir. */
export function webExportZipName(artifactBaseName: string, version: string): string {
    return `${webExportDirName(artifactBaseName, version)}.zip`;
}

/**
 * File a mobile package is written to, under the output dir. Same naming family
 * as the web export: no arch token (the shells are ABI-independent), the
 * platform spelled out. Lives here for the same reason as the helpers above:
 * the build dialog predicts the exact name the repack worker writes, and two
 * copies would drift.
 *
 * The format is a parameter rather than derived from the platform: Android
 * emits two packages that differ only in their container, so the one name has
 * to be able to end in either.
 */
export function androidProjectExportDirName(artifactBaseName: string, version: string): string {
    return `${artifactBaseName}-${version}-android-project`;
}

/** Whether a requested format asks for the editable Android project rather than a package. */
export function isAndroidProjectFormat(format: GameBuildFormat): format is GameBuildAndroidProjectFormat {
    return format === "android-project";
}

export function mobileExportFileName(
    platform: GameBuildMobilePlatform,
    format: GameBuildMobileFormat,
    artifactBaseName: string,
    version: string,
): string {
    return `${artifactBaseName}-${version}-${platform}.${format}`;
}

/**
 * The package a mobile platform emits for a requested format, or null when it
 * offers no such package. The dialog only sends what it offers, but a stored
 * selection carried across Studio versions - or any non-UI caller - can name
 * anything.
 *
 * GAME_BUILD_FORMATS_BY_PLATFORM stays the one offer list; the check after it is
 * what makes the answer a mobile package at the type level, written out rather
 * than asserted through a type predicate (whose body TypeScript never checks).
 */
function mobilePackageFormat(
    platform: GameBuildMobilePlatform,
    format: GameBuildFormat,
): GameBuildMobileFormat | null {
    if (!GAME_BUILD_FORMATS_BY_PLATFORM[platform].includes(format)) {
        return null;
    }
    return format === "apk" || format === "aab" || format === "ipa" ? format : null;
}

/**
 * Android versionCode derived from the project's semver: major*1e6 +
 * minor*1e3 + patch, so successive releases stay monotonic. The pre-release
 * suffix is ignored - "1.2.0-beta.3" shares 1.2.0's code, which sideloading
 * accepts (same code + same signature installs as an update); strict
 * "pre-release < release" ordering is a Play-upload concern for the future
 * signing batch. The major cap is Google Play's 2_100_000_000 ceiling, adopted
 * deliberately ahead of the store batch (the OS itself accepts Int32.max).
 * Returns null when the version cannot be encoded; preflight reports that as
 * an error rather than silently truncating and breaking monotonicity.
 */
export function deriveAndroidVersionCode(version: string): number | null {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim());
    if (!match) {
        return null;
    }
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3]);
    if (major > 2099 || minor > 999 || patch > 999) {
        return null;
    }
    // 0.0.0 (the no-version fallback) still needs a valid code; installers
    // reject versionCode 0.
    return Math.max(1, major * 1_000_000 + minor * 1_000 + patch);
}

/**
 * CFBundleShortVersionString / CFBundleVersion from the project's semver. iOS
 * accepts only dot-separated integers, so the pre-release and build-metadata
 * suffixes semver allows ("1.2.0-beta.3") are stripped. Both keys take this one
 * value: they mean different things to the App Store (marketing version vs.
 * build number), but that distinction only exists once uploads do - and two
 * different-looking versions on a sideloaded build would be a lie about which
 * one shipped. The store batch gives CFBundleVersion its own meaning.
 */
export function deriveIosBundleVersion(version: string): string {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim());
    // Callers validate the version first (isValidProjectVersion), so the
    // fallback only guards non-UI callers passing something unparseable.
    return match ? `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` : "0.0.0";
}

/**
 * Make an app id usable as an Android package name, which is stricter than
 * reverse-domain: every segment must start with a letter and may contain only
 * letters, digits and underscores (hyphens are invalid anywhere). Hyphens and
 * other invalid characters become underscores; a segment not starting with a
 * letter gets an "n" prefix. Callers compare input and output to warn the
 * author when the shipped package name differs from the displayed app id.
 */
export function normalizeAndroidPackageName(appId: string): string {
    const segments = appId.split(".").map(segment => {
        const cleaned = segment.replace(/[^A-Za-z0-9_]/g, "_");
        return /^[A-Za-z]/.test(cleaned) ? cleaned : `n${cleaned}`;
    });
    // deriveGameAppId always emits at least two segments; guard non-UI callers.
    return segments.length >= 2 ? segments.join(".") : `com.narraleaf.games.${segments[0]}`;
}

/**
 * Make an app id usable as an iOS bundle identifier: alphanumerics, hyphens
 * and periods only. Apple rejects underscores - the mirror image of Android's
 * rule, which is why the two normalizations are separate functions.
 */
export function normalizeIosBundleId(appId: string): string {
    return appId
        .split(".")
        .map(segment => segment.replace(/[^A-Za-z0-9-]/g, "-") || "app")
        .join(".");
}

/**
 * electron-builder's `${arch}` macro - builder-util's getArtifactArchName.
 * AppImage (and rpm/flatpak) rename x64 to "x86_64"; everything else uses the
 * arch verbatim. Getting this wrong prints a filename the build never produces,
 * which is the one thing the artifact preview must not do.
 */
function artifactArchToken(arch: GameBuildArch, extToken: string): string {
    if (arch === "x64" && extToken === "AppImage") {
        return "x86_64";
    }
    return arch;
}

/**
 * Folder name a "dir" (unpacked) target produces - PlatformPackager.computeAppOutDir:
 * `<os><archSuffix>` for macOS, `<os><archSuffix>-unpacked` elsewhere, where the
 * arch suffix is empty for the default arch (x64).
 */
function unpackedDirName(platform: GameBuildDesktopPlatform, arch: GameBuildArch): string {
    const archSuffix = arch === "x64" ? "" : `-${arch}`;
    return `${BUILDER_OS_TOKEN[platform]}${archSuffix}${platform === "macos" ? "" : "-unpacked"}`;
}

/**
 * The file a desktop archive or installer format is written as, exactly as electron-builder names
 * it. Studio's own packager for targets the host's tools cannot produce (see
 * `hostPackagesWithoutPlatformTools`) writes under the same names, so a build reads the same
 * whichever machine made it.
 */
export function desktopArtifactFileName(input: {
    artifactBaseName: string;
    version: string;
    platform: GameBuildDesktopPlatform;
    arch: GameBuildArch;
    format: Exclude<GameBuildFormat, "dir">;
}): string {
    const extToken = BUILDER_EXT_TOKEN[input.format];
    return `${input.artifactBaseName}-${input.version}-${BUILDER_OS_TOKEN[input.platform]}-${artifactArchToken(input.arch, extToken)}.${extToken}`;
}

export type PredictedGameBuildArtifact = {
    /** Name as it will appear directly under the output directory. */
    name: string;
    kind: "file" | "folder";
    platform: GameBuildPlatform;
    format: GameBuildFormat;
};

/**
 * The artifacts a request will produce, named exactly as the build will write
 * them. Desktop names replay electron-builder's macro expansion over
 * `gameBuildArtifactNamePattern`; the web export is named by GameBuildManager
 * from the same helpers used here.
 */
export function predictGameBuildArtifacts(input: {
    artifactBaseName: string;
    version: string;
    targets: GameBuildTarget[];
}): PredictedGameBuildArtifact[] {
    const { artifactBaseName, version, targets } = input;
    const predicted: PredictedGameBuildArtifact[] = [];
    for (const target of targets) {
        const { platform } = target;
        if (platform === "web") {
            for (const format of target.formats) {
                if (format === "dir") {
                    predicted.push({
                        name: webExportDirName(artifactBaseName, version),
                        kind: "folder",
                        platform: "web",
                        format,
                    });
                } else if (format === "zip") {
                    predicted.push({
                        name: webExportZipName(artifactBaseName, version),
                        kind: "file",
                        platform: "web",
                        format,
                    });
                }
            }
            continue;
        }
        if (platform === "player") {
            for (const format of target.formats) {
                if (format === "nlgame") {
                    predicted.push({
                        name: playerExportFileName(artifactBaseName, version),
                        kind: "file",
                        platform: "player",
                        format,
                    });
                }
            }
            continue;
        }
        if (platform === "android" || platform === "ios") {
            // One artifact per selected format, not one per platform: an Android
            // target asked for both packages writes both, off the same repack.
            for (const format of target.formats) {
                if (platform === "android" && isAndroidProjectFormat(format)) {
                    predicted.push({
                        name: androidProjectExportDirName(artifactBaseName, version),
                        kind: "folder",
                        platform: "android",
                        format,
                    });
                    continue;
                }
                const packageFormat = mobilePackageFormat(platform, format);
                if (!packageFormat) {
                    continue;
                }
                predicted.push({
                    name: mobileExportFileName(platform, packageFormat, artifactBaseName, version),
                    kind: "file",
                    platform,
                    format,
                });
            }
            continue;
        }
        // The narrowing above (not web, not mobile) is what makes `platform`
        // desktop here - no cast, so the next platform addition fails to
        // compile instead of falling into the desktop path at runtime (the
        // old cast let non-desktop platforms through, crashing in the arch
        // lookup below before any name was produced).
        const arch = normalizeGameBuildArch(platform, target.arch);
        for (const format of target.formats) {
            if (format === "dir") {
                predicted.push({
                    name: unpackedDirName(platform, arch),
                    kind: "folder",
                    platform,
                    format,
                });
                continue;
            }
            predicted.push({
                name: desktopArtifactFileName({ artifactBaseName, version, platform, arch, format }),
                kind: "file",
                platform,
                format,
            });
        }
    }
    return predicted;
}

/** The checksum file a build writes over the files it produced. */
export const ARTIFACT_DIGEST_FILE_NAME = "SHA256SUMS";

/** What the detached signature of a file is called: the file's whole name, and this. */
export const DETACHED_SIGNATURE_SUFFIX = ".asc";

/**
 * The files a build writes over its artifacts once they are made, in the order its report lists
 * them: the checksum file, then - where the project signs with GPG - a signature for each of the
 * others, the checksum file included.
 *
 * All of them are about files, so a build that produces only folders writes none.
 */
export function predictArtifactCompanions(
    artifacts: readonly PredictedGameBuildArtifact[],
    options: { signed: boolean },
): string[] {
    const files = artifacts.filter(artifact => artifact.kind === "file").map(artifact => artifact.name);
    if (files.length === 0) {
        return [];
    }
    const signatures = options.signed
        ? [...files, ARTIFACT_DIGEST_FILE_NAME].map(name => `${name}${DETACHED_SIGNATURE_SUFFIX}`)
        : [];
    return [ARTIFACT_DIGEST_FILE_NAME, ...signatures];
}

/** The platform value describing the machine Studio itself runs on. */
export function currentGameBuildPlatform(): GameBuildDesktopPlatform {
    return platformFromSystem(process.platform);
}

/** Map a Node `process.platform` string to a build platform. */
export function platformFromSystem(system: string): GameBuildDesktopPlatform {
    if (system === "darwin") {
        return "macos";
    }
    if (system === "win32") {
        return "windows";
    }
    return "linux";
}

/**
 * Whether a desktop target is packaged by Studio itself on this host rather than by
 * electron-builder.
 *
 * electron-builder refuses macOS targets anywhere but a Mac, and a Windows folder cannot hold what
 * a macOS or Linux package is made of: the symbolic links a macOS bundle's frameworks are joined
 * by, and the unix permission bits that make a Linux executable runnable. So off its own platform
 * Studio assembles those packages straight from Electron's release archive into the archive it
 * ships, never through the host's file system, and signs a macOS bundle ad hoc itself (see
 * src/main/buildWorker/crossHost/). A Linux host has both links and permission bits, so only macOS
 * needs this there.
 */
export function hostPackagesWithoutPlatformTools(host: GameBuildPlatform, target: GameBuildPlatform): boolean {
    switch (target) {
        case "macos":
            return host !== "macos";
        case "linux":
            return host === "windows";
        case "windows":
        case "web":
        case "player":
        case "android":
        case "ios":
            return false;
    }
}

/**
 * The formats `host` can produce for `target`, in the platform's offered order.
 *
 * Everything is offered on a target's own platform, and for the web and mobile targets everywhere
 * (they are plain file copying and pure-TS repacks of prebuilt shells). Where Studio packages
 * without the platform's tools (`hostPackagesWithoutPlatformTools`) it writes the package files it
 * can write from memory - a zip, and for Linux an AppImage - and not an unpacked folder, which would
 * land on a file system that loses the links and permission bits the package needs, nor a disk image
 * (`dmg`), which needs macOS's own tools. The switch is exhaustive so the next platform addition
 * must state its answer explicitly.
 */
export function hostBuildableFormats(host: GameBuildPlatform, target: GameBuildPlatform): GameBuildFormat[] {
    const offered = GAME_BUILD_FORMATS_BY_PLATFORM[target];
    if (!hostPackagesWithoutPlatformTools(host, target)) {
        return offered;
    }
    switch (target) {
        case "macos":
            return offered.filter(format => format === "zip");
        case "linux":
            return offered.filter(format => format === "zip" || format === "appimage");
        case "windows":
        case "web":
        case "player":
        case "android":
        case "ios":
            return offered;
    }
}

/**
 * What a refusal of an unbuildable format says about this host, for the command line and the
 * pipeline (the dialog shows the same limits on its format chips). Read off `hostBuildableFormats`
 * so the sentence cannot fall behind the rule.
 */
export function hostBuildLimitsSentence(host: GameBuildPlatform): string {
    const names: Record<GameBuildDesktopPlatform, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
    const limited = (["windows", "macos", "linux"] as const)
        .filter(target => hostPackagesWithoutPlatformTools(host, target))
        .map(target => `${names[target]} builds offer ${hostBuildableFormats(host, target).join(" or ")} only`);
    return limited.length > 0 ? `On this machine, ${limited.join("; ")}.` : "";
}

/** Whether `host` can produce `format` for `target`. See `hostBuildableFormats`. */
export function hostCanBuildFormat(host: GameBuildPlatform, target: GameBuildPlatform, format: GameBuildFormat): boolean {
    return hostBuildableFormats(host, target).includes(format);
}

/** Whether `host` can produce at least one format for `target`. See `hostBuildableFormats`. */
export function hostCanBuildTarget(host: GameBuildPlatform, target: GameBuildPlatform): boolean {
    return hostBuildableFormats(host, target).length > 0;
}

/**
 * Build failures the interface has its own words for.
 *
 * Set as `code` on the error and carried across by `IPCHandler.failed`, which is the only way the
 * renderer can tell these apart from a refusal whose English sentence is the answer. Namespaced
 * because `RequestStatus.code` is shared with everything else that throws, Node's `ENOENT` included.
 */
export const GameBuildErrorCode = {
    /**
     * A patch named a build folder this window has not been granted.
     *
     * Distinct from the folder holding no build, and the distinction is the whole point: a folder
     * typed in by hand, or restored with the rest of a remembered selection, is refused before it is
     * looked at. Told apart from an empty folder it would read as "no build here" about a folder the
     * author can see their build sitting in.
     */
    BaselineNotGranted: "gameBuild/baseline-not-granted",
} as const;

export type GameBuildErrorCode = (typeof GameBuildErrorCode)[keyof typeof GameBuildErrorCode];
