import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseApp } from "../../baseApp";
import { VcsManager } from "./VcsManager";

/**
 * What the manager lets a sign-in hand to the operating system.
 *
 * The two flows are given a function to open a page with, and in the app that function ends at
 * `shell.openExternal` - which opens an address with whatever the system associates with it. The
 * flows are stand-ins here that keep the function they were handed, so what is pinned is the
 * manager's own wiring: whatever a flow asks it to open, only a page of the endpoint being signed
 * in to reaches the shell.
 */

const seen = vi.hoisted(() => ({
    /** Every address that reached the shell. */
    opened: [] as string[],
    /** The opener each flow was handed, by flow. */
    openers: {} as Record<"browser" | "device", (url: string) => Promise<void>>,
}));

vi.mock("electron", () => ({
    shell: { openExternal: async (url: string) => { seen.opened.push(url); } },
    safeStorage: { isEncryptionAvailable: () => false },
}));

vi.mock("./serverOAuth", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    signInWithBrowser: async (input: { openExternal: (url: string) => Promise<void> }) => {
        seen.openers.browser = input.openExternal;
        return { ok: false, reason: "unknown" };
    },
    signInWithDevice: async (input: { openExternal: (url: string) => Promise<void> }) => {
        seen.openers.device = input.openExternal;
        return { ok: false, reason: "unknown" };
    },
}));

vi.mock("./backend", () => ({
    requireVcsBackend: async () => ({}),
    getVcsAvailability: async () => ({ available: true }),
}));

const ENDPOINT = "https://team.example.lan:54080";

function app(): BaseApp {
    const noop = () => undefined;
    const state = new Map<string, unknown>();
    return {
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => { state.set(key, value); },
        }),
        getUserDataDir: () => "D:/userData",
        projectTrustManager: { isTrusted: () => true },
    } as unknown as BaseApp;
}

let manager: VcsManager;

beforeEach(() => {
    seen.opened.length = 0;
    manager = new VcsManager(app());
});

describe("the page a sign-in opens", () => {
    // A device sign-in belongs to the window that began it; one window begins them all here.
    const settings = {};
    for (const flow of ["browser", "device"] as const) {
        const begin = (authUrl: string) =>
            flow === "browser" ? manager.signInWithBrowser(authUrl) : manager.startDeviceSignIn(authUrl, settings);

        it(`reaches the shell from the ${flow} flow when it is a page of the endpoint`, async () => {
            await begin(ENDPOINT);

            await seen.openers[flow](`${ENDPOINT}/device?user_code=ABCD-EFGH`);

            expect(seen.opened).toEqual([`${ENDPOINT}/device?user_code=ABCD-EFGH`]);
        });

        it(`never reaches the shell from the ${flow} flow when it is anything else`, async () => {
            await begin(ENDPOINT);

            for (const elsewhere of [
                "file:///C:/Users/Public/tool.exe",
                String.raw`\\other-machine.example\share\tool.exe`,
                "some-installed-app://open?argument=1",
                "http://team.example.lan:54080/device",
                "https://elsewhere.example/device",
            ]) {
                await expect(seen.openers[flow](elsewhere), elsewhere).rejects.toThrow();
            }

            expect(seen.opened).toEqual([]);
        });
    }
});
