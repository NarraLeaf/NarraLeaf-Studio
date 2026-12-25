// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VcsLocalRepository, VcsServerProject, VcsServerSession } from "@shared/types/vcs";
import { normalizeProjectPath } from "@shared/utils/recentProject";

/**
 * A team project in the launcher's list: marked as one, and asked about at the door while this
 * machine is not signed in to its server - and a project on this machine alone, put on a server.
 */

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) =>
            params ? `${key}(${Object.values(params).join("|")})` : key,
        has: () => false,
        tn: (key: string, count: number) => `${key}(${count})`,
        formatDate: (value: Date | number) => new Date(value).toISOString().slice(0, 10),
        locale: "en",
    }),
}));

const ORIGIN = "lore://team.example.lan:41337";
const PROJECT = { name: "Shared Game", path: "/projects/shared" };

const bridge = vi.hoisted(() => ({
    servers: [] as VcsServerSession[],
    repositories: [] as VcsLocalRepository[],
    launch: vi.fn(() => Promise.resolve()),
    detach: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
    trash: vi.fn<(path: string) => Promise<
        | { success: true; data: undefined }
        | { success: false; code?: string; error?: string }
    >>(() => Promise.resolve({ success: true, data: undefined })),
    selectFolder: vi.fn(),
    addRecent: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
    publish: vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve({ success: true, data: { ok: true } })),
    updated: vi.fn(),
    serverProjects: [] as VcsServerProject[],
    listServerProjects: vi.fn((_remoteOrigin: string) => Promise.resolve()),
    launchProjectWizard: vi.fn<(props: unknown) => Promise<unknown>>(() => Promise.resolve({ success: true, data: null })),
    settings: {} as Record<string, unknown>,
    missing: new Map<string, { name: string; path: string; reason: "folder-missing" }>(),
    /** How many of the next project-list reads find the server not answering. */
    listFailures: 0,
    connectionListeners: [] as Array<(message: { connection: Record<string, unknown> }) => void>,
}));

vi.mock("@/lib/settings/useGlobalSetting", () => ({
    useGlobalSetting: (key: string, resolve: (stored: unknown) => unknown) => resolve(bridge.settings[key]),
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        vcs: {
            listServers: () => Promise.resolve({ success: true, data: { servers: bridge.servers } }),
            listLocalRepositories: () => Promise.resolve({ success: true, data: { repositories: bridge.repositories } }),
            detachRecentProject: bridge.detach,
            publishProject: bridge.publish,
        },
        app: {
            trashRecentProject: bridge.trash,
            launchProjectWizard: bridge.launchProjectWizard,
            addRecentProject: bridge.addRecent,
        },
        selectFolder: bridge.selectFolder,
        workspace: { launch: bridge.launch },
        team: {
            open: (remoteOrigin: string) => Promise.resolve({
                success: true,
                data: { remoteOrigin, state: "idle", capabilities: [], since: 0 },
            }),
            connections: () => Promise.resolve({ success: true, data: { connections: [] } }),
            subscribe: () => Promise.resolve({ success: true, data: { ok: false, problem: { kind: "unsupported" } } }),
            unsubscribe: () => Promise.resolve({ success: true, data: undefined }),
            onEvent: () => ({ cancel: () => undefined }),
            onConnectionChanged: (listener: (message: { connection: Record<string, unknown> }) => void) => {
                bridge.connectionListeners.push(listener);
                return { cancel: () => { bridge.connectionListeners = bridge.connectionListeners.filter(entry => entry !== listener); } };
            },
            call: async (remoteOrigin: string, method: string, params?: unknown) => {
                if (method === "projects.update") bridge.updated(params);
                if (method !== "projects.list") return { success: true, data: { ok: false, problem: { kind: "unsupported" } } };
                await bridge.listServerProjects(remoteOrigin);
                if (bridge.listFailures > 0) {
                    bridge.listFailures -= 1;
                    return { success: true, data: { ok: false, problem: { kind: "offline", detail: "no session with that server" } } };
                }
                return { success: true, data: { ok: true, value: { projects: bridge.serverProjects } } };
            },
        },
    }),
}));

vi.mock("@/lib/app/hooks/useRecentProjects", () => ({
    useRecentProjects: () => [PROJECT],
    useRemoveRecentProject: () => vi.fn(),
    useRevealRecentProject: () => vi.fn(),
    useRecentProjectIcons: () => new Map(),
    useMissingRecentProjects: () => bridge.missing,
}));

vi.mock("@/lib/app/hooks/useHomeDir", () => ({ useHomeDir: () => undefined }));

/** What Add Server was mounted with, on the way through to the real one. */
const modalProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock("@/apps/settings/panels", async importOriginal => {
    const real = await importOriginal<typeof import("@/apps/settings/panels")>();
    const React = await import("react");
    return {
        ...real,
        AddServerModal: (props: Parameters<typeof real.AddServerModal>[0]) => {
            modalProps.last = props as unknown as Record<string, unknown>;
            return React.createElement(real.AddServerModal, props);
        },
    };
});

import { signInWithBrowser, signInWithPassword } from "@/lib/vcs/servers";
import { ProjectsTab } from "./ProjectsTab";

beforeEach(() => {
    bridge.repositories = [{ ...PROJECT, remoteOrigin: ORIGIN }];
    bridge.servers = [];
    bridge.launch.mockClear();
    bridge.detach.mockClear();
    bridge.trash.mockClear();
    bridge.publish.mockClear();
    bridge.updated.mockClear();
    bridge.serverProjects = [];
    bridge.listServerProjects.mockClear();
    bridge.launchProjectWizard.mockClear();
    bridge.selectFolder.mockReset();
    bridge.selectFolder.mockResolvedValue({ success: true, data: { path: null } });
    bridge.addRecent.mockClear();
    bridge.settings = {};
    bridge.missing = new Map();
    bridge.listFailures = 0;
    bridge.connectionListeners = [];
});

afterEach(cleanup);

function row(): HTMLElement {
    return screen.getByText(PROJECT.name).closest("button") as HTMLElement;
}

describe("a team project in the launcher", () => {
    it("is marked as one", async () => {
        bridge.servers = [{ remoteOrigin: ORIGIN, name: "Blackwood Studio" } as VcsServerSession];
        render(<ProjectsTab />);

        await waitFor(() => expect(document.querySelector("[data-recent-team='connected']")).not.toBeNull());
        expect(document.querySelector("[data-recent-team]")?.getAttribute("data-tip"))
            .toBe("launcher.projects.team.on(Blackwood Studio)");
    });

    it("opens while this machine is connected to its server", async () => {
        bridge.servers = [{ remoteOrigin: ORIGIN, name: "Blackwood Studio" } as VcsServerSession];
        render(<ProjectsTab />);

        fireEvent.click(row());
        await waitFor(() => expect(bridge.launch).toHaveBeenCalledWith({ projectPath: PROJECT.path }, true));
    });

    it("asks before opening once disconnected, and makes it personal from there", async () => {
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='disconnected']")).not.toBeNull());
        expect(screen.getByText("launcher.projects.team.signedOut(team.example.lan)")).toBeTruthy();

        fireEvent.click(row());
        await screen.findByText("launcher.projects.team.gate.title(team.example.lan)");
        expect(bridge.launch).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("launcher.projects.team.gate.detach"));
        await waitFor(() => expect(bridge.detach).toHaveBeenCalledWith(PROJECT.path));
    });

    it("opens without signing in when that is what was asked for", async () => {
        // The only way in for a project on a Lore server that is not a Team server.
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='disconnected']")).not.toBeNull());
        fireEvent.click(row());
        fireEvent.click(await screen.findByText("launcher.projects.team.gate.openAnyway"));
        await waitFor(() => expect(bridge.launch).toHaveBeenCalledWith({ projectPath: PROJECT.path }, true));
    });

    it("starts signing in at the machine the project is on", async () => {
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='disconnected']")).not.toBeNull());
        fireEvent.click(row());
        fireEvent.click(await screen.findByText("launcher.projects.team.gate.signIn"));
        await waitFor(() => expect(document.querySelector<HTMLInputElement>("[data-servers-seam='field-address']")?.value).toBe("team.example.lan"));
        // Without these the dialog opens and no way of signing in from it works.
        expect(modalProps.last).toMatchObject({ signInWithBrowser, signInWithPassword });
        expect(bridge.launch).not.toHaveBeenCalled();
    });

    it("asks again before moving the folder to the trash", async () => {
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='disconnected']")).not.toBeNull());

        fireEvent.contextMenu(row());
        fireEvent.click(await screen.findByText("launcher.projects.removeProject"));
        expect(bridge.trash).not.toHaveBeenCalled();

        fireEvent.click(await screen.findByText("launcher.projects.removeProjectConfirm.confirm"));
        await waitFor(() => expect(bridge.trash).toHaveBeenCalledWith(PROJECT.path));
    });

    it("gates a team project picked with Open Folder once disconnected, instead of opening it", async () => {
        const picked = { path: "/projects/picked", name: "Picked Game", remoteOrigin: ORIGIN };
        bridge.selectFolder.mockResolvedValue({ success: true, data: { path: picked.path, repository: picked } });
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='disconnected']")).not.toBeNull());

        fireEvent.click(screen.getByLabelText("launcher.projects.openFolder"));
        await screen.findByText("launcher.projects.team.gate.title(team.example.lan)");
        expect(bridge.addRecent).toHaveBeenCalledWith(picked.name, picked.path);
        expect(bridge.launch).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("launcher.projects.team.gate.detach"));
        await waitFor(() => expect(bridge.detach).toHaveBeenCalledWith(picked.path));
    });

    it("opens a team project picked with Open Folder while this machine is connected", async () => {
        bridge.servers = [signedIn()];
        const picked = { path: "/projects/picked", name: "Picked Game", remoteOrigin: ORIGIN };
        bridge.selectFolder.mockResolvedValue({ success: true, data: { path: picked.path, repository: picked } });
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='connected']")).not.toBeNull());

        fireEvent.click(screen.getByLabelText("launcher.projects.openFolder"));
        await waitFor(() => expect(bridge.launch).toHaveBeenCalledWith({ projectPath: picked.path }, true));
        expect(screen.queryByText("launcher.projects.team.gate.title")).toBeNull();
    });

    it("shows the gate raised by the File menu", async () => {
        render(<ProjectsTab incomingTeamGate={{
            project: { name: "Picked Game", path: "/projects/picked" },
            team: { remoteOrigin: ORIGIN, server: "team.example.lan:41337", connected: false },
            at: 1,
        }} />);

        await screen.findByText("launcher.projects.team.gate.title(team.example.lan:41337)");
        expect(bridge.launch).not.toHaveBeenCalled();
    });
});

describe("the project row menu", () => {
    it("moves a local project folder to the trash only after confirmation", async () => {
        bridge.repositories = [];
        render(<ProjectsTab />);

        fireEvent.click(screen.getByLabelText(`launcher.projects.moreActionsNamed(${PROJECT.name})`));
        fireEvent.click(await screen.findByText("launcher.projects.removeProject"));
        expect(bridge.trash).not.toHaveBeenCalled();
        await screen.findByText("launcher.projects.removeProjectConfirm.title");

        fireEvent.click(screen.getByText("launcher.projects.removeProjectConfirm.confirm"));
        await waitFor(() => expect(bridge.trash).toHaveBeenCalledWith(PROJECT.path));
    });

    it("does not offer to trash a project whose folder is already gone", async () => {
        bridge.repositories = [];
        bridge.missing = new Map([[normalizeProjectPath(PROJECT.path), { ...PROJECT, reason: "folder-missing" }]]);
        render(<ProjectsTab />);

        fireEvent.click(screen.getByLabelText(`launcher.projects.moreActionsNamed(${PROJECT.name})`));
        await screen.findByText("launcher.projects.removeFromRecent");
        expect(screen.queryByText("launcher.projects.removeProject")).toBeNull();
    });

    it("asks to close the window when the project is still open", async () => {
        bridge.repositories = [];
        bridge.trash.mockResolvedValueOnce({ success: false, code: "recent-project-open" });
        render(<ProjectsTab />);

        fireEvent.click(screen.getByLabelText(`launcher.projects.moreActionsNamed(${PROJECT.name})`));
        fireEvent.click(await screen.findByText("launcher.projects.removeProject"));
        fireEvent.click(await screen.findByText("launcher.projects.removeProjectConfirm.confirm"));

        expect(await screen.findByText("launcher.projects.errorProjectOpen")).toBeTruthy();
    });
});

describe("a project on this machine alone", () => {
    const upload = async () => {
        bridge.servers = [signedIn()];
        bridge.repositories = [{ ...PROJECT, repositoryId: SHARED_ID }];
        bridge.settings = { "team.activeAccount": { remoteOrigin: ORIGIN, chosenAt: 1 } };
        render(<ProjectsTab />);
        await waitFor(() => expect(bridge.listServerProjects).toHaveBeenCalled());
        fireEvent.contextMenu(row());
        fireEvent.click(await screen.findByText("launcher.projects.team.upload.action(Blackwood Studio)"));
        fireEvent.click(await screen.findByText("launcher.projects.team.upload.confirm"));
    };

    it("is put on the account's server, named there, and opened", async () => {
        await upload();
        await waitFor(() => expect(bridge.launch).toHaveBeenCalledWith({ projectPath: PROJECT.path }, true));
        // No name: the main process reads the app id it goes under out of the project.
        expect(bridge.publish).toHaveBeenCalledWith(PROJECT.path, ORIGIN, "");
        expect(bridge.updated).toHaveBeenCalledWith({ project: SHARED_ID, title: PROJECT.name });
    });

    it("stays as it was when the server will not take it, and says why", async () => {
        bridge.publish.mockResolvedValueOnce({ success: true, data: { ok: false, problem: { kind: "name-taken" } } });
        await upload();
        expect(await screen.findByText("launcher.projects.team.upload.taken")).toBeTruthy();
        expect(bridge.launch).not.toHaveBeenCalled();
        expect(bridge.updated).not.toHaveBeenCalled();
    });

    it("is not offered one with no server signed in to, nor for a team project", async () => {
        bridge.repositories = [{ ...PROJECT, repositoryId: SHARED_ID }];
        const first = render(<ProjectsTab />);
        fireEvent.contextMenu(row());
        await screen.findByText("launcher.projects.removeFromRecent");
        expect(document.body.textContent).not.toContain("launcher.projects.team.upload.action");
        first.unmount();

        bridge.servers = [signedIn()];
        bridge.repositories = [{ ...PROJECT, repositoryId: SHARED_ID, remoteOrigin: ORIGIN }];
        render(<ProjectsTab />);
        await waitFor(() => expect(document.querySelector("[data-recent-team='connected']")).not.toBeNull());
        fireEvent.contextMenu(row());
        await screen.findByText("launcher.projects.team.gate.detach");
        expect(document.body.textContent).not.toContain("launcher.projects.team.upload.action");
    });
});

/** Sixteen bytes as hex, which is what `.lore/id` holds and what a server lists. */
const SHARED_ID = "019fda5ba4fe799096aaab7585aa4722";
const OTHER_ID = "029fda5ba4fe799096aaab7585aa4733";
const NEWER_ID = "039fda5ba4fe799096aaab7585aa4744";

function signedIn(): VcsServerSession {
    return {
        authUrl: "https://team.example.lan:54080",
        remoteOrigin: ORIGIN,
        name: "Blackwood Studio",
        account: {
            userId: "u-1",
            displayName: "Ada Blackwood",
            username: "ada",
            email: "ada@example.com",
            identity: "Ada Blackwood <ada@example.com>",
            expiresAt: 0,
        },
        signedInAt: 1,
    };
}

function serverProject(id: string, name: string, lastAt: number): VcsServerProject {
    return {
        id,
        name,
        description: "",
        createdAt: 0,
        remote: `${ORIGIN}/${name.toLowerCase().replace(/ /g, "-")}`,
        history: { revisions: 2, lastAt },
    };
}

function unclonedIds(): string[] {
    return [...document.querySelectorAll("[data-uncloned-project]")]
        .map(row => row.getAttribute("data-uncloned-project") ?? "");
}

/**
 * Under `team.projectsPlacement = "projects"`, the default, the home list also carries the team
 * projects on the account's server that this machine has no copy of yet - after its own, newest
 * first, and asking before cloning one.
 */
describe("team projects not yet cloned", () => {
    beforeEach(() => {
        bridge.servers = [signedIn()];
        bridge.repositories = [{ ...PROJECT, repositoryId: SHARED_ID, remoteOrigin: ORIGIN }];
        bridge.serverProjects = [
            serverProject(SHARED_ID, "Shared Game", 5),
            serverProject(OTHER_ID, "Older Tale", 10),
            serverProject(NEWER_ID, "Newer Tale", 20),
        ];
    });

    it("are listed after this machine's projects, the most recently changed first", async () => {
        render(<ProjectsTab />);

        await waitFor(() => expect(unclonedIds()).toEqual([NEWER_ID, OTHER_ID]));
        const group = document.querySelector("[data-projects-uncloned]")!;
        expect(group.textContent).toContain("launcher.projects.team.uncloned(Blackwood Studio)");
        // After the row for the copy that is here, not before it.
        expect(row().compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("are read again once a server that was not answering comes up", async () => {
        // Studio had just started: the first read gave up before the session opened.
        bridge.listFailures = 1;
        render(<ProjectsTab />);

        await screen.findByText("launcher.projects.team.listFailed(launcher.servers.problem.unreachable)");
        expect(bridge.listServerProjects).toHaveBeenCalledTimes(1);

        const ready = { remoteOrigin: ORIGIN, state: "ready", capabilities: [], since: 2, session: "s-1" };
        for (const listener of [...bridge.connectionListeners]) listener({ connection: ready });

        await waitFor(() => expect(unclonedIds()).toEqual([NEWER_ID, OTHER_ID]));
        expect(document.querySelector("[data-team-list-problem]")).toBeNull();
        expect(bridge.listServerProjects).toHaveBeenCalledTimes(2);

        // The same session announced again is not a reason to read again.
        for (const listener of [...bridge.connectionListeners]) listener({ connection: { ...ready } });
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(bridge.listServerProjects).toHaveBeenCalledTimes(2);
    });

    it("count a personal copy with the same id as not cloned", async () => {
        // Converted to a personal project: same `.lore/id`, no longer pointed at the server.
        bridge.repositories = [{ ...PROJECT, repositoryId: SHARED_ID }];
        render(<ProjectsTab />);

        await waitFor(() => expect(unclonedIds()).toEqual([NEWER_ID, OTHER_ID, SHARED_ID]));
    });

    it("ask before cloning, and hand the wizard the project's address", async () => {
        render(<ProjectsTab />);

        fireEvent.click(await waitFor(() => {
            const node = document.querySelector<HTMLElement>(`[data-uncloned-project='${NEWER_ID}']`);
            if (node === null) throw new Error("no row");
            return node;
        }));
        await screen.findByText("launcher.projects.team.clone.title");
        expect(bridge.launchProjectWizard).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("launcher.projects.team.clone.confirm"));
        await waitFor(() => expect(bridge.launchProjectWizard)
            .toHaveBeenCalledWith(expect.objectContaining({ remoteUrl: `${ORIGIN}/newer-tale` })));
    });

    it("open their details from the row's menu", async () => {
        render(<ProjectsTab />);

        const target = await waitFor(() => {
            const node = document.querySelector<HTMLElement>(`[data-uncloned-project='${OTHER_ID}']`);
            if (node === null) throw new Error("no row");
            return node;
        });
        fireEvent.contextMenu(target);
        fireEvent.click(await screen.findByText("launcher.projects.team.details"));
        await waitFor(() => expect(document.querySelector(`[data-projects-detail='${OTHER_ID}']`)).not.toBeNull());
    });

    it("stay on the Team tab when the setting puts them there", async () => {
        bridge.settings = { "team.projectsPlacement": "team" };
        render(<ProjectsTab />);

        await screen.findByText(PROJECT.name);
        await waitFor(() => expect(document.querySelector("[data-recent-team='connected']")).not.toBeNull());
        expect(bridge.listServerProjects).not.toHaveBeenCalled();
        expect(document.querySelector("[data-projects-uncloned]")).toBeNull();
    });
});

describe("the add button", () => {
    it("offers a team project on the account's server beside a project here", async () => {
        bridge.servers = [signedIn()];
        render(<ProjectsTab />);
        await waitFor(() => expect(bridge.listServerProjects).toHaveBeenCalled());

        fireEvent.click(document.querySelector("[data-projects-action='add']")!);
        expect(await screen.findByText("launcher.projects.team.newOn(Blackwood Studio)")).toBeTruthy();
        expect(screen.getAllByText("launcher.projects.addProject").length).toBeGreaterThan(0);
        expect(bridge.launchProjectWizard).not.toHaveBeenCalled();
    });

    it("goes straight to the wizard with no Team server signed in", async () => {
        render(<ProjectsTab />);
        await screen.findByText(PROJECT.name);

        fireEvent.click(document.querySelector("[data-projects-action='add']")!);
        await waitFor(() => expect(bridge.launchProjectWizard).toHaveBeenCalled());
    });
});
