import { afterEach, describe, expect, it, vi } from "vitest";
import {
    RUNTIME_RUNNER_IDLE_POLL_MS,
    RUNTIME_RUNNER_IDLE_STOP_MS,
    watchRuntimeIdle,
} from "./runtimeIdleWatch";

afterEach(() => {
    vi.useRealTimers();
});

describe("watchRuntimeIdle", () => {
    it("does not stop an inactive manager", () => {
        vi.useFakeTimers();
        const onIdle = vi.fn();
        const stop = watchRuntimeIdle({
            isActive: () => false,
            onIdle,
            getSystemIdleSeconds: () => RUNTIME_RUNNER_IDLE_STOP_MS / 1000,
        });

        vi.advanceTimersByTime(RUNTIME_RUNNER_IDLE_POLL_MS * 2);
        expect(onIdle).not.toHaveBeenCalled();
        stop();
    });

    it("stops an active runtime once the system idle clock reaches the deadline", () => {
        vi.useFakeTimers();
        let idleSeconds = 0;
        const onIdle = vi.fn();
        const stop = watchRuntimeIdle({
            isActive: () => true,
            onIdle,
            getSystemIdleSeconds: () => idleSeconds,
        });

        vi.advanceTimersByTime(RUNTIME_RUNNER_IDLE_POLL_MS);
        expect(onIdle).not.toHaveBeenCalled();

        idleSeconds = RUNTIME_RUNNER_IDLE_STOP_MS / 1000;
        vi.advanceTimersByTime(RUNTIME_RUNNER_IDLE_POLL_MS);
        expect(onIdle).toHaveBeenCalledTimes(1);
        stop();
    });

    it("ignores an unavailable idle clock", () => {
        vi.useFakeTimers();
        const onIdle = vi.fn();
        const stop = watchRuntimeIdle({
            isActive: () => true,
            onIdle,
            getSystemIdleSeconds: () => null,
        });

        vi.advanceTimersByTime(RUNTIME_RUNNER_IDLE_POLL_MS * 3);
        expect(onIdle).not.toHaveBeenCalled();
        stop();
    });
});
