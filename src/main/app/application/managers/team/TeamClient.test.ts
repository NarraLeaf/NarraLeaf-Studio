/**
 * A session, driven without a server.
 *
 * The socket is stood in for, which is the whole point: what these are about is the part
 * of a session that is not the wire - a call answered by id, a refusal carried through
 * with its code, a reconnect that asks for its topics again, and a token the server
 * declined not being tried a second time. Every one of those is a decision made here, and
 * none of them is visible from the other side of a real connection until it goes wrong on
 * somebody's machine.
 *
 * The framing itself is not exercised here. It is symmetrical with the server's, and the
 * server's suite drives it with bytes.
 */
import { describe, expect, it, vi } from "vitest";

import type { TeamConnection } from "@shared/types/team";

import { TeamClient, endpointOf, type TeamSocketLike } from "./TeamClient";
import type { TeamSocketClosed, TeamSocketOptions } from "./socket";

/** A socket a test decides everything about. */
class FakeSocket implements TeamSocketLike {
    readonly sent: Record<string, unknown>[] = [];
    closed = false;
    /** The token this socket presented. */
    readonly token: string;
    /** How often this socket was told to ping. */
    readonly heartbeatMs: number;
    private readonly handlers: TeamSocketOptions["handlers"];

    constructor(options: TeamSocketOptions) {
        this.handlers = options.handlers;
        this.token = options.token;
        this.heartbeatMs = options.heartbeatMs;
    }

    send(text: string): void {
        this.sent.push(JSON.parse(text) as Record<string, unknown>);
    }

    close(detail = "closed"): void {
        if (this.closed) return;
        this.closed = true;
        this.handlers.onClose({ detail });
    }

    /** Pretend the server said this. */
    say(frame: Record<string, unknown>): void {
        this.handlers.onMessage(JSON.stringify(frame));
    }

    /** Pretend the server sent this text, which need not be a frame or even JSON. */
    utter(text: string): void {
        this.handlers.onMessage(text);
    }

    /** Pretend it opened and greeted, which is what makes a session ready. */
    greet(overrides: Record<string, unknown> = {}): void {
        this.handlers.onOpen();
        this.say({
            t: "hello",
            protocol: 2,
            server: { name: "Nomen", version: "0.1.0" },
            session: "s1",
            account: { id: "u1", username: "ada", displayName: "Ada", operator: false },
            methods: ["projects.list", "threads.list"],
            capabilities: ["session", "comments"],
            serverTime: 1,
            heartbeatMs: 30_000,
            ...overrides,
        });
    }

    /** Pretend it ended, for whatever reason. */
    drop(closed: TeamSocketClosed): void {
        if (this.closed) return;
        this.closed = true;
        this.handlers.onClose(closed);
    }
}

interface Driven {
    client: TeamClient;
    /** Every socket the client has opened, oldest first. */
    sockets: FakeSocket[];
    states: TeamConnection["state"][];
    events: { topic: string; seq: number; payload: unknown }[];
}

function drive(
    log?: (line: string) => void,
    /** Run after the event or the state has been recorded, for a listener that goes wrong. */
    listening: { onEvent?: () => void; onStatus?: () => void } = {},
): Driven {
    const sockets: FakeSocket[] = [];
    const states: TeamConnection["state"][] = [];
    const events: Driven["events"] = [];
    const client = new TeamClient({
        remoteOrigin: "lore://team.example.lan:41337",
        authUrl: "https://team.example.lan:54080",
        token: "a-token",
        userDataDir: "/tmp/userdata",
        identity: { installation: "installation-1", label: "Nomen", agent: "Studio 0.0.0-test" },
        onEvent: (event) => {
            events.push(event);
            listening.onEvent?.();
        },
        onStatus: (connection) => {
            states.push(connection.state);
            listening.onStatus?.();
        },
        log,
        openSocket: (options) => {
            const socket = new FakeSocket(options);
            sockets.push(socket);
            return socket;
        },
    });
    return { client, sockets, states, events };
}

/**
 * Let the microtasks run.
 *
 * A call waits for the session before it writes anything, and that wait is a promise even
 * when the session is already there. So a test that looks at what was sent in the same
 * turn it asked sees nothing - which is a test failing on its own timing rather than on
 * the client.
 */
async function tick(times = 4): Promise<void> {
    for (let index = 0; index < times; index += 1) await Promise.resolve();
}

/** The most recent socket, which is the one a test is usually driving. */
function current(driven: Driven): FakeSocket {
    const socket = driven.sockets.at(-1);
    if (socket === undefined) throw new Error("nothing opened a socket");
    return socket;
}

describe("reading an address", () => {
    it("takes the https origin a session is stored with", () => {
        expect(endpointOf("https://team.example.lan:54080")).toEqual({
            host: "team.example.lan",
            port: 54080,
        });
    });

    it("refuses anything that is not one, rather than guessing a port", () => {
        expect(endpointOf("lore://team.example.lan:41337")).toBeNull();
        expect(endpointOf("not an address")).toBeNull();
    });
});

describe("a session", () => {
    it("is ready once the server has greeted, and says who it is", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const connection = driven.client.connection();
        expect(connection.state).toBe("ready");
        expect(connection.account?.username).toBe("ada");
        expect(connection.serverName).toBe("Nomen");
        expect(driven.client.can("comments")).toBe(true);
        expect(driven.states).toEqual(["connecting", "ready"]);
    });

    it("answers a call with what the server said", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const asked = driven.client.call("projects.list");
        await tick();
        // The call is in flight, and the frame it sent carries the id the answer needs.
        const frame = current(driven).sent.at(-1) as { id: number; method: string };
        expect(frame.method).toBe("projects.list");
        current(driven).say({ t: "result", id: frame.id, value: { projects: [] } });

        await expect(asked).resolves.toEqual({ ok: true, value: { projects: [] } });
    });

    it("carries a refusal through with the code the server gave it", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const asked = driven.client.call("threads.list", { project: "nope" });
        await tick();
        const frame = current(driven).sent.at(-1) as { id: number };
        current(driven).say({ t: "error", id: frame.id, code: "not-found", message: "no such project" });

        await expect(asked).resolves.toEqual({
            ok: false,
            problem: { kind: "refused", code: "not-found", detail: "no such project" },
        });
    });

    it("does not call a method the server never said it has", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const before = current(driven).sent.length;
        // Checked rather than attempted: a deployment that does not do this is a screen
        // that is not drawn, not a request that comes back refused.
        await expect(driven.client.call("comments.edit", {})).resolves.toEqual({
            ok: false,
            problem: { kind: "unsupported" },
        });
        expect(current(driven).sent.length).toBe(before);
    });

    it("hands every waiting call the same failure when the socket goes", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const socket = current(driven);
        const asked = driven.client.call("projects.list");
        await tick();
        socket.drop({ detail: "the connection closed" });

        await expect(asked).resolves.toEqual({
            ok: false,
            problem: { kind: "offline", detail: "the connection closed" },
        });
    });
});

describe("subscriptions", () => {
    it("is told where a topic stands", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const asked = driven.client.subscribe("projects");
        await tick();
        const frame = current(driven).sent.at(-1) as { id: number; topic: string };
        expect(frame.topic).toBe("projects");
        current(driven).say({ t: "subscribed", id: frame.id, topic: "projects", seq: 7 });

        await expect(asked).resolves.toEqual({ ok: true, seq: 7 });
    });

    it("passes an event on to whoever is listening", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();
        current(driven).say({ t: "event", topic: "projects", seq: 8, payload: { kind: "project-read" } });

        expect(driven.events).toEqual([
            { topic: "projects", seq: 8, payload: { kind: "project-read" } },
        ]);
    });

    it("says in the log why there is no session, once per reason rather than once per retry", async () => {
        vi.useFakeTimers();
        try {
            const lines: string[] = [];
            const driven = drive((line) => lines.push(line));
            driven.client.connect();
            current(driven).drop({ detail: "connect EHOSTUNREACH 192.168.1.100:54080" });
            await vi.advanceTimersByTimeAsync(1_000);
            current(driven).drop({ detail: "connect EHOSTUNREACH 192.168.1.100:54080" });
            await vi.advanceTimersByTimeAsync(2_000);
            current(driven).drop({ detail: "that server answered 401", status: 401 });

            const dropped = lines.filter((line) => line.startsWith("[Team] No session"));
            expect(dropped).toEqual([
                "[Team] No session with lore://team.example.lan:41337 at https://team.example.lan:54080: connect EHOSTUNREACH 192.168.1.100:54080",
                "[Team] No session with lore://team.example.lan:41337 at https://team.example.lan:54080: that server answered 401 (HTTP 401)",
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("logs the same reason again once a session has opened in between", async () => {
        vi.useFakeTimers();
        try {
            const lines: string[] = [];
            const driven = drive((line) => lines.push(line));
            driven.client.connect();
            current(driven).drop({ detail: "the connection closed" });
            await vi.advanceTimersByTimeAsync(1_000);
            current(driven).greet();
            current(driven).drop({ detail: "the connection closed" });

            expect(lines.filter((line) => line.startsWith("[Team] No session"))).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("asks for its topics again on a session it did not ask for", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            current(driven).greet();

            const asked = driven.client.subscribe("projects");
            await tick();
            const first = current(driven).sent.at(-1) as { id: number };
            current(driven).say({ t: "subscribed", id: first.id, topic: "projects", seq: 1 });
            await asked;

            // The connection drops and the backoff elapses. A screen was never told, and
            // must not have to ask again for what it already asked for.
            current(driven).drop({ detail: "the connection closed" });
            await vi.advanceTimersByTimeAsync(2_000);
            expect(driven.sockets).toHaveLength(2);
            current(driven).greet();

            expect(current(driven).sent.map((frame) => frame["topic"])).toContain("projects");
        } finally {
            vi.useRealTimers();
        }
    });

    it("opens one socket when a call arrives while it is waiting out a backoff", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            current(driven).greet();
            // Two drops in a row put the backoff at two seconds.
            current(driven).drop({ detail: "the connection closed" });
            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(2);
            current(driven).drop({ detail: "the connection closed" });

            // A screen asks before the backoff is up: that is the attempt.
            const asked = driven.client.call("projects.list");
            expect(driven.sockets).toHaveLength(3);
            current(driven).greet();
            await tick();
            const frame = current(driven).sent.at(-1) as { id: number };
            current(driven).say({ t: "result", id: frame.id, value: { projects: [] } });
            await expect(asked).resolves.toEqual({ ok: true, value: { projects: [] } });

            // The timer armed for that backoff must not open another socket over it.
            await vi.advanceTimersByTimeAsync(120_000);
            expect(driven.sockets).toHaveLength(3);
            expect(driven.client.connection().state).toBe("ready");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("starting over after a wake or a new network", () => {
    it("replaces a socket that still looks open, and its late close changes nothing", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            current(driven).greet();
            const old = current(driven);

            driven.client.reconnectNow("the machine woke up");
            expect(old.closed).toBe(true);
            expect(driven.sockets).toHaveLength(2);
            current(driven).greet();
            expect(driven.client.connection().state).toBe("ready");

            // Nothing the old socket said on its way out arms a retry over the new one.
            await vi.advanceTimersByTimeAsync(120_000);
            expect(driven.sockets).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not wait out a backoff that had grown long", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            for (let drop = 0; drop < 5; drop += 1) {
                current(driven).drop({ detail: "the connection closed" });
                await vi.advanceTimersByTimeAsync(60_000);
            }
            const before = driven.sockets.length;
            current(driven).drop({ detail: "the connection closed" });

            driven.client.reconnectNow();
            expect(driven.sockets).toHaveLength(before + 1);

            // And the backoff starts again from the first step.
            current(driven).drop({ detail: "the connection closed" });
            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(before + 2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("fails a call that was waiting on the old socket rather than leaving it to time out", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();
        const asked = driven.client.call("projects.list");
        await tick();

        driven.client.reconnectNow("the network changed");
        await expect(asked).resolves.toEqual({
            ok: false,
            problem: { kind: "offline", detail: "the network changed" },
        });
    });

    it("leaves alone a client nobody opened, and one whose token was refused", () => {
        const idle = drive();
        idle.client.reconnectNow();
        expect(idle.sockets).toHaveLength(0);

        const refused = drive();
        refused.client.connect();
        current(refused).drop({ status: 401, detail: "the token has expired" });
        refused.client.reconnectNow();
        expect(refused.sockets).toHaveLength(1);
    });
});

describe("when reconnecting would be pointless", () => {
    it("stops after a token the server refused", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            // 401 before any upgrade: presenting the same token faster does not make it
            // one the server will have.
            current(driven).drop({ status: 401, detail: "the token has expired" });

            await vi.advanceTimersByTimeAsync(120_000);
            expect(driven.sockets).toHaveLength(1);
            expect(driven.client.connection().state).toBe("offline");
            expect(driven.client.connection().detail).toBe("the token has expired");
        } finally {
            vi.useRealTimers();
        }
    });

    it("refuses a call rather than waiting out the whole timeout after that", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).drop({ status: 401, detail: "the token has expired" });

        await expect(driven.client.call("projects.list")).resolves.toEqual({
            ok: false,
            problem: { kind: "signed-out" },
        });
    });

    it("says the token was refused, rather than only that it is not connected", () => {
        const driven = drive();
        driven.client.connect();
        expect(driven.client.connection().problem).toBeUndefined();
        current(driven).drop({ status: 401, detail: "the token has expired" });
        expect(driven.client.connection().problem).toEqual({ kind: "signed-out" });
    });

    it("says nothing of the sort for a host that is only not answering", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).drop({ detail: "connect ECONNREFUSED" });
        expect(driven.client.connection().state).toBe("offline");
        expect(driven.client.connection().problem).toBeUndefined();
    });

    it("says it for a session the server ended because its token ran out", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();
        current(driven).say({ t: "bye", code: "unauthenticated", message: "the token has expired" });
        current(driven).drop({ detail: "closed" });
        expect(driven.client.connection().problem).toEqual({ kind: "signed-out" });
    });

    it("stops on a protocol number this build does not speak", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            current(driven).greet({ protocol: 99 });

            await vi.advanceTimersByTimeAsync(120_000);
            expect(driven.sockets).toHaveLength(1);
            expect(driven.client.connection().state).toBe("offline");
            expect(driven.client.connection().detail).toContain("99");
        } finally {
            vi.useRealTimers();
        }
    });
});

/**
 * A sign-in renewed or made again while a session exists.
 *
 * Measured on a real machine before this: the token lapsed a day after sign-in, the server
 * refused the socket, and the session went on presenting that same token on every attempt -
 * so even a sign-in that had since been renewed left the account reading "not connected" until
 * Studio was restarted.
 */
describe("a token replaced under a session", () => {
    it("opens again at once with the new token after a refusal", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).drop({ status: 401, detail: "the token has expired" });

        driven.client.useToken("a-new-token");
        expect(driven.sockets).toHaveLength(2);
        expect(current(driven).token).toBe("a-new-token");
        expect(driven.client.connection().problem).toBeUndefined();

        current(driven).greet();
        expect(driven.client.connection().state).toBe("ready");
    });

    it("leaves a working session alone, and presents the new token next time it opens", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            current(driven).greet();

            driven.client.useToken("a-new-token");
            expect(driven.sockets).toHaveLength(1);

            current(driven).drop({ detail: "the server restarted" });
            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(2);
            expect(current(driven).token).toBe("a-new-token");
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not stop over a refusal of the token it has already replaced", async () => {
        vi.useFakeTimers();
        try {
            const driven = drive();
            driven.client.connect();
            // Renewed while the first socket was still opening with the old token.
            driven.client.useToken("a-new-token");
            current(driven).drop({ status: 401, detail: "the token has expired" });
            expect(driven.client.connection().problem).toBeUndefined();

            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(2);
            expect(current(driven).token).toBe("a-new-token");
        } finally {
            vi.useRealTimers();
        }
    });

    it("opens nothing for a client nobody has opened", () => {
        const driven = drive();
        driven.client.useToken("a-new-token");
        expect(driven.sockets).toHaveLength(0);
        driven.client.connect();
        expect(current(driven).token).toBe("a-new-token");
    });
});

/**
 * The one thing a window may not say for itself.
 *
 * A renderer names the project it has open; which installation this is, what it is called
 * and which build come from here, because an identity a renderer could state is one a
 * plugin could state. And because presence lives in the server's memory and dies with the
 * socket, saying it once is not enough - a reconnected session that did not say it again
 * is a window nobody can see.
 */
describe("announcing this installation", () => {
    /** A server that offers the presence methods, which the plain `greet` does not. */
    const PRESENT = {
        methods: ["projects.list", "clients.announce", "clients.withdraw"],
        capabilities: ["session", "clients"],
    };

    /** Every announcement one socket carried, by the instance it named. */
    function announcements(socket: FakeSocket): string[] {
        return socket.sent
            .filter((frame) => (frame as { method?: string }).method === "clients.announce")
            .map((frame) => (frame as unknown as { params: Record<string, string> }).params["instance"] ?? "");
    }

    /** Open, greet, announce, drop, wait out the backoff, greet again. */
    async function reconnect(driven: Driven, then: (socket: FakeSocket) => void): Promise<void> {
        vi.useFakeTimers();
        try {
            current(driven).drop({ detail: "the server restarted" });
            await vi.advanceTimersByTimeAsync(2_000);
            current(driven).greet(PRESENT);
            await tick();
            then(current(driven));
        } finally {
            vi.useRealTimers();
        }
    }

    it("fills in the installation, the label and the build", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet(PRESENT);

        void driven.client.call("clients.announce", { project: "repo-1" });
        await tick();

        const frame = current(driven).sent.at(-1) as unknown as {
            method: string;
            params: Record<string, string>;
        };
        expect(frame.method).toBe("clients.announce");
        expect(frame.params).toMatchObject({
            project: "repo-1",
            // Composed of both halves: the installation alone would make two windows of
            // one Studio a single instance, and they would overwrite each other.
            instance: "installation-1.repo-1",
            label: "Nomen",
            agent: "Studio 0.0.0-test",
        });
    });

    it("says it again on a session that came back, without being asked twice", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet(PRESENT);
        void driven.client.call("clients.announce", { project: "repo-1" });
        await tick();

        await reconnect(driven, (socket) => {
            expect(announcements(socket)).toEqual(["installation-1.repo-1"]);
        });
    });

    it("stops saying it once the window has been taken back", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet(PRESENT);
        void driven.client.call("clients.announce", { project: "repo-1" });
        await tick();
        void driven.client.call("clients.withdraw", { project: "repo-1" });
        await tick();

        await reconnect(driven, (socket) => {
            expect(announcements(socket)).toEqual([]);
        });
    });

    it("keeps one entry per project, because one socket carries every window", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet(PRESENT);
        void driven.client.call("clients.announce", { project: "repo-1" });
        void driven.client.call("clients.announce", { project: "repo-2" });
        await tick();

        await reconnect(driven, (socket) => {
            expect(announcements(socket).sort())
                .toEqual(["installation-1.repo-1", "installation-1.repo-2"]);
        });
    });
});

/**
 * A server that says something the protocol does not.
 *
 * Every frame is read inside the socket's own data listener, in the main process. An exception
 * there is not a failed call: nothing is awaiting it, so it is an uncaught exception, and the
 * process that holds every window goes down with it - and comes back up, reconnects to the same
 * server, and is sent the same frame. So nothing a server sends may throw out of here, whatever
 * it is, and what cannot be read ends that one session.
 */
describe("a frame that is not what the protocol says", () => {
    it("ignores text that is JSON and not a frame", async () => {
        const lines: string[] = [];
        const driven = drive((line) => lines.push(line));
        driven.client.connect();
        current(driven).greet();

        for (const text of ["null", "7", "true", "\"hello\"", "[]", "[{\"t\":\"hello\"}]", "{}", "{\"t\":7}", "not json"]) {
            expect(() => current(driven).utter(text), text).not.toThrow();
        }

        // Nothing it could not read was taken for anything: the session is the one it was.
        expect(driven.client.connection().state).toBe("ready");
        expect(driven.client.connection().account?.username).toBe("ada");
        expect(current(driven).closed).toBe(false);
        expect(driven.events).toEqual([]);
        expect(lines.some((line) => line.includes("not a frame"))).toBe(true);
    });

    it("ends the session over an opening frame that leaves out what it is read for", async () => {
        vi.useFakeTimers();
        try {
            for (const [what, overrides] of Object.entries<Record<string, unknown>>({
                "no server": { server: undefined },
                "a server that is not an object": { server: "Nomen" },
                "a server with no name": { server: { version: "0.1.0" } },
                "a server with no version": { server: { name: "Nomen" } },
                "no account": { account: undefined },
                "an account that is null": { account: null },
                "an account with no username": { account: { id: "u1", displayName: "Ada", operator: false } },
                "an account whose name is not text": { account: { id: "u1", username: 7, displayName: "Ada", operator: false } },
                "no session": { session: undefined },
                "no methods": { methods: undefined },
                "methods that are not a list": { methods: "projects.list" },
                "a method that is not a name": { methods: ["projects.list", 7] },
                "no capabilities": { capabilities: undefined },
                "capabilities that are not a list": { capabilities: { session: true } },
                "a capability that is not a name": { capabilities: ["session", null] },
                "a protocol that is not a number": { protocol: "2" },
            })) {
                const driven = drive();
                driven.client.connect();
                const socket = current(driven);

                expect(() => socket.greet(overrides), what).not.toThrow();

                expect(socket.closed, what).toBe(true);
                const connection = driven.client.connection();
                expect(connection.state, what).toBe("offline");
                expect(connection.detail, what).toContain("opening frame");
                // Nothing of it was kept: no account to show, nothing it claimed to offer.
                expect(connection.account, what).toBeUndefined();
                expect(connection.capabilities, what).toEqual([]);
                expect(driven.client.has("projects.list"), what).toBe(false);
                // And it is not asked again on a timer, because it would say the same thing.
                await vi.advanceTimersByTimeAsync(120_000);
                expect(driven.sockets, what).toHaveLength(1);
            }
        } finally {
            vi.useRealTimers();
        }
    });

    it("the frame that used to bring the process down ends the session instead", () => {
        const driven = drive();
        driven.client.connect();
        const socket = current(driven);

        expect(() => socket.utter("{\"t\":\"hello\",\"protocol\":2}")).not.toThrow();

        expect(socket.closed).toBe(true);
        expect(driven.client.connection().state).toBe("offline");
        expect(driven.states).toEqual(["connecting", "offline"]);
    });

    it("keeps what it reads of an opening frame, and nothing else in it", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet({
            account: { id: "u1", username: "ada", displayName: "Ada", operator: "yes", email: 7, extra: { deep: true } },
            server: { name: "Nomen", version: "0.1.0", extra: true },
        });

        expect(driven.client.connection()).toMatchObject({ state: "ready", serverName: "Nomen", serverVersion: "0.1.0" });
        // Only `true` is an operator, and only text is an address.
        expect(driven.client.connection().account).toEqual({ id: "u1", username: "ada", displayName: "Ada", operator: false });
    });

    it("pings at a pace a timer can keep, whatever the server asked for", async () => {
        vi.useFakeTimers();
        try {
            // The pace of one session is what the next socket is opened with. Zero and a figure
            // past what a timer holds both come out of `setInterval` as one millisecond.
            for (const [asked, kept] of [
                [0, 30_000],
                [-5, 30_000],
                ["soon", 30_000],
                [1, 1_000],
                [15_000, 15_000],
                [1e12, 600_000],
            ] as const) {
                const driven = drive();
                driven.client.connect();
                current(driven).greet({ heartbeatMs: asked });
                expect(driven.client.connection().state, String(asked)).toBe("ready");

                current(driven).drop({ detail: "the connection closed" });
                await vi.advanceTimersByTimeAsync(1_000);

                expect(driven.sockets, String(asked)).toHaveLength(2);
                expect(current(driven).heartbeatMs, String(asked)).toBe(kept);
                driven.client.dispose();
            }
        } finally {
            vi.useRealTimers();
        }
    });

    it("drops an event that names no topic to deliver it under", () => {
        const lines: string[] = [];
        const driven = drive((line) => lines.push(line));
        driven.client.connect();
        current(driven).greet();

        for (const frame of [
            { t: "event" },
            { t: "event", topic: 7, seq: 1, payload: {} },
            { t: "event", topic: { name: "projects" }, seq: 1 },
            { t: "event", topic: "projects", seq: "8" },
            { t: "event", topic: "projects" },
        ]) {
            expect(() => current(driven).say(frame), JSON.stringify(frame)).not.toThrow();
        }

        expect(driven.events).toEqual([]);
        expect(current(driven).closed).toBe(false);
    });

    it("reads an answer with pieces missing as the refusal it is", async () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        const refused = driven.client.call("projects.list");
        await tick();
        current(driven).say({ t: "error", id: current(driven).sent.at(-1)!["id"], code: { not: "a code" }, message: ["nor", "this"] });
        expect(await refused).toEqual({ ok: false, problem: { kind: "refused", code: "internal", detail: "" } });

        const subscribed = driven.client.subscribe("projects");
        await tick();
        current(driven).say({ t: "subscribed", id: current(driven).sent.at(-1)!["id"], topic: "projects" });
        expect(await subscribed).toMatchObject({ ok: false, problem: { kind: "refused", code: "internal" } });

        // An answer to nothing, and an answer with no id at all, are answers to nobody.
        for (const frame of [{ t: "result" }, { t: "result", id: "1", value: 1 }, { t: "error", id: null }, { t: "subscribed", id: {} }]) {
            expect(() => current(driven).say(frame), JSON.stringify(frame)).not.toThrow();
        }
        expect(current(driven).closed).toBe(false);
    });

    it("keeps a parting word only where it is one", () => {
        const driven = drive();
        driven.client.connect();
        current(driven).greet();

        expect(() => current(driven).say({ t: "bye", code: "unauthenticated", message: { not: "text" } })).not.toThrow();
        current(driven).drop({ detail: "the connection closed" });

        const connection = driven.client.connection();
        expect(connection.problem).toEqual({ kind: "signed-out" });
        expect(typeof connection.detail).toBe("string");
    });

    it("ends the session when whoever is listening for events throws, and lets nothing out", () => {
        const lines: string[] = [];
        const driven = drive((line) => lines.push(line), {
            onEvent: () => {
                throw new Error("a listener went wrong");
            },
        });
        driven.client.connect();
        const socket = current(driven);
        socket.greet();

        expect(() => socket.say({ t: "event", topic: "projects", seq: 8, payload: {} })).not.toThrow();

        expect(socket.closed).toBe(true);
        expect(driven.client.connection().state).toBe("offline");
        expect(lines.some((line) => line.includes("a listener went wrong"))).toBe(true);
    });

    it("comes back from that the way it comes back from any dropped session", async () => {
        vi.useFakeTimers();
        try {
            let broken = true;
            const driven = drive(undefined, {
                onEvent: () => {
                    if (broken) throw new Error("a listener went wrong");
                },
            });
            driven.client.connect();
            current(driven).greet();
            current(driven).say({ t: "event", topic: "projects", seq: 8, payload: {} });
            broken = false;

            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(2);
            current(driven).greet();
            expect(driven.client.connection().state).toBe("ready");
        } finally {
            vi.useRealTimers();
        }
    });

    it("goes on working when whoever is told the state throws", async () => {
        vi.useFakeTimers();
        try {
            const lines: string[] = [];
            const driven = drive((line) => lines.push(line), {
                onStatus: () => {
                    throw new Error("a screen went wrong");
                },
            });

            // Told from four places - opening, the greeting, a drop, and letting go - and a
            // drop is reached from the socket's close listener, where a throw is as fatal.
            expect(() => driven.client.connect()).not.toThrow();
            expect(() => current(driven).greet()).not.toThrow();
            expect(driven.client.connection().state).toBe("ready");
            expect(() => current(driven).drop({ detail: "the connection closed" })).not.toThrow();

            // The drop still did everything a drop does, the retry included.
            await vi.advanceTimersByTimeAsync(1_000);
            expect(driven.sockets).toHaveLength(2);
            expect(() => driven.client.dispose()).not.toThrow();
            expect(lines.some((line) => line.includes("a screen went wrong"))).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
