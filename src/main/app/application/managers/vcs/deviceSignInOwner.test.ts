import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseApp } from "../../baseApp";
import { VcsManager } from "./VcsManager";

/**
 * Whose device sign-in it is.
 *
 * A device sign-in is begun in one call and collected in another, and what the second call answers
 * with is the account's token. The manager used to keep the one under way in a single place with no
 * note of who began it, so collecting, cancelling and beginning again were open to every window the
 * channel answers - a workspace, which renders what its project supplies, among them. A window that
 * kept asking while somebody signed in elsewhere was handed their token.
 *
 * These drive the manager directly. The flow itself is a stand-in that waits to be approved, so
 * each test decides when the person at the other end says yes.
 */

const device = vi.hoisted(() => ({
    /** Every flow begun, in order, with the means to end it the way a server would. */
    flows: [] as Array<{
        authUrl: string;
        signal: AbortSignal;
        settle: (outcome: { ok: true; token: string; refreshToken: string } | { ok: false; reason: string }) => void;
    }>,
}));

vi.mock("./serverOAuth", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    signInWithDevice: (input: {
        authUrl: string;
        signal: AbortSignal;
        onCode: (code: Record<string, unknown>) => void;
    }) => new Promise(resolve => {
        device.flows.push({ authUrl: input.authUrl, signal: input.signal, settle: resolve });
        // The real flow notices at its next poll; a stand-in has no poll to wait for.
        input.signal.addEventListener("abort", () => resolve({ ok: false, reason: "timeout" }), { once: true });
        input.onCode({
            userCode: "WDJB-MJHT",
            verificationUri: `${input.authUrl}/device`,
            verificationUriComplete: `${input.authUrl}/device?user_code=WDJB-MJHT`,
            expiresAt: Date.now() + 600_000,
        });
    }),
}));

vi.mock("./backend", () => ({
    requireVcsBackend: async () => ({}),
    getVcsAvailability: async () => ({ available: true }),
}));

vi.mock("electron", () => ({
    shell: { openExternal: async () => undefined },
    safeStorage: { isEncryptionAvailable: () => false },
}));

const AUTH = "https://team.example.lan:54080";
const NOTHING_WAITING = { ok: false, reason: "unknown" };

type Window = { name: string; isClosed?: () => boolean };
/** A window, as far as a sign-in is concerned: something with an identity that may have gone. */
const aWindow = (name: string, gone = false): Window => ({ name, isClosed: () => gone });

/** What a promise came to, or that it is still waiting after everything already due has run. */
async function soon<T>(promise: Promise<T>): Promise<T | "still waiting"> {
    return Promise.race([promise, new Promise<"still waiting">(resolve => setTimeout(() => resolve("still waiting"), 25))]);
}

type DeviceSignIns = {
    startDeviceSignIn(authUrl: string, window: Window): Promise<{ ok: boolean }>;
    finishDeviceSignIn(window: Window): Promise<unknown>;
    cancelDeviceSignIn(window: Window): void;
    endDeviceSignInOf(window: Window): void;
};

let manager: DeviceSignIns;
const approve = (index = 0): void =>
    device.flows[index]!.settle({ ok: true, token: `token-${index}`, refreshToken: `refresh-${index}` });

beforeEach(() => {
    device.flows.length = 0;
    const noop = () => undefined;
    const state = new Map<string, unknown>();
    manager = new VcsManager({
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => { state.set(key, value); },
        }),
        getUserDataDir: () => "/tmp/userdata",
    } as unknown as BaseApp) as unknown as DeviceSignIns;
});

describe("a device sign-in belongs to the window that began it", () => {
    it("gives that window the token once the person has approved", async () => {
        const settings = aWindow("settings");
        expect(await manager.startDeviceSignIn(AUTH, settings)).toMatchObject({ ok: true, userCode: "WDJB-MJHT" });

        const collected = manager.finishDeviceSignIn(settings);
        approve();

        expect(await collected).toEqual({ ok: true, token: "token-0" });
    });

    it("gives another window nothing, however long it waits for the approval", async () => {
        const settings = aWindow("settings");
        const workspace = aWindow("workspace");
        await manager.startDeviceSignIn(AUTH, settings);

        const stranger = manager.finishDeviceSignIn(workspace);
        const owner = manager.finishDeviceSignIn(settings);
        approve();

        expect(await stranger).toEqual(NOTHING_WAITING);
        expect(await owner).toEqual({ ok: true, token: "token-0" });
    });

    it("answers another window at once and the same whether or not one is waiting, so asking tells it nothing", async () => {
        const settings = aWindow("settings");
        const workspace = aWindow("workspace");

        const before = await soon(manager.finishDeviceSignIn(workspace));
        await manager.startDeviceSignIn(AUTH, settings);
        const during = await soon(manager.finishDeviceSignIn(workspace));

        expect(before).toEqual(NOTHING_WAITING);
        expect(during).toEqual(NOTHING_WAITING);
    });

    it("is not stopped by another window's cancel", async () => {
        const settings = aWindow("settings");
        await manager.startDeviceSignIn(AUTH, settings);

        manager.cancelDeviceSignIn(aWindow("workspace"));

        expect(device.flows[0]!.signal.aborted).toBe(false);
        const collected = manager.finishDeviceSignIn(settings);
        approve();
        expect(await collected).toEqual({ ok: true, token: "token-0" });
    });

    it("is not replaced by another window beginning one: that is refused while this one waits", async () => {
        const settings = aWindow("settings");
        await manager.startDeviceSignIn(AUTH, settings);

        await expect(manager.startDeviceSignIn("https://elsewhere.example:54080", aWindow("workspace"))).rejects.toThrow();

        expect(device.flows).toHaveLength(1);
        expect(device.flows[0]!.signal.aborted).toBe(false);
        const collected = manager.finishDeviceSignIn(settings);
        approve();
        expect(await collected).toEqual({ ok: true, token: "token-0" });
    });

    it("may be begun again by its own window, which gives up the one before", async () => {
        const settings = aWindow("settings");
        await manager.startDeviceSignIn(AUTH, settings);

        expect(await manager.startDeviceSignIn(AUTH, settings)).toMatchObject({ ok: true });

        expect(device.flows).toHaveLength(2);
        expect(device.flows[0]!.signal.aborted).toBe(true);
        const collected = manager.finishDeviceSignIn(settings);
        approve(1);
        expect(await collected).toEqual({ ok: true, token: "token-1" });
    });

    it("is ended at once by its own window's cancel, and another window may then begin", async () => {
        const settings = aWindow("settings");
        const launcher = aWindow("launcher");
        await manager.startDeviceSignIn(AUTH, settings);

        manager.cancelDeviceSignIn(settings);

        expect(device.flows[0]!.signal.aborted).toBe(true);
        expect(await manager.startDeviceSignIn(AUTH, launcher)).toMatchObject({ ok: true });
        expect(await soon(manager.finishDeviceSignIn(settings))).toEqual(NOTHING_WAITING);
    });
});

describe("a device sign-in ends with its window", () => {
    it("stops waiting when the window that began it closes, and leaves the place free", async () => {
        const settings = aWindow("settings");
        const launcher = aWindow("launcher");
        await manager.startDeviceSignIn(AUTH, settings);
        const collected = manager.finishDeviceSignIn(settings);

        manager.endDeviceSignInOf(settings);

        expect(device.flows[0]!.signal.aborted).toBe(true);
        expect(await collected).toMatchObject({ ok: false });
        expect(await manager.startDeviceSignIn(AUTH, launcher)).toMatchObject({ ok: true });
        const next = manager.finishDeviceSignIn(launcher);
        approve(1);
        expect(await next).toEqual({ ok: true, token: "token-1" });
    });

    it("is untouched by some other window closing", async () => {
        const settings = aWindow("settings");
        await manager.startDeviceSignIn(AUTH, settings);

        manager.endDeviceSignInOf(aWindow("workspace"));

        expect(device.flows[0]!.signal.aborted).toBe(false);
        const collected = manager.finishDeviceSignIn(settings);
        approve();
        expect(await collected).toEqual({ ok: true, token: "token-0" });
    });

    it("does not hold the place for a window that has gone without a word", async () => {
        const gone = aWindow("settings", true);
        const launcher = aWindow("launcher");
        await manager.startDeviceSignIn(AUTH, gone);

        expect(await manager.startDeviceSignIn(AUTH, launcher)).toMatchObject({ ok: true });

        expect(device.flows[0]!.signal.aborted).toBe(true);
    });

    it("does not hold the place once it has been answered, collected or not", async () => {
        const settings = aWindow("settings");
        const launcher = aWindow("launcher");
        await manager.startDeviceSignIn(AUTH, settings);
        approve();
        // Let the answer land: nobody is waiting for it.
        await soon(new Promise(() => undefined));

        expect(await manager.startDeviceSignIn(AUTH, launcher)).toMatchObject({ ok: true });

        // And the window that never collected has nothing to collect from the new one.
        expect(await soon(manager.finishDeviceSignIn(settings))).toEqual(NOTHING_WAITING);
    });
});
