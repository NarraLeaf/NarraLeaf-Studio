import path from "path";
import { describe, expect, it, vi } from "vitest";
import { AGENT_INTERNAL_TOOL_BUILD, AGENT_INTERNAL_TOOL_TEST, agentRefusal, agentText, type AgentCallResult } from "@shared/agent/protocol";
import { AGENT_TOOLS, agentToolsForSide } from "@shared/agent/tools";
import { chooseAgentWorkspace } from "./agentRouting";
import { AGENT_MAIN_TOOL_HANDLERS, type AgentMainToolHost, type AgentWorkspaceHandle } from "./agentMainTools";
import { guideFileCandidates, pluginGuideFile, stripFrontMatter } from "./agentGuide";
import { agentCallTimeoutMs } from "./agentCallTimeout";

describe("main-side tool handlers", () => {
    it("has a handler for every main tool and none for anything else", () => {
        expect(Object.keys(AGENT_MAIN_TOOL_HANDLERS).sort()).toEqual(agentToolsForSide("main").map(tool => tool.name).sort());
        const known = new Set(AGENT_TOOLS.map(tool => tool.name));
        for (const name of Object.keys(AGENT_MAIN_TOOL_HANDLERS)) {
            expect(known.has(name), name).toBe(true);
        }
    });
});

function fakeHost(overrides: Partial<AgentMainToolHost> = {}, open: AgentWorkspaceHandle[] = []): AgentMainToolHost & {
    forward: ReturnType<typeof vi.fn>;
} {
    const host = {
        openWorkspaces: async () => open,
        workspaceState: async () => ({ paused: false, follow: true }),
        policy: () => ({ writesEnabled: false, allowedImportRoots: [] }),
        endpointUrl: () => "http://127.0.0.1:1/mcp",
        readGuide: async () => null,
        listPluginGuides: async () => [],
        readPluginGuide: async () => null,
        pluginToolsOf: () => [],
        route: (project: string | null) => chooseAgentWorkspace(
            project,
            open.map(handle => ({ window: handle, projectPath: handle.projectPath, lastFocusedAt: 0 })),
            value => value.replace(/\/+$/, ""),
        ),
        forward: vi.fn(async (): Promise<AgentCallResult> => agentText("forwarded")),
        isProjectDirectory: async () => true,
        isTrusted: () => true,
        folderRefusal: () => null,
        defaultProjectsDir: () => "/home/me/NarraLeaf",
        openProject: async (projectPath: string) => ({ ok: true as const, handle: { projectPath, name: "Game" }, alreadyOpen: false }),
        createProject: vi.fn(async () => agentText("created")),
        runHeadlessTest: vi.fn(async () => agentText("headless")),
        requestFolderAccess: vi.fn(async () => ({ granted: [], denied: [], pending: [], refused: [] })),
        ...overrides,
    };
    return host as typeof host & { forward: ReturnType<typeof vi.fn> };
}

const ctx = { clientName: "test" };

describe("agent_status", () => {
    it("lists open projects with their state, and says writes are off", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.structured).toMatchObject({
            projects: [{ path: "/games/a", name: "A", responding: true, paused: false, follow: true }],
            writesEnabled: false,
        });
        expect((result.content[0] as { text: string }).text).toContain("Write access: OFF");
    });

    it("tells a plugin's own agent that its writes are asked about per call, not governed by the Settings switch", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, { ...ctx, writesAskPerCall: true });
        if (!result.ok) throw new Error("refused");
        const text = (result.content[0] as { text: string }).text;
        expect(text).toContain("each change is put to the author in a Studio window");
        expect(text).not.toContain("Write access: OFF");
    });

    it("says a project is a Team project, how it stands with its server, and a personal one says nothing", async () => {
        const host = fakeHost({
            workspaceState: async handle => handle.projectPath === "/games/team"
                ? { paused: false, follow: true, team: { state: "offline", mayEdit: true } }
                : { paused: false, follow: true },
        }, [{ projectPath: "/games/team", name: "T" }, { projectPath: "/games/solo", name: "S" }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        if (!result.ok) throw new Error("refused");
        expect(result.structured).toMatchObject({
            projects: [{ path: "/games/team", team: { state: "offline", mayEdit: true } }, { path: "/games/solo", team: null }],
        });
        const text = (result.content[0] as { text: string }).text;
        expect(text).toContain("TEAM PROJECT (server offline)");
        expect(text).toContain("edits wait on this machine until it reconnects.");
        expect(text.match(/TEAM PROJECT/g)).toHaveLength(1);
    });

    it("tolerates a workspace that does not answer", async () => {        const host = fakeHost({ workspaceState: async () => null }, [{ projectPath: "/games/a", name: null }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        expect(result.ok && result.structured).toMatchObject({ projects: [{ responding: false, paused: null }] });
    });
});

describe("agent_status and project trust", () => {
    it("reports each open project's trust, and says what an untrusted one refuses", async () => {
        const host = fakeHost({ isTrusted: projectPath => projectPath === "/games/a" }, [
            { projectPath: "/games/a", name: "A" },
            { projectPath: "/games/b", name: "B" },
        ]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        expect(result.ok && result.structured).toMatchObject({
            projects: [{ path: "/games/a", trusted: true }, { path: "/games/b", trusted: false }],
        });
        const text = result.ok ? (result.content[0] as { text: string }).text : "";
        expect(text.match(/NOT TRUSTED/g)).toHaveLength(1);
        expect(text).toContain("changes, folder access outside it and imports are refused");
    });
});

describe("agent_status and full access", () => {
    it("says full access is on and what stays closed", async () => {
        const host = fakeHost({ policy: () => ({ writesEnabled: true, allowedImportRoots: [], fullAccess: true }) });
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        expect(result.ok && result.structured).toMatchObject({ writesEnabled: true, fullAccess: true });
        expect(result.ok && (result.content[0] as { text: string }).text).toContain("Full access: on");
    });

    it("tells the agent that other folders are asked for", async () => {
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(fakeHost(), {}, ctx);
        expect(result.ok && result.structured).toMatchObject({ fullAccess: false });
        expect(result.ok && (result.content[0] as { text: string }).text).toContain("request_folder_access");
    });
});

describe("request_folder_access", () => {
    const open = [{ projectPath: "/games/a", name: "A" }];

    it("asks through the routed workspace with the agent's reason, on one line and capped", async () => {
        const requestFolderAccess = vi.fn(async () => ({ granted: ["/kit"], denied: [], pending: [], refused: [] }));
        const host = fakeHost({ requestFolderAccess }, open);
        const result = await AGENT_MAIN_TOOL_HANDLERS.request_folder_access(host, { paths: ["/kit/a.png"], reason: `Import\nthe ${"x".repeat(400)}` }, ctx);
        expect(requestFolderAccess).toHaveBeenCalledTimes(1);
        const [handle, paths, context, reason] = requestFolderAccess.mock.calls[0] as unknown as [AgentWorkspaceHandle, string[], unknown, string];
        expect(handle.projectPath).toBe("/games/a");
        expect(paths).toEqual(["/kit/a.png"]);
        expect(context).toBe(ctx);
        expect(reason.startsWith("Import the x")).toBe(true);
        expect(reason).not.toContain("\n");
        expect(reason.length).toBeLessThanOrEqual(300);
        expect(result).toMatchObject({ ok: true, structured: { granted: ["/kit"], project: "/games/a" } });
        expect(result.ok && (result.content[0] as { text: string }).text).toContain("You may read: /kit.");
    });

    it("answers pending with a hint to call again", async () => {
        const host = fakeHost({ requestFolderAccess: vi.fn(async () => ({ granted: [], denied: [], pending: ["/kit"], refused: [] })) }, open);
        const result = await AGENT_MAIN_TOOL_HANDLERS.request_folder_access(host, { paths: ["/kit"] }, ctx);
        expect(result.ok && (result.content[0] as { text: string }).text).toContain("Studio is asking the author to allow /kit; call again once they answer.");
    });

    it("refuses relative paths and calls with no open project, asking nothing", async () => {
        const requestFolderAccess = vi.fn();
        expect(await AGENT_MAIN_TOOL_HANDLERS.request_folder_access(fakeHost({ requestFolderAccess }, open), { paths: ["kit/a.png"] }, ctx))
            .toMatchObject({ ok: false, error: { code: "invalid_args" } });
        expect(await AGENT_MAIN_TOOL_HANDLERS.request_folder_access(fakeHost({ requestFolderAccess }), { paths: ["/kit/a.png"] }, ctx))
            .toMatchObject({ ok: false, error: { code: "no_workspace" } });
        expect(requestFolderAccess).not.toHaveBeenCalled();
    });
});

describe("request_folder_access for an untrusted project", () => {
    it("refuses without asking the author", async () => {
        const requestFolderAccess = vi.fn();
        const host = fakeHost({ isTrusted: () => false, requestFolderAccess }, [{ projectPath: "/games/a", name: "A" }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.request_folder_access(host, { paths: ["/kit/a.png"] }, ctx);
        expect(result).toMatchObject({ ok: false, error: { code: "untrusted" } });
        expect(requestFolderAccess).not.toHaveBeenCalled();
    });
});

describe("agent_guide", () => {
    it("returns the chapter, or a clear refusal when it is not installed", async () => {
        const present = await AGENT_MAIN_TOOL_HANDLERS.agent_guide(fakeHost({ readGuide: async () => "# Hi" }), { chapter: "workflow" }, ctx);
        expect(present).toEqual(agentText("# Hi", { chapter: "workflow" }));
        const missing = await AGENT_MAIN_TOOL_HANDLERS.agent_guide(fakeHost(), { chapter: "ui-format" }, ctx);
        expect(missing).toMatchObject({ ok: false, error: { code: "unavailable" } });
    });

    it("finds chapters under their own name or a longer one, and drops SKILL.md's front matter", () => {
        expect(guideFileCandidates("workflow")).toEqual([["SKILL.md"]]);
        expect(guideFileCandidates("ui-design")).toEqual([["references", "ui-design.md"], ["references", "ui-design-guide.md"]]);
        expect(stripFrontMatter("---\nname: x\ndescription: y\n---\n\n# Body\n")).toBe("# Body\n");
        expect(stripFrontMatter("# No front matter")).toBe("# No front matter");
    });

    it("lists every chapter, the plugins' included, when none is named, and refuses an unknown one with the list", async () => {
        const host = fakeHost({ listPluginGuides: async () => [{ pluginId: "narraleaf.gallery", name: "Gallery" }] });
        const listed = await AGENT_MAIN_TOOL_HANDLERS.agent_guide(host, {}, ctx);
        expect(listed.ok).toBe(true);
        const text = listed.ok ? (listed.content[0] as { text: string }).text : "";
        expect(text).toContain("workflow");
        expect(text).toContain("plugin:narraleaf.gallery (Gallery)");
        const unknown = await AGENT_MAIN_TOOL_HANDLERS.agent_guide(host, { chapter: "nope" }, ctx);
        expect(unknown).toMatchObject({ ok: false, error: { code: "not_found" } });
        expect(unknown.ok ? "" : unknown.error.hint).toContain("plugin:narraleaf.gallery");
    });

    it("serves a plugin's chapter as plugin:<id>, and only for a plugin that ships one", async () => {
        const host = fakeHost({
            listPluginGuides: async () => [{ pluginId: "narraleaf.gallery", name: "Gallery" }],
            readPluginGuide: async pluginId => (pluginId === "narraleaf.gallery" ? "# Gallery" : null),
        });
        expect(await AGENT_MAIN_TOOL_HANDLERS.agent_guide(host, { chapter: "plugin:narraleaf.gallery" }, ctx))
            .toEqual(agentText("# Gallery", { chapter: "plugin:narraleaf.gallery" }));
        expect(await AGENT_MAIN_TOOL_HANDLERS.agent_guide(host, { chapter: "plugin:acme.other" }, ctx))
            .toMatchObject({ ok: false, error: { code: "not_found" } });
    });

    it("keeps a plugin's guide path inside its package", () => {
        expect(pluginGuideFile("/plugins/gallery", "agent/guide.md")).toBe(path.resolve("/plugins/gallery/agent/guide.md"));
        expect(pluginGuideFile("/plugins/gallery", "../other/guide.md")).toBeNull();
        expect(pluginGuideFile("/plugins/gallery", "agent/guide.txt")).toBeNull();
    });
});

describe("agent_status with plugin tools", () => {
    it("names the plugin tools each project offers", async () => {
        const host = fakeHost({ pluginToolsOf: () => ["narraleaf_gallery__list"] }, [{ projectPath: "/games/a", name: "A" }]);
        const result = await AGENT_MAIN_TOOL_HANDLERS.agent_status(host, {}, ctx);
        expect(result.ok ? result.structured : null).toMatchObject({ projects: [{ pluginTools: ["narraleaf_gallery__list"] }] });
        expect(result.ok ? (result.content[0] as { text: string }).text : "").toContain("narraleaf_gallery__list");
    });
});

describe("project_create", () => {
    it("fills defaults the schema promises", async () => {
        const host = fakeHost();
        await AGENT_MAIN_TOOL_HANDLERS.project_create(host, { name: "Ghost" }, ctx);
        expect(host.createProject).toHaveBeenCalledWith({
            name: "Ghost",
            parentDir: "/home/me/NarraLeaf",
            template: "skeleton",
            leaveOut: [],
            language: "en",
            languages: [],
            width: 1920,
            height: 1080,
        });
    });

    it("passes the parts of the sample to leave out, and nothing else in that list", async () => {
        const host = fakeHost();
        await AGENT_MAIN_TOOL_HANDLERS.project_create(host, { name: "Ghost", leaveOut: ["story", 3, "files"] }, ctx);
        expect(host.createProject).toHaveBeenCalledWith(expect.objectContaining({ leaveOut: ["story", "files"] }));
    });

    it("passes further languages through, and none unless asked", async () => {
        const host = fakeHost();
        await AGENT_MAIN_TOOL_HANDLERS.project_create(host, { name: "Ghost", language: "zh-CN", languages: ["en"] }, ctx);
        expect(host.createProject).toHaveBeenCalledWith(expect.objectContaining({ language: "zh-CN", languages: ["en"] }));
    });
});

describe("project_open", () => {
    it("refuses a relative path and a directory that is not a project", async () => {
        expect(await AGENT_MAIN_TOOL_HANDLERS.project_open(fakeHost(), { path: "games/a" }, ctx))
            .toMatchObject({ ok: false, error: { code: "invalid_args" } });
        expect(await AGENT_MAIN_TOOL_HANDLERS.project_open(fakeHost({ isProjectDirectory: async () => false }), { path: "/x" }, ctx))
            .toMatchObject({ ok: false, error: { code: "not_found" } });
    });

    it("opens a project", async () => {
        const result = await AGENT_MAIN_TOOL_HANDLERS.project_open(fakeHost(), { path: "/games/a" }, ctx);
        // The handler resolves the path, which on Windows gives it a drive letter.
        expect(result).toMatchObject({ ok: true, structured: { project: path.resolve("/games/a"), alreadyOpen: false } });
    });
});

describe("test", () => {
    it("hands the test to the workspace that has the project open", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        await AGENT_MAIN_TOOL_HANDLERS.test(host, { id: "narraleaf-studio:route-coverage" }, ctx);
        expect(host.forward).toHaveBeenCalledWith(expect.objectContaining({ projectPath: "/games/a" }), AGENT_INTERNAL_TOOL_TEST, { id: "narraleaf-studio:route-coverage" }, ctx);
        expect(host.runHeadlessTest).not.toHaveBeenCalled();
    });

    it("runs headlessly for a named project that is not open, if it is trusted", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        await AGENT_MAIN_TOOL_HANDLERS.test(host, { id: "t", project: "/games/b" }, ctx);
        expect(host.runHeadlessTest).toHaveBeenCalledWith(path.resolve("/games/b"), "t");
        const distrusted = fakeHost({ isTrusted: () => false });
        expect(await AGENT_MAIN_TOOL_HANDLERS.test(distrusted, { id: "t", project: "/games/b" }, ctx))
            .toMatchObject({ ok: false, error: { code: "untrusted" } });
    });

    it("says plainly when the workspace cannot run tests yet", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        host.forward.mockResolvedValueOnce(agentRefusal("unknown_tool", "no"));
        expect(await AGENT_MAIN_TOOL_HANDLERS.test(host, { id: "t" }, ctx)).toMatchObject({ ok: false, error: { code: "unavailable" } });
    });

    it("refuses with the open projects listed when it cannot tell which one", async () => {
        const result = await AGENT_MAIN_TOOL_HANDLERS.test(fakeHost(), { id: "t" }, ctx);
        expect(result).toMatchObject({ ok: false, error: { code: "no_workspace" } });
    });
});

describe("build", () => {
    it("refuses an untrusted project before anything runs", async () => {
        const host = fakeHost({ isTrusted: () => false }, [{ projectPath: "/games/a", name: "A" }]);
        expect(await AGENT_MAIN_TOOL_HANDLERS.build(host, {}, ctx)).toMatchObject({ ok: false, error: { code: "untrusted" } });
        expect(host.forward).not.toHaveBeenCalled();
    });

    it("forwards to the open workspace with the target and an absolute output", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        await AGENT_MAIN_TOOL_HANDLERS.build(host, { target: "web", output: "/out" }, ctx);
        expect(host.forward).toHaveBeenCalledWith(expect.anything(), AGENT_INTERNAL_TOOL_BUILD, { target: "web", output: path.resolve("/out") }, ctx);
        expect(await AGENT_MAIN_TOOL_HANDLERS.build(host, { output: "out" }, ctx)).toMatchObject({ ok: false, error: { code: "invalid_args" } });
    });

    it("asks for the project to be opened when it is not", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        expect(await AGENT_MAIN_TOOL_HANDLERS.build(host, { project: "/games/b" }, ctx))
            .toMatchObject({ ok: false, error: { code: "unavailable", hint: expect.stringContaining("project_open") } });
    });
});

/**
 * The folders a tool writes into are held to the rule folder reads are: never Studio's own folders,
 * the home folder itself or a file-system root. `project_create` makes every folder down to the one
 * it names, and a web build clears a folder inside its output.
 */
describe("folders tools write into", () => {
    const open = [{ projectPath: "/games/a", name: "A" }];
    const forbidden = new Map<string, "home" | "root" | "studio">([
        [path.resolve("/home/me"), "home"],
        [path.resolve("/"), "root"],
        [path.resolve("/home/me/.config/NarraLeaf Studio"), "studio"],
    ]);
    const folderRefusal = (folder: string) => forbidden.get(folder) ?? null;

    it("refuses a build output that is a folder agents are never handed, before the workspace hears of it", async () => {
        for (const [output, reason] of [["/home/me", "home itself"], ["/", "root"], ["/home/me/.config/NarraLeaf Studio", "Studio's own"]] as const) {
            const host = fakeHost({ folderRefusal }, open);
            const result = await AGENT_MAIN_TOOL_HANDLERS.build(host, { output }, ctx);
            expect(result.ok ? null : result.error.code).toBe("path_not_allowed");
            expect(result.ok ? "" : result.error.message).toContain(reason === "home itself" ? "home folder itself" : reason === "root" ? "file-system root" : "Studio's own folders");
            expect(host.forward).not.toHaveBeenCalled();
        }
    });

    it("lets a build output of its own through", async () => {
        const host = fakeHost({ folderRefusal }, open);
        expect((await AGENT_MAIN_TOOL_HANDLERS.build(host, { output: "/home/me/builds/a" }, ctx)).ok).toBe(true);
        expect(host.forward).toHaveBeenCalledTimes(1);
    });

    it("refuses a project directory that is a folder agents are never handed, writing nothing", async () => {
        const createProject = vi.fn(async () => agentText("created"));
        for (const dir of ["/home/me", "/", "/home/me/.config/NarraLeaf Studio"]) {
            const result = await AGENT_MAIN_TOOL_HANDLERS.project_create(fakeHost({ folderRefusal, createProject }), { name: "Game", dir }, ctx);
            expect(result.ok ? null : result.error.code).toBe("path_not_allowed");
        }
        expect(createProject).not.toHaveBeenCalled();
    });

    it("lets a project directory of its own through, and does not hold Studio's default to the rule", async () => {
        const createProject = vi.fn(async () => agentText("created"));
        const host = fakeHost({ folderRefusal: () => "home", createProject });
        expect((await AGENT_MAIN_TOOL_HANDLERS.project_create(host, { name: "Game" }, ctx)).ok).toBe(true);
        const ownFolder = fakeHost({ folderRefusal, createProject });
        expect((await AGENT_MAIN_TOOL_HANDLERS.project_create(ownFolder, { name: "Game", dir: "/home/me/Games" }, ctx)).ok).toBe(true);
        expect(createProject).toHaveBeenCalledTimes(2);
    });
});

describe("call timeouts", () => {
    it("gives ordinary calls 30 seconds, long ones three minutes, and builds longer", () => {
        expect(agentCallTimeoutMs("story_apply")).toBe(30_000);
        expect(agentCallTimeoutMs("playtest_start")).toBe(180_000);
        expect(agentCallTimeoutMs(AGENT_INTERNAL_TOOL_TEST)).toBe(180_000);
        expect(agentCallTimeoutMs(AGENT_INTERNAL_TOOL_BUILD)).toBeGreaterThan(180_000);
    });

    it("gives tests and builds their long timeouts under the names main forwards them as", async () => {
        const host = fakeHost({}, [{ projectPath: "/games/a", name: "A" }]);
        await AGENT_MAIN_TOOL_HANDLERS.test(host, { id: "t" }, ctx);
        await AGENT_MAIN_TOOL_HANDLERS.build(host, {}, ctx);
        const [testName, buildName] = host.forward.mock.calls.map(call => call[1] as string);
        expect(agentCallTimeoutMs(testName)).toBe(180_000);
        expect(agentCallTimeoutMs(buildName)).toBe(20 * 60 * 1000);
    });
});
