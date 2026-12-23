import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JOURNAL, TeamTransfers, partial, type TeamTransferDeps } from "./TeamTransfers";
import { openTransferFile, transferFileStands, type TransferFile } from "./transferBoundary";

/**
 * The file a transfer goes back to, on every attempt and after a restart.
 *
 * The window that names a file is held to the two places a transfer may keep one. That is one look
 * at a name, and these are the looks that come after it: over real folders, against a server that
 * is stood in for, so what is asserted is what was read off this disk and what was written to it.
 */

const server = vi.hoisted(() => ({
    /** Every byte sent up, in order. */
    sent: [] as Buffer[],
    /** What a collection brings down. */
    incoming: Buffer.alloc(0),
    complete: false,
    /** Run where an attempt asks the server how much it holds, which is before it opens its file. */
    beforeAttempt: null as (() => Promise<void>) | null,
}));

vi.mock("./blobRequest", async (original) => ({
    ...(await original<typeof import("./blobRequest")>()),
    reserveBlob: async () => ({ status: 201, headers: {}, body: "" }),
    dropBlob: async () => undefined,
    describeBlob: async () => {
        await server.beforeAttempt?.();
        return { length: 0, received: 0, complete: server.complete, digest: "" };
    },
    sendBlob: async (_target: unknown, input: { source: Readable }) => {
        for await (const chunk of input.source) server.sent.push(chunk as Buffer);
        server.complete = true;
        return { status: 200, headers: {}, body: "" };
    },
    receiveBlob: async (_target: unknown, input: { sink: Writable; onProgress: (bytes: number) => void }) => {
        await new Promise<void>((done, failed) => input.sink.write(server.incoming, (error) => (error ? failed(error) : done())));
        input.onProgress(server.incoming.length);
        return { status: 200, wrote: server.incoming.length };
    },
}));

const REMOTE = "nlteam://team.example.lan";
const PROJECT = "project-1";

let base = "";
/** The project a window has open, and a folder that is no part of it. */
let project = "";
let outside = "";
let userData = "";

beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), "nls-transfer-files-"));
    project = path.join(base, "project");
    outside = path.join(base, "outside");
    userData = path.join(base, "user-data");
    await fs.mkdir(path.join(project, "assets", "content", "ab"), { recursive: true });
    await fs.mkdir(outside, { recursive: true });
    await fs.mkdir(userData, { recursive: true });
    server.sent.length = 0;
    server.incoming = Buffer.alloc(0);
    server.complete = false;
    server.beforeAttempt = null;
});

afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
});

function engine(said: string[] = []): TeamTransfers {
    const deps: TeamTransferDeps = {
        authUrlFor: () => "https://team.example.lan:54080",
        tokenFor: () => "a-token",
        installation: () => "installation-1",
        userDataDir: () => userData,
        log: (line) => said.push(line),
        slow: () => false,
    };
    return new TeamTransfers(deps);
}

/** Until a transfer has settled one way or the other. */
async function settled(transfers: TeamTransfers, transferId: string): Promise<string> {
    for (let turn = 0; turn < 200; turn += 1) {
        const view = transfers.views().find((each) => each.transferId === transferId);
        if (view !== undefined && (view.state === "done" || view.state === "failed")) return view.state;
        await new Promise<void>((next) => setTimeout(next, 10));
    }
    throw new Error(`${transferId} did not settle`);
}

/** Put a folder link where a folder of the store was: made without privilege on Windows, a symlink elsewhere. */
async function linkAway(folder: string, to: string): Promise<void> {
    await fs.rm(folder, { recursive: true, force: true });
    await fs.symlink(to, folder, "junction");
}

const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

describe("a file going up", () => {
    it("is sent from the store, by the bytes that were measured", async () => {
        const source = path.join(project, "assets", "content", "ab", "picture");
        const bytes = randomBytes(200_000);
        await fs.writeFile(source, bytes);
        const transfers = engine();

        const answered = await transfers.handle({ action: "offer", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-up", label: "picture", source }, project);

        expect(answered).toEqual({ ok: true, kind: "offered", size: bytes.length, digest: sha(bytes) });
        expect(await settled(transfers, "t-up")).toBe("done");
        expect(Buffer.concat(server.sent).equals(bytes)).toBe(true);
    });

    it("is not sent once a folder above it leads out of the project, which it did not when it was offered", async () => {
        // The offer was allowed for a file in the store. Each attempt opened the path again, and
        // by the time this one did the path led elsewhere: what went up was a file of the author's
        // that the project never held.
        const source = path.join(project, "assets", "content", "ab", "picture");
        await fs.writeFile(source, "the picture");
        await fs.mkdir(path.join(outside, "ab"), { recursive: true });
        await fs.writeFile(path.join(outside, "ab", "picture"), "not the project's to send");
        server.beforeAttempt = async () => {
            server.beforeAttempt = null;
            await linkAway(path.join(project, "assets", "content", "ab"), path.join(outside, "ab"));
        };
        const said: string[] = [];
        const transfers = engine(said);

        await transfers.handle({ action: "offer", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-moved", label: "picture", source }, project);

        expect(await settled(transfers, "t-moved")).toBe("failed");
        expect(Buffer.concat(server.sent).toString()).toBe("");
        expect(transfers.views()[0]?.problem).toMatchObject({ kind: "unavailable" });
        expect(said.join("\n")).toContain("t-moved");
    });

    it("is not offered for a window that has no project to hold it to", async () => {
        const source = path.join(project, "assets", "content", "ab", "picture");
        await fs.writeFile(source, "the picture");

        const answered = await engine().handle({ action: "offer", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-none", label: "picture", source });

        expect(answered).toMatchObject({ ok: false, problem: { kind: "unavailable" } });
        expect(server.sent).toEqual([]);
    });
});

describe("a file coming down", () => {
    it("lands in the store, whole, under its own name", async () => {
        const destination = path.join(project, "assets", "content", "cd", "ef", "picture");
        server.incoming = randomBytes(50_000);
        const transfers = engine();

        await transfers.handle({ action: "collect", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-down", label: "picture", destination, size: server.incoming.length, digest: sha(server.incoming) }, project);

        expect(await settled(transfers, "t-down")).toBe("done");
        expect((await fs.readFile(destination)).equals(server.incoming)).toBe(true);
        await expect(fs.stat(partial(destination))).rejects.toThrow();
    });

    it("is not written through a folder that leads out of the project", async () => {
        // Nothing asked again when the attempt began: the folder was made, and the bytes written,
        // wherever the path led by then.
        const destination = path.join(project, "assets", "content", "ab", "picture");
        await fs.mkdir(path.join(outside, "ab"), { recursive: true });
        await linkAway(path.join(project, "assets", "content", "ab"), path.join(outside, "ab"));
        server.incoming = Buffer.from("what the server sent");
        const transfers = engine();

        await transfers.handle({ action: "collect", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-out", label: "picture", destination, size: server.incoming.length, digest: sha(server.incoming) }, project);

        expect(await settled(transfers, "t-out")).toBe("failed");
        expect(await fs.readdir(path.join(outside, "ab"))).toEqual([]);
    });

    it("is not appended to a file that has a second name somewhere else", async () => {
        // A hard link is one file under two names, and no path tells them apart: the bytes that
        // came down were appended to the name in the store, and so to the author's other file.
        const destination = path.join(project, "assets", "content", "ab", "picture");
        const theirs = path.join(outside, "notes.txt");
        await fs.writeFile(theirs, "the author's own");
        await fs.link(theirs, partial(destination));
        server.incoming = Buffer.from("what the server sent");
        const transfers = engine();

        await transfers.handle({ action: "collect", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-linked", label: "picture", destination, size: 64, digest: "0".repeat(64) }, project);

        expect(await settled(transfers, "t-linked")).toBe("failed");
        expect(await fs.readFile(theirs, "utf-8")).toBe("the author's own");
    });
});

describe("what a later run picks up", () => {
    const line = (localPath: string, more: Record<string, unknown> = {}) => ({
        remoteOrigin: REMOTE, project: PROJECT, transferId: "t-kept", label: "picture", direction: "out", localPath, size: 11, digest: "d", ...more,
    });
    const resume = { action: "resume", remoteOrigin: REMOTE, project: PROJECT } as const;

    it("keeps the project folder with each transfer it writes down", async () => {
        const destination = path.join(project, "assets", "content", "ab", "picture");
        server.incoming = Buffer.from("half");
        const transfers = engine();
        await transfers.handle({ action: "collect", remoteOrigin: REMOTE, project: PROJECT, transferId: "t-journal", label: "picture", destination, size: 4096, digest: "d" }, project);
        await new Promise<void>((next) => setTimeout(next, 30));

        const written = JSON.parse(await fs.readFile(path.join(userData, JOURNAL), "utf-8")) as Array<Record<string, unknown>>;
        expect(written).toMatchObject([{ transferId: "t-journal", localPath: destination, root: project }]);
        transfers.dispose();
    });

    it("picks up nothing whose file is outside the project of the window that asks", async () => {
        // The journal kept a path and nothing it had been checked against. Whatever it said was
        // opened, for any window on a project of that id.
        await fs.writeFile(path.join(outside, "secret.txt"), "not the project's to send");
        await fs.writeFile(path.join(userData, JOURNAL), JSON.stringify([line(path.join(outside, "secret.txt"))]), "utf-8");
        const transfers = engine();

        expect(await transfers.handle(resume, project)).toEqual({ ok: true, kind: "accepted", count: 0 });
        await new Promise<void>((next) => setTimeout(next, 50));
        expect(server.sent).toEqual([]);
    });

    it("picks up nothing for another folder that holds the same project", async () => {
        const source = path.join(project, "assets", "content", "ab", "picture");
        await fs.writeFile(source, "the picture");
        await fs.writeFile(path.join(userData, JOURNAL), JSON.stringify([line(source, { root: project })]), "utf-8");
        const clone = path.join(base, "clone");
        await fs.mkdir(path.join(clone, "assets", "content", "ab"), { recursive: true });
        const transfers = engine();

        expect(await transfers.handle(resume, clone)).toEqual({ ok: true, kind: "accepted", count: 0 });
        expect(await transfers.handle(resume)).toEqual({ ok: true, kind: "accepted", count: 0 });
        expect(await transfers.handle(resume, project)).toEqual({ ok: true, kind: "accepted", count: 1 });
        expect(await settled(transfers, "t-kept")).toBe("done");
        expect(Buffer.concat(server.sent).toString()).toBe("the picture");
    });

    it("takes a transfer written down before the folder was kept, for the project its file is in", async () => {
        const source = path.join(project, "assets", "content", "ab", "picture");
        await fs.writeFile(source, "the picture");
        await fs.writeFile(path.join(userData, JOURNAL), JSON.stringify([line(source)]), "utf-8");
        const transfers = engine();

        expect(await transfers.handle(resume, project)).toEqual({ ok: true, kind: "accepted", count: 1 });
        expect(await settled(transfers, "t-kept")).toBe("done");
        expect(Buffer.concat(server.sent).toString()).toBe("the picture");
    });
});

describe("opening a transfer's file", () => {
    const inStore = (name: string): TransferFile => ({ root: project, direction: "out", transferId: "t", localPath: path.join(project, "assets", "content", "ab", name) });

    it("answers a handle for the file in the store, and for the transfer's own copy", async () => {
        await fs.writeFile(inStore("picture").localPath, "the picture");
        const held = await openTransferFile(inStore("picture"), "file", "read");
        expect((await held?.readFile("utf-8"))).toBe("the picture");
        await held?.close();

        const transferId = randomUUID();
        const own: TransferFile = { root: project, direction: "out", transferId, localPath: path.join(project, ".nlstudio", "team", "outbox", transferId) };
        await fs.mkdir(path.dirname(own.localPath), { recursive: true });
        await fs.writeFile(own.localPath, "a script");
        const copy = await openTransferFile(own, "file", "read");
        expect((await copy?.readFile("utf-8"))).toBe("a script");
        await copy?.close();
    });

    it("answers none for a file elsewhere in the project, or for a transfer no project was kept for", async () => {
        const elsewhere: TransferFile = { root: project, direction: "out", transferId: "t", localPath: path.join(project, "scripts", "main.ts") };
        await fs.mkdir(path.dirname(elsewhere.localPath), { recursive: true });
        await fs.writeFile(elsewhere.localPath, "code");
        expect(await transferFileStands(elsewhere)).toBe(false);
        expect(await openTransferFile(elsewhere, "file", "read")).toBeNull();

        await fs.writeFile(inStore("picture").localPath, "the picture");
        expect(await openTransferFile({ ...inStore("picture"), root: "" }, "file", "read")).toBeNull();
    });

    it("answers none for a folder, and throws for a file that is not there, as opening one always did", async () => {
        await fs.mkdir(inStore("folder").localPath);
        expect(await openTransferFile(inStore("folder"), "file", "read").catch(() => null)).toBeNull();
        await expect(openTransferFile(inStore("missing"), "file", "read")).rejects.toThrow();
    });
});
