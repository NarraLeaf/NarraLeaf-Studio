import { GAME_BUILD_FORMATS_BY_PLATFORM, type GameBuildPlatform } from "@shared/types/gameBuild";
import type { StoryBlock } from "@shared/types/story";
import { AssetType } from "../../workspace/services/assets/assetTypes";
import type { LintAlphaProbe, LintAssetEntry, LintContext } from "../context";
import type { LintFinding, LintRule } from "../types";
import { isKnownUnused } from "./assets";
import { blockTarget, eachScene, liveBlocks, storyLocation, type SceneCursor } from "./story";

/**
 * `portability` - what breaks when the project moves to another filesystem or ships to another
 * platform. Every rule here is about a machine the author is not sitting at, and about a failure
 * they therefore cannot reproduce by looking.
 *
 * `portability/media-format` reads an asset's file name for its container: a format one of the
 * selected platforms cannot play is a game that runs silent or blank there.
 *
 * Deliberately not here: checks on an asset's *name* as a file name - characters Windows refuses,
 * reserved names like `CON`, two names that differ only by letter case. Assets are written to every
 * build, preview and package under their id, never under their name, so none of those can break a
 * build or lose a file; the Assets panel's Export… is the one place a name becomes a file name, and it
 * replaces the characters it cannot write and numbers a second file of the same name.
 *
 * `portability/vfx-alpha` is the odd one and is worth knowing about before adding a fourth: it is
 * keyed on a **story row** rather than on an asset, because the same clip is correct or ruinous
 * depending on how the row says it composites. A rule that reported the file alone would be wrong
 * about half the projects that hold one.
 *
 * Deliberately not here: non-ASCII names. Chinese file names are normal in this product, every
 * filesystem this ships to stores them, and flagging them would be pure noise.
 */

/**
 * The name as it will be written to disk.
 *
 * `name` normally already carries the extension - renaming re-derives `ext` from the name's last dot
 * segment - so `ext` is appended only when it is not already there. Records that predate that rule
 * (or a remote asset whose URL had no filename) are the case the append covers.
 *
 */
export function assetFileName(asset: Pick<LintAssetEntry, "name" | "ext">): string {
    const name = asset.name;
    const ext = asset.ext?.trim().replace(/^\./, "");
    if (!ext) {
        return name;
    }
    return name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? name : `${name}.${ext}`;
}

/** Lower-cased extension, from the record if it has one and from the name if it does not. */
function assetExtension(asset: Pick<LintAssetEntry, "name" | "ext">): string {
    const recorded = asset.ext?.trim().replace(/^\./, "");
    if (recorded) {
        return recorded.toLowerCase();
    }
    const name = asset.name.trim();
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * Every build platform, read off the shared per-platform format table rather than spelled out again
 * here. That table is a `Record<GameBuildPlatform, ...>`, so the day the union grows the compiler
 * makes someone extend it and this list follows for free; a second hand-written copy would go stale
 * in silence, and for this rule stale means a format that quietly stops being reported on the new
 * platform. The assertion only restores what the `Record` key type already guarantees and
 * `Object.keys` throws away.
 */
const EVERY_BUILD_PLATFORM = Object.keys(GAME_BUILD_FORMATS_BY_PLATFORM) as readonly GameBuildPlatform[];

/**
 * How far a file falls short on the targets that cannot play it.
 *
 * `someSafari` is a file most players hear and some do not: older versions of Safari lack the
 * container and current ones have it. `never` is one no player gets, whatever they run. An author
 * told the first in the words of the second re-encodes a soundtrack believing the web build is mute.
 */
export type MediaFormatGap = "someSafari" | "never";

type MediaFormatEntry = { platforms: readonly GameBuildPlatform[]; gap: MediaFormatGap };

const OGG_AUDIO: MediaFormatEntry = { platforms: ["web", "ios"], gap: "someSafari" };
const OGG_VIDEO: MediaFormatEntry = { platforms: EVERY_BUILD_PLATFORM, gap: "never" };

/**
 * Containers a *selected* build target cannot play, per target.
 *
 * Conservative by construction, because a false positive here tells an author to re-encode a file
 * that plays fine. Two things decide what is on the table:
 *
 *  - **The engine behind each target.** `windows` / `macos` / `linux` are Chromium inside Electron
 *    and `android` is a system WebView, also Chromium; `web` is a browser the author does not
 *    choose, and `ios` is WKWebView, which is Safari's engine with no way to add a codec. Chromium
 *    is *not* a superset of everything here - it ships no Theora decoder either - so the desktop
 *    targets are no longer omitted wholesale the way they were when this table held only Ogg audio
 *    and WebM.
 *  - **A version floor.** This project's floor is iOS 17.4, and its re-encode target is VP9 video
 *    plus Vorbis audio in WebM. A format Safari gained at or below that floor plays for everyone
 *    the project can ship to, and listing it would be the false positive described above.
 *
 * What the floor already removed: `.webm` and `.weba` were on this table until 2026-08 and should
 * not come back. Safari 17.4 (2024-03-05) made WebM "fully supported everywhere" - VP8 *and* VP9 on
 * iOS and iPadOS, where before only VP8 in WebRTC worked - and brought Vorbis to iOS 17.4,
 * iPadOS 17.4 and visionOS 1.1. At a 17.4 floor no selectable target is left that cannot play them.
 * <https://webkit.org/blog/15063/webkit-features-in-safari-17-4/>
 *
 * Re-confirmed on hardware 2026-08-18: an opaque VP9/Vorbis WebM - this project's own transcode
 * target - plays on iOS 18.7 and macOS Safari 26.3, and `canPlayType` answers `"probably"` there.
 * The one thing WebKit does *not* carry is a WebM's **alpha channel**: it decodes such a file and
 * composites the RGB plane opaquely, VP9 and VP8 alike, where Chromium honours the transparency.
 * That is deliberately not a row here and must not become one - this rule reports files that will
 * not play, and those files play. It is a compositing question, and it is answered as one, by
 * `portability/vfx-alpha` below and on the `blendMode` field of the `vfx` payload in
 * `@shared/types/story/document.ts`.
 *
 * This table is keyed by **extension, and the extension is not the real criterion**: what plays is
 * the codec inside the container. The same `.mp4` plays when it carries H.264 and comes out as a
 * black rectangle with sound when it carries HEVC - measured, not assumed - and this rule cannot
 * tell those two files apart, because it never opens one. Reading the codecs out of the container
 * and judging on those is a later milestone; until it lands, only containers whose answer holds for
 * every codec anyone actually ships inside them belong here.
 */
const UNPLAYABLE_EXTENSIONS: Readonly<Record<string, MediaFormatEntry>> = {
    // Ogg *audio*, all three spellings. Not the codecs: Safari decodes both Vorbis and Opus. The
    // container is what arrived late - WebKit added "Ogg container support for both Opus and Vorbis
    // audio" in Safari 18.4 (2025-03), on macOS 15.4, iOS 18.4, iPadOS 18.4 and visionOS 2.4. That
    // is above this project's iOS 17.4 floor, so a phone sitting at the floor still gets silence,
    // and these stay flagged for the two Safari-engine targets - only those two, since every
    // Chromium target demuxes Ogg fine.
    // <https://webkit.org/blog/16574/webkit-features-in-safari-18-4/>
    ogg: OGG_AUDIO,
    oga: OGG_AUDIO,
    opus: OGG_AUDIO,
    // Ogg *video*: `.ogv`, plus `.ogm` and `.ogx`, three conventional names for one container. These
    // name every platform because the failure is Theora, which neither WebKit nor Chromium decodes.
    // Measured on this repo's Electron 38.8.6 / Chromium 140 against a real ffmpeg-produced sample:
    // the file loads and its Vorbis track plays, while the video track reports 0x0 and never decodes
    // a frame - a desktop build is a black screen with sound, exactly like the Safari one.
    // `canPlayType('video/ogg; codecs="theora"')` answers with the empty string there too.
    ogv: OGG_VIDEO,
    ogm: OGG_VIDEO,
    ogx: OGG_VIDEO,
};

const MEDIA_ASSET_TYPES: ReadonlySet<AssetType> = new Set([AssetType.Audio, AssetType.Video]);

/** A media file some platforms cannot play, and on which of them. */
type UnplayableMedia = { asset: LintAssetEntry; platforms: GameBuildPlatform[]; gap: MediaFormatGap };

/**
 * The project's media that some of `platforms` cannot play.
 *
 * Only what a build would carry. A file nothing uses is left out of the package, so no player can
 * fail to hear it, and an author told to re-encode one does work that changes no game.
 */
function findUnplayableMedia(
    ctx: Pick<LintContext, "assets" | "referencedAssetIds" | "assetIndex">,
    platforms: readonly GameBuildPlatform[],
): UnplayableMedia[] {
    const selected = new Set(platforms);
    return ctx.assets.flatMap(asset => {
        const entry = MEDIA_ASSET_TYPES.has(asset.type) ? UNPLAYABLE_EXTENSIONS[assetExtension(asset)] : undefined;
        const affected = entry?.platforms.filter(platform => selected.has(platform)) ?? [];
        return entry && affected.length > 0 && !isKnownUnused(ctx, asset)
            ? [{ asset, platforms: affected, gap: entry.gap }]
            : [];
    });
}

/**
 * What the project's content comes up short on, for every platform a build can target at once.
 *
 * The sweep judges the platforms of the most recent build, so it has nothing to say about one the
 * author is ticking for the first time - and the build dialog is the only moment they can be told
 * before the build is made. It reads this once and narrows it to the ticked platforms as they change.
 */
export type PlatformGaps = {
    media: readonly UnplayableMedia[];
    overlays: readonly OpaqueOverlay[];
};

export const NO_PLATFORM_GAPS: PlatformGaps = { media: [], overlays: [] };

/** Read {@link PlatformGaps} off a sweep's context. A rule the project turned off finds nothing here either. */
export async function findPlatformGaps(ctx: LintContext): Promise<PlatformGaps> {
    const checks = (rule: LintFinding["ruleId"]) => ctx.config.severities[rule] !== "off";
    return {
        media: checks("portability/media-format") ? findUnplayableMedia(ctx, EVERY_BUILD_PLATFORM) : [],
        overlays: checks("portability/vfx-alpha") ? await findOpaqueOverlays(ctx, EVERY_BUILD_PLATFORM) : [],
    };
}

/** The part of `gaps` that a build for `platforms` runs into. */
export function platformGapsFor(gaps: PlatformGaps, platforms: readonly GameBuildPlatform[]): PlatformGaps {
    const narrow = <Gap extends { platforms: GameBuildPlatform[] }>(list: readonly Gap[]): Gap[] =>
        list.flatMap(gap => {
            const affected = gap.platforms.filter(platform => platforms.includes(platform));
            return affected.length > 0 ? [{ ...gap, platforms: affected }] : [];
        });
    return { media: narrow(gaps.media), overlays: narrow(gaps.overlays) };
}

/**
 * The two targets whose engine is WebKit, and the only two that discard a WebM's alpha channel.
 *
 * `ios` is WKWebView, which is Safari's engine with no way to add a codec or to change how it
 * composites; `web` is whatever browser the player brings, so it covers every Safari user the build
 * will ever have. The other four are Chromium - Electron on the three desktops, a system WebView on
 * Android - and honour the alpha.
 *
 * Measured 2026-08-18 on iOS 18.7 / Safari 26.3 against a Chrome 151 control: the identical VP9
 * file kept ~98% of a known background under Chromium and none of it under WebKit, so the file is
 * correct and the difference belongs to the engine.
 */
const ALPHA_DISCARDING_PLATFORMS: readonly GameBuildPlatform[] = ["ios", "web"];

/** An overlay row whose clip loses its transparency on some platforms, and on which of them. */
type OpaqueOverlay = SceneCursor & { block: StoryBlock; asset: LintAssetEntry; platforms: GameBuildPlatform[] };

/**
 * The project's overlay rows that would cover the stage on some of `platforms`.
 *
 * `portability/vfx-alpha` says why each of the narrowings below is there.
 */
async function findOpaqueOverlays(
    ctx: LintContext,
    platforms: readonly GameBuildPlatform[],
): Promise<OpaqueOverlay[]> {
    const affected = ALPHA_DISCARDING_PLATFORMS.filter(platform => platforms.includes(platform));
    if (affected.length === 0) {
        return [];
    }
    const assetsById = new Map(ctx.assets.map(asset => [asset.id, asset]));
    // One probe per clip rather than per row: an overlay reused across a chapter is one
    // file, and the answer is a property of its bytes.
    const probed = new Map<string, LintAlphaProbe>();
    const overlays: OpaqueOverlay[] = [];

    for (const { entry, scene } of eachScene(ctx)) {
        for (const block of liveBlocks(scene)) {
            if (block.kind !== "action" || block.payload.action !== "vfx") {
                continue;
            }
            const payload = block.payload;
            // Only the row that creates an overlay carries a clip and a blend mode; a later
            // `/hide petals` cannot change how it composites and has neither field.
            if (payload.operation !== "create" || !payload.assetId) {
                continue;
            }
            if ((payload.blendMode ?? "normal") !== "normal") {
                continue;
            }
            const asset = assetsById.get(payload.assetId);
            // A row pointing at nothing is `assets/missing`'s finding. Reporting one row
            // twice for two unrelated reasons helps nobody.
            if (!asset || asset.type !== AssetType.Video) {
                continue;
            }
            let probe = probed.get(payload.assetId);
            if (!probe) {
                probe = await ctx.io.probeVideoAlpha(payload.assetId);
                probed.set(payload.assetId, probe);
            }
            if (probe.ok && probe.carriesAlpha) {
                overlays.push({ entry, scene, block, asset, platforms: affected });
            }
        }
    }
    return overlays;
}

/**
 * The `{platform}` of a finding: the platforms' display names, which every locale writes the same
 * way, joined the way the reader's locale writes a list.
 *
 * The ids stay in `messageParams` as the fallback a renderer without the keys would print. A
 * sentence carrying them (`web, ios`) reads as an internal value - lower-case, English-joined - in
 * the middle of a Chinese or Japanese message.
 */
function platformParams(platforms: readonly GameBuildPlatform[]): Pick<LintFinding, "messageParams" | "messageParamKeys"> {
    return {
        messageParams: { platform: platforms.join(", ") },
        messageParamKeys: { platform: platforms.map(platform => `build.platform.${platform}` as const) },
    };
}

function portabilityFinding(
    ruleId: LintFinding["ruleId"],
    messageKey: LintFinding["messageKey"],
    asset: LintAssetEntry,
    platforms: readonly GameBuildPlatform[],
): LintFinding {
    const params = platformParams(platforms);
    return {
        ruleId,
        messageKey,
        messageParams: { asset: assetFileName(asset), ...params.messageParams },
        messageParamKeys: params.messageParamKeys,
        location: { kind: "asset", assetId: asset.id, assetName: assetFileName(asset) || asset.id },
        target: { kind: "asset", assetId: asset.id, assetType: asset.type },
    };
}

export const PORTABILITY_LINT_RULES: readonly LintRule[] = [
    {
        id: "portability/media-format",
        category: "portability",
        defaultSeverity: "warning",
        slug: "portabilityMediaFormat",
        /**
         * A media container a *selected* build target cannot play. See {@link UNPLAYABLE_EXTENSIONS}
         * for the table and its justification.
         *
         * The empty-`buildPlatforms` guard is not an optimisation: a project that has never been
         * configured for a build has said nothing about where it ships, and guessing "probably web"
         * would hand an author who only ever builds for Windows a list of files to re-encode for a
         * platform they do not target. Silence is the honest answer to a question nobody asked.
         *
         * One finding per asset, with the affected targets listed in the message rather than one
         * finding per (asset, target): the author's action is the same single re-encode either way,
         * and two identical rows differing only by platform name is a worse report.
         */
        run(ctx) {
            if (ctx.buildPlatforms.length === 0) {
                return [];
            }
            return findUnplayableMedia(ctx, ctx.buildPlatforms).map(({ asset, platforms, gap }) =>
                portabilityFinding(
                    "portability/media-format",
                    gap === "someSafari"
                        ? "lint.rule.portabilityMediaFormat.messageSomeSafari"
                        : "lint.rule.portabilityMediaFormat.message",
                    asset,
                    platforms,
                ),
            );
        },
    },
    {
        id: "portability/vfx-alpha",
        category: "portability",
        defaultSeverity: "error",
        slug: "portabilityVfxAlpha",
        /**
         * An ambience overlay whose clip carries transparency the shipped player will not honour.
         *
         * WebKit decodes a WebM carrying an alpha channel and then composites its RGB plane
         * opaquely, discarding the transparency - VP9 and VP8 alike. The clip still *plays*, which
         * is why this is not a `portability/media-format` row and why {@link UNPLAYABLE_EXTENSIONS}
         * must not grow one: what fails is the compositing, not the playback. Composited `normal`,
         * the result is the overlay's whole frame painted over the stage, so a scene that read as
         * falling petals on the authoring machine is a full-screen rectangle on an iPhone.
         *
         * **An error rather than a warning.** The criterion is whether the shipped product deviates
         * severely from what the author wrote, and a stage covered by an opaque rectangle is about
         * as far from "petals drift past" as this product gets. Nor can the author discover it:
         * every machine Studio runs on is Chromium, so the overlay is correct in the editor, in
         * preview, and in the desktop build they test.
         *
         * ## Three narrowings, and each is what keeps this silent on a healthy project
         *
         *  - **Only when a WebKit target is selected.** The same reasoning
         *    `portability/media-format` gives for its empty-`buildPlatforms` guard: a project that
         *    has said nothing about where it ships is not asking, and one shipping to Windows alone
         *    genuinely does not have this problem.
         *  - **Only rows that composite with `normal`.** Blend mode is not a preference here, it is
         *    the author's statement of which production route the clip came down, and the two that
         *    name a route (`screen` on black, `multiply` on white) put the clip's own background
         *    where the blend cancels it - so an alpha channel those rows never relied on can go
         *    without the picture changing. `normal` is the one that turns discarded alpha into a
         *    rectangle. Absent counts as `normal`: that is what the inspector shows and what CSS
         *    does with the property unset.
         *  - **Only clips the author brought.** A `seed` overlay is produced by the weather bake,
         *    which has no alpha channel by construction and says so where it is built (see
         *    `@shared/weather/field.ts`). Probing one would spawn a process to re-confirm something
         *    this repository already decided.
         *
         * ## What it cannot know
         *
         * The probe reports whether the file *has* an alpha channel, never whether anything in it
         * is actually transparent - a clip exported as RGBA with every pixel opaque reads the same
         * here and renders identically on all six targets. Telling those apart would mean decoding
         * frames. The finding stands anyway: on a row compositing with `normal`, an alpha channel
         * is either doing damage or is dead weight in the shipped bytes, and one re-encode answers
         * both.
         *
         * A probe that did not answer is never spent as a verdict. No ffprobe on this host is the
         * common way that happens, and it says nothing whatever about the file.
         */
        async run(ctx) {
            return (await findOpaqueOverlays(ctx, ctx.buildPlatforms)).map(({ entry, scene, block, asset, platforms }) => {
                const params = platformParams(platforms);
                return {
                    ruleId: "portability/vfx-alpha",
                    messageKey: "lint.rule.portabilityVfxAlpha.message",
                    messageParams: { asset: assetFileName(asset), ...params.messageParams },
                    messageParamKeys: params.messageParamKeys,
                    location: storyLocation(entry, scene, block.id),
                    target: blockTarget(entry, scene, block.id),
                };
            });
        },
    },
];
