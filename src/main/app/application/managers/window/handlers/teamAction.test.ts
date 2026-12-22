import { EventEmitter } from "events";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IPCEventType } from "@shared/types/ipcEvents";
import { TeamMethod, type TeamConnection } from "@shared/types/team";
import type { VcsServerSession } from "@shared/types/vcs";
import {
    WINDOW_SERVER_OFF_LIMITS_CODE,
    WINDOW_SIGN_IN_UNUSED_CODE,
    WindowAppType,
} from "@shared/types/window";

import type { TeamClientOptions } from "../../team/TeamClient";
import { TeamManager, type TeamClientLike } from "../../team/TeamManager";
import { readSessionUses, SESSION_USES_KEY, withSessionUse } from "../../vcs/serverSessionScope";
import {
    fileIsOwnScratch,
    TeamCallHandler,
    TeamConnectionsHandler,
    TeamOpenHandler,
    TeamSubscribeHandler,
    TeamTransferHandler,
    TeamUnsubscribeHandler,
    TeamUploadBuildHandler,
    lastBuildArtifactFile,
} from "./teamAction";

/**
 * Which window may speak to a Team server as this installation's account.
 *
 * The rule is the author's: a sign-in serves a (server, project) pair only once they have said so for
 * that project. The version-control channels have honoured it since the answers were first kept; the
 * Team channels are a pipe that carries any method to any server, and until these handlers asked who
 * the window was, any window could call through it as the account.
 *
 * Driven through the handlers against a real `TeamManager` and a real record of answers, because the
 * record is the thing a regression would get wrong - a yes read for the wrong project, for the wrong
 * server, or for an account that is no longer the one signed in. Only the socket is a stand-in: it
 * records what reached it, which is the whole of what "the call went out as the account" means here.
 */

const SERVER = "lore://team.example.lan:41337";
const ELSEWHERE = "lore://elsewhere.example.lan:41337";
const WIN = process.platform === "win32";
const MINE = WIN ? "D:\\games\\mine" : "/games/mine";
const THEIRS = WIN ? "D:\\games\\theirs" : "/games/theirs";

function account(remoteOrigin: string, userId: string): VcsServerSession {
    return {
        authUrl: `https://${userId}.example.lan:54080`,
        remoteOrigin,
        account: {
            userId,
            displayName: userId,
            username: userId,
            email: "",
            identity: userId,
            expiresAt: 0,
        },
        signedInAt: 1,
    };
}

/** A socket that records rather than connecting. */
class FakeClient implements TeamClientLike {
    readonly calls: string[] = [];
    readonly subscribed: string[] = [];
    connected = 0;

    constructor(readonly options: TeamClientOptions) {}

    connect(): void {
        this.connected += 1;
    }

    connection(): TeamConnection {
        return { remoteOrigin: this.options.remoteOrigin, state: "ready", capabilities: ["session"], since: 1 };
    }

    async call(method: string): Promise<{ ok: true; value: unknown }> {
        this.calls.push(method);
        return { ok: true, value: { answeredBy: this.options.remoteOrigin } };
    }

    async subscribe(topic: string): Promise<{ ok: true; seq: number }> {
        this.subscribed.push(topic);
        return { ok: true, seq: 0 };
    }

    async unsubscribe(): Promise<void> {}

    reconnectNow(): void {}
    useToken(): void {}

    dispose(): void {}

    push(topic: string): void {
        this.options.onEvent({ topic, seq: 1, payload: {} });
    }
}

/** One window, in the amount of it the handlers and the manager touch. */
interface FakeWindow {
    app: { getTeamManager: () => TeamManager };
    delivered: IPCEventType[];
    getWindowType(): WindowAppType;
    getProps(): { projectPath?: string };
    getWebContents(): { id: number };
    isClosed(): boolean;
    isDestroyed(): boolean;
    sendIpcEvent(event: IPCEventType): void;
}

interface Harness {
    team: TeamManager;
    clients: FakeClient[];
    state: Map<string, unknown>;
    window(type: WindowAppType, projectPath?: string): FakeWindow;
    /** What the author said, as `VcsManager` records it. */
    answer(projectPath: string, remoteOrigin: string, userId: string | null): void;
}

function harness(sessions: VcsServerSession[] = [account(SERVER, "u-ada"), account(ELSEWHERE, "u-bea")]): Harness {
    const windows: FakeWindow[] = [];
    const clients: FakeClient[] = [];
    const state = new Map<string, unknown>();
    const app = {
        windowManager: { events: new EventEmitter(), getWindows: () => windows },
        logger: { info: () => undefined, debug: () => undefined, warn: () => undefined },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => state.set(key, value),
        }),
        getAppInfo: () => ({ version: "0.0.0-test" }),
        getUserDataDir: () => "/tmp/userdata",
    };
    const team = new TeamManager(app as never, () => sessions, {
        tokenFor: () => "a-token",
        newClient: (options) => {
            const client = new FakeClient(options);
            clients.push(client);
            return client;
        },
    });
    let next = 1;
    return {
        team,
        clients,
        state,
        window(type, projectPath) {
            const id = next++;
            const made: FakeWindow = {
                app: { getTeamManager: () => team },
                delivered: [],
                getWindowType: () => type,
                getProps: () => (projectPath === undefined ? {} : { projectPath }),
                getWebContents: () => ({ id }),
                isClosed: () => false,
                isDestroyed: () => false,
                sendIpcEvent(event) {
                    made.delivered.push(event);
                },
            };
            windows.push(made);
            return made;
        },
        answer(projectPath, remoteOrigin, userId) {
            // Written the way `VcsManager` writes an answer, so the key is the one it would read.
            state.set(SESSION_USES_KEY, withSessionUse(readSessionUses(state.get(SESSION_USES_KEY)), {
                remoteOrigin,
                projectPath,
                userId,
                at: 1,
            }));
        },
    };
}

/** What the four project-bound channels answer a window, one request each. */
async function askAll(window: FakeWindow, remoteOrigin = SERVER) {
    const asWindow = window as never;
    return {
        open: await new TeamOpenHandler().handle(asWindow, { remoteOrigin }),
        call: await new TeamCallHandler().handle(asWindow, { remoteOrigin, method: TeamMethod.projectsList }),
        subscribe: await new TeamSubscribeHandler().handle(asWindow, { remoteOrigin, topic: "projects" }),
        transfer: await new TeamTransferHandler().handle(asWindow, {
            action: "resume",
            remoteOrigin,
            project: "p1",
        }),
    };
}

function expectRefusedAll(answers: Awaited<ReturnType<typeof askAll>>, code: string): void {
    for (const [channel, answer] of Object.entries(answers)) {
        expect(answer, channel).toMatchObject({ success: false, code });
    }
}

/**
 * A workspace at a server its project does not use: it may open the session, which only reads who
 * the account is (the title bar's face - see `TEAM_WHO_I_AM`), and every channel that acts on a
 * project is refused.
 */
function expectReadsOnlyWhoIAm(answers: Awaited<ReturnType<typeof askAll>>, code: string): void {
    const { open, ...acting } = answers;
    expect(open, "open").toMatchObject({ success: true });
    expectRefusedAll(acting as Awaited<ReturnType<typeof askAll>>, code);
}

/** No client asked the server anything or subscribed to anything. */
function expectNothingSent(clients: readonly { calls: string[]; subscribed: string[] }[]): void {
    for (const client of clients) {
        expect(client.calls).toEqual([]);
        expect(client.subscribed).toEqual([]);
    }
}

describe("a workspace", () => {
    function transferStandIn(team: TeamManager) {
        // The bytes have a suite of their own; what is pinned here is whether a request got that far.
        const transfer = vi.fn(async () => ({ ok: true as const, kind: "accepted" as const }));
        team.transfer = transfer;
        return transfer;
    }

    it("reaches a server for its own project once the author said that project uses the sign-in there", async () => {
        const { team, clients, window, answer } = harness();
        const transfer = transferStandIn(team);
        answer(MINE, SERVER, "u-ada");

        const answers = await askAll(window(WindowAppType.Workspace, MINE));

        for (const [channel, answered] of Object.entries(answers)) {
            expect(answered, channel).toMatchObject({ success: true });
        }
        expect(clients[0]?.calls).toEqual([TeamMethod.projectsList]);
        expect(clients[0]?.subscribed).toEqual(["projects"]);
        expect(transfer).toHaveBeenCalledTimes(1);
    });

    it("acts on nothing for a project the author was never asked about, and nothing is sent", async () => {
        const { team, clients, window } = harness();
        const transfer = transferStandIn(team);

        expectReadsOnlyWhoIAm(await askAll(window(WindowAppType.Workspace, MINE)), WINDOW_SIGN_IN_UNUSED_CODE);
        expectNothingSent(clients);
        expect(transfer).not.toHaveBeenCalled();
    });

    it("acts on nothing for a project the author said does not use it", async () => {
        const { team, clients, window, answer } = harness();
        transferStandIn(team);
        answer(MINE, SERVER, null);

        expectReadsOnlyWhoIAm(await askAll(window(WindowAppType.Workspace, MINE)), WINDOW_SIGN_IN_UNUSED_CODE);
        expectNothingSent(clients);
    });

    /** The hole itself: another project's yes was the whole of what any window needed. */
    it("acts on nothing on the strength of another project's yes", async () => {
        const { team, clients, window, answer } = harness();
        transferStandIn(team);
        answer(THEIRS, SERVER, "u-ada");

        expectReadsOnlyWhoIAm(await askAll(window(WindowAppType.Workspace, MINE)), WINDOW_SIGN_IN_UNUSED_CODE);
        expectNothingSent(clients);
    });

    it("acts on nothing at a server its project said nothing about, though it uses the sign-in at another", async () => {
        const { team, clients, window, answer } = harness();
        transferStandIn(team);
        answer(MINE, SERVER, "u-ada");

        expectReadsOnlyWhoIAm(await askAll(window(WindowAppType.Workspace, MINE), ELSEWHERE), WINDOW_SIGN_IN_UNUSED_CODE);
        expectNothingSent(clients);
    });

    it("acts on nothing where the yes was given to an account that is no longer the one signed in", async () => {
        const { team, clients, window, answer } = harness([account(SERVER, "u-ben")]);
        transferStandIn(team);
        answer(MINE, SERVER, "u-ada");

        expectReadsOnlyWhoIAm(await askAll(window(WindowAppType.Workspace, MINE)), WINDOW_SIGN_IN_UNUSED_CODE);
        expectNothingSent(clients);
    });

    it("is not given the list of every server, even for a project that uses a sign-in", async () => {
        const { window, answer } = harness();
        answer(MINE, SERVER, "u-ada");

        const answered = await new TeamConnectionsHandler().handle(window(WindowAppType.Workspace, MINE) as never);
        expect(answered).toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
    });

    /**
     * The moment an author says no is the moment the Team panel tidies up: it withdraws this
     * window's presence and lets its topics go. Refusing those would leave this machine listed on a
     * project the author just took off the server, and the socket replays an announcement on every
     * reconnect until something withdraws it.
     */
    describe("whose project has stopped using the sign-in", () => {
        it("still takes its presence back, over the session that is already open", async () => {
            const { clients, window, answer, state } = harness();
            answer(MINE, SERVER, "u-ada");
            const workspace = window(WindowAppType.Workspace, MINE);
            await new TeamCallHandler().handle(workspace as never, {
                remoteOrigin: SERVER,
                method: TeamMethod.clientsAnnounce,
                params: { project: "p1" },
            });
            // The author says no from the Team panel.
            answer(MINE, SERVER, null);

            const withdrawn = await new TeamCallHandler().handle(workspace as never, {
                remoteOrigin: SERVER,
                method: TeamMethod.clientsWithdraw,
                params: { project: "p1" },
            });

            expect(withdrawn).toMatchObject({ success: true });
            expect(clients[0]?.calls).toEqual([TeamMethod.clientsAnnounce, TeamMethod.clientsWithdraw]);
        });

        it("never opens a session to let go of something it never said", async () => {
            const { clients, window } = harness();

            const withdrawn = await new TeamCallHandler().handle(window(WindowAppType.Workspace, MINE) as never, {
                remoteOrigin: SERVER,
                method: TeamMethod.clientsWithdraw,
                params: { project: "p1" },
            });

            expect(withdrawn).toMatchObject({ success: true, data: { ok: true } });
            expect(clients).toEqual([]);
        });

        it("stops hearing about topics it held while it used the sign-in", async () => {
            const { clients, window, answer, state } = harness();
            answer(MINE, SERVER, "u-ada");
            const workspace = window(WindowAppType.Workspace, MINE);
            await new TeamSubscribeHandler().handle(workspace as never, { remoteOrigin: SERVER, topic: "projects" });
            clients[0]?.push("projects");
            expect(workspace.delivered.filter(event => event === IPCEventType.teamEvent)).toHaveLength(1);

            answer(MINE, SERVER, null);
            clients[0]?.push("projects");

            expect(workspace.delivered.filter(event => event === IPCEventType.teamEvent)).toHaveLength(1);
        });

        it("lets its topics go, which only ever takes its own interest away", async () => {
            const { window } = harness();

            const answered = await new TeamUnsubscribeHandler().handle(
                window(WindowAppType.Workspace, MINE) as never,
                { remoteOrigin: SERVER, topic: "projects" },
            );

            expect(answered).toMatchObject({ success: true });
        });
    });
});

describe("the file a transfer names", () => {
    const ID = "6b0f5f0e-5f6e-4d3a-9b1c-0a5f3f1c2d4e";
    const inside = (project: string, ...parts: string[]) => [project, ...parts].join(path.sep);

    async function transfers(project: string, request: { action: "offer" | "collect"; file: string; transferId?: string }) {
        const { team, window, answer } = harness();
        const reached = vi.fn(async () => ({ ok: true as const, kind: "accepted" as const }));
        team.transfer = reached;
        answer(project, SERVER, "u-ada");
        const common = { remoteOrigin: SERVER, project: "p1", transferId: request.transferId ?? ID, label: "a file" };
        await new TeamTransferHandler().handle(window(WindowAppType.Workspace, project) as never, request.action === "offer"
            ? { action: "offer", ...common, source: request.file }
            : { action: "collect", ...common, destination: request.file, size: 1, digest: "d" });
        return reached.mock.calls.length > 0;
    }

    it("may be the window's own copy on its way to the server, or the one coming down", async () => {
        expect(await transfers(MINE, { action: "offer", file: inside(MINE, ".nlstudio", "team", "outbox", ID) })).toBe(true);
        expect(await transfers(MINE, { action: "collect", file: inside(MINE, ".nlstudio", "team", "inbox", ID) })).toBe(true);
        // As the renderer spells it: the project's folder, then forward slashes.
        expect(await transfers(MINE, { action: "offer", file: `${MINE}/.nlstudio/team/outbox/${ID}` })).toBe(true);
        expect(await transfers(MINE, { action: "collect", file: `${MINE}/.nlstudio/team/inbox/${ID}` })).toBe(true);
    });

    it("may still be a file of the asset store", async () => {
        expect(await transfers(MINE, { action: "offer", file: inside(MINE, "assets", "content", "image", "ab", "a.png") })).toBe(true);
        expect(await transfers(MINE, { action: "collect", file: inside(MINE, "assets", "content", "image", "ab", "a.png") })).toBe(true);
    });

    const refused: Array<[string, "offer" | "collect", string, string?]> = [
        ["a climb out of the outbox", "offer", `${MINE}/.nlstudio/team/outbox/../../vcs/${ID}`],
        ["a climb out of the inbox", "collect", `${MINE}/.nlstudio/team/inbox/../../../scripts/${ID}`],
        ["a transfer id that climbs", "collect", `${MINE}/.nlstudio/team/inbox/../state`, "../state"],
        ["another folder of .nlstudio", "collect", `${MINE}/.nlstudio/${ID}`],
        ["another folder of .nlstudio/team", "collect", `${MINE}/.nlstudio/team/state/${ID}`],
        ["a file beside the outbox and the inbox", "offer", `${MINE}/.nlstudio/team/${ID}`],
        ["a folder whose name starts like the inbox", "collect", `${MINE}/.nlstudio/team/inbox2/${ID}`],
        ["a folder inside the inbox", "collect", `${MINE}/.nlstudio/team/inbox/deeper/${ID}`],
        ["the inbox itself", "collect", `${MINE}/.nlstudio/team/inbox`],
        ["a file of another name in the inbox", "collect", `${MINE}/.nlstudio/team/inbox/session.lock`],
        ["a name with an extension", "collect", `${MINE}/.nlstudio/team/inbox/run.exe`, "run.exe"],
        ["a transfer id that names a device", "collect", `${MINE}/.nlstudio/team/inbox/NUL`, "NUL"],
        ["a transfer id that is not one Studio makes", "collect", `${MINE}/.nlstudio/team/inbox/one`, "one"],
        ["the outbox for a file coming down", "collect", `${MINE}/.nlstudio/team/outbox/${ID}`],
        ["the inbox for a file going up", "offer", `${MINE}/.nlstudio/team/inbox/${ID}`],
        ["the repository's own folder", "collect", `${MINE}/.git/${ID}`],
        ["a hook of the repository", "collect", `${MINE}/.git/hooks/${ID}`],
        ["a file elsewhere in the project", "offer", `${MINE}/${ID}`],
        ["another project's inbox", "collect", `${THEIRS}/.nlstudio/team/inbox/${ID}`],
        ["a file elsewhere on the disk", "offer", WIN ? `C:\\Windows\\${ID}` : `/etc/${ID}`],
        ["a path that names no project", "collect", `.nlstudio/team/inbox/${ID}`],
        ["another letter case of the folder", "collect", `${MINE}/.NLStudio/Team/Inbox/${ID}`],
        ["another letter case of the repository's folder", "collect", `${MINE}/.GIT/${ID}`],
        ["another letter case of the name", "collect", `${MINE}/.nlstudio/team/inbox/${ID.toUpperCase()}`],
    ];
    it.each(refused)("is never %s", async (_what, action, file, transferId) => {
        expect(await transfers(MINE, { action, file, ...(transferId === undefined ? {} : { transferId }) })).toBe(false);
    });

    it("is not one a link on disk takes somewhere else", async () => {
        const made = await fs.mkdtemp(path.join(os.tmpdir(), "nl-team-transfer-"));
        try {
            const project = path.join(made, "mine");
            const outside = path.join(made, "outside");
            await fs.mkdir(path.join(project, ".nlstudio", "team", "outbox"), { recursive: true });
            await fs.mkdir(outside, { recursive: true });
            await fs.symlink(outside, path.join(project, ".nlstudio", "team", "inbox"), "junction");

            expect(await transfers(project, { action: "offer", file: path.join(project, ".nlstudio", "team", "outbox", ID) })).toBe(true);
            expect(await transfers(project, { action: "collect", file: path.join(project, ".nlstudio", "team", "inbox", ID) })).toBe(false);
        } finally {
            await fs.rm(made, { recursive: true, force: true });
        }
    });

    it("is not an asset whose half-written name is a link elsewhere, when it is coming down", async () => {
        const made = await fs.mkdtemp(path.join(os.tmpdir(), "nl-team-transfer-"));
        try {
            const project = path.join(made, "mine");
            const shard = path.join(project, "assets", "content", "image", "ab");
            await fs.mkdir(shard, { recursive: true });
            await fs.mkdir(path.join(made, "outside"));
            const asset = path.join(shard, "a.png");
            expect(await transfers(project, { action: "collect", file: asset })).toBe(true);

            // Where the bytes of `a.png` are written until they are all there.
            await fs.symlink(path.join(made, "outside"), `${asset}.nlpart`, "junction");
            expect(await transfers(project, { action: "collect", file: asset })).toBe(false);
            // Going up, nothing is written under that name.
            expect(await transfers(project, { action: "offer", file: asset })).toBe(true);
        } finally {
            await fs.rm(made, { recursive: true, force: true });
        }
    });
});

it("does not collect a file whose half-written name is a link elsewhere", async () => {
    const made = await fs.mkdtemp(path.join(os.tmpdir(), "nl-team-transfer-"));
    try {
        const id = "6b0f5f0e-5f6e-4d3a-9b1c-0a5f3f1c2d4e";
        const inbox = path.join(made, "mine", ".nlstudio", "team", "inbox");
        await fs.mkdir(inbox, { recursive: true });
        await fs.mkdir(path.join(made, "outside"));
        const request = { action: "collect", remoteOrigin: SERVER, project: "p1", transferId: id, label: "a file", destination: path.join(inbox, id), size: 1, digest: "d" } as const;
        expect(await fileIsOwnScratch(path.join(made, "mine"), request)).toBe(true);
        await fs.symlink(path.join(made, "outside"), path.join(inbox, `${id}.nlpart`), "junction");
        expect(await fileIsOwnScratch(path.join(made, "mine"), request)).toBe(false);
    } finally {
        await fs.rm(made, { recursive: true, force: true });
    }
});

describe("the launcher", () => {
    it("speaks to a server as the account, since it is the account's own console for one", async () => {
        const { clients, window } = harness();
        const launcher = window(WindowAppType.Launcher);

        expect(await new TeamOpenHandler().handle(launcher as never, { remoteOrigin: SERVER }))
            .toMatchObject({ success: true });
        expect(await new TeamConnectionsHandler().handle(launcher as never)).toMatchObject({ success: true });
        expect(await new TeamCallHandler().handle(launcher as never, {
            remoteOrigin: SERVER,
            method: TeamMethod.threadsCreate,
            params: {},
        })).toMatchObject({ success: true });
        expect(await new TeamSubscribeHandler().handle(launcher as never, { remoteOrigin: SERVER, topic: "projects" }))
            .toMatchObject({ success: true });
        expect(clients[0]?.calls).toEqual([TeamMethod.threadsCreate]);
    });

    it("moves no bytes: a transfer is a file of a project, and it has no project", async () => {
        const { team, window } = harness();
        const transfer = vi.fn();
        team.transfer = transfer;

        const answered = await new TeamTransferHandler().handle(window(WindowAppType.Launcher) as never, {
            action: "resume",
            remoteOrigin: SERVER,
            project: "p1",
        });
        expect(answered).toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
        expect(transfer).not.toHaveBeenCalled();
    });

    it("is refused the administration methods, which Studio never calls", async () => {
        const { clients, window } = harness();

        const answered = await new TeamCallHandler().handle(window(WindowAppType.Launcher) as never, {
            remoteOrigin: SERVER,
            method: TeamMethod.adminTokensMint,
        });
        expect(answered).toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
        expect(clients).toEqual([]);
    });
});

/**
 * The two windows that list a server's projects before any project here has answered: Settings once
 * a server is added, and the wizard's server picker, which runs before the project it clones exists.
 */
describe("Settings and the project wizard", () => {
    for (const type of [WindowAppType.Settings, WindowAppType.ProjectWizard]) {
        it(`${type} lists what a server holds, and does nothing else there`, async () => {
            const { clients, window } = harness();
            const asking = window(type);

            expect(await new TeamCallHandler().handle(asking as never, {
                remoteOrigin: SERVER,
                method: TeamMethod.projectsList,
            })).toMatchObject({ success: true });
            expect(await new TeamCallHandler().handle(asking as never, {
                remoteOrigin: SERVER,
                method: TeamMethod.projectsForget,
                params: { project: "p1" },
            })).toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
            expect(await new TeamSubscribeHandler().handle(asking as never, { remoteOrigin: SERVER, topic: "projects" }))
                .toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
            expect(await new TeamOpenHandler().handle(asking as never, { remoteOrigin: SERVER }))
                .toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });

            expect(clients[0]?.calls).toEqual([TeamMethod.projectsList]);
        });
    }
});

describe("a window that never speaks to servers", () => {
    it("is refused all of it - Dev Mode too, on a project that uses the sign-in", async () => {
        const { team, clients, window, answer } = harness();
        team.transfer = vi.fn();
        answer(MINE, SERVER, "u-ada");

        expectRefusedAll(await askAll(window(WindowAppType.DevMode, MINE)), WINDOW_SERVER_OFF_LIMITS_CODE);
        expectRefusedAll(await askAll(window(WindowAppType.ServerSessionPrompt)), WINDOW_SERVER_OFF_LIMITS_CODE);
        expect(await new TeamTransferHandler().handle(window(WindowAppType.DevMode, MINE) as never, { action: "status" }))
            .toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
        expect(clients).toEqual([]);
    });

    it("is not told where a server stands, which names the account signed in there", async () => {
        const { window, answer } = harness();
        answer(MINE, SERVER, "u-ada");
        const devMode = window(WindowAppType.DevMode, MINE);
        const unused = window(WindowAppType.Workspace, THEIRS);
        const launcher = window(WindowAppType.Launcher);
        const workspace = window(WindowAppType.Workspace, MINE);

        await new TeamOpenHandler().handle(launcher as never, { remoteOrigin: SERVER });
        // What the manager pushes when a session's state moves.
        const announced = IPCEventType.teamConnectionChanged;
        (launcher.app.getTeamManager() as unknown as { announce(connection: TeamConnection): void })
            .announce({ remoteOrigin: SERVER, state: "ready", capabilities: [], since: 2 });

        expect(launcher.delivered).toContain(announced);
        expect(workspace.delivered).toContain(announced);
        expect(devMode.delivered).not.toContain(announced);
        // A workspace whose project does not use the sign-in may still open the session to read
        // who the account is, so it is told where the session stands.
        expect(unused.delivered).toContain(announced);
    });
});

/**
 * Which file "upload this build" reads off the disk and sends.
 *
 * The window names a path, and the handler used to hold it to the artifacts listed in
 * `.nlstudio/build/last-run.json` - a file inside the project, which the project's own window may
 * write and a file arriving from a server can replace. So a script in the window, or a server and
 * one click, could list any file on the disk as an artifact and have it sent. The list now comes
 * from the main process's own record of the build it ran, and the file has to lie inside the folder
 * that build wrote into.
 */
describe("uploading a build", () => {
    let root = "";
    let outputDir = "";
    let artifact = "";
    let secret = "";

    beforeEach(async () => {
        // Resolved, because the answer is a resolved location and a temporary directory is often
        // reached through a link of its own.
        root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-upload-build-")));
        outputDir = path.join(root, "dist");
        artifact = path.join(outputDir, "game-setup.exe");
        secret = path.join(root, "home", "id_ed25519");
        await fs.mkdir(outputDir, { recursive: true });
        await fs.mkdir(path.dirname(secret), { recursive: true });
        await fs.writeFile(artifact, "installer", "utf-8");
        await fs.writeFile(secret, "private key", "utf-8");
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true });
    });

    describe("the file an artifact names", () => {
        it("is the artifact itself when the last build produced it inside its output folder", async () => {
            expect(await lastBuildArtifactFile({ outputDir, artifacts: [artifact] }, artifact)).toBe(artifact);
        });

        it("is nothing for a project with no build on record", async () => {
            expect(await lastBuildArtifactFile(null, artifact)).toBeNull();
            expect(await lastBuildArtifactFile({ outputDir: null, artifacts: [artifact] }, artifact)).toBeNull();
        });

        it("is nothing for a file the build did not list, though it sits in the output folder", async () => {
            const stray = path.join(outputDir, "notes.txt");
            await fs.writeFile(stray, "notes", "utf-8");

            expect(await lastBuildArtifactFile({ outputDir, artifacts: [artifact] }, stray)).toBeNull();
        });

        it("is nothing for a listed file that lies outside the output folder", async () => {
            expect(await lastBuildArtifactFile({ outputDir, artifacts: [artifact, secret] }, secret)).toBeNull();
            const climbing = path.join(outputDir, "..", "home", "id_ed25519");
            expect(await lastBuildArtifactFile({ outputDir, artifacts: [climbing] }, climbing)).toBeNull();
        });

        it("is nothing for a listed path that a link takes outside the output folder", async () => {
            // A junction on Windows, where linking a directory needs no privilege; a symbolic link
            // elsewhere. Either way the path spells the output folder and the bytes are not in it.
            const linked = path.join(outputDir, "dlc");
            await fs.symlink(path.dirname(secret), linked, "junction");
            const through = path.join(linked, "id_ed25519");

            expect(await lastBuildArtifactFile({ outputDir, artifacts: [through] }, through)).toBeNull();
        });

        it("is nothing for a folder, or for a file that has gone", async () => {
            const unpacked = path.join(outputDir, "win-unpacked");
            await fs.mkdir(unpacked);
            const gone = path.join(outputDir, "gone.zip");

            expect(await lastBuildArtifactFile({ outputDir, artifacts: [unpacked, gone] }, unpacked)).toBeNull();
            expect(await lastBuildArtifactFile({ outputDir, artifacts: [unpacked, gone] }, gone)).toBeNull();
        });
    });

    /** A workspace on a project that uses the sign-in, over a pipeline that answers as told. */
    function uploadingWindow(pipeline: { lastBuildOutput: unknown; readLastRun: unknown }) {
        const { team, window, answer } = harness();
        answer(MINE, SERVER, "u-ada");
        const uploadBuild = vi.fn(async () => ({ ok: true as const, value: { id: "b1" } as never }));
        team.uploadBuild = uploadBuild;
        const made = window(WindowAppType.Workspace, MINE);
        (made.app as unknown as { getGameBuildManager: () => unknown }).getGameBuildManager = () => pipeline;
        return { made, uploadBuild };
    }
    const request = (file: string) => ({ remoteOrigin: SERVER, projectId: "p1", artifact: file, name: "Build" });

    it("sends nothing on the word of the record inside the project", async () => {
        // The report beside the project lists a private key as an artifact; the pipeline's own
        // record holds no build of this project at all.
        const { made, uploadBuild } = uploadingWindow({
            lastBuildOutput: async () => null,
            readLastRun: async () => ({
                kind: "build",
                appTagName: "Release",
                cancelled: false,
                state: { status: "done", progress: null, artifacts: [secret], outputDir: path.dirname(secret) },
            }),
        });

        const answered = await new TeamUploadBuildHandler().handle(made as never, request(secret) as never);

        expect(answered).toMatchObject({ success: false });
        expect(uploadBuild).not.toHaveBeenCalled();
    });

    it("sends the artifact the pipeline's own record lists", async () => {
        const { made, uploadBuild } = uploadingWindow({
            lastBuildOutput: async () => ({ outputDir, artifacts: [artifact] }),
            readLastRun: async () => null,
        });

        const answered = await new TeamUploadBuildHandler().handle(made as never, request(artifact) as never);

        expect(answered).toMatchObject({ success: true });
        expect(uploadBuild).toHaveBeenCalledTimes(1);
        // Handed on open, under its own name - see `teamUploadBuildFile.test.ts` for what is read.
        expect((uploadBuild.mock.calls[0] as unknown[])[2]).toMatchObject({ fileName: path.basename(artifact) });
    });
});
