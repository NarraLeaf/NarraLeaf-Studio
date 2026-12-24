import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AlertCircle,
    BetweenVerticalEnd,
    BetweenVerticalStart,
    Crop,
    Ear,
    Eraser,
    IterationCw,
    Maximize,
    Pause,
    Play,
    RefreshCw,
    Repeat,
    SkipBack,
    Volume1,
    Volume2,
    VolumeX,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import { EditorComponentProps } from "../../types";
import type { Asset, AssetExtras } from "@/lib/workspace/services/assets/types";
import { AssetType, AssetData } from "@/lib/workspace/services/assets/assetTypes";
import { useWorkspace } from "../../../context";
import { Services } from "@/lib/workspace/services/services";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { useTranslation } from "@/lib/i18n";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { assetLibraryFreezeScope } from "../assetFreezeScopes";
import { useHistoryScope, useKeybindings, whenEditorFocused, type KeybindingDefinition } from "@/apps/workspace/hooks";
import { audioLoopHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import { controlButtonClass } from "@/lib/ui-editor/widget-modules/shared/chrome/constants";
import { WaveformView, type LoopEnd } from "./audio/WaveformView";
import { LoopSeamView, SEAM_DEFAULT_HALF_SECONDS, clampHalfWindow } from "./audio/LoopSeamView";
import { planSeamAudition, resolveLoopSeam, SEAM_AUDITION_SECONDS } from "./audio/seam";
import { measureLevelsInSlices, type ClipLevels } from "./audio/levels";
import { stepAmplitude } from "./audio/amplitude";
import { alignedGainDb, clampGainDb, gainFromAssetExtras, toAssetGain } from "./audio/clipGain";
import { clipVolume } from "@shared/types/audio";
import { useClipPlayback, type PlayRange } from "./audio/useClipPlayback";
import { clipDuration, clipLength, fromAudioBuffer, type AudioClip, type SampleRange } from "./audio/audioClip";
import { clampView, ensureVisible, fitAll, scrollByFraction, zoomAt, zoomToRange } from "./audio/viewWindow";
import { resolvePlayStart } from "./audio/transport";
import {
    clearPoint,
    EMPTY_LOOP,
    fromAssetExtras,
    loopPointAt,
    markPoint,
    sameLoop,
    toAssetLoop,
    type LoopPoints,
} from "./audio/loopHistory";
import { TooltipGroup } from "@/lib/tooltip";
import { useShortcutLabels } from "@/apps/workspace/hooks/useShortcutLabels";
import { Button, FieldLabel } from "@/lib/components/elements";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { cn } from "@/lib/utils/cn";
import { ASSET_UNDECODABLE } from "@/lib/workspace/services/assets/assetReadFailure";
import { useAssetReadNotice, type AssetReadFailure } from "./useAssetReadNotice";
import { useFollowedAsset } from "./useFollowedAsset";

interface AudioPreviewPayload {
    asset: Asset<AssetType.Audio>;
}

/**
 * How tall the waveform is allowed to get, per channel lane.
 *
 * Bounded rather than filling the tab: a waveform stretched to the full height of a maximised
 * editor is all amplitude and no information - the shape stops being readable well before it
 * stops growing. Stereo gets more room because it draws a lane per channel.
 */
const MAX_LANE_HEIGHT_PX = 200;

/** The workspace's shared icon-button chrome, so this toolbar matches every other editor's. */
const ICON_BUTTON_CLASS = controlButtonClass();

/** Arrow-key nudge, in seconds; shift takes the coarse step. */
const NUDGE_SECONDS = 0.1;
const NUDGE_SECONDS_COARSE = 1;

/**
 * How long a hidden preview tab keeps its decoded samples before letting them go.
 *
 * Kept-alive tabs stay mounted for the session; without a bound every audio clip opened would keep
 * its decoded PCM and measured levels in renderer memory. The grace period leaves a quick switch
 * back instant while reclaiming tabs the author has moved on from.
 */
const HIDDEN_RELEASE_GRACE_MS = 45_000;

function formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return "0:00.00";
    }
    const minutes = Math.floor(seconds / 60);
    const rest = seconds - minutes * 60;
    return `${minutes}:${rest.toFixed(2).padStart(5, "0")}`;
}

/** `m:ss.mmm` - marker positions are stored to the millisecond, so they are shown to it. */
function formatTimeMs(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return "0:00.000";
    }
    const minutes = Math.floor(seconds / 60);
    const rest = seconds - minutes * 60;
    return `${minutes}:${rest.toFixed(3).padStart(6, "0")}`;
}

/**
 * A context that decodes at the file's own sample rate.
 *
 * `decodeAudioData` resamples to its context's rate, and a default context runs at whatever the
 * output device does. Resampling filters the peaks, so the same 48 kHz file measured +0.5 dBFS with
 * 286 clipped runs on one machine and 0.0 dBFS with one on another whose output ran at 44.1 kHz. At
 * the file's own rate the samples are the file's, and the levels mean the same on every machine.
 */
function decodingContext(sampleRate: number | undefined): AudioContext {
    if (typeof sampleRate === "number" && Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 384000) {
        try {
            return new AudioContext({ sampleRate });
        } catch {
            // A rate this build of Chromium refuses; the device's rate still decodes the clip.
        }
    }
    return new AudioContext();
}

/** A level and, when a gain is set, the level it plays at: `-9.4 → -16.0`. */
function withGain(value: number, gainDb: number): string {
    return gainDb === 0 || !Number.isFinite(value) ? formatDb(value) : `${formatDb(value)} \u2192 ${formatDb(value + gainDb)}`;
}

/** Everything the editor authors on the asset: the markers and the gain in decibels, 0 at unity. */
interface ClipAuthoring {
    loop: LoopPoints;
    gainDb: number;
}

function authoringFromExtras(extras: AssetExtras | undefined): ClipAuthoring {
    return { loop: fromAssetExtras(extras), gainDb: gainFromAssetExtras(extras) };
}

/** Levels read to one decimal, which is as fine as any of them is worth comparing. */
function formatDb(value: number): string {
    return Number.isFinite(value) ? value.toFixed(1) : "-\u221e";
}

/**
 * Audio preview: a read-only waveform over the asset - playback, zoom/scroll, range auditioning,
 * and the clip's in and out points.
 *
 * Deliberately not an editor. Studio's job is to tell you what a clip sounds like and where its
 * interesting moments are, not to be a DAW; trimming and mastering belong in the tool the audio came
 * from. What survives is the part that informs authoring: drag a range and loop it to find a BGM's
 * in/out points, then mark them, and turn a loud clip down to sit with the rest. The markers and the
 * gain are the only things written back (to the asset record - they are authored data, not a cache),
 * and only when the author sets one: opening a clip writes nothing. The audio file is never modified.
 *
 * That also makes the markers and the gain the only undoable things here, which is what the history
 * covers.
 */
export function AudioPreviewEditor({ tabId, payload, active }: EditorComponentProps<AudioPreviewPayload>) {
    const { t, tn } = useTranslation();
    const { context } = useWorkspace();
    // Playback, zoom, selection and the jump-to-point keys are pure inspection and stay live while
    // frozen. The markers and the gain are the only things here written back to the asset record,
    // so they are the only things the freeze refuses.
    const freeze = useFreezeGuard(assetLibraryFreezeScope());
    const asset = useFollowedAsset(payload?.asset);

    const [metadata, setMetadata] = useState<AssetData<AssetType.Audio>["metadata"] | null>(null);
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState<AssetReadFailure | null>(null);
    const notice = useAssetReadNotice(asset?.id, failure);

    // One decoded copy of the samples, replaced only when the asset itself changes.
    const [clip, setClip] = useState<AudioClip | null>(null);

    const [view, setView] = useState<SampleRange>({ start: 0, end: 1 });
    const [selection, setSelection] = useState<SampleRange | null>(null);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    /** Samples shown either side of the loop seam: its own zoom, separate from the waveform's. */
    const [seamHalfWindow, setSeamHalfWindow] = useState(0);
    /**
     * How far each canvas magnifies the samples vertically. Display only: a quiet intro drawn at its
     * true height is a flat line, and the author needs to see its shape to place a point in it.
     */
    const [waveAmplitude, setWaveAmplitude] = useState(1);
    const [seamAmplitude, setSeamAmplitude] = useState(1);
    /** Measured in the background after the clip decodes; `null` until then. */
    const [levels, setLevels] = useState<ClipLevels | null>(null);
    /**
     * True once a hidden tab has stayed hidden past the grace period. While released the decoded PCM
     * and measured levels are dropped; showing the tab again loads and decodes them again.
     */
    const [released, setReleased] = useState(false);
    /** The asset whose view window was already fitted; a reload after a release keeps the author's view. */
    const fittedAssetKeyRef = useRef<string | null>(null);

    // What this editor authors: the markers and the gain, committed together. Undo for it is a scope
    // in `HistoryService` like every other editor's, rather than a `{past, present, future}` reducer
    // of its own. One scope for both, because the editor has one undo key: were the gain outside it,
    // undoing straight after an alignment would take back the marker change before it instead.
    const [committed, setCommitted] = useState<ClipAuthoring>(() => authoringFromExtras(payload?.asset.extras));
    const committedLoop = committed.loop;
    const committedGainDb = committed.gainDb;
    const loopHistory = useHistoryScope<ClipAuthoring>({
        scopeId: payload?.asset.id ? audioLoopHistoryScope(payload.asset.id) : null,
        label: { key: "workspace.history.scope.audioLoop" },
        capture: () => committed,
        apply: setCommitted,
        tabId,
    });
    /**
     * The region mid-drag. A drag emits a position on every pointer move; routing those through
     * the history would bury the previous state under a hundred one-pixel steps, so the drag
     * renders from here and commits a single step when the pointer comes up.
     */
    const [draftLoop, setDraftLoop] = useState<LoopPoints | null>(null);
    const loopPoints = draftLoop ?? committedLoop;
    const hasMarkers = loopPoints.inMs !== null || loopPoints.loopStartMs !== null || loopPoints.outMs !== null;

    const playback = useClipPlayback(clip);
    const { playing, position, setPosition, finished, loop, setLoop, play, stop, setGain } = playback;
    // The clip's gain applies to what is heard here too, so aligning a clip is something to listen to
    // and not only a number - folded in by the same `clipVolume` the game uses. The volume slider
    // stays the author's own monitoring level.
    useEffect(
        () => setGain(clipVolume({ gainDb: committedGainDb }, muted ? 0 : volume)),
        [muted, volume, committedGainDb, setGain],
    );
    const totalSamples = clip ? clipLength(clip) : 0;

    // ---- loading -----------------------------------------------------------

    useEffect(() => {
        if (!context || !asset || released) {
            return;
        }
        let mounted = true;
        setLoading(true);
        setFailure(null);
        const assetsService = context.services.get<AssetsService>(Services.Assets);
        void assetsService
            .fetch(asset)
            .then(async result => {
                if (!mounted) {
                    return;
                }
                if (!result.success) {
                    console.warn(`[assets] could not read ${asset.id}: ${result.error ?? ""}`);
                    setFailure({ code: result.code });
                    setLoading(false);
                    return;
                }
                setMetadata(result.data.metadata);
                const bytes = new Uint8Array(result.data.data as ArrayLike<number>);
                const audioContext = decodingContext(result.data.metadata?.sampleRate);
                try {
                    const decoded = await audioContext.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
                    if (!mounted) {
                        return;
                    }
                    const loaded = fromAudioBuffer(decoded);
                    const assetKey = `${asset.id}:${asset.hash}`;
                    if (fittedAssetKeyRef.current !== assetKey) {
                        fittedAssetKeyRef.current = assetKey;
                        setView(fitAll(clipLength(loaded)));
                    }
                    setClip(loaded);
                } catch (decodeError) {
                    if (mounted) {
                        console.warn(`[assets] could not decode ${asset.id}`, decodeError);
                        setFailure({ code: ASSET_UNDECODABLE });
                    }
                } finally {
                    void audioContext.close();
                    if (mounted) {
                        setLoading(false);
                    }
                }
            })
            .catch(fetchError => {
                if (mounted) {
                    console.warn(`[assets] could not read ${asset.id}`, fetchError);
                    setFailure({});
                    setLoading(false);
                }
            });
        return () => {
            mounted = false;
        };
    }, [context, asset?.id, asset?.hash, released]);

    // A newly decoded clip has its own length; keep the view and selection inside it.
    useEffect(() => {
        if (!clip) {
            return;
        }
        setView(current => clampView(current, clipLength(clip)));
        setSelection(current => {
            if (!current) {
                return null;
            }
            const length = clipLength(clip);
            return current.start >= length ? null : { start: current.start, end: Math.min(current.end, length) };
        });
    }, [clip]);

    // A new clip opens the seam at the default zoom and has its levels measured - a few slices per
    // task, so the waveform paints and answers clicks while the measurement runs.
    useEffect(() => {
        setLevels(null);
        if (!clip) {
            return;
        }
        setSeamHalfWindow(clampHalfWindow(SEAM_DEFAULT_HALF_SECONDS * clip.sampleRate, clip.sampleRate));
        setWaveAmplitude(1);
        setSeamAmplitude(1);
        const controller = new AbortController();
        void measureLevelsInSlices(clip, controller.signal).then(result => {
            if (result && !controller.signal.aborted) {
                setLevels(result);
            }
        });
        return () => controller.abort();
    }, [clip]);

    const hasSelection = Boolean(selection && selection.end > selection.start);

    // ---- in and out points -------------------------------------------------

    // The region and the gain ride with the asset record, so they survive closing the tab and are
    // visible to anything else reading the asset - the game bundle included. Nothing else is: how a
    // region with no out point ends is worked out from the markers wherever the clip plays (see
    // `clipSoundConfig`), so the record never needs a fact about the file.
    const persistAuthoring = useCallback(
        (next: ClipAuthoring, changed: { loop: boolean; gain: boolean }) => {
            if (!context || !asset) {
                return;
            }
            void context.services.get<AssetsService>(Services.Assets).patchAssetExtras(asset, {
                ...(changed.loop
                    ? {
                        audioLoop: toAssetLoop(next.loop),
                        // Drop the superseded list, so a record never carries both shapes.
                        cuePoints: undefined,
                    }
                    : {}),
                ...(changed.gain ? { audioGain: toAssetGain(next.gainDb) } : {}),
            });
        },
        [context, asset],
    );

    /**
     * What was last written to the asset. Persisting from here rather than from each command means
     * undo and redo save their result too - they are edits like any other, and a region that reverts
     * on screen but not on disk is the bug this avoids.
     */
    const persistedRef = useRef<ClipAuthoring | null>(null);
    const loadedAssetRef = useRef(asset?.id);

    useEffect(() => {
        if (loadedAssetRef.current === asset?.id) {
            return;
        }
        loadedAssetRef.current = asset?.id;
        persistedRef.current = null;
        // A different asset is a different stack, and the stored state is its baseline rather than a
        // step - so clear rather than checkpoint.
        setCommitted(authoringFromExtras(asset?.extras));
        loopHistory.clear();
    }, [asset?.id]);

    useEffect(() => {
        if (persistedRef.current === null) {
            // First pass for this asset: adopt what is already stored as the baseline.
            persistedRef.current = committed;
            return;
        }
        const changed = {
            loop: !sameLoop(persistedRef.current.loop, committed.loop),
            gain: persistedRef.current.gainDb !== committed.gainDb,
        };
        if (!changed.loop && !changed.gain) {
            return;
        }
        persistedRef.current = committed;
        persistAuthoring(committed, changed);
    }, [committed, persistAuthoring]);

    const commitAuthoring = useCallback(
        (next: ClipAuthoring, entry: "workspace.history.entry.audioMarkers" | "workspace.history.entry.audioGain") => {
            setDraftLoop(null);
            // A commit that changes nothing must not push a step, or undo starts needing repeated
            // presses to get anywhere.
            if (sameLoop(committed.loop, next.loop) && committed.gainDb === next.gainDb) {
                return;
            }
            loopHistory.checkpoint({ key: entry });
            setCommitted(next);
        },
        [committed, loopHistory],
    );

    const commitLoop = useCallback(
        (next: LoopPoints) => commitAuthoring({ ...committed, loop: next }, "workspace.history.entry.audioMarkers"),
        [commitAuthoring, committed],
    );

    const commitGain = useCallback(
        (nextDb: number) => {
            if (freeze.frozen) {
                return;
            }
            commitAuthoring({ ...committed, gainDb: nextDb }, "workspace.history.entry.audioGain");
        },
        [commitAuthoring, committed, freeze.frozen],
    );

    /** Set the gain from the measured loudness, to the one level Studio aligns every clip to. */
    const alignLoudness = useCallback(() => {
        if (levels?.loudnessLufs === null || levels?.loudnessLufs === undefined) {
            return;
        }
        commitGain(alignedGainDb(levels.loudnessLufs));
    }, [levels, commitGain]);

    const sampleToMs = useCallback(
        (sample: number) => (clip ? Math.max(0, Math.round((sample / clip.sampleRate) * 1000)) : 0),
        [clip],
    );

    /** Mark one marker at the playhead - the three toolbar buttons and their I/L/O shortcuts. */
    const markLoopPoint = useCallback(
        (end: LoopEnd) => {
            if (clip) {
                commitLoop(markPoint(committedLoop, end, sampleToMs(position)));
            }
        },
        [clip, commitLoop, committedLoop, position, sampleToMs],
    );

    /**
     * The three the waveform drives: clearing a marker, dragging one, and the commit at the end of
     * that drag. They refuse inside the handler rather than by being withheld from the child, because
     * `WaveformView` takes all three as required props. Measured while frozen before this: a marker
     * dragged to a new place, the status bar read the new time, and the asset record still held the
     * old one.
     */
    const clearLoopPoint = useCallback(
        (end: LoopEnd) => {
            if (freeze.frozen) {
                return;
            }
            commitLoop(clearPoint(committedLoop, end));
        },
        [commitLoop, freeze.frozen, committedLoop],
    );

    /**
     * Back to an unmarked clip: no in, loop or out point, so the whole file plays and loops, which is
     * what the asset did before anything was marked. One undo step, like any other marker change.
     */
    const clearAllMarkers = useCallback(() => {
        if (freeze.frozen) {
            return;
        }
        commitLoop(EMPTY_LOOP);
    }, [commitLoop, freeze.frozen]);

    const dragLoopPoint = useCallback(
        (end: LoopEnd, sample: number) => {
            if (clip && !freeze.frozen) {
                // markPoint, not a raw assignment: dragging one end past the other has to resolve
                // the same way as marking it there, or the drag could build an inverted region.
                setDraftLoop(markPoint(draftLoop ?? committedLoop, end, sampleToMs(sample)));
            }
        },
        [clip, draftLoop, freeze.frozen, committedLoop, sampleToMs],
    );

    const endLoopDrag = useCallback(() => {
        if (draftLoop && !freeze.frozen) {
            commitLoop(draftLoop);
        }
    }, [draftLoop, commitLoop, freeze.frozen]);


    // ---- transport ---------------------------------------------------------

    const playhead = position;

    /**
     * What a press of play auditions.
     *
     * A selection always wins - that is the author pointing at a range. Failing that, a looping
     * transport auditions the *authored* region, so the intro plays once and playback returns to
     * the loop point exactly the way the shipped game will do it. Hearing that before shipping is
     * the only way to tell a good loop point from a bad one, and no other surface can play it.
     *
     * Gated on the loop toggle rather than applied always: with looping off, play still means
     * "play the file from here", so the samples outside the region stay auditionable without
     * clearing the markers that describe it.
     */
    const auditionRange = useMemo<PlayRange | null>(() => {
        if (hasSelection && selection) {
            return selection;
        }
        if (!clip || !loop) {
            return null;
        }
        const { inMs, loopStartMs, outMs } = loopPoints;
        if (inMs === null && loopStartMs === null && outMs === null) {
            return null;
        }
        // Clamped to the clip: markers outlive the file they were marked on, and a range running
        // past the buffer makes Web Audio quietly fall back to looping the whole thing.
        const toSample = (ms: number) => Math.min(totalSamples, Math.round((ms / 1000) * clip.sampleRate));
        const start = inMs === null ? 0 : toSample(inMs);
        const end = outMs === null ? totalSamples : toSample(outMs);
        if (end <= start) {
            return null;
        }
        return {
            start,
            end,
            ...(loopStartMs === null ? {} : { loopStart: toSample(loopStartMs) }),
        };
    }, [clip, loop, loopPoints, hasSelection, selection, totalSamples]);

    const togglePlay = useCallback(() => {
        if (playing) {
            stop();
            return;
        }
        play(resolvePlayStart({ position, selection: auditionRange, totalSamples, finished }), auditionRange);
    }, [playing, stop, play, position, auditionRange, totalSamples, finished]);

    /** Where the loop turns around, read the way the running game reads the markers. */
    const seam = useMemo(
        () => (clip ? resolveLoopSeam(loopPoints, totalSamples, clip.sampleRate) : null),
        [clip, loopPoints, totalSamples],
    );

    /**
     * Play across the seam and stop. Looping whatever the repeat toggle says: the turnaround is the
     * whole point, and a run that stopped at the out point would never reach it.
     */
    const auditionSeam = useCallback(() => {
        if (!clip || !seam) {
            return;
        }
        const plan = planSeamAudition(seam, clip.sampleRate);
        play(plan.from, plan.range, { looping: true, stopAfterSeconds: plan.seconds });
    }, [clip, seam, play]);

    const seekTo = useCallback(
        (sample: number) => {
            stop();
            setPosition(Math.max(0, Math.min(Math.max(0, totalSamples - 1), Math.round(sample))));
        },
        [stop, setPosition, totalSamples],
    );

    const nudge = useCallback(
        (seconds: number) => {
            if (clip) {
                seekTo(position + seconds * clip.sampleRate);
            }
        },
        [clip, position, seekTo],
    );

    // Follow the playhead once it leaves the visible window.
    useEffect(() => {
        if (!playing || !clip) {
            return;
        }
        setView(current => ensureVisible(current, clipLength(clip), Math.round(playhead)));
    }, [playing, playhead, clip]);

    // Kept-alive tabs stay mounted while hidden; hidden tabs must not keep sounding.
    useEffect(() => {
        if (!active) {
            stop();
        }
    }, [active, stop]);

    // A hidden tab keeps its decoded clip only for the grace period, so a quick switch back is free.
    // Showing it again clears the release state and rebuilds what was let go.
    useEffect(() => {
        if (active) {
            setReleased(false);
            return;
        }
        const timer = window.setTimeout(() => setReleased(true), HIDDEN_RELEASE_GRACE_MS);
        return () => window.clearTimeout(timer);
    }, [active]);

    // Let the decoded PCM and measured levels go while released; the loading effect above reads and
    // decodes the clip again when the tab becomes active. View, selection and playhead are kept.
    useEffect(() => {
        if (!released) {
            return;
        }
        setClip(null);
        setLevels(null);
        setLoading(true);
    }, [released]);

    const wheelRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = wheelRef.current;
        if (!element || !clip) {
            return;
        }
        // Non-passive: zooming has to be able to cancel the page's own scroll.
        const onWheel = (event: WheelEvent) => {
            // Option/Alt magnifies the samples vertically; checked first, because a trackpad pinch
            // arrives as a ctrl+wheel and must keep meaning "zoom the time axis".
            if (event.altKey) {
                event.preventDefault();
                setWaveAmplitude(current => stepAmplitude(current, event.deltaY));
                return;
            }
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                const rect = element.getBoundingClientRect();
                setView(current => {
                    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
                    const anchor = current.start + ratio * (current.end - current.start);
                    return zoomAt(current, clipLength(clip), event.deltaY < 0 ? 1.2 : 1 / 1.2, anchor);
                });
                return;
            }
            // A waveform scrolls sideways: take whichever axis the wheel or trackpad reports,
            // rather than leaving a plain vertical wheel doing nothing over a zoomed-in clip.
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            if (delta !== 0) {
                event.preventDefault();
                setView(current => scrollByFraction(current, clipLength(clip), delta / 400));
            }
        };
        element.addEventListener("wheel", onWheel, { passive: false });
        return () => element.removeEventListener("wheel", onWheel);
    }, [clip]);

    // ---- keybindings -------------------------------------------------------

    const zoomBy = useCallback(
        (factor: number) => {
            setView(current => zoomAt(current, totalSamples, factor, playing ? position : (current.start + current.end) / 2));
        },
        [totalSamples, playing, position],
    );

    const selectAll = useCallback(() => {
        if (totalSamples > 0) {
            setSelection({ start: 0, end: totalSamples });
        }
    }, [totalSamples]);

    /** Jump to a marker, so a long clip is navigable by the points on it. */
    const goToLoopPoint = useCallback(
        (end: LoopEnd) => {
            const ms = loopPointAt(loopPoints, end);
            if (!clip || ms === null) {
                return;
            }
            const target = Math.round((ms / 1000) * clip.sampleRate);
            seekTo(target);
            setView(current => ensureVisible(current, clipLength(clip), target));
        },
        [clip, loopPoints, seekTo],
    );

    const keybindings = useMemo<KeybindingDefinition[]>(
        () => [
            { id: "play-pause", key: "space", description: "Play or pause", handler: togglePlay },
            { id: "audition-seam", key: "shift+space", description: "Audition loop seam", handler: auditionSeam },
            { id: "to-start", key: "home", description: "Go to start", handler: () => seekTo(0) },
            { id: "to-end", key: "end", description: "Go to end", handler: () => seekTo(totalSamples) },
            { id: "nudge-back", key: "arrowleft", description: "Nudge back", handler: () => nudge(-NUDGE_SECONDS) },
            { id: "nudge-forward", key: "arrowright", description: "Nudge forward", handler: () => nudge(NUDGE_SECONDS) },
            {
                id: "nudge-back-coarse",
                key: "shift+arrowleft",
                description: "Nudge back a second",
                handler: () => nudge(-NUDGE_SECONDS_COARSE),
            },
            {
                id: "nudge-forward-coarse",
                key: "shift+arrowright",
                description: "Nudge forward a second",
                handler: () => nudge(NUDGE_SECONDS_COARSE),
            },
            // The three markers own I, L and O - one letter each, bare to set, shift to jump,
            // mod+shift to clear. The transport's repeat toggle gave up L for that and took R
            // (its button has always been the Repeat icon); a marker family with a hole in it
            // would cost more than one relocated toggle.
            //
            // These keys are the *fallback*. What actually fires is resolved by catalog id
            // (`catalogPrefix` + `id`) in `KeybindingService.getEffectiveKey`, so every one of
            // them also has an entry in `keybindingCatalog.ts` - and `keybindingCatalog.test.ts`
            // fails the build if the two ever disagree again.
            //
            // The three that SET a marker go through the freeze guard; the shift+ pair only moves
            // the playhead to one, so it keeps working on a frozen project. A keybinding has no
            // control to grey out, which is what `freeze.run` is for.
            { id: "loop", key: "r", description: "Toggle loop", handler: () => setLoop(value => !value) },
            { id: "mark-in", key: "i", description: "Set in point", handler: freeze.run(() => markLoopPoint("in")) },
            { id: "mark-loop", key: "l", description: "Set loop point", handler: freeze.run(() => markLoopPoint("loop")) },
            { id: "mark-out", key: "o", description: "Set out point", handler: freeze.run(() => markLoopPoint("out")) },
            { id: "go-to-in", key: "shift+i", description: "Go to in point", handler: () => goToLoopPoint("in") },
            { id: "go-to-loop", key: "shift+l", description: "Go to loop point", handler: () => goToLoopPoint("loop") },
            { id: "go-to-out", key: "shift+o", description: "Go to out point", handler: () => goToLoopPoint("out") },
            // Clearing a marker is as much a write as setting one.
            { id: "clear-in", key: "mod+shift+i", description: "Clear in point", handler: freeze.run(() => clearLoopPoint("in")) },
            {
                id: "clear-loop",
                key: "mod+shift+l",
                description: "Clear loop point",
                handler: freeze.run(() => clearLoopPoint("loop")),
            },
            { id: "clear-out", key: "mod+shift+o", description: "Clear out point", handler: freeze.run(() => clearLoopPoint("out")) },
            { id: "clear-markers", key: "mod+shift+backspace", description: "Clear all markers", handler: freeze.run(clearAllMarkers) },
            // Undo and redo restore a marker and are saved like any other change, so they reach the
            // record without ever going through `commitLoop` - which is why they need the guard too.
            { id: "undo", key: "mod+z", description: "Undo marker change", handler: freeze.run(() => void loopHistory.undo()) },
            { id: "redo", key: "mod+shift+z", description: "Redo marker change", handler: freeze.run(() => void loopHistory.redo()) },
            { id: "select-all", key: "mod+a", description: "Select whole clip", handler: selectAll },
            { id: "clear-selection", key: "escape", description: "Clear selection", handler: () => setSelection(null) },
            { id: "zoom-in", key: "=", description: "Zoom in", handler: () => zoomBy(1.4) },
            { id: "zoom-out", key: "-", description: "Zoom out", handler: () => zoomBy(1 / 1.4) },
            { id: "zoom-fit", key: "0", description: "Fit whole clip", handler: () => setView(fitAll(totalSamples)) },
        ],
        [togglePlay, auditionSeam, seekTo, totalSamples, nudge, setLoop, markLoopPoint, goToLoopPoint, clearLoopPoint, clearAllMarkers, selectAll, zoomBy, freeze],
    );

    useKeybindings({
        keybindings,
        enabled: Boolean(clip),
        when: whenEditorFocused(tabId),
        idPrefix: `audio-preview-${tabId}`,
        catalogPrefix: "assets.audio.",
    });
    // The toolbar names the key each of its buttons shares with the keyboard, as rebound in Settings.
    const shortcuts = useShortcutLabels();
    const key = (id: string) => shortcuts.forBinding(`assets.audio.${id}`);
    // A write button that is off for the freeze carries the reason instead of a key.
    const writeKey = (id: string) => (freeze.frozen ? undefined : key(id));

    // ---- render ------------------------------------------------------------

    const selectionSeconds = useMemo(
        () => (clip && hasSelection && selection ? (selection.end - selection.start) / clip.sampleRate : 0),
        [clip, hasSelection, selection],
    );

    if (loading) {
        return (
            <div className="flex h-full items-center justify-center bg-surface">
                <div className="flex items-center gap-2 text-fg-muted">
                    <RefreshCw className="h-5 w-5 animate-spin" />
                    <span>{t("assets.audio.loading")}</span>
                </div>
            </div>
        );
    }

    if (notice || !clip) {
        return (
            <div className="flex h-full items-center justify-center bg-surface p-4">
                <div className="flex max-w-md items-start gap-2 rounded-md bg-danger/10 p-4 text-danger">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                        <p className="font-medium">{t("assets.audio.loadError")}</p>
                        {notice && <p className="mt-1 text-sm text-danger/80">{notice}</p>}
                    </div>
                </div>
            </div>
        );
    }


    const duration = clipDuration(clip);
    const waveformMaxHeight = MAX_LANE_HEIGHT_PX * Math.min(2, Math.max(1, clip.channels.length));
    const separator = <span className="mx-1.5 h-4 w-px shrink-0 bg-edge" />;

    return (
        <div className="flex h-full flex-col bg-surface" data-help-topic="audioClips">
            {/* Transport, view and marker controls. Everything else is a gesture or a shortcut. */}
            <TooltipGroup className="flex shrink-0 flex-wrap items-center gap-1 border-b border-edge bg-surface-raised px-2 py-1.5">
                <button
                    type="button"
                    onClick={togglePlay}
                    className={ICON_BUTTON_CLASS}
                    data-tip={playing ? t("assets.audio.pause") : t("assets.audio.play")} aria-label={playing ? t("assets.audio.pause") : t("assets.audio.play")}
                    data-tip-shortcut={key("play-pause")}
                >
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <button
                    type="button"
                    onClick={() => seekTo(hasSelection && selection ? selection.start : 0)}
                    className={ICON_BUTTON_CLASS}
                    data-tip={t("assets.audio.editor.toStart")} aria-label={t("assets.audio.editor.toStart")}
                    data-tip-shortcut={key("to-start")}
                >
                    <SkipBack className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    onClick={() => setLoop(value => !value)}
                    className={controlButtonClass(loop)}
                    data-tip={t("assets.audio.editor.loop")} aria-label={t("assets.audio.editor.loop")}
                    data-tip-shortcut={key("loop")}
                >
                    <Repeat className="h-4 w-4" />
                </button>

                {separator}

                <span className="shrink-0 tabular-nums text-xs text-fg-muted">
                    {formatTime(position / clip.sampleRate)} / {formatTime(duration)}
                </span>

                {separator}

                <button type="button" onClick={() => zoomBy(1 / 1.4)} className={ICON_BUTTON_CLASS} data-tip={t("assets.audio.editor.zoomOut")} data-tip-shortcut={key("zoom-out")} aria-label={t("assets.audio.editor.zoomOut")}>
                    <ZoomOut className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => zoomBy(1.4)} className={ICON_BUTTON_CLASS} data-tip={t("assets.audio.editor.zoomIn")} data-tip-shortcut={key("zoom-in")} aria-label={t("assets.audio.editor.zoomIn")}>
                    <ZoomIn className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    onClick={() => setView(fitAll(totalSamples))}
                    className={ICON_BUTTON_CLASS}
                    data-tip={t("assets.audio.editor.zoomFit")} aria-label={t("assets.audio.editor.zoomFit")}
                    data-tip-shortcut={key("zoom-fit")}
                >
                    <Maximize className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    disabled={!hasSelection}
                    onClick={() => selection && setView(zoomToRange(selection, totalSamples))}
                    className={ICON_BUTTON_CLASS}
                    data-tip={t("assets.audio.editor.zoomSelection")} aria-label={t("assets.audio.editor.zoomSelection")}
                >
                    <Crop className="h-4 w-4" />
                </button>

                {separator}

                {/* The only two toolbar buttons that write: they put a point on the asset record,
                    so on a frozen project they say why they are off. Everything to their left is
                    transport and zoom, which a reader needs. */}
                <button
                    type="button"
                    onClick={() => markLoopPoint("in")}
                    className={`${controlButtonClass(loopPoints.inMs !== null)} disabled:cursor-not-allowed disabled:opacity-40`}
                    {...freeze.writes(false, t("assets.audio.editor.markIn"))}
                    data-tip-shortcut={writeKey("mark-in")}
                >
                    <BetweenVerticalStart className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    onClick={() => markLoopPoint("loop")}
                    className={controlButtonClass(loopPoints.loopStartMs !== null)}
                    data-tip={t("assets.audio.editor.markLoop")} aria-label={t("assets.audio.editor.markLoop")}
                    data-tip-shortcut={key("mark-loop")}
                >
                    <IterationCw className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    onClick={() => markLoopPoint("out")}
                    className={`${controlButtonClass(loopPoints.outMs !== null)} disabled:cursor-not-allowed disabled:opacity-40`}
                    {...freeze.writes(false, t("assets.audio.editor.markOut"))}
                    data-tip-shortcut={writeKey("mark-out")}
                >
                    <BetweenVerticalEnd className="h-4 w-4" />
                </button>
                <button
                    type="button"
                    onClick={clearAllMarkers}
                    className={`${ICON_BUTTON_CLASS} disabled:cursor-not-allowed disabled:opacity-40`}
                    aria-label={t("assets.audio.editor.clearMarkers")}
                    {...freeze.writes(!hasMarkers, t("assets.audio.editor.clearMarkers"))}
                    data-tip-shortcut={writeKey("clear-markers")}
                >
                    <Eraser className="h-4 w-4" />
                </button>

                <span className="flex-1" />

                <button
                    type="button"
                    onClick={() => setMuted(value => !value)}
                    className={ICON_BUTTON_CLASS}
                    data-tip={muted ? t("assets.audio.unmute") : t("assets.audio.mute")} aria-label={muted ? t("assets.audio.unmute") : t("assets.audio.mute")}
                >
                    {muted || volume === 0 ? (
                        <VolumeX className="h-4 w-4" />
                    ) : volume < 0.5 ? (
                        <Volume1 className="h-4 w-4" />
                    ) : (
                        <Volume2 className="h-4 w-4" />
                    )}
                </button>
                <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : volume}
                    onChange={event => {
                        setVolume(Number(event.target.value));
                        setMuted(false);
                    }}
                    className="h-1 w-20 shrink-0 rounded-md bg-fill accent-fg/70"
                    aria-label={t("assets.audio.volume")}
                />
            </TooltipGroup>

            {/* Waveform: bounded, and anchored under the toolbar rather than centred - centring it
                leaves the clip floating in the middle of a tall tab with dead space above and
                below. It takes its height before the panels under it do: they get what is left and
                scroll, and in a tab too short for even the waveform it shrinks, down to a floor. No
                title attribute either: a native tooltip over the editing surface covers the very
                samples being aimed at. */}
            <div
                ref={wheelRef}
                className="flex min-h-24 grow-0 px-3 pt-2"
                style={{ flexBasis: waveformMaxHeight + 8 }}
            >
                <div className="relative h-full w-full overflow-hidden rounded-md border border-edge bg-surface-sunken">
                    <WaveformView
                        clip={clip}
                        view={view}
                        selection={selection}
                        loop={loopPoints}
                        playhead={playhead}
                        amplitude={waveAmplitude}
                        onSelectionChange={setSelection}
                        onSeek={seekTo}
                        onLoopDrag={dragLoopPoint}
                        onLoopDragEnd={endLoopDrag}
                        onClearLoopPoint={clearLoopPoint}
                        onSelectAll={selectAll}
                    />
                </div>
            </div>

            {/* What the waveform cannot show at its own scale: the loop's turnaround up close, and
                the clip's levels as numbers. */}
            <div className="flex min-h-0 flex-1 flex-wrap content-start gap-x-4 gap-y-3 overflow-y-auto px-3 pb-3 pt-3">
                <section className="flex min-w-[280px] flex-[3] flex-col">
                    <div className="flex min-h-7 items-center justify-between gap-2">
                        <FieldLabel as="div" className="mb-0">{t("assets.audio.editor.seam")}</FieldLabel>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={!seam}
                            onClick={auditionSeam}
                            data-tip={t("assets.audio.editor.auditionSeamTip", { seconds: SEAM_AUDITION_SECONDS })}
                            data-tip-shortcut={key("audition-seam")}
                        >
                            <Ear className="h-4 w-4" />
                            {t("assets.audio.editor.auditionSeam")}
                        </Button>
                    </div>
                    {/* Grows to the section's height, so its bottom edge lines up with the level
                        cards beside it. The two marker names ride inside the frame, each under the
                        half it names, rather than below it: below, they would hold the frame a line
                        short of the cards. Stacked in a narrow tab, it keeps a height of its own. */}
                    <div className="mt-1 flex min-h-32 flex-1 flex-col overflow-hidden rounded-md border border-edge bg-surface-sunken">
                        <div className="relative min-h-0 flex-1">
                            {seam && seamHalfWindow > 0 && (
                                <LoopSeamView
                                    clip={clip}
                                    seam={seam}
                                    halfWindow={seamHalfWindow}
                                    onHalfWindowChange={setSeamHalfWindow}
                                    playhead={playhead}
                                    amplitude={seamAmplitude}
                                    onAmplitudeChange={setSeamAmplitude}
                                    readOnly={freeze.frozen}
                                    onDrag={dragLoopPoint}
                                    onDragEnd={endLoopDrag}
                                />
                            )}
                        </div>
                        {seam && (
                            <div className="flex shrink-0 justify-between gap-3 border-t border-edge px-2 py-1 text-2xs tabular-nums text-fg-subtle">
                                <span>
                                    {t(`assets.audio.editor.seamEnd.${seam.endSource}`)}{" "}
                                    <span className="text-fg-muted">{formatTimeMs(seam.end / clip.sampleRate)}</span>
                                </span>
                                <span>
                                    {t(`assets.audio.editor.seamStart.${seam.startSource}`)}{" "}
                                    <span className="text-fg-muted">{formatTimeMs(seam.start / clip.sampleRate)}</span>
                                </span>
                            </div>
                        )}
                    </div>
                </section>

                <section className="flex min-w-[200px] flex-1 flex-col">
                    <div className="flex min-h-7 items-center">
                        <FieldLabel as="div" className="mb-0">{t("assets.audio.editor.levels")}</FieldLabel>
                    </div>
                    <dl className="mt-1 space-y-1 rounded-md border border-edge bg-surface-raised p-3 text-xs">
                        {[
                            {
                                label: t("assets.audio.editor.peak"),
                                value: levels && `${withGain(levels.peakDb, committedGainDb)} dBFS`,
                            },
                            {
                                label: t("assets.audio.editor.loudness"),
                                value: levels && (levels.loudnessLufs === null
                                    ? "-"
                                    : `${withGain(levels.loudnessLufs, committedGainDb)} LUFS`),
                            },
                            {
                                label: t("assets.audio.editor.leadingSilence"),
                                value: levels && t("assets.audio.editor.seconds", { value: levels.leadingSilenceSeconds.toFixed(2) }),
                            },
                            {
                                label: t("assets.audio.editor.trailingSilence"),
                                value: levels && t("assets.audio.editor.seconds", { value: levels.trailingSilenceSeconds.toFixed(2) }),
                            },
                            {
                                label: t("assets.audio.editor.clipping"),
                                value: levels && (levels.clippedRuns === 0
                                    ? t("assets.audio.editor.clippingNone")
                                    : tn("assets.audio.editor.clippingCount", levels.clippedRuns)),
                                warn: Boolean(levels && levels.clippedRuns > 0),
                            },
                        ].map(row => (
                            <div key={row.label} className="flex justify-between gap-3">
                                <dt className="text-fg-muted">{row.label}:</dt>
                                <dd className={cn("tabular-nums", row.warn ? "text-warning" : "text-fg-muted")}>
                                    {row.value ?? "…"}
                                </dd>
                            </div>
                        ))}
                    </dl>
                    {/* The gain, and the alignment that sets it. Written to the asset, so the game
                        plays the clip at this level wherever it is used. Aligning brings the clip
                        to a loudness Studio chooses, so there is no target to fill in. */}
                    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-md border border-edge bg-surface-raised p-3 text-xs">
                        <span className="flex min-h-7 items-center self-start whitespace-nowrap text-fg-muted">{t("assets.audio.editor.gain")}:</span>
                        {/* Wraps the button under the field in a narrow column rather than squeezing it. */}
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <NumericDraftEnhancedInput
                                size="sm"
                                unit="dB"
                                className="w-24"
                                commitOn="blur"
                                draftResetKey={`${asset?.id}:${committedGainDb}`}
                                committedDisplay={committedGainDb.toFixed(1)}
                                onFiniteNumber={value => commitGain(clampGainDb(value))}
                                disabled={freeze.frozen}
                                data-tip={freeze.frozen ? freeze.reason : t("assets.audio.editor.gainTip")}
                                aria-label={t("assets.audio.editor.gain")}
                            />
                            <Button
                                size="sm"
                                variant="secondary"
                                className="whitespace-nowrap"
                                onClick={alignLoudness}
                                {...freeze.writes(
                                    !levels || levels.loudnessLufs === null,
                                    t("assets.audio.editor.alignTip"),
                                )}
                            >
                                {t("assets.audio.editor.align")}
                            </Button>
                        </div>
                    </div>
                </section>
            </div>

            {/* One status bar. Values only - the selection and the region read as ranges, the
                rest as facts.

                Each value is one unit: it never breaks across lines and is never squeezed. In a
                narrow editor group the values that do not fit drop out whole, from the right - the
                name first, then the size, the channels and the sample rate, the region, the
                selection last - by wrapping onto a second line this one-line-high strip does not
                show. The empty first item is what lets the first value wrap away too: a flex line
                keeps its first item however wide it is. Values are spaced by their own left margin
                rather than a gap, which would also space them from that empty item. */}
            <div className="flex shrink-0 border-t border-edge py-1 pr-3 text-2xs tabular-nums text-fg-subtle">
                <div className="flex h-4 min-w-0 flex-1 flex-wrap content-start items-center overflow-hidden whitespace-nowrap">
                    <span aria-hidden className="h-4 w-0" />
                    {hasSelection && selection && (
                        <span className="ml-3 text-fg-muted">
                            {formatTime(selection.start / clip.sampleRate)} – {formatTime(selection.end / clip.sampleRate)}
                            {" ("}
                            {formatTime(selectionSeconds)}
                            {")"}
                        </span>
                    )}
                    {hasMarkers && (
                        <span className="ml-3 flex items-center gap-1 text-primary">
                            <BetweenVerticalStart className="h-3 w-3" />
                            {loopPoints.inMs === null ? "--:--" : formatTime(loopPoints.inMs / 1000)}
                            {" – "}
                            {loopPoints.outMs === null ? "--:--" : formatTime(loopPoints.outMs / 1000)}
                            {loopPoints.loopStartMs !== null && (
                                <>
                                    <IterationCw className="h-3 w-3" />
                                    {formatTime(loopPoints.loopStartMs / 1000)}
                                </>
                            )}
                        </span>
                    )}
                    <span aria-hidden className="ml-3 flex-1" />
                    <span className="ml-3">{clip.sampleRate} Hz</span>
                    <span className="ml-3">{t("assets.audio.editor.channels", { count: clip.channels.length })}</span>
                    {metadata && <span className="ml-3">{(metadata.size / 1024).toFixed(1)} KB</span>}
                    <span className="ml-3 max-w-[16rem] truncate">{asset?.name}</span>
                </div>
            </div>
        </div>
    );
}
