import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseApp } from "../../baseApp";
import type { VcsServerSession } from "@shared/types/vcs";
import { VcsManager } from "./VcsManager";

/**
 * Renewing a browser sign-in, and who is told when it worked.
 *
 * Measured on a real machine before these: a sign-in made in the browser lapsed a day later with
 * nothing in the log, because the renewal was never started - and a renewal that did work would
 * not have reached the Team session, which went on presenting the token the server had refused.
 * What these pin is the part a person never sees: that a failed renewal says so, and that a
 * replaced token is handed on.
 */

const oauth = vi.hoisted(() => ({
    answer: { value: { ok: true, token: "the-new-token", refreshToken: "the-next-refresh" } as Record<string, unknown> },
    asked: [] as unknown[],
}));

vi.mock("./serverOAuth", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    refreshWithServer: async (input: unknown) => {
        oauth.asked.push(input);
        return oauth.answer.value;
    },
}));

const tokens = vi.hoisted(() => ({
    stored: new Map<string, string>(),
    refresh: new Map<string, string>(),
}));

// Sealed by the OS keyring, which a test does not have.
vi.mock("./serverTokens", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    recallServerToken: (_state: unknown, origin: string) => tokens.stored.get(origin) ?? null,
    rememberServerToken: (_state: unknown, origin: string, token: string) => {
        tokens.stored.set(origin, token);
        return true;
    },
    recallServerRefreshToken: (_state: unknown, origin: string) => tokens.refresh.get(origin) ?? null,
    rememberServerRefreshToken: (_state: unknown, origin: string, token: string) => {
        tokens.refresh.set(origin, token);
        return true;
    },
    forgetServerRefreshToken: (_state: unknown, origin: string) => {
        tokens.refresh.delete(origin);
    },
}));

vi.mock("./backend", () => ({
    requireVcsBackend: async () => ({ signInToServer: async () => undefined }),
    getVcsAvailability: async () => ({ available: true }),
}));

const ORIGIN = "lore://team.example.lan:41337";

const ADA: VcsServerSession = {
    authUrl: "https://team.example.lan:54080",
    remoteOrigin: ORIGIN,
    account: {
        userId: "u-ada",
        displayName: "Ada",
        username: "ada",
        email: "",
        identity: "Ada",
        expiresAt: 0,
    },
    signedInAt: 0,
};

let warnings: string[];
let told: string[];
let manager: VcsManager;

beforeEach(() => {
    warnings = [];
    told = [];
    oauth.asked.length = 0;
    oauth.answer.value = { ok: true, token: "the-new-token", refreshToken: "the-next-refresh" };
    tokens.stored = new Map([[ORIGIN, "the-old-token"]]);
    tokens.refresh = new Map([[ORIGIN, "a-refresh-token"]]);
    const state = new Map<string, unknown>([["versionControl.serverSessions", [ADA]]]);
    const app = {
        logger: {
            info: () => undefined,
            debug: () => undefined,
            error: () => undefined,
            warn: (...parts: unknown[]) => warnings.push(parts.join(" ")),
        },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => {
                state.set(key, value);
            },
        }),
        getUserDataDir: () => "/tmp/userdata",
    } as unknown as BaseApp;
    manager = new VcsManager(app, undefined, undefined, undefined, (origin) => told.push(origin));
});

describe("renewing a browser sign-in", () => {
    it("keeps the new pair and tells whoever holds a session with that server", async () => {
        await manager.renewServerTokens();

        expect(oauth.asked).toHaveLength(1);
        expect(tokens.stored.get(ORIGIN)).toBe("the-new-token");
        expect(tokens.refresh.get(ORIGIN)).toBe("the-next-refresh");
        expect(told).toEqual([ORIGIN]);
    });

    it("says so when the server could not be reached, and keeps the refresh token for next time", async () => {
        oauth.answer.value = { ok: false, reason: "unreachable" };
        await manager.renewServerTokens();

        expect(warnings.some((line) => line.includes("Could not renew") && line.includes("unreachable"))).toBe(true);
        expect(tokens.refresh.get(ORIGIN)).toBe("a-refresh-token");
        expect(told).toEqual([]);
    });

    it("drops the refresh token the server refused, and says that instead", async () => {
        oauth.answer.value = { ok: false, reason: "refused" };
        await manager.renewServerTokens();

        expect(warnings.some((line) => line.includes("was ended by the server"))).toBe(true);
        expect(tokens.refresh.has(ORIGIN)).toBe(false);
        expect(told).toEqual([]);
    });
});

/** A token that says when it ends and nothing else; only `exp` is read, and nothing verifies it. */
function tokenEnding(inSeconds: number): string {
    const claims = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + inSeconds })).toString("base64url");
    return `header.${claims}.signature`;
}

type Wrapped = { withServerSession: <T>(signedIn: VcsServerSession | null, run: () => Promise<T>) => Promise<T> };

/**
 * A server that ends a version-control session when the sign-in behind it ends leaves one moment
 * the renewal pass does not cover: Studio started after the token ran out, and something asked the
 * server before the pass had its first turn. The call is what notices, so the call renews.
 */
describe("asking a server after the sign-in has ended", () => {
    const ask = (run: () => Promise<string>): Promise<string> =>
        (manager as unknown as Wrapped).withServerSession(ADA, run);

    it("renews first, so the call goes out with a token the server still takes", async () => {
        tokens.stored.set(ORIGIN, tokenEnding(-3600));
        const seen: Array<string | undefined> = [];
        const answer = await ask(async () => {
            seen.push(tokens.stored.get(ORIGIN));
            return "pushed";
        });

        expect(answer).toBe("pushed");
        expect(oauth.asked).toHaveLength(1);
        expect(seen).toEqual(["the-new-token"]);
        expect(told).toEqual([ORIGIN]);
    });

    it("asks for nothing while the sign-in still has time on it", async () => {
        tokens.stored.set(ORIGIN, tokenEnding(24 * 3600));
        await ask(async () => "pushed");
        expect(oauth.asked).toHaveLength(0);
    });

    it("spends the refresh token once when two calls notice together", async () => {
        tokens.stored.set(ORIGIN, tokenEnding(-3600));
        await Promise.all([ask(async () => "one"), ask(async () => "two")]);
        expect(oauth.asked).toHaveLength(1);
    });

    it("makes the call as it stands for a sign-in that cannot be renewed", async () => {
        // Signed in with a password: there is no refresh token, and the answer is the server's own.
        tokens.stored.set(ORIGIN, tokenEnding(-3600));
        tokens.refresh.clear();
        await expect(ask(async () => "refused by the server, as before")).resolves.toBe("refused by the server, as before");
        expect(oauth.asked).toHaveLength(0);
    });

    it("makes the call all the same when the renewal could not reach the server", async () => {
        tokens.stored.set(ORIGIN, tokenEnding(-3600));
        oauth.answer.value = { ok: false, reason: "unreachable" };
        await expect(ask(async () => "the call's own answer")).resolves.toBe("the call's own answer");
        expect(tokens.refresh.get(ORIGIN)).toBe("a-refresh-token");
    });
});
