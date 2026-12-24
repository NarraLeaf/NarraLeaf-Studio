import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleSessionCache, type ReleasableSession } from "./headDetectorSession";

const IDLE_MS = 60_000;

type FakeSession = ReleasableSession & { release: ReturnType<typeof vi.fn<() => Promise<void>>> };

function makeSession(): FakeSession {
    return { release: vi.fn(async () => undefined) };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("head detector session cache", () => {
    it("loads once, releases after the idle period and rebuilds on the next call", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        let session: FakeSession | null = null;
        const load = vi.fn(async () => {
            session = makeSession();
            return session;
        });

        await cache.use(load, async () => "first");
        await cache.use(load, async () => "second");
        expect(load).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
        expect(session!.release).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(session!.release).toHaveBeenCalledTimes(1);

        await cache.use(load, async () => "third");
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("does not release the session while work is still in flight", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        const session = makeSession();
        const load = vi.fn(async () => session);
        let finishWork: (() => void) | null = null;
        let markStarted: (() => void) | null = null;
        const started = new Promise<void>(resolve => {
            markStarted = resolve;
        });

        const running = cache.use(load, () => new Promise<string>(resolve => {
            finishWork = () => resolve("done");
            markStarted?.();
        }));
        await started;

        await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
        expect(session.release).not.toHaveBeenCalled();

        finishWork!();
        await running;
        expect(session.release).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(IDLE_MS);
        expect(session.release).toHaveBeenCalledTimes(1);
    });

    it("defers dispose until in-flight work finishes", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        const session = makeSession();
        const load = vi.fn(async () => session);
        let finishWork: (() => void) | null = null;
        let markStarted: (() => void) | null = null;
        const started = new Promise<void>(resolve => {
            markStarted = resolve;
        });

        const running = cache.use(load, () => new Promise<void>(resolve => {
            finishWork = resolve;
            markStarted?.();
        }));
        await started;

        cache.dispose();
        expect(session.release).not.toHaveBeenCalled();

        finishWork!();
        await running;
        expect(session.release).toHaveBeenCalledTimes(1);
    });

    it("releases immediately when idle and reloads on the next call", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        const first = makeSession();
        const second = makeSession();
        const load = vi.fn()
            .mockResolvedValueOnce(first)
            .mockResolvedValueOnce(second);

        await cache.use(load, async () => undefined);
        cache.dispose();
        expect(first.release).toHaveBeenCalledTimes(1);

        await cache.use(load, async () => undefined);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("waits for the previous session's release before creating a new one", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        const first = makeSession();
        const second = makeSession();
        let finishRelease: (() => void) | null = null;
        first.release.mockImplementation(() => new Promise<void>(resolve => {
            finishRelease = resolve;
        }));
        const load = vi.fn()
            .mockResolvedValueOnce(first)
            .mockResolvedValueOnce(second);

        await cache.use(load, async () => undefined);
        await vi.advanceTimersByTimeAsync(IDLE_MS);
        expect(first.release).toHaveBeenCalledTimes(1);

        const next = cache.use(load, async () => "next");
        await Promise.resolve();
        expect(load).toHaveBeenCalledTimes(1);

        finishRelease!();
        await next;
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("retries a failed load on the next call", async () => {
        const cache = createIdleSessionCache<FakeSession>(IDLE_MS);
        const session = makeSession();
        const load = vi.fn()
            .mockRejectedValueOnce(new Error("model load failed"))
            .mockResolvedValueOnce(session);

        await expect(cache.use(load, async () => undefined)).rejects.toThrow("model load failed");
        await expect(cache.use(load, async () => "ok")).resolves.toBe("ok");
        expect(load).toHaveBeenCalledTimes(2);
    });
});
