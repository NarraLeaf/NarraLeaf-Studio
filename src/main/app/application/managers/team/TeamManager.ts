/**
 * Every session Studio holds, and the one way a window reaches one.
 *
 * **This is where Team stops being a corner of version control and becomes a thing of its
 * own.** A server used to be reached through `VcsManager`, because the only reason to
 * reach one was a repository. Everything a Team server can now be asked - what is on it,
 * who is on it, what people have said about a line of a story - has nothing to do with a
 * repository, and putting it there would be the same mistake one level up: the concept
 * would live wherever it was first needed rather than where it belongs.
 *
 * What is here and nowhere else:
 *
 *  - **One client per server**, made when something first asks for that server rather
 *    than at startup. Studio may know about a dozen servers and be looking at one.
 *  - **The token**, read out of the sealed store and never handed across IPC. A window
 *    asks this to make a call; it does not get a token to make one with.
 *  - **Who asked for what.** A topic is subscribed once on the socket however many things
 *    want it, and dropped when the last of them stops - including when the last window
 *    holding it was closed rather than tidy about it. Askers are counted, not windows:
 *    two parts of one window can want the same topic, and one of them letting go must not
 *    take it away from the other. See {@link TopicHolders}.
 *  - **The fan-out.** An event arrives once and reaches every window that asked for that
 *    topic, and none of the others.
 *  - **Which window may use the account at all.** A sign-in serves a (server, project) pair only
 *    once the author has said so, so what a window may reach is decided from the window rather than
 *    from anything it sends - see `teamWindowReach.ts`. The handlers ask {@link reachOf} before
 *    they call in here, and the fan-out asks it again before delivering, so a project that stops
 *    using the sign-in stops hearing from the server too.
 *
 * Nothing here decides what an event means. A payload is carried to the renderer as it
 * arrived, because the shapes belong to the protocol and the screens that read them.
 */
import type { AppWindow } from "../window/appWindow";
import type { BaseApp } from "../../baseApp";
import { IPCEventType } from "@shared/types/ipcEvents";
import type { VcsServerSession } from "@shared/types/vcs";
import type {
    TeamAttachment,
    TeamBuild,
    TeamCallOutcome,
    TeamConnection,
    TeamStudioConfigOutcome,
    TeamStudioConfigRequest,
    TeamSubscribeOutcome,
} from "@shared/types/team";
import type { TeamTransferOutcome, TeamTransferRequest } from "@shared/types/teamTransfer";

import { windowProjectPath } from "../../utils/windowProject";
import { readSessionUses, sessionStanding, SESSION_USES_KEY } from "../vcs/serverSessionScope";
import { keptTokenIsFor } from "../vcs/tokenAddress";
import { recallServerToken } from "../vcs/serverTokens";
import { installationId, machineLabel, studioAgent } from "./clientInstance";
import { avatarDataUrl, fetchAvatar, fetchAvatarImage, isAvatarPath, isCommentPicturePath } from "./avatarRequest";
import { readCachedAvatar, storeCachedAvatar } from "./avatarCache";
import {
    pictureOfDataUrl,
    uploadAttachmentBytes,
    uploadBuildFile,
    type BuildUploadMeta,
    type OpenBuildFile,
    type UploadOutcome,
    type UploadTarget,
} from "./uploadRequest";
import { downloadStudioConfig, uploadStudioConfig } from "./studioConfigRequest";
import { TeamClient, type TeamClientOptions } from "./TeamClient";
import { TeamTransfers } from "./TeamTransfers";
import { teamAllows, teamReach, type TeamReach } from "./teamWindowReach";
import { electronWakeSources, watchWake, type WakeReason, type WakeSources } from "./wakeWatch";

/**
 * What this needs of a client, which is what a test stands in for.
 *
 * Named rather than reaching for the class, because the sessions themselves are covered
 * by their own suite: what is worth driving here is who is told what, and a stand-in that
 * records is a better way to see that than a real client with a real socket.
 */
export type TeamClientLike = Pick<
    TeamClient,
    "call" | "connect" | "connection" | "dispose" | "reconnectNow" | "subscribe" | "unsubscribe" | "useToken"
>;

/** The two things a test supplies and nothing in the product does. */
export interface TeamStandIns {
    /** The sealed token for one server. A test has no keyring and no business having one. */
    tokenFor?: (remoteOrigin: string) => string | null;
    newClient?: (options: TeamClientOptions) => TeamClientLike;
    /** Where wakes and network changes are heard from. Null for none at all. */
    wake?: (() => WakeSources) | null;
}

/**
 * How many separate things inside one window are holding one topic.
 *
 * **A count rather than a mark, because a window is not one asker.** Two independent parts of the
 * workspace routinely want the same topic - the Team provider draws a project's rooms from
 * `project:<id>/live` while a running live session watches the very same topic for the roster of
 * the room it is in - and either of them letting go used to drop the socket subscription for both.
 * What that cost was specific and silent: the session's watch stopped being delivered, so the host
 * never learnt who had joined, and a claim from a member its roster could not name was discarded
 * without a word (see `LiveHost.claim`). Intents went on working, because membership is not
 * consulted for those - which is what made it look like the claim message itself was being lost.
 */
type TopicHolders = Map<number, number>;

/** What one window has asked to be told about, keyed by the server it is on. */
interface Subscription {
    remoteOrigin: string;
    topic: string;
}

function keyOf(subscription: Subscription): string {
    // A newline cannot occur in either half - an origin is a URL and a topic is matched
    // literally by the server - so this cannot be made to collide by naming a topic
    // cleverly.
    return `${subscription.remoteOrigin}\n${subscription.topic}`;
}

/** How many avatars {@link TeamManager.avatar} keeps. */
const AVATAR_CACHE_LIMIT = 128;

export class TeamManager {
    private readonly clients = new Map<string, TeamClientLike>();

    /**
     * For each server and topic, the windows that asked and how many askers each of them holds.
     * Keyed by `webContents` id. See {@link TopicHolders}.
     */
    private readonly wanted = new Map<string, TopicHolders>();

    private readonly app: BaseApp;
    /** Where the addresses come from: the sessions Studio already keeps per machine. */
    private readonly servers: () => VcsServerSession[];
    private readonly tokenFor: (remoteOrigin: string) => string | null;
    private readonly newClient: (options: TeamClientOptions) => TeamClientLike;
    /**
     * Files on the move.
     *
     * One for the whole application rather than one per window, for the same reason the clients
     * are: a transfer belongs to a project on this disk, it outlives the window that started it,
     * and two windows on one project must not carry the same file twice.
     */
    private readonly files: TeamTransfers;

    /**
     * Avatars already read, as `data:` URLs, keyed by server and path.
     *
     * Kept for as long as Studio runs because an avatar's path is its content hash: a changed
     * picture is a new path, so nothing here can go stale. Bounded so a server with a great many
     * people cannot grow it without limit; the oldest entry goes first.
     */
    private readonly avatars = new Map<string, Promise<string | null>>();

    /** Where wakes are heard from, or null. Started with the first session, see {@link watchForWake}. */
    private readonly wakeSources: (() => WakeSources) | null;
    private stopWatching: (() => void) | null = null;

    constructor(app: BaseApp, servers: () => VcsServerSession[], stands: TeamStandIns = {}) {
        this.app = app;
        this.servers = servers;
        // Every use of a token here sends it to the stored session's address, so it is read
        // against that address: one that names another is not handed out (see `keptTokenIsFor`).
        this.tokenFor = stands.tokenFor
            ?? ((remoteOrigin) => {
                const token = recallServerToken(app.getGlobalState(), remoteOrigin);
                const server = this.servers().find((each) => each.remoteOrigin === remoteOrigin);
                if (token === null || server === undefined) return token;
                return keptTokenIsFor(token, server.authUrl) ? token : null;
            });
        this.newClient = stands.newClient ?? ((options) => new TeamClient(options));
        this.wakeSources = stands.wake === undefined ? electronWakeSources : stands.wake;
        this.files = new TeamTransfers({
            authUrlFor: (remoteOrigin) =>
                this.servers().find((each) => each.remoteOrigin === remoteOrigin)?.authUrl ?? null,
            tokenFor: (remoteOrigin) => this.tokenFor(remoteOrigin),
            installation: () => installationId(this.app.getGlobalState()),
            userDataDir: () => this.app.getUserDataDir(),
            log: (line) => this.app.logger.info(line),
            slow: () => this.app.hasExperimentalCondition("slow-live-transfer"),
        });
        this.app.windowManager.events.on("window-closed", (window) => {
            this.forgetWindow(window);
        });
    }

    /**
     * Move a file, or say how far one has got.
     *
     * Separate from {@link call} because it is separate in kind: a call is a named method with JSON
     * on either side, and this is a stream that runs for minutes. See `@shared/types/teamTransfer`.
     */
    transfer(request: TeamTransferRequest, projectPath?: string): Promise<TeamTransferOutcome> {
        return this.files.handle(request, projectPath);
    }

    /* ------------------------------------------------------------ what a screen sees */

    /** Where one server stands, without opening anything. */
    connection(remoteOrigin: string): TeamConnection {
        const client = this.clients.get(remoteOrigin);
        if (client !== undefined) return client.connection();
        return { remoteOrigin, state: "idle", capabilities: [], since: Date.now() };
    }

    /** Where every server Studio knows about stands. */
    connections(): TeamConnection[] {
        return this.servers().map((server) => this.connection(server.remoteOrigin));
    }

    /**
     * Open a session with one server, if there is one to open.
     *
     * Answers with where it stands rather than waiting for it to be ready: a screen draws
     * "connecting" and is told again when that changes, which is what the pushed status
     * is for.
     */
    open(remoteOrigin: string): TeamConnection {
        const client = this.clientFor(remoteOrigin);
        if (client === null) {
            // **Not `idle`.** Something asked and there will be no session: Studio has no
            // record of that server, or cannot read the token it sealed. Neither reaches
            // a socket, so there is no transport sentence and no amount of waiting that
            // helps - and a screen left on "connecting" would wait for ever. The reason
            // is carried as a problem rather than as prose because the two have different
            // remedies and a screen has to say which.
            const problem = this.whyNot(remoteOrigin);
            return {
                remoteOrigin,
                state: "offline",
                capabilities: [],
                problem,
                detail: problem.kind === "no-token"
                    ? "this installation cannot read its token for that server"
                    : "Studio has no record of that server",
                since: Date.now(),
            };
        }
        client.connect();
        return client.connection();
    }

    /* ------------------------------------------------------------------- talking */

    async call(remoteOrigin: string, method: string, params?: unknown): Promise<TeamCallOutcome> {
        const client = this.clientFor(remoteOrigin);
        if (client === null) return { ok: false, problem: this.whyNot(remoteOrigin) };
        return await client.call(method, params);
    }

    /**
     * Take back something said on a server, over a session that is already open.
     *
     * For the calls `teamWindowReach.ts` lets a workspace make after its project stopped using the
     * sign-in: withdrawing its presence and leaving a room. **Never opens a session to do it.** A
     * server with no session open has heard nothing from this installation that could be taken back,
     * so the answer is the empty acknowledgement those calls are answered with anyway - and opening
     * one would be presenting the account's token for a project the author just said must not.
     */
    async letGo(remoteOrigin: string, method: string, params?: unknown): Promise<TeamCallOutcome> {
        const client = this.clients.get(remoteOrigin);
        if (client === undefined) return { ok: true, value: {} };
        return await client.call(method, params);
    }

    /**
     * One account's avatar or one picture beside a comment, as a `data:` URL, or null.
     *
     * Read with the session's token because a server serves both only to a signed-in caller.
     * An avatar is also kept on disk (see `avatarCache.ts`), so a face that was read once stays
     * drawable while the server is away or the token has gone: a failed network read falls back to
     * what was kept. A failed read is not remembered in memory, so a server that was briefly away
     * is asked again next time.
     */
    avatar(remoteOrigin: string, path: string): Promise<string | null> {
        const comment = isCommentPicturePath(path);
        if (!comment && !isAvatarPath(path)) return Promise.resolve(null);
        const server = this.servers().find((each) => each.remoteOrigin === remoteOrigin);
        const token = server === undefined ? null : this.tokenFor(remoteOrigin);

        // A comment's picture is far larger than a face and is asked for once per window, which keeps
        // what it reads; only avatars are kept here.
        if (comment) {
            if (server === undefined || token === null) return Promise.resolve(null);
            return fetchAvatar({ authUrl: server.authUrl, token, userDataDir: this.app.getUserDataDir(), path }).catch(() => null);
        }

        const key = `${remoteOrigin}\n${path}`;
        const held = this.avatars.get(key);
        if (held !== undefined) return held;
        const reading = this.readAvatar(remoteOrigin, path, server, token).then((dataUrl) => {
            if (dataUrl === null) this.avatars.delete(key);
            return dataUrl;
        });
        this.avatars.set(key, reading);
        while (this.avatars.size > AVATAR_CACHE_LIMIT) {
            const oldest = this.avatars.keys().next().value;
            if (oldest === undefined) break;
            this.avatars.delete(oldest);
        }
        return reading;
    }

    /**
     * One avatar: fetched from its server where the session can be used, and read back from the
     * cache on disk when it cannot or the answer is not a picture.
     */
    private async readAvatar(
        remoteOrigin: string,
        path: string,
        server: VcsServerSession | undefined,
        token: string | null,
    ): Promise<string | null> {
        const userDataDir = this.app.getUserDataDir();
        if (server !== undefined && token !== null) {
            const image = await fetchAvatarImage({ authUrl: server.authUrl, token, userDataDir, path }).catch(() => null);
            if (image !== null) {
                await storeCachedAvatar(userDataDir, remoteOrigin, path, image).catch(() => undefined);
                return avatarDataUrl(image.bytes, image.type);
            }
        }
        return readCachedAvatar(userDataDir, remoteOrigin, path);
    }

    /**
     * Back the author's Studio settings up to a server, or read them back.
     *
     * The document is carried, not read: the renderer composed it and will check what comes back.
     */
    async studioConfig(request: TeamStudioConfigRequest): Promise<TeamStudioConfigOutcome> {
        const upload = this.uploadTarget(request.remoteOrigin);
        if (upload === null) return { ok: false, reason: "signed-out" };
        const target = { ...upload, studioVersion: this.app.getAppInfo().version };
        return request.action === "upload"
            ? await uploadStudioConfig(target, request.content)
            : await downloadStudioConfig(target);
    }

    /** Where to put bytes for one server, with the session's token, or null when not signed in there. */
    private uploadTarget(remoteOrigin: string): UploadTarget | null {
        const server = this.servers().find((each) => each.remoteOrigin === remoteOrigin);
        const token = server === undefined ? null : this.tokenFor(remoteOrigin);
        if (server === undefined || token === null) return null;
        return { authUrl: server.authUrl, token, userDataDir: this.app.getUserDataDir() };
    }

    /**
     * Stream one file to a project's builds on a server.
     *
     * ⚠ The file is not checked here: the handler has already held it to the artifacts the
     * project's own last build recorded, and hands it over open so that what is read is what was
     * checked. The handler closes it.
     */
    async uploadBuild(
        remoteOrigin: string,
        projectId: string,
        file: OpenBuildFile,
        meta: BuildUploadMeta,
        onProgress?: (sent: number, total: number) => void,
    ): Promise<UploadOutcome<TeamBuild>> {
        const target = this.uploadTarget(remoteOrigin);
        if (target === null) return { ok: false, status: 401, message: "not signed in to that server" };
        return await uploadBuildFile(target, projectId, file, meta, onProgress);
    }

    /** Put one picture, given as a `data:` URL, beside a project's comments on a server. */
    async uploadAttachment(
        remoteOrigin: string,
        projectId: string,
        dataUrl: string,
    ): Promise<UploadOutcome<{ attachment: TeamAttachment; url: string }>> {
        const target = this.uploadTarget(remoteOrigin);
        if (target === null) return { ok: false, status: 401, message: "not signed in to that server" };
        const bytes = pictureOfDataUrl(dataUrl);
        if (bytes === null) return { ok: false, status: 0, message: "that is not a PNG, JPEG or WebP picture small enough to keep" };
        return await uploadAttachmentBytes(target, projectId, bytes);
    }

    /* ------------------------------------------------------------------ who may ask */

    /**
     * Where one window stands with one server - see `teamWindowReach.ts` for what each answer
     * allows.
     *
     * Read afresh on every question rather than remembered per window, because the answer changes
     * under a window that stays open: the author says yes or no from the Team panel, or signs in as
     * somebody else, and the next request has to see that.
     */
    reachOf(window: AppWindow, remoteOrigin: string | null): TeamReach {
        return teamReach({
            windowType: window.getWindowType(),
            projectPath: windowProjectPath(window),
            remoteOrigin,
            usesSignIn: (projectPath, origin) => this.projectUsesSignIn(projectPath, origin),
        });
    }

    /**
     * Whether the author said this project uses the sign-in held for this server, for the account
     * signed in there now. The same reading `VcsManager` makes before it presents a token.
     */
    private projectUsesSignIn(projectPath: string, remoteOrigin: string): boolean {
        return sessionStanding({
            sessions: this.servers(),
            uses: readSessionUses(this.app.getGlobalState().get(SESSION_USES_KEY)),
            remoteOrigin,
            projectPath,
        }).kind === "granted";
    }

    /** Whether a window is one this server's news may go to - whatever it was once allowed. */
    private mayHear(window: AppWindow, remoteOrigin: string, op: "subscribe" | "open"): boolean {
        try {
            return teamAllows(this.reachOf(window, remoteOrigin), { op });
        } catch (error) {
            this.app.logger.debug(`[Team] Could not tell where a window stands: ${String(error)}`);
            return false;
        }
    }

    async subscribe(
        window: AppWindow,
        remoteOrigin: string,
        topic: string,
    ): Promise<TeamSubscribeOutcome> {
        const client = this.clientFor(remoteOrigin);
        if (client === null) return { ok: false, problem: this.whyNot(remoteOrigin) };

        const key = keyOf({ remoteOrigin, topic });
        const holders: TopicHolders = this.wanted.get(key) ?? new Map<number, number>();
        const windowId = window.getWebContents().id;
        holders.set(windowId, (holders.get(windowId) ?? 0) + 1);
        this.wanted.set(key, holders);

        const outcome = await client.subscribe(topic);
        if (!outcome.ok) {
            // The record goes back the way it was: a topic nobody is subscribed to must
            // not be re-asked for on the next reconnect.
            this.drop(key, window.getWebContents().id);
        }
        return outcome;
    }

    async unsubscribe(window: AppWindow, remoteOrigin: string, topic: string): Promise<void> {
        this.drop(keyOf({ remoteOrigin, topic }), window.getWebContents().id);
        const client = this.clients.get(remoteOrigin);
        if (client === undefined) return;
        if (this.wanted.has(keyOf({ remoteOrigin, topic }))) return;
        await client.unsubscribe(topic);
    }

    /**
     * A server's token was replaced, because its sign-in was renewed or made again.
     *
     * The session already open with that server is handed the new one; see
     * {@link TeamClient.useToken} for what it does with it. A server with no session yet needs
     * nothing, because the session it eventually opens reads the token then.
     */
    tokenChanged(remoteOrigin: string): void {
        const client = this.clients.get(remoteOrigin);
        if (client === undefined) return;
        const token = this.tokenFor(remoteOrigin);
        if (token !== null) client.useToken(token);
    }

    /**
     * Let a server go, because Studio was told to forget it.
     *
     * Called from wherever a server is removed. The session closes rather than being left
     * to fail on its next call, and every window's interest in it goes with it.
     */
    forget(remoteOrigin: string): void {
        this.clients.get(remoteOrigin)?.dispose();
        this.clients.delete(remoteOrigin);
        for (const key of [...this.wanted.keys()]) {
            if (key.startsWith(`${remoteOrigin}\n`)) this.wanted.delete(key);
        }
    }

    /** Close everything, because Studio is quitting. */
    dispose(): void {
        this.stopWatching?.();
        this.stopWatching = null;
        for (const client of this.clients.values()) client.dispose();
        this.clients.clear();
        this.wanted.clear();
        // The transfers stop, and their journal stays: what was interrupted is picked up when a
        // window next opens the project it belongs to.
        this.files.dispose();
    }

    /* ----------------------------------------------------------------- internals */

    /**
     * The client for one server, or null because there cannot be one.
     *
     * Null covers two different things and {@link whyNot} tells them apart: Studio has no
     * record of that server at all, or it has one and cannot read the token. Both are
     * answers a screen shows differently, and neither is a failure to report as an error.
     */
    private clientFor(remoteOrigin: string): TeamClientLike | null {
        const existing = this.clients.get(remoteOrigin);
        if (existing !== undefined) return existing;

        const server = this.servers().find((each) => each.remoteOrigin === remoteOrigin);
        if (server === undefined) return null;
        const token = this.tokenFor(remoteOrigin);
        if (token === null) return null;

        const state = this.app.getGlobalState();
        const client = this.newClient({
            remoteOrigin,
            authUrl: server.authUrl,
            token,
            // Read here rather than held on this manager, so that a label somebody
            // changed in Settings reaches the next server they connect to rather than the
            // next time Studio starts. The id is minted on the first read and kept.
            identity: {
                installation: installationId(state),
                label: machineLabel(state),
                agent: studioAgent(this.app.getAppInfo().version),
            },
            userDataDir: this.app.getUserDataDir(),
            log: (line) => this.app.logger.info(line),
            onEvent: (event) => this.deliver(remoteOrigin, event),
            onStatus: (connection) => this.announce(connection),
        });
        this.clients.set(remoteOrigin, client);
        this.watchForWake();
        return client;
    }

    /**
     * Start listening for the machine waking or changing network, once there is a session for it
     * to matter to.
     *
     * Not in the constructor: that runs before Electron is ready, and the power monitor cannot be
     * used until it is. A client is only ever made for a window that asked, so by then it is.
     */
    private watchForWake(): void {
        if (this.stopWatching !== null || this.wakeSources === null) return;
        try {
            this.stopWatching = watchWake(this.wakeSources(), (reason) => this.reconnectAll(reason));
        } catch (error) {
            this.app.logger.debug(`[Team] Could not listen for wake or network changes: ${String(error)}`);
        }
    }

    /** Every session starts over now, because the machine woke up or its network changed. */
    reconnectAll(reason: WakeReason): void {
        if (this.clients.size === 0) return;
        this.app.logger.info(`[Team] Reconnecting ${this.clients.size} session(s): ${reason}`);
        const said = reason === "resume" || reason === "unlock" || reason === "slept"
            ? "the machine woke up"
            : "the network changed";
        for (const client of this.clients.values()) {
            try {
                client.reconnectNow(said);
            } catch (error) {
                this.app.logger.debug(`[Team] Could not reconnect a session: ${String(error)}`);
            }
        }
    }

    private whyNot(remoteOrigin: string): Extract<TeamCallOutcome, { ok: false }>["problem"] {
        const known = this.servers().some((each) => each.remoteOrigin === remoteOrigin);
        return known ? { kind: "no-token" } : { kind: "no-server" };
    }

    /**
     * One asker inside one window has let a topic go.
     *
     * ⚠ **One asker, not the window.** The window stays a holder while anything else in it is
     * still holding the same topic - see {@link TopicHolders}. Only {@link forgetWindow} takes a
     * window out whatever it was holding, because then there is nothing left in it to ask.
     */
    private drop(key: string, windowId: number): void {
        const holders = this.wanted.get(key);
        if (holders === undefined) return;
        const held = holders.get(windowId);
        if (held === undefined) return;
        if (held > 1) {
            holders.set(windowId, held - 1);
            return;
        }
        holders.delete(windowId);
        if (holders.size === 0) this.wanted.delete(key);
    }

    /**
     * A window has gone, so what it asked for goes too.
     *
     * Without this a closed window's topics would be re-subscribed on every reconnect for
     * as long as Studio runs, and its events would be sent to a `webContents` that is not
     * there. Neither is expensive; both are the kind of thing that is never noticed and
     * never stops.
     *
     * ⚠ **Whatever it was holding, in one go** - unlike {@link drop}, which lets one asker go and
     * leaves the rest. A window that has closed has nothing left in it to ask, so a count would be
     * a count of things that no longer exist.
     */
    private forgetWindow(window: AppWindow): void {
        let windowId: number;
        try {
            windowId = window.getWebContents().id;
        } catch {
            // A window destroyed before this ran has no webContents to name. There is
            // nothing to key on, and the delivery path drops what it cannot send to.
            return;
        }
        for (const [key, holders] of [...this.wanted]) {
            if (!holders.delete(windowId) || holders.size > 0) continue;
            this.wanted.delete(key);
            const separator = key.indexOf("\n");
            const remoteOrigin = key.slice(0, separator);
            void this.clients.get(remoteOrigin)?.unsubscribe(key.slice(separator + 1));
        }
    }

    private deliver(
        remoteOrigin: string,
        event: { topic: string; seq: number; payload: unknown },
    ): void {
        const holders = this.wanted.get(keyOf({ remoteOrigin, topic: event.topic }));
        if (holders === undefined) return;
        for (const window of this.app.windowManager.getWindows()) {
            if (window.isClosed() || window.isDestroyed()) continue;
            if (!holders.has(window.getWebContents().id)) continue;
            // Asked again rather than trusted from when it subscribed: a project whose author has
            // since said it does not use this sign-in hears nothing more on it, whether or not its
            // window got round to letting the topic go.
            if (!this.mayHear(window, remoteOrigin, "subscribe")) continue;
            try {
                window.sendIpcEvent(IPCEventType.teamEvent, { remoteOrigin, ...event });
            } catch (error) {
                this.app.logger.debug(`[Team] Could not deliver an event: ${String(error)}`);
            }
        }
    }

    /**
     * Say where a server stands, to every window that may open it.
     *
     * Not only to the windows holding a topic on it: the state of a connection is drawn
     * beside a server wherever one is listed, and a window that is showing the list has
     * not subscribed to anything. But not to a window that could not have opened it either -
     * the state names the account and what it is called there, which is the account's to show.
     */
    private announce(connection: TeamConnection): void {
        for (const window of this.app.windowManager.getWindows()) {
            if (window.isClosed() || window.isDestroyed()) continue;
            if (!this.mayHear(window, connection.remoteOrigin, "open")) continue;
            try {
                window.sendIpcEvent(IPCEventType.teamConnectionChanged, { connection });
            } catch (error) {
                this.app.logger.debug(`[Team] Could not announce a connection: ${String(error)}`);
            }
        }
    }
}
