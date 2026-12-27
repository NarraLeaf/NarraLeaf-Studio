// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VcsServerDiscovery, VcsServerSession } from "@shared/types/vcs";
import { AddServerModal, type BrowserSignIn, type PasswordSignIn, type PasswordSignInRequest } from "./AddServerModal";

/**
 * Adding a server, from an address to a sentence about what was joined.
 *
 * Four things regress here, and each of them reads as reasonable while it is written.
 * A password half offered on a server that never said it accepts one. Copy that tells
 * four identical refusals apart, and so tells a stranger which usernames exist. A
 * closing step that fills in "0 projects" for a server that would not answer the
 * question. And a step that stores something before the last one succeeded, which is
 * what makes leaving halfway a thing an author has to undo.
 */

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) =>
            params ? `${key}(${Object.values(params).join("|")})` : key,
        has: () => false,
        tn: (key: string, count: number) => `${key}(${count})`,
        locale: "en",
    }),
}));

const bridge = vi.hoisted(() => ({
    openExternal: vi.fn((_url: string) => Promise.resolve({ success: true })),
    /** What this installation is already signed in to. */
    servers: [] as VcsServerSession[],
    probeServer: vi.fn(),
    addServer: vi.fn(),
    listServerProjects: vi.fn(),
    promptServerTrust: vi.fn(),
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        vcs: {
            listServers: () => Promise.resolve({ success: true, data: { servers: bridge.servers } }),
            probeServer: bridge.probeServer,
            addServer: bridge.addServer,
        },
        // The count is asked over the session the just-stored server can open. The per-
        // origin fake stays where a test sets the answer; this reshapes it into the wire's
        // shape, and the socket reader keeps only rows with the fields it insists on.
        team: {
            call: async (remoteOrigin: string, method: string) => {
                if (method !== "projects.list") {
                    return { success: true, data: { ok: false, problem: { kind: "unsupported" } } };
                }
                const out = await bridge.listServerProjects(remoteOrigin);
                if (!out?.success) return { success: true, data: { ok: false, problem: { kind: "offline", detail: "" } } };
                return out.data.ok
                    ? { success: true, data: { ok: true, value: { projects: out.data.projects } } }
                    : { success: true, data: { ok: false, problem: out.data.problem.kind === "no-token" ? { kind: "no-token" } : { kind: "refused", code: "refused", detail: "" } } };
            },
        },
        app: { promptServerTrust: bridge.promptServerTrust, openExternal: bridge.openExternal },
    }),
}));

const ADDRESS = "nlteam://team.example.lan:54080";
const AUTH = "https://team.example.lan:54080";
const ORIGIN = "lore://team.example.lan:41337";
/** What a server that serves the route answers with, measured. */
const WITH_PASSWORD = ["projects", "project-detail", "members", "password-sign-in", "project-history"];
/** The same server without it, which is every one older than the claim. */
const WITHOUT_PASSWORD = ["projects", "project-detail", "members", "project-history"];

function discovery(capabilities: string[]): VcsServerDiscovery {
    return {
        protocol: 1,
        name: "Blackwood Studio",
        auth: { required: true, url: AUTH },
        data: { url: ORIGIN },
        policy: { publishLineage: "merge" },
        authority: { sha256: "AB:CD" },
        version: "0.7.0",
        capabilities,
    };
}

function session(name?: string): VcsServerSession {
    return {
        authUrl: AUTH,
        remoteOrigin: ORIGIN,
        account: {
            userId: "u-1",
            displayName: "Ada Blackwood",
            username: "ada",
            email: "ada@example.com",
            identity: "Ada Blackwood <ada@example.com>",
            expiresAt: 0,
        },
        signedInAt: 0,
        ...(name === undefined ? {} : { name }),
    };
}

const onClose = vi.fn();
const onAdded = vi.fn();

afterEach(() => {
    cleanup();
    bridge.servers = [];
    bridge.probeServer.mockReset();
    bridge.addServer.mockReset();
    bridge.listServerProjects.mockReset();
    bridge.promptServerTrust.mockReset();
    onClose.mockClear();
    onAdded.mockClear();
});

function seam(name: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-servers-seam='${name}']`);
}

/** Wait for one seam and hand it back. `querySelector` alone answers null without throwing. */
function find(name: string): Promise<HTMLElement> {
    return waitFor(() => {
        const node = seam(name);
        if (node === null) throw new Error(`nothing matched ${name}`);
        return node;
    });
}

/** Unfold the footer's other ways of signing in, where they are folded. */
function openOthers(): void {
    const toggle = seam("other-methods-toggle");
    if (toggle !== null && toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
}

/** Pick another way of signing in from the footer's folded list. */
function choose(name: string): void {
    openOthers();
    fireEvent.click(seam(name)!);
}

function type(name: string, value: string): void {
    fireEvent.change(seam(name)!, { target: { value } });
}

function submit(): void {
    fireEvent.click(seam("submit")!);
}

/** Open the dialog and carry it as far as the identity step. */
async function reachIdentity(
    capabilities: string[],
    signInWithPassword?: PasswordSignIn,
    signInWithBrowser?: BrowserSignIn,
) {
    bridge.probeServer.mockResolvedValue({
        success: true,
        data: { kind: "ready", address: ADDRESS, discovery: discovery(capabilities) },
    });
    render(
        <AddServerModal
            onClose={onClose}
            onAdded={onAdded}
            {...(signInWithPassword ? { signInWithPassword } : {})}
            {...(signInWithBrowser ? { signInWithBrowser } : {})}
        />,
    );
    type("field-address", ADDRESS);
    submit();
    await find("wizard-step-2");
}

/** A sign-in seam that mints a token, so the password half reaches the same store call. */
const mints: PasswordSignIn = () => Promise.resolve({ ok: true, token: "minted-token" });
/** The one answer a server gives to four different refusals. */
const refuses: PasswordSignIn = () => Promise.resolve({ ok: false, reason: "refused" });

describe("which identity a server asks for", () => {
    it("asks for a token alone where the server never said it takes a password", async () => {
        await reachIdentity(WITHOUT_PASSWORD);

        expect(seam("identity-token")).not.toBeNull();
        expect(seam("field-token")).not.toBeNull();
        expect(seam("identity-password")).toBeNull();
        // No way to switch either: there is nothing on the other side of it.
        expect(seam("other-methods")).toBeNull();
        expect(seam("use-password")).toBeNull();
        expect(seam("use-token")).toBeNull();
    });

    it("leads with the password where the server said it takes one", async () => {
        await reachIdentity(WITH_PASSWORD, mints);

        expect(seam("identity-password")).not.toBeNull();
        expect(seam("field-username")).not.toBeNull();
        expect(seam("field-password")).not.toBeNull();
        // Both are on offer, and the token is the one behind a press.
        expect(seam("identity-token")).toBeNull();
        openOthers();
        expect(seam("use-token")).not.toBeNull();
    });

    it("switches to the token and back", async () => {
        await reachIdentity(WITH_PASSWORD, mints);

        choose("use-token");
        expect(seam("identity-token")).not.toBeNull();
        expect(seam("identity-password")).toBeNull();

        choose("use-password");
        expect(seam("identity-password")).not.toBeNull();
        expect(seam("identity-token")).toBeNull();
    });

    it("leaves neither the password nor a sentence about it behind on the switch", async () => {
        await reachIdentity(WITH_PASSWORD, refuses);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();
        await find("problem");

        choose("use-token");
        // The sentence was about the half that has just been left.
        expect(seam("problem")).toBeNull();

        choose("use-password");
        expect((seam("field-password") as HTMLInputElement).value).toBe("");
        expect((seam("field-username") as HTMLInputElement).value).toBe("ada");
    });

    it("hides the password field's text from the screen it is typed on", async () => {
        await reachIdentity(WITH_PASSWORD, mints);

        expect(seam("field-password")!.getAttribute("type")).toBe("password");
    });
});

describe("a password the server will not accept", () => {
    it("says one thing, because the server says one thing", async () => {
        await reachIdentity(WITH_PASSWORD, refuses);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.signInRefused");
        // Nothing that would tell an unknown username from a wrong password, a disabled
        // account or a service account - the four the server answers identically.
        expect(document.body.textContent).not.toContain("settings.servers.problems.token");
        expect(document.body.textContent).not.toContain("settings.servers.problems.refused");
    });

    it("keeps nothing of the password once the call that used it is made", async () => {
        await reachIdentity(WITH_PASSWORD, refuses);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        await find("problem");
        expect((seam("field-password") as HTMLInputElement).value).toBe("");
        // The username is not a secret and is almost certainly right, so it stays.
        expect((seam("field-username") as HTMLInputElement).value).toBe("ada");
    });

    it("stores nothing", async () => {
        await reachIdentity(WITH_PASSWORD, refuses);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        await find("problem");
        expect(bridge.addServer).not.toHaveBeenCalled();
    });

    it("reports an installation with no transport through the ordinary problem line", async () => {
        // No seam passed at all, which is the default every caller gets today.
        await reachIdentity(WITH_PASSWORD);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.signInUnavailable");
        expect(bridge.addServer).not.toHaveBeenCalled();
    });
});

describe("an account that signs in with a code as well", () => {
    it("asks for the code in place of the password, and sends both on the second try", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session("Blackwood Studio"), servers: [] } });
        bridge.listServerProjects.mockResolvedValue({ success: true, data: { ok: true, projects: [] } });
        const calls: PasswordSignInRequest[] = [];
        const wantsCode: PasswordSignIn = request => {
            calls.push(request);
            return Promise.resolve(request.code === "123456"
                ? { ok: true, token: "minted-token" }
                : { ok: false, reason: request.code === undefined ? "second-factor" : "bad-code" });
        };
        await reachIdentity(WITH_PASSWORD, wantsCode);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        await find("field-code");
        // Asked, not refused: no red sentence, and the password field is gone.
        expect(seam("problem")).toBeNull();
        expect(seam("field-password")).toBeNull();

        type("field-code", "000000");
        submit();
        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.signInBadCode");
        expect((seam("field-code") as HTMLInputElement).value).toBe("");

        type("field-code", "123456");
        submit();
        await waitFor(() => expect(bridge.addServer).toHaveBeenCalled());
        expect(calls.map(call => [call.password, call.code])).toEqual([
            ["hunter2", undefined],
            ["hunter2", "000000"],
            ["hunter2", "123456"],
        ]);
    });

    it("sends an account with no code set up to the web console", async () => {
        const enroll: PasswordSignIn = () => Promise.resolve({ ok: false, reason: "enroll-two-factor" });
        await reachIdentity(WITH_PASSWORD, enroll);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.signInNeedsEnrollment");
        expect(seam("field-code")).toBeNull();
        expect(bridge.addServer).not.toHaveBeenCalled();

        fireEvent.click(seam("open-security")!);
        expect(bridge.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/[^/]+\/console\/settings\/security$/));
    });

    it("forgets the code step when the username changes", async () => {
        const secondFactor: PasswordSignIn = () => Promise.resolve({ ok: false, reason: "second-factor" });
        await reachIdentity(WITH_PASSWORD, secondFactor);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();
        await find("field-code");

        type("field-username", "grace");
        expect(seam("field-code")).toBeNull();
        expect((seam("field-password") as HTMLInputElement).value).toBe("");
    });
});

describe("storing the server", () => {
    it("presents the minted token, with what the server already said about itself", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session("Blackwood Studio"), servers: [] } });
        bridge.listServerProjects.mockResolvedValue({ success: true, data: { ok: true, projects: [] } });
        await reachIdentity(WITH_PASSWORD, mints);

        type("field-username", "ada");
        type("field-password", "hunter2");
        submit();

        await waitFor(() => expect(bridge.addServer).toHaveBeenCalledWith(AUTH, ORIGIN, "minted-token", {
            name: "Blackwood Studio",
            version: "0.7.0",
            capabilities: WITH_PASSWORD,
            // What the server asks of its clients travels with the rest of what it said
            // about itself: it is read here once and acted on later, where publishing needs
            // it, rather than probed again at that moment.
            policy: { publishLineage: "merge" },
        }));
        // Reaching the address a second time for a name it just gave would be a second
        // answer to a question put a moment ago.
        expect(bridge.probeServer).toHaveBeenCalledTimes(1);
    });

    it("presents a pasted token the same way", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session("Blackwood Studio"), servers: [] } });
        bridge.listServerProjects.mockResolvedValue({ success: true, data: { ok: true, projects: [] } });
        await reachIdentity(WITHOUT_PASSWORD);

        type("field-token", "  pasted-token  ");
        submit();

        await waitFor(() => expect(bridge.addServer).toHaveBeenCalledWith(AUTH, ORIGIN, "pasted-token", {
            name: "Blackwood Studio",
            version: "0.7.0",
            capabilities: WITHOUT_PASSWORD,
            policy: { publishLineage: "merge" },
        }));
    });

    it("puts a refused token in words and stays where it is", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: false, problem: { kind: "refused", detail: "" } } });
        await reachIdentity(WITHOUT_PASSWORD);

        type("field-token", "expired");
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.problems.refused");
        expect(seam("wizard-joined")).toBeNull();
        expect(onAdded).not.toHaveBeenCalled();
    });
});

describe("the closing step", () => {
    async function join(projects: unknown, name = "Blackwood Studio") {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session(name), servers: [] } });
        bridge.listServerProjects.mockResolvedValue(projects);
        await reachIdentity(WITHOUT_PASSWORD);
        type("field-token", "token");
        submit();
        return find("wizard-joined");
    }

    it("says what was joined, as whom, and how much is on it", async () => {
        // Whole rows, because the count now comes over the session and the socket reader
        // keeps only a project that carries the fields everything downstream reads.
        const proj = (id: string) => ({ id, name: id, description: "", createdAt: 0, remote: `${ORIGIN}/${id}` });
        const joined = await join({
            success: true,
            data: { ok: true, projects: [proj("a"), proj("b"), proj("c")] },
        });

        expect(joined.textContent).toContain("Blackwood Studio");
        // The address teammates add it by, which is what was typed here - not the port versions
        // are kept on.
        expect(joined.textContent).toContain(ADDRESS);
        expect(joined.textContent).toContain("settings.servers.joined.signedInAs(Ada Blackwood)");
        await waitFor(() => expect(seam("joined-projects")!.textContent)
            .toBe("settings.servers.joined.projects(3)"));
        expect(onAdded).toHaveBeenCalledTimes(1);
    });

    it("draws no count line at all when the server would not say", async () => {
        const joined = await join({ success: true, data: { ok: false, problem: { kind: "no-token" } } });

        expect(joined.textContent).toContain("Blackwood Studio");
        expect(joined.textContent).toContain("settings.servers.joined.signedInAs(Ada Blackwood)");
        // A refusal is nothing to say. Not a zero, not a red sentence on a step that
        // succeeded, and not a wait before the rest of it is drawn.
        expect(seam("joined-projects")).toBeNull();
        expect(seam("problem")).toBeNull();
        expect(joined.textContent).not.toContain("settings.servers.joined.projects");
        expect(joined.textContent!.replace(ADDRESS, "")).not.toContain("0");
    });

    it("draws no count line when the call itself failed", async () => {
        const joined = await join({ success: false });

        expect(seam("joined-projects")).toBeNull();
        expect(joined.textContent!.replace(ADDRESS, "")).not.toContain("0");
    });

    it("says zero only where a server actually answered none", async () => {
        await join({ success: true, data: { ok: true, projects: [] } });

        await waitFor(() => expect(seam("joined-projects")!.textContent)
            .toBe("settings.servers.joined.projects(0)"));
    });

    it("does not print a nameless server's address twice", async () => {
        // A session stored before Studio kept the name reads as its address, and that
        // address is not repeated beneath itself.
        const joined = await join({ success: true, data: { ok: true, projects: [] } }, undefined);

        expect(joined.textContent!.match(/nlteam:\/\/team\.example\.lan:54080/g)).toHaveLength(1);
    });
});

describe("a server that wants nobody's name", () => {
    it("ends there, with nothing to store", async () => {
        bridge.probeServer.mockResolvedValue({
            success: true,
            data: {
                kind: "ready",
                address: ADDRESS,
                discovery: { ...discovery(WITHOUT_PASSWORD), auth: { required: false, url: AUTH } },
            },
        });
        render(<AddServerModal onClose={onClose} onAdded={onAdded} />);

        type("field-address", ADDRESS);
        submit();

        const done = await find("wizard-done");
        expect(done.textContent).toContain("settings.servers.noAccount(Blackwood Studio)");
        expect(bridge.addServer).not.toHaveBeenCalled();
    });
});

describe("reaching an address", () => {
    it("asks about an untrusted authority once, and takes a second refusal as the answer", async () => {
        bridge.probeServer.mockResolvedValue({
            success: true,
            data: {
                kind: "untrusted",
                address: ADDRESS,
                authority: { fingerprint: "AB", expected: "", subject: "CN=Team", expiresAt: "", path: "", canInstall: false, command: "" },
                discovery: null,
            },
        });
        bridge.promptServerTrust.mockResolvedValue({ success: true, data: { trusted: true } });
        render(<AddServerModal onClose={onClose} onAdded={onAdded} />);

        type("field-address", ADDRESS);
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.probe.untrusted");
        expect(bridge.promptServerTrust).toHaveBeenCalledTimes(1);
        expect(bridge.addServer).not.toHaveBeenCalled();
    });

    it("says nothing answered, and keeps what was typed", async () => {
        bridge.probeServer.mockResolvedValue({ success: true, data: { kind: "unreachable", detail: "" } });
        render(<AddServerModal onClose={onClose} onAdded={onAdded} />);

        type("field-address", ADDRESS);
        submit();

        const problem = await find("problem");
        expect(problem.textContent).toBe("settings.servers.probe.unreachable");
        // An address that did not answer is usually one character away from one that does.
        expect((seam("field-address") as HTMLInputElement).value).toBe(ADDRESS);
    });
});

describe("leaving", () => {
    it("stores nothing from the address step", async () => {
        render(<AddServerModal onClose={onClose} onAdded={onAdded} />);

        type("field-address", ADDRESS);
        fireEvent.click(seam("cancel")!);

        expect(onClose).toHaveBeenCalledTimes(1);
        expect(bridge.probeServer).not.toHaveBeenCalled();
        expect(bridge.addServer).not.toHaveBeenCalled();
        expect(onAdded).not.toHaveBeenCalled();
    });

    it("stores nothing from the identity step, on either half", async () => {
        await reachIdentity(WITH_PASSWORD, mints);

        type("field-username", "ada");
        type("field-password", "hunter2");
        fireEvent.click(seam("cancel")!);
        expect(bridge.addServer).not.toHaveBeenCalled();

        cleanup();
        await reachIdentity(WITHOUT_PASSWORD);
        type("field-token", "a-token");
        fireEvent.click(seam("cancel")!);
        expect(bridge.addServer).not.toHaveBeenCalled();
        expect(onAdded).not.toHaveBeenCalled();
    });

    it("stores nothing from a server that wanted nobody's name", async () => {
        bridge.probeServer.mockResolvedValue({
            success: true,
            data: {
                kind: "ready",
                address: ADDRESS,
                discovery: { ...discovery(WITHOUT_PASSWORD), auth: { required: false, url: AUTH } },
            },
        });
        render(<AddServerModal onClose={onClose} onAdded={onAdded} />);

        type("field-address", ADDRESS);
        submit();
        await find("wizard-done");
        submit();

        expect(onClose).toHaveBeenCalledTimes(1);
        expect(bridge.addServer).not.toHaveBeenCalled();
    });
});

describe("signing in through the browser", () => {
    const WITH_OAUTH = [...WITH_PASSWORD, "oauth"];

    it("leads with the browser where the server offers it, and keeps the others a click away", async () => {
        await reachIdentity(WITH_OAUTH);

        expect(seam("identity-browser")).not.toBeNull();
        openOthers();
        expect(seam("use-password")).not.toBeNull();
        expect(seam("use-token")).not.toBeNull();
        choose("use-password");
        expect(seam("identity-password")).not.toBeNull();
        openOthers();
        expect(seam("use-browser")).not.toBeNull();
    });

    it("never offers the browser to a server that did not say it can", async () => {
        await reachIdentity(WITH_PASSWORD);
        expect(seam("identity-browser")).toBeNull();
        openOthers();
        expect(seam("use-browser")).toBeNull();
    });

    it("stores the server with the token the browser brought back", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session("Blackwood Studio"), servers: [] } });
        bridge.listServerProjects.mockResolvedValue({ success: true, data: { ok: true, projects: [] } });
        const browser = vi.fn<BrowserSignIn>(() => Promise.resolve({ ok: true, token: "browser-token" }));
        await reachIdentity(WITH_OAUTH, undefined, browser);

        submit();

        await waitFor(() => expect(bridge.addServer).toHaveBeenCalledWith(AUTH, ORIGIN, "browser-token", expect.anything()));
        expect(browser).toHaveBeenCalledWith({ authUrl: AUTH });
    });

    it("says the person denied it, and stores nothing", async () => {
        await reachIdentity(WITH_OAUTH, undefined, () => Promise.resolve({ ok: false, reason: "denied" }));
        submit();
        await waitFor(() => expect(seam("problem")?.textContent).toBe("settings.servers.browserProblems.denied"));
        expect(bridge.addServer).not.toHaveBeenCalled();
    });
});

describe("going back, and signing in where an account already is", () => {
    it("goes back to the address with what was typed still in it", async () => {
        await reachIdentity(WITHOUT_PASSWORD);
        type("field-token", "half-a-token");

        fireEvent.click(seam("change-address")!);

        expect(seam("wizard-step-1")).not.toBeNull();
        expect((seam("field-address") as HTMLInputElement).value).toBe(ADDRESS);
        // Nothing was stored on the way back, and the credential did not wait for a return.
        expect(bridge.addServer).not.toHaveBeenCalled();
        submit();
        await find("wizard-step-2");
        expect((seam("field-token") as HTMLInputElement).value).toBe("");
    });

    it("says whose account a sign-in to the same server replaces", async () => {
        bridge.servers = [session()];
        await reachIdentity(WITHOUT_PASSWORD);

        const line = await find("replaces");
        expect(line.textContent).toBe("settings.servers.replaces(Ada Blackwood)");
    });

    it("says nothing about replacing where no account is held there", async () => {
        bridge.servers = [{ ...session(), remoteOrigin: "lore://elsewhere.example.lan:41337" }];
        await reachIdentity(WITHOUT_PASSWORD);

        await waitFor(() => expect(seam("identity-token")).not.toBeNull());
        expect(seam("replaces")).toBeNull();
    });

    it("titles the closing step for what happened", async () => {
        bridge.addServer.mockResolvedValue({ success: true, data: { ok: true, session: session(), servers: [session()] } });
        bridge.listServerProjects.mockResolvedValue({ success: false });
        await reachIdentity(WITHOUT_PASSWORD);
        expect(document.body.textContent).toContain("settings.servers.openAdd");

        type("field-token", "a-token");
        submit();
        await find("wizard-joined");

        expect(document.body.textContent).toContain("settings.servers.joined.title");
        expect(document.body.textContent).not.toContain("settings.servers.openAdd");
    });
});
