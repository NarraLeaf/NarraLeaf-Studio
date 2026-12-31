import type { BlueprintOpenExternalRequest, BlueprintOpenExternalResult } from "./blueprint/externalLink";
import type { BlueprintPointerMoveRequest, BlueprintPointerMoveResult } from "./blueprint/pointer";
import type { BlueprintOpenScreenshotsResult, BlueprintScreenshotResult } from "./blueprint/screenshot";
import type { StageCaptureRequest } from "../utils/stageCapture";
import type { NetworkAccessPolicy, NetworkPluginAllowlistEntry } from "./networkAllowlist";
import type { BlueprintNetworkFetchRequest, BlueprintNetworkFetchResult } from "./blueprint/network";
import type { DevModeBundle } from "./devMode";
import type { DevModeSaveHeader, DevModeSaveRecord } from "./devModeSave";
import type { SaveCompatibilityStamp } from "./saveCompatibility";
import type {
    GameProgressExportRequest,
    GameProgressExportResult,
    GameProgressImportResult,
} from "./gameProgress";
import type { GameMenuModel } from "./gameMenu";
import type { GameProcessMemoryReading } from "./gameProcessMemory";
import type { NormalizedPluginManifestV2 } from "./plugins";
import type { StoryId } from "./story";
import type { UISurfaceId } from "./ui-editor/document";

export const GAME_RUNTIME_PACK_SCHEMA_VERSION = 2 as const;

/**
 * The schema version a pack claims when it is one this build does not read, or null when the pack
 * is readable.
 *
 * A pack from a newer Studio can reach an older game in one way: as a patch or a DLC dropped
 * beside it, made by a Studio that has since changed what a pack holds. Read as though it were
 * current, whatever the newer format carries would be missing from what plays, with nothing to
 * say so - a scene that ends early, a page whose widgets are gone. So a shipped game asks this of
 * its base pack and of every layer before reading either, and refuses the one that answers.
 *
 * Only a number strictly greater than the build's own is refused. A pack that states no version
 * was written before packs stated one, and every build reads it as it always has.
 */
export function newerRuntimePackSchemaVersion(pack: unknown): number | null {
    if (!pack || typeof pack !== "object" || Array.isArray(pack)) {
        return null;
    }
    const version = (pack as { schemaVersion?: unknown }).schemaVersion;
    return typeof version === "number" && Number.isFinite(version) && version > GAME_RUNTIME_PACK_SCHEMA_VERSION
        ? version
        : null;
}

export const GAME_RUNTIME_BRIDGE_KEY = "__NLS_GAME_RUNTIME__" as const;
/**
 * Set on the game page's window by the first line of its own script bundle, and read by the game's
 * process once the page has loaded: a page that loaded without it is one whose scripts never ran - a
 * bundle missing from the build, or one that would not evaluate - and that page can draw nothing,
 * its crash screen included. See `windowCrashHandling`.
 */
export const GAME_RUNTIME_PAGE_STARTED_KEY = "__NLS_GAME_PAGE_STARTED__" as const;
export const GAME_RUNTIME_PROTOCOL = "nlgame" as const;
/** Main -> renderer push when the window enters or leaves fullscreen. */
export const GAME_RUNTIME_FULLSCREEN_CHANGED_CHANNEL = "runtime:fullscreen:changed" as const;
/**
 * Main -> renderer push when the window gains or loses the player's attention.
 *
 * From the main process rather than from the page's own `focus`/`blur`, which are a different
 * question with a different answer: a window whose title bar is being dragged, or whose developer
 * tools have the keyboard, is one the player is plainly still in and the page is plainly not.
 */
export const GAME_RUNTIME_WINDOW_FOCUS_CHANGED_CHANNEL = "runtime:window:focusChanged" as const;
/** Main -> renderer push naming the menu item the player picked. */
export const GAME_RUNTIME_MENU_COMMAND_CHANNEL = "runtime:menu:command" as const;
/**
 * Main -> renderer request when the user asks to close the window, carrying a `requestId`. The
 * renderer runs its blueprints and replies on {@link GAME_RUNTIME_CLOSE_DECISION_CHANNEL} with the
 * same requestId and whether the close may proceed. Lets `On Window Close Requested` intercept.
 */
export const GAME_RUNTIME_CLOSE_REQUESTED_CHANNEL = "runtime:close:requested" as const;
/** Renderer -> main reply to a {@link GAME_RUNTIME_CLOSE_REQUESTED_CHANNEL} request. */
export const GAME_RUNTIME_CLOSE_DECISION_CHANNEL = "runtime:close:decision" as const;
/**
 * Main -> renderer push carrying everything a sidecar says or does that the
 * renderer did not ask for: its `evt` frames, its exit, and the moment the host
 * gives up restarting it. One channel with a discriminated payload rather than
 * three, because all three are the same fan-out and the preload demultiplexes
 * them into per-sidecar listener sets anyway.
 */
export const GAME_RUNTIME_SIDECAR_MESSAGE_CHANNEL = "runtime:sidecar:message" as const;

/**
 * What a run starts on.
 *
 * `surfaceId` is optional on both kinds, and absent means the project's entry page - the page the
 * interface document marks as the one the game starts on (`resolveEntrySurface`). Run, a test, a
 * build and a patch all ask for that rather than naming a page, so the answer is read from the
 * document the run is compiled from and not from whatever the caller held a moment earlier. The
 * compiler writes the page it resolved into the pack, so a pack always says which page it opens.
 */
export type GameRuntimeLaunchEntry =
    | {
          kind: "surface";
          surfaceId?: UISurfaceId;
      }
    | {
          kind: "story";
          storyId: StoryId;
          sceneId: string;
          surfaceId?: UISurfaceId;
      };

/**
 * How NarraLeaf Player asked for this run.
 *
 * The web and desktop shells never set it. `player.js` copies the answer from the host before the
 * renderer bundle runs, and `GameRuntimeApp` turns it into the boot action. `quickStart` skips the
 * entry surface; `continue` additionally names the slot the launcher considers current.
 */
export type GameRuntimeLaunchOptions = {
    mode: "start" | "quickStart" | "continue";
    saveId?: string;
};

export type PreviewStatus =
    | "idle"
    | "preparing"
    | "compiling"
    | "launching"
    | "running"
    | "stopping"
    | "error";

/**
 * Where the packaged bytes came from originally. Provenance only: both kinds ship as ordinary files
 * inside the pack, and the runtime never goes to the network for an asset.
 */
export type GameRuntimeAssetSource = "local" | "remote";

/**
 * What the pack records about one asset.
 *
 * Every field except `relativePath` describes the asset rather than locating it, and a shipped game
 * is compiled without them: see {@link GameRuntimePackV1.assets}. Code that reads one must therefore
 * treat it as a hint that may be absent, never as the answer to "what is this file" - the runtime
 * learns that from the bytes it just read.
 */
export type GameRuntimeAssetManifestEntry = {
    id: string;
    type?: string;
    name?: string;
    source?: GameRuntimeAssetSource;
    relativePath: string;
    originalRelativePath?: string;
    hash?: string;
    ext?: string;
    mimeType?: string;
    /**
     * Bundle assets only (`type: "model"`), and only on the entry keyed by the bare asset id:
     * the bundle-relative path of its entry file.
     *
     * Its siblings ship as their own manifest entries keyed `{assetId}/{pathInsideBundle}`, so a
     * URL built from `{assetId}/{bundleEntry}` is one the bundle's own relative references resolve
     * against - which is the entire reason a model is one asset rather than N.
     */
    bundleEntry?: string;
};

export type GameRuntimeProjectIconPlatform = "macos" | "windows" | "linux";

export type GameRuntimeProjectIcon = {
    platform: GameRuntimeProjectIconPlatform;
    relativePath: string;
    originalRelativePath: string;
    sourceName?: string;
    mediaType?: string;
};

/**
 * One native child process shipped inside the pack for the platform this build
 * targets, ready for the game's main process to spawn.
 *
 * Flattened out of the plugin's `contributes.sidecars[]` rather than read back
 * from the embedded manifest: the manifest declares binaries for every platform
 * the plugin supports, while a pack carries exactly the one set that was copied
 * into this app dir. Anything the manifest says about other platforms is not a
 * fact about this artifact, so the runtime must not read it as one.
 */
/** What a running game calls the machine it is on. */
export function runningPlatformKey(): string {
    return `${process.platform}-${process.arch}`;
}

/**
 * The file this machine should spawn for a sidecar, or null when the pack
 * carries nothing for it.
 *
 * Null is a real answer rather than a failure: a plugin may ship a sidecar for
 * Windows and not for Linux, and the Linux build of the same game is expected to
 * run without it. The caller reports it the way it reports a missing file.
 */
export function sidecarEntryForThisMachine(
    entry: GameRuntimePackSidecarEntry["entry"],
    key: string = runningPlatformKey(),
): string | null {
    if (typeof entry === "string") {
        return entry;
    }
    return entry[key] ?? (
        (key === "darwin-arm64" || key === "darwin-x64" || key === "macos-arm64" || key === "macos-x64")
            ? entry["macos-universal"] ?? null
            : null
    );
}

export type GameRuntimePackSidecarEntry = {
    /** `contributes.sidecars[].id`, the name the runtime API addresses it by. */
    id: string;
    /**
     * The executable (or, for `kind: "node"`, the .js file) to run, relative to
     * the app dir - e.g. `sidecars/{pluginId}/{sidecarId}/bin/tool.exe`.
     *
     * A map when one pack serves several machines, keyed by what the game
     * reports about itself: `${process.platform}-${process.arch}`. The name is
     * not the same on all of them - it ends in .exe on Windows and does not
     * elsewhere - so a single name could only ever be right about one, which is
     * why a build serving two platforms used to ship no sidecars at all.
     */
    entry: string | Record<string, string>;
    /**
     * `executable` spawns the binary directly and talks to it over stdin/stdout; `node` runs the
     * .js as an Electron utility process and talks to it over `process.parentPort`, which is the
     * one channel a utility process has - it has no stdin.
     */
    kind: "executable" | "node";
    /** `onGameStart` spawns with the window; `onRequest` waits for the first call. */
    autostart: "onGameStart" | "onRequest";
    startupTimeoutMs: number;
    shutdownTimeoutMs: number;
    restart: { maxRetries: number; backoffMs: number };
};

/**
 * A plugin runtime entry shipped inside the pack. The full normalized
 * manifest is embedded so game environments can construct the same
 * RuntimePluginApp identity that Dev Mode builds from the install registry.
 */
export type GameRuntimePackPluginEntry = {
    manifest: NormalizedPluginManifestV2;
    /** Path of the plugin's prebundled runtime ESM entry relative to the app dir, e.g. plugins/{id}/runtime.js. */
    entryRelativePath: string;
    /**
     * Plugin storage published with the game, keyed by the namespaces declared
     * in `contributes.runtimeData`. Inlined rather than written as pack files:
     * these are small authored catalogs, and inlining keeps them on the same
     * load path as the manifest itself. Absent on packs built before the data
     * channel existed, and on plugins that declare no runtime data.
     */
    data?: Record<string, unknown>;
    /**
     * Native child processes copied into this app dir for the platform it was
     * built for. Absent on packs built before sidecars existed, on plugins that
     * declare none, and on any pack whose target platform the plugin ships no
     * binaries for - the runtime treats all three the same way, as "this game
     * has no sidecar for that id", and the plugin degrades rather than assumes.
     */
    sidecars?: GameRuntimePackSidecarEntry[];
    /**
     * What the author filled in for this plugin's `contributes.buildConfig` fields, resolved for
     * the variant this pack was compiled as and keyed by field key. It is how a plugin's runtime
     * learns the storefront id or account name its build was configured with; without it the
     * declarations reach the build dialog and stop there.
     *
     * A `secret` field is never here. The project holds a handle for one, not the value, and this
     * record ships to every player - see `resolveShippedPluginBuildConfig`, which is the only thing
     * that fills it in. Neither is a platform-scoped field yet: one pack serves several platforms,
     * and those values are keyed per platform.
     *
     * Absent on packs built before this channel existed, on plugins that declare no fields, and
     * when nothing was filled in - all three mean the same thing to the plugin, which is that it
     * was told nothing and must degrade.
     */
    buildConfig?: Record<string, string>;
};

/**
 * A puppet-runtime module shipped inside the pack.
 *
 * A puppet's backend is the author's own code, dropped into the project under
 * `runtimes/puppet/{name}/`, and it is the only thing that can draw the model.
 * A pack that carried the model bundle without it would produce a game whose
 * characters are empty boxes - and nothing in the build would say so, because
 * the engine treats an unregistered backend as a puppet that simply draws
 * nothing. So the module travels with the pack, keyed by the directory name,
 * which is the same string a character's appearance names as its backend.
 */
export type GameRuntimePackPuppetRuntimeEntry = {
    /** The directory name under `runtimes/puppet/`, which is also the backend name authors select. */
    name: string;
    /** Path of the runtime's ESM entry relative to the app dir, e.g. puppet/{name}/index.js. */
    entryRelativePath: string;
    /**
     * Every other file in the runtime's directory, relative to it, so a backend
     * that reads its own siblings finds them. Ordered, and never includes the
     * entry itself.
     */
    files: string[];
};

/**
 * Where the project stood when a build was made, as version control records it.
 *
 * The branch is deliberately not here. A revision id is opaque and identifies the state on its own,
 * while a branch is a name the author wrote - and this record ships to every player, so a build made
 * on `chapter-4-secret-route` would be announcing it. The id is what restores the state; the number
 * is what the history rail shows it under, so an author reading one can find it without looking a
 * hex string up.
 */
export type GameRuntimeProjectRevision = {
    id: string;
    number: number;
};

export type GameRuntimePackV1 = {
    schemaVersion: typeof GAME_RUNTIME_PACK_SCHEMA_VERSION;
    generatedAt: string;
    mode: "preview" | "production";
    /**
     * This build accepts a remote-debugging switch at launch.
     *
     * Absent - which is every build an author can make - means a production pack refuses to start
     * under one. Set only by the experimental `debuggable-build` condition, and read by the runtime
     * alongside the same marker in the loose app manifest.
     */
    debuggable?: boolean;
    /**
     * The version of **Studio** that produced this pack, despite the name.
     *
     * It is also written as the packaged app's `version` (see `buildAppManifest`), which is why it
     * is spelled this way and why renaming it is not free. What it does NOT say is which engine the
     * game runs on - that is {@link engineVersion}, and the two move independently.
     */
    runtimeVersion: string;
    /**
     * The narraleaf-react version bundled into the runtime this pack ships with.
     *
     * The engine is an ordinary dependency of Studio, inlined into `dist/runtime` when that is
     * built, so a pack's engine is decided by the Studio that compiled it and not by anything in
     * the project. Read straight off the runtime build's own manifest rather than resolved here:
     * the version that matters is the one that went into the bundle being copied, and a second
     * lookup could answer for a different install of the package.
     *
     * This is the field a patch export compares - a patch cannot replace the engine, so a patch
     * built by a newer Studio ships content into a game that keeps running the old one.
     *
     * Absent on packs produced before this field existed and on packs compiled against a runtime
     * build that predates it. Both mean "this build does not state its engine", which readers must
     * report as unchecked rather than as a match.
     */
    engineVersion?: string;
    /**
     * The version-control revision the project stood at when this build was made.
     *
     * Written only by the build and the patch export, both of which record a checkpoint before they
     * read anything, so the revision named here describes the project the pack was compiled from
     * rather than merely the last thing the author happened to commit. A preview or a test run
     * carries nothing: neither is an artifact anybody can be holding when they report a bug.
     *
     * Absent on every project that is not under version control, and on any run whose checkpoint
     * could not be recorded. There is deliberately no stand-in for those: an author who reads a
     * revision here can go to it, and a field that answered "unknown" would be a field they had to
     * learn to distrust.
     */
    projectRevision?: GameRuntimeProjectRevision;
    project: {
        name: string;
        identifier?: string;
        version?: string;
        metadata?: Record<string, unknown>;
        icon?: GameRuntimeProjectIcon;
    };
    entry: GameRuntimeLaunchEntry;
    bundle: DevModeBundle;
    /** Studio's fallback face, only when this pack carries it. */
    fallbackFontAssetId?: string;
    /**
     * What the pack says about its assets - which is as close to nothing as each build can manage.
     *
     * A protected build ships `items` **empty**. Its store names every asset entry after the asset
     * id alone, so the bytes are reachable by derivation from an id the caller already holds, and
     * there is no list to read: an attacker who has replaced the main process still cannot ask the
     * pack what the game contains. An unprotected build keeps `items`, because nothing is being
     * protected there and its loose files carry their own names anyway - but even then a
     * distribution build carries only what locating the bytes needs, never `name`,
     * `originalRelativePath` or `hash`.
     *
     * Preview and test packs keep the manifest whole so the dev-mode surfaces can name what they
     * report. The runtime never resolves bytes through it either way - a protected store always
     * derives - so the two cannot drift into "works in preview, broken when shipped".
     */
    assets: {
        items: Record<string, GameRuntimeAssetManifestEntry>;
        /**
         * The ids that name a model bundle rather than a single file. Ids only - no paths, no
         * names, nothing about what is inside one.
         *
         * The renderer needs this because a model mounts from a different URL shape than an ordinary
         * asset (`.../asset/{id}/`, with the trailing slash, so the engine's `resolveSibling` lands
         * inside the bundle instead of beside it), and the seam that builds it is synchronous - it
         * cannot go and ask. Membership is the least that answers "which shape", and an id already
         * occurs in the story payload that has to ship, so this discloses nothing new.
         *
         * The entry file's *path* used to be here too, which meant a shipped game named every
         * character's model file. It lives in the payload now, at an address derived from the id
         * (see `gameRuntimeBundleModelEntry`), so it can only be fetched by someone who already
         * knows which model they want.
         */
        modelBundles?: string[];
    };
    /** Runtime entries of the plugins packaged with this game. */
    plugins: GameRuntimePackPluginEntry[];
    /**
     * Puppet backends packaged with this game. Absent on packs produced before
     * this field existed, and on projects that installed none - the runtime
     * treats both the same way, as "this game draws no puppets".
     */
    puppetRuntimes?: GameRuntimePackPuppetRuntimeEntry[];
    /**
     * Network policy for the packaged/previewed game. Absent on packs produced
     * before this field existed - the runtime treats a missing value as the
     * secure default ({@link GameRuntimeNetworkConfig} all disabled).
     */
    network?: GameRuntimeNetworkConfig;
    /**
     * What this build does when it stops working. Absent on packs produced before this field
     * existed, which the runtime reads as {@link DEFAULT_GAME_CRASH_POLICY} - the behaviour those
     * packs shipped with.
     *
     * Carried on every pack, web included, unlike {@link network}: a crash is not a shell
     * mechanism, and a policy that applied to the desktop build but not the web one would be a
     * setting that means different things depending on where the author looks.
     */
    crash?: GameRuntimeCrashConfig;
    /**
     * The page this build shows when its story falls off the end, resolved for the variant it was
     * compiled as.
     *
     * Absent on packs produced before this field existed, on projects that picked none, and on a
     * variant that states it shows nothing. All three mean the same thing to the runtime and it is
     * the behaviour every build had before this field: the story stops and the stage stays where it
     * is. There is deliberately no default page - a screen nobody authored is worse than no screen.
     */
    endingSurfaceId?: string;
    /**
     * What this build needs in order to accept a patch.
     *
     * `verificationKey` is the public half of the project's distribution key. It
     * verifies and cannot produce, so it ships in the clear; a patch that carries
     * a proof is read only when that proof checks out against it.
     *
     * Absent on every build made without a distribution key, and on packs produced
     * before this field existed. Both mean the same thing: this build reads no
     * patch that claims to come from anywhere, because it has no way to tell.
     */
    addOns?: {
        verificationKey: string;
        /**
         * The delta version this build composes patch content with, absent on builds made before
         * patches carried one.
         *
         * Read by the export, not by the game: a patch made for a build that states nothing here
         * carries a whole pack, because that is the only thing such a build knows how to read. A
         * patch made for a build that states this carries what it changes instead, so that two
         * patches installed together both take effect.
         */
        packDeltaVersion?: number;
        /**
         * The build variant this pack was compiled as, as an app tag id.
         *
         * Here rather than beside the project's name because it is not a fact about the title, it
         * is a fact about which add-ons this build accepts: a DLC states the variant it belongs to,
         * and a build that cannot say which variant it is could not refuse one meant for another.
         *
         * Absent on packs produced before this field existed, which reads as the release variant -
         * the variant every such pack was compiled as unless its author had made a second one, and
         * the only reading that leaves an ordinary patch unaffected.
         */
        appTagId?: string;
    };
    /**
     * The DLC installed beside this build, in the order they applied.
     *
     * Written by the reader that composed this pack, never by the compiler: it is a fact about the
     * copy in front of the player, not about what was built. A build with no DLC beside it - which
     * is every build as it leaves the author - carries nothing here, and the game reads that as
     * "none installed".
     *
     * Only what is actually installed, never the project's whole list. A player who owns one DLC
     * learns nothing from this about the ones they do not, and a base build cannot be read for what
     * else exists to buy.
     */
    installedDlc?: readonly string[];
    /**
     * The one string every edition of this title shares, naming the file progress is carried in.
     *
     * Resolved from the identity the RELEASE tag carries whatever variant this pack is - see
     * `@shared/types/gameProgress`. That is the whole point: a demo overrides `identifier` and
     * therefore writes its saves somewhere the full game cannot read, and this key is what the two
     * agree on regardless.
     *
     * Absent on packs produced before this field existed. The shells read that as "this build
     * cannot carry progress" and both nodes fail with a reason, rather than inventing a key - a
     * guessed one would be a second answer to a question whose only value is that there is one.
     */
    progressKey?: string;
    /**
     * Stage fit + crop anchor. Absent on packs produced before this field existed, which the runtime
     * reads as `contain` — the behaviour every one of those packs shipped with.
     */
    viewport?: GameRuntimeViewportConfig;
    preview?: {
        controlPort: number;
        controlToken: string;
    };
};

/**
 * How the stage meets a screen of a different aspect ratio, from `app.mobile`.
 *
 * Carried on every pack rather than only mobile ones: the pack is built once and the mobile shells
 * serve the very same site (see `webShell.ts`), so there is no mobile-specific pack to put it on.
 * WHERE it applies is decided at run time — the mobile entry document identifies itself, and a
 * preview run is a preview run — not by baking two different sites.
 */
export type GameRuntimeViewportConfig = {
    /** `contain` letterboxes (the default and the historical behaviour); `cover` fills and crops. */
    fit: GameRuntimeViewportFit;
    /** Which part survives the crop. Only meaningful under `cover`. */
    cropAnchorX: GameRuntimeCropAnchorX;
    cropAnchorY: GameRuntimeCropAnchorY;
};

/**
 * The one place this vocabulary is spelled out. The renderer's project-config layer and the pack
 * compiler both validate against these, so a value can never be legal in the editor and unknown to
 * the runtime.
 */
export const GAME_RUNTIME_VIEWPORT_FITS = ["contain", "cover"] as const;
export const GAME_RUNTIME_CROP_ANCHORS_X = ["left", "center", "right"] as const;
export const GAME_RUNTIME_CROP_ANCHORS_Y = ["top", "center", "bottom"] as const;

export type GameRuntimeViewportFit = typeof GAME_RUNTIME_VIEWPORT_FITS[number];
export type GameRuntimeCropAnchorX = typeof GAME_RUNTIME_CROP_ANCHORS_X[number];
export type GameRuntimeCropAnchorY = typeof GAME_RUNTIME_CROP_ANCHORS_Y[number];

/**
 * Meta name the mobile entry document uses to identify its shell to the runtime bundle.
 *
 * Lives here, next to the config it gates, so the producer (`buildWebIndexHtml`) and the consumer
 * (`isMobileShellDocument`) cannot drift — a rename on one side alone would silently turn the stage
 * crop off on every phone, with nothing to fail.
 */
export const WEB_SHELL_VARIANT_META = "nl-shell";

/**
 * The one content value that meta ever carries. The web target omits the meta entirely, so a
 * reader asks "is this a phone shell", never "which shell is this".
 */
export const WEB_SHELL_MOBILE_VARIANT = "mobile";

export const DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG: GameRuntimeViewportConfig = {
    fit: "contain",
    cropAnchorX: "center",
    cropAnchorY: "center",
};

/**
 * Read a project's `app.mobile` blob into a complete viewport config.
 *
 * Anything unrecognized falls back to `contain`/centre rather than throwing: this runs while
 * compiling a pack, and a project with a hand-edited config should letterbox, not fail to build.
 */
export function normalizeGameRuntimeViewportConfig(value: unknown): GameRuntimeViewportConfig {
    const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    const pick = <T extends string>(candidate: unknown, allowed: readonly T[], fallback: T): T =>
        allowed.includes(candidate as T) ? candidate as T : fallback;
    return {
        fit: pick(record.fit, GAME_RUNTIME_VIEWPORT_FITS, DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG.fit),
        cropAnchorX: pick(record.cropAnchorX, GAME_RUNTIME_CROP_ANCHORS_X, DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG.cropAnchorX),
        cropAnchorY: pick(record.cropAnchorY, GAME_RUNTIME_CROP_ANCHORS_Y, DEFAULT_GAME_RUNTIME_VIEWPORT_CONFIG.cropAnchorY),
    };
}

/**
 * What a shipped game does when it stops working, chosen per project.
 *
 * The three answers are not about how much the player is told, they are about who the build is
 * for. A build the author is testing wants the failure on screen. A build in a player's hands
 * usually wants the message without the stack, since a stack trace is not something they can act
 * on and the log keeps it for whoever they report it to. A build running unattended - a demo on a
 * stand, a kiosk - wants to be playable again without anybody pressing anything.
 *
 * The failure reaches the log under all three. That is not a policy, it is the floor.
 */
/**
 * How the main process tells a freshly loaded page that it is replacing one that died.
 *
 * A query parameter because nothing else survives: there is no renderer left to send a message to,
 * and the window is about to be thrown away and rebuilt. The value is the description to show; the
 * page decides whether to show it.
 */
export const GAME_RUNTIME_CRASH_QUERY_PARAM = "nlcrash";

/**
 * What this build does when it stops working, and where it writes its report - carried on the
 * game's own address.
 *
 * These used to travel as process arguments the preload read and republished on the bridge. That
 * channel dies with the preload, and a preload that never ran is one of the two failures the crash
 * screen exists for: the page came up, nothing else did, and the screen it drew fell back to the
 * default policy and could not name the log. A build whose author asked for the error to stay off
 * the screen showed it, in exactly the case the process argument had been introduced to cover.
 *
 * The address is the only thing a page can read before it has read anything, with or without a
 * preload, so it is now the only channel. The `nlgame://` handler resolves on the path alone and
 * is transparent to the query.
 *
 * Absent on the web export, whose page is a static file nobody navigates to with a query; the
 * renderer treats that as "not known yet" and waits for the pack, exactly as it did before.
 */
export const GAME_RUNTIME_CRASH_POLICY_QUERY_PARAM = "nlpolicy";

export const GAME_RUNTIME_LOG_PATH_QUERY_PARAM = "nllog";

/**
 * When the game's process started and what it did before the page existed, for the page's own
 * performance timeline (see `@shared/types/gameLaunchTiming`).
 *
 * On the address for the reason the two above are: it has to be readable before anything else is,
 * and it describes the process rather than any one page - so a page reloaded after a crash carries
 * the same launch, which is still when this process began.
 */
export const GAME_RUNTIME_LAUNCH_QUERY_PARAM = "nllaunch";

export const GAME_CRASH_POLICIES = ["details", "log", "restart"] as const;

export type GameCrashPolicy = typeof GAME_CRASH_POLICIES[number];

/**
 * What a project that has never chosen gets, and what every build made before this field existed
 * behaved as: the failure on screen, behind a disclosure.
 */
export const DEFAULT_GAME_CRASH_POLICY: GameCrashPolicy = "details";

/** Coerce an unknown (persisted, or from an older pack) value into a policy. */
export function normalizeGameCrashPolicy(value: unknown): GameCrashPolicy {
    return GAME_CRASH_POLICIES.includes(value as GameCrashPolicy)
        ? value as GameCrashPolicy
        : DEFAULT_GAME_CRASH_POLICY;
}

export type GameRuntimeCrashConfig = {
    policy: GameCrashPolicy;
};

export type GameRuntimeNetworkConfig = {
    /**
     * When false (default), the renderer is confined to the app protocol and
     * every HTTP/HTTPS/WebSocket request is blocked (CSP + main-process
     * webRequest). When true, remote resources over HTTP/HTTPS are permitted.
     */
    allowHttp: boolean;
    /**
     * How much of the network the build may reach once {@link allowHttp} is on.
     *
     * Absent is `"any"`, which is what every pack written before this field
     * existed carries and what those builds shipped with. See
     * `@shared/types/networkAllowlist` for why the wide state is the default.
     */
    policy?: NetworkAccessPolicy;
    /** The author's own entries. Only consulted when {@link policy} is `"allowlist"`. */
    allowlist?: string[];
    /**
     * Hosts the plugins in this build declared and the author approved at
     * install, kept attributed rather than merged into {@link allowlist}: the
     * two are removed by different acts, and a merged list could not say which.
     */
    pluginAllowlist?: NetworkPluginAllowlistEntry[];
};

export type GameRuntimeSaveBridge = {
    write(
        id: string,
        savedGame: unknown,
        capture?: string,
        metadata?: unknown,
        /** What produced the save; omitted leaves the record unstamped. */
        compatibility?: SaveCompatibilityStamp,
        /** Seconds of play behind the save; omitted leaves the record without a reading. */
        playtimeSeconds?: number,
    ): Promise<void>;
    read(id: string): Promise<GameRuntimeSaveRecord | null>;
    listIds(): Promise<string[]>;
    /** Every slot's header, without any slot's game or capture. See `GameAppSaveStore.listHeaders`. */
    listHeaders(): Promise<GameRuntimeSaveHeader[]>;
    readPreview(id: string): Promise<string | null>;
    delete(id: string): Promise<{ deleted: boolean }>;
};

export type GameRuntimeSaveRecord = DevModeSaveRecord;

export type GameRuntimeSaveHeader = DevModeSaveHeader;

/** Unsolicited news about one sidecar, pushed on {@link GAME_RUNTIME_SIDECAR_MESSAGE_CHANNEL}. */
export type GameRuntimeSidecarMessage =
    | {
          kind: "event";
          pluginId: string;
          sidecarId: string;
          method: string;
          params: unknown;
      }
    | {
          kind: "exit";
          pluginId: string;
          sidecarId: string;
          code: number | null;
          signal: string | null;
      }
    | {
          /**
           * The host has stopped restarting this sidecar for the rest of the
           * process. Separate from `exit` because the two answer different
           * questions: an exit may still be followed by a restart, this never
           * is, and it is what flips `sidecar.available()` to false.
           */
          kind: "unavailable";
          pluginId: string;
          sidecarId: string;
          reason: string;
      };

/**
 * Child-process hosting, present only on shells that have child processes. The
 * web export omits it outright, which is what removes `app.game.sidecar` there.
 *
 * There is deliberately no `available()` here: the plugin API answers that
 * synchronously, and the pack the renderer already holds is the authority on
 * which sidecars this build shipped (plus the `unavailable` push above for the
 * ones the host has given up on). An async probe would only add a race.
 *
 * `pluginId` is passed by the caller and CANNOT be authenticated - every plugin
 * in the renderer shares one realm (see the note on the main-process handlers).
 * The real boundary is that the host only ever spawns what the pack declares.
 */
export type GameRuntimeSidecarBridge = {
    /** Spawn and hand-shake if needed. Idempotent; rejects if the sidecar cannot run. */
    start(pluginId: string, sidecarId: string): Promise<void>;
    stop(pluginId: string, sidecarId: string): Promise<void>;
    request(pluginId: string, sidecarId: string, method: string, params?: unknown): Promise<unknown>;
    notify(pluginId: string, sidecarId: string, method: string, params?: unknown): void;
    onEvent(
        pluginId: string,
        sidecarId: string,
        listener: (method: string, params: unknown) => void,
    ): () => void;
    onExit(
        pluginId: string,
        sidecarId: string,
        listener: (info: { code: number | null; signal: string | null }) => void,
    ): () => void;
    onUnavailable(
        listener: (info: { pluginId: string; sidecarId: string; reason: string }) => void,
    ): () => void;
};

export type GameRuntimePersistenceBridge = {
    getAll(): Promise<Record<string, unknown>>;
    getValue(key: string): Promise<unknown>;
    setValue(key: string, value: unknown): Promise<void>;
    removeValue(key: string): Promise<void>;
};

export type GameRuntimeNetworkBridge = {
    fetch(request: BlueprintNetworkFetchRequest): Promise<BlueprintNetworkFetchResult>;
};

/**
 * Moving the player's real cursor, for the Move Mouse family.
 *
 * Desktop only, and honestly so: the web export answers `unsupported` rather than emulating the
 * act, because a page cannot move the pointer and a drawn stand-in would be a different feature
 * wearing this one's name. Non-desktop builds are warned about at build time, so an author learns
 * it from the console rather than from a player.
 */
export type GameRuntimePointerBridge = {
    move(request: BlueprintPointerMoveRequest): Promise<BlueprintPointerMoveResult>;
};

export type GameRuntimeExternalLinkBridge = {
    open(request: BlueprintOpenExternalRequest): Promise<BlueprintOpenExternalResult>;
    /**
     * The same act on a plugin's behalf, decided against a different declaration.
     *
     * A separate method rather than an optional field on the request, because the two are separate
     * regimes and a single entry point taking "who is asking" would make the caller's word part of
     * how the project's own declaration is read. Here the plugin id selects *which* declaration
     * applies and can only ever select one that shipped: the far side looks the id up in
     * `pack.plugins[].manifest.contributes.externalLinks`, so an id naming nothing in the pack
     * declares nothing and an id naming another plugin reaches that plugin's approved patterns and
     * no further.
     */
    openForPlugin(
        pluginId: string,
        request: BlueprintOpenExternalRequest,
    ): Promise<BlueprintOpenExternalResult>;
};

/**
 * Carrying a playthrough between two editions of one title, for the Export/Import Progress nodes.
 *
 * Present on every shell, and satisfied differently by each: the desktop shells hand the act to
 * their main process, which owns the filesystem; the web export refuses, because a page has none
 * and pretending to have written would be the one answer worse than saying no.
 *
 * The renderer states what the playthrough holds and never where it goes. Which file is written is
 * decided by the process that writes it, from `pack.progressKey` - a caller that could name the
 * file could name another title's.
 */
export type GameRuntimeProgressBridge = {
    write(request: GameProgressExportRequest): Promise<GameProgressExportResult>;
    read(): Promise<GameProgressImportResult>;
};

/**
 * Whether this page is the one running the game.
 *
 * A shell that can be opened twice has to settle which copy runs, and on the web the question
 * cannot be avoided: two tabs of one export share a single IndexedDB, so persistent variables, read
 * text and every save become whichever tab wrote last. The desktop shells settle it in their main
 * process - a single-instance lock raises the window that is already open - and have nothing to say
 * here; the web export asks the browser for a lock and answers `taken` while another tab holds it.
 */
export type GameSessionClaim = "granted" | "taken";

/**
 * Whether what this shell writes stays written.
 *
 * A desktop game owns files in its user-data directory and nothing takes them away. A page is a
 * guest: a browser under storage pressure may evict a site's data whole, saves included, unless the
 * site has been granted persistence. `unknown` is a browser that will not answer the question,
 * which is not the same as a refusal.
 */
export type GameStorageDurability = "durable" | "evictable" | "unknown";

/**
 * Set the menu bar, and hear which item was picked.
 *
 * The model is already resolved - labels, ticks and grey-outs (see `@shared/types/gameMenu`) - so
 * the shell decides nothing about what the menu says. `set` with an empty model takes the bar away.
 */
export type GameRuntimeMenuBridge = {
    set(model: GameMenuModel): Promise<void>;
    /** Subscribe to picks. Returns an unsubscribe function. */
    onCommand(listener: (itemId: string) => void): () => void;
};

/**
 * Where the story had got to, as the crash screen is able to state it.
 *
 * Names rather than ids wherever a name exists: the reader is the author, opening the file in a
 * text editor. The row keeps its id because it has no name of its own and because that id is what
 * finds the line in the project.
 *
 * Null when nothing was running - a failure during boot, or a page the shell drew after the display
 * process died, which knows nothing about the run that ended with it.
 */
export type GameCrashStoryPosition = {
    storyName: string;
    sceneName: string;
    rowId?: string;
};

/**
 * What only the page can say about a crash, on its way to the file the player sends.
 *
 * Everything else in that file - the build, the machine, the log - is known to the process that
 * writes it, and is deliberately not stated here: a renderer that has just stopped drawing is the
 * worst available source for facts something else already holds.
 */
export type GameCrashReportRequest = {
    /** The failure as the crash screen has it, stack included. */
    details: string;
    /**
     * The language the crash screen was drawn in: the game's, resolved to one of Studio's catalogues,
     * or the machine's when no game language was known (`src/runtime/renderer/shellLocale.ts`).
     */
    language: string;
    /** Where the story had got to, or null when nothing was running. */
    story: GameCrashStoryPosition | null;
};

/**
 * Whether the report was written, and where it went.
 *
 * `path` so the screen can name the file it just made; the message on failure so the player can
 * repeat it to whoever they are talking to. Neither outcome changes anything else on that screen -
 * the failure, the copy button and the log path stand whatever this answers.
 */
export type GameCrashReportResult =
    | { outcome: "written"; path: string }
    | { outcome: "failed"; error: string };

export type GameRuntimePreloadBridge = {
    readPack(): Promise<GameRuntimePackV1>;
    assetUrl(assetId: string): string;
    /**
     * How the host asked for this run. Absent on the desktop and web shells, which always open the
     * entry surface; NarraLeaf Player sets it from its own launch menu.
     */
    launchOptions?: GameRuntimeLaunchOptions;
    /**
     * Resolve a pack plugin runtime entry (`GameRuntimePackPluginEntry.
     * entryRelativePath`) to a loadable URL. Each shell maps it onto its own
     * transport (custom protocol on desktop, a relative URL on the web), so
     * the renderer never hardcodes a scheme.
     */
    pluginEntryUrl(entryRelativePath: string): string;
    log(level: "info" | "warning" | "error", message: string): void;
    close(): Promise<void>;
    /**
     * End this shell and bring it straight back at boot.
     *
     * Asked for when the game cannot be corrected in place - today, a language changed while a
     * playthrough was running, which invalidates the text already drawn, the backlog holding it,
     * the voice under it and the assets held for the scene. The run is parked in a save first and
     * loaded back by the boot that follows; see the renderer's `localeRestart`.
     *
     * Every shell can do this honestly, which is why it sits beside {@link close} rather than
     * behind {@link capabilities}: the desktop shell relaunches its process, and the web export
     * reloads its page, which for a shell that IS a page is the same act.
     */
    restart(): Promise<void>;
    /**
     * Keep the display awake, or let it sleep again.
     *
     * Asked for while the story advances on its own: auto mode plays for an hour without a single
     * input, and neither the animation nor the audio a page draws resets the system's idle timer,
     * so the screen blanks mid-scene. Every shell can do this honestly - the desktop shell takes a
     * platform display block, the web export borrows the browser's screen wake lock - which is why
     * it sits here rather than behind {@link capabilities}.
     *
     * Nothing waits on it: the display is not something a game can fail at, and a shell that could
     * not take the block plays exactly as before.
     */
    setDisplayAwake(awake: boolean): void;
    getFullscreen(): Promise<boolean>;
    setFullscreen(fullscreen: boolean): Promise<void>;
    /**
     * The stage's size, as a multiple of the size the game was drawn at.
     *
     * Any multiple, not only the ones `app.window` offers: that list is what a configuration screen
     * is built from, not a limit on what a game may ask for. The screen and the window minimum are
     * the only bounds, and neither is policy - a window larger than the desktop is one the player
     * cannot use.
     *
     * Inert on a shell with no window of its own to size, which says so through
     * {@link capabilities}.`windowScale` rather than by refusing: what an author must not build is a
     * size row that appears and does nothing, and the list they build it from is empty there.
     */
    getWindowScale(): Promise<number>;
    setWindowScale(scale: number): Promise<void>;
    /**
     * The sizes worth offering the player, measured against the display the window is on.
     *
     * The shell's answer rather than the project's: which multiples of the design size fit depends
     * on the screen in front of the player, and only the running game can see it. Empty on a shell
     * with no window of its own to size, which is what a configuration screen draws no size row
     * from - see {@link capabilities}.`windowScale`.
     */
    getWindowScaleOptions(): Promise<number[]>;
    /**
     * The same size, in pixels.
     *
     * Beside the multiple rather than instead of it: a multiple is what keeps the stage on whole
     * pixels of the art it was drawn at, and pixels are what an author reaches for when the size
     * comes from somewhere else - a remembered value, a display the game measured, a number a
     * player typed. Both land in the same place.
     */
    getWindowSize(): Promise<{ width: number; height: number }>;
    setWindowSize(width: number, height: number): Promise<void>;
    /** Subscribe to window fullscreen transitions. Returns an unsubscribe function. */
    onFullscreenChanged(listener: (isFullscreen: boolean) => void): () => void;
    /**
     * Whether this shell's window is the one the player is working in.
     *
     * Every shell answers honestly and differently: a desktop window asks the process that owns it,
     * and a page asks whether it is visible and has focus. Which is why this is here rather than
     * behind {@link capabilities} - nobody has to fake it.
     */
    isWindowFocused(): Promise<boolean>;
    /** Subscribe to that changing. Returns an unsubscribe function. */
    onWindowFocusChanged(listener: (isFocused: boolean) => void): () => void;
    /**
     * Write a picture of the frame the player is looking at, and say where it went.
     *
     * Absent behaviour rather than an absent method, reported through {@link capabilities}.
     * `screenshot`: the desktop shell captures its window and writes beside the player's saves; the
     * web export can do neither and answers a `failed` result the graph branches on. The caller
     * never names the file - see `@shared/types/blueprint/screenshot`.
     */
    saveScreenshot(): Promise<BlueprintScreenshotResult>;
    /** Show the player the folder those go in. Inert on the same shell, for the same reason. */
    openScreenshotsFolder(): Promise<BlueprintOpenScreenshotsResult>;
    /**
     * A save's picture of the stage, read back from the compositor by the main process: a JPEG data
     * URL fitted to the request, or null when the window gave no frame. See
     * `@shared/utils/stageCapture`.
     *
     * Absent on the web export, and absence is the whole signal: a page cannot read its own window
     * back, so the game draws the picture itself there, as it does on a preload that predates this.
     */
    captureStage?(request: StageCaptureRequest): Promise<string | null>;
    /**
     * Write one file about the crash the player is looking at, and show it to them.
     *
     * The last step of a crash screen that already showed the failure, offered a copy button and
     * named the log: the player had a folder path and a clipboard, and the author got whatever they
     * managed to paste. This produces the single file they can send instead - the log, plus what the
     * shell knows about the build it came from.
     *
     * Absent on the web export, and absence is the whole signal: a page has no log file to gather
     * and nowhere to leave one, so the crash screen draws no button there rather than a button that
     * apologises. Absent, too, wherever the preload never ran - which is the case the rest of that
     * screen is built to survive, and why nothing else on it depends on this.
     *
     * Nothing about the file is decided by the caller. The path, the contents and what is left out
     * of them belong to the process that writes it; see `runtime/main/crashReport`.
     */
    saveCrashReport?(request: GameCrashReportRequest): Promise<GameCrashReportResult>;
    /**
     * Register a handler consulted when the user asks to close the window. The main process holds
     * the close open until every registered handler resolves, and closes only if all of them
     * answered `true` — any single `false` cancels it. Handlers accumulate rather than replace, so
     * the game's blueprint decider and passive observers (runtime plugins) can coexist; a handler
     * that only wants to watch returns `true`. Returns an unsubscribe fn.
     */
    onCloseRequested(listener: () => boolean | Promise<boolean>): () => void;
    /**
     * What this shell can actually back, where the contract's own shape cannot say so. Every method
     * above exists on every shell; `closeRequested` is the case where one of them is inert (a page
     * cannot reliably intercept a tab closing), and a caller that gates on it must be told rather
     * than left registering a handler that never runs.
     */
    capabilities: {
        /** Whether {@link onCloseRequested} can ever fire. False on the web export. */
        closeRequested: boolean;
        /**
         * Whether this shell has a window whose size it can set. False on the web export, where the
         * page is the window and no script may resize it.
         */
        windowScale: boolean;
        /**
         * Whether {@link saveScreenshot} can ever write a file. False on the web export, which has
         * no window to picture and nowhere to leave one; a game reads the absence and offers no
         * screenshot button there rather than offering one that apologises.
         */
        screenshot: boolean;
    };
    /**
     * Claim this shell's one game session, before the game reads or writes anything.
     *
     * Absent on the desktop shells, where the main process has already refused to start a second
     * copy by the time a renderer exists - and an absent method is granted, which is also what a
     * game packaged before this existed gets. The web export answers `taken` while another tab of
     * the same export holds the session, and the renderer then draws the screen saying so instead
     * of booting a second game onto the first one's saves.
     */
    claimSession?(): Promise<GameSessionClaim>;
    /**
     * Whether saves written by this shell stay written.
     *
     * The one answer the shell has and the game cannot work out for itself, and the author is who
     * decides what to do with it - a page whose storage the browser may reclaim is still a page the
     * player can finish a game on, so this states the fact rather than acting on it. Read by the
     * `Check Storage Durability` node.
     *
     * The desktop shells answer `durable`: their saves are files in a user-data directory that
     * nothing else reclaims. The web export answers what the browser told it when the page asked
     * for persistent storage.
     */
    storageDurability(): Promise<GameStorageDurability>;
    save: GameRuntimeSaveBridge;
    persistence: GameRuntimePersistenceBridge;
    /**
     * One Fetch node request.
     *
     * Present on every shell, and satisfied differently by each - the desktop shell hands it to the
     * main process (no CORS, and the only place `network.allowHttp` can be enforced), the web export
     * uses the browser's own `fetch`. Unlike {@link sidecar} there is no honest absence here: a page
     * can make an HTTP request, so a web build that omitted this would be refusing something it can
     * do.
     */
    network: GameRuntimeNetworkBridge;
    /**
     * One Open Link node request.
     *
     * Present on every shell, and decided differently by each - the desktop shell hands it to the
     * main process, which re-reads the pack and calls the platform opener; the web export decides
     * in the page, because a page is all there is. What every shell shares is the decision itself:
     * only an address the pack declares is opened, and the check is made where the act happens.
     */
    externalLink: GameRuntimeExternalLinkBridge;
    /** The Move Mouse family's request. Present on every shell; the web one always declines. */
    pointer: GameRuntimePointerBridge;
    /**
     * One Export/Import Progress node request.
     *
     * Present on every shell, unlike {@link sidecar}: a web export genuinely cannot do this, but it
     * has to SAY so on the node's failure branch rather than have the field disappear - an author
     * whose page silently lost the node would ship a button that does nothing.
     */
    progress: GameRuntimeProgressBridge;
    /**
     * Absent on shells with no child processes (the web export). Absence is the
     * whole signal - the runtime plugin host passes no sidecar backend when this
     * is missing, and `app.game.sidecar` then does not exist for plugins.
     */
    sidecar?: GameRuntimeSidecarBridge;
    /**
     * The window's own menu bar, on shells that have window chrome to hang one from.
     *
     * Absent on the web export, and absence is the whole signal here too: a page has no menu bar to
     * own, so `app.game.menu` simply does not exist for plugins there rather than existing and
     * doing nothing. Dev Mode omits it for a different reason - that window is Studio's, with
     * Studio's own menu on it - which is why the capability is checked and not assumed.
     */
    menu?: GameRuntimeMenuBridge;
    /**
     * What this game's processes hold in memory, as the operating system counts it - see
     * `@shared/types/gameProcessMemory` for why the main process is the one that has to answer.
     *
     * Absent on the web export, which is one tab of somebody else's browser and has no processes of
     * its own to count; `app.game.process` then does not exist for plugins there.
     */
    processMemory?: () => Promise<GameProcessMemoryReading>;
};

declare global {
    interface Window {
        [GAME_RUNTIME_BRIDGE_KEY]?: GameRuntimePreloadBridge;
    }
}
