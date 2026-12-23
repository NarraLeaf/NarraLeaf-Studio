/**
 * The five requests a file makes on its way through a NarraLeaf Team server.
 *
 * **Separate from `vcs/serverApi.ts`, and every difference is the point.** That one answers a
 * question: it writes a short JSON body, reads a whole answer into a string, refuses past two
 * megabytes and gives the entire exchange fifteen seconds. All three are right for a list of
 * projects and fatal for a file - a two-hundred-megabyte upload is neither short nor quick, and
 * reading one into a string is the memory cost this whole change exists to remove.
 *
 * So this streams in both directions and is bounded by **silence rather than by duration**: a
 * transfer may take an hour as long as it is moving, and is given up on when nothing has moved for
 * {@link IDLE_MS}. A download has two bounds more, because what it writes is whatever a server
 * chooses to send: the length the file was announced at, enforced as the bytes arrive, and a
 * duration that grows with that length (see {@link receiveBlob}). What it shares with its
 * neighbour is the part that matters - the same
 * certificate authorities the author accepted, the same refusal to fall back to the system's, and
 * the same ALPN, so a file goes over exactly the connection the fingerprint was compared on.
 */
import https from "node:https";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { Transform, type Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type tls from "node:tls";

import { trustedCertificates } from "../vcs/authorityTrust";
import { endpointOf } from "./TeamClient";

/**
 * How long a transfer may make no progress before it is given up on.
 *
 * ⚠ **Idle rather than total.** A deadline on the whole exchange - which is what the JSON client
 * next door has - would fail every large file on a slow link and would fail it later the bigger it
 * was, which is the worst possible shape for a limit. This one fires when nothing has arrived,
 * which is what a dropped connection actually looks like, and the transfer is then picked up again
 * from the byte it reached rather than from nothing.
 */
export const IDLE_MS = 60_000;

/** Where one object lives: the server, and the name it is under. */
export interface BlobTarget {
    /** The server's `https://host:port`, as the session list records it. */
    readonly authUrl: string;
    readonly token: string;
    /** Where the certificate authorities the author accepted are kept. */
    readonly userDataDir: string;
    /** Which window is asking, so the server can check it has this project open. */
    readonly instance: string;
    readonly project: string;
    readonly transferId: string;
}

/** What the server says about an object. */
export interface BlobDescription {
    readonly length: number;
    readonly received: number;
    readonly complete: boolean;
    readonly digest: string;
}

/** What came back, for the requests whose answer is a status rather than bytes. */
export interface BlobAnswer {
    readonly status: number;
    readonly headers: IncomingHttpHeaders;
    /** The body, for the statuses that carry a sentence. Bounded; these are never large. */
    readonly body: string;
}

/** How far a transfer has got, reported as it goes. */
export type BlobProgress = (bytes: number) => void;

class BlobRequestFailed extends Error {}

/** Reserve an object, saying how long it is and what it will hash to. */
export async function reserveBlob(
    target: BlobTarget,
    said: { length: number; digest: string },
): Promise<BlobAnswer> {
    return exchange(target, {
        method: "POST",
        query: `?length=${said.length}&digest=${encodeURIComponent(said.digest)}`,
    });
}

/** Ask how much of an object the server holds. Undefined for one it has never heard of. */
export async function describeBlob(target: BlobTarget): Promise<BlobDescription | undefined> {
    const answer = await exchange(target, { method: "HEAD" });
    if (answer.status === 404) {
        return undefined;
    }
    if (answer.status !== 200) {
        throw new BlobRequestFailed(sentenceIn(answer));
    }
    return {
        length: count(answer.headers["nl-blob-length"]) ?? 0,
        received: count(answer.headers["nl-blob-received"]) ?? 0,
        complete: single(answer.headers["nl-blob-complete"]) === "true",
        digest: single(answer.headers["nl-blob-digest"]) ?? "",
    };
}

/** Take an object off the server. */
export async function dropBlob(target: BlobTarget): Promise<void> {
    await exchange(target, { method: "DELETE" });
}

/**
 * Write a file into an object, from the byte the server says it ends at.
 *
 * The source is a stream and is never read ahead of the socket: what paces this is the socket's
 * own back pressure, which is why there is no chunk size and nothing to tune.
 */
export async function sendBlob(
    target: BlobTarget,
    input: {
        source: Readable;
        offset: number;
        onProgress: BlobProgress;
        signal: AbortSignal;
    },
): Promise<BlobAnswer> {
    return exchange(target, {
        method: "PATCH",
        headers: { "nl-blob-offset": String(input.offset), "content-type": "application/octet-stream" },
        // ⚠ Counted with a stream in the middle rather than by listening for `data` on the source.
        // A `data` listener puts a stream into flowing mode the moment it is added, which is before
        // whatever is going to read it has been connected - so the first pieces of a file can be
        // read and dropped, and the file that arrives is short by however much got away.
        body: input.source.pipe(counting(input.offset, input.onProgress)),
        signal: input.signal,
    });
}

/** A stream that passes everything through and says how much has gone. */
export function counting(from: number, onProgress: BlobProgress): Transform {
    let moved = from;
    return new Transform({
        transform(chunk: Buffer, _encoding, done): void {
            moved += chunk.length;
            onProgress(moved);
            done(null, chunk);
        },
    });
}

/**
 * A server sent more of a file than the file was announced to be.
 *
 * Its own class because it is the one failure of a download that is not "try again": what has
 * been written is not part of the file that was asked for, so the caller takes it out rather than
 * going on from it.
 */
export class BlobOverrun extends Error {
    constructor(limit: number) {
        super(`that server sent more than the ${limit} bytes this file was announced at`);
        this.name = "BlobOverrun";
    }
}

/**
 * The slowest a file may arrive, averaged over one attempt at receiving it.
 *
 * Far below any link a file is actually sent over, the slowed one used for watching a transfer
 * included. It is not a speed anybody is held to in passing - {@link IDLE_MS} is what notices a
 * stall - but the figure that turns a length into the longest an attempt can possibly need.
 */
export const SLOWEST_BYTES_PER_SECOND = 4 * 1024;

/** What every attempt is allowed on top of that, so a small file is not cut off for a slow start. */
export const RECEIVE_GRACE_MS = 5 * 60_000;

/** The longest wait a timer holds. `setTimeout` treats anything past it as no wait at all. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * How long one attempt at receiving `remaining` bytes may take, start to finish.
 *
 * ⚠ **In proportion to the length, and that is what keeps it from being the limit this file's
 * header warns against.** A flat deadline fails a large file on a slow link; this one grows with
 * the file, at a pace no real transfer is slower than, so the only thing it ends is a response
 * that keeps a byte arriving often enough to never look idle and would otherwise never end.
 */
export function receivePatienceMs(remaining: number): number {
    const bytes = Number.isFinite(remaining) && remaining > 0 ? remaining : 0;
    return Math.min(RECEIVE_GRACE_MS + Math.ceil((bytes / SLOWEST_BYTES_PER_SECOND) * 1000), LONGEST_TIMER_MS);
}

/**
 * Read an object into a file, from the byte this machine has already written.
 *
 * The response does not end when the server has run out of bytes: it is held while the sender is
 * still writing, so what arrives here arrives as it is sent. What ends it is the object being
 * whole, being dropped, or nothing having been written to it for a while - and the caller tells
 * those apart by asking again, which is the same thing it does after a lost connection.
 *
 * ⚠ **Held to the length the file was announced at, as the bytes arrive.** `limit` is the whole
 * file's length, `from` included. The byte that would take the file past it is not written and
 * ends the request with a {@link BlobOverrun}: the length was only ever compared once the
 * response had ended, which left how much reached the disk before then up to the server. A length
 * that is not one - absent, negative, not finite - admits nothing at all.
 *
 * And bounded in time by {@link receivePatienceMs}, for the response that never goes quiet and
 * never ends. That one fails like a dropped connection: what arrived is kept and the next attempt
 * goes on from it.
 */
export async function receiveBlob(
    target: BlobTarget,
    input: {
        sink: Writable;
        from: number;
        /** The length of the whole file, as it was announced. Nothing past it is written. */
        limit: number;
        onProgress: BlobProgress;
        signal: AbortSignal;
        /** How long this attempt may take, for a test that cannot wait out the real answer. */
        patienceMs?: (remaining: number) => number;
    },
): Promise<{ status: number; wrote: number }> {
    const limit = Number.isSafeInteger(input.limit) && input.limit >= 0 ? input.limit : 0;
    const request = open(target, {
        method: "GET",
        headers: input.from > 0 ? { range: `bytes=${input.from}-` } : {},
    });

    return new Promise<{ status: number; wrote: number }>((settle, fail) => {
        let wrote = input.from;
        const stop = (): void => {
            request.destroy(new BlobRequestFailed("this transfer was stopped"));
        };
        input.signal.addEventListener("abort", stop, { once: true });
        const deadline = setTimeout(() => {
            request.destroy(new BlobRequestFailed("that file is arriving too slowly to finish"));
        }, (input.patienceMs ?? receivePatienceMs)(limit - input.from));
        deadline.unref?.();
        const finish = (): void => {
            clearTimeout(deadline);
            input.signal.removeEventListener("abort", stop);
        };

        request.on("error", (cause: Error) => {
            finish();
            fail(cause);
        });
        request.setTimeout(IDLE_MS, () => {
            request.destroy(new BlobRequestFailed("that server stopped answering"));
        });
        request.on("response", (response: IncomingMessage) => {
            if (response.statusCode !== 200 && response.statusCode !== 206) {
                response.resume();
                finish();
                settle({ status: response.statusCode ?? 0, wrote });
                return;
            }
            // Hanging up on a response partway through makes it report that it was cut short, and
            // a report nobody listens for is thrown. Every way this ends is already accounted for
            // below, so this one is heard and dropped.
            response.on("error", () => undefined);
            // Said up front by a server that knows how much it is about to send, and then there is
            // no reason to read any of it first.
            const declared = count(response.headers["content-length"]);
            if (declared !== undefined && input.from + declared > limit) {
                finish();
                request.destroy();
                fail(new BlobOverrun(limit));
                return;
            }
            // ⚠ Counted by a stream in the middle, for the reason `sendBlob` gives, and for one
            // more: this is the only place a piece can be turned away before it is written.
            const held = new Transform({
                transform(chunk: Buffer, _encoding, done): void {
                    if (wrote + chunk.length > limit) {
                        done(new BlobOverrun(limit));
                        return;
                    }
                    wrote += chunk.length;
                    input.onProgress(wrote);
                    done(null, chunk);
                },
            });
            // ⚠ The sink is deliberately left open. This ends whenever the server runs out of
            // patience with a file that is still being written, and the next attempt appends to
            // the same handle rather than truncating what is already there.
            pipeline(response, held, input.sink, { end: false })
                .then(() => {
                    finish();
                    settle({ status: response.statusCode ?? 0, wrote });
                })
                .catch((cause: unknown) => {
                    finish();
                    // The pipeline has let go of the response, and the connection behind it is
                    // still one a server may be pouring into. Closed here, so that turning a file
                    // away is also the end of listening to it.
                    request.destroy();
                    fail(cause instanceof Error ? cause : new BlobRequestFailed(String(cause)));
                });
        });
        request.end();
    });
}

/* ------------------------------------------------------------------------------ the request */

function open(
    target: BlobTarget,
    input: { method: string; query?: string; headers?: Record<string, string> },
): ReturnType<typeof https.request> {
    const endpoint = endpointOf(target.authUrl);
    if (endpoint === null) {
        throw new BlobRequestFailed(`${target.authUrl} is not an address this build understands`);
    }
    const path =
        `/api/team/v1/blobs/${encodeURIComponent(target.project)}/${encodeURIComponent(target.transferId)}`
        + (input.query ?? "");

    const settings: https.RequestOptions & tls.ConnectionOptions = {
        host: endpoint.host,
        port: endpoint.port,
        path,
        method: input.method,
        headers: {
            authorization: `Bearer ${target.token}`,
            "nl-instance": target.instance,
            ...(input.headers ?? {}),
        },
        // The same three lines as every other request Studio makes to a Team server, and for the
        // same reason: this is the connection whose certificate an author compared once.
        rejectUnauthorized: true,
        ca: trustedCertificates(target.userDataDir),
        ALPNProtocols: ["http/1.1"],
        servername:
            /^[\d.]+$/.test(endpoint.host) || endpoint.host.includes(":") ? undefined : endpoint.host,
        agent: false,
    };
    return https.request(settings);
}

/** One request whose answer is short. Used for reserve, describe, drop and the end of an append. */
async function exchange(
    target: BlobTarget,
    input: {
        method: string;
        query?: string;
        headers?: Record<string, string>;
        body?: Readable;
        signal?: AbortSignal;
    },
): Promise<BlobAnswer> {
    const request = open(target, input);

    return new Promise<BlobAnswer>((settle, fail) => {
        const stop = (): void => {
            request.destroy(new BlobRequestFailed("this transfer was stopped"));
        };
        input.signal?.addEventListener("abort", stop, { once: true });
        const finish = (): void => {
            input.signal?.removeEventListener("abort", stop);
        };

        request.on("error", (cause: Error) => {
            finish();
            fail(cause);
        });
        request.setTimeout(IDLE_MS, () => {
            request.destroy(new BlobRequestFailed("that server stopped answering"));
        });
        request.on("response", (response: IncomingMessage) => {
            let body = "";
            response.setEncoding("utf-8");
            response.on("data", (piece: string) => {
                // Bounded because these answers are a sentence and a couple of numbers. A server
                // answering something enormous here is one this build has no business reading.
                if (body.length < 8192) {
                    body += piece;
                }
            });
            response.on("end", () => {
                finish();
                settle({ status: response.statusCode ?? 0, headers: response.headers, body });
            });
        });

        if (input.body === undefined) {
            request.end();
            return;
        }
        pipeline(input.body, request).catch((cause: unknown) => {
            // A pipeline that fails after the response arrived has already settled this promise,
            // and a rejection here would be unhandled. Rejecting twice is harmless.
            finish();
            fail(cause instanceof Error ? cause : new BlobRequestFailed(String(cause)));
        });
    });
}

/** The sentence a server put in a refusal, or the status if it did not put one. */
export function sentenceIn(answer: BlobAnswer): string {
    try {
        const read = JSON.parse(answer.body) as { error?: unknown };
        if (typeof read.error === "string" && read.error !== "") {
            return read.error;
        }
    } catch {
        // Not JSON. The status is the whole of what is known.
    }
    return `that server answered ${answer.status}`;
}

/** A number a refusal carried, for the one refusal that names a figure. */
export function figureIn(answer: BlobAnswer, name: string): number | undefined {
    try {
        const read = JSON.parse(answer.body) as Record<string, unknown>;
        const value = read[name];
        return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

function single(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

function count(value: string | string[] | undefined): number | undefined {
    const text = single(value);
    return text !== undefined && /^\d{1,16}$/.test(text) ? Number(text) : undefined;
}
