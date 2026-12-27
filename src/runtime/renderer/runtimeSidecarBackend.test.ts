import { describe, expect, it, vi } from "vitest";
import { RuntimeSidecarBackend } from "./runtimeSidecarBackend";

function backend() {
    let unavailable: ((info: { pluginId: string; sidecarId: string; reason: string }) => void) | undefined;
    const bridge = {
        start: vi.fn(async () => {}),
        stop: vi.fn(async () => {}),
        request: vi.fn(async () => undefined),
        notify: vi.fn(),
        onEvent: vi.fn(() => () => {}),
        onExit: vi.fn(() => () => {}),
        onUnavailable: vi.fn((listener) => {
            unavailable = listener;
            return () => {};
        }),
    };
    const instance = new RuntimeSidecarBackend(bridge, vi.fn());
    instance.applyPack({ plugins: [{ manifest: { id: "acme.steam" }, sidecars: [{ id: "acme.steam.bridge" }] }] } as never);
    return { instance, bridge, stop: (reason: string) => unavailable?.({ pluginId: "acme.steam", sidecarId: "acme.steam.bridge", reason }) };
}

describe("RuntimeSidecarBackend.status", () => {
    it("distinguishes a sidecar absent from the build", () => {
        const { instance } = backend();
        expect(instance.status("acme.steam", "acme.steam.other")).toEqual({
            available: false,
            reason: "sidecar is not shipped for this build",
        });
    });

    it("reports the host failure reason after restart attempts are exhausted", () => {
        const { instance, stop } = backend();
        stop("SteamAPI_Init failed");
        expect(instance.status("acme.steam", "acme.steam.bridge")).toEqual({
            available: false,
            reason: "SteamAPI_Init failed",
        });
    });
});
