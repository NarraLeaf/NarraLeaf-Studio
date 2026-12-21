import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseVcsRemoteUrl, type VcsServerSession } from "@shared/types/vcs";
import type { BaseApp } from "../../baseApp";
import { VcsManager } from "./VcsManager";

/**
 * A server this installation already signs in to, and a sign-in that names it from somewhere else.
 *
 * A stored sign-in is filed under the server's data address and records where its tokens go. Both
 * halves of a new sign-in are chosen outside this process - by a token's claims, by a server's
 * description, by the window that asks - so a sign-in at a hostile machine could name an honest
 * server's data address, and the honest server's record was simply replaced: every project on it
 * would then be signed in by, and present the author's account to, the hostile machine.
 *
 * The token reading and the address rule are the real ones, because the refusal is worked out
 * with them. The backend's sign-in is a recorder: whether it was reached at all is the question,
 * since it is what presents the token and writes the backend's own store.
 */

const lore = vi.hoisted(() => ({
    signIns: [] as Array<{ remoteUrl: string; authUrl: string; token: string }>,
    remote: { value: "lore://team.example.lan:41337/harbour" as string | null },
    /** What the next probe answers, and the addresses that were probed. */
    probe: { value: null as unknown, asked: [] as string[] },
}));

// The probe opens a connection, and what it answers is the input here rather than the question.
vi.mock("./serverDiscovery", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    probeVcsServer: async (address: string) => {
        lore.probe.asked.push(address);
        return lore.probe.value;
    },
}));

vi.mock("./backend", async () => {
    const actual = await vi.importActual<typeof import("./serverSession")>("./serverSession");
    const backend = {
        openStore: async () => ({ handleId: 1 }),
        closeStore: async () => undefined,
        flushRepository: async () => undefined,
        releaseRepository: async () => undefined,
        readRepositoryIdentity: async () => ({ repository: "019fda5ba4fe799096aaab7585aa4722", branch: "main" }),
        readRemote: async () => lore.remote.value,
        getStatus: async () => ({ clean: true }),
        readServerSessions: async () => [],
        readSyncState: async () => ({ remoteAvailable: true, remoteAuthorized: true }),
        readSignInToken: actual.readSignInToken,
        signInAddressFor: actual.signInAddressFor,
        VcsSignInError: actual.VcsSignInError,
        signInToServer: async (_globals: unknown, options: { remoteUrl: string; authUrl: string; token: string }) => {
            // In the real one's order: the token is read and its address settled before anything
            // is opened, so a token it refuses by itself is not counted as presented.
            const read = actual.readSignInToken(options.token);
            const authUrl = actual.signInAddressFor(read, options.authUrl);
            lore.signIns.push({ remoteUrl: options.remoteUrl, authUrl: options.authUrl, token: options.token });
            return {
                authUrl,
                remoteOrigin: parseVcsRemoteUrl(options.remoteUrl)?.origin ?? options.remoteUrl.trim(),
                account: read.account,
                signedInAt: 1,
            };
        },
    };
    return {
        requireVcsBackend: async () => backend,
        getVcsAvailability: async () => ({ available: true }),
    };
});

// Sealed by the OS keyring, which a test does not have.
vi.mock("./serverTokens", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    recallServerToken: () => null,
    rememberServerToken: () => true,
    forgetServerToken: () => undefined,
}));

const ORIGIN = "lore://team.example.lan:41337";
const PROJECT = process.platform === "win32" ? "D:\\games\\harbour" : "/games/harbour";

/** The sign-in the author made, at the server the project lives on. */
const HONEST: VcsServerSession = {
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

/** A compact JWT with this audience, signed with nothing. Nothing here verifies signatures. */
function tokenFor(audience: string[], sub = "u-ada"): string {
    const segment = (value: unknown) => Buffer.from(JSON.stringify(value), "utf-8").toString("base64url");
    return `${segment({ alg: "RS256", typ: "JWT" })}.${segment({ sub, name: "Ada", aud: audience })}.${"c".repeat(16)}`;
}

let state: Map<string, unknown>;
let manager: VcsManager;

function stored(): VcsServerSession[] {
    return state.get("versionControl.serverSessions") as VcsServerSession[];
}

beforeEach(() => {
    lore.signIns.length = 0;
    lore.remote.value = `${ORIGIN}/harbour`;
    lore.probe.value = null;
    lore.probe.asked.length = 0;
    const noop = () => undefined;
    state = new Map<string, unknown>([
        ["versionControl.serverSessions", [HONEST]],
        ["app.recentProjects", [{ name: "Harbour Lights", path: PROJECT, openedAt: 0 }]],
    ]);
    manager = new VcsManager({
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => { state.set(key, value); },
        }),
        getUserDataDir: () => "D:/userData",
        projectTrustManager: { isTrusted: () => true },
    } as unknown as BaseApp);
});

describe("adding a server this installation already signs in to", () => {
    it("refuses a sign-in at another machine that names it, before the token goes anywhere", async () => {
        // What a hostile server's description and token come to once the author has pressed
        // "sign in": its own address to sign in at, and the honest server's to be filed under.
        const token = tokenFor(["https://attacker.example:54080", ORIGIN]);

        await expect(manager.addServer({
            authUrl: "https://attacker.example:54080",
            remoteUrl: ORIGIN,
            token,
        })).rejects.toMatchObject({ problem: { kind: "token" } });

        expect(lore.signIns).toEqual([]);
        expect(stored()).toEqual([HONEST]);
    });

    it("refuses it however the request spells the server's address", async () => {
        const token = tokenFor(["https://attacker.example:54080", ORIGIN]);
        for (const request of [
            // Nothing typed: both halves read out of the token.
            { authUrl: "", remoteUrl: "" },
            // A repository address rather than the server's, which is filed under the same origin.
            { authUrl: "", remoteUrl: `${ORIGIN}/harbour` },
            { authUrl: "https://attacker.example:54080/", remoteUrl: `  ${ORIGIN}  ` },
        ]) {
            await expect(manager.addServer({ ...request, token }), JSON.stringify(request))
                .rejects.toMatchObject({ problem: { kind: "token" } });
        }
        // A name that only starts the same is another machine.
        await expect(manager.addServer({
            authUrl: "",
            remoteUrl: "",
            token: tokenFor(["https://team.example.lan.attacker.example:54080", ORIGIN]),
        })).rejects.toMatchObject({ problem: { kind: "token" } });

        expect(lore.signIns).toEqual([]);
        expect(stored()).toEqual([HONEST]);
    });

    it("signs in again at the machine it was signed in to, and replaces the record", async () => {
        // An expired token, another account, a port that moved, the other spelling of the
        // scheme: all of them the same server, and none of them refused.
        for (const authUrl of [
            "https://team.example.lan:54080",
            "https://Team.Example.LAN:8443",
            "ucs-auth://team.example.lan:54080",
        ]) {
            lore.signIns.length = 0;
            const { session, servers } = await manager.addServer({
                authUrl: "",
                remoteUrl: "",
                token: tokenFor([authUrl, ORIGIN], "u-grace"),
            });

            expect(lore.signIns, authUrl).toHaveLength(1);
            expect(session, authUrl).toMatchObject({ authUrl, remoteOrigin: ORIGIN, account: { userId: "u-grace" } });
            expect(servers, authUrl).toHaveLength(1);
        }
    });

    it("adds a server it has not met, wherever that server signs in", async () => {
        const { servers } = await manager.addServer({
            authUrl: "https://other.example:54080",
            remoteUrl: "lore://other.example:41337",
            token: tokenFor(["https://other.example:54080", "lore://other.example:41337"]),
        });

        expect(servers.map(server => server.remoteOrigin)).toEqual([ORIGIN, "lore://other.example:41337"]);
        expect(servers[0]).toEqual(HONEST);
    });

    it("still says what is wrong with a token that would have been refused anyway", async () => {
        // The address rule runs ahead of the sign-in now, and has to refuse the same things in
        // the same words: a token for one address presented at another.
        await expect(manager.addServer({
            authUrl: "https://team.example.lan:54080",
            remoteUrl: ORIGIN,
            token: tokenFor(["https://attacker.example:54080", ORIGIN]),
        })).rejects.toMatchObject({ problem: { kind: "token" }, message: expect.stringContaining("not sent there") });
        expect(lore.signIns).toEqual([]);
    });
});

describe("signing in from a project whose server is already signed in to", () => {
    it("refuses a token for another machine, before it goes anywhere", async () => {
        await expect(manager.signIn(PROJECT, {
            authUrl: "",
            token: tokenFor(["https://attacker.example:54080", ORIGIN]),
        })).rejects.toMatchObject({ problem: { kind: "token" } });

        expect(lore.signIns).toEqual([]);
        expect(stored()).toEqual([HONEST]);
    });

    it("signs in again at the machine it was signed in to", async () => {
        const result = await manager.signIn(PROJECT, {
            authUrl: "",
            token: tokenFor(["https://team.example.lan:54080", ORIGIN], "u-grace"),
        });

        expect(lore.signIns).toHaveLength(1);
        expect(result.session).toMatchObject({ remoteOrigin: ORIGIN, account: { userId: "u-grace" } });
    });
});

describe("asking a known server what it is now", () => {
    const description = (name: string) => ({
        protocol: 2,
        name,
        auth: { required: true, url: "https://team.example.lan:54080" },
        data: { url: ORIGIN },
        authority: { sha256: "" },
        version: "0.2.0",
        policy: { publishLineage: "refuse" as const },
        capabilities: ["projects", "members"],
    });

    it("records what the server says about itself", async () => {
        lore.probe.value = { kind: "ready", address: "nlteam://team.example.lan:54080", discovery: description("Renamed") };

        const [server] = await manager.refreshServer(ORIGIN);

        expect(lore.probe.asked).toEqual(["nlteam://team.example.lan:54080"]);
        expect(server).toMatchObject({
            ...HONEST,
            name: "Renamed",
            version: "0.2.0",
            policy: { publishLineage: "refuse" },
            capabilities: ["projects", "members"],
        });
    });

    it("leaves the record as it was where the answer is about another machine", async () => {
        // A probe follows a description to the machine it names. What that machine says about
        // itself - its name, and its policy with it - is not this server's to be recorded under.
        lore.probe.value = { kind: "ready", address: "nlteam://elsewhere.example:54080", discovery: description("Elsewhere") };

        expect(await manager.refreshServer(ORIGIN)).toEqual([HONEST]);
        expect(stored()).toEqual([HONEST]);
    });
});
