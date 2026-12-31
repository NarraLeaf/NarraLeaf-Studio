import { UI_FRAME_ELEMENT_TYPE, getUIFrameWidgetProps } from "@shared/types/ui-editor/frame";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import { getUIComponentLink } from "@shared/types/ui-editor/document";
import type { GameRuntimeAssetManifestEntry } from "@shared/types/gameRuntime";
import type { AssetVariantMap } from "@shared/types/assetSet";
import { UI_ASSET_ID_PROPERTY_NAMES } from "@shared/build/uiAssetSlots";
import { blueprintDocumentGraphs } from "@shared/build/blueprintAssetSets";
import { forEachBlueprintAssetSlot, type BlueprintAssetSlotKind } from "@shared/build/blueprintAssetSlots";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import { GameTimelineName, gameTimelineNow, recordGameSpan } from "./app/gameTimeline";

/**
 * What an interface needs before it can be shown, and warming it.
 *
 * One walk and one set of warmers for both places a game is drawn. The packaged game asks through
 * `src/runtime/renderer/surfaceResourcePreload.ts` with its pack; a Dev Mode window asks with its
 * bundle. Each hands in the two things only it knows: where an asset's bytes are, and the font
 * registry its own widgets read - a typeface warmed into any other registry is a typeface every text
 * widget then loads again.
 *
 * The walk has to be one. If Dev Mode waited on a different set than the shipped game warms, an
 * author would watch a title screen arrive complete and ship one that pops in, or the reverse.
 */

export const SURFACE_WARMUP_TIMEOUT_MS = 10_000;

/**
 * Everything the walk reads, and nothing that says which runtime is asking.
 *
 * `manifestIds` is the set of ids the build says exist, or null when there is nothing to check
 * against - a protected build ships no manifest, and a Dev Mode window has the project itself.
 */
export type SurfaceWarmupSource = {
    uidoc: UIDocument;
    /** The project's default font stack, which no widget names and every text widget inherits. */
    fontAssetIds: readonly string[];
    /**
     * The letterbox picture, which no surface names and which is on screen with the first one -
     * beside it, on any screen of another shape. Absent reads as none.
     */
    letterboxAssetIds?: readonly string[];
    manifestIds: Set<string> | null;
    /**
     * The blueprints the interface runs, whose graphs name assets the UI document never mentions.
     * Absent where a caller only warms what a screen draws, which is all a single surface needs.
     */
    blueprintDocument?: BlueprintDocument;
};

/**
 * What a caller can say about an asset's kind: the three fields a pack's manifest carries for it.
 * A Dev Mode window answers `type` alone, from the library.
 */
export type SurfaceWarmupKindHint = Pick<GameRuntimeAssetManifestEntry, "type" | "ext" | "mimeType">;

/** Register a typeface in the registry this runtime's widgets read. */
export type SurfaceWarmupFontLoader = (assetId: string, url: string) => Promise<unknown>;

export type RuntimeSurfacePreloadResult = {
    assetIds: string[];
    firstSurfaceAssetIds: string[];
    loaded: number;
    firstSurfaceLoaded: number;
    failed: string[];
    firstSurfaceFailed: string[];
    firstSurfaceComplete: boolean;
    timedOut: boolean;
};

type CollectContext = {
    document: UIDocument;
    manifestIds: Set<string> | null;
    assetIds: Set<string>;
    visitedSurfaces: Set<string>;
    visitedElements: Set<string>;
    visitedComponents: Set<string>;
};

/**
 * The ids one record actually fetches, given the id it stores.
 *
 * A record that names an asset set keeps the set id in its props and carries the build's answer
 * beside it (`assetVariants`). The set id names no bytes - fetching it is a guaranteed miss, and in
 * a protected build, where there is no manifest to filter against, a miss that reaches the failure
 * log. What the record can fetch is its members.
 *
 * **Every** member, not the one the current language resolves to: the language button on a title
 * screen changes languages without restarting, so a preload keyed to the language at load would
 * leave the picture the player just switched to arriving late. A runtime axis ships all of its
 * variants for exactly this reason.
 */
function fetchableAssetIds(assetId: string, variants: AssetVariantMap | undefined): string[] {
    const map = variants?.[assetId];
    return map ? [...new Set(Object.values(map))] : [assetId];
}

function addAssetId(ctx: CollectContext, value: unknown, variants?: AssetVariantMap): void {
    const stored = typeof value === "string" ? value.trim() : "";
    if (!stored) {
        return;
    }
    for (const assetId of fetchableAssetIds(stored, variants)) {
        addResolvedAssetId(ctx, assetId);
    }
}

function addResolvedAssetId(ctx: CollectContext, assetId: string): void {
    // A null set means the pack ships no manifest to check against (a protected build), so the
    // property name is the only evidence that a string is an asset id - which is what it was here
    // anyway: this walk is keyed on exact property names, and the manifest check only ever caught
    // references to assets that had been removed. Those now fail their own fetch instead, which
    // costs one 404 and reports through the same failure list.
    // A protected pack has no manifest to filter out CSS-only font stacks.
    if (assetId.startsWith("builtin:font:") || (ctx.manifestIds && !ctx.manifestIds.has(assetId))) {
        return;
    }
    ctx.assetIds.add(assetId);
}

/**
 * Literal property names that hold a library asset id.
 *
 * The build's own walk over the same documents (`@shared/build/uiAssetSlots`) publishes this list,
 * and reading it from there rather than keeping a copy is the point: a name only this walk knows is
 * an asset the shipped game fetches and no build ever resolves, and a name only the build knows is
 * an asset resolved into a package nothing preloads. Both failures are silent.
 */
const ASSET_ID_PROPERTY_NAMES = UI_ASSET_ID_PROPERTY_NAMES;

function collectAssetIdsFromValue(
    ctx: CollectContext,
    value: unknown,
    keyHint?: string,
    /** The answers the record being walked carries, so a set id becomes its members. */
    variants?: AssetVariantMap,
): void {
    if (keyHint !== undefined && ASSET_ID_PROPERTY_NAMES.has(keyHint)) {
        addAssetId(ctx, value, variants);
    }
    if (!value || typeof value !== "object") {
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) {
            collectAssetIdsFromValue(ctx, item, undefined, variants);
        }
        return;
    }
    for (const [key, nextValue] of Object.entries(value as Record<string, unknown>)) {
        collectAssetIdsFromValue(ctx, nextValue, key, variants);
    }
}

function collectElementTree(
    ctx: CollectContext,
    element: UIElement | undefined,
    sourceKey: string,
    elementMap: Record<string, UIElement> = ctx.document.elements,
): void {
    if (!element) {
        return;
    }
    const visitKey = `${sourceKey}:${element.id}`;
    if (ctx.visitedElements.has(visitKey)) {
        return;
    }
    ctx.visitedElements.add(visitKey);
    collectAssetIdsFromValue(ctx, element.props, undefined, element.assetVariants);
    collectAssetIdsFromValue(ctx, element.extra, undefined, element.assetVariants);
    collectAssetIdsFromValue(ctx, element.valueBindings, undefined, element.assetVariants);

    const link = getUIComponentLink(element);
    if (link && !ctx.visitedComponents.has(link.componentId)) {
        ctx.visitedComponents.add(link.componentId);
        const component = ctx.document.components?.find(item => item.id === link.componentId);
        if (component) {
            collectElementTree(
                ctx,
                component.elements[component.rootElementId],
                `component:${component.id}`,
                component.elements,
            );
        }
    }

    if (element.type === UI_FRAME_ELEMENT_TYPE) {
        const frame = getUIFrameWidgetProps(element);
        if (frame.targetSurfaceId) {
            collectSurfaceAssetIds(ctx, frame.targetSurfaceId);
        }
    }

    for (const childId of element.childrenIds ?? []) {
        collectElementTree(ctx, elementMap[childId], sourceKey, elementMap);
    }
}

/**
 * The project's default fonts, which no widget names.
 *
 * The walk below is keyed on property names inside the UI document, and a font that every widget
 * inherits appears in none of them - so without this the one typeface the whole game is set in would
 * be the only asset not warmed before the first frame, and the title screen would repaint mid-fade
 * as it arrived. Filtered against the manifest by `addAssetId` like any other id, which is also what
 * drops the built-in system stacks: they are CSS literals with no bytes to fetch.
 */
function collectProjectFontAssetIds(ctx: CollectContext, fontAssetIds: readonly string[]): void {
    for (const assetId of fontAssetIds) {
        addAssetId(ctx, assetId);
    }
}

/** The letterbox picture: drawn around every screen, so it leads like the fonts do. */
function collectLetterboxAssetIds(ctx: CollectContext, letterboxAssetIds: readonly string[] | undefined): void {
    for (const assetId of letterboxAssetIds ?? []) {
        addAssetId(ctx, assetId);
    }
}

function collectSurfaceAssetIds(ctx: CollectContext, surfaceId: string): void {
    if (ctx.visitedSurfaces.has(surfaceId)) {
        return;
    }
    ctx.visitedSurfaces.add(surfaceId);
    const surface = ctx.document.surfaces.find(item => item.id === surfaceId);
    if (!surface) {
        return;
    }
    // The Surface's own settings, not just its widgets: a background picture is the largest thing on
    // the page and the first one an author would notice popping in a frame after the reveal.
    collectAssetIdsFromValue(ctx, surface.settings, undefined, surface.settings?.assetVariants);
    collectElementTree(ctx, ctx.document.elements[surface.rootElementId], `surface:${surface.id}`);
}

function newContext(source: SurfaceWarmupSource): CollectContext {
    return {
        document: source.uidoc,
        manifestIds: source.manifestIds,
        assetIds: new Set(),
        visitedSurfaces: new Set(),
        visitedElements: new Set(),
        visitedComponents: new Set(),
    };
}

/** The assets one surface draws with, the frames and components it pulls in, and the project fonts. */
export function collectSurfaceWarmupAssetIds(source: SurfaceWarmupSource, surfaceId: string): string[] {
    const ctx = newContext(source);
    collectProjectFontAssetIds(ctx, source.fontAssetIds);
    collectLetterboxAssetIds(ctx, source.letterboxAssetIds);
    collectSurfaceAssetIds(ctx, surfaceId);
    return [...ctx.assetIds];
}

/** Every surface's assets, the first surface's leading, for a pass that warms the whole interface. */
export function collectWarmupAssetIds(source: SurfaceWarmupSource, firstSurfaceId: string): {
    firstSurfaceAssetIds: string[];
    assetIds: string[];
} {
    const firstSurfaceAssetIds = collectSurfaceWarmupAssetIds(source, firstSurfaceId);
    const ctx = newContext(source);
    collectProjectFontAssetIds(ctx, source.fontAssetIds);
    collectLetterboxAssetIds(ctx, source.letterboxAssetIds);
    for (const surface of source.uidoc.surfaces) {
        collectSurfaceAssetIds(ctx, surface.id);
    }
    const prioritized = new Set<string>();
    for (const assetId of firstSurfaceAssetIds) {
        prioritized.add(assetId);
    }
    for (const assetId of ctx.assetIds) {
        prioritized.add(assetId);
    }
    return {
        firstSurfaceAssetIds,
        assetIds: [...prioritized],
    };
}

/** How an asset has to be warmed. The four are warmed by four different browser primitives. */
type PreloadKind = "font" | "audio" | "video" | "image";

const PRELOAD_KIND_FOR_SLOT: Record<BlueprintAssetSlotKind, PreloadKind> = {
    image: "image",
    audio: "audio",
    font: "font",
};

/**
 * Every asset a blueprint names, with the kind its pin says it carries.
 *
 * The walk above reads the UI document, and a graph is not in it: a button's click sound
 * (`Play Sound`), a picture a graph swaps in (`Set Image Asset`, an Image Asset literal), a typeface
 * set from a graph. Those used to be fetched - and in a protected build, decrypted whole - at the
 * moment they were first needed, which for a click sound is the player's first click.
 *
 * The walk is the build's own (`forEachBlueprintAssetSlot` over `blueprintDocumentGraphs`), macros
 * included, so there is no second list of which pins hold assets to fall behind the first. A slot
 * naming an asset set warms every member, for the reason `fetchableAssetIds` gives. Filtered against
 * the manifest the same way, which drops nothing in a protected build: that one ships none.
 */
export function collectBlueprintWarmupAssets(source: SurfaceWarmupSource): { assetId: string; kind: PreloadKind }[] {
    const found = new Map<string, PreloadKind>();
    for (const graph of blueprintDocumentGraphs(source.blueprintDocument)) {
        forEachBlueprintAssetSlot(graph, slot => {
            const stored = slot.read();
            if (!stored || stored.startsWith("builtin:font:")) {
                return;
            }
            const members = slot.node.assetVariants?.[stored];
            for (const assetId of members ? new Set(Object.values(members)) : [stored]) {
                if (source.manifestIds && !source.manifestIds.has(assetId)) {
                    continue;
                }
                if (!found.has(assetId)) {
                    found.set(assetId, PRELOAD_KIND_FOR_SLOT[slot.kind]);
                }
            }
        });
    }
    return [...found].map(([assetId, kind]) => ({ assetId, kind }));
}


function kindFromMediaType(mediaType: string | null | undefined): PreloadKind | null {
    const mime = mediaType?.toLowerCase().split(";")[0].trim() ?? "";
    if (mime.startsWith("font/") || mime === "application/font-woff" || mime === "application/x-font-ttf") {
        return "font";
    }
    if (mime.startsWith("audio/")) {
        return "audio";
    }
    if (mime.startsWith("video/")) {
        return "video";
    }
    if (mime.startsWith("image/")) {
        return "image";
    }
    return null;
}

/**
 * What the pack's own manifest says an asset is, when it says anything.
 *
 * All four kinds are read off `type`, the image one included. Leaving image out was not a smaller
 * list, it was a round trip: a real pack records `{type:"image", ext:"bin",
 * mimeType:"application/octet-stream"}` for a library picture - the packer renames every asset to a
 * content-addressed `.bin` and does not sniff it - so every image fell through to
 * {@link probePreloadKind} and asked the shell what it was holding. The manifest had the answer all
 * along, and a protected build, which ships no manifest, still probes exactly as before.
 *
 * `ext` is compared without its dot, which is how the manifest stores it. The list used to be
 * written with dots and so matched nothing, ever; the font case was carried entirely by `type`.
 */
function kindFromEntry(entry: SurfaceWarmupKindHint | undefined): PreloadKind | null {
    const type = entry?.type?.toLowerCase() ?? "";
    const ext = entry?.ext?.toLowerCase().replace(/^\./, "") ?? "";
    if (type.includes("font") || ["ttf", "otf", "woff", "woff2"].includes(ext)) {
        return "font";
    }
    if (type.includes("audio")) {
        return "audio";
    }
    if (type.includes("video")) {
        return "video";
    }
    if (type.includes("image")) {
        return "image";
    }
    return kindFromMediaType(entry?.mimeType);
}

/**
 * Ask the shell what an asset is by requesting one byte of it.
 *
 * A shipped protected pack says nothing about its assets, so the only thing that knows a font from
 * a video is the protocol handler, which sniffs the bytes it serves. A one-byte range request gets
 * that answer back in a `Content-Type` for the cost of a round trip - and not a wasted one: the
 * handler reads the entry whole and caches it, so the real request that follows is served from
 * memory rather than decrypted twice.
 *
 * Null on any failure. The caller falls back to warming it as an image, which is what an
 * unrecognised asset got before any of this existed.
 */
async function probePreloadKind(url: string): Promise<PreloadKind | null> {
    try {
        const response = await fetch(url, { headers: { Range: "bytes=0-0" } });
        if (!response.ok && response.status !== 206) {
            return null;
        }
        // The body is unused, but leaving it unread keeps the stream open on some engines.
        await response.arrayBuffer().catch(() => undefined);
        return kindFromMediaType(response.headers.get("content-type"));
    } catch {
        return null;
    }
}

/**
 * Decoded warm-up images, held so the decode survives until the page that needs it opens.
 *
 * An `Image` that is decoded and then dropped leaves its bitmap free to be evicted, and a large page
 * background evicted that way is decoded again on first use - the black second a page showed on its
 * first open although the warm-up had "loaded" it. Holding the element is what keeps it (the avatar
 * cache in `characterAvatarAssets` does the same for the same reason). Bounded by pixels so a
 * gallery's worth of pictures cannot pin unbounded memory: 48 megapixels is about a dozen 1920x1080
 * backgrounds, ~190 MB decoded.
 *
 * # Held while there is room, and only what is held is decoded
 *
 * A picture is held - and only then decoded - when the hold has room for it. One that does not fit
 * is loaded and nothing more: its bytes are in the asset cache for the page that shows it, and no
 * bitmap is made (the browser decodes a picture when it is drawn or asked to `decode()`, not when it
 * loads). Nothing held is let go for a later picture, so what is held is decided by the order the
 * warm-up runs in, and that is the first screen first: `warmInterfaceAssets` settles the first
 * screen's assets before it starts the rest, and Dev Mode warms its first screen on its own before
 * that.
 *
 * It used to decode every picture and let the oldest held one go. Measured in Dev Mode on a project
 * with 32 gallery pictures of 2560x1440: 33 pictures decoded at boot and decoded-image memory went
 * from 16 to 469 MB (renderer working set 251 -> 705 MB). Only ~13 of them fit the hold; the other
 * ~20 bitmaps (~290 MB) could not be reused and stayed until memory pressure - and the oldest held
 * pictures, the first to be let go, were the first screen's.
 */
const HELD_IMAGE_PIXEL_BUDGET = 48_000_000;
const heldImages = new Map<string, { image: HTMLImageElement; pixels: number }>();
let heldPixels = 0;
let holdGeneration = 0;

/** Hold a loaded picture if the hold has room for it, and say whether it did. */
function holdLoadedImage(url: string, image: HTMLImageElement): boolean {
    const pixels = Math.max(1, (image.naturalWidth || 0) * (image.naturalHeight || 0));
    // The same picture warmed again - Dev Mode's whole-interface pass starts with the first screen
    // it has already warmed - takes the place it already has.
    const previous = heldImages.get(url)?.pixels ?? 0;
    if (heldPixels - previous + pixels > HELD_IMAGE_PIXEL_BUDGET) {
        return false;
    }
    heldImages.set(url, { image, pixels });
    heldPixels += pixels - previous;
    return true;
}

/** The URLs of the pictures held now, in the order they were first held. For tests. */
export function heldWarmupImageUrlsForTest(): string[] {
    return [...heldImages.keys()];
}

/**
 * Let go of every held picture so its decoded bitmap can be collected.
 *
 * Called when the window is hidden or closing, where the hold would keep decoded pictures alive for
 * a page nothing is looking at. Loads already in flight are not held when they land.
 */
export function releaseHeldWarmupImages(): void {
    holdGeneration += 1;
    heldImages.clear();
    heldPixels = 0;
}

/** Let go of every held picture. For tests, which share one module instance across cases. */
export function resetHeldWarmupImagesForTest(): void {
    releaseHeldWarmupImages();
}

function preloadImage(url: string): Promise<void> {
    const generation = holdGeneration;
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
            const pageHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
            // Loaded means fetched: the bytes are in and the size has been read from the header,
            // nothing decoded yet. A picture the hold has no room for - or one landing after the
            // hold was released or while the page is hidden - stops here: a bitmap made for it
            // would be one nothing keeps for the page that needs it.
            if (generation !== holdGeneration || pageHidden || !holdLoadedImage(url, image)) {
                resolve();
                return;
            }
            // decode() pre-rasterizes so the reveal doesn't jank, but the
            // decode queue is tied to rendering: in a hidden page (a web
            // export opened in a background tab) it can stay pending until
            // the tab is fronted, stalling the whole preload into its
            // timeout. The bytes are already loaded here, so when nothing
            // can paint anyway, loading is all that matters.
            if (typeof image.decode !== "function" || pageHidden) {
                resolve();
                return;
            }
            // A rejected decode() with loaded bytes is environmental
            // (decoder pressure, hidden-page aborts) - truly corrupt images
            // already failed via onerror. Count it preloaded either way.
            void image.decode().then(resolve).catch(() => resolve());
        };
        image.onerror = () => reject(new Error(`Image failed to load: ${url}`));
        image.src = url;
    });
}

function preloadMedia(url: string, kind: "audio" | "video"): Promise<void> {
    return new Promise(resolve => {
        const element = document.createElement(kind);
        const done = () => resolve();
        element.preload = "auto";
        element.addEventListener("canplaythrough", done, { once: true });
        element.addEventListener("loadeddata", done, { once: true });
        element.addEventListener("error", done, { once: true });
        element.src = url;
        element.load();
    });
}

/**
 * Warm one asset the way its kind is warmed.
 *
 * A font is warmed by registering it, through the registry the widgets read. Registering rather
 * than merely fetching is the whole point: the bytes alone would leave every text widget to build a
 * `FontFace` of its own.
 */
async function preloadAsset(input: {
    assetId: string;
    entry: SurfaceWarmupKindHint | undefined;
    assetUrl: (assetId: string) => string;
    loadFont: SurfaceWarmupFontLoader;
    /** Known from where the id was found - a blueprint pin says what it carries. */
    kind?: PreloadKind;
    /** `nl.preload.asset` for the performance timeline; see `gameTimeline`. */
    firstScreen: boolean;
}): Promise<void> {
    const start = gameTimelineNow();
    const url = input.assetUrl(input.assetId);
    let kind: PreloadKind = input.kind ?? "image";
    let ok = false;
    try {
        kind = input.kind ?? kindFromEntry(input.entry) ?? await probePreloadKind(url) ?? "image";
        if (kind === "font") {
            await input.loadFont(input.assetId, url);
        } else if (kind === "audio" || kind === "video") {
            await preloadMedia(url, kind);
        } else {
            await preloadImage(url);
        }
        ok = true;
    } finally {
        recordGameSpan(GameTimelineName.preloadAsset, start, gameTimelineNow(), {
            pass: "interface",
            kind,
            assetId: input.assetId,
            url,
            firstScreen: input.firstScreen,
            ok,
        });
    }
}

/**
 * Told after every asset, warmed or failed, with how far the pass has got.
 *
 * `settled` rather than `loaded`: a broken asset is one this pass will never come back to, so
 * counting it as still outstanding would leave a progress bar short of its end for the rest of the
 * boot. `total` never moves - the list is assembled before the first fetch.
 */
export type RuntimePreloadProgress = (settled: number, total: number) => void;

/** How a warm-up pass reaches its assets: everything but the walk's own input. */
export type SurfaceWarmupAccess = {
    assetUrl: (assetId: string) => string;
    /** What the build's manifest says the asset is, when there is one to ask. */
    entryFor: (assetId: string) => SurfaceWarmupKindHint | undefined;
    loadFont: SurfaceWarmupFontLoader;
    timeoutMs?: number;
    onProgress?: RuntimePreloadProgress;
};

/** Warm one surface's assets and the project fonts, and nothing else. */
export async function warmSurfaceAssets(input: SurfaceWarmupAccess & {
    source: SurfaceWarmupSource;
    surfaceId: string;
}): Promise<RuntimeSurfacePreloadResult> {
    const assetIds = collectSurfaceWarmupAssetIds(input.source, input.surfaceId);
    const failed: string[] = [];
    let loaded = 0;
    let settled = 0;
    let completed = false;
    const preloadAll = Promise.all(assetIds.map(async assetId => {
        try {
            await preloadAsset({
                assetId,
                entry: input.entryFor(assetId),
                assetUrl: input.assetUrl,
                loadFont: input.loadFont,
                // Everything this pass warms is one screen's, and that screen is waiting for it.
                firstScreen: true,
            });
            loaded += 1;
        } catch {
            failed.push(assetId);
        }
        settled += 1;
        input.onProgress?.(settled, assetIds.length);
    })).then(() => {
        completed = true;
    });

    await Promise.race([
        preloadAll,
        new Promise(resolve => setTimeout(resolve, input.timeoutMs ?? SURFACE_WARMUP_TIMEOUT_MS)),
    ]);

    return {
        assetIds,
        firstSurfaceAssetIds: assetIds,
        loaded,
        firstSurfaceLoaded: loaded,
        failed,
        firstSurfaceFailed: failed,
        firstSurfaceComplete: completed,
        timedOut: !completed,
    };
}

/**
 * How many assets the warm-up behind the first frame fetches at once.
 *
 * The first screen's assets are all requested together, because the player is waiting on exactly
 * those. The rest are not waited on by anyone, and a pack with a gallery's worth of pictures
 * requested in one go would put hundreds of reads and decodes in front of the story compile and the
 * opening scene - the work that decides when the player first sees the game move.
 */
const BACKGROUND_WARMUP_CONCURRENCY = 4;

/**
 * Warm the whole interface, and say as soon as the first screen can show.
 *
 * # The wait is the first screen, not the interface
 *
 * This used to be one wait over every asset of every page: a packaged game held its first frame -
 * and the story compile behind it - until a settings page's backdrop and a gallery's thumbnails had
 * all decoded. `onFirstSurfaceSettled` is the moment the first screen's own assets (and the project's
 * fonts, which every page is set in) have settled, and it is the only thing a caller should gate on.
 * Everything else keeps warming afterwards, a few at a time, ahead of the player getting there. A page
 * opened before its assets arrive still draws correctly - a picture decodes on first use and the
 * page's own prepaint waits for its fonts - it is only later than it would have been.
 *
 * Progress counts the first screen's assets alone, because they are now the whole of the wait.
 *
 * # What is warmed besides the interface document
 *
 * Every asset the source's blueprints name ({@link collectBlueprintWarmupAssets}), a blueprint's
 * sounds first of all: the first thing a player does on a title screen is press something, and a
 * click sound is small. Measured on the shipped skeleton with a heavy Load page, they arrived 2.4 s in
 * when they queued behind that page's pictures.
 *
 * The returned promise settles when everything has, or when `timeoutMs` has passed; the same budget
 * caps how long `onFirstSurfaceSettled` can be held back by an asset that never answers.
 */
export async function warmInterfaceAssets(input: SurfaceWarmupAccess & {
    source: SurfaceWarmupSource;
    firstSurfaceId: string;
    /** Told once: the first screen may show. `complete` is false when the budget ran out first. */
    onFirstSurfaceSettled?: (outcome: { complete: boolean }) => void;
}): Promise<RuntimeSurfacePreloadResult> {
    const { firstSurfaceAssetIds, assetIds: interfaceAssetIds } = collectWarmupAssetIds(input.source, input.firstSurfaceId);
    const firstSurfaceAssetSet = new Set(firstSurfaceAssetIds);
    const blueprintAssets = collectBlueprintWarmupAssets(input.source)
        .filter(named => !firstSurfaceAssetSet.has(named.assetId));
    const background: { assetId: string; kind?: PreloadKind }[] = [];
    const queued = new Set(firstSurfaceAssetIds);
    const enqueue = (item: { assetId: string; kind?: PreloadKind }) => {
        if (!queued.has(item.assetId)) {
            queued.add(item.assetId);
            background.push(item);
        }
    };
    blueprintAssets.filter(named => named.kind === "audio").forEach(enqueue);
    interfaceAssetIds.forEach(assetId => enqueue({ assetId }));
    blueprintAssets.forEach(enqueue);
    const assetIds = [...firstSurfaceAssetIds, ...background.map(item => item.assetId)];
    const timeoutMs = input.timeoutMs ?? SURFACE_WARMUP_TIMEOUT_MS;
    const failed: string[] = [];
    const firstSurfaceFailed: string[] = [];
    let loaded = 0;
    let firstSurfaceSettled = 0;
    let firstSurfaceLoaded = 0;
    let firstSurfaceComplete = false;
    let completed = false;

    const preloadOne = async (assetId: string, isFirstSurface: boolean, kind?: PreloadKind) => {
        try {
            await preloadAsset({
                assetId,
                entry: input.entryFor(assetId),
                assetUrl: input.assetUrl,
                loadFont: input.loadFont,
                kind,
                firstScreen: isFirstSurface,
            });
            loaded += 1;
            if (isFirstSurface) {
                firstSurfaceLoaded += 1;
            }
        } catch {
            failed.push(assetId);
            if (isFirstSurface) {
                firstSurfaceFailed.push(assetId);
            }
        }
        // Only the first screen's assets move the bar: they are the whole of what anyone is waiting
        // for, and a bar that went on counting a gallery's thumbnails would be answering "how much
        // longer" for a wait that is already over.
        if (isFirstSurface) {
            firstSurfaceSettled += 1;
            input.onProgress?.(firstSurfaceSettled, firstSurfaceAssetIds.length);
        }
    };

    const budget = new Promise<"timeout">(resolve => setTimeout(() => resolve("timeout"), timeoutMs));
    const firstPass = Promise.all(firstSurfaceAssetIds.map(assetId => preloadOne(assetId, true))).then(() => {
        firstSurfaceComplete = true;
    });

    const preloadAll = (async () => {
        const first = await Promise.race([firstPass.then(() => "done" as const), budget]);
        input.onFirstSurfaceSettled?.({ complete: first === "done" });
        let next = 0;
        const worker = async () => {
            while (next < background.length) {
                const item = background[next];
                next += 1;
                await preloadOne(item.assetId, false, item.kind);
            }
        };
        await Promise.all(Array.from(
            { length: Math.min(BACKGROUND_WARMUP_CONCURRENCY, background.length) },
            () => worker(),
        ));
        await firstPass;
        completed = true;
    })();

    await Promise.race([preloadAll, budget]);

    return {
        assetIds,
        firstSurfaceAssetIds,
        loaded,
        firstSurfaceLoaded,
        failed,
        firstSurfaceFailed,
        firstSurfaceComplete,
        timedOut: !completed,
    };
}
