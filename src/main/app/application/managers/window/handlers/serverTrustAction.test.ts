import { describe, expect, it, vi } from "vitest";

import type { ServerTrustPromptProps, ServerTrustPromptResult } from "@shared/types/serverTrust";
import type { VcsServerAuthority, VcsServerProbe } from "@shared/types/vcs";
import { WINDOW_SERVER_OFF_LIMITS_CODE, WindowAppType } from "@shared/types/window";

import { AuthorityTrustRequests, type AuthorityTrustRequest } from "../../vcs/authorityTrustRequests";
import { ServerTrustPromptHandler } from "./serverTrustAction";

/**
 * What the trust window is raised on, and for whom.
 *
 * The window asks one question - is this server's authority trusted? - and a yes installs a root
 * certificate. The handler used to open it on whatever description the asking window sent, so a
 * window could have it show one server's name over another authority's file, and any window at all
 * could raise it. It is now opened on the main process's own record of what a probe found for that
 * window, and only where there is one.
 *
 * The record is the real one; the windows are the amount of a window the handler touches.
 */

const AUTHORITY: VcsServerAuthority = {
    fingerprint: "AB:CD:EF:01",
    expected: "",
    subject: "NarraLeaf Team CA on team.example.lan",
    expiresAt: "",
    path: "/userData/vcs-authorities/abcdef01.crt",
    canInstall: true,
    command: "",
};

const FOUND: VcsServerProbe = {
    kind: "untrusted",
    address: "nlteam://team.example.lan:54080",
    authority: AUTHORITY,
    discovery: null,
};

function harness() {
    const requests = new AuthorityTrustRequests();
    const bound: Array<{ promptWindow: unknown; request: AuthorityTrustRequest }> = [];
    const settled: unknown[] = [];
    const vcs = {
        takeAuthorityTrustRequest: (askedBy: object, fingerprint: string) => requests.take(askedBy, fingerprint),
        putAuthorityTrustRequestTo: (promptWindow: object, request: AuthorityTrustRequest) => {
            bound.push({ promptWindow, request });
            requests.putTo(promptWindow, request);
        },
        settleAuthorityTrustRequest: (promptWindow: object) => {
            settled.push(promptWindow);
            requests.settle(promptWindow);
        },
    };
    /** The trust window, as far as the handler goes: something that closes with an answer. */
    const promptWindow = {
        close: (_result: ServerTrustPromptResult) => undefined as void,
        setCloseResultResolver(resolver: (result: ServerTrustPromptResult) => void) {
            this.close = resolver;
        },
    };
    const launchServerTrustPrompt = vi.fn(async (_parent: unknown, _props: ServerTrustPromptProps) => promptWindow);
    const app = { getVcsManager: () => vcs, launchServerTrustPrompt };
    const window = (type: WindowAppType) => ({
        app,
        getApp: () => app,
        getWindowType: () => type,
        addChild: vi.fn(),
    });
    return { requests, bound, settled, promptWindow, launchServerTrustPrompt, window };
}

describe("raising the trust window", () => {
    it("opens it on what the main process recorded, whatever the asking window says about it", async () => {
        const { requests, bound, settled, promptWindow, launchServerTrustPrompt, window } = harness();
        const settings = window(WindowAppType.Settings);
        requests.noteProbe(settings, FOUND);

        const answered = new ServerTrustPromptHandler().handle(settings as never, {
            props: {
                address: "nlteam://a-server-you-know.example",
                authority: { ...AUTHORITY, subject: "A name you know", path: "/somewhere/else.crt" },
            },
        });
        await vi.waitFor(() => expect(launchServerTrustPrompt).toHaveBeenCalledTimes(1));

        expect(launchServerTrustPrompt.mock.calls[0]![1]).toEqual({
            address: "nlteam://team.example.lan:54080",
            authority: AUTHORITY,
        });
        expect(bound).toEqual([{ promptWindow, request: { address: FOUND.address, authority: AUTHORITY } }]);
        expect(requests.promptedIn(promptWindow)).not.toBeNull();

        promptWindow.close({ trusted: true });

        expect(await answered).toEqual({ success: true, data: { trusted: true } });
        expect(settled).toEqual([promptWindow]);
        expect(requests.promptedIn(promptWindow)).toBeNull();
    });

    it("reads a window closed without an answer as a refusal", async () => {
        const { requests, promptWindow, launchServerTrustPrompt, window } = harness();
        const launcher = window(WindowAppType.Launcher);
        requests.noteProbe(launcher, FOUND);

        const answered = new ServerTrustPromptHandler().handle(launcher as never, { props: { address: FOUND.address, authority: AUTHORITY } });
        await vi.waitFor(() => expect(launchServerTrustPrompt).toHaveBeenCalledTimes(1));
        promptWindow.close(null);

        expect(await answered).toEqual({ success: true, data: { trusted: false } });
    });

    it("raises nothing for a window whose probe found no such authority", async () => {
        const { requests, launchServerTrustPrompt, window } = harness();
        const asked = window(WindowAppType.Workspace);
        const other = window(WindowAppType.Workspace);
        requests.noteProbe(other, FOUND);

        // Never probed, though another window did.
        expect(await new ServerTrustPromptHandler().handle(asked as never, { props: { address: FOUND.address, authority: AUTHORITY } }))
            .toMatchObject({ success: false });
        // Probed, and asks about a different authority.
        expect(await new ServerTrustPromptHandler().handle(other as never, {
            props: { address: FOUND.address, authority: { ...AUTHORITY, fingerprint: "11:22:33:44" } },
        })).toMatchObject({ success: false });
        // A request with nothing in it.
        expect(await new ServerTrustPromptHandler().handle(other as never, { props: undefined as never }))
            .toMatchObject({ success: false });

        expect(launchServerTrustPrompt).not.toHaveBeenCalled();
    });

    it("raises nothing for a window of a kind that never adds servers", async () => {
        const { requests, launchServerTrustPrompt, window } = harness();
        for (const type of [WindowAppType.DevMode, WindowAppType.ProjectWizard, WindowAppType.ServerTrustPrompt, WindowAppType.Raw]) {
            const asking = window(type);
            requests.noteProbe(asking, FOUND);

            expect(await new ServerTrustPromptHandler().handle(asking as never, { props: { address: FOUND.address, authority: AUTHORITY } }), type)
                .toMatchObject({ success: false, code: WINDOW_SERVER_OFF_LIMITS_CODE });
        }
        expect(launchServerTrustPrompt).not.toHaveBeenCalled();
    });
});
