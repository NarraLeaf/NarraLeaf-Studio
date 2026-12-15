import type { GameMenuModel } from "@shared/types/gameMenu";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { WINDOW_SCALE_DESIGN } from "@shared/types/appWindow";
import {
    SCREENSHOT_UNSUPPORTED_MESSAGE,
    type BlueprintOpenScreenshotsResult,
    type BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import type { StageCaptureRequest } from "@shared/utils/stageCapture";
import { setActiveBrandPalette } from "@shared/brand/brandRegistry";
import { setActiveProjectFonts } from "@shared/typography/projectFonts";
import { setActiveSaveSchemaFields } from "@shared/saves/saveSchemaRegistry";
import { setActiveUIPageParams } from "@shared/types/ui-editor/pageParams";
import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import { GLOBAL_MAIN_OWNER_KEY } from "@shared/blueprint/ownerKey";
import { BUILTIN_BRAND_COLORS } from "@shared/types/brand";
import type { DevModeBundle } from "@shared/types/devMode";
import type { GameRuntimePackV1, GameRuntimePreloadBridge, GameSessionClaim } from "@shared/types/gameRuntime";
import type { UISurface } from "@shared/types/ui-editor/document";
import { resolveEntrySurface } from "@shared/types/ui-editor/entrySurface";
import { createMutationQueue } from "@/lib/ui-editor/runtime/app/mutationQueue";
import { observeRuntimeMutation, runtimeSaveNotices } from "../runtimeSaveFailures";
import { translate } from "@/lib/i18n";
import { ElementRendererRegistry } from "@/lib/ui-editor/runtime/ElementRendererRegistry";
import { getSurfaceBackgroundColor } from "@/lib/ui-editor/runtime/surfaceBackground";
import { BuiltinElementRenderers } from "@/lib/ui-editor/runtime/builtin";
import { getGameRuntimeBridge } from "@/lib/ui-editor/runtime/gameRuntimeBridge";
import { BLUEPRINT_INPUT_MISSING_MESSAGE_KEY } from "@/lib/ui-editor/blueprint-nodes/requiredInputPins";
import { describeAssetResolutionFailure } from "@/lib/ui-editor/runtime/assetResolution";
import { GameApp, type GameAppTestControls } from "@/lib/ui-editor/runtime/app/GameApp";
import type { GameAppFrameContext, GameAppHost, GameAppSaveStore } from "@/lib/ui-editor/runtime/app/GameAppHost";
import type { GameAppBootAction } from "@/lib/ui-editor/runtime/app/GameAppHost";
import { StageViewportFrame } from "@/lib/ui-editor/runtime/app/StageViewportFrame";
import { GAME_STAGE_BASE_CLASS_NAME } from "@/lib/ui-editor/runtime/app/gameStageBase";
import { StageLetterbox } from "@/lib/ui-editor/runtime/app/StageLetterbox";
import { loadRuntimePlugins } from "@/lib/ui-editor/runtime/plugins/loadRuntimePlugins";
import { RuntimePluginHostController } from "@/lib/ui-editor/runtime/plugins/runtimePluginHostController";
import { carryRendererFailure } from "./RuntimeCrashBoundary";
import { readStoryPosition } from "@/lib/ui-editor/runtime/app/lastStoryPosition";
import { RuntimeSessionTakenScreen } from "./RuntimeSessionTakenScreen";
import { clearAutomaticRestarts, setRuntimeCrashPolicy } from "./crashPolicy";
import { RuntimeSidecarBackend } from "./runtimeSidecarBackend";
import { isMobileShellDocument, resolveStageViewport } from "./stageViewportConfig";
import type { GameTestCommand } from "@shared/types/gameTest";
import { readRuntimeTestCommandSource, readRuntimeTestSignalReporter } from "../gameTestSignal";
import { listPackPuppetBackendSources, resolvePackModelBundleUrl } from "@/lib/ui-editor/runtime/game/puppetPackRuntimes";
import { resolveStagePreloadTarget } from "@/lib/ui-editor/runtime/game/resolveDefaultLaunchScene";
import type { WeatherBakeSpec } from "@shared/weather/model";
import { weatherClipAssetId } from "@shared/weather/stage";
import {
    preloadRuntimePackAssets,
    type RuntimeSurfacePreloadResult,
} from "./surfaceResourcePreload";
import { publishRuntimeBootProgress, runtimeShellBootReporter } from "./bootProgress";
import { resolveRuntimeBootDisplayColors } from "./bootColors";
import { RuntimeBootBackdrop, RuntimeBootScreen } from "./RuntimeBootScreen";

function findSurface(bundle: DevModeBundle, surfaceId: string | undefined): UISurface | null {
    if (surfaceId) {
        const surface = bundle.ui.uidoc.surfaces.find(item => item.id === surfaceId);
        if (surface) {
            return surface;
        }
    }
    // A pack names its page, so this is for one that does not, or names one it no longer has.
    return resolveEntrySurface(bundle.ui.uidoc) ?? bundle.ui.uidoc.surfaces[0] ?? null;
}

function normalizeError(error: unknown): string {
    if (error instanceof Error) {
        return error.stack || error.message;
    }
    return String(error);
}


function useRuntimePack(): {
    pack: GameRuntimePackV1 | null;
    error: Error | null;
} {
    const [pack, setPack] = useState<GameRuntimePackV1 | null>(null);
    const [error, setError] = useState<Error | null>(null);

    useEffect(() => {
        let disposed = false;
        const bridge = getGameRuntimeBridge();
        if (!bridge) {
            // The preload never ran, so there is no way through to the pack, the saves or
            // anything else. Localized like the screen that will show it: this is one of the two
            // failures a player is most likely to meet, and it reads as a black window otherwise.
            setError(new Error(translate("game.crash.bridgeUnavailable")));
            return;
        }
        // The first phase of the boot, and the only one nothing else can time: the loading state
        // cannot even know the game's colours until this answers.
        runtimeShellBootReporter.begin("bundle");
        void bridge.readPack()
            .then(nextPack => {
                if (disposed) {
                    return;
                }
                /**
                 * The pack's palette goes live BEFORE `setPack`, and an effect would be too late.
                 *
                 * Every surface resolves its `nlbrand:` colours while it renders, reading the
                 * module-level active palette as it goes. Publishing from an effect means the whole
                 * first frame is painted against the seeds and then jumps to the author's colours
                 * one commit later - a visible flash on exactly the games that use the feature.
                 * Here the pack is in hand and React has not re-rendered yet, so the first paint is
                 * already correct.
                 *
                 * `sidecarBackend?.applyPack` below is the same "the pack arrived" work and it does
                 * live in an effect; the difference is that nothing it does is visible in that first
                 * frame, so a commit's delay costs nothing there.
                 */
                // Before `setPack`, with the palette and for a related reason: anything that
                // throws while this pack is being applied has to find the policy already in place.
                // On the desktop shell this only confirms what the process argument said; on the
                // web export, which has no such channel, it is the first answer there is.
                setRuntimeCrashPolicy(nextPack.crash?.policy);
                setActiveBrandPalette(nextPack.bundle.brand ?? BUILTIN_BRAND_COLORS);
                setActiveProjectFonts(nextPack.bundle.fonts ?? []);
                setActiveSaveSchemaFields(nextPack.bundle.ui.saveSchema ?? []);
                // The nodes that open a page hand it its declared parameters, read from here.
                setActiveUIPageParams(nextPack.bundle.ui.uidoc.surfaces);
                setPack(nextPack);
                setError(null);
                // After the palette, so the phase this closes is the one the next paint can already
                // draw in the game's own colours.
                runtimeShellBootReporter.end("bundle");
            })
            .catch(err => {
                runtimeShellBootReporter.end("bundle");
                if (!disposed) {
                    setError(err instanceof Error ? err : new Error(String(err)));
                }
            });
        return () => {
            disposed = true;
        };
    }, []);

    return { pack, error };
}

/**
 * The wait, before this page knows anything about the game it is starting.
 *
 * It paints nothing over the window, which the shell has already coloured for the screen this game
 * opens on - see `bootAppearance`. The indicator is all there is, and that is the whole of what was
 * missing: a game that shows no sign of starting is one a player cannot tell from a hung one.
 */
function RuntimeLoadingScreen(): ReactNode {
    const colors = resolveRuntimeBootDisplayColors(null);
    return <RuntimeBootScreen background={colors.background} accent={colors.accent} />;
}

/**
 * Which copy of the game this page is, where a shell can be opened more than once.
 *
 * Asked before anything is drawn and before the game touches its store: two tabs of one web export
 * share a single IndexedDB, and the harm is done the moment the second one saves. The desktop
 * shells have no such method - their main process refuses a second copy long before a renderer
 * exists - and an absent method is a granted session, which is also what a game packaged before
 * this existed gets.
 *
 * A shell that fails to answer is granted too. The gate protects saves; refusing to run because a
 * lock could not be reached would cost the player the game instead.
 */
function useGameSessionClaim(): "pending" | GameSessionClaim {
    const [claim, setClaim] = useState<"pending" | GameSessionClaim>(
        () => (getGameRuntimeBridge()?.claimSession ? "pending" : "granted"),
    );
    useEffect(() => {
        const claimSession = getGameRuntimeBridge()?.claimSession;
        if (!claimSession) {
            return;
        }
        let disposed = false;
        void claimSession()
            .then(result => {
                if (!disposed) {
                    setClaim(result);
                }
            })
            .catch(() => {
                if (!disposed) {
                    setClaim("granted");
                }
            });
        return () => {
            disposed = true;
        };
    }, []);
    return claim;
}

function useRuntimePackPreload(input: {
    pack: GameRuntimePackV1 | null;
    firstSurface: UISurface | null;
}): {
    ready: boolean;
    result: RuntimeSurfacePreloadResult | null;
} {
    const { pack, firstSurface } = input;
    const [state, setState] = useState<{
        key: string | null;
        ready: boolean;
        result: RuntimeSurfacePreloadResult | null;
    }>({ key: null, ready: false, result: null });

    useEffect(() => {
        const bridge = getGameRuntimeBridge();
        if (!pack || !firstSurface || !bridge) {
            setState({ key: null, ready: false, result: null });
            return;
        }
        const preloadKey = `${pack.bundle.bundleId}:${pack.bundle.revision}:${firstSurface.id}`;
        let cancelled = false;
        setState({ key: preloadKey, ready: false, result: null });
        // The one phase of the boot whose size is known in advance, so the one the loading state
        // can draw as a real bar rather than a sweep.
        runtimeShellBootReporter.begin("preload", { loaded: 0, total: 0 });
        void preloadRuntimePackAssets({
            pack,
            firstSurface,
            assetUrl: assetId => bridge.assetUrl(assetId),
            onProgress: (settled, total) => runtimeShellBootReporter.progress("preload", settled, total),
            // The first frame waits for the first screen and nothing else; the rest of the pack keeps
            // warming behind it. See `preloadRuntimePackAssets` for why the wait is no longer the pack.
            onFirstSurfaceSettled: () => {
                runtimeShellBootReporter.end("preload");
                if (!cancelled) {
                    setState({ key: preloadKey, ready: true, result: null });
                }
            },
        }).then(result => {
            if (cancelled) {
                return;
            }
            if (result.timedOut) {
                bridge.log(
                    "warning",
                    `[Runtime] Asset preload timed out after 10s: first screen ${result.firstSurfaceLoaded}/${result.firstSurfaceAssetIds.length}, total ${result.loaded}/${result.assetIds.length}`,
                );
            } else if (result.failed.length > 0) {
                bridge.log(
                    "warning",
                    `[Runtime] Asset preload finished with ${result.failed.length} failed asset(s): ${result.failed.join(", ")}`,
                );
            } else {
                bridge.log("info", `[Runtime] Asset preload finished: ${result.assetIds.length} asset(s)`);
            }
            setState({ key: preloadKey, ready: true, result });
        }).catch(err => {
            runtimeShellBootReporter.end("preload");
            if (cancelled) {
                return;
            }
            bridge.log("warning", `[Runtime] Surface preload failed: ${normalizeError(err)}`);
            setState({
                key: preloadKey,
                ready: true,
                result: {
                    assetIds: [],
                    firstSurfaceAssetIds: [],
                    loaded: 0,
                    firstSurfaceLoaded: 0,
                    failed: [],
                    firstSurfaceFailed: [],
                    firstSurfaceComplete: false,
                    timedOut: false,
                },
            });
        });
        return () => {
            cancelled = true;
        };
    }, [firstSurface, pack]);

    const expectedKey = pack && firstSurface
        ? `${pack.bundle.bundleId}:${pack.bundle.revision}:${firstSurface.id}`
        : null;
    return {
        ready: Boolean(expectedKey && state.key === expectedKey && state.ready),
        result: expectedKey && state.key === expectedKey ? state.result : null,
    };
}

/**
 * Loads the runtime entries of plugins shipped inside the pack before the
 * game boots. A failing plugin never blocks the game; errors go to the
 * runtime log. loadRuntimePlugins is idempotent per plugin id+version+entry.
 */
function useRuntimePlugins(
    pack: GameRuntimePackV1 | null,
    rendererRegistry: ElementRendererRegistry,
    pluginHost: RuntimePluginHostController,
): boolean {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!pack) {
            setReady(false);
            return;
        }
        const plugins = pack.plugins ?? [];
        if (plugins.length === 0) {
            setReady(true);
            return;
        }
        let disposed = false;
        const bridge = getGameRuntimeBridge();
        const log = (level: "info" | "warning" | "error", message: string) => {
            bridge?.log(level, message);
        };
        const descriptors = plugins.map(entry => ({
            plugin: {
                id: entry.manifest.id,
                name: entry.manifest.name,
                version: entry.manifest.version,
                publisher: entry.manifest.publisher,
            },
            manifest: entry.manifest,
            // Without a bridge nothing can load anyway; the desktop scheme is
            // only a placeholder so the descriptor stays well-formed.
            entryUrl: bridge?.pluginEntryUrl(entry.entryRelativePath)
                ?? `nlgame://runtime/${entry.entryRelativePath}`,
            ...(entry.data ? { data: entry.data } : {}),
            // One entry per plugin, so a descriptor carries the values of the plugin it is for and
            // no other's.
            ...(entry.buildConfig ? { buildConfig: entry.buildConfig } : {}),
        }));
        void loadRuntimePlugins(descriptors, {
            log,
            elementRenderers: rendererRegistry,
            host: pluginHost.host,
        }).finally(() => {
            if (!disposed) {
                setReady(true);
            }
        });
        return () => {
            disposed = true;
        };
    }, [pack, pluginHost, rendererRegistry]);

    return ready;
}

const persistenceQueues = new WeakMap<GameRuntimePreloadBridge, ReturnType<typeof createMutationQueue>>();

function runtimePersistence(bridge: GameRuntimePreloadBridge) {
    const enqueue = persistenceQueues.get(bridge) ?? createMutationQueue();
    persistenceQueues.set(bridge, enqueue);
    return {
        observeMutation: (kind: Parameters<typeof observeRuntimeMutation>[0], target: string, start: () => Promise<void>) =>
            observeRuntimeMutation(kind, target, start, bridge),
        getAll: () => bridge.persistence.getAll(),
        getValue: (key: string) => bridge.persistence.getValue(key),
        setValue: (key: string, value: unknown) => observeRuntimeMutation("set", key,
            () => enqueue(key, () => bridge.persistence.setValue(key, value)), bridge),
        removeValue: (key: string) => observeRuntimeMutation("remove", key,
            () => enqueue(key, () => bridge.persistence.removeValue(key)), bridge),
    };
}

function StorageAlerts({ bridge }: { bridge: GameRuntimePreloadBridge }) {
    const store = runtimeSaveNotices(bridge);
    const notices = useSyncExternalStore(store.subscribe, store.snapshot);
    if (!notices.length) return null;
    return (
        <div style={{ position: "fixed", top: "5%", right: "5%", maxWidth: "min(90vw, 26rem)",
            maxHeight: "85vh", overflow: "auto", zIndex: 2147483647 }}>
            {notices.some(item => item.hidden) && (
                <button type="button" style={{ background: "#322338", color: "white", padding: 12 }} onClick={() => store.restore()}>
                    {translate("game.storage.restore")}
                </button>
            )}
            {notices.filter(item => !item.hidden).map(notice => (
                <div key={notice.key} role="alert" style={{ padding: 16, marginBottom: 8, borderRadius: 8,
                    color: "white", background: "#322338", overflowWrap: "anywhere", userSelect: "text" }}>
                    <strong>{translate(`game.storage.${notice.kind}`)} {notice.number}</strong>
                    {notice.kind !== "scan" && <div>{notice.target || translate("game.storage.unknown")}</div>}
                    {notice.history && <div>{translate(`game.storage.${notice.history}`)}</div>}
                    {notice.current && <div>{translate(`game.storage.${notice.current}`)}</div>}
                    <p aria-live="polite">{translate(`game.storage.${notice.phase ?? "verify"}`)}</p>
                    {notice.review && notice.phase !== "checked" && (
                        <button type="button" disabled={notice.phase === "checking"} onClick={() => void store.check(notice)}>
                            {translate("game.storage.check")}
                        </button>
                    )}
                    {notice.close && notice.phase !== "checking" && (
                        <button type="button" onClick={() => void store.check(notice, true)}>{translate("game.storage.stop")}</button>
                    )}
                    <button type="button" disabled={notice.phase === "checking"} onClick={() => store.dismiss(notice)}>{translate("game.storage.dismiss")}</button>
                </div>
            ))}
        </div>
    );
}

/**
 * Capability backends this shell can serve, built from the runtime bridge alone
 * so it is identical on desktop and web except where the bridge itself differs
 * (`capabilities.closeRequested`). Created once per process: plugin `setup()`
 * captures these objects and they have to outlive every game session.
 */
function createRuntimePluginHost(
    bridge: GameRuntimePreloadBridge | null,
    sidecar: RuntimeSidecarBackend | null,
): RuntimePluginHostController {
    if (!bridge) {
        // No bridge means nothing can load anyway; an empty shell keeps the
        // capability gating honest instead of handing out backends that throw.
        return new RuntimePluginHostController({});
    }
    return new RuntimePluginHostController({
        persistence: runtimePersistence(bridge),
        saves: {
            // This shell always mounts a game app, which attaches the write and
            // load paths once it is up.
            writable: true,
            listIds: () => bridge.save.listIds(),
            readMetadata: async id => {
                // readPreview would be cheaper but only yields the screenshot;
                // the record is the only place the timestamps and the game's own
                // metadata live.
                const record = await bridge.save.read(id);
                if (!record) {
                    return null;
                }
                const updatedAt = Date.parse(record.metadata.updatedAt ?? "");
                return {
                    id: record.metadata.id ?? id,
                    ...(Number.isFinite(updatedAt) ? { updatedAt } : {}),
                    ...(record.metadata.user === undefined ? {} : { metadata: record.metadata.user }),
                };
            },
        },
        assetUrl: assetId => bridge.assetUrl(assetId),
        // Whether this shell has a bar at all. The rows on it are resolved against a running game,
        // so the game app attaches the seam itself once it is up - the same split `saves.writable`
        // makes, and for the same reason.
        menuBar: Boolean(bridge.menu),
        subscribeFullscreenChanged: listener => bridge.onFullscreenChanged(listener),
        // Observers only: a plugin watching the close never gets to veto it, so
        // this handler always agrees and the blueprint decider stays the only
        // thing that can cancel a close.
        ...(bridge.capabilities?.closeRequested
            ? {
                subscribeCloseRequested: (listener: () => void) => bridge.onCloseRequested(() => {
                    listener();
                    return true;
                }),
            }
            : {}),
        // Present on desktop, absent on the web export - see web.ts. The loader
        // turns that absence into "no app.game.sidecar here".
        ...(sidecar ? { sidecar } : {}),
        // The same rule for process memory: the desktop bridge asks its main process, and a web
        // export has no processes to count and no such member.
        ...(bridge.processMemory
            ? { processMemory: bridge.processMemory }
            : {}),
        // Forwarded, never decided: the shell behind this bridge re-reads the pack and checks the
        // named plugin's own declared patterns. Present on both shells, because both can open an
        // address - the desktop one through the platform opener, the web one through the browser.
        navigation: {
            openExternal: (ownerPluginId, request) =>
                bridge.externalLink.openForPlugin(ownerPluginId, request),
        },
        log: (level, message) => bridge.log(level, message),
    });
}

/**
 * The gate in front of the game, and everything the game costs to start.
 *
 * A page that is not this game's session may not read the pack, preload its assets or run its
 * plugins - a plugin's `setup()` can write to the very store this is protecting - so the claim is
 * settled here, above the component that does all of it, rather than inside it. On every shell
 * without the method (both desktop ones, and any game packaged before this existed) the answer is
 * granted from the first render and this costs a component that renders once.
 */
export function GameRuntimeApp() {
    const sessionClaim = useGameSessionClaim();
    if (sessionClaim === "taken") {
        return <RuntimeSessionTakenScreen />;
    }
    if (sessionClaim === "pending") {
        // The loading state a boot already shows, for the fraction of a second a lock takes to
        // answer - and for the second and a half it takes to conclude that another tab holds it.
        // No pack yet, so this is the seeded palette rather than the project's own.
        return <RuntimeLoadingScreen />;
    }
    return <GameRuntimeSession />;
}

function GameRuntimeSession() {
    const { pack, error } = useRuntimePack();
    const [renderScale, setRenderScale] = useState(1);
    const bridge = getGameRuntimeBridge();
    const rendererRegistry = useMemo(() => new ElementRendererRegistry(BuiltinElementRenderers), []);

    const sidecarBackend = useMemo(
        () => (bridge?.sidecar ? new RuntimeSidecarBackend(bridge.sidecar, bridge.log) : null),
        [bridge],
    );
    const pluginHost = useMemo(
        () => createRuntimePluginHost(bridge, sidecarBackend),
        [bridge, sidecarBackend],
    );
    useEffect(() => pluginHost.bindShellEvents(), [pluginHost]);
    /**
     * What the game witnesses, on its way out of the process.
     *
     * All three already exist on the plugin event hub - the host maps the engine's `event:state.end`
     * to `gameEnd`, emits `endingReached` where an `/ending` row runs, and `choiceShown` where a
     * menu registers its runtime - but none of them had an exit from this renderer, so "does this
     * game reach *that* ending, and what was it offered on the way" was unanswerable from outside.
     * Riding the existing hub rather than binding each source a second time keeps one subscription
     * per session and means a relaunch does not need remembering here.
     *
     * Inert unless a test is watching: the reporter is absent on the web export and on any pack
     * with no control server, which is every shipped game.
     */
    useEffect(() => {
        const report = readRuntimeTestSignalReporter(bridge);
        const events = pluginHost.host.events;
        if (!report || !events) {
            return;
        }
        const tokens = [
            events.on("gameEnd", () => {
                report({ kind: "game-end" });
            }),
            // Beside `gameEnd` rather than instead of it: a story that ends by running out of rows
            // fires the first and not this, and a test that has to know *which* ending was reached
            // can only read this one.
            events.on("endingReached", ending => {
                report({ kind: "ending", endingId: ending.endingId, name: ending.name });
            }),
            events.on("choiceShown", ({ options }) => {
                report({ kind: "choice", options });
            }),
        ];
        return () => {
            for (const dispose of tokens) {
                dispose();
            }
        };
    }, [bridge, pluginHost]);

    /**
     * The other direction: what a test asks this game to do.
     *
     * The handle is published by `GameApp` while it is mounted and withdrawn when it is not, so a
     * command that arrives before the game app exists is refused here rather than queued - a queue
     * would replay a Start into a session that has since been replaced. Refusals are logged and go
     * no further: the socket was answered when the frame was understood, and what actually happened
     * is told by the observations above.
     */
    const testControlsRef = useRef<GameAppTestControls | null>(null);
    /**
     * A `start` that reached this window before the game could act on one.
     *
     * There are two gaps between a test being able to SEND a command and the game being able to
     * OBEY one, and this is the second: the main process holds the first command until a listener
     * exists here, and by then the surface that can start a story may still be mounting. Held
     * rather than logged and dropped, because nothing re-sends a start - the run is waiting on the
     * story it asked for, and every later advance would arrive at a game still sitting on its
     * title. Only a `start`, and only the latest; the main process holds by the same rule.
     */
    const pendingTestStartRef = useRef<GameTestCommand | null>(null);
    const runTestCommand = useCallback((command: GameTestCommand, controls: GameAppTestControls) => {
        const acted = command.kind === "start"
            ? controls.startStory({ storyId: command.storyId, sceneId: command.sceneId })
            : command.kind === "advance"
                ? controls.advance()
                : controls.choose(command.index);
        // A command the game refuses is a real answer about the game, not a harness fault: the
        // line says which one, and the test sees the observation it was waiting for never come.
        void acted.catch((error: unknown) => {
            bridge?.log("warning", `[Runtime] test command "${command.kind}" failed: ${normalizeError(error)}`);
        });
    }, [bridge]);
    const onTestControlsChanged = useCallback((controls: GameAppTestControls | null) => {
        testControlsRef.current = controls;
        const pending = pendingTestStartRef.current;
        if (!controls || !pending) {
            return;
        }
        pendingTestStartRef.current = null;
        runTestCommand(pending, controls);
    }, [runTestCommand]);
    useEffect(() => {
        const subscribe = readRuntimeTestCommandSource(bridge);
        if (!subscribe) {
            return;
        }
        return subscribe(command => {
            const controls = testControlsRef.current;
            if (!controls) {
                if (command.kind === "start") {
                    pendingTestStartRef.current = command;
                    return;
                }
                bridge?.log("warning", `[Runtime] test command "${command.kind}" arrived before the game was up`);
                return;
            }
            runTestCommand(command, controls);
        });
    }, [bridge, runTestCommand]);
    // Before useRuntimePlugins' effect, which is what makes `available()` a real
    // answer by the time any plugin's setup() can ask: effects run in the order
    // their hooks were called, and this hook is declared above that one.
    useEffect(() => {
        if (pack) {
            sidecarBackend?.applyPack(pack);
        }
    }, [pack, sidecarBackend]);

    const entrySurfaceId = pack?.entry.surfaceId ?? undefined;
    const entrySurface = pack ? findSurface(pack.bundle, entrySurfaceId) : null;
    const preload = useRuntimePackPreload({ pack, firstSurface: entrySurface });
    const pluginsReady = useRuntimePlugins(pack, rendererRegistry, pluginHost);
    const runtimeReady = preload.ready && pluginsReady;

    const persistenceAdapter = useMemo(() => bridge && runtimePersistence(bridge), [bridge]);

    const onDebugEvent = useCallback((event: BlueprintDebugEvent) => {
        if (!bridge) {
            return;
        }
        if (event.type === "execution.error") {
            // Prefixed with where it happened, as a missing input is below: a page by the name the
            // author gave it, or the global blueprint, which belongs to no page. Without it a stopped
            // loop reads the same in the log whichever of a dozen screens it was on.
            const surface = event.surfaceId
                ? pack?.bundle.ui.uidoc.surfaces.find(item => item.id === event.surfaceId)
                : undefined;
            const inGlobalBlueprint = !event.surfaceId && event.blueprintId !== undefined &&
                pack?.bundle.ui.localBlueprints.ownerRecords[GLOBAL_MAIN_OWNER_KEY]?.blueprintId === event.blueprintId;
            const place = surface ? surface.name : inGlobalBlueprint ? "Global blueprint" : null;
            bridge.log("error", place ? `${place}: ${event.message}` : event.message);
        } else if (event.type === "node.input_missing") {
            // The one thing a player's log can say about "the button did nothing": which page, which
            // node, which pin. Named in the English the catalogue declares - the map that localizes a
            // node title is Studio's and is not in this bundle - which is also what an author reading
            // the log will find the node under.
            const surface = pack?.bundle.ui.uidoc.surfaces.find(item => item.id === event.surfaceId);
            const sentence = translate(BLUEPRINT_INPUT_MISSING_MESSAGE_KEY, {
                node: event.nodeName,
                pin: event.pinLabel,
            });
            bridge.log("warning", surface ? `${surface.name}: ${sentence}` : sentence);
        } else if (event.type === "devtools.log") {
            const level = event.level === "error" || event.level === "warning" ? event.level : "info";
            bridge.log(level, event.message);
        }
    }, [bridge, pack]);

    const log = useCallback<GameAppHost["log"]>((level, message) => {
        bridge?.log(level, message);
    }, [bridge]);

    /**
     * The stage stopped drawing and the engine put its own fallback in its place - a white box with an
     * English sentence and nothing to press. Thrown on from this component's next render, so the
     * boundary around the game takes it like any other failure: the crash screen in the player's
     * language, the policy, the log line and the restart. Where the story was is taken now, while the
     * engine's scene is still mounted, and travels with the failure (see `carryRendererFailure`).
     */
    const [stageFailure, setStageFailure] = useState<Error | null>(null);
    const stageCrashed = useCallback<NonNullable<GameAppHost["stageCrashed"]>>((failure, componentStack) => {
        const story = readStoryPosition();
        setStageFailure(current => current ?? carryRendererFailure(failure, {
            story,
            componentStack,
        }));
    }, []);

    /**
     * A picture a widget could not get, as one line of the player's log.
     *
     * A shipped game has no issue list and must not grow one in front of a player, but a blank
     * space with no line anywhere is the thing an author debugging a report from a player cannot
     * work with. Once per distinct failure for the life of the window: a list of forty rows failing
     * the same way is one line, and a failure the player walks past again is not a new one.
     *
     * Worded by the same function as Dev Mode's issue, prefixed with the page like a missing blueprint
     * input is. A pack carries no asset names, so the sentence cannot say which file it was; it
     * still says which page, which widget and which field.
     */
    const loggedAssetFailuresRef = useRef(new Set<string>());
    const reportAssetResolution = useCallback<NonNullable<GameAppHost["reportAssetResolution"]>>(report => {
        if (!bridge || report.type !== "outcome" || report.outcome.status !== "failed") {
            return;
        }
        const failure = { site: report.site, requested: report.outcome.requested, stage: report.outcome.stage };
        const sentence = describeAssetResolutionFailure(failure, pack?.bundle.storyLibrary?.assetNames, translate);
        const key = `${report.site.surfaceId}\u0000${sentence}`;
        if (loggedAssetFailuresRef.current.has(key)) {
            return;
        }
        loggedAssetFailuresRef.current.add(key);
        const surface = pack?.bundle.ui.uidoc.surfaces.find(item => item.id === report.site.surfaceId);
        bridge.log("error", surface ? `${surface.name}: ${sentence}` : sentence);
    }, [bridge, pack]);

    /**
     * The Fetch node's request. Every shell backs this - the desktop preload forwards it to the main
     * process, the web shell runs it in the page - so unlike `sidecar` there is no absent case to
     * branch on, only a bridge that has not been installed yet.
     */
    const networkFetch = useCallback<NonNullable<GameAppHost["networkFetch"]>>(async request => {
        if (!bridge) {
            return { outcome: "networkError", status: 0, body: null, error: "Runtime bridge unavailable" };
        }
        return bridge.network.fetch(request);
    }, [bridge]);

    /**
     * The Move Mouse family's request. Backed by every shell, and answered differently by each: the
     * desktop preload forwards it to the main process, the web bridge declines because a page
     * cannot position the pointer. Declining is a result the node branches on, not an error.
     */
    const movePointer = useCallback<NonNullable<GameAppHost["movePointer"]>>(async request => {
        if (!bridge) {
            return { outcome: "unsupported", error: "Runtime bridge unavailable" };
        }
        return bridge.pointer.move(request);
    }, [bridge]);

    /**
     * The Open Link node's request. Handed to the shell, which decides it: the desktop bridge
     * forwards it to the main process, the web bridge checks it in the page. Neither reads anything
     * this side supplied except the address.
     */
    const openExternal = useCallback<NonNullable<GameAppHost["openExternal"]>>(async request => {
        if (!bridge) {
            return { outcome: "failed", error: "Runtime bridge unavailable" };
        }
        return bridge.externalLink.open(request);
    }, [bridge]);

    /**
     * The two Progress nodes' requests. Handed to the shell for the reason Open Link is: the
     * process that performs the act is the one that decides which file it is, from the pack's own
     * progress key. Nothing this side supplies names a path.
     */
    const exportProgress = useCallback<NonNullable<GameAppHost["exportProgress"]>>(async request => {
        if (!bridge) {
            return { outcome: "failed", error: "Runtime bridge unavailable" };
        }
        return bridge.progress.write(request);
    }, [bridge]);

    const importProgress = useCallback<NonNullable<GameAppHost["importProgress"]>>(async () => {
        if (!bridge) {
            return { outcome: "failed", document: null, error: "Runtime bridge unavailable" };
        }
        return bridge.progress.read();
    }, [bridge]);

    /**
     * Whether this shell's saves stay written - the desktop answer is always yes, the web export's
     * is whatever grant the browser gave the page.
     *
     * Optional-chained because a game packaged before the shell carried this is still a game that
     * can be patched: the shell it boots is its own, and one that cannot answer says `unknown`.
     */
    const storageDurability = useCallback<NonNullable<GameAppHost["storageDurability"]>>(
        async () => (await bridge?.storageDurability?.()) ?? "unknown",
        [bridge],
    );

    /**
     * A model bundle resolves to the URL of its *entry file*, not of the asset id.
     *
     * The engine's `PuppetMountContext.resolveSibling(rel)` does URL arithmetic against whatever
     * this returns to find the bundle's textures and motions, which the model's own manifest names
     * by relative path. `.../asset/{id}` would make every one of those resolve to a sibling of the
     * id; `.../asset/{id}/{entry}` makes them resolve to `{id}/{rel}`, which is exactly the key the
     * packer wrote for each file.
     */
    const resolveStoryAssetUrl = useCallback(
        (assetId: string) => {
            if (!bridge) {
                return assetId;
            }
            // Shared with the puppet widget's seam so the two cannot disagree about where a bundle's
            // root is. An id the pack does not list is still handed to `assetUrl` - the shell's own
            // 404 says more than a silent empty string would.
            return resolvePackModelBundleUrl(bridge, pack, assetId) ?? bridge.assetUrl(assetId);
        },
        [bridge, pack],
    );

    /**
     * The clip a weather seed describes, which a shipped game finds rather than makes.
     *
     * There is no encoder here and there never will be: the build produced this file and put it in
     * the pack under an id derived from the same spec, so the lookup is an ordinary asset read. A
     * spec the pack does not list resolves to whatever the shell says about a missing asset, and the
     * compile leaves that overlay out with a diagnostic rather than starting a `Vfx` with no source.
     */
    const resolveWeatherClip = useCallback(
        (spec: WeatherBakeSpec) => resolveStoryAssetUrl(weatherClipAssetId(spec)),
        [resolveStoryAssetUrl],
    );

    const enqueueSlot = useMemo(() => createMutationQueue(), [bridge]);
    const saveStore = useMemo<GameAppSaveStore>(() => ({
        write: (id, savedGame, capture, metadata, compatibility, playtimeSeconds) =>
            observeRuntimeMutation("save", id, () => enqueueSlot(id.trim(), () => {
                if (!bridge) throw new Error("Save Game: runtime bridge is not available");
                return bridge.save.write(id, savedGame, capture, metadata, compatibility, playtimeSeconds);
            }), bridge ?? window),
        read: async id => {
            if (!bridge) {
                throw new Error("Save storage is not available");
            }
            const record = await bridge.save.read(id);
            return record ?? null;
        },
        readPreview: async id => {
            if (!bridge) {
                return null;
            }
            return bridge.save.readPreview(id);
        },
        remove: id => observeRuntimeMutation("delete", id, () => enqueueSlot(id.trim(), async () => {
            if (!bridge) throw new Error("Delete Save: runtime bridge is not available");
            await bridge.save.delete(id);
        }), bridge ?? window),
        listIds: async () => {
            if (!bridge) {
                return [];
            }
            return bridge.save.listIds();
        },
        listHeaders: async () => {
            if (!bridge) {
                return [];
            }
            return bridge.save.listHeaders();
        },
    }), [bridge, enqueueSlot]);

    const quitApplication = useCallback(async (): Promise<void> => {
        await bridge?.close();
    }, [bridge]);

    /**
     * Relaunch the game process. The shell's own restart, not the story's: it is asked for when
     * something the running build cannot revise has changed under it (see `localeRestart`), and
     * everything the player is meant to keep across it has already been written to disk.
     */
    const restartApplication = useCallback(async (): Promise<void> => {
        await bridge?.restart();
    }, [bridge]);

    /**
     * Hold the display for a story moving on its own. Fire-and-forget, and optional-chained because
     * a build packaged before the bridge carried this has no such method - the shell is loaded from
     * the game's own files, so a patched game can still be running an older one.
     */
    const setDisplayAwake = useCallback((awake: boolean): void => {
        bridge?.setDisplayAwake?.(awake);
    }, [bridge]);

    /**
     * The sizes worth offering, measured by the shell against the display the window is on. None
     * at all where the shell has no window it can size.
     */
    const getWindowScaleOptions = useCallback(async (): Promise<number[]> => {
        if (!bridge?.capabilities?.windowScale) {
            return [];
        }
        return (await bridge.getWindowScaleOptions?.()) ?? [];
    }, [bridge]);

    const getWindowScale = useCallback(async (): Promise<number> => {
        return (await bridge?.getWindowScale?.()) ?? WINDOW_SCALE_DESIGN;
    }, [bridge]);

    const setWindowScale = useCallback(async (scale: number): Promise<void> => {
        await bridge?.setWindowScale?.(scale);
    }, [bridge]);

    const getWindowSize = useCallback(async (): Promise<{ width: number; height: number }> => {
        return (await bridge?.getWindowSize?.()) ?? { width: 0, height: 0 };
    }, [bridge]);

    const setWindowSize = useCallback(async (width: number, height: number): Promise<void> => {
        await bridge?.setWindowSize?.(width, height);
    }, [bridge]);

    const getFullscreen = useCallback(async (): Promise<boolean> => {
        return (await bridge?.getFullscreen()) === true;
    }, [bridge]);

    const setFullscreen = useCallback(async (fullscreen: boolean): Promise<void> => {
        await bridge?.setFullscreen(fullscreen);
    }, [bridge]);

    const subscribeFullscreenChanged = useCallback((listener: (isFullscreen: boolean) => void): (() => void) => {
        return bridge?.onFullscreenChanged(listener) ?? (() => undefined);
    }, [bridge]);

    const subscribeCloseRequested = useCallback((listener: () => boolean | Promise<boolean>): (() => void) => {
        return bridge?.onCloseRequested(listener) ?? (() => undefined);
    }, [bridge]);

    /**
     * Whether the player is looking at this game right now.
     *
     * Optional-chained like the rest of the window family because the shell is loaded from the
     * game's own files: a patched game can be running a preload that predates this, and a game that
     * cannot ask is a game that is being looked at.
     */
    const isWindowFocused = useCallback(async (): Promise<boolean> => {
        return (await bridge?.isWindowFocused?.()) !== false;
    }, [bridge]);

    const subscribeWindowFocusChanged = useCallback((listener: (isFocused: boolean) => void): (() => void) => {
        return bridge?.onWindowFocusChanged?.(listener) ?? (() => undefined);
    }, [bridge]);

    /**
     * A picture of the frame, and the folder those go in.
     *
     * Gated on the shell saying it can, rather than on the method being there: the web export has
     * both methods and neither ability, and a host that offered them anyway would put a screenshot
     * button on a page where it can only ever apologise. Absent here, the node reports that the
     * platform has none - which is the same thing the author saw in Dev Mode's `Failed` branch.
     */
    const saveScreenshot = useCallback(async (): Promise<BlueprintScreenshotResult> => {
        return (await bridge?.saveScreenshot?.())
            ?? { outcome: "failed", path: null, error: SCREENSHOT_UNSUPPORTED_MESSAGE };
    }, [bridge]);

    const openScreenshotsFolder = useCallback(async (): Promise<BlueprintOpenScreenshotsResult> => {
        return (await bridge?.openScreenshotsFolder?.())
            ?? { outcome: "failed", path: null, error: SCREENSHOT_UNSUPPORTED_MESSAGE };
    }, [bridge]);

    /** A save's picture, read back by the main process; undefined where the shell has no way to. */
    const captureStage = useMemo(() => {
        const read = bridge?.captureStage;
        return read ? (request: StageCaptureRequest) => read.call(bridge, request) : undefined;
    }, [bridge]);

    const onBootProgress = useCallback<NonNullable<GameAppHost["onBootProgress"]>>(progress => {
        // A failed startup keeps its restart count until the game has drawn its first frame.
        if (progress.phase === "firstFrame") {
            clearAutomaticRestarts();
        }
        publishRuntimeBootProgress(progress);
    }, []);

    /*
     * The menu bar, when this shell has one.
     *
     * Both halves are omitted together when the bridge has no `menu` - a game packaged before menus
     * existed, or a shell built without window chrome - so a game reading the host sees one honest
     * answer rather than a setter that resolves and a subscription that never fires.
     */
    const setApplicationMenu = useCallback(async (model: GameMenuModel): Promise<void> => {
        await bridge?.menu?.set(model);
    }, [bridge]);

    const subscribeMenuCommand = useCallback((listener: (itemId: string) => void): (() => void) => {
        return bridge?.menu?.onCommand(listener) ?? (() => undefined);
    }, [bridge]);

    /**
     * The puppet backends published with this game.
     *
     * Shared with the Surface `nl.puppet` widget's mounting seam (see
     * `puppetPackRuntimes.ts`) rather than derived here: both need the same
     * module URL and the same confined `resolveFile`, and a stage that loads a
     * backend one way while a widget loads it another is a difference nobody
     * would notice until one of them stopped drawing.
     */
    const listPuppetBackendModules = useCallback(
        async () => listPackPuppetBackendSources(bridge, pack),
        [bridge, pack],
    );

    const host = useMemo<GameAppHost | null>(() => {
        if (!pack) {
            return null;
        }
        const launchOptions = bridge?.launchOptions;
        const quickStartTarget = launchOptions?.mode === "quickStart"
            ? resolveStagePreloadTarget(pack.bundle)
            : null;
        const bootAction: GameAppBootAction = launchOptions?.mode === "quickStart" && quickStartTarget
            ? { kind: "story", storyId: quickStartTarget.storyId, sceneId: quickStartTarget.sceneId }
            : launchOptions?.mode === "continue"
                ? { kind: "continue", ...(launchOptions.saveId ? { saveId: launchOptions.saveId } : {}) }
                : pack.entry.kind === "story"
                    ? { kind: "story", storyId: pack.entry.storyId, sceneId: pack.entry.sceneId }
                    : { kind: "surface" };
        return {
            id: "Runtime",
            bundle: pack.bundle,
            sessionKey: `${pack.bundle.bundleId}:${pack.bundle.revision}:${entrySurfaceId ?? ""}`,
            entrySurfaceId,
            // As the pack states it, resolved for the variant this build was produced as. Absent is
            // a build that shows nothing when its story ends, which is what every pack made before
            // this field carries and what every pack whose project picked no page carries.
            endingSurfaceId: pack.endingSurfaceId,
            // What the layer stack found beside this game, plus whatever the payload itself
            // carried. The pack is the one place both are already stated, because composing it is
            // where the two meet.
            installedDlcIds: pack.installedDlc,
            ready: runtimeReady,
            onBootProgress,
            bootAction,
            persistenceAdapter,
            onDebugEvent,
            disposeMessage: "Preview runtime disposed",
            log,
            stageCrashed,
            reportAssetResolution,
            resolveStoryAssetUrl,
            resolveWeatherClip,
            saveStore,
            quitApplication,
            restartApplication,
            setDisplayAwake,
            getWindowScaleOptions,
            getWindowScale,
            setWindowScale,
            getWindowSize,
            setWindowSize,
            getFullscreen,
            setFullscreen,
            subscribeFullscreenChanged,
            isWindowFocused,
            subscribeWindowFocusChanged,
            subscribeCloseRequested,
            // Present only where the shell can really take one; see `saveScreenshot` above.
            ...(bridge?.capabilities?.screenshot ? { saveScreenshot, openScreenshotsFolder } : {}),
            // Present only where the main process can read the window back: the web export has no
            // such method, and the game then draws a save's picture itself.
            ...(captureStage ? { captureStage } : {}),
            // Present only when the shell really has a bar: see the host's own note on why an
            // absent pair is the answer rather than a pair that does nothing.
            ...(bridge?.menu ? { setApplicationMenu, subscribeMenuCommand } : {}),
            listPuppetBackendModules,
            networkFetch,
            movePointer,
            openExternal,
            exportProgress,
            importProgress,
            storageDurability,
        };
    }, [
        entrySurfaceId,
        networkFetch,
        movePointer,
        openExternal,
        exportProgress,
        importProgress,
        storageDurability,
        getFullscreen,
        listPuppetBackendModules,
        log,
        stageCrashed,
        onBootProgress,
        onDebugEvent,
        pack,
        reportAssetResolution,
        persistenceAdapter,
        quitApplication,
        restartApplication,
        resolveStoryAssetUrl,
        resolveWeatherClip,
        runtimeReady,
        setDisplayAwake,
        getWindowScaleOptions,
        getWindowScale,
        setWindowScale,
        getWindowSize,
        setWindowSize,
        setFullscreen,
        subscribeFullscreenChanged,
        isWindowFocused,
        subscribeWindowFocusChanged,
        saveScreenshot,
        openScreenshotsFolder,
        captureStage,
        subscribeCloseRequested,
        setApplicationMenu,
        subscribeMenuCommand,
        bridge,
        saveStore,
    ]);

    const getScale = useCallback(() => renderScale, [renderScale]);

    // Read once: the document cannot become a phone halfway through a session, and re-querying it
    // on every frame render would be a DOM lookup per surface change for an answer that never moves.
    const stageViewport = useMemo(
        () => resolveStageViewport({
            viewport: pack?.viewport,
            mode: pack?.mode ?? "production",
            isMobileShell: isMobileShellDocument(),
        }),
        [pack?.viewport, pack?.mode],
    );

    const letterbox = pack?.bundle.letterbox;
    const renderFrame = useCallback(
        (ctx: GameAppFrameContext) => (
            <StageViewportFrame
                designSize={ctx.activeSurface.designSize}
                onRenderScaleChange={setRenderScale}
                fit={stageViewport.fit}
                cropAnchor={stageViewport.cropAnchor}
                backdrop={<StageLetterbox config={letterbox} />}
                outerClassName={GAME_STAGE_BASE_CLASS_NAME}
                // Viewport units, not 100%: the runtime's #root has no fixed height, so height:100%
                // would collapse to content height and shrink the stage (breaking downsampling).
                outerStyle={{ width: "100vw", height: "100vh" }}
                stageColor={getSurfaceBackgroundColor(ctx.activeSurface)}
            >
                {ctx.children}
            </StageViewportFrame>
        ),
        [stageViewport, letterbox],
    );

    /**
     * The colours of the wait, settled once the pack is in hand.
     *
     * Recomputed when the entry surface changes and not per progress tick - the loading state reads
     * its numbers from a store of its own for exactly that reason, so nothing here re-renders while
     * the assets come in.
     */
    const bootColors = useMemo(() => resolveRuntimeBootDisplayColors(pack), [pack]);

    // Under the loading state rather than instead of it: this is what the game app draws when it has
    // no page yet, and a second indicator over the one already on screen would be two answers to the
    // same question.
    const renderPlaceholder = useCallback(
        () => <RuntimeBootBackdrop background={bootColors.background} />,
        [bootColors.background],
    );

    if (stageFailure) {
        throw stageFailure;
    }

    if (error) {
        throw error;
    }

    return (
        <>
            {pack && host && entrySurface ? (
                <GameApp
                    host={host}
                    rendererRegistry={rendererRegistry}
                    getScale={getScale}
                    renderFrame={renderFrame}
                    renderPlaceholder={renderPlaceholder}
                    pluginHost={pluginHost}
                    onTestControlsChanged={onTestControlsChanged}
                />
            ) : null}
            {/*
             * A sibling of the game rather than something the game renders, and mounted from this
             * component's first render rather than swapped in when the game appears - so the wait
             * is one continuous screen that recolours as the pack lands, instead of two screens
             * replacing each other.
             *
             * It takes itself away: it removes itself the moment the boot reports its first painted
             * frame, and it subscribes to the boot store directly. So the game app renders when the
             * pack arrives and is not re-rendered again by the loading state updating or going -
             * which matters, because all of that happens in the very seconds this exists to make
             * feel shorter.
             */}
            <RuntimeBootScreen background={bootColors.background} accent={bootColors.accent} />
            {bridge && <StorageAlerts bridge={bridge} />}
        </>
    );
}
