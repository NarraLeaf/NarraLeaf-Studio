// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPreviewEditor } from "./AudioPreviewEditor";
import { VideoPreviewEditor } from "./VideoPreviewEditor";

const harness = vi.hoisted(() => {
    const listeners = new Set<(asset: { id: string; hash: string }) => void>();
    const fetch = vi.fn();
    const service = {
        fetch,
        getEvents: () => ({
            on: (_event: string, listener: (asset: { id: string; hash: string }) => void) => {
                listeners.add(listener);
                return () => listeners.delete(listener);
            },
        }),
    };
    const filmstrips: Array<{ dispose: ReturnType<typeof vi.fn> }> = [];
    const waveform: {
        clip: { channels: Float32Array[]; sampleRate: number } | null;
        view: { start: number; end: number } | null;
        selection: { start: number; end: number } | null;
        playhead: number | null;
    } = { clip: null, view: null, selection: null, playhead: null };
    const timeline: {
        view: { start: number; end: number } | null;
        selection: { start: number; end: number } | null;
        playhead: number | null;
    } = { view: null, selection: null, playhead: null };
    const videoFrame = { src: null as string | null };
    const fakeVideo = {
        duration: 10,
        videoWidth: 1280,
        videoHeight: 720,
        currentTime: 0,
        muted: false,
        playbackRate: 1,
        loop: false,
        paused: true,
        seeking: false,
        pause: vi.fn(),
        play: vi.fn(async () => undefined),
        load: vi.fn(),
        removeAttribute: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        requestVideoFrameCallback: vi.fn(() => 1),
        cancelVideoFrameCallback: vi.fn(),
    };
    return {
        listeners,
        fetch,
        context: { services: { get: () => service } },
        filmstrips,
        waveform,
        timeline,
        videoFrame,
        fakeVideo,
    };
});

vi.mock("@/apps/workspace/context", () => ({ useWorkspace: () => ({ context: harness.context }) }));
vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, tn: (key: string) => key, locale: "en" }),
}));
vi.mock("@/apps/workspace/components/ui/freezeGuard", async () => {
    const actual = await vi.importActual<typeof import("@/apps/workspace/components/ui/freezeGuard")>(
        "@/apps/workspace/components/ui/freezeGuard",
    );
    return { ...actual, useFreezeGuard: () => actual.makeFreezeGuard(false, "") };
});
vi.mock("@/apps/workspace/hooks", () => ({
    useKeybindings: () => undefined,
    whenEditorFocused: () => () => true,
    useHistoryScope: () => ({ clear: vi.fn(), checkpoint: vi.fn(), undo: vi.fn(), redo: vi.fn() }),
}));
vi.mock("@/apps/workspace/hooks/useShortcutLabels", () => ({
    useShortcutLabels: () => ({ forBinding: () => "" }),
}));
vi.mock("./useAssetReadNotice", () => ({ useAssetReadNotice: () => null }));
vi.mock("@/apps/workspace/components/layout/EditorProjectUndoKeybindings", () => ({
    EditorProjectUndoKeybindings: () => null,
}));
vi.mock("./audio/levels", () => ({
    measureLevelsInSlices: () => new Promise(() => undefined),
}));
vi.mock("./audio/WaveformView", () => ({
    WaveformView: (props: {
        clip: { channels: Float32Array[]; sampleRate: number };
        view: { start: number; end: number };
        selection: { start: number; end: number } | null;
        playhead: number | null;
        onSelectionChange: (range: { start: number; end: number } | null) => void;
        onSeek: (sample: number) => void;
    }) => {
        harness.waveform.clip = props.clip;
        harness.waveform.view = props.view;
        harness.waveform.selection = props.selection;
        harness.waveform.playhead = props.playhead;
        return (
            <div data-testid="waveform" data-samples={props.clip.channels[0]?.length ?? 0}>
                <button type="button" data-testid="audio-select" onClick={() => props.onSelectionChange({ start: 1000, end: 5000 })} />
                <button type="button" data-testid="audio-seek" onClick={() => props.onSeek(12000)} />
            </div>
        );
    },
}));
vi.mock("./audio/LoopSeamView", () => ({
    LoopSeamView: () => null,
    SEAM_DEFAULT_HALF_SECONDS: 0.5,
    clampHalfWindow: (samples: number) => samples,
}));
vi.mock("./video/filmstrip", () => ({
    FilmstripDecoder: class {
        dispose = vi.fn();
        constructor(..._args: unknown[]) {
            harness.filmstrips.push(this);
        }
        frameAt() { return undefined; }
        nearestFrame() { return undefined; }
        request() {}
    },
}));
vi.mock("./video/VideoTimelineView", () => ({
    FILMSTRIP_HEIGHT: 40,
    timelineHeight: (hasAudio: boolean) => (hasAudio ? 80 : 40),
    VideoTimelineView: (props: {
        view: { start: number; end: number };
        selection: { start: number; end: number } | null;
        playhead: number;
        onSelectionChange: (range: { start: number; end: number } | null) => void;
        onSeek: (ms: number) => void;
    }) => {
        harness.timeline.view = props.view;
        harness.timeline.selection = props.selection;
        harness.timeline.playhead = props.playhead;
        return (
            <div data-testid="video-timeline">
                <button type="button" data-testid="video-select" onClick={() => props.onSelectionChange({ start: 1000, end: 5000 })} />
                <button type="button" data-testid="video-seek" onClick={() => props.onSeek(4000)} />
            </div>
        );
    },
}));
vi.mock("./video/VideoFrameView", async () => {
    const React = await import("react");
    return {
        VideoFrameView: (props: {
            src: string;
            videoRef: (element: HTMLVideoElement | null) => void;
            onLoadedMetadata: (element: HTMLVideoElement) => void;
        }) => {
            harness.videoFrame.src = props.src;
            React.useEffect(() => {
                props.videoRef(harness.fakeVideo as unknown as HTMLVideoElement);
                return () => props.videoRef(null);
            }, [props.videoRef]);
            React.useEffect(() => {
                harness.fakeVideo.currentTime = 0;
                props.onLoadedMetadata(harness.fakeVideo as unknown as HTMLVideoElement);
            }, [props.src, props.onLoadedMetadata]);
            return React.createElement("div", { "data-testid": "video-frame", "data-src": props.src });
        },
    };
});

const create = vi.fn();
const revoke = vi.fn();

class FakeAudioContext {
    async decodeAudioData(): Promise<AudioBuffer> {
        return {
            numberOfChannels: 1,
            sampleRate: 48000,
            length: 48000,
            getChannelData: () => new Float32Array(48000),
        } as unknown as AudioBuffer;
    }
    async close(): Promise<void> {}
}

class FakeResizeObserver {
    observe(): void {}
    disconnect(): void {}
    unobserve(): void {}
}

beforeEach(() => {
    harness.fetch.mockReset();
    harness.fetch.mockResolvedValue({
        success: true,
        data: { data: new Uint8Array([1, 2, 3, 4]), metadata: { sampleRate: 48000 } },
    });
    harness.listeners.clear();
    harness.filmstrips.length = 0;
    harness.waveform.clip = null;
    harness.waveform.view = null;
    harness.waveform.selection = null;
    harness.waveform.playhead = null;
    harness.timeline.view = null;
    harness.timeline.selection = null;
    harness.timeline.playhead = null;
    harness.videoFrame.src = null;
    Object.values(harness.fakeVideo).forEach(value => {
        if (typeof value === "function" && "mockClear" in value) {
            (value as ReturnType<typeof vi.fn>).mockClear();
        }
    });
    harness.fakeVideo.currentTime = 0;
    create.mockReset();
    revoke.mockReset();
    create.mockImplementation((_blob: Blob) => `blob:${create.mock.calls.length}`);
    const NativeURL = URL;
    vi.stubGlobal("URL", class extends NativeURL {
        static createObjectURL = create;
        static revokeObjectURL = revoke;
    });
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("asset preview resource release", () => {
    it("keeps audio through the hidden grace period, releases decoded samples after it, and rebuilds on return", async () => {
        const asset = { id: "audio", hash: "original", name: "clip.wav", ext: "wav" };
        const view = render(<AudioPreviewEditor tabId="audio" payload={{ asset } as never} active />);
        await waitFor(() => expect(screen.getByTestId("waveform")).toBeTruthy());
        expect(harness.fetch).toHaveBeenCalledTimes(1);
        expect(harness.waveform.clip?.channels[0]?.length).toBe(48000);
        fireEvent.click(screen.getByLabelText("assets.audio.editor.zoomIn"));
        fireEvent.click(screen.getByTestId("audio-select"));
        fireEvent.click(screen.getByTestId("audio-seek"));
        const zoomedView = { ...harness.waveform.view! };
        expect(zoomedView.end - zoomedView.start).toBeLessThan(48000);

        vi.useFakeTimers();
        view.rerender(<AudioPreviewEditor tabId="audio" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(30_000));
        view.rerender(<AudioPreviewEditor tabId="audio" payload={{ asset } as never} active />);
        expect(harness.fetch).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("waveform")).toBeTruthy();

        view.rerender(<AudioPreviewEditor tabId="audio" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(44_999));
        expect(screen.getByTestId("waveform")).toBeTruthy();
        act(() => vi.advanceTimersByTime(1));
        expect(screen.queryByTestId("waveform")).toBeNull();

        vi.useRealTimers();
        view.rerender(<AudioPreviewEditor tabId="audio" payload={{ asset } as never} active />);
        await waitFor(() => expect(harness.fetch).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.getByTestId("waveform")).toBeTruthy());
        expect(harness.waveform.clip?.channels[0]?.length).toBe(48000);
        expect(harness.waveform.view).toEqual(zoomedView);
        expect(harness.waveform.selection).toEqual({ start: 1000, end: 5000 });
        expect(harness.waveform.playhead).toBe(12000);
    });

    it("keeps video through the hidden grace period, releases bytes, URL, filmstrip and video after it, and rebuilds on return", async () => {
        const asset = { id: "video", hash: "original", name: "clip.mp4", ext: "mp4" };
        const view = render(<VideoPreviewEditor tabId="video" payload={{ asset } as never} active />);
        await waitFor(() => expect(screen.getByTestId("video-frame")).toBeTruthy());
        await waitFor(() => expect(harness.filmstrips).toHaveLength(1));
        await waitFor(() => expect(screen.getByTestId("video-timeline")).toBeTruthy());
        expect(harness.fetch).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByTestId("video-select"));
        fireEvent.click(screen.getByTestId("video-seek"));
        const keptView = { ...harness.timeline.view! };
        const keptSelection = { ...harness.timeline.selection! };

        vi.useFakeTimers();
        view.rerender(<VideoPreviewEditor tabId="video" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(30_000));
        view.rerender(<VideoPreviewEditor tabId="video" payload={{ asset } as never} active />);
        expect(harness.fetch).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("video-frame")).toBeTruthy();

        view.rerender(<VideoPreviewEditor tabId="video" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(44_999));
        expect(screen.getByTestId("video-frame")).toBeTruthy();
        act(() => vi.advanceTimersByTime(1));
        expect(screen.queryByTestId("video-frame")).toBeNull();
        expect(revoke).toHaveBeenCalledWith("blob:1");
        expect(harness.filmstrips[0].dispose).toHaveBeenCalled();
        expect(harness.fakeVideo.removeAttribute).toHaveBeenCalledWith("src");
        expect(harness.fakeVideo.load).toHaveBeenCalled();

        vi.useRealTimers();
        view.rerender(<VideoPreviewEditor tabId="video" payload={{ asset } as never} active />);
        await waitFor(() => expect(harness.fetch).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.getByTestId("video-frame")).toBeTruthy());
        await waitFor(() => expect(harness.filmstrips.length).toBeGreaterThan(1));
        await waitFor(() => expect(screen.getByTestId("video-timeline")).toBeTruthy());
        expect(harness.filmstrips[harness.filmstrips.length - 1].dispose).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledTimes(2);
        expect(harness.videoFrame.src).toBe("blob:2");
        expect(harness.timeline.view).toEqual(keptView);
        expect(harness.timeline.selection).toEqual(keptSelection);
        expect(harness.timeline.playhead).toBe(4000);
        expect(harness.fakeVideo.currentTime).toBeCloseTo(4);
    });
});
