// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevModeBundle } from "@shared/types/devMode";
import type { UISurface } from "@shared/types/ui-editor/document";
import { useDevModeInterfaceWarmup } from "./useDevModeInterfaceWarmup";

const mocks = vi.hoisted(() => ({
    warmSurfaceAssets: vi.fn(),
    warmInterfaceAssets: vi.fn(),
    releaseHeldWarmupImages: vi.fn(),
}));

vi.mock("@/lib/ui-editor/runtime/surfaceAssetWarmup", () => ({
    releaseHeldWarmupImages: mocks.releaseHeldWarmupImages,
    warmSurfaceAssets: mocks.warmSurfaceAssets,
    warmInterfaceAssets: mocks.warmInterfaceAssets,
}));
vi.mock("@/lib/workspace/hooks/useEditorFontFamily", () => ({
    warmDevModeFont: vi.fn(async () => undefined),
}));
vi.mock("@/lib/ui-editor/runtime/app/bootTiming", () => ({
    createGameBootReporter: () => ({ begin: vi.fn(), progress: vi.fn(), end: vi.fn(), firstFrame: vi.fn() }),
}));

const surface = { id: "title" } as UISurface;
const bundle = {
    bundleId: "bundle",
    ui: { uidoc: { surfaces: [surface], elements: {}, components: [] } },
    fonts: [],
} as unknown as DevModeBundle;

let visibility: DocumentVisibilityState = "visible";

function renderWarmup() {
    return renderHook(() => useDevModeInterfaceWarmup({
        bundle,
        surface,
        enabled: true,
        prewarmAssetUrls: async () => undefined,
        log: () => undefined,
    }));
}

beforeEach(() => {
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    mocks.warmSurfaceAssets.mockResolvedValue({
        assetIds: [],
        firstSurfaceAssetIds: [],
        loaded: 0,
        firstSurfaceLoaded: 0,
        failed: [],
        firstSurfaceFailed: [],
        firstSurfaceComplete: true,
        timedOut: false,
    });
    mocks.warmInterfaceAssets.mockResolvedValue({
        assetIds: [],
        firstSurfaceAssetIds: [],
        loaded: 0,
        firstSurfaceLoaded: 0,
        failed: [],
        firstSurfaceFailed: [],
        firstSurfaceComplete: true,
        timedOut: false,
    });
});

afterEach(() => {
    cleanup();
    delete (document as { visibilityState?: unknown }).visibilityState;
    mocks.warmSurfaceAssets.mockReset();
    mocks.warmInterfaceAssets.mockReset();
    mocks.releaseHeldWarmupImages.mockReset();
});

describe("Dev Mode interface warm-up lifecycle", () => {
    it("releases the held warm-up images when hidden and warms the current screen again when visible", async () => {
        const hook = renderWarmup();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        await waitFor(() => expect(mocks.warmInterfaceAssets).toHaveBeenCalledTimes(1));

        act(() => {
            visibility = "hidden";
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(mocks.releaseHeldWarmupImages).toHaveBeenCalledTimes(1);

        act(() => {
            visibility = "visible";
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await waitFor(() => expect(mocks.warmSurfaceAssets).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(mocks.warmInterfaceAssets).toHaveBeenCalledTimes(2));
    });

    it("stays ready while the pictures are warmed again, so the running game is left on screen", async () => {
        const seen: boolean[] = [];
        const hook = renderHook(() => {
            const warmup = useDevModeInterfaceWarmup({
                bundle, surface, enabled: true, prewarmAssetUrls: async () => undefined, log: () => undefined,
            });
            seen.push(warmup.ready);
            return warmup;
        });
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        seen.length = 0;

        for (const next of ["hidden", "visible"] as const) {
            act(() => {
                visibility = next;
                document.dispatchEvent(new Event("visibilitychange"));
            });
        }
        await waitFor(() => expect(mocks.warmInterfaceAssets).toHaveBeenCalledTimes(2));
        expect(seen).not.toContain(false);
    });

    it("gets ready in a window that is hidden while it launches", async () => {
        visibility = "hidden";
        const hook = renderWarmup();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        expect(mocks.warmInterfaceAssets).not.toHaveBeenCalled();

        act(() => {
            visibility = "visible";
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await waitFor(() => expect(mocks.warmInterfaceAssets).toHaveBeenCalledTimes(1));
    });

    it("releases the previous launch's held images when the bundle changes", async () => {
        const view = renderHook(
            ({ bundleId }: { bundleId: string }) => useDevModeInterfaceWarmup({
                bundle: { ...bundle, bundleId },
                surface,
                enabled: true,
                prewarmAssetUrls: async () => undefined,
                log: () => undefined,
            }),
            { initialProps: { bundleId: "bundle-one" } },
        );
        await waitFor(() => expect(view.result.current.ready).toBe(true));

        view.rerender({ bundleId: "bundle-two" });
        await waitFor(() => expect(mocks.releaseHeldWarmupImages).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(mocks.warmSurfaceAssets).toHaveBeenCalledTimes(2));
        expect(view.result.current.ready).toBe(true);
    });

    it("releases the held warm-up images on pagehide and unmount", async () => {
        const hook = renderWarmup();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));

        act(() => {
            window.dispatchEvent(new Event("pagehide"));
        });
        expect(mocks.releaseHeldWarmupImages).toHaveBeenCalledTimes(1);

        hook.unmount();
        expect(mocks.releaseHeldWarmupImages).toHaveBeenCalledTimes(2);
    });
});
