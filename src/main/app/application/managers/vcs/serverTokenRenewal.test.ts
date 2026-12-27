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

type Asked = { authUrl: string; refreshToken: string };
type Answer = Record<string, unknown>;

const oauth = vi.hoisted(() => ({
    /** What the server answers: one answer for every refresh, or one worked out from what was sent. */
    answer: { value: { ok: true, token: "the-new-token", refreshToken: "the-next-refresh" } as Answer | ((asked: Asked) => Answer) },
    asked: [] as Asked[],
    /** When a list, every refresh waits in it until the test lets it through - in the order asked. */
    held: { value: null as null | Array<() => void> },
}));

vi.mock("./serverOAuth", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    refreshWithServer: async (input: Asked) => {
        oauth.asked.push(input);
        const held = oauth.held.value;
        if (held !== null) await new Promise<void>(resolve => held.push(resolve));
        const answer = oauth.answer.value;
        return typeof answer === "function" ? answer(input) : answer;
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
    forgetServerToken: (_state: unknown, origin: string) => {
        tokens.stored.delete(origin);
    },
}));

vi.mock("./backend", () => ({
    requireVcsBackend: async () => ({ signInToServer: async () => undefined, signOutOfServer: async () => undefined }),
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
/** Studio's own record, which is where the list of sign-ins is kept. */
let state: Map<string, unknown>;

beforeEach(() => {
    warnings = [];
    told = [];
    oauth.asked.length = 0;
    oauth.answer.value = { ok: true, token: "the-new-token", refreshToken: "the-next-refresh" };
    oauth.held.value = null;
    tokens.stored = new Map([[ORIGIN, "the-old-token"]]);
    tokens.refresh = new Map([[ORIGIN, "a-refresh-token"]]);
    state = new Map<string, unknown>([["versionControl.serverSessions", [ADA]]]);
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

    /**
     * The session says where a refresh token goes, and the token it renews says where it came
     * from. `vcs.signIn` once wrote a session under a server's origin with an address of the
     * caller's choosing and left that server's tokens beside it; the next renewal then sent the
     * refresh token - a month of the account - to the new address.
     */
    it("does not send a refresh token to an address the token it renews does not name", async () => {
        const claims = { sub: "u-ada", aud: [ADA.authUrl, ORIGIN], exp: Math.floor(Date.now() / 1000) + 60 };
        const token = `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

        tokens.stored.set(ORIGIN, token);
        await manager.renewServerTokens();
        expect(oauth.asked).toHaveLength(1);

        // The same two tokens, under a session that now points somewhere else.
        oauth.asked.length = 0;
        tokens.stored.set(ORIGIN, token);
        tokens.refresh.set(ORIGIN, "a-refresh-token");
        state.set("versionControl.serverSessions", [{ ...ADA, authUrl: "https://evil.example:54080" }]);
        await manager.renewServerTokens();

        expect(oauth.asked).toEqual([]);
        expect(tokens.stored.get(ORIGIN)).toBe(token);
        expect(tokens.refresh.get(ORIGIN)).toBe("a-refresh-token");
        expect(warnings.some((line) => line.includes("does not name") && line.includes("evil.example"))).toBe(true);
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

    it("sends no refresh token to an address the ended token does not name", async () => {
        // The session's address and the token beside it are two records. A call renews with the
        // refresh token kept under the server's name, and that goes where the token it renews
        // says or nowhere - the rule the renewal pass is held to, whoever asks for the renewal.
        const claims = { sub: "u-ada", aud: [ADA.authUrl, ORIGIN], exp: Math.floor(Date.now() / 1000) - 3600 };
        const token = `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
        tokens.stored.set(ORIGIN, token);
        const elsewhere = { ...ADA, authUrl: "https://evil.example:54080" };
        state.set("versionControl.serverSessions", [elsewhere]);

        const answer = await (manager as unknown as Wrapped).withServerSession(elsewhere, async () => "asked");

        expect(answer).toBe("asked");
        expect(oauth.asked).toEqual([]);
        expect(tokens.stored.get(ORIGIN)).toBe(token);
        expect(tokens.refresh.get(ORIGIN)).toBe("a-refresh-token");
        expect(warnings.some((line) => line.includes("does not name") && line.includes("evil.example"))).toBe(true);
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

/**
 * A renewal is a request, and the answer comes back to a machine that has moved on while it was out.
 *
 * What it set out to renew is one sign-in: this account, at this address, holding this refresh
 * token. The answer used to be written under the server's name whatever was there by then - so a
 * server taken off the machine meanwhile got its tokens sealed back, and a server signed in to again
 * as somebody else had that sign-in's tokens replaced by the first account's. These hold the
 * refresh open, change what is stored, and let the answer land.
 */
describe("a renewal that comes back to a different record", () => {
    const BEA: VcsServerSession = {
        ...ADA,
        account: { ...ADA.account, userId: "u-bea", displayName: "Bea", username: "bea", identity: "Bea" },
    };
    /** Everything a renewal writes, named after the refresh token it was sent. */
    const answerByToken = (asked: Asked): Answer =>
        ({ ok: true, token: `token-after-${asked.refreshToken}`, refreshToken: `refresh-after-${asked.refreshToken}` });
    /** Sign in again at the same server, the way `addServer` leaves the record. */
    const signInAs = (session: VcsServerSession, token: string, refreshToken: string): void => {
        state.set("versionControl.serverSessions", [
            ...(state.get("versionControl.serverSessions") as VcsServerSession[])
                .filter((each) => each.remoteOrigin !== session.remoteOrigin),
            session,
        ]);
        tokens.stored.set(session.remoteOrigin, token);
        tokens.refresh.set(session.remoteOrigin, refreshToken);
    };
    /** Begin the renewal pass and wait until its refresh is out. */
    const beginRenewing = async (): Promise<{ held: Array<() => void>; pass: Promise<void> }> => {
        const held: Array<() => void> = [];
        oauth.held.value = held;
        const pass = manager.renewServerTokens();
        await vi.waitFor(() => expect(held).toHaveLength(1));
        return { held, pass };
    };

    it("keeps nothing for a server that was taken off the machine while it was out", async () => {
        const { held, pass } = await beginRenewing();

        await manager.forgetServer(ORIGIN);
        held[0]!();
        await pass;

        expect(tokens.stored.has(ORIGIN)).toBe(false);
        expect(tokens.refresh.has(ORIGIN)).toBe(false);
        expect(told).toEqual([]);
    });

    it("leaves another account's sign-in alone when the server was signed in to again while it was out", async () => {
        const { held, pass } = await beginRenewing();

        signInAs(BEA, "bea-token", "bea-refresh");
        held[0]!();
        await pass;

        expect(tokens.stored.get(ORIGIN)).toBe("bea-token");
        expect(tokens.refresh.get(ORIGIN)).toBe("bea-refresh");
        expect(told).toEqual([]);
    });

    it("leaves the same account's newer sign-in alone too: the refresh token it sent is no longer the one kept", async () => {
        const { held, pass } = await beginRenewing();

        signInAs(ADA, "ada-signed-in-again", "ada-newer-refresh");
        held[0]!();
        await pass;

        expect(tokens.stored.get(ORIGIN)).toBe("ada-signed-in-again");
        expect(tokens.refresh.get(ORIGIN)).toBe("ada-newer-refresh");
        expect(told).toEqual([]);
    });

    it("does not drop another sign-in's refresh token because the one it sent was refused", async () => {
        oauth.answer.value = { ok: false, reason: "refused" };
        const { held, pass } = await beginRenewing();

        signInAs(BEA, "bea-token", "bea-refresh");
        held[0]!();
        await pass;

        expect(tokens.refresh.get(ORIGIN)).toBe("bea-refresh");
    });

    it("is not handed to a call made with another account's sign-in, which renews its own", async () => {
        oauth.answer.value = answerByToken;
        const { held, pass } = await beginRenewing();

        // Bea signs in, with a token that has already ended, and something asks the server as her
        // while Ada's renewal is still out.
        signInAs(BEA, tokenEnding(-3600), "bea-refresh");
        const asked = (manager as unknown as Wrapped).withServerSession(BEA, async () => tokens.stored.get(ORIGIN));
        await vi.waitFor(() => expect(held).toHaveLength(2));
        // Ada's answer lands first, then Bea's.
        held[0]!();
        held[1]!();
        await pass;

        expect(oauth.asked).toEqual([
            expect.objectContaining({ authUrl: ADA.authUrl, refreshToken: "a-refresh-token" }),
            expect.objectContaining({ authUrl: BEA.authUrl, refreshToken: "bea-refresh" }),
        ]);
        expect(await asked).toBe("token-after-bea-refresh");
        expect(tokens.stored.get(ORIGIN)).toBe("token-after-bea-refresh");
        expect(tokens.refresh.get(ORIGIN)).toBe("refresh-after-bea-refresh");
        expect(told).toEqual([ORIGIN]);
    });

    it("sends no refresh token to the address of the sign-in that was there before it", async () => {
        // Two servers. While the pass waits on the first, the second is signed in to again at
        // another address: the pass still holds the old record when it gets to it.
        const OTHER = "lore://other.example.lan:41337";
        const CAL: VcsServerSession = {
            ...ADA,
            remoteOrigin: OTHER,
            authUrl: "https://other.example.lan:54080",
            account: { ...ADA.account, userId: "u-cal", displayName: "Cal", username: "cal", identity: "Cal" },
        };
        signInAs(CAL, "cal-token", "cal-refresh");
        const { held, pass } = await beginRenewing();

        signInAs({ ...CAL, authUrl: "https://moved.example.lan:54080" }, "cal-token-there", "cal-refresh-there");
        oauth.held.value = null;
        held[0]!();
        await pass;

        expect(oauth.asked.filter((each) => each.refreshToken === "cal-refresh-there")).toEqual([]);
        expect(oauth.asked.filter((each) => each.authUrl === CAL.authUrl)).toEqual([]);
        expect(tokens.refresh.get(OTHER)).toBe("cal-refresh-there");
    });
});
