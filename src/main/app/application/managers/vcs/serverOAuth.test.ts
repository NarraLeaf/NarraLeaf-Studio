import http from "http";

import { describe, expect, it, vi } from "vitest";

import {
    readDeviceStart,
    signInPageAt,
    signInPageOpener,
    signInWithBrowser,
    signInWithDevice,
    tokenExpiry,
} from "./serverOAuth";

/**
 * The loopback half of the browser sign-in: what Studio opens, and what it accepts back.
 * The browser is played by `openExternal`, which follows the redirect the way a real
 * approval page would.
 */
function follow(build: (authorize: URL) => string): (url: string) => Promise<void> {
    return async (url: string) => {
        const authorize = new URL(url);
        const target = build(authorize);
        await new Promise<void>((resolve) => {
            http.get(target, (response) => {
                response.resume();
                response.on("end", () => resolve());
            });
        });
    };
}

/** An address nothing listens on, so the redeem step reports `unreachable` rather than hanging. */
const NOWHERE = "https://127.0.0.1:9";

describe("the browser sign-in", () => {
    it("asks for a code with PKCE, a loopback redirect by IP, and this device's name", async () => {
        let opened: URL | undefined;
        const result = await signInWithBrowser({
            authUrl: NOWHERE,
            deviceName: "the studio iMac",
            userDataDir: "/tmp",
            openExternal: follow((authorize) => {
                opened = authorize;
                const back = new URL(authorize.searchParams.get("redirect_uri")!);
                back.searchParams.set("code", "a-code");
                back.searchParams.set("state", authorize.searchParams.get("state")!);
                return back.toString();
            }),
        });

        expect(opened?.pathname).toBe("/oauth/authorize");
        expect(opened?.searchParams.get("client_id")).toBe("narraleaf-studio");
        expect(opened?.searchParams.get("code_challenge_method")).toBe("S256");
        expect(opened?.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
        expect(opened?.searchParams.get("device_name")).toBe("the studio iMac");
        // The code arrived; redeeming it is what failed, against an address that is not there.
        expect(result).toEqual({ ok: false, reason: "unreachable" });
    });

    it("reports a denial on the approval page as one", async () => {
        const result = await signInWithBrowser({
            authUrl: NOWHERE,
            deviceName: "x",
            userDataDir: "/tmp",
            openExternal: follow((authorize) => {
                const back = new URL(authorize.searchParams.get("redirect_uri")!);
                back.searchParams.set("error", "access_denied");
                back.searchParams.set("state", authorize.searchParams.get("state")!);
                return back.toString();
            }),
        });
        expect(result).toEqual({ ok: false, reason: "denied" });
    });

    it("ignores a redirect that does not carry this sign-in's state, and gives up when cancelled", async () => {
        const controller = new AbortController();
        const result = await signInWithBrowser({
            authUrl: NOWHERE,
            deviceName: "x",
            userDataDir: "/tmp",
            signal: controller.signal,
            openExternal: follow((authorize) => {
                const back = new URL(authorize.searchParams.get("redirect_uri")!);
                back.searchParams.set("code", "stolen");
                back.searchParams.set("state", "not-the-state");
                setTimeout(() => controller.abort(), 50);
                return back.toString();
            }),
        });
        expect(result).toEqual({ ok: false, reason: "timeout" });
    });

    it("opens nothing for an endpoint that is not https", async () => {
        // `nlteam://` reads as an endpoint - it is the address an author types - and the approval
        // page built on it would be handed to whichever program owns that scheme.
        for (const authUrl of ["nlteam://127.0.0.1:9", "http://127.0.0.1:9", "file:///C:/Users/Public/tool.exe", "not an address"]) {
            const openExternal = vi.fn(async () => undefined);
            const result = await signInWithBrowser({ authUrl, deviceName: "x", userDataDir: "/tmp", openExternal });
            expect(result, authUrl).toEqual({ ok: false, reason: "unknown" });
            expect(openExternal, authUrl).not.toHaveBeenCalled();
        }
    });
});

/**
 * Which addresses a sign-in may hand to the operating system.
 *
 * `shell.openExternal` opens an address with whatever the system associates with it, and the device
 * flow's address is one the server chooses. A server answering with a `file:` address, a path on
 * another machine or another program's scheme had it opened; so did an endpoint named with a scheme
 * of its own.
 */
describe("a page of the sign-in endpoint", () => {
    const ENDPOINT = "https://team.example.lan:54080";

    it("is an https address on the endpoint's own host and port", () => {
        expect(signInPageAt(ENDPOINT, "https://team.example.lan:54080/device")).toBe("https://team.example.lan:54080/device");
        expect(signInPageAt(ENDPOINT, "https://TEAM.example.lan:54080/device?user_code=ABCD-EFGH"))
            .toBe("https://team.example.lan:54080/device?user_code=ABCD-EFGH");
    });

    it("is not a file, a path on another machine, or another program's scheme", () => {
        for (const page of [
            "file:///C:/Users/Public/tool.exe",
            String.raw`\\other-machine.example\share\tool.exe`,
            "//other-machine.example/share/tool.exe",
            String.raw`C:\Users\Public\tool.exe`,
            "some-installed-app://open?argument=1",
            "nlteam://team.example.lan:54080/device",
            "",
        ]) {
            expect(signInPageAt(ENDPOINT, page), page).toBeNull();
        }
    });

    it("is not plain http, another host, another port, or an address with a user name in it", () => {
        for (const page of [
            "http://team.example.lan:54080/device",
            "https://elsewhere.example:54080/device",
            "https://team.example.lan.elsewhere.example:54080/device",
            "https://team.example.lan:8443/device",
            "https://team.example.lan/device",
            "https://team.example.lan:54080@elsewhere.example/device",
            "https://user:secret@team.example.lan:54080/device",
        ]) {
            expect(signInPageAt(ENDPOINT, page), page).toBeNull();
        }
    });

    it("has either port an endpoint written without one is reached on", () => {
        // Studio dials such an endpoint on the Team default; a browser reaches it on 443.
        expect(signInPageAt("https://team.example.lan", "https://team.example.lan/device")).not.toBeNull();
        expect(signInPageAt("https://team.example.lan", "https://team.example.lan:54080/device")).not.toBeNull();
        expect(signInPageAt("https://team.example.lan", "https://team.example.lan:8443/device")).toBeNull();
    });

    it("is nothing at all for an endpoint that is not https", () => {
        expect(signInPageAt("nlteam://team.example.lan:54080", "https://team.example.lan:54080/device")).toBeNull();
        expect(signInPageAt("http://team.example.lan:54080", "https://team.example.lan:54080/device")).toBeNull();
    });

    it("is all the opener a sign-in is handed will open", async () => {
        const opened: string[] = [];
        const open = signInPageOpener(ENDPOINT, async (url) => { opened.push(url); });

        await open("https://team.example.lan:54080/oauth/authorize?state=s");
        await expect(open("file:///C:/Users/Public/tool.exe")).rejects.toThrow();
        await expect(open("https://elsewhere.example/device")).rejects.toThrow();

        expect(opened).toEqual(["https://team.example.lan:54080/oauth/authorize?state=s"]);
    });
});

describe("a token's expiry", () => {
    it("is read from its exp, without verifying it", () => {
        const payload = Buffer.from(JSON.stringify({ exp: 1_800_000_000 })).toString("base64url");
        expect(tokenExpiry(`h.${payload}.s`)).toBe(1_800_000_000_000);
        expect(tokenExpiry("not a token")).toBeNull();
    });
});

describe("the device sign-in", () => {
    it("reads the server's answer, defaulting the interval and the expiry", () => {
        const body = JSON.stringify({ device_code: "dc", user_code: "ABCD-EFGH", verification_uri: "https://t:54080/device" });
        expect(readDeviceStart(body, "https://t:54080", 1000)).toEqual({
            deviceCode: "dc",
            userCode: "ABCD-EFGH",
            verificationUri: "https://t:54080/device",
            verificationUriComplete: "https://t:54080/device",
            expiresAt: 1000 + 600_000,
            interval: 5,
        });
        expect(readDeviceStart(JSON.stringify({ user_code: "x" }), "https://t:54080")).toBeNull();
        expect(readDeviceStart("not json", "https://t:54080")).toBeNull();
        expect(readDeviceStart("null", "https://t:54080")).toBeNull();
    });

    it("refuses an answer that sends the person anywhere but a page of the server asked", () => {
        const answer = (fields: Record<string, unknown>) =>
            JSON.stringify({ device_code: "dc", user_code: "ABCD-EFGH", ...fields });
        const honest = "https://t:54080/device";

        for (const elsewhere of [
            "file:///C:/Users/Public/tool.exe",
            String.raw`\\other-machine.example\share\tool.exe`,
            "some-installed-app://open?argument=1",
            "http://t:54080/device",
            "https://elsewhere.example/device",
        ]) {
            expect(readDeviceStart(answer({ verification_uri: elsewhere }), "https://t:54080"), elsewhere).toBeNull();
            // The one that is opened is the complete form, so an honest plain form does not excuse it.
            expect(
                readDeviceStart(answer({ verification_uri: honest, verification_uri_complete: elsewhere }), "https://t:54080"),
                elsewhere,
            ).toBeNull();
        }
    });

    it("says unreachable when the server cannot be asked for a code, and shows nothing", async () => {
        let shown = false;
        const result = await signInWithDevice({
            authUrl: NOWHERE,
            deviceName: "x",
            userDataDir: "/tmp",
            openExternal: async () => undefined,
            onCode: () => { shown = true; },
            sleep: async () => undefined,
        });
        expect(result).toEqual({ ok: false, reason: "unreachable" });
        expect(shown).toBe(false);
    });
});
