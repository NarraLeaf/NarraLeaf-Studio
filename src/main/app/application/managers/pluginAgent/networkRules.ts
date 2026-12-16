/**
 * The rules a plugin agent's request is checked against, as pure functions.
 *
 * Everything here answers a question about a value a renderer sent, so it is written to be called
 * with untrusted input and to answer a sentence a plugin author can act on. Kept apart from the
 * manager that sends the request so each rule is testable on its own.
 *
 * Comments in English per project convention.
 */

import { isLoopbackAddress } from "@shared/utils/ownLoopbackGuard";

/** How a request's name says where it goes: `scheme://host[:port]`, no path, no query. */
export function originOf(url: URL): string {
    return url.origin;
}

/**
 * Whether an address is one this machine serves itself. A name counts when any address it resolves
 * to is loopback, because a name is not the destination.
 */
export async function isLoopbackHost(hostname: string, lookup: (hostname: string) => Promise<readonly string[]>): Promise<boolean> {
    const host = hostname.replace(/^\[|\]$/g, "");
    const literal = host.includes(":") || /^\d+(\.\d+){3}$/.test(host);
    if (literal) {
        return isLoopbackAddress(host);
    }
    try {
        const addresses = await lookup(host);
        return addresses.some(isLoopbackAddress);
    } catch {
        // A name that will not resolve is not known to be local; the request will fail anyway.
        return false;
    }
}

/**
 * What is wrong with a request's address, or null when it may be sent.
 *
 * - Only http and https. Plain http is allowed: a model server on this machine and a forwarding
 *   service on the local network both speak it. The author is warned in the confirmation window
 *   when an address is plain http and not on this machine, because the key travels in the clear.
 * - No credentials in the address: they would be sent to whatever the URL names, unprompted.
 * - The address is checked against Studio's own ports by the caller, which knows them.
 */
export async function requestUrlRefusal(url: URL): Promise<string | null> {
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        return `A request may only be sent over http or https, not "${url.protocol}".`;
    }
    if (url.username || url.password) {
        return "An address may not carry a user name or password; use a sealed secret instead.";
    }
    return null;
}

/**
 * Whether a request to this address travels unencrypted over a network.
 *
 * Plain http to this machine stays on it, so only an address reachable from elsewhere counts.
 * The answer is for the confirmation window, not a rule: the author decides, knowing this.
 */
export async function isPlainHttpOffMachine(
    url: URL,
    lookup: (hostname: string) => Promise<readonly string[]>,
): Promise<boolean> {
    return url.protocol === "http:" && !(await isLoopbackHost(url.hostname, lookup));
}

/** Header names a request may never carry: the ones that decide where or as whom it is sent. */
const REFUSED_REQUEST_HEADERS = new Set([
    "host",
    "content-length",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "upgrade",
    "te",
    "trailer",
    "proxy-authorization",
    "cookie",
]);

/**
 * The header names main knows authenticate a request. Stripped whatever their value, before main
 * adds its own.
 *
 * A provider that authenticates by some other header is the limit of this: a header outside the
 * list is sent as the plugin gave it. That costs nothing of the author's - the request still goes
 * only to an address the author allowed, and the author's own credential is still only ever in
 * the header the plugin named.
 */
const AUTHENTICATION_HEADERS = new Set([
    "authorization",
    "proxy-authentication-info",
    "www-authenticate",
    "x-api-key",
    "api-key",
    "x-auth-token",
    "x-authorization",
]);

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** A header value may hold any printable character; a line break would start a second header. */
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;

/**
 * The headers a plugin asked for, with the ones that must never cross removed.
 *
 * An authentication header is dropped silently rather than refused: an SDK hands its own key in one
 * and main replaces it, so the request that goes out is authenticated by main and by nothing else.
 * The rest are refused, because silently dropping `host` would send a request somewhere other than
 * where the plugin thinks it is going.
 */
export function requestHeadersRefusal(headers: Readonly<Record<string, string>> | undefined): string | null {
    for (const [name, value] of Object.entries(headers ?? {})) {
        const lower = name.trim().toLowerCase();
        if (AUTHENTICATION_HEADERS.has(lower)) {
            continue;
        }
        if (!HEADER_NAME.test(name)) {
            return `"${name}" is not a header name.`;
        }
        if (typeof value !== "string" || !HEADER_VALUE.test(value)) {
            return `The value of "${name}" is not a header value.`;
        }
        if (REFUSED_REQUEST_HEADERS.has(lower)) {
            return `A request may not set "${name}".`;
        }
    }
    return null;
}

/** The headers to send: what the plugin asked for, minus the authentication headers listed above. */
export function pluginRequestHeaders(headers: Readonly<Record<string, string>> | undefined): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers ?? {})) {
        if (!AUTHENTICATION_HEADERS.has(name.trim().toLowerCase())) {
            kept[name] = value;
        }
    }
    return kept;
}

/** What is wrong with the header a secret is sent in, or null when it may be used. */
export function credentialHeaderRefusal(header: unknown, prefix: unknown): string | null {
    if (typeof header !== "string" || !HEADER_NAME.test(header)) {
        return "The header a secret is sent in must be a header name.";
    }
    if (REFUSED_REQUEST_HEADERS.has(header.trim().toLowerCase())) {
        return `A secret may not be sent in "${header}".`;
    }
    if (prefix !== undefined && (typeof prefix !== "string" || !HEADER_VALUE.test(prefix))) {
        return "The prefix before a secret must be printable text without a line break.";
    }
    return null;
}

/** A plugin's own id for one request: short, plain, and impossible to confuse with another's. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/** A secret's name, as a plugin asks for it by. */
export const SECRET_NAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/** The most one request may carry. */
export const REQUEST_BODY_MAX_BYTES = 16 * 1024 * 1024;

/** How long a request may take when the plugin names no time: a model answers slowly. */
export const REQUEST_TIMEOUT_DEFAULT_MS = 10 * 60 * 1000;

/** The most time a request may take, however long the plugin asks for. */
export const REQUEST_TIMEOUT_MAX_MS = 30 * 60 * 1000;

/** The most one response may deliver. Past it the body ends with an error. */
export const RESPONSE_BODY_MAX_BYTES = 64 * 1024 * 1024;

/** The time a request is given, inside the two bounds. */
export function requestTimeoutMs(asked: unknown): number {
    if (typeof asked !== "number" || !Number.isFinite(asked) || asked <= 0) {
        return REQUEST_TIMEOUT_DEFAULT_MS;
    }
    return Math.min(REQUEST_TIMEOUT_MAX_MS, Math.max(1000, Math.round(asked)));
}

/**
 * What is wrong with a request's own fields, or null when they may be sent.
 *
 * The address is checked separately ({@link requestUrlRefusal}), because whether it may be sent
 * depends on what the author has allowed and on what this machine is serving.
 */
export function requestShapeRefusal(request: {
    requestId: unknown;
    url: unknown;
    method: unknown;
    headers?: unknown;
    body?: unknown;
    auth?: unknown;
}): string | null {
    if (typeof request.requestId !== "string" || !REQUEST_ID_PATTERN.test(request.requestId)) {
        return "A request needs an id of at most 100 characters, made of letters, digits, dots, dashes and underscores.";
    }
    if (typeof request.url !== "string") {
        return "A request needs an address.";
    }
    try {
        new URL(request.url);
    } catch {
        return "A request needs an absolute address.";
    }
    if (request.method !== "GET" && request.method !== "POST") {
        return "A request may only be a GET or a POST.";
    }
    if (request.body !== undefined) {
        if (request.method !== "POST") {
            return "Only a POST may carry a body.";
        }
        if (typeof request.body !== "string") {
            return "A request body is text.";
        }
        if (Buffer.byteLength(request.body, "utf8") > REQUEST_BODY_MAX_BYTES) {
            return "A request body is at most 16 MB.";
        }
    }
    if (request.headers !== undefined && (typeof request.headers !== "object" || request.headers === null || Array.isArray(request.headers))) {
        return "Request headers are given as names and values.";
    }
    const headers = request.headers as Record<string, unknown> | undefined;
    for (const value of Object.values(headers ?? {})) {
        if (typeof value !== "string") {
            return "A header value is text.";
        }
    }
    const headerRefusal = requestHeadersRefusal(headers as Record<string, string> | undefined);
    if (headerRefusal) {
        return headerRefusal;
    }
    if (request.auth !== undefined) {
        if (typeof request.auth !== "object" || request.auth === null) {
            return "A request's credential is given as a secret name and a header.";
        }
        const auth = request.auth as { secret?: unknown; header?: unknown; prefix?: unknown };
        if (typeof auth.secret !== "string" || !SECRET_NAME_PATTERN.test(auth.secret)) {
            return "A request's credential names a secret by its name.";
        }
        const credentialRefusal = credentialHeaderRefusal(auth.header, auth.prefix);
        if (credentialRefusal) {
            return credentialRefusal;
        }
    }
    return null;
}
