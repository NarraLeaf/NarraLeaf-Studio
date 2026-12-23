/**
 * One server, as a session that is kept open.
 *
 * Everything Studio asks a Team server goes through one of these. What it adds over the
 * socket underneath is the four things a connection that is expected to outlive any one
 * question needs:
 *
 *  - **Calls that are answered by id**, so several can be in flight and each lands where
 *    it was asked from.
 *  - **Subscriptions that survive a reconnect.** The topics a screen asked for are kept
 *    here, and asked for again the moment a new session opens. A screen does not know
 *    that the connection dropped and should not have to.
 *  - **Backoff**, so a server that is down costs one attempt a minute rather than a tight
 *    loop, and **no backoff at all after a refusal**: a token the server will not have is
 *    not a token that works if it is presented faster.
 *  - **A state a screen can draw**, because "connecting" and "the token expired" are
 *    different things to be told.
 *
 * **Reconnecting is not resuming.** Nothing is replayed and nothing is queued: a call
 * made while the socket is down waits briefly for one and is otherwise refused as
 * offline, and a subscription that comes back is told where the topic's sequence stands
 * rather than what it missed. What recovers a missed event is reading the collection
 * again, which is what a screen does when this reports `ready` - see the renderer's
 * `useTeamTopic`. That is the weakest guarantee that is still correct, and it is the one
 * that needs no durable outbox on either side.
 */
import {
    TEAM_PROTOCOL_VERSION,
    TEAM_SOCKET_PATH,
    TeamMethod,
    teamInstanceId,
    type TeamCallOutcome,
    type TeamCapability,
    type TeamConnection,
    type TeamErrorCode,
    type TeamHelloFrame,
    type TeamSubscribeOutcome,
} from "@shared/types/team";

import { endpointOf as resolveServerEndpoint } from "../vcs/serverApi";
import { TeamSocket, type TeamSocketClosed, type TeamSocketOptions } from "./socket";

/** How long a call waits for an answer before the session is treated as hung. */
const CALL_TIMEOUT_MS = 20_000;

/** How long a call made while the socket is down waits for one to open. */
const CONNECT_WAIT_MS = 12_000;

/** The first backoff, and the ceiling it doubles towards. */
const BACKOFF_FIRST_MS = 1_000;
const BACKOFF_LIMIT_MS = 60_000;

/** What the server is told to expect if its opening frame does not say. */
const DEFAULT_HEARTBEAT_MS = 30_000;

/** The fastest and the slowest a server may ask to be pinged. See `heartbeatOf`. */
const HEARTBEAT_FLOOR_MS = 1_000;
const HEARTBEAT_CEILING_MS = 600_000;

export interface TeamClientOptions {
    /** The server's data origin, which is how Studio names a server everywhere else. */
    remoteOrigin: string;
    /** Where the session is opened, e.g. `https://team.example.lan:54080`. */
    authUrl: string;
    token: string;
    userDataDir: string;
    /**
     * Who this installation is, which is the one thing a window may not state for itself.
     *
     * Filled into `clients.announce` here rather than sent across IPC and back: see
     * `clientInstance.ts` for why an identity a renderer could state is one a plugin
     * could state.
     */
    identity: TeamIdentity;
    log?: (line: string) => void;
    onEvent: (event: { topic: string; seq: number; payload: unknown }) => void;
    onStatus: (connection: TeamConnection) => void;
    /**
     * How a socket is opened, for a test that has no server to open one to.
     *
     * The seam is here rather than around the whole client because what a test needs to
     * drive is exactly this: frames in, frames out, and a close it decides when. Defaults
     * to the real one, so nothing in the product passes it.
     */
    openSocket?: (options: TeamSocketOptions) => TeamSocketLike;
}

/** What this installation calls itself, as a server is told it. */
export interface TeamIdentity {
    /** This installation's own id, minted once and kept. */
    installation: string;
    /** What a collaborator sees this machine called. */
    label: string;
    /** Which client and which build. */
    agent: string;
}

/** What the client needs of a socket. {@link TeamSocket} is the one that does it. */
export interface TeamSocketLike {
    send: (text: string) => void;
    close: (detail?: string) => void;
    readonly closed: boolean;
}

interface Waiting {
    settle: (outcome: TeamCallOutcome | TeamSubscribeOutcome) => void;
    timer: NodeJS.Timeout;
    /** True for a subscribe, whose success carries a sequence rather than a value. */
    subscription: boolean;
}

export class TeamClient {
    private readonly options: TeamClientOptions;
    private socket: TeamSocketLike | null = null;
    private hello: TeamHelloFrame | null = null;

    private state: TeamConnection["state"] = "idle";
    private detail: string | undefined;
    private since = Date.now();
    /**
     * The last reason a session could not be had that went to the log, cleared when one opens.
     *
     * A server that is off is retried with backoff for as long as Studio runs, so a line per
     * attempt would bury everything else. A line per new reason is what someone reading the log
     * afterwards needs: when it stopped, and what the transport said.
     */
    private loggedDrop: string | undefined;

    private nextId = 1;
    private readonly waiting = new Map<number, Waiting>();

    /** The topics a screen has asked for, which is what a new session re-subscribes to. */
    private readonly topics = new Set<string>();

    /**
     * What this installation has said about itself, by project, and re-said on reconnect.
     *
     * Kept for the same reason topics are: presence lives in the server's memory and dies
     * with the socket, so a session that came back would be a session nobody could see.
     * Keyed by project because one Studio has a window per project and all of them travel
     * down this one connection.
     */
    private readonly announced = new Map<string, Record<string, unknown>>();

    private backoff = BACKOFF_FIRST_MS;
    private retry: NodeJS.Timeout | undefined;
    /**
     * Which socket is this client's own, counted up on every open.
     *
     * A socket replaced by a newer one may still close later, and what it says then is
     * about a session this client has already let go of. Acted on, its close would mark a
     * working session offline and schedule a reconnect over it.
     */
    private generation = 0;
    /** Set when reconnecting would be pointless: the server refused this token. */
    private stopped = false;
    /**
     * Whether the last thing the server said about this token was a refusal.
     *
     * Kept apart from {@link stopped}, which a screen asking again clears: the token is the same
     * token until {@link useToken} replaces it, so the reason is still the reason.
     */
    private refused = false;
    /** The token presented, replaced by {@link useToken} when the sign-in is renewed or redone. */
    private token: string;
    /**
     * The token the current socket was opened with.
     *
     * A refusal is about that token and no other: one that arrives after {@link useToken} has
     * already replaced it is about a token nobody presents any more, and the answer to it is to
     * open again with the new one rather than to stop.
     */
    private presented: string;
    private disposed = false;

    /** Whoever is waiting for a session to open, so several calls share one attempt. */
    private opening: ((ready: boolean) => void)[] = [];

    constructor(options: TeamClientOptions) {
        this.options = options;
        this.token = options.token;
        this.presented = options.token;
    }

    /* ------------------------------------------------------------ what it is */

    get remoteOrigin(): string {
        return this.options.remoteOrigin;
    }

    /** Whether the server offered something. False while there is no session. */
    can(capability: TeamCapability): boolean {
        return this.hello?.capabilities.includes(capability) === true;
    }

    /** Whether the server has a method by that name, which is the finer check. */
    has(method: string): boolean {
        return this.hello?.methods.includes(method) === true;
    }

    connection(): TeamConnection {
        return {
            remoteOrigin: this.options.remoteOrigin,
            state: this.state,
            capabilities: this.hello?.capabilities ?? [],
            ...(this.hello === null ? {} : { account: this.hello.account }),
            ...(this.hello === null ? {} : { serverName: this.hello.server.name }),
            ...(this.hello === null ? {} : { serverVersion: this.hello.server.version }),
            ...(this.hello === null || this.state !== "ready" ? {} : { session: this.hello.session }),
            ...(this.detail === undefined ? {} : { detail: this.detail }),
            ...(this.refused && this.state === "offline" ? { problem: { kind: "signed-out" as const } } : {}),
            since: this.since,
        };
    }

    /**
     * Present a different token from now on, because the sign-in was renewed or made again.
     *
     * A session the server refused is opened again at once with the new one: that refusal was
     * about the old token, and nothing else is going to ask. A session that is working is left
     * alone - the server took the old token when it opened, and the next opening presents the new
     * one. A client nobody has opened yet just keeps it for when somebody does.
     */
    useToken(token: string): void {
        if (this.disposed || token === this.token) return;
        this.token = token;
        if (!this.refused) return;
        this.refused = false;
        this.stopped = false;
        if (this.socket !== null) return;
        if (this.retry !== undefined) {
            clearTimeout(this.retry);
            this.retry = undefined;
        }
        this.backoff = BACKOFF_FIRST_MS;
        this.open();
    }

    /* ------------------------------------------------------------ connecting */

    /**
     * Open a session, unless one is open or on its way.
     *
     * Called by whatever needs the server rather than at startup: Studio knows about
     * every server it has been added to and holds a session with the one a screen is
     * showing. A connection per known server would be a connection per server that is
     * switched off.
     */
    connect(): void {
        if (this.disposed || this.socket !== null) return;
        this.stopped = false;
        // Somebody is waiting for this server now, which is a better reason to try than a
        // backoff timer. Left armed, that timer would later open a second socket over this
        // one, and the first would stay connected as a session the server counts and
        // nothing here can close.
        if (this.retry !== undefined) {
            clearTimeout(this.retry);
            this.retry = undefined;
        }
        this.open();
    }

    /**
     * Start over now, because the machine woke up or its network changed.
     *
     * ⚠ **Replaces a socket that still looks open.** Pings are sent but their answers are not
     * counted, so a socket that died while the lid was shut reads as ready until the next write
     * fails, which may be a minute away. A wake or a new network is reason enough to assume the
     * old one is gone. Nothing happens to a client nobody has opened, to one the server refused
     * (a new network does not make a declined token acceptable), or to one let go of.
     */
    reconnectNow(reason = "the network changed"): void {
        if (this.disposed || this.stopped) return;
        if (this.state === "idle" && this.socket === null && this.retry === undefined) return;
        if (this.retry !== undefined) {
            clearTimeout(this.retry);
            this.retry = undefined;
        }
        this.backoff = BACKOFF_FIRST_MS;
        const old = this.socket;
        if (old !== null) {
            // Disowned before it is closed, so its close is not taken for this client's own
            // and does not schedule a retry over the socket opened below.
            this.socket = null;
            this.generation += 1;
            for (const [id, call] of [...this.waiting]) {
                clearTimeout(call.timer);
                this.waiting.delete(id);
                call.settle({ ok: false, problem: { kind: "offline", detail: reason } });
            }
            try {
                old.close(reason);
            } catch {
                // Already gone, which is what this assumed anyway.
            }
        }
        this.open();
    }

    private open(): void {
        const endpoint = endpointOf(this.options.authUrl);
        if (endpoint === null) {
            this.moveTo("offline", `${this.options.authUrl} is not an address this understands`);
            return;
        }
        this.moveTo("connecting", undefined);
        const openSocket = this.options.openSocket ?? TeamSocket.open;
        this.generation += 1;
        const generation = this.generation;
        const own = (): boolean => generation === this.generation;
        this.presented = this.token;
        this.socket = openSocket({
            host: endpoint.host,
            port: endpoint.port,
            path: TEAM_SOCKET_PATH,
            token: this.token,
            userDataDir: this.options.userDataDir,
            heartbeatMs: this.hello?.heartbeatMs ?? DEFAULT_HEARTBEAT_MS,
            handlers: {
                onOpen: () => {
                    // Nothing is said until the server has: the opening frame is what
                    // says which protocol and which methods, and asking before it would
                    // be asking on a guess.
                },
                onMessage: (text) => {
                    if (own()) this.receive(text);
                },
                onClose: (closed) => {
                    if (own()) this.dropped(closed);
                },
            },
        });
    }

    private dropped(closed: TeamSocketClosed): void {
        this.socket = null;
        // Said before anything else decides what happens next, because until this line a
        // session that never opened left nothing in the log at all: the screens said "not
        // answering", and nothing on disk said whether that was a refused connection, a
        // certificate, a timeout or a 401.
        if (!this.disposed && closed.detail !== this.loggedDrop) {
            this.loggedDrop = closed.detail;
            this.options.log?.(
                `[Team] No session with ${this.options.remoteOrigin} at ${this.options.authUrl}: ${closed.detail}` +
                    (closed.status === undefined ? "" : ` (HTTP ${closed.status})`),
            );
        }
        // **What the server said it serves is kept.** A dropped socket does not un-say
        // it: the capabilities describe the deployment, and the state describes the
        // connection. Clearing them made every screen drawn from a capability vanish the
        // moment a server restarted, which reads as "this server never offered that"
        // rather than "it is not answering just now" - measured on a real one, and it
        // took the whole conversations section off the page. A new opening frame replaces
        // this, so a server that really has changed corrects itself on reconnect.

        // Every call still waiting was asked of a session that no longer exists. Failing
        // them now is what stops a screen spinning until its own timeout.
        for (const [id, call] of [...this.waiting]) {
            clearTimeout(call.timer);
            this.waiting.delete(id);
            call.settle({ ok: false, problem: { kind: "offline", detail: closed.detail } });
        }
        this.wake(false);

        // A refusal is final until somebody does something about it. Retrying a token the
        // server has already declined is a request a minute that will never work, and it
        // hides the one thing the author has to be told.
        //
        // Unless the token it declined is no longer the one held: the sign-in was renewed while
        // that socket was opening, and the new token is tried straight away.
        const stale = this.presented !== this.token;
        const declined = closed.status === 401 && !stale;
        if (declined) this.refused = true;
        if (declined || this.stopped) {
            this.stopped = true;
            this.moveTo("offline", closed.detail);
            return;
        }
        if (stale) this.backoff = BACKOFF_FIRST_MS;
        this.moveTo("offline", closed.detail);
        if (this.disposed) return;

        this.retry = setTimeout(() => {
            this.retry = undefined;
            if (!this.disposed && !this.stopped && this.socket === null) this.open();
        }, this.backoff);
        this.retry.unref?.();
        this.backoff = Math.min(this.backoff * 2, BACKOFF_LIMIT_MS);
    }

    /* --------------------------------------------------------------- talking */

    /** Ask the server something. */
    async call(method: string, params?: unknown): Promise<TeamCallOutcome> {
        // The two calls whose subject is this installation rather than a project's
        // contents. Recorded before anything is attempted, so that an announcement made
        // while the socket happens to be down is still replayed when one opens.
        let sending = params;
        if (method === TeamMethod.clientsAnnounce) {
            const complete = this.stated(params);
            this.announced.set(projectOf(complete) ?? "", complete);
            sending = complete;
        } else if (method === TeamMethod.clientsWithdraw) {
            this.announced.delete(projectOf(params) ?? "");
        }

        const ready = await this.ready();
        if (!ready.ok) return ready;
        if (!this.has(method)) {
            // Checked rather than attempted, which is the same bargain the capability
            // list is: a deployment that does not do this is not a failure to report, it
            // is a screen that is not drawn.
            return { ok: false, problem: { kind: "unsupported" } };
        }
        return (await this.ask({ t: "call", method, params: sending }, false)) as TeamCallOutcome;
    }

    /**
     * An announcement with this installation's own name filled in.
     *
     * The window says which project it has open and what revision it stands at; the id,
     * the label and the build come from here. A renderer that named its own instance
     * could name somebody else's, and the whole of presence is which window is which.
     */
    private stated(params: unknown): Record<string, unknown> {
        const said = typeof params === "object" && params !== null && !Array.isArray(params)
            ? (params as Record<string, unknown>)
            : {};
        return {
            ...said,
            instance: teamInstanceId(this.options.identity.installation, projectOf(said) ?? null),
            label: this.options.identity.label,
            agent: this.options.identity.agent,
        };
    }

    /** Ask to be told about a topic, and keep asking after every reconnect. */
    async subscribe(topic: string): Promise<TeamSubscribeOutcome> {
        this.topics.add(topic);
        const ready = await this.ready();
        if (!ready.ok) return ready;
        return (await this.ask({ t: "subscribe", topic }, true)) as TeamSubscribeOutcome;
    }

    /** Stop being told, and stop asking for it after a reconnect. */
    async unsubscribe(topic: string): Promise<void> {
        this.topics.delete(topic);
        if (this.state !== "ready") return;
        await this.ask({ t: "unsubscribe", topic }, false);
    }

    /** Close the session and let go of everything, because the server was forgotten. */
    dispose(): void {
        this.disposed = true;
        this.topics.clear();
        this.announced.clear();
        if (this.retry !== undefined) {
            clearTimeout(this.retry);
            this.retry = undefined;
        }
        this.socket?.close("Studio let this server go");
        this.socket = null;
        this.hello = null;
        this.moveTo("idle", undefined);
    }

    /* ------------------------------------------------------------- internals */

    /**
     * A session, or the reason there will not be one in time.
     *
     * A call made a moment after Studio started is ordinary - the session is opening -
     * and waiting briefly is what makes a screen that asks straight away work. Waiting
     * indefinitely is not: a server that is switched off would leave every screen
     * spinning rather than saying so.
     */
    private async ready(): Promise<{ ok: true } | { ok: false; problem: TeamProblemOf }> {
        if (this.state === "ready") return { ok: true };
        if (this.stopped) {
            if (this.refused) return { ok: false, problem: { kind: "signed-out" } };
            return { ok: false, problem: { kind: "offline", detail: this.detail ?? "refused" } };
        }
        this.connect();
        const opened = await new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => {
                this.opening = this.opening.filter((waiter) => waiter !== settle);
                resolve(false);
            }, CONNECT_WAIT_MS);
            const settle = (value: boolean): void => {
                clearTimeout(timer);
                resolve(value);
            };
            this.opening.push(settle);
        });
        if (opened) return { ok: true };
        return {
            ok: false,
            problem: { kind: "offline", detail: this.detail ?? "no session with that server" },
        };
    }

    private ask(
        frame: { t: "call" | "subscribe" | "unsubscribe"; method?: string; params?: unknown; topic?: string },
        subscription: boolean,
    ): Promise<TeamCallOutcome | TeamSubscribeOutcome> {
        const socket = this.socket;
        if (socket === null) {
            return Promise.resolve({
                ok: false as const,
                problem: { kind: "offline" as const, detail: "no session with that server" },
            });
        }
        const id = this.nextId++;
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                this.waiting.delete(id);
                // A session that does not answer is a session that is not working, and
                // the next call must not queue behind the same silence. Dropping it puts
                // the reconnect machinery in charge.
                this.options.log?.(`[Team] ${this.options.remoteOrigin} did not answer a call`);
                socket.close("that server did not answer");
                resolve({ ok: false, problem: { kind: "offline", detail: "that server did not answer" } });
            }, CALL_TIMEOUT_MS);
            timer.unref?.();
            this.waiting.set(id, { settle: resolve, timer, subscription });
            socket.send(JSON.stringify({ ...frame, id }));
        });
    }

    /**
     * One message from the server.
     *
     * ⚠ **Nothing may throw out of here.** This runs inside the socket's data listener, where
     * nobody is awaiting anything: an exception is not a failed call, it is an uncaught one, and
     * it takes the main process down - which then starts again, reconnects to the same server,
     * and is sent the same message. So what arrives is taken as text a stranger wrote until it
     * has been read field by field, and whatever still goes wrong ends this one session.
     */
    private receive(text: string): void {
        let frame: unknown;
        try {
            frame = JSON.parse(text);
        } catch {
            this.options.log?.(`[Team] ${this.options.remoteOrigin} sent something that was not JSON`);
            return;
        }
        // `null`, a number, a string and a list are all JSON, and none of them has a `t`.
        if (!isRecord(frame)) {
            this.options.log?.(`[Team] ${this.options.remoteOrigin} sent something that was not a frame`);
            return;
        }

        try {
            this.dispatch(frame);
        } catch (error) {
            // Not this server's doing necessarily - whoever is listening for events is called
            // from here too - but the session is the thing that can be ended, and a new one
            // starts from an opening frame rather than from wherever this one had got to.
            this.options.log?.(
                `[Team] Could not act on a frame from ${this.options.remoteOrigin}: `
                    + (error instanceof Error ? error.message : String(error)),
            );
            try {
                this.socket?.close("a frame from that server could not be acted on");
            } catch {
                // Already gone, which is where this was heading.
            }
        }
    }

    private dispatch(frame: Record<string, unknown>): void {
        switch (frame["t"]) {
            case "hello":
                this.opened(frame);
                return;
            case "event": {
                const topic = frame["topic"];
                const seq = frame["seq"];
                // Delivered by topic and ordered by sequence, so one without either is not an
                // event anybody asked for. The payload is the screen's to read, as it always was.
                if (typeof topic !== "string" || typeof seq !== "number" || !Number.isFinite(seq)) {
                    this.options.log?.(`[Team] ${this.options.remoteOrigin} sent an event with no topic or sequence`);
                    return;
                }
                this.options.onEvent({ topic, seq, payload: frame["payload"] });
                return;
            }
            case "bye":
                // The socket closes on its own heels; what this carries that the close
                // does not is why. `unauthenticated` is the one worth keeping, because it
                // is the one reconnecting cannot fix.
                this.detail = typeof frame["message"] === "string" ? frame["message"] : "that server ended the session";
                if (frame["code"] === "unauthenticated" && this.presented === this.token) {
                    this.stopped = true;
                    this.refused = true;
                }
                return;
            case "result":
            case "error":
            case "subscribed":
                this.answer(frame);
                return;
            default:
                this.options.log?.(`[Team] ${this.options.remoteOrigin} sent a frame this does not read`);
        }
    }

    private opened(frame: Record<string, unknown>): void {
        const protocol = frame["protocol"];
        if (typeof protocol === "number" && protocol !== TEAM_PROTOCOL_VERSION) {
            // Not a reconnect: a protocol number that moved means a field this build
            // relies on stopped meaning what it meant, and trying again would be trying
            // the same misunderstanding.
            this.stopped = true;
            this.socket?.close("that server speaks a version of the protocol this build does not");
            this.moveTo(
                "offline",
                `that server speaks protocol ${protocol} and this build speaks ${TEAM_PROTOCOL_VERSION}`,
            );
            return;
        }
        const hello = readHello(frame);
        if (hello === null) {
            // The same ending as a protocol this build does not speak, for the same reason: the
            // frame every later decision is read from is not the one the protocol describes, and
            // a server that sent it once will send it again. Nothing of it is kept.
            const detail = "that server's opening frame is not one this build can read";
            this.options.log?.(`[Team] ${this.options.remoteOrigin}: ${detail}`);
            this.stopped = true;
            this.socket?.close(detail);
            this.moveTo("offline", detail);
            return;
        }
        this.hello = hello;
        this.backoff = BACKOFF_FIRST_MS;
        this.refused = false;
        this.loggedDrop = undefined;
        this.moveTo("ready", undefined);
        this.wake(true);
        this.options.log?.(
            `[Team] Session with ${this.options.remoteOrigin} as ${hello.account.username}`,
        );

        // Said again rather than remembered by the server: presence lives in its memory
        // and went with the socket, so a reconnected session that did not re-announce
        // would be a window nobody could see. Before the subscriptions, so that the first
        // events to arrive are about somebody who is already there.
        for (const announcement of this.announced.values()) {
            void this.ask(
                { t: "call", method: TeamMethod.clientsAnnounce, params: announcement },
                false,
            );
        }

        // Asked for again rather than remembered by the server: a session is new, and
        // what the last one was told is not something this one knows.
        for (const topic of this.topics) {
            void this.ask({ t: "subscribe", topic }, true);
        }
    }

    private answer(frame: Record<string, unknown>): void {
        const id = frame["id"];
        // Ids are this client's own numbers, so an answer carrying anything else answers nobody.
        const call = typeof id === "number" ? this.waiting.get(id) : undefined;
        if (call === undefined) return;
        clearTimeout(call.timer);
        this.waiting.delete(id as number);

        if (frame["t"] === "error") {
            // A refusal is still a refusal with its code or its sentence missing; what it may not
            // be is an object where every reader of a problem expects a word.
            const code = frame["code"];
            const message = frame["message"];
            call.settle({
                ok: false,
                problem: {
                    kind: "refused",
                    code: typeof code === "string" ? (code as TeamErrorCode) : "internal",
                    detail: typeof message === "string" ? message : "",
                },
            });
            return;
        }
        const seq = frame["seq"];
        if (frame["t"] === "subscribed" && typeof seq === "number" && Number.isFinite(seq)) {
            call.settle({ ok: true, seq });
            return;
        }
        if (call.subscription || frame["t"] === "subscribed") {
            // A subscribe that was answered with a plain result - or with no sequence to stand
            // at - is a server that did not understand it as one. Reported rather than silently
            // taken as success.
            call.settle({ ok: false, problem: { kind: "refused", code: "internal", detail: "that server did not answer the subscription" } });
            return;
        }
        call.settle({ ok: true, value: frame["value"] });
    }

    /** Let go of everybody waiting for a session, saying whether they got one. */
    private wake(ready: boolean): void {
        const waiters = this.opening;
        this.opening = [];
        for (const waiter of waiters) waiter(ready);
    }

    private moveTo(state: TeamConnection["state"], detail: string | undefined): void {
        if (this.state === state && this.detail === detail) return;
        this.state = state;
        this.detail = detail;
        this.since = Date.now();
        // Told from the socket's listeners as often as from a caller - a frame arriving, a
        // connection closing - where a listener that throws would be an uncaught exception, and
        // would also leave whatever was moving the state half done: a drop that never scheduled
        // its retry. Whoever is told is not part of the session, so its failure is logged and
        // the session carries on.
        try {
            this.options.onStatus(this.connection());
        } catch (error) {
            this.options.log?.(
                `[Team] Could not say where the session with ${this.options.remoteOrigin} stands: `
                    + (error instanceof Error ? error.message : String(error)),
            );
        }
    }
}

/** The problem shape this hands back, named so the two returns above share it. */
type TeamProblemOf = Extract<TeamCallOutcome, { ok: false }>["problem"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isListOfText(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((each) => typeof each === "string");
}

/**
 * How often to ping, from what an opening frame asked for.
 *
 * The figure goes to `setInterval`, which runs every millisecond for anything it cannot hold -
 * zero, a negative, something that is not a number, and anything past 2^31-1 alike. A server
 * that says nothing usable is pinged at the default pace, and one that asks for an extreme is
 * held to a pace a timer can keep.
 */
function heartbeatOf(asked: unknown): number {
    if (typeof asked !== "number" || !Number.isFinite(asked) || asked <= 0) return DEFAULT_HEARTBEAT_MS;
    return Math.min(Math.max(asked, HEARTBEAT_FLOOR_MS), HEARTBEAT_CEILING_MS);
}

/**
 * An opening frame, read field by field, or null because it is not one.
 *
 * Everything a session is afterwards is read out of this: who the account is, what the server
 * calls itself, which methods may be called and which screens are drawn. It arrives as whatever
 * the other end chose to send, so it is rebuilt here from the fields that were checked rather
 * than kept as it came - a frame with a field missing is refused whole, and anything in it this
 * does not read is left behind.
 *
 * The protocol number is the caller's to judge; here it only has to be one.
 */
function readHello(frame: Record<string, unknown>): TeamHelloFrame | null {
    const { protocol, server, session, account, methods, capabilities, serverTime } = frame;
    if (typeof protocol !== "number" || typeof session !== "string") return null;
    if (!isRecord(server) || typeof server["name"] !== "string" || typeof server["version"] !== "string") return null;
    if (
        !isRecord(account) || typeof account["id"] !== "string" || typeof account["username"] !== "string"
        || typeof account["displayName"] !== "string"
    ) {
        return null;
    }
    if (!isListOfText(methods) || !isListOfText(capabilities)) return null;

    const email = account["email"];
    return {
        t: "hello",
        protocol,
        server: { name: server["name"], version: server["version"] },
        session,
        account: {
            id: account["id"],
            username: account["username"],
            displayName: account["displayName"],
            ...(typeof email === "string" ? { email } : {}),
            // Only the word itself: this is what a screen offers the server's administration on.
            operator: account["operator"] === true,
        },
        methods: [...methods],
        // Names this build does not know are kept, as they always were: a screen asks by name.
        capabilities: [...capabilities] as TeamCapability[],
        serverTime: typeof serverTime === "number" && Number.isFinite(serverTime) ? serverTime : 0,
        heartbeatMs: heartbeatOf(frame["heartbeatMs"]),
    };
}

/**
 * The project a set of call parameters names, or null.
 *
 * Null for an announcement made by a window with no project - the launcher, whose
 * presence is "this Studio is here" and nothing more.
 */
function projectOf(params: unknown): string | null {
    if (typeof params !== "object" || params === null || Array.isArray(params)) return null;
    const project = (params as Record<string, unknown>)["project"];
    return typeof project === "string" && project !== "" ? project : null;
}

/**
 * The host and port behind a stored `authUrl`.
 *
 * **One resolver, shared with the REST side.** A stored `https://host:port` describes the
 * same machine whether a call goes over the socket or over the version-control routes, and
 * two resolvers that disagreed on the port a bare address falls back to - this one once
 * answered 443, the other 54080 - would dial two different servers from one saved address.
 * So the address parsing lives in {@link resolveServerEndpoint}, which also strips the
 * brackets an IPv6 literal carries (an address `tls.connect` cannot use), and this hands
 * back the two fields a socket needs.
 */
export function endpointOf(authUrl: string): { host: string; port: number } | null {
    const endpoint = resolveServerEndpoint(authUrl);
    return endpoint === null ? null : { host: endpoint.host, port: endpoint.port };
}
