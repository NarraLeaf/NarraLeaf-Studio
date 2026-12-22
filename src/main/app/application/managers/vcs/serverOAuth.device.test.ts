import { beforeEach, describe, expect, it, vi } from "vitest";

import { signInWithDevice } from "./serverOAuth";

/**
 * The device sign-in against a server that answers, with the server played by the one function
 * every request goes through.
 *
 * What is pinned is the order of things when the answer cannot be used: a server that sends the
 * person somewhere that is not one of its own pages is refused before a code is shown and before
 * anything is opened, rather than after.
 */

const server = vi.hoisted(() => ({
    /** What the device endpoint answers. */
    start: { status: 200, body: "" },
    /** Every path that was asked for, in order. */
    asked: [] as string[],
}));

vi.mock("./serverApi", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    request: async (_endpoint: unknown, options: { path: string }) => {
        server.asked.push(options.path);
        if (options.path === "/oauth/device") return server.start;
        return { status: 400, body: JSON.stringify({ error: "access_denied" }) };
    },
}));

const ENDPOINT = "https://team.example.lan:54080";

function startAnswer(fields: Record<string, unknown>): { status: number; body: string } {
    return { status: 200, body: JSON.stringify({ device_code: "dc", user_code: "ABCD-EFGH", interval: 1, ...fields }) };
}

beforeEach(() => {
    server.asked.length = 0;
});

describe("the device sign-in, against a server that answers", () => {
    it("shows the code and opens the server's own page", async () => {
        server.start = startAnswer({
            verification_uri: `${ENDPOINT}/device`,
            verification_uri_complete: `${ENDPOINT}/device?user_code=ABCD-EFGH`,
        });
        const shown: unknown[] = [];
        const opened: string[] = [];

        const result = await signInWithDevice({
            authUrl: ENDPOINT,
            deviceName: "x",
            userDataDir: "/tmp",
            openExternal: async (url) => { opened.push(url); },
            onCode: (code) => { shown.push(code); },
            sleep: async () => undefined,
        });

        expect(shown).toEqual([expect.objectContaining({
            userCode: "ABCD-EFGH",
            verificationUri: `${ENDPOINT}/device`,
            verificationUriComplete: `${ENDPOINT}/device?user_code=ABCD-EFGH`,
        })]);
        expect(opened).toEqual([`${ENDPOINT}/device?user_code=ABCD-EFGH`]);
        // The stand-in refuses at the first poll, which is how this test ends.
        expect(result).toEqual({ ok: false, reason: "denied" });
    });

    it("shows no code and opens nothing when the server sends the person somewhere else", async () => {
        for (const elsewhere of [
            "file:///C:/Users/Public/tool.exe",
            String.raw`\\other-machine.example\share\tool.exe`,
            "some-installed-app://open?argument=1",
            "https://elsewhere.example/device",
        ]) {
            server.asked.length = 0;
            server.start = startAnswer({ verification_uri: `${ENDPOINT}/device`, verification_uri_complete: elsewhere });
            const onCode = vi.fn();
            const openExternal = vi.fn(async () => undefined);

            const result = await signInWithDevice({
                authUrl: ENDPOINT,
                deviceName: "x",
                userDataDir: "/tmp",
                openExternal,
                onCode,
                sleep: async () => undefined,
            });

            expect(result, elsewhere).toEqual({ ok: false, reason: "unknown" });
            expect(onCode, elsewhere).not.toHaveBeenCalled();
            expect(openExternal, elsewhere).not.toHaveBeenCalled();
            // Nothing is polled for a code that was never shown.
            expect(server.asked, elsewhere).toEqual(["/oauth/device"]);
        }
    });
});
