import { beforeEach, describe, expect, it, vi } from "vitest";
import { teamProjectDocTopic, type TeamConnection } from "@shared/types/team";
import { KERNEL_VERSION } from "@shared/authority/kernel";
import { createEmptyStoryDocument } from "@shared/story/storyModel";
import { applyStoryOpToDocument } from "@shared/story/applyStoryOp";
import type { StoryBlock, StoryDocument } from "@shared/types/story";
import type { DocumentSource } from "@shared/documents/documentSource";
import { pushProjectDocumentSource, readProjectDataFromSource } from "@/lib/app/documentSource";
import type { WorkspaceFreezeReason } from "@/lib/app/writeFreeze";
import { Services, type WorkspaceContext } from "../services";
import { translate } from "@/lib/i18n";
import { TeamDocumentsService, unsharedNotice } from "./TeamDocumentsService";
import type { TeamDocSync } from "./teamDocSync";
import { getTeamAreaLimit, outsideTeamAreas } from "./teamAreaLimit";

const team = vi.hoisted(() => ({
    /** Where the connection stands when the project asks for it. */
    connection: null as unknown,
    connected: new Set<(message: unknown) => void>(),
    /** Whoever listens for what the server publishes. */
    events: new Set<(message: unknown) => void>(),
    calls: [] as Array<{ method: string; params: Record<string, unknown> }>,
    answer: (_method: string, _params: Record<string, unknown>): unknown => ({ ok: false, problem: { kind: "offline" } }),
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        team: {
            open: async () => ({ success: true, data: team.connection }),
            onConnectionChanged: (listener: (message: unknown) => void) => {
                team.connected.add(listener);
                return { cancel: () => team.connected.delete(listener) };
            },
            subscribe: async () => ({ success: true }),
            unsubscribe: async () => ({ success: true }),
            onEvent: (listener: (message: unknown) => void) => {
                team.events.add(listener);
                return { cancel: () => team.events.delete(listener) };
            },
        },
    }),
}));
vi.mock("@/lib/team/teamCall", () => ({
    announceClient: async () => ({ ok: true }),
    teamCall: async (_remote: string, method: string, params: Record<string, unknown>) => {
        team.calls.push({ method, params });
        return team.answer(method, params);
    },
}));
vi.mock("./teamFilePorts", () => ({
    resumeTeamTransfers: async () => undefined,
    createTeamFilePorts: () => ({
        list: async () => [],
        read: async () => null,
        flush: async () => undefined,
        reload: async () => undefined,
        digest: async () => "",
        observe: () => () => undefined,
    }),
}));
vi.mock("./teamDocWiring", () => ({
    TeamDocWiring: class {
        public install(): void {}
        public apply(): void {}
        public abandoned(): boolean { return true; }
        public show(): void {}
    },
}));

describe("a project opened before its server has answered", () => {
    const REMOTE = "lore://team.example";
    const PROJECT = "project-1";
    const NOW = "2026-12-21T00:00:00.000Z";
    const STORY = "00000000-0000-4000-8000-000000000001";
    const connection = (state: TeamConnection["state"], capabilities: string[] = state === "ready" ? ["documents"] : []) => ({
        remoteOrigin: REMOTE, state, capabilities, since: 0, ...(state === "ready" ? { session: "link-1" } : {}),
    });
    const connect = (to: ReturnType<typeof connection>) => {
        for (const listener of [...team.connected]) listener({ connection: to });
    };
    const settle = () => new Promise(resolve => setTimeout(resolve, 20));

    beforeEach(() => {
        team.connected.clear();
        team.events.clear();
        team.calls.length = 0;
        team.answer = (method, params) => {
            if (method === "doc.head") return { ok: true, value: { kernel: KERNEL_VERSION, compatible: true, session: "link-1", seq: 4, prunedThrough: 0, mayEdit: true } };
            if (method === "doc.changes") return { ok: true, value: { seq: 4, effects: [] } };
            if (method === "doc.intent") return { ok: true, value: { effect: { seq: 5, clientId: params.clientId, document: params.document, op: params.op, by: "ada", at: NOW } } };
            return { ok: false, problem: { kind: "unsupported" } };
        };
    });

    /** A workspace on that server, with `store` as the last session left it. */
    function workspace(store: unknown, signedIn = true) {
        let next = 100;
        const world = {
            store,
            /** Held, the next write of the follow's state waits for it before it lands. */
            slow: null as Promise<void> | null,
            story: createEmptyStoryDocument({ id: STORY, name: "Story", now: NOW, generateId: () => `00000000-0000-4000-8000-${(++next).toString(16).padStart(12, "0")}` }) as StoryDocument,
            write(id: string) {
                const block = { id, kind: "nodeAction", parentId: null, childrenIds: [], payload: { action: "narration", text: { textId: `t-${id}`, role: "narration", value: id } } } as unknown as StoryBlock;
                applyStoryOpToDocument(world.story, { op: "insert-block", sceneId: Object.keys(world.story.scenes)[0]!, block, target: { parentId: null } } as never, { now: NOW });
            },
        };
        const said: Record<string, unknown>[] = [];
        let serverChanged = (): void => undefined;
        const versionControl = {
            setRemote: vi.fn(async () => undefined),
            useServerSession: vi.fn(async (): Promise<unknown> => ({ session: null, available: null, declined: false })),
        };
        const services: Partial<Record<Services, unknown>> = {
            [Services.VersionControl]: {
                ...versionControl,
                getInfo: async () => ({ repositoryId: PROJECT }),
                getRemote: async () => `${REMOTE}/${PROJECT}`,
                getServerSession: async () => (signedIn ? {} : null),
                setTeamManaged: () => undefined,
                onServerChanged: (listener: () => void) => { serverChanged = listener; return () => undefined; },
                commit: async () => ({ revision: "r1" }),
            },
            [Services.Story]: {
                loadAllStories: async () => undefined,
                snapshotLoadedDocuments: () => ({ [STORY]: structuredClone(world.story) }),
                restoreTeamDocuments: (stories: Record<string, StoryDocument>) => { world.story = structuredClone(stories[STORY]!); },
                listStories: () => [{ id: STORY, name: "Story" }],
                flushPendingChanges: async () => undefined,
            },
            [Services.ServiceAssets]: {
                readStore: async () => ({ ok: true, data: structuredClone(world.store) }),
                writeStore: async (_name: string, written: unknown) => { world.store = structuredClone(written); return { ok: true }; },
            },
            [Services.FileSystem]: {
                createDir: async () => ({ ok: true }),
                write: async (_path: string, text: string) => {
                    const slow = world.slow;
                    world.slow = null;
                    await slow;
                    world.store = JSON.parse(text);
                    return { ok: true };
                },
            },
            [Services.WorkspaceFreeze]: { getReason: () => null, onChanged: () => () => undefined, thaw: () => undefined },
            [Services.UI]: { notifications: { warning: () => undefined, info: (message: string, detail?: string) => { said.push({ message, detail }); }, show: (options: Record<string, unknown>) => { said.push(options); return ""; } } },
            [Services.History]: { setManagedScopes: () => undefined },
        };
        const ctx = {
            commandLineRun: false,
            project: { getConfig: () => ({ projectPath: "/project" }), resolve: (...parts: string[]) => parts.join("/") },
            services: { get: (id: Services) => services[id] ?? {} },
        } as unknown as WorkspaceContext;
        const service = new TeamDocumentsService();
        const open = () => (service as unknown as { init(ctx: WorkspaceContext, depend: () => Promise<void>): Promise<void> }).init(ctx, async () => undefined);
        /** As the workspace brings a service up, which is what lets it be asked for its context later. */
        const bringUp = () => service.initialize(ctx, async () => undefined);
        return { world, service, versionControl, said, signIn: () => { signedIn = true; serverChanged(); }, open, bringUp, close: () => service.dispose(ctx) };
    }
    const followed = () => ({ version: 1, project: PROJECT, state: { seq: 4, files: {} } });
    const sent = () => team.calls.filter(call => call.method === "doc.intent").map(call => call.params.op as { op: string; block?: { id: string } });

    it("sends what the author wrote meanwhile once it does", async () => {
        team.connection = connection("connecting");
        const { world, service, open, close } = workspace(followed());
        await open();
        world.write("early");
        await settle();
        expect(service.getView()?.state).toBe("offline");
        world.write("later");
        connect(connection("ready"));
        await vi.waitFor(() => expect(service.getView()?.state).toBe("online"));
        expect(sent().map(op => op.block?.id).sort()).toEqual(["early", "later"]);
        close();
    });

    it("keeps where a personal copy came from when the follow was still saving its state as the copy was made", async () => {
        // That write was on its way to disk. It landed after the record of where the copy came
        // from, and replaced it: the copy could no longer be put back on the team project.
        team.connection = connection("ready");
        const { world, service, bringUp } = workspace(followed());
        await bringUp();
        await vi.waitFor(() => expect(service.getView()?.state).toBe("online"));
        let land!: () => void;
        world.slow = new Promise<void>(resolve => (land = resolve));
        // A teammate's edit arrives, and this window saves where it stands.
        const block = { id: "theirs", kind: "nodeAction", parentId: null, childrenIds: [], payload: { action: "narration", text: { textId: "t-theirs", role: "narration", value: "theirs" } } };
        const effect = { seq: 5, clientId: "bob:1", by: "bob", at: NOW, document: { doc: "story", storyId: STORY }, op: { op: "insert-block", sceneId: Object.keys(world.story.scenes)[0]!, block, target: { parentId: null } } };
        for (const listener of [...team.events]) listener({ remoteOrigin: REMOTE, topic: teamProjectDocTopic(PROJECT), payload: { kind: "doc-effect", effect } });
        await vi.waitFor(() => expect(world.slow).toBeNull());

        const made = service.detach();
        await settle();
        land();
        await made;
        await settle();

        expect(world.store).toMatchObject({ project: PROJECT, detached: { remote: `${REMOTE}/${PROJECT}` } });
        expect(service.getDetached()).toEqual({ remote: `${REMOTE}/${PROJECT}`, project: PROJECT });
    });

    describe("putting a personal copy back", () => {
        const copy = () => ({ ...followed(), detached: { remote: `${REMOTE}/${PROJECT}` } });

        it("asks for the sign-in first, and leaves the copy as it was when the author says no", async () => {
            team.connection = connection("ready");
            const { service, versionControl, bringUp, close } = workspace(copy(), false);
            await bringUp();
            await vi.waitFor(() => expect(service.getDetached()).not.toBeNull());
            versionControl.useServerSession.mockResolvedValue({ session: null, available: {}, declined: true });
            expect(await service.reconnect()).toBe("sign-in-unused");
            expect(versionControl.useServerSession).toHaveBeenCalledWith(REMOTE);
            expect(versionControl.setRemote).not.toHaveBeenCalled();
            expect(service.getDetached()).not.toBeNull();
            versionControl.useServerSession.mockResolvedValue({ session: null, available: null, declined: false });
            expect(await service.reconnect()).toBe("signed-out");
            close();
        });

        it("follows the project again once they say yes", async () => {
            team.connection = connection("ready");
            const { service, versionControl, bringUp, close, signIn } = workspace(copy(), false);
            await bringUp();
            await vi.waitFor(() => expect(service.getDetached()).not.toBeNull());
            versionControl.useServerSession.mockImplementation(async () => { signIn(); return { session: {}, available: null, declined: false }; });
            expect(await service.reconnect()).toBe("connected");
            expect(service.getDetached()).toBeNull();
            expect(service.isActive()).toBe(true);
            close();
        });

        it("sends what was written in a copy the launcher made, which kept no record of what was agreed", async () => {
            team.connection = connection("ready");
            const first = workspace(copy(), false);
            await first.bringUp();
            await vi.waitFor(() => expect(first.service.getDetached()).not.toBeNull());
            expect(first.world.store).toMatchObject({ detached: { remote: `${REMOTE}/${PROJECT}` } });
            first.world.write("in-the-copy");
            first.close();

            // Opened again before going back: what was agreed is still what the copy began as.
            const { world, service, versionControl, bringUp, close, signIn } = workspace(first.world.store, false);
            world.story = first.world.story;
            await bringUp();
            await vi.waitFor(() => expect(service.getDetached()).not.toBeNull());
            versionControl.useServerSession.mockImplementation(async () => { signIn(); return { session: {}, available: null, declined: false }; });
            expect(await service.reconnect()).toBe("connected");
            expect(sent().map(op => op.block?.id)).toEqual(["in-the-copy"]);
            expect(world.store).not.toHaveProperty("detached");
            close();
        });

        it("stays a personal copy, to be tried again, when the server cannot be followed", async () => {
            team.connection = connection("ready", ["projects"]);
            const { service, versionControl, bringUp, close, signIn } = workspace(copy(), false);
            await bringUp();
            await vi.waitFor(() => expect(service.getDetached()).not.toBeNull());
            versionControl.useServerSession.mockImplementation(async () => { signIn(); return { session: {}, available: null, declined: false }; });
            expect(await service.reconnect()).toBe("unreachable");
            expect(service.getDetached()).not.toBeNull();
            close();
        });
    });

    it("begins to follow the project the moment it uses a sign-in, without being opened again", async () => {
        team.connection = connection("ready");
        const { service, open, close, signIn } = workspace(followed(), false);
        await open();
        await settle();
        expect(service.isActive()).toBe(false);
        signIn();
        await vi.waitFor(() => expect(service.getView()?.state).toBe("online"));
        close();
        signIn();
        await settle();
        expect(service.isActive()).toBe(false);
    });

    it("says which parts are the author's when the server keeps them to some, once however often", async () => {
        team.connection = connection("ready");
        const { service, said, bringUp: open, close } = workspace(followed());
        const head = team.answer;
        team.answer = (method, params) => method === "doc.head"
            ? { ok: true, value: { kernel: KERNEL_VERSION, compatible: true, session: "link-1", seq: 4, prunedThrough: 0, mayEdit: true, areas: ["story"] } }
            : head(method, params);
        await open();
        await vi.waitFor(() => expect(service.getView()?.state).toBe("online"));
        expect(getTeamAreaLimit()).toEqual(["story"]);
        expect(outsideTeamAreas(getTeamAreaLimit(), "editor/ui/ui.json")).toBe(true);
        expect(outsideTeamAreas(getTeamAreaLimit(), "editor/story/index.json")).toBe(false);
        expect(outsideTeamAreas(getTeamAreaLimit(), undefined)).toBe(false);

        const notify = (notice: unknown) => (service as unknown as { notify(ctx: unknown, notice: unknown): void }).notify((service as unknown as { getContext(): unknown }).getContext(), notice);
        notify({ kind: "refused", reason: "refused", detail: "you may not edit the ui of this project" });
        notify({ kind: "refused", reason: "area", detail: "ui" });
        notify({ kind: "refused", reason: "refused", detail: "Lin holds asset 1e4a32fa-0000 until 2026-12-22T10:00:00.000Z" });
        expect(said).toHaveLength(3);
        expect(said[0]).toEqual(said[1]);
        expect(JSON.stringify(said)).not.toContain("you may not edit");
        expect(String(said[2]!.detail)).toContain("Lin");
        expect(String(said[2]!.detail)).not.toContain("1e4a32fa");
        close();
        expect(getTeamAreaLimit()).toBeNull();
    });

    it("names the version local work was kept in, rather than its hash", async () => {
        team.connection = connection("ready");
        const { service, said, bringUp, close } = workspace(followed());
        await bringUp();
        const revision = "3e6a30beb393d8b4eec0722765bdcd7107a1ea25af673d9ab2d7bdc66482bf55";
        (service as unknown as { notify(ctx: unknown, notice: unknown): void })
            .notify((service as unknown as { getContext(): unknown }).getContext(), { kind: "local-kept", revision });
        expect(said).toHaveLength(1);
        expect(JSON.stringify(said)).not.toContain(revision);
        expect(said[0]!.detail).toBe(translate("workspace.shell.team.docs.localKeptCommit"));
        close();
    });

    it("keeps where the copy stood when the author is not signed in at all, for a session that is", async () => {
        team.connection = connection("offline");
        const { world, open, close } = workspace(followed(), false);
        const agreed = structuredClone(world.story);
        await open();
        world.write("early");
        await settle();
        close();
        expect((world.store as { state: unknown }).state).toMatchObject({ seq: 4, offline: { seq: 4, stories: { [STORY]: JSON.parse(JSON.stringify(agreed)) } } });
    });

    it("begins to follow a project it has not followed before once the server says it can", async () => {
        team.connection = connection("connecting");
        const { service, open, close } = workspace(null);
        await open();
        await settle();
        expect(service.isActive()).toBe(false);
        team.connection = connection("ready");
        connect(connection("ready"));
        await vi.waitFor(() => expect(service.isActive()).toBe(true));
        close();
    });

    it("does not begin for a workspace that closed while it waited", async () => {
        team.connection = connection("connecting");
        const { service, open, close } = workspace(null);
        await open();
        await settle();
        close();
        team.connection = connection("ready");
        connect(connection("ready"));
        await settle();
        expect(service.isActive()).toBe(false);
        expect(team.connected.size).toBe(0);
    });

    it("leaves a project alone whose server does not hold its documents", async () => {
        team.connection = connection("connecting");
        const { service, open, close } = workspace(null);
        await open();
        await settle();
        team.connection = connection("ready", ["projects"]);
        connect(connection("ready", ["projects"]));
        await settle();
        expect(service.isActive()).toBe(false);
        close();
    });
});

describe("looking at a past version", () => {
    /**
     * A workspace whose editors hold one text: the present's, or a version's while one is shown.
     * Leaving a version re-reads the present from disk, which takes until `reread` is called.
     */
    function workspace() {
        const disk = "present";
        const world = { held: disk, log: [] as string[], source: null as DocumentSource | null };
        let reason: WorkspaceFreezeReason | null = null;
        let reload: Promise<void> | null = null;
        let reread!: () => void;
        const watchers = new Set<(reason: WorkspaceFreezeReason | null) => void>();
        const freeze = {
            getReason: () => reason,
            onChanged: (watch: (reason: WorkspaceFreezeReason | null) => void) => {
                watchers.add(watch);
                return () => watchers.delete(watch);
            },
            showRevision: async (source: DocumentSource) => {
                world.source = source;
                reason = { kind: "revision", revision: "r1" } as WorkspaceFreezeReason;
                world.held = "past";
            },
            thaw: () => {
                reason = null;
                reload = new Promise<void>(resolve => (reread = resolve)).then(() => {
                    world.held = disk;
                    world.log.push("read the present again");
                    reload = null;
                });
                for (const watch of watchers) watch(null);
            },
            freeze: async () => undefined,
        };
        const services = {
            get: (id: Services) => {
                if (id === Services.WorkspaceFreeze) return freeze;
                if (id === Services.WorkspaceReload) return { whenIdle: async () => { while (reload !== null) await reload; } };
                if (id === Services.FileSystem) return {};
                throw new Error(`No service ${id}`);
            },
        };
        const ctx = { project: { getConfig: () => ({ projectPath: "/project" }), resolve: (...parts: string[]) => parts.join("/") }, services } as unknown as WorkspaceContext;
        const sync = {
            readVersion: async () => new Map([["editor/ui/uidoc.json", "past"]]),
            holdEffects: (hold: boolean) => {
                world.log.push(hold ? "held" : `applied over the ${world.held}`);
            },
            getView: () => ({ mayEdit: true }),
        } as unknown as TeamDocSync;
        const service = new TeamDocumentsService();
        Object.assign(service, { ctx, sync });
        return { world, service, freeze, reread: () => reread() };
    }

    it("shows the version's documents, and today's of any file the version does not hold", async () => {
        const { world, service } = workspace();
        await service.previewVersion("r1");
        const release = pushProjectDocumentSource("/project", world.source!);
        try {
            expect(await readProjectDataFromSource("/project/editor/ui/uidoc.json")).toEqual({ text: "past" });
            // A document the server keeps that was not there yet: missing, not today's.
            expect(await readProjectDataFromSource("/project/editor/app-tags.json")).toEqual({ text: null });
            // Read from disk as usual. Answering for it here would ask this source again, without end.
            expect(await readProjectDataFromSource("/project/editor/story/transform-presets.json")).toBeNull();
        } finally {
            release();
        }
    });

    it("applies teammates' held edits only once the editors hold the present again", async () => {
        const { world, service, reread } = workspace();
        expect(await service.previewVersion("r1")).toBe(true);

        const ending = service.endPreview();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(world.log).toEqual(["held"]);
        reread();
        await ending;

        expect(world.log).toEqual(["held", "read the present again", "applied over the present"]);
        expect(service.getPreviewing()).toBeNull();
    });

    it("lets them go once however often leaving is asked for", async () => {
        const { world, service, reread } = workspace();
        await service.previewVersion("r1");
        const both = Promise.all([service.endPreview(), service.endPreview()]);
        await new Promise(resolve => setTimeout(resolve, 0));
        reread();
        await both;
        expect(world.log.filter(line => line.startsWith("applied"))).toEqual(["applied over the present"]);
    });

    it("goes on holding them while the view could not be left", async () => {
        const { world, service, freeze } = workspace();
        await service.previewVersion("r1");
        freeze.thaw = () => undefined;
        await service.endPreview();
        expect(world.log).toEqual(["held"]);
        expect(service.getPreviewing()).toBe("r1");
    });
});

describe("the notice for files that are not synced with the team", () => {
    it("names one file in the message, with what to do about it underneath", () => {
        expect(unsharedNotice([{ path: "scripts/notes~1.ts", reason: "short-name", part: "notes~1.ts" }])).toEqual({
            message: "scripts/notes~1.ts is not synced with the team",
            detail: "“notes~1.ts” has the form of a Windows short file name. Rename it to sync the file.",
        });
        expect(unsharedNotice([{ path: "Scripts/INTRO.ts", reason: "respelled", sharedAs: "scripts/intro.ts" }])).toEqual({
            message: "Scripts/INTRO.ts is not synced with the team",
            detail: "Windows and macOS read this file and scripts/intro.ts as one file. Rename one of them to sync both.",
        });
    });

    it("counts several files in the message and lists them, each with its own reason", () => {
        const files = ["a", "b", "c", "d", "e", "f"].map(name => ({ path: `scripts/${name}.`, reason: "trailing" as const, part: `${name}.` }));
        const said = unsharedNotice([{ path: "Dist/readme.txt", reason: "reserved" }, ...files]);
        expect(said.message).toBe("7 files are not synced with the team");
        expect(said.detail.split("\n")).toEqual([
            "Dist/readme.txt: Windows and macOS read this path as one the project reserves. Rename the file or its folder to sync it.",
            "scripts/a.: “a.” ends with a dot or a space. Rename it to sync the file.",
            "scripts/b.: “b.” ends with a dot or a space. Rename it to sync the file.",
            "scripts/c.: “c.” ends with a dot or a space. Rename it to sync the file.",
            "and 3 more",
        ]);
    });
});
