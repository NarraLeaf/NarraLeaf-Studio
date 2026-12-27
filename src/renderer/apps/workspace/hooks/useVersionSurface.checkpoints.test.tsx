// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VcsHistoryEntry } from "@shared/types/vcs";
import { useVersionSurface } from "./useVersionSurface";

/**
 * Whether the version list opens with its checkpoints in it, and who may change that afterwards.
 *
 * Folded is the right start only when something is left to read. A project nobody has submitted a
 * version of has nothing but checkpoints, and opened as one row saying it had been created.
 */

const host = vi.hoisted(() => ({
    entries: [] as VcsHistoryEntry[],
    recorded: new Set<() => void>(),
}));

vi.mock("../context", () => {
    const never = () => () => undefined;
    const service = {
        getAvailability: async () => ({ available: true }),
        isRepository: async () => true,
        getMergeState: async () => null,
        getRemote: async () => null,
        getServerSessionState: async () => ({ session: null, available: null }),
        getInfo: async () => null,
        getHistory: async (limit: number) => host.entries.slice(0, limit),
        getReason: () => null,
        get: async () => "",
        onChanged: never,
        onStatusChanged: never,
        onMergeChanged: never,
        onRevisionRecorded: (handler: () => void) => {
            host.recorded.add(handler);
            return () => host.recorded.delete(handler);
        },
    };
    // Any subscription this list does not name is one the question here does not turn on.
    const services = new Proxy(service, {
        get: (target, name) => Reflect.get(target, name) ?? (String(name).startsWith("on") ? never : async () => null),
    });
    const context = { services: { get: () => services } };
    return { useWorkspace: () => ({ context }) };
});

/** Newest first, `kinds[0]` being the newest; the last one is the project's first revision. */
function history(...kinds: Array<"commit" | "checkpoint">): VcsHistoryEntry[] {
    return kinds.map((kind, index) => {
        const number = kinds.length - index;
        return {
            revision: `r${number}`,
            number,
            parents: number > 1 ? [`r${number - 1}`] : [],
            kind,
            message: number === 1 ? "Create project" : kind === "commit" ? `Version ${number}` : "Checkpoint",
        };
    });
}

async function open() {
    const { result } = renderHook(() => useVersionSurface());
    await waitFor(() => expect(result.current.state.kind).not.toBe("unknown"));
    act(() => result.current.loadHistory());
    await waitFor(() => expect(result.current.history).not.toBeNull());
    return result;
}

beforeEach(() => { host.recorded.clear(); });
afterEach(cleanup);

describe("how the version list opens", () => {
    it("shows the checkpoints of a project nobody has submitted a version of", async () => {
        host.entries = history("checkpoint", "checkpoint", "commit");
        const surface = await open();

        expect(surface.current.showCheckpoints).toBe(true);
        expect(surface.current.history?.map(row => row.number)).toEqual([3, 2, 1]);
    });

    it("folds them away once there is a submitted version to read", async () => {
        host.entries = history("checkpoint", "commit", "checkpoint", "commit");
        const surface = await open();

        expect(surface.current.showCheckpoints).toBe(false);
        expect(surface.current.history?.map(row => row.number)).toEqual([3, 1]);
        expect(surface.current.hiddenCheckpoints).toBe(2);
    });

    it("leaves the open list as it is when the first version is submitted", async () => {
        host.entries = history("checkpoint", "checkpoint", "commit");
        const surface = await open();

        host.entries = history("commit", "checkpoint", "checkpoint", "commit");
        act(() => surface.current.loadHistory());

        await waitFor(() => expect(surface.current.history?.map(row => row.number)).toEqual([4, 3, 2, 1]));
        expect(surface.current.showCheckpoints).toBe(true);
    });

    it("keeps what the author chose over the way it opened", async () => {
        host.entries = history("checkpoint", "checkpoint", "commit");
        const surface = await open();

        act(() => surface.current.setShowCheckpoints(false));
        host.entries = history("checkpoint", "checkpoint", "checkpoint", "commit");
        act(() => surface.current.loadHistory());

        await waitFor(() => expect(surface.current.hiddenCheckpoints).toBe(3));
        expect(surface.current.showCheckpoints).toBe(false);
        expect(surface.current.history?.map(row => row.number)).toEqual([1]);
    });
});
