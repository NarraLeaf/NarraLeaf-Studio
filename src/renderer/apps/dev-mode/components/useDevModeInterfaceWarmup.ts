import { useEffect, useRef, useState } from "react";
import type { DevModeBundle } from "@shared/types/devMode";
import { letterboxAssetIds } from "@shared/types/letterbox";
import type { UISurface } from "@shared/types/ui-editor/document";
import {
    publishedDevModeAssetIds,
    resolveDevModeAssetType,
    resolveDevModeAssetUrl,
} from "@/lib/ui-editor/runtime/devModeAssetUrls";
import {
    releaseHeldWarmupImages,
    warmInterfaceAssets,
    warmSurfaceAssets,
    type SurfaceWarmupAccess,
    type SurfaceWarmupSource,
} from "@/lib/ui-editor/runtime/surfaceAssetWarmup";
import { createGameBootReporter } from "@/lib/ui-editor/runtime/app/bootTiming";
import { warmDevModeFont } from "@/lib/workspace/hooks/useEditorFontFamily";

/**
 * This pass on the page's performance timeline, as the boot's `preload` phase - the same phase the
 * packaged shell writes for its own first-screen pass, because it is the same work.
 *
 * Its own reporter, and one with no listener: the loading state here counts from this hook's own
 * state, and a second reporter is what keeps this span from being closed by the game app's, which
 * times the story's warm-up under the same name.
 */
const interfaceWarmupTimeline = createGameBootReporter();

/** The bundle whose whole interface has been put on the background queue; once per session. */
let backgroundWarmedBundleId: string | null = null;

function devModeWarmupSource(bundle: DevModeBundle): SurfaceWarmupSource {
    const publishedIds = publishedDevModeAssetIds();
    return {
        uidoc: bundle.ui.uidoc,
        fontAssetIds: (bundle.fonts ?? []).map(entry => entry.assetId),
        letterboxAssetIds: letterboxAssetIds(bundle.letterbox),
        // What the library has, standing in for a pack's manifest. An id the window could not
        // resolve is one no widget will draw from this map either, and waiting on it would only be
        // waiting for its failure.
        manifestIds: publishedIds.size > 0 ? publishedIds : null,
    };
}

const devModeWarmupAccess: Omit<SurfaceWarmupAccess, "onProgress" | "timeoutMs"> = {
    assetUrl: assetId => resolveDevModeAssetUrl(assetId) ?? "",
    entryFor: assetId => {
        const type = resolveDevModeAssetType(assetId);
        return type ? { type } : undefined;
    },
    loadFont: assetId => warmDevModeFont(assetId),
};

/**
 * Put every other page's pictures on a slow background queue, after the first screen is up.
 *
 * Without it a page opened during the run - a backlog, a settings page, a gallery with a large
 * backdrop - decoded its pictures on first open, and the page showed its bare background colour (often
 * black) for a second or more first. This is the packaged game's own background pass (a few at a
 * time, nothing waits on it). As many pictures as the warm-up's hold has room for are decoded and
 * held, the first screen's first, so the decode is still there when the page opens; the rest are
 * only fetched (see the hold in `surfaceAssetWarmup`). Once per session: a hot reload keeps what is
 * already warm.
 */
function warmRestOfInterface(bundle: DevModeBundle, firstSurfaceId: string, prewarm: () => Promise<void>): void {
    if (backgroundWarmedBundleId === bundle.bundleId) {
        return;
    }
    backgroundWarmedBundleId = bundle.bundleId;
    void (async () => {
        await prewarm();
        // Hiding released the hold; do not start a background pass that would fill it again.
        if (document.visibilityState === "hidden") {
            // Not done after all: the pass runs when the window is shown again.
            backgroundWarmedBundleId = null;
            return;
        }
        await warmInterfaceAssets({ ...devModeWarmupAccess, source: devModeWarmupSource(bundle), firstSurfaceId });
    })().catch(() => undefined);
}

export type DevModeInterfaceWarmup = {
    /** The screen the window opens on is warm, or never will be (it timed out, or had nothing). */
    ready: boolean;
    /** How far the pass has got, for the loading state to count. */
    loaded: number;
    total: number;
};

/**
 * Warm the screen a Dev Mode window opens on, so that when it lights up it is ready.
 *
 * The screen it opens on and nothing else. A packaged game warms its whole interface before it shows
 * any of it; Dev Mode is the window an author stops and starts all day, so it pays for what is on
 * screen when it lights up - pictures and fonts that pop in a frame after the reveal are what this
 * exists to stop - and warms the rest on a background queue afterwards (`warmRestOfInterface`). The walk is the packaged game's
 * own (`surfaceAssetWarmup`), so the set it waits on is the set a player's first screen waits on.
 *
 * Once per session. A hot reload keeps the play head and the screen the author is looking at, and a
 * loading state put back over that would be a reload that looks like a restart.
 *
 * Nothing here blocks on a failure: an asset that cannot be had is counted and passed, and the whole
 * pass gives up at the shared timeout. A window that never lights up is worse than one that shows a
 * missing picture - the missing picture is at least something the Issues panel can point at.
 */
export function useDevModeInterfaceWarmup(input: {
    bundle: DevModeBundle | null;
    surface: UISurface | null;
    /**
     * Whether this launch opens on its interface at all. A launch into a story row covers the
     * interface with the stage from the first frame, so warming it would be a wait for nothing.
     */
    enabled: boolean;
    /** Resolve the library and publish its URLs to the window. Shared with the story compile. */
    prewarmAssetUrls: () => Promise<void>;
    log: (level: "info" | "warning", message: string) => void;
}): DevModeInterfaceWarmup {
    const { bundle, surface, enabled, prewarmAssetUrls, log } = input;
    const [state, setState] = useState<DevModeInterfaceWarmup & { key: string | null }>({
        key: null,
        ready: false,
        loaded: 0,
        total: 0,
    });
    /** The session this window has already warmed for; see "once per session" above. */
    const warmedKeyRef = useRef<string | null>(null);
    /** The `visibilityEpoch` that session was last warmed in; behind it, its pictures were let go. */
    const warmedEpochRef = useRef(0);
    /** The Dev Mode session the held images belong to; a different id is another project/window. */
    const warmupBundleIdRef = useRef<string | null>(null);
    /** Bumped when a page that was already warm becomes visible again, so its pictures are held again. */
    const [visibilityEpoch, setVisibilityEpoch] = useState(0);
    // Read at call time rather than listed as dependencies: both are rebuilt by renders that change
    // nothing this pass cares about, and a pass restarted by one of those would count to the end twice.
    const prewarmRef = useRef(prewarmAssetUrls);
    prewarmRef.current = prewarmAssetUrls;
    const logRef = useRef(log);
    logRef.current = log;

    const bundleId = bundle?.bundleId ?? null;
    const surfaceId = surface?.id ?? null;
    const key = bundleId && surfaceId ? `${bundleId}:${surfaceId}` : null;

    // A hidden Dev Mode window must not keep decoded warm-up pictures alive, so hiding lets go of
    // the hold and showing the page again warms the current screen again. That it was warmed stays
    // known: `ready` going back to false takes the running game off the screen, and a window that was
    // only covered for a moment must come back to the line it was on. A first pass goes on while the
    // page is hidden, for the same reason a launch does.
    useEffect(() => {
        const letGo = () => {
            releaseHeldWarmupImages();
            backgroundWarmedBundleId = null;
        };
        const onVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                letGo();
            } else if (warmedKeyRef.current !== null) {
                setVisibilityEpoch(epoch => epoch + 1);
            }
        };
        window.addEventListener("pagehide", letGo);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            window.removeEventListener("pagehide", letGo);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            letGo();
            warmedKeyRef.current = null;
        };
    }, []);

    // A different Dev Mode bundle is another launch (or project); holding the previous
    // interface's decoded pictures would crowd out the new one and keep dead bitmaps alive.
    useEffect(() => {
        const previous = warmupBundleIdRef.current;
        warmupBundleIdRef.current = bundleId;
        if (previous === null || previous === bundleId) {
            return;
        }
        releaseHeldWarmupImages();
        backgroundWarmedBundleId = null;
        warmedKeyRef.current = null;
    }, [bundleId]);

    useEffect(() => {
        if (!key || !bundle || !surfaceId) {
            return;
        }
        // Warmed before and let go while the window was hidden: the same pass, with the game left up.
        const again = warmedKeyRef.current === key;
        if (!enabled || (again && warmedEpochRef.current === visibilityEpoch)) {
            warmedKeyRef.current = key;
            warmedEpochRef.current = visibilityEpoch;
            setState({ key, ready: true, loaded: 0, total: 0 });
            // A launch into a story row: pages it opens (a backlog, settings) still want warming.
            warmRestOfInterface(bundle, surfaceId, () => prewarmRef.current());
            return;
        }
        let cancelled = false;
        if (!again) {
            setState({ key, ready: false, loaded: 0, total: 0 });
        }
        const startedAt = performance.now();
        interfaceWarmupTimeline.begin("preload");
        void (async () => {
            try {
                await prewarmRef.current();
                const result = await warmSurfaceAssets({
                    ...devModeWarmupAccess,
                    source: devModeWarmupSource(bundle),
                    surfaceId,
                    onProgress: (settled, total) => {
                        if (!cancelled && !again) {
                            setState({ key, ready: false, loaded: settled, total });
                        }
                    },
                });
                if (cancelled) {
                    return;
                }
                const ms = Math.round(performance.now() - startedAt);
                if (result.timedOut) {
                    logRef.current(
                        "warning",
                        `[DevMode] interface warm-up gave up after ${ms}ms: ${result.loaded}/${result.assetIds.length} ready`,
                    );
                } else if (result.failed.length > 0) {
                    logRef.current(
                        "warning",
                        `[DevMode] interface warmed in ${ms}ms; ${result.failed.length} of ${result.assetIds.length} could not be loaded`,
                    );
                } else {
                    logRef.current("info", `[DevMode] interface warmed in ${ms}ms: ${result.assetIds.length} asset(s)`);
                }
            } catch (error) {
                if (!cancelled) {
                    logRef.current(
                        "warning",
                        `[DevMode] interface warm-up failed: ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
            } finally {
                interfaceWarmupTimeline.end("preload");
                if (!cancelled) {
                    warmedKeyRef.current = key;
                    warmedEpochRef.current = visibilityEpoch;
                    if (document.visibilityState === "hidden") {
                        releaseHeldWarmupImages();
                    }
                    setState(previous => ({ ...previous, key, ready: true }));
                    warmRestOfInterface(bundle, surfaceId, () => prewarmRef.current());
                }
            }
        })();
        return () => {
            cancelled = true;
        };
        // `bundle` is read for this session only; a hot reload's new bundle must not restart the pass.
        // `visibilityEpoch` runs it again once a warmed page has been hidden and becomes visible.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, enabled, visibilityEpoch]);

    return state.key === key
        ? { ready: state.ready, loaded: state.loaded, total: state.total }
        : { ready: false, loaded: 0, total: 0 };
}

