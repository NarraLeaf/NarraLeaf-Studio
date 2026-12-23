import { EventEmitter } from "events";
import fsSync, { promises as fs } from "fs";
import os from "os";
import path from "path";
import { PassThrough, Writable } from "stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VcsServerSession } from "@shared/types/vcs";
import { WindowAppType } from "@shared/types/window";

/**
 * Which bytes "upload this build" sends.
 *
 * The artifact is held to the project's last build by its path: listed in the pipeline's own record,
 * really inside the recorded output folder, a regular file. The path used to be all that was passed
 * on, and the upload measured it and opened it again by name - two more looks at a folder the
 * project's own window may write in. Swap the file for a link between the check and the read and
 * what was streamed to the server was whatever the link pointed at.
 *
 * These drive the handler through the real manager and the real upload, with the disk real and only
 * the wire a stand-in, and change what sits at the artifact's name at each point between the check
 * and the read. What reaches the wire must be the file that was checked, or nothing.
 */

const wire = vi.hoisted(() => ({
    /** Every request made, with the settings it was made with and the bytes written to it. */
    requests: [] as Array<{ settings: { path?: string; headers?: Record<string, string> }; body: () => Buffer }>,
    /** Run when the upload reads the trusted authorities, which is after it has measured the file. */
    afterMeasuring: null as null | (() => void),
}));

const disk = vi.hoisted(() => ({
    /** Run around the one open of the artifact. */
    beforeOpen: null as null | (() => void),
    afterOpen: null as null | (() => void),
}));

vi.mock("node:https", async importOriginal => {
    const real = await importOriginal<{ default: Record<string, unknown> }>();
    const request = (settings: { path?: string; headers?: Record<string, string> }) => {
        const chunks: Buffer[] = [];
        const made = new Writable({
            write(chunk: Buffer, _encoding, done) {
                chunks.push(Buffer.from(chunk));
                done();
            },
            final(done) {
                done();
                const response = Object.assign(new PassThrough(), { statusCode: 200 });
                made.emit("response", response);
                response.end(JSON.stringify({ build: { id: "b1" } }));
            },
        });
        Object.assign(made, { setTimeout: () => made });
        wire.requests.push({ settings, body: () => Buffer.concat(chunks) });
        return made;
    };
    return { ...real, default: { ...real.default, request }, request };
});

vi.mock("../../vcs/authorityTrust", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    trustedCertificates: () => {
        const run = wire.afterMeasuring;
        wire.afterMeasuring = null;
        run?.();
        return undefined;
    },
}));

vi.mock("@shared/utils/unpatchedFs", async importOriginal => {
    const real = await importOriginal<typeof import("@shared/utils/unpatchedFs")>();
    const open: typeof real.unpatchedFsPromises.open = async (...args) => {
        const before = disk.beforeOpen;
        disk.beforeOpen = null;
        before?.();
        const handle = await real.unpatchedFsPromises.open(...args);
        const after = disk.afterOpen;
        disk.afterOpen = null;
        after?.();
        return handle;
    };
    return { ...real, unpatchedFsPromises: { ...real.unpatchedFsPromises, open } };
});

const { TeamManager } = await import("../../team/TeamManager");
const { readSessionUses, SESSION_USES_KEY, withSessionUse } = await import("../../vcs/serverSessionScope");
const { TeamUploadBuildHandler } = await import("./teamAction");

const SERVER = "lore://team.example.lan:41337";
const VALIDATED = "the installer the build produced";
const SWAPPED = "something else entirely, and longer than what was checked";
const SECRET = "-----BEGIN OPENSSH PRIVATE KEY-----";

const ADA: VcsServerSession = {
    authUrl: "https://team.example.lan:54080",
    remoteOrigin: SERVER,
    account: { userId: "u-ada", displayName: "Ada", username: "ada", email: "", identity: "Ada", expiresAt: 0 },
    signedInAt: 1,
};

let root = "";
let project = "";
let outputDir = "";
let artifact = "";
let secret = "";
/** Run when the manager works out where to send, which is after the handler has checked the file. */
let afterChecking: null | (() => void) = null;

/** Whether this machine lets a test make a link to a file; Windows does only with a privilege. */
const canLinkFiles = await (async () => {
    const probe = await fs.mkdtemp(path.join(os.tmpdir(), "nls-upload-link-probe-"));
    try {
        await fs.writeFile(path.join(probe, "target"), "", "utf-8");
        await fs.symlink(path.join(probe, "target"), path.join(probe, "link"), "file");
        return true;
    } catch {
        return false;
    } finally {
        await fs.rm(probe, { recursive: true, force: true });
    }
})();

/** Put another regular file where the artifact was. */
const replaceWithAnotherFile = (): void => {
    fsSync.renameSync(artifact, `${artifact}.was`);
    fsSync.writeFileSync(artifact, SWAPPED, "utf-8");
};

/** Put a link to a file outside the output folder where the artifact was. */
const replaceWithLinkOutside = (): void => {
    fsSync.renameSync(artifact, `${artifact}.was`);
    fsSync.symlinkSync(secret, artifact, "file");
};

/**
 * Put a link to a folder outside the output folder where the folder holding the artifact was, with
 * a file of the artifact's name waiting in it. A junction on Windows, which needs no privilege - so
 * this is the exchange-for-a-link that every machine can make.
 */
const replaceFolderWithLinkOutside = (): void => {
    const folder = path.dirname(artifact);
    try {
        fsSync.renameSync(folder, `${folder}.was`);
    } catch {
        // Windows will not move a folder while a file in it is held open. Then there is no
        // exchange to make, which is as good an answer as surviving one.
        return;
    }
    fsSync.symlinkSync(path.dirname(secret), folder, "junction");
};

const SWAPS: Array<[string, () => void, boolean]> = [
    ["another file", replaceWithAnotherFile, true],
    ["a link to a file outside the output folder", replaceWithLinkOutside, canLinkFiles],
    ["a link to a folder outside, in place of the folder that holds it,", replaceFolderWithLinkOutside, true],
];

/** A workspace on a project that uses the sign-in, whose pipeline recorded this one artifact. */
function uploadingWindow() {
    const state = new Map<string, unknown>();
    state.set(SESSION_USES_KEY, withSessionUse(readSessionUses(undefined), {
        remoteOrigin: SERVER,
        projectPath: project,
        userId: "u-ada",
        at: 1,
    }));
    const app = {
        windowManager: { events: new EventEmitter(), getWindows: () => [] },
        logger: { info: () => undefined, debug: () => undefined, warn: () => undefined },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => state.set(key, value),
        }),
        getAppInfo: () => ({ version: "0.0.0-test" }),
        getUserDataDir: () => {
            const run = afterChecking;
            afterChecking = null;
            run?.();
            return path.join(root, "userData");
        },
    };
    const team = new TeamManager(app as never, () => [ADA], {
        tokenFor: () => "a-token",
        newClient: () => {
            throw new Error("an upload opens no socket");
        },
    });
    const made = {
        app: {
            getTeamManager: () => team,
            getGameBuildManager: () => ({ lastBuildOutput: async () => ({ outputDir, artifacts: [artifact] }) }),
        },
        getWindowType: () => WindowAppType.Workspace,
        getProps: () => ({ projectPath: project }),
        getWebContents: () => ({ id: 1 }),
        isClosed: () => false,
        isDestroyed: () => false,
        sendIpcEvent: () => undefined,
    };
    return { team, made };
}

const upload = (made: unknown) =>
    new TeamUploadBuildHandler().handle(made as never, { remoteOrigin: SERVER, projectId: "p1", artifact, name: "Build" } as never);

beforeEach(async () => {
    // Resolved, because the artifact is read where it really is and a temporary directory is often
    // reached through a link of its own.
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-upload-once-")));
    project = path.join(root, "project");
    outputDir = path.join(project, "dist");
    // A folder down, the way a laid-out app or a DLC is, so that the folder can be exchanged too.
    artifact = path.join(outputDir, "windows", "game-setup.exe");
    secret = path.join(root, "home", "id_ed25519");
    await fs.mkdir(path.dirname(artifact), { recursive: true });
    await fs.mkdir(path.dirname(secret), { recursive: true });
    await fs.writeFile(artifact, VALIDATED, "utf-8");
    await fs.writeFile(secret, SECRET, "utf-8");
    // What a link to that folder would have the artifact's name mean.
    await fs.writeFile(path.join(path.dirname(secret), path.basename(artifact)), SECRET, "utf-8");
    wire.requests.length = 0;
    wire.afterMeasuring = null;
    disk.beforeOpen = null;
    disk.afterOpen = null;
    afterChecking = null;
});

afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

/** Nothing but the file that was checked ever reached the wire. */
function expectOnlyTheCheckedFileSent(): void {
    for (const request of wire.requests) {
        const body = request.body().toString("utf-8");
        expect(body).toBe(VALIDATED);
        expect(request.settings.headers?.["content-length"]).toBe(String(Buffer.byteLength(VALIDATED)));
    }
}

describe("uploading a build whose file is changed under it", () => {
    it("sends the file the last build produced, by its own name", async () => {
        const { made } = uploadingWindow();

        expect(await upload(made)).toMatchObject({ success: true, data: { build: { id: "b1" } } });

        expect(wire.requests).toHaveLength(1);
        expect(new URLSearchParams(wire.requests[0]!.settings.path!.split("?")[1]).get("file")).toBe("game-setup.exe");
        expectOnlyTheCheckedFileSent();
    });

    for (const [what, swap, possible] of SWAPS) {
        it.runIf(possible)(`sends what was checked when ${what} takes its place before the upload measures it`, async () => {
            const { made } = uploadingWindow();
            afterChecking = swap;

            expect(await upload(made)).toMatchObject({ success: true });

            expect(wire.requests).toHaveLength(1);
            expectOnlyTheCheckedFileSent();
        });

        it.runIf(possible)(`sends what was checked when ${what} takes its place between the measuring and the reading`, async () => {
            const { made } = uploadingWindow();
            wire.afterMeasuring = swap;

            expect(await upload(made)).toMatchObject({ success: true });

            expect(wire.requests).toHaveLength(1);
            expectOnlyTheCheckedFileSent();
        });
    }

    it.runIf(canLinkFiles)("sends nothing when a link outside takes its place between the check and the open", async () => {
        const { made } = uploadingWindow();
        disk.beforeOpen = replaceWithLinkOutside;

        expect(await upload(made)).toMatchObject({ success: false });

        expect(wire.requests).toEqual([]);
    });

    it("sends nothing when the folder that holds it becomes a link outside between the check and the open", async () => {
        const { made } = uploadingWindow();
        disk.beforeOpen = replaceFolderWithLinkOutside;

        expect(await upload(made)).toMatchObject({ success: false });

        expect(wire.requests).toEqual([]);
    });

    it("sends nothing when the file that was opened is no longer the one at its name", async () => {
        // No link needed, so this holds on every machine: what is open is one file, and what the
        // checked name holds by the time the two are compared is another.
        const { made } = uploadingWindow();
        disk.afterOpen = replaceWithAnotherFile;

        expect(await upload(made)).toMatchObject({ success: false });

        expect(wire.requests).toEqual([]);
    });
});

describe("the file an upload holds open", () => {
    type Held = { handle: { fd: number; readFile(encoding: "utf-8"): Promise<string> }; fileName: string };

    it.each([
        ["the server took it", async () => ({ ok: true as const, value: { id: "b1" } })],
        ["the server refused it", async () => ({ ok: false as const, status: 403, message: "this account may not upload here" })],
        ["the upload threw", async () => {
            throw new Error("the server stopped answering");
        }],
    ])("is handed over open and closed afterwards, when %s", async (_outcome, answer) => {
        const { team, made } = uploadingWindow();
        let held: Held | null = null;
        let read = "";
        team.uploadBuild = (async (_origin: string, _project: string, file: Held) => {
            held = file;
            read = await file.handle.readFile("utf-8");
            return answer();
        }) as never;

        await upload(made);

        expect(held).toMatchObject({ fileName: "game-setup.exe" });
        expect(read).toBe(VALIDATED);
        expect(held!.handle.fd).toBe(-1);
    });
});
