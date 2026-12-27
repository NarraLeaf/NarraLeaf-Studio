import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import https from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import tls from "node:tls";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// The certificate builder Studio already carries for signing Android debug builds; see
// `serverDiscovery.test.ts` for why a fixture certificate is minted rather than pasted.
import { buildSelfSignedCertificate } from "../../../../buildWorker/mobile/x509";
import { BlobOverrun, receiveBlob, receivePatienceMs, type BlobTarget } from "./blobRequest";
import { TeamTransfers, partial, type TeamTransferDeps } from "./TeamTransfers";

/**
 * A file on its way down from a server that sends something other than the file.
 *
 * What a download is held to is the length it was announced at, and the question is when: a
 * length compared only once the response has ended is a length the server is free to ignore for
 * as long as it likes to keep sending, with every byte of it written to the author's disk on the
 * way. So these are run against something that really sends - a TLS endpoint on a loopback port,
 * the same connection a real transfer makes - and what is asserted is how much reached the disk
 * and how soon the sender was cut off.
 */

const KIB = 1024;
const MIB = 1024 * 1024;

/** A key and a certificate for `localhost`, good for an hour. */
function identity(): { key: string; cert: string } {
    const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const der = buildSelfSignedCertificate({
        commonName: "localhost",
        serialNumber: crypto.randomBytes(8),
        notBefore: new Date(Date.now() - 60_000),
        notAfter: new Date(Date.now() + 60 * 60_000),
        subjectPublicKeyInfoDer: Buffer.from(pair.publicKey.export({ type: "spki", format: "der" })),
        privateKey: pair.privateKey,
    });
    const base64 = der.toString("base64").replace(/(.{64})/g, "$1\n").trim();
    return {
        key: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        cert: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`,
    };
}

const server = identity();
let defaultAuthorities: string[] = [];
let userDataDir = "";
const closing: Array<() => Promise<void>> = [];

beforeAll(async () => {
    userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "nls-blob-"));
    // Standing in for the authority an author accepted when the server was added.
    defaultAuthorities = tls.getCACertificates("default");
    tls.setDefaultCACertificates([server.cert]);
});

afterEach(async () => {
    while (closing.length > 0) await closing.pop()!();
});

afterAll(async () => {
    tls.setDefaultCACertificates(defaultAuthorities);
    await fsp.rm(userDataDir, { recursive: true, force: true });
});

interface Served {
    target: BlobTarget;
    authUrl: string;
    /** Every request that arrived, as its method and its `range` header. */
    asked: Array<{ method: string; range: string }>;
}

/** Put a server on a loopback port and answer every request with `answer`. */
async function serve(answer: (request: IncomingMessage, response: ServerResponse) => void): Promise<Served> {
    const asked: Served["asked"] = [];
    const listener = https.createServer({ key: server.key, cert: server.cert }, (request, response) => {
        asked.push({ method: request.method ?? "", range: String(request.headers.range ?? "") });
        // A client that hangs up mid-answer is the point of half of these, and not an error.
        response.on("error", () => undefined);
        answer(request, response);
    });
    const open = new Set<Duplex>();
    listener.on("connection", (socket) => {
        open.add(socket);
        socket.on("close", () => open.delete(socket));
    });
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const { port } = listener.address() as AddressInfo;
    closing.push(() => new Promise<void>((resolve) => {
        for (const socket of open) socket.destroy();
        listener.close(() => resolve());
    }));
    const authUrl = `https://localhost:${port}`;
    return {
        authUrl,
        asked,
        target: { authUrl, token: "a-token", userDataDir, instance: "installation-1.p1", project: "p1", transferId: "t1" },
    };
}

/**
 * Send `total` bytes, or as many of them as the other end stays for, and say how many went.
 *
 * Paced by the socket, so a client that stops reading stops this, and one that hangs up ends it.
 */
function pour(response: ServerResponse, total: number, sent: { bytes: number; cutOff: boolean }): void {
    const piece = Buffer.alloc(64 * KIB, 7);
    response.on("close", () => {
        sent.cutOff = sent.bytes < total;
    });
    const more = (): void => {
        while (sent.bytes < total) {
            if (response.destroyed) return;
            const next = piece.subarray(0, Math.min(piece.length, total - sent.bytes));
            sent.bytes += next.length;
            if (!response.write(next)) {
                response.once("drain", more);
                return;
            }
        }
        response.end();
    };
    more();
}

/** A file to receive into, and how to read back what landed in it. */
async function sinkIn(directory: string): Promise<{ file: string; sink: fs.WriteStream; landed: () => Promise<number> }> {
    const file = path.join(directory, `${crypto.randomUUID()}.nlpart`);
    const sink = fs.createWriteStream(file, { flags: "a" });
    return {
        file,
        sink,
        landed: async () => {
            await new Promise<void>((settle) => sink.end(() => settle()));
            return (await fsp.stat(file)).size;
        },
    };
}

const quiet = { onProgress: () => undefined, signal: new AbortController().signal };

describe("receiving a file", () => {
    it("writes what it is sent, up to the length the file was announced at", async () => {
        const body = crypto.randomBytes(300 * KIB);
        const served = await serve((_request, response) => {
            response.writeHead(200);
            response.end(body);
        });
        const { file, sink, landed } = await sinkIn(userDataDir);
        const seen: number[] = [];

        const outcome = await receiveBlob(served.target, {
            ...quiet,
            sink,
            from: 0,
            limit: body.length,
            onProgress: (bytes) => seen.push(bytes),
        });

        expect(outcome).toEqual({ status: 200, wrote: body.length });
        expect(await landed()).toBe(body.length);
        expect(Buffer.compare(await fsp.readFile(file), body)).toBe(0);
        expect(seen.at(-1)).toBe(body.length);
    });

    it("stops as soon as more has arrived than was announced, and writes none of the excess", { timeout: 30_000 }, async () => {
        // Thirty-two megabytes behind a file announced at a quarter of one. Sent until the other
        // end goes, so how much left the server is how long this went on listening.
        const sent = { bytes: 0, cutOff: false };
        const served = await serve((_request, response) => {
            response.writeHead(200);
            pour(response, 32 * MIB, sent);
        });
        const { sink, landed } = await sinkIn(userDataDir);

        await expect(receiveBlob(served.target, { ...quiet, sink, from: 0, limit: 256 * KIB }))
            .rejects.toBeInstanceOf(BlobOverrun);

        expect(await landed()).toBeLessThanOrEqual(256 * KIB);
        await expect.poll(() => sent.cutOff, { timeout: 10_000 }).toBe(true);
        // What was in flight when it hung up, and nowhere near the whole of it.
        expect(sent.bytes).toBeLessThan(16 * MIB);
    });

    it("refuses an answer that declares more than was announced, before reading any of it", async () => {
        const sent = { bytes: 0, cutOff: false };
        const served = await serve((_request, response) => {
            response.writeHead(200, { "content-length": String(8 * MIB) });
            pour(response, 8 * MIB, sent);
        });
        const { sink, landed } = await sinkIn(userDataDir);

        await expect(receiveBlob(served.target, { ...quiet, sink, from: 0, limit: 4 * KIB }))
            .rejects.toBeInstanceOf(BlobOverrun);

        expect(await landed()).toBe(0);
    });

    it("counts what this machine already holds towards the length", async () => {
        // Picked up from byte 100 of a file announced at 300: 200 more is the file, 201 is not.
        const exact = await serve((_request, response) => {
            response.writeHead(206);
            response.end(Buffer.alloc(200, 1));
        });
        const first = await sinkIn(userDataDir);
        expect(await receiveBlob(exact.target, { ...quiet, sink: first.sink, from: 100, limit: 300 }))
            .toEqual({ status: 206, wrote: 300 });
        expect(exact.asked).toEqual([{ method: "GET", range: "bytes=100-" }]);
        await first.landed();

        const over = await serve((_request, response) => {
            response.writeHead(206);
            response.end(Buffer.alloc(201, 1));
        });
        const second = await sinkIn(userDataDir);
        await expect(receiveBlob(over.target, { ...quiet, sink: second.sink, from: 100, limit: 300 }))
            .rejects.toBeInstanceOf(BlobOverrun);
        expect(await second.landed()).toBe(0);
    });

    it("admits nothing for a file whose length was never usably announced", async () => {
        for (const limit of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, undefined as unknown as number]) {
            const served = await serve((_request, response) => {
                response.writeHead(200);
                response.end(Buffer.alloc(1, 1));
            });
            const { sink, landed } = await sinkIn(userDataDir);

            await expect(receiveBlob(served.target, { ...quiet, sink, from: 0, limit }), String(limit))
                .rejects.toBeInstanceOf(BlobOverrun);
            expect(await landed(), String(limit)).toBe(0);
        }
    });

    it("gives up on a file that keeps arriving and will never finish in time", { timeout: 30_000 }, async () => {
        // A byte every few milliseconds, for ever: something is always arriving, so the silence
        // this is otherwise bounded by never comes.
        let trickle: NodeJS.Timeout | undefined;
        const served = await serve((_request, response) => {
            response.writeHead(200);
            trickle = setInterval(() => response.write(Buffer.alloc(1, 1)), 5);
            response.on("close", () => clearInterval(trickle));
        });
        const { sink, landed } = await sinkIn(userDataDir);
        const started = Date.now();

        await expect(receiveBlob(served.target, { ...quiet, sink, from: 0, limit: 64 * MIB, patienceMs: () => 400 }))
            .rejects.toThrow(/too slowly/);

        expect(Date.now() - started).toBeLessThan(10_000);
        // What did arrive is kept: the next attempt goes on from it, with its own allowance.
        expect(await landed()).toBeGreaterThan(0);
        clearInterval(trickle);
    });

    it("allows a file the time its length needs at the slowest pace, and every file a little", () => {
        const none = receivePatienceMs(0);
        expect(none).toBeGreaterThanOrEqual(60_000);
        // Longer for a longer file, and in proportion.
        const one = receivePatienceMs(64 * MIB) - none;
        expect(one).toBeGreaterThan(0);
        expect(receivePatienceMs(128 * MIB) - none).toBe(one * 2);
        // Never past what a timer can hold: `setTimeout` runs at once for anything larger.
        expect(receivePatienceMs(Number.MAX_SAFE_INTEGER)).toBeLessThanOrEqual(2 ** 31 - 1);
        expect(receivePatienceMs(Number.NaN)).toBe(none);
        expect(receivePatienceMs(-5)).toBe(none);
    });
});

describe("collecting a file a server sends too much of", () => {
    /**
     * An engine that reaches the server at `authUrl`, with a profile of its own.
     *
     * Its own because of the journal: a transfer that failed is written down to be picked up
     * later, and the next engine to read that profile would start with it in its list.
     */
    async function engine(authUrl: string): Promise<{ transfers: TeamTransfers; home: string }> {
        const home = await fsp.mkdtemp(path.join(userDataDir, "profile-"));
        const deps: TeamTransferDeps = {
            authUrlFor: () => authUrl,
            tokenFor: () => "a-token",
            installation: () => "installation-1",
            userDataDir: () => home,
            log: () => undefined,
            slow: () => false,
        };
        const transfers = new TeamTransfers(deps);
        closing.push(async () => transfers.dispose());
        return { transfers, home };
    }

    it("is stopped, with the half-written file taken out, as soon as the length is passed", { timeout: 30_000 }, async () => {
        const sent = { bytes: 0, cutOff: false };
        const served = await serve((_request, response) => {
            response.writeHead(200);
            pour(response, 32 * MIB, sent);
        });
        const { transfers, home } = await engine(served.authUrl);
        const destination = path.join(home, "assets", "content", "too-long.png");

        await transfers.handle({
            action: "collect",
            remoteOrigin: "lore://team.example.lan:41337",
            project: "p1",
            transferId: "t-long",
            label: "asset-long",
            destination,
            size: 128 * KIB,
            digest: "0".repeat(64),
        }, home);

        await expect.poll(() => transfers.views()[0]?.state, { timeout: 15_000 }).toBe("failed");
        expect(transfers.views()[0]?.problem).toEqual({ kind: "corrupt" });
        // Cut off rather than heard out, and nothing of it left beside where the file belongs.
        expect(sent.bytes).toBeLessThan(16 * MIB);
        await expect(fsp.stat(partial(destination))).rejects.toMatchObject({ code: "ENOENT" });
        await expect(fsp.stat(destination)).rejects.toMatchObject({ code: "ENOENT" });
        // Asked once: a server that sends too much is not one to ask again.
        expect(served.asked).toHaveLength(1);
    });

    it("refuses to start on one whose length is not a length", async () => {
        const served = await serve((_request, response) => {
            response.writeHead(200);
            response.end(Buffer.alloc(16, 1));
        });
        const { transfers, home } = await engine(served.authUrl);

        for (const size of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0.5, "12" as unknown as number]) {
            const answered = await transfers.handle({
                action: "collect",
                remoteOrigin: "lore://team.example.lan:41337",
                project: "p1",
                transferId: `t-${String(size)}`,
                label: "asset",
                destination: path.join(home, "assets", "content", `unsized-${String(size)}.png`),
                size,
                digest: "0".repeat(64),
            }, home);
            expect(answered, String(size)).toMatchObject({ ok: false, problem: { kind: "refused" } });
        }
        expect(transfers.views()).toEqual([]);
        expect(served.asked).toEqual([]);
    });

    it("still puts a file that is what it was announced as where it belongs", { timeout: 30_000 }, async () => {
        const body = crypto.randomBytes(200 * KIB);
        const served = await serve((_request, response) => {
            response.writeHead(200);
            response.end(body);
        });
        const { transfers, home } = await engine(served.authUrl);
        const destination = path.join(home, "assets", "content", "whole.png");

        await transfers.handle({
            action: "collect",
            remoteOrigin: "lore://team.example.lan:41337",
            project: "p1",
            transferId: "t-whole",
            label: "asset-whole",
            destination,
            size: body.length,
            digest: crypto.createHash("sha256").update(body).digest("hex"),
        }, home);

        await expect.poll(() => transfers.views()[0]?.state, { timeout: 15_000 }).toBe("done");
        expect(Buffer.compare(await fsp.readFile(destination), body)).toBe(0);
    });
});
