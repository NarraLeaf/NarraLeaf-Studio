/**
 * Signing in to a Team server through the browser, instead of typing a password here.
 *
 * Team is an OAuth 2.0 authorization server for this app (RFC 8252: a native app as a
 * public client). Studio listens on the loopback interface on a port the OS picks, opens
 * the system browser at the server's authorization page, and waits. The person signs in
 * there — or already is — and approves "NarraLeaf Studio on <this device>"; the browser is
 * sent back to the loopback listener with a code, and Studio redeems the code, with the
 * PKCE verifier only it holds, for the same token a password sign-in has always produced
 * plus a refresh token.
 *
 * **Nothing here sees a password.** The browser and the server handle that, and a password
 * manager or a single sign-on the person already has works as it does for any website.
 *
 * The refresh token is what keeps the sign-in alive without asking again: see
 * {@link refreshWithServer}. Both are sealed by `serverTokens` like the token always was.
 */
import { createHash, randomBytes } from "crypto";
import http from "http";
import type { AddressInfo } from "net";

import { endpointOf, request } from "./serverApi";

/** The client id Team knows this app by. */
export const STUDIO_OAUTH_CLIENT_ID = "narraleaf-studio";

/** How long Studio waits for the person to finish in the browser. */
const BROWSER_TIMEOUT_MS = 5 * 60 * 1000;

/** What a browser sign-in came to. */
export type ServerOAuthResult =
    | { ok: true; token: string; refreshToken: string }
    | { ok: false; reason: "denied" | "timeout" | "unreachable" | "refused" | "unknown" };

/** What a refresh came to. `refused` means the device was signed out: ask the person again. */
export type ServerRefreshResult =
    | { ok: true; token: string; refreshToken: string }
    | { ok: false; reason: "refused" | "unreachable" | "unknown" };

export interface ServerOAuthRequest {
    /** The endpoint the discovery document named, e.g. `https://team.example.lan:54080`. */
    authUrl: string;
    /** What the approval page calls this machine. */
    deviceName: string;
    userDataDir: string;
    /** Opens a URL in the system browser. `shell.openExternal` in the app. */
    openExternal: (url: string) => Promise<void>;
    /** Lets a caller stop waiting, when the person cancels in Studio. */
    signal?: AbortSignal;
}

function base64url(bytes: Buffer): string {
    return bytes.toString("base64url");
}

/**
 * A page of a sign-in endpoint, as an address fit to hand to the operating system - or null.
 *
 * ⚠ **Whatever reaches `shell.openExternal` is opened by whatever the system associates with it.**
 * A `file:` address runs the file, a UNC path fetches one from another machine, and a custom scheme
 * starts whichever program registered it. Two of the addresses a sign-in opens are not Studio's
 * own: the device flow is told by the server where to send the person, and the endpoint itself is
 * named by whoever asked for the sign-in. So an address is opened only when it is all of:
 *
 *   - `https:`, on an endpoint that is itself `https:`;
 *   - on the endpoint's own host, with no user name or password in front of it;
 *   - on the endpoint's own port. An endpoint written without a port is dialled by Studio on the
 *     Team default and reached by a browser on 443, so either of those is its port; one written
 *     with a port has exactly that one.
 *
 * The answer is the address as the URL parser spells it, so what is shown and what is opened are
 * the same string.
 */
export function signInPageAt(authUrl: string, page: string): string | null {
    const endpoint = endpointOf(authUrl);
    if (endpoint === null) return null;
    let base: URL;
    let parsed: URL;
    try {
        base = new URL(authUrl.trim());
        parsed = new URL(page.trim());
    } catch {
        return null;
    }
    if (base.protocol !== "https:" || parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    // Both read by the same parser, so two spellings of one host compare as one.
    if (parsed.hostname === "" || parsed.hostname !== base.hostname) return null;
    const port = parsed.port === "" ? 443 : Number(parsed.port);
    const browsed = base.port === "" ? 443 : Number(base.port);
    if (port !== browsed && port !== endpoint.port) return null;
    return parsed.toString();
}

/**
 * `open`, held to the pages of one sign-in endpoint.
 *
 * What a sign-in flow is handed in place of `shell.openExternal`, so that no address reaches the
 * operating system on a server's word alone - see {@link signInPageAt}. A refusal is thrown, which
 * both flows already read as "the page could not be opened".
 */
export function signInPageOpener(
    authUrl: string,
    open: (url: string) => Promise<void>,
): (url: string) => Promise<void> {
    return async (url: string) => {
        const page = signInPageAt(authUrl, url);
        if (page === null) throw new Error("That address is not a page of the server being signed in to.");
        await open(page);
    };
}

/** The page the browser lands on once it has handed the code back. Plain, and in both languages. */
function landingPage(ok: boolean): string {
    const zh = ok ? "已完成登录，请回到 NarraLeaf Studio。" : "登录没有完成，请回到 NarraLeaf Studio 重试。";
    const en = ok ? "Signed in. You can go back to NarraLeaf Studio." : "The sign-in did not finish. Go back to NarraLeaf Studio and try again.";
    return `<!doctype html><meta charset="utf-8"><title>NarraLeaf Studio</title>`
        + `<body style="font:15px system-ui;background:#0f1115;color:#eef1f5;display:grid;place-items:center;height:100vh;margin:0">`
        + `<div style="text-align:center"><p>${zh}</p><p style="color:#9aa3ae">${en}</p></div>`;
}

/**
 * The sign-in waiting for its redirect, as something a callback address can be handed to.
 *
 * Set while {@link awaitRedirect} waits and cleared when it stops. The loopback redirect is
 * the usual way back, but a browser can fail to reach it - a proxy, a blocked port, an
 * extension - and then the address it was sent to is still sitting in its address bar. That
 * address is the same answer, so it is taken here and checked exactly as the listener would.
 */
let deliverCallback: ((url: URL) => "accepted" | "mismatch") | null = null;

/** Hand a callback address over by hand. See {@link deliverCallback}. */
export function completeBrowserSignIn(callbackUrl: string): "accepted" | "mismatch" | "none" {
    if (deliverCallback === null) return "none";
    let url: URL;
    try {
        url = new URL(callbackUrl.trim());
    } catch {
        return "mismatch";
    }
    return deliverCallback(url);
}

/** Wait for one redirect to the loopback listener, then stop listening. */
function awaitRedirect(
    server: http.Server,
    state: string,
    signal: AbortSignal | undefined,
): Promise<{ code: string } | { error: "denied" | "timeout" | "unknown" }> {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value: { code: string } | { error: "denied" | "timeout" | "unknown" }): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (deliverCallback === deliver) deliverCallback = null;
            // Let the landing page reach the browser before the socket goes.
            setTimeout(() => server.close(), 200);
            resolve(value);
        };
        const timer = setTimeout(() => finish({ error: "timeout" }), BROWSER_TIMEOUT_MS);
        signal?.addEventListener("abort", () => finish({ error: "timeout" }), { once: true });
        // The same checks as the listener's, for an address pasted by hand. Only an address that
        // carries this sign-in's state ends the wait: anything else leaves it waiting.
        const deliver = (url: URL): "accepted" | "mismatch" => {
            if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) return "mismatch";
            const code = url.searchParams.get("code");
            if (code !== null && code !== "") finish({ code });
            else finish({ error: url.searchParams.get("error") === "access_denied" ? "denied" : "unknown" });
            return "accepted";
        };
        deliverCallback = deliver;
        server.on("request", (incoming, response) => {
            const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
            if (url.pathname !== "/callback") {
                response.writeHead(404).end();
                return;
            }
            // A redirect that does not carry the state this sign-in made is not this
            // sign-in's answer — another page on this machine guessing the port.
            if (url.searchParams.get("state") !== state) {
                response.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(landingPage(false));
                return;
            }
            const code = url.searchParams.get("code");
            const ok = code !== null && code !== "";
            response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(landingPage(ok));
            if (ok) finish({ code });
            else finish({ error: url.searchParams.get("error") === "access_denied" ? "denied" : "unknown" });
        });
    });
}

/** Read a token response, or null when it is not one. */
function readTokens(body: string): { token: string; refreshToken: string } | null {
    try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed !== "object" || parsed === null) return null;
        const { access_token: token, refresh_token: refreshToken } = parsed as Record<string, unknown>;
        return typeof token === "string" && token !== "" && typeof refreshToken === "string" && refreshToken !== ""
            ? { token, refreshToken }
            : null;
    } catch {
        return null;
    }
}

/** POST to the token endpoint, as JSON (Team reads either JSON or a form). */
async function askTokenEndpoint(
    authUrl: string,
    userDataDir: string,
    fields: Record<string, string>,
): Promise<{ status: number; body: string } | "unreachable" | "unknown"> {
    const endpoint = endpointOf(authUrl);
    if (endpoint === null) return "unknown";
    try {
        return await request(endpoint, {
            method: "POST",
            path: "/oauth/token",
            userDataDir,
            body: JSON.stringify({ client_id: STUDIO_OAUTH_CLIENT_ID, ...fields }),
        });
    } catch {
        return "unreachable";
    }
}

/**
 * Sign in through the browser: listen, open, wait, redeem.
 *
 * The listener is on 127.0.0.1 by IP and on a port the OS chose, and it is closed as soon
 * as one redirect has arrived or the wait is over — it answers nothing else meanwhile.
 */
export async function signInWithBrowser(input: ServerOAuthRequest): Promise<ServerOAuthResult> {
    // Settled before anything listens: an endpoint whose approval page could not be opened - one
    // that is not `https:`, most of all - is not one to wait five minutes on a redirect from.
    try {
        if (signInPageAt(input.authUrl, new URL("/oauth/authorize", input.authUrl).toString()) === null) {
            return { ok: false, reason: "unknown" };
        }
    } catch {
        return { ok: false, reason: "unknown" };
    }

    const verifier = base64url(randomBytes(32));
    const challenge = base64url(createHash("sha256").update(verifier).digest());
    const state = base64url(randomBytes(16));

    const server = http.createServer();
    try {
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, "127.0.0.1", () => resolve());
        });
    } catch {
        return { ok: false, reason: "unknown" };
    }
    const port = (server.address() as AddressInfo).port;
    const redirectUri = `http://127.0.0.1:${port}/callback`;

    const authorize = new URL("/oauth/authorize", input.authUrl);
    authorize.search = new URLSearchParams({
        client_id: STUDIO_OAUTH_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        device_name: input.deviceName,
    }).toString();

    const waiting = awaitRedirect(server, state, input.signal);
    try {
        await input.openExternal(authorize.toString());
    } catch {
        server.close();
        return { ok: false, reason: "unknown" };
    }
    const redirect = await waiting;
    if ("error" in redirect) return { ok: false, reason: redirect.error };

    const answer = await askTokenEndpoint(input.authUrl, input.userDataDir, {
        grant_type: "authorization_code",
        code: redirect.code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
    });
    if (answer === "unreachable" || answer === "unknown") return { ok: false, reason: answer };
    if (answer.status === 400 || answer.status === 401) return { ok: false, reason: "refused" };
    if (answer.status !== 200) return { ok: false, reason: "unknown" };
    const tokens = readTokens(answer.body);
    return tokens === null ? { ok: false, reason: "unknown" } : { ok: true, ...tokens };
}

/** What the person types, and where, for a device sign-in (RFC 8628). */
export interface ServerDeviceCode {
    userCode: string;
    verificationUri: string;
    /** The same page with the code already filled in. */
    verificationUriComplete: string;
    /** When the code stops working, in milliseconds since the epoch. */
    expiresAt: number;
}

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

/**
 * Read the device endpoint's answer, or null when it is not one.
 *
 * ⚠ **The two addresses in it are the server's choice, and one of them is opened.** Both have to
 * be pages of the endpoint that was asked - see {@link signInPageAt} - or the whole answer is
 * refused: a code shown beside an address Studio will not open is a sign-in nobody can finish, and
 * a server that names a file, another machine or another program's scheme here is not one to show
 * a code for.
 */
export function readDeviceStart(
    body: string,
    authUrl: string,
    now = Date.now(),
): (ServerDeviceCode & { deviceCode: string; interval: number }) | null {
    try {
        const parsed = JSON.parse(body) as Record<string, unknown> | null;
        if (typeof parsed !== "object" || parsed === null) return null;
        const { device_code, user_code, verification_uri, verification_uri_complete, expires_in, interval } = parsed;
        if (typeof device_code !== "string" || typeof user_code !== "string" || typeof verification_uri !== "string") return null;
        const page = signInPageAt(authUrl, verification_uri);
        const complete = typeof verification_uri_complete === "string"
            ? signInPageAt(authUrl, verification_uri_complete)
            : page;
        if (page === null || complete === null) return null;
        return {
            deviceCode: device_code,
            userCode: user_code,
            verificationUri: page,
            verificationUriComplete: complete,
            expiresAt: now + (typeof expires_in === "number" ? expires_in : 600) * 1000,
            interval: typeof interval === "number" && interval > 0 ? interval : 5,
        };
    } catch {
        return null;
    }
}

/**
 * Sign in with a device code: for a machine whose browser cannot reach the loopback listener -
 * a remote desktop, a locked-down proxy - or a person who would rather approve on their phone.
 *
 * Asks the server for a code, hands it to `onCode` so the screen can show it, opens the page, and
 * polls the token endpoint at the interval the server asked for until the person approves, refuses,
 * or the code runs out. Nothing listens locally.
 */
export async function signInWithDevice(
    input: ServerOAuthRequest & { onCode: (code: ServerDeviceCode) => void; sleep?: (ms: number) => Promise<void> },
): Promise<ServerOAuthResult> {
    const endpoint = endpointOf(input.authUrl);
    if (endpoint === null) return { ok: false, reason: "unknown" };
    let started: ReturnType<typeof readDeviceStart>;
    try {
        const answer = await request(endpoint, {
            method: "POST",
            path: "/oauth/device",
            userDataDir: input.userDataDir,
            body: JSON.stringify({ client_id: STUDIO_OAUTH_CLIENT_ID, device_name: input.deviceName }),
        });
        if (answer.status !== 200) return { ok: false, reason: "refused" };
        started = readDeviceStart(answer.body, input.authUrl);
    } catch {
        return { ok: false, reason: "unreachable" };
    }
    if (started === null) return { ok: false, reason: "unknown" };
    const { deviceCode, interval, ...shown } = started;
    input.onCode(shown);
    void input.openExternal(shown.verificationUriComplete).catch(() => undefined);

    const sleep = input.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
    let wait = interval * 1000;
    while (Date.now() < shown.expiresAt) {
        await sleep(wait);
        if (input.signal?.aborted) return { ok: false, reason: "timeout" };
        const answer = await askTokenEndpoint(input.authUrl, input.userDataDir, { grant_type: DEVICE_GRANT, device_code: deviceCode });
        if (answer === "unreachable") continue;
        if (answer === "unknown") return { ok: false, reason: "unknown" };
        if (answer.status === 200) {
            const tokens = readTokens(answer.body);
            return tokens === null ? { ok: false, reason: "unknown" } : { ok: true, ...tokens };
        }
        let error = "";
        try {
            error = String((JSON.parse(answer.body) as { error?: unknown }).error ?? "");
        } catch {
            // Not JSON: treated as a refusal below.
        }
        if (error === "authorization_pending") continue;
        if (error === "slow_down") {
            wait += 5000;
            continue;
        }
        if (error === "access_denied") return { ok: false, reason: "denied" };
        if (error === "expired_token") return { ok: false, reason: "timeout" };
        return { ok: false, reason: "refused" };
    }
    return { ok: false, reason: "timeout" };
}

/**
 * Trade a refresh token for a fresh token and the next refresh token.
 *
 * The refresh token is single-use: the one passed in is spent whether or not the answer
 * is read, so the caller stores what comes back before anything else.
 */
export async function refreshWithServer(input: {
    authUrl: string;
    refreshToken: string;
    userDataDir: string;
}): Promise<ServerRefreshResult> {
    const answer = await askTokenEndpoint(input.authUrl, input.userDataDir, {
        grant_type: "refresh_token",
        refresh_token: input.refreshToken,
    });
    if (answer === "unreachable" || answer === "unknown") return { ok: false, reason: answer };
    if (answer.status === 400 || answer.status === 401) return { ok: false, reason: "refused" };
    if (answer.status !== 200) return { ok: false, reason: "unknown" };
    const tokens = readTokens(answer.body);
    return tokens === null ? { ok: false, reason: "unknown" } : { ok: true, ...tokens };
}

/** When a token expires, in milliseconds, read from its `exp` without verifying it. */
export function tokenExpiry(token: string): number | null {
    const payload = token.split(".")[1];
    if (payload === undefined) return null;
    try {
        const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
        const exp = typeof claims === "object" && claims !== null ? (claims as { exp?: unknown }).exp : undefined;
        return typeof exp === "number" ? exp * 1000 : null;
    } catch {
        return null;
    }
}
