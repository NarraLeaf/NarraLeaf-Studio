import { EventEmitter } from "events";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { TeamTransferOutcome, TeamTransferRequest, TeamTransferView } from "@shared/types/teamTransfer";
import type { VcsServerSession } from "@shared/types/vcs";
import { WindowAppType } from "@shared/types/window";

import { bytesOf, contentFor, type TeamFilePorts } from "../../../../../../renderer/lib/workspace/services/teamDocs/teamFileSync";
import { TeamManager } from "../../team/TeamManager";
import { readSessionUses, SESSION_USES_KEY, withSessionUse } from "../../vcs/serverSessionScope";
import { TeamTransferHandler } from "./teamAction";

/**
 * A file too large to travel inline, carried by the two halves that have to agree about it.
 *
 * The window decides where the bytes wait (`createTeamFilePorts`: `.nlstudio/team/outbox/<id>` going
 * up, `.nlstudio/team/inbox/<id>` coming down) and the main process decides whether that is a file
 * it will read or write ({@link TeamTransferHandler}). For a month each half passed its own tests
 * while no such file could travel at all, because each was tested against a stand-in for the other:
 * the boundary knew only the asset store, and the ports were answered by a mock that took any path.
 *
 * So both are the real ones here, over real folders. What stands in is the server's blob store and
 * the disk grant a window writes through, neither of which has an opinion about the path.
 */

const SERVER = "lore://team.example.lan:41337";

/**
 * The renderer's bridge to `team.transfer`, pointed at whichever window the test is speaking as.
 * Everything on the window's side of it is the real ports; everything on this side, the real handler.
 */
const bridge = vi.hoisted(() => ({
    ask: null as null | ((request: TeamTransferRequest) => Promise<TeamTransferOutcome>),
}));

vi.mock("@/lib/team/teamTransfer", () => {
    const teamTransfer = (request: TeamTransferRequest): Promise<TeamTransferOutcome> =>
        bridge.ask === null
            ? Promise.resolve({ ok: false, problem: { kind: "unavailable", detail: "no window is speaking" } })
            : bridge.ask(request);
    return {
        teamTransfer,
        offerTransfer: (input: object) => teamTransfer({ action: "offer", ...input } as TeamTransferRequest),
        collectTransfer: (input: object) => teamTransfer({ action: "collect", ...input } as TeamTransferRequest),
        resumeTransfers: (remoteOrigin: string, project: string) => teamTransfer({ action: "resume", remoteOrigin, project }),
        listTransfers: async () => {
            const answered = await teamTransfer({ action: "status" });
            return answered.ok && answered.kind === "transfers" ? answered.transfers : [];
        },
    };
});

/**
 * The window's own half, loaded by name.
 *
 * ⚠ **Not imported at the top**, though the bookkeeping beside it (`teamFileSync`) is: these two
 * stand on the renderer's service tree, whose `@/` is the renderer's, and this project's type check
 * would follow a static import into all of it and resolve every one against the main process. Vitest
 * resolves the name when the test runs; what the test needs of each is spelled out here.
 */
interface WindowFiles {
    createDir(at: string): Promise<{ ok: true; data: void }>;
    writeRaw(at: string, bytes: Uint8Array): Promise<{ ok: true; data: void }>;
    readRaw(at: string): Promise<{ ok: true; data: Uint8Array }>;
    deleteFile(at: string): Promise<{ ok: true; data: void }>;
}
type MakeTeamFilePorts = (
    ctx: { project: { getConfig(): { projectPath: string } } },
    target: { remoteOrigin: string; project: string },
) => TeamFilePorts;

/** Most of this test is that import: near the default limit of five seconds on a busy machine. */
const LOADING_THE_WINDOW_SIDE_MS = 30_000;

async function windowSide(): Promise<{ files: WindowFiles; createTeamFilePorts: MakeTeamFilePorts }> {
    const services = "@/lib/workspace/services";
    const { BaseFileSystemService } = await import(/* @vite-ignore */ `${services}/core/FileSystem`) as {
        BaseFileSystemService: WindowFiles;
    };
    const { createTeamFilePorts } = await import(/* @vite-ignore */ `${services}/teamDocs/teamFilePorts`) as {
        createTeamFilePorts: MakeTeamFilePorts;
    };
    return { files: BaseFileSystemService, createTeamFilePorts };
}

/** The window's file service, answered from the disk itself rather than through a grant. */
function onDisk(files: WindowFiles): void {
    vi.spyOn(files, "createDir").mockImplementation(async (at) => {
        await fs.mkdir(at, { recursive: true });
        return { ok: true, data: undefined };
    });
    vi.spyOn(files, "writeRaw").mockImplementation(async (at, bytes) => {
        await fs.writeFile(at, bytes);
        return { ok: true, data: undefined };
    });
    vi.spyOn(files, "readRaw").mockImplementation(async (at) =>
        ({ ok: true, data: new Uint8Array(await fs.readFile(at)) }));
    vi.spyOn(files, "deleteFile").mockImplementation(async (at) => {
        await fs.rm(at);
        return { ok: true, data: undefined };
    });
}

const session: VcsServerSession = {
    authUrl: "https://team.example.lan:54080",
    remoteOrigin: SERVER,
    account: { userId: "u-ada", displayName: "Ada", username: "ada", email: "", identity: "u-ada", expiresAt: 0 },
    signedInAt: 1,
};

/** The server's blob store, in the amount of it this needs: bytes by a transfer's name, and what has landed. */
class BlobStore {
    readonly held = new Map<string, Buffer>();
    readonly settled: TeamTransferView[] = [];

    readonly serve = async (request: TeamTransferRequest): Promise<TeamTransferOutcome> => {
        if (request.action === "offer") {
            const bytes = await fs.readFile(request.source);
            this.held.set(request.transferId, bytes);
            this.settled.push({ transferId: request.transferId, label: request.label, direction: "out", bytes: bytes.length, total: bytes.length, state: "done" });
            return { ok: true, kind: "offered", size: bytes.length, digest: createHash("sha256").update(bytes).digest("hex") };
        }
        if (request.action === "collect") {
            await fs.writeFile(request.destination, this.held.get(request.transferId)!);
            return { ok: true, kind: "accepted" };
        }
        return request.action === "status"
            ? { ok: true, kind: "transfers", transfers: this.settled }
            : { ok: true, kind: "accepted" };
    };
}

const made: string[] = [];

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    bridge.ask = null;
    while (made.length > 0) {
        await fs.rm(made.pop()!, { recursive: true, force: true });
    }
});

/** One project folder that uses the sign-in at `SERVER`, the window on it, and what that window is answered. */
async function workspace(store: BlobStore): Promise<{
    project: string;
    ask(request: TeamTransferRequest): Promise<TeamTransferOutcome>;
    over: Parameters<MakeTeamFilePorts>;
}> {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), "nls-team-whole-file-"));
    made.push(project);

    const state = new Map<string, unknown>();
    const windows: unknown[] = [];
    const app = {
        windowManager: { events: new EventEmitter(), getWindows: () => windows },
        logger: { info: () => undefined, debug: () => undefined, warn: () => undefined },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => state.set(key, value),
        }),
        getAppInfo: () => ({ version: "0.0.0-test" }),
        getUserDataDir: () => path.join(project, "..", "userdata"),
    };
    const team = new TeamManager(app as never, () => [session], {
        tokenFor: () => "a-token",
        newClient: () => {
            throw new Error("a transfer opens no session of its own");
        },
    });
    team.transfer = store.serve;
    // Written the way `VcsManager` writes an answer, so the key is the one the handler reads.
    state.set(SESSION_USES_KEY, withSessionUse(readSessionUses(state.get(SESSION_USES_KEY)), {
        remoteOrigin: SERVER,
        projectPath: project,
        userId: "u-ada",
        at: 1,
    }));
    const window = {
        app: { getTeamManager: () => team },
        getWindowType: () => WindowAppType.Workspace,
        getProps: () => ({ projectPath: project }),
        getWebContents: () => ({ id: windows.length + 1 }),
        isClosed: () => false,
        isDestroyed: () => false,
        sendIpcEvent: () => undefined,
    };
    windows.push(window);

    return {
        project,
        ask: async (request) => {
            const answered = await new TeamTransferHandler().handle(window as never, request);
            return answered.success
                ? answered.data
                : { ok: false, problem: { kind: "unavailable", detail: answered.error ?? "" } };
        },
        over: [
            { project: { getConfig: () => ({ projectPath: project }) } },
            { remoteOrigin: SERVER, project: "p1" },
        ],
    };
}

describe("a file too large to travel inline", () => {
    it("goes up from one project and comes down into another, through the window's own ports and the real handler", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const store = new BlobStore();
        const sender = await workspace(store);
        const receiver = await workspace(store);
        const { files, createTeamFilePorts } = await windowSide();
        onDisk(files);

        // One byte past what travels inline as text.
        const large = new Uint8Array(64 * 1024 + 1).fill(0x61);

        bridge.ask = sender.ask;
        const content = await contentFor(createTeamFilePorts(...sender.over), "notes.txt", large);
        expect(content).toMatchObject({ blob: { size: large.length } });
        if (content === null || content === "unsendable" || !("blob" in content)) throw new Error("not sent as a transfer");
        expect(store.held.get(content.blob.transferId)?.length).toBe(large.length);

        // The copy in the outbox goes once the window is told every byte is up.
        const outbox = path.join(sender.project, ".nlstudio", "team", "outbox");
        expect(await fs.readdir(outbox)).toEqual([content.blob.transferId]);
        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(async () => expect(await fs.readdir(outbox)).toEqual([]));

        bridge.ask = receiver.ask;
        const arrived = await bytesOf(createTeamFilePorts(...receiver.over), "notes.txt", content);
        expect(arrived).toEqual(large);
        // Read out of the inbox and taken away, not left as a second copy of the file.
        expect(await fs.readdir(path.join(receiver.project, ".nlstudio", "team", "inbox"))).toEqual([]);
    }, LOADING_THE_WINDOW_SIDE_MS);
});
