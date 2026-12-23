import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseApp } from "../../baseApp";
import { VcsManager } from "./VcsManager";
import type { TeamSessionCall } from "./serverProjectsSession";

/**
 * Putting a project that already exists on to a server.
 *
 * **The order is the whole of it, and every wrong order has been shipped by somebody.**
 * Connecting without registering leaves a project that pushes from one machine and
 * cannot be cloned from any other. Registering without connecting leaves a row on the
 * server with nothing behind it. Sending before either is refused, because nothing on a
 * server reaches a repository that is not one of its projects. So what these assert is
 * the sequence and what survives each way it can stop, rather than what any one call
 * returns.
 *
 * A fake backend rather than a repository, for the same reason `shutdown.test.ts` uses
 * one: the question is about ordering between calls. What the calls themselves do
 * against a real `loreserver` is `remote.integration.test.ts`.
 */

const lore = vi.hoisted(() => {
    const calls: string[] = [];
    const failures = new Map<string, Error>();

    function step<T>(name: string, value: T): T {
        calls.push(name);
        const failure = failures.get(name);
        if (failure) throw failure;
        return value;
    }

    return {
        calls,
        failures,
        backend: {
            openStore: async () => ({ handleId: 1 }),
            closeStore: async () => undefined,
            flushRepository: async () => undefined,
            releaseRepository: async () => undefined,
            // The same id `.lore/id` carries. `setRemote` reads it off the history
            // header for its own registration, and the two disagreeing would mean the
            // address named a repository the pushes do not come from.
            readRepositoryIdentity: async () => ({
                repository: "019fda5ba4fe799096aaab7585aa4722",
                branch: "main",
            }),
            readRemote: async () => lore.remote.value,
            readBranchIdentity: async () => ({ head: "r2", headNumber: 2, branch: "main" }),
            writeRemote: async (_root: string, url: string | null) =>
                step(`writeRemote ${url ?? "null"}`, undefined),
            publishToRemote: async (_globals: unknown, options: { url: string; repositoryId: string }) =>
                step(`publishToRemote ${options.url} ${options.repositoryId}`, undefined),
            readServerSessions: async () => [{ userId: "u1", authUrl: "https://team.example.lan:54080" }],
            pushToRemote: async () => step("push", { branch: "main", alreadyPushed: false }),
        },
        /** What `readRemote` answers, for the one case that has a server already. */
        remote: { value: null as string | null },
    };
});

vi.mock("./backend", () => ({
    requireVcsBackend: async () => lore.backend,
    getVcsAvailability: async () => ({ available: true }),
}));

/**
 * The two questions publishing asks the server, now answered over the session.
 *
 * `list` and `create` stand in for `projects.list` and `projects.create` on the wire: each
 * hands back a {@link TeamCallOutcome}, the value under the key the wire carries. The real
 * `serverProjectsSession` reader parses those, so a row still has to carry the fields it
 * insists on. The order the two are asked in is what these tests are about, so each records
 * itself in `lore.calls` before it answers.
 */
const server = vi.hoisted(() => ({
    list: vi.fn(),
    create: vi.fn(),
}));

/** The session transport handed to the manager: one function, dispatched by method. */
const teamSessionCall: TeamSessionCall = (_remoteOrigin, method, params) => {
    if (method === "projects.list") {
        lore.calls.push("list");
        return Promise.resolve(server.list());
    }
    if (method === "projects.create") {
        lore.calls.push("register");
        return Promise.resolve(server.create(params));
    }
    return Promise.resolve({ ok: false, problem: { kind: "unsupported" } });
};

const repositoryId = vi.hoisted(() => ({ value: "019fda5ba4fe799096aaab7585aa4722" as string | undefined }));

vi.mock("./localRepositories", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    readRepositoryId: () => repositoryId.value,
}));

vi.mock("../../utils/projectConfigFile", () => ({
    readProjectConfigFromDir: async () => ({ name: "Driftwood", identifier: "com.ada.driftwood" }),
}));

// The token is sealed by the OS keyring, which is not a thing this test has one of.
vi.mock("./serverTokens", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    recallServerToken: () => "a-token",
}));

const PROJECT = process.platform === "win32" ? "D:\\projects\\driftwood" : "/projects/driftwood";
const ORIGIN = "lore://team.example.lan:41337";
const REPOSITORY = "019fda5ba4fe799096aaab7585aa4722";

/** A server this installation is signed in to, as the global state holds one. */
const SESSION = {
    authUrl: "https://team.example.lan:54080",
    remoteOrigin: ORIGIN,
    account: { userId: "u1", displayName: "Ada", username: "ada", email: "", identity: "ada" },
    signedInAt: 0,
};

/** The global state a manager was given, so a test can read what it recorded. */
let state: Map<string, unknown>;

function fakeApp(policy?: { publishLineage: "merge" | "refuse" }): BaseApp {
    const noop = () => undefined;
    state = new Map<string, unknown>([
        // What the server said about itself when it was last asked, which is where a rule
        // it states is read from - see `VcsManager.publishLineageRule` for why it is read
        // here rather than probed at the moment it is needed.
        ["versionControl.serverSessions", [policy === undefined ? SESSION : { ...SESSION, policy }]],
    ]);
    return {
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => { state.set(key, value); },
        }),
        getUserDataDir: () => "D:/userData",
        projectTrustManager: { isTrusted: () => true },
    } as unknown as BaseApp;
}

/**
 * The sign-in question, answered yes unless a test says otherwise. Publishing from a project's own
 * window asks it, because choosing a server to put the project on is choosing which account the
 * project acts as there.
 */
const asker = vi.fn(async (_request: unknown): Promise<boolean | null> => true);

/** The wire's answer to `projects.list`: the rows under their own key. */
function listed(projects: unknown[] = []) {
    return { ok: true, value: { projects } };
}

/** A whole project row, as a server lists it - the fields the reader insists on, and more. */
function projectRow(id = REPOSITORY, name = "driftwood") {
    return { id, name, description: "", createdAt: 0, remote: `${ORIGIN}/${name}` };
}

/** The wire's answer to `projects.create`: the one row it recorded, under its own key. */
function recorded(id = REPOSITORY) {
    return { ok: true, value: { project: projectRow(id) } };
}

let manager: VcsManager;

beforeEach(() => {
    lore.calls.length = 0;
    lore.failures.clear();
    repositoryId.value = REPOSITORY;
    lore.remote.value = null;
    server.list.mockReset().mockResolvedValue(listed());
    server.create.mockReset().mockResolvedValue(recorded());
    asker.mockReset().mockResolvedValue(true);
    manager = new VcsManager(fakeApp(), undefined, teamSessionCall, asker);
});

/** The launcher's new team project: the one publish still allowed to register. */
const NEW_PROJECT = { newProject: true } as const;

describe("publishing a project to a server", () => {
    it("registers, connects and sends, in that order", async () => {
        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT)).resolves.toEqual({ ok: true });

        expect(lore.calls).toEqual([
            "list",
            "register",
            `writeRemote ${ORIGIN}/driftwood`,
            `publishToRemote ${ORIGIN}/driftwood ${REPOSITORY}`,
            "push",
        ]);
    });

    it("registers the repository this machine already has, rather than asking for a new one", async () => {
        await manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT);

        // The id it already has, and a stable client id so a retry is not a second project.
        expect(server.create).toHaveBeenCalledWith(
            expect.objectContaining({ name: "driftwood", repositoryId: REPOSITORY, clientId: REPOSITORY }),
        );
    });

    it("writes nothing and sends nothing when the server will not record the project", async () => {
        server.create.mockResolvedValue({ ok: false, problem: { kind: "refused", code: "refused", detail: "" } });

        const outcome = await manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT);

        expect(outcome).toEqual({ ok: false, problem: { kind: "refused" } });
        // The project is exactly as it was: no address, and no version off the machine.
        expect(lore.calls).toEqual(["list", "register"]);
    });

    it("refuses, from a project's own window, a project the server does not hold, and writes nothing", async () => {
        // A local project becomes a team project on the Team side, from an exported project
        // package. From the workspace a publish only connects to a copy the server already holds.
        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: false, problem: { kind: "package-required" } });

        expect(lore.calls).toEqual(["list"]);
        expect(server.create).not.toHaveBeenCalled();
    });

    it("stops before the registration when this installation cannot ask the server anything", async () => {
        const nobody = new VcsManager({
            logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
            getGlobalState: () => ({ get: () => undefined, set: () => undefined }),
            getUserDataDir: () => "D:/userData",
            projectTrustManager: { isTrusted: () => true },
        } as unknown as BaseApp);

        await expect(nobody.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: false, problem: { kind: "no-token" } });
        expect(lore.calls).toEqual([]);
    });

    it("connects a project the server already holds, and sends nothing", async () => {
        // The second machine joining work that is already published. Whether this
        // machine's versions belong on top of what is there is what Send asks, with the
        // state in front of the author. A whole row, because the reader keeps only rows
        // that carry the fields everything downstream reads.
        server.list.mockResolvedValue(listed([projectRow(REPOSITORY.toUpperCase())]));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood")).resolves.toEqual({ ok: true });

        expect(lore.calls).toEqual([
            "list",
            `writeRemote ${ORIGIN}/driftwood`,
            `publishToRemote ${ORIGIN}/driftwood ${REPOSITORY}`,
        ]);
    });

    it("connects under the name the server already holds this repository as", async () => {
        // ⚠ The case that shipped broken. A copied project folder carries the same
        // repository, so this repository has been on this server before - under whatever it
        // was called then. Connecting it at the name typed today wrote an address that
        // pushed and could not be cloned or listed by anybody, because that name was never
        // registered: `publishToRemote` swallows a refusal that names the same id as
        // "already done", which is true of the repository and false of the name.
        server.list.mockResolvedValue(listed([projectRow(REPOSITORY, "seagrass")]));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: true, connectedAs: "seagrass" });

        // The name the server holds, in the address and in the registration alike - and
        // nothing registered a second time, because this is one project either way.
        expect(lore.calls).toEqual([
            "list",
            `writeRemote ${ORIGIN}/seagrass`,
            `publishToRemote ${ORIGIN}/seagrass ${REPOSITORY}`,
        ]);
        expect(server.create).not.toHaveBeenCalled();
    });

    it("refuses a repeat publish where the server says a project gets one name", async () => {
        // The operator's rule rather than Studio's judgement. `merge` is what every server
        // older than the rule behaved like, so the strict one has to be asked for.
        const strict = new VcsManager(fakeApp({ publishLineage: "refuse" }), undefined, teamSessionCall, asker);
        server.list.mockResolvedValue(listed([projectRow(REPOSITORY, "seagrass")]));

        await expect(strict.publishProject(PROJECT, ORIGIN, "driftwood")).resolves.toEqual({
            ok: false,
            problem: { kind: "already-published", name: "seagrass" },
        });

        // Asked before anything is written, so there is no address to undo: a refusal that
        // left one behind would be a refusal the author has to clean up after.
        expect(lore.calls).toEqual(["list"]);
    });

    it("refuses a name a different project on that server answers to", async () => {
        // Two repositories at one address is one address that resolves to whichever the
        // server picks. The remedy is the author's - another name - so nothing is written
        // here at all, the address included.
        server.list.mockResolvedValue(listed([projectRow("019fda5ba4fe799096aaab7585aa4799", "driftwood")]));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT))
            .resolves.toEqual({ ok: false, problem: { kind: "name-taken" } });

        expect(lore.calls).toEqual(["list"]);
        expect(server.create).not.toHaveBeenCalled();
    });

    it("publishes past a name that differs only in case, because a server does not", async () => {
        // The name is matched without regard to case on purpose: an address that differs
        // from another project's only by a capital letter is one an author reads as the
        // same address, and the two of them being different projects is the surprise this
        // refusal exists to prevent.
        server.list.mockResolvedValue(listed([projectRow("019fda5ba4fe799096aaab7585aa4799", "Driftwood")]));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT))
            .resolves.toEqual({ ok: false, problem: { kind: "name-taken" } });
    });

    it("puts the address back when connecting fails, and sends nothing", async () => {
        lore.failures.set(`publishToRemote ${ORIGIN}/driftwood ${REPOSITORY}`, new Error("loreserver said no"));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT))
            .rejects.toThrow("loreserver said no");

        expect(lore.calls).toEqual([
            "list",
            "register",
            `writeRemote ${ORIGIN}/driftwood`,
            `publishToRemote ${ORIGIN}/driftwood ${REPOSITORY}`,
            // The rollback `setRemote` already ran, unchanged.
            "writeRemote null",
        ]);
    });

    it("keeps the address when the send fails, because the project is published by then", async () => {
        // Taking it away would unpublish nothing - the row and the repository are both
        // on the server - and would hide the two buttons that finish the job.
        lore.failures.set("push", new Error("Branch has diverged, sync to merge remote changes"));

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", NEW_PROJECT))
            .rejects.toThrow("Branch has diverged");

        expect(lore.calls.filter((call) => call.startsWith("writeRemote")))
            .toEqual([`writeRemote ${ORIGIN}/driftwood`]);
    });

    it("refuses a project that is not under version control, before asking anything", async () => {
        repositoryId.value = undefined;

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .rejects.toThrow("not under version control");
        expect(lore.calls).toEqual([]);
    });

    it("hands back a list that could not be read, rather than registering a second time", async () => {
        server.list.mockResolvedValue({ ok: false, problem: { kind: "offline", detail: "" } });

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: false, problem: { kind: "unreachable" } });
        expect(lore.calls).toEqual(["list"]);
    });
});

/**
 * Whose sign-in a publish spends, and where it may send the project.
 *
 * Publishing ends by rewriting the project's own `.lore/config.toml`, and every send and get after
 * it goes wherever that says - so it is the request that most needs the author to have said which
 * account the project acts as. From a project's window that is the sign-in question; from the
 * launcher it is the act of making a project for the server picked there, which is only good for a
 * project with no server yet.
 */
describe("putting a project made for this machine alone on a server", () => {
    const steps = () => {
        const commit = vi.spyOn(manager as unknown as { commitWithKind: (...args: unknown[]) => Promise<unknown> }, "commitWithKind")
            .mockImplementation(async () => { lore.calls.push("commit"); return {}; });
        const init = vi.spyOn(manager, "initRepository").mockImplementation(async () => {
            lore.calls.push("init");
            repositoryId.value = REPOSITORY;
            return {} as never;
        });
        return { commit, init };
    };

    it("records what no version holds yet before it sends, under the app id", async () => {
        steps();
        await expect(manager.publishLocalProject(PROJECT, ORIGIN)).resolves.toEqual({ ok: true });
        expect(lore.calls).toEqual([
            "commit",
            "list",
            "register",
            `writeRemote ${ORIGIN}/com.ada.driftwood`,
            `publishToRemote ${ORIGIN}/com.ada.driftwood ${REPOSITORY}`,
            "push",
        ]);
    });

    it("puts a project under version control when it is under none", async () => {
        const { commit } = steps();
        repositoryId.value = undefined;
        await expect(manager.publishLocalProject(PROJECT, ORIGIN)).resolves.toEqual({ ok: true });
        expect(lore.calls.slice(0, 3)).toEqual(["init", "list", "register"]);
        expect(commit).not.toHaveBeenCalled();
    });

    it("goes on when there is nothing to record", async () => {
        steps().commit.mockRejectedValue(Object.assign(new Error("Nothing to commit"), { name: "NothingToCommitError" }));
        await expect(manager.publishLocalProject(PROJECT, ORIGIN)).resolves.toEqual({ ok: true });
    });

    it("leaves a project that has a server, or a server nobody is signed in to, as they are", async () => {
        const { commit, init } = steps();
        lore.remote.value = `${ORIGIN}/elsewhere`;
        await expect(manager.publishLocalProject(PROJECT, ORIGIN)).rejects.toThrow(/already connected/);
        lore.remote.value = null;
        await expect(manager.publishLocalProject(PROJECT, "lore://other:1")).resolves.toEqual({ ok: false, problem: { kind: "no-token" } });
        expect(commit).not.toHaveBeenCalled();
        expect(init).not.toHaveBeenCalled();
        expect(server.create).not.toHaveBeenCalled();
    });
});

describe("whose sign-in publishing uses", () => {
    function sessionUses(): Array<{ userId: string | null }> {
        return (state.get("versionControl.serverSessionProjects") as Array<{ userId: string | null }>) ?? [];
    }

    it("asks, from a project's own window, and records the yes for this project and server", async () => {
        server.list.mockResolvedValue(listed([projectRow()]));
        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood")).resolves.toEqual({ ok: true });

        expect(asker).toHaveBeenCalledTimes(1);
        expect(asker.mock.calls[0]![0]).toMatchObject({ session: { remoteOrigin: ORIGIN } });
        expect(sessionUses()).toEqual([expect.objectContaining({ remoteOrigin: ORIGIN, userId: "u1" })]);
    });

    it("sends nothing and writes nothing when the author says the project does not use it", async () => {
        asker.mockResolvedValue(false);

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: false, problem: { kind: "declined" } });
        // Not even the list: the server is asked over the sign-in the author just refused.
        expect(lore.calls).toEqual([]);
        expect(sessionUses()).toEqual([expect.objectContaining({ userId: null })]);
    });

    it("records nothing for a question closed without an answer, and publishes nothing", async () => {
        asker.mockResolvedValue(null);

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood"))
            .resolves.toEqual({ ok: false, problem: { kind: "declined" } });
        expect(lore.calls).toEqual([]);
        expect(sessionUses()).toEqual([]);
    });

    it("asks again after an earlier no, because choosing a server is asking again", async () => {
        server.list.mockResolvedValue(listed([projectRow()]));
        asker.mockResolvedValueOnce(false);
        await manager.publishProject(PROJECT, ORIGIN, "driftwood");

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood")).resolves.toEqual({ ok: true });
        expect(asker).toHaveBeenCalledTimes(2);
    });

    it("does not ask for a project the launcher has just made for the server picked there", async () => {
        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", { newProject: true }))
            .resolves.toEqual({ ok: true });

        expect(asker).not.toHaveBeenCalled();
        // The project uses that sign-in from now on: its first send is not asked about again.
        expect(sessionUses()).toEqual([expect.objectContaining({ remoteOrigin: ORIGIN, userId: "u1" })]);
    });

    it("will not move a project that already has a server from a window that is not its own", async () => {
        lore.remote.value = "lore://elsewhere.example.lan:41337/driftwood";

        await expect(manager.publishProject(PROJECT, ORIGIN, "driftwood", { newProject: true }))
            .rejects.toThrow("already connected to a server");
        expect(lore.calls).toEqual([]);
        expect(sessionUses()).toEqual([]);
    });

    it("will not publish an untrusted project at all", async () => {
        const app = fakeApp();
        (app as unknown as { projectTrustManager: { isTrusted: () => boolean } }).projectTrustManager = {
            isTrusted: () => false,
        };
        const guarded = new VcsManager(app, undefined, teamSessionCall, asker);

        await expect(guarded.publishProject(PROJECT, ORIGIN, "driftwood"))
            .rejects.toMatchObject({ code: "vcs/project-distrusted" });
        expect(asker).not.toHaveBeenCalled();
        expect(lore.calls).toEqual([]);
    });
});

describe("connecting a project while something else reads it", () => {
    it("leaves no session open on the address it replaced", async () => {
        // The panels read the project again the moment it uses a sign-in, which is while a
        // reconnect is closing the session to write the address.
        const written = vi.spyOn(lore.backend, "writeRemote").mockImplementation(async (_root, url) => { lore.remote.value = url; });
        let reading: Promise<unknown> | undefined;
        const closing = vi.spyOn(lore.backend, "closeStore").mockImplementation(async () => {
            reading ??= manager.getServerSession(PROJECT);
        });
        try {
            await manager.useServerSession(PROJECT, ORIGIN);
            await manager.setRemote(PROJECT, `${ORIGIN}/driftwood`);
            await reading;
            expect(reading).toBeDefined();
            await expect(manager.getServerSession(PROJECT)).resolves.toMatchObject({ session: { remoteOrigin: ORIGIN } });
        } finally {
            written.mockRestore();
            closing.mockRestore();
        }
    });
});
