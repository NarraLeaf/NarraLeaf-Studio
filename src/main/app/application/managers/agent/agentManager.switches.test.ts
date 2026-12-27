import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentAccessPromptProps } from "@shared/types/agentAccess";
import { WindowAppType } from "@shared/types/window";
import { withAgentProjectArgument } from "@shared/agent/pluginTools";
import { AGENT_TOOLS } from "@shared/agent/tools";
import { AGENT_MCP_DEFAULT_PORT, AGENT_MCP_LEGACY_DEFAULT_PORT } from "@shared/agent/protocol";
import { AGENT_SETTINGS_FILE_NAME } from "@shared/agent/settings";
import { AGENT_INSTALLED_SKILLS } from "@shared/agent/clients";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";

/**
 * The manager's switches, as a workspace's Agent menu and the Settings window reach them.
 *
 * A workspace runs plugin code, so what is pinned here is which of its requests are put to the
 * author first: turning agent access on, like turning writes on, is asked in Studio's own agent
 * access window, and nothing changes unless the author says yes. The Settings window is Studio's
 * own and is not asked again.
 */

vi.mock("electron", () => ({
    shell: { showItemInFolder: vi.fn() },
}));

vi.mock("../window/fileDialog", () => ({
    dialogTranslator: () => ({ t: (key: string) => key }),
    showOpenDialog: vi.fn(),
}));

vi.mock("./agentStdioMain", () => ({
    agentStdioCommand: () => ({ command: "studio", args: ["--mcp-stdio"] }),
}));

type ServerOptions = { port: number };

const servers: { started: number; stopped: number; asked: ServerOptions[]; bind: ((options: ServerOptions) => number) | null } = {
    started: 0,
    stopped: 0,
    asked: [],
    // Which port a start lands on; by default the one asked for.
    bind: null,
};

vi.mock("./agentMcpServer", () => ({
    AgentMcpServer: class {
        public port: number | null = null;
        constructor(private readonly options: ServerOptions) {}
        public async start(): Promise<number> {
            servers.started += 1;
            servers.asked.push(this.options);
            const port = servers.bind ? servers.bind(this.options) : this.options.port;
            this.port = port;
            return port;
        }
        public async stop(): Promise<void> {
            servers.stopped += 1;
            this.port = null;
        }
        public notifyToolsChanged(): void {}
    },
}));

const { AgentManager } = await import("./agentManager");

let dir: string;

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-manager-"));
    servers.started = 0;
    servers.stopped = 0;
    servers.asked = [];
    servers.bind = null;
});

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

type FakePlugin = { pluginId: string; enabled: boolean; builtIn?: boolean; manifest: { name: string; contributes: { agentTools?: { name: string; write: boolean }[] } } };

function makeManager(
    answer: boolean | null,
    options: {
        windows?: unknown[];
        plugins?: () => Promise<FakePlugin[]>;
        trusted?: (projectPath: string) => boolean;
        /** A development launch's `--agent` / `--agent-port`. */
        launch?: { enabled: boolean; port: number };
        commandLineRun?: boolean;
    } = {},
) {
    const quickStates: unknown[] = [];
    const asked: AgentAccessPromptProps[] = [];
    const app = {
        getUserDataDir: () => dir,
        getAgentLaunchAccess: () => options.launch ?? null,
        isCommandLineRun: () => options.commandLineRun ?? false,
        askAgentAccess: vi.fn(async (_window: AppWindow, props: AgentAccessPromptProps) => {
            asked.push(props);
            return answer === null ? null : { allowed: answer };
        }),
        logger: { info: vi.fn(), warn: vi.fn() },
        windowManager: {
            getWindows: () => [
                ...(options.windows ?? []),
                // A Settings window, which is told every change the way a workspace's menu is.
                {
                    getWindowType: () => WindowAppType.Settings,
                    isClosed: () => false,
                    sendIpcEvent: (_event: unknown, state: unknown) => quickStates.push(state),
                },
            ],
        },
        electronApp: { on: vi.fn(), getPath: () => dir },
        pluginManager: { listPlugins: options.plugins ?? (async () => []) },
        getAppInfo: () => ({ version: "1.0.0" }),
        projectTrustManager: { isTrusted: options.trusted ?? (() => true) },
        storageManager: { grantFileSystemAccess: vi.fn() },
        getAppPath: () => path.join(dir, "app"),
        getResourcesDir: () => path.join(dir, "resources"),
        resolveResource: (relative: string) => path.join(dir, "resources", relative),
    };
    const manager = new AgentManager(app as unknown as App);
    const window = { refuseUnattendedPrompt: vi.fn() } as unknown as AppWindow;
    return { manager, asked, window, quickStates };
}

const settingsFile = () => path.join(dir, AGENT_SETTINGS_FILE_NAME);
const readSettingsFile = () => JSON.parse(fs.readFileSync(settingsFile(), "utf8"));

describe("turning agent access on", () => {
    it("is asked in the agent access window when a workspace's menu asks, and a no changes nothing", async () => {
        const { manager, asked, window } = makeManager(false);
        const snapshot = await manager.quickToggle(window, { enabled: true });
        expect(asked).toEqual([{ kind: "enable" }]);
        expect(snapshot.enabled).toBe(false);
        expect(snapshot.running).toBe(false);
        expect(servers.started).toBe(0);
        expect(window.refuseUnattendedPrompt).toHaveBeenCalledTimes(1);
    });

    it("reads closing the window without an answer as no", async () => {
        const { manager, window } = makeManager(null);
        expect((await manager.quickToggle(window, { enabled: true })).enabled).toBe(false);
        expect(servers.started).toBe(0);
    });

    it("starts the endpoint once the author allows it", async () => {
        const { manager, asked, window } = makeManager(true);
        const snapshot = await manager.quickToggle(window, { enabled: true });
        expect(asked).toEqual([{ kind: "enable" }]);
        expect(snapshot.enabled).toBe(true);
        expect(snapshot.running).toBe(true);
        expect(servers.started).toBe(1);
    });

    it("drops the rest of a menu request the author declined, writes included", async () => {
        const { manager, asked, window } = makeManager(false);
        const snapshot = await manager.quickToggle(window, { enabled: true, allowWrites: true });
        expect(asked).toEqual([{ kind: "enable" }]);
        expect(snapshot.enabled).toBe(false);
        expect(snapshot.allowWrites).toBe(false);
    });

    it("is not asked again when agent access is already on", async () => {
        const { manager, asked, window } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        expect((await manager.quickToggle(window, { enabled: true })).enabled).toBe(true);
        expect(asked).toEqual([]);
    });

    it("is not asked from the Settings window, whose switch is already the author's answer", async () => {
        const { manager, asked, window } = makeManager(false);
        const snapshot = await manager.updateSettings({ enabled: true }, window);
        expect(asked).toEqual([]);
        expect(snapshot.enabled).toBe(true);
        expect(servers.started).toBe(1);
    });
});

describe("the endpoint's port", () => {
    /** Make a start on this port fail the way the system would, before anything is bound. */
    function refuse(port: number, code: string) {
        servers.bind = options => {
            if (options.port === port) {
                throw Object.assign(new Error(`listen ${code}: 127.0.0.1:${port}`), { code });
            }
            return options.port;
        };
    }

    it("is the profile's, and the only one tried", async () => {
        const { manager } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        expect(servers.asked.map(options => options.port)).toEqual([AGENT_MCP_DEFAULT_PORT]);
        expect(servers.asked[0]).not.toHaveProperty("fallbackPorts");
    });

    it.each([
        ["EACCES", "reserved"],
        ["EADDRINUSE", "inUse"],
    ] as const)("does not start when it answers %s, and says which port and why", async (code, reason) => {
        refuse(AGENT_MCP_DEFAULT_PORT, code);
        const { manager, quickStates } = makeManager(true);
        const snapshot = await manager.updateSettings({ enabled: true });
        expect(snapshot).toMatchObject({
            enabled: true,
            running: false,
            port: AGENT_MCP_DEFAULT_PORT,
            error: null,
            portUnavailable: { port: AGENT_MCP_DEFAULT_PORT, reason },
            movedToPort: null,
        });
        expect(servers.asked.map(options => options.port)).toEqual([AGENT_MCP_DEFAULT_PORT]);
        expect(readSettingsFile()).toMatchObject({ port: AGENT_MCP_DEFAULT_PORT, url: null });
        // The workspaces' menus are told too, with the port and nothing that opens it.
        expect(quickStates.at(-1)).toEqual({
            enabled: true,
            allowWrites: false,
            fullAccess: false,
            running: false,
            movedToPort: null,
            portUnavailable: { port: AGENT_MCP_DEFAULT_PORT, reason },
            setByLaunch: false,
        });
    });

    it("starts once the author sets a port that is free", async () => {
        refuse(AGENT_MCP_DEFAULT_PORT, "EADDRINUSE");
        const { manager } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        const snapshot = await manager.updateSettings({ port: 50123 });
        expect(snapshot).toMatchObject({ running: true, port: 50123, portUnavailable: null, url: "http://127.0.0.1:50123/mcp" });
        expect(snapshot.portRefused).toBeUndefined();
    });

    it("keeps a failure that is not about the port as the error it is", async () => {
        servers.bind = () => {
            throw Object.assign(new Error("listen EINVAL: invalid argument"), { code: "EINVAL" });
        };
        const { manager } = makeManager(true);
        expect(await manager.updateSettings({ enabled: true })).toMatchObject({
            running: false,
            error: "listen EINVAL: invalid argument",
            portUnavailable: null,
        });
    });

    it("moves at once when the Settings window sets it", async () => {
        const { manager, quickStates } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        const snapshot = await manager.updateSettings({ port: 50123 });
        expect(servers.asked.map(options => options.port)).toEqual([AGENT_MCP_DEFAULT_PORT, 50123]);
        expect(servers.stopped).toBe(1);
        expect(snapshot).toMatchObject({ port: 50123, running: true, url: "http://127.0.0.1:50123/mcp", movedToPort: null });
        expect(snapshot.portRefused).toBeUndefined();
        expect(readSettingsFile()).toMatchObject({ port: 50123, url: "http://127.0.0.1:50123/mcp" });
        expect(quickStates.at(-1)).toMatchObject({ running: true, movedToPort: null, portUnavailable: null });

        // The next launch starts there.
        const next = makeManager(true);
        await next.manager.initialize();
        expect(servers.asked.at(-1)?.port).toBe(50123);
    });

    it.each([
        ["EACCES", "reserved"],
        ["EADDRINUSE", "inUse"],
    ] as const)("stays where it was when the port asked for answers %s, and says why", async (code, reason) => {
        const { manager } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        refuse(50123, code);
        const snapshot = await manager.updateSettings({ port: 50123 });
        expect(snapshot).toMatchObject({ port: AGENT_MCP_DEFAULT_PORT, running: true, portRefused: { port: 50123, reason } });
        expect(servers.stopped).toBe(0);
        expect(readSettingsFile().port).toBe(AGENT_MCP_DEFAULT_PORT);
        // The refusal answers that request only.
        expect((await manager.snapshot()).portRefused).toBeUndefined();
    });

    it("is only stored while access is off, and the next start begins there", async () => {
        const { manager } = makeManager(true);
        expect(await manager.updateSettings({ port: 50123 })).toMatchObject({ port: 50123, running: false });
        expect(servers.started).toBe(0);
        await manager.updateSettings({ enabled: true });
        expect(servers.asked.map(options => options.port)).toEqual([50123]);
    });

    it("binds once when the same port is asked for twice in a row", async () => {
        const { manager } = makeManager(true);
        await manager.updateSettings({ enabled: true });
        const [first, second] = await Promise.all([
            manager.updateSettings({ port: 50123 }),
            manager.updateSettings({ port: 50123 }),
        ]);
        expect(servers.started).toBe(2);
        expect(first.portRefused).toBeUndefined();
        expect(second).toMatchObject({ port: 50123, running: true });
        expect(second.portRefused).toBeUndefined();
    });

    it("refuses a port outside the usable range", async () => {
        const { manager } = makeManager(true);
        await expect(manager.updateSettings({ port: 80 })).rejects.toThrow(/1024/);
        await expect(manager.updateSettings({ port: 50123.5 })).rejects.toThrow(/1024/);
        expect((await manager.snapshot()).port).toBe(AGENT_MCP_DEFAULT_PORT);
    });

    describe("on a profile moved off the old default", () => {
        beforeEach(() => {
            fs.writeFileSync(settingsFile(), JSON.stringify({ token: "k".repeat(43), enabled: true, port: AGENT_MCP_LEGACY_DEFAULT_PORT }));
        });

        it("says it moved when access comes back on the new default", async () => {
            const { manager } = makeManager(true);
            await manager.initialize();
            expect(servers.asked[0].port).toBe(AGENT_MCP_DEFAULT_PORT);
            expect(await manager.snapshot()).toMatchObject({ running: true, movedToPort: AGENT_MCP_DEFAULT_PORT });
            expect(readSettingsFile()).toMatchObject({ schemaVersion: 2, port: AGENT_MCP_DEFAULT_PORT });
        });

        it("stops saying so once a configuration is copied", async () => {
            const { manager, quickStates } = makeManager(true);
            await manager.initialize();
            await manager.acknowledgeMovedPort();
            expect((await manager.snapshot()).movedToPort).toBeNull();
            expect(quickStates.at(-1)).toMatchObject({ movedToPort: null });
        });

        it("stops saying so through the Settings panel's own channel", async () => {
            const { manager } = makeManager(true);
            await manager.initialize();
            expect((await manager.updateSettings({ acknowledgeMovedPort: true })).movedToPort).toBeNull();
        });

        it("stops saying so on the next start", async () => {
            const { manager } = makeManager(true);
            await manager.initialize();
            await manager.updateSettings({ enabled: false });
            await manager.updateSettings({ enabled: true });
            expect(await manager.snapshot()).toMatchObject({ running: true, movedToPort: null });
        });
    });
});

describe("a development launch", () => {
    it("serves the endpoint on --agent-port although the profile has access off", async () => {
        const { manager } = makeManager(true, { launch: { enabled: true, port: 47300 } });
        await manager.initialize();
        expect(servers.asked.map(options => options.port)).toEqual([47300]);
        expect(await manager.snapshot()).toMatchObject({ enabled: true, setByLaunch: true, running: true, port: 47300, url: "http://127.0.0.1:47300/mcp" });
        // The profile keeps its own switch and port; only the live address is written for the stdio bridge.
        expect(readSettingsFile()).toMatchObject({ enabled: false, port: AGENT_MCP_DEFAULT_PORT, url: "http://127.0.0.1:47300/mcp" });
    });

    it("leaves it off without --agent although the profile remembers it on", async () => {
        fs.writeFileSync(settingsFile(), JSON.stringify({ schemaVersion: 2, token: "k".repeat(43), enabled: true, port: 47219 }));
        const { manager } = makeManager(true, { launch: { enabled: false, port: AGENT_MCP_DEFAULT_PORT } });
        await manager.initialize();
        expect(servers.started).toBe(0);
        expect(await manager.snapshot()).toMatchObject({ enabled: false, setByLaunch: true, running: false });
    });

    it("refuses to switch access or move the port, from Settings and from a menu, and changes nothing", async () => {
        const { manager, window, asked } = makeManager(true, { launch: { enabled: true, port: 47300 } });
        await manager.initialize();
        await expect(manager.updateSettings({ enabled: false })).rejects.toThrow(/--agent/);
        await expect(manager.updateSettings({ port: 50123 })).rejects.toThrow(/--agent-port/);
        await expect(manager.quickToggle(window, { enabled: false })).rejects.toThrow(/--agent/);
        expect(asked).toEqual([]);
        expect(servers.stopped).toBe(0);
        expect(await manager.snapshot()).toMatchObject({ enabled: true, running: true, port: 47300 });
    });

    it("still takes the switches that are the profile's", async () => {
        const { manager, quickStates } = makeManager(true, { launch: { enabled: true, port: 47300 } });
        await manager.initialize();
        expect(await manager.updateSettings({ allowWrites: true })).toMatchObject({ allowWrites: true, running: true });
        expect(quickStates.at(-1)).toMatchObject({ enabled: true, allowWrites: true, setByLaunch: true });
    });

    it("says so when --agent-port is taken, and does not move", async () => {
        servers.bind = options => {
            throw Object.assign(new Error(`listen EADDRINUSE: 127.0.0.1:${options.port}`), { code: "EADDRINUSE" });
        };
        const { manager } = makeManager(true, { launch: { enabled: true, port: 47300 } });
        await manager.initialize();
        expect(await manager.snapshot()).toMatchObject({ running: false, portUnavailable: { port: 47300, reason: "inUse" } });
    });
});

describe("turning agent access off", () => {
    it("needs no confirmation from a workspace's menu", async () => {
        const { manager, asked, window } = makeManager(false);
        await manager.updateSettings({ enabled: true });
        const snapshot = await manager.quickToggle(window, { enabled: false });
        expect(asked).toEqual([]);
        expect(snapshot.enabled).toBe(false);
        expect(snapshot.running).toBe(false);
        expect(servers.stopped).toBe(1);
    });
});

describe("turning write access on from a workspace's menu", () => {
    it("is still asked separately", async () => {
        const { manager, asked, window } = makeManager(false);
        await manager.updateSettings({ enabled: true });
        expect((await manager.quickToggle(window, { allowWrites: true })).allowWrites).toBe(false);
        expect(asked).toEqual([{ kind: "allowWrites" }]);
    });
});

/**
 * What a workspace reports as its plugins' agent tools, held to the installed plugins' manifests.
 * A workspace runs plugin code, so a report is a claim: only a tool an enabled plugin declares, with
 * the same write flag, reaches `tools/list`.
 */
describe("reported plugin tools", () => {
    function workspace() {
        return {
            getWindowType: () => WindowAppType.Workspace,
            isClosed: () => false,
            getProps: () => ({ projectPath: dir }),
            onEvent: vi.fn(),
        };
    }

    const tool = (pluginId: string, local: string, write: boolean) => ({
        name: `${pluginId.replace(/[.-]/g, "_")}__${local}`,
        title: `Tool ${local}`,
        description: "Does a thing.",
        side: "workspace",
        write,
        inputSchema: withAgentProjectArgument({ type: "object", properties: {} }),
        pluginId,
        pluginName: "Claimed name",
        pluginToolName: `${pluginId}.${local}`,
    });

    const gallery: FakePlugin = {
        pluginId: "narraleaf.gallery",
        enabled: true,
        manifest: { name: "Gallery", contributes: { agentTools: [{ name: "narraleaf.gallery.add", write: true }, { name: "narraleaf.gallery.list", write: false }] } },
    };

    it("lists only what an installed, enabled plugin declares, the way it declares it", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window], plugins: async () => [gallery] });
        await manager.updateSettings({});
        await manager.reportPluginTools(window as never, [
            tool("narraleaf.gallery", "add", true),
            // Declared as reading, reported as writing.
            tool("narraleaf.gallery", "list", true),
            // Not declared at all.
            tool("narraleaf.gallery", "delete_all", true),
            // No such plugin installed.
            tool("acme.spy", "read", false),
            // An empty plugin id would map onto an internal call's name.
            { ...tool("x", "build", true), pluginId: "", pluginToolName: ".build", name: "__build" },
        ]);
        const plugin = manager.listTools().filter(entry => "pluginId" in entry);
        expect(plugin.map(entry => entry.name)).toEqual(["narraleaf_gallery__add"]);
        expect(plugin[0]).toMatchObject({ pluginName: "Gallery", write: true });
        expect(manager.findTool("__build")).toBeNull();
    });

    it("drops a report a newer one overtook while it was being checked", async () => {
        const window = workspace();
        let release: () => void = () => undefined;
        const slow = new Promise<void>(resolve => {
            release = resolve;
        });
        let holdNext = false;
        const { manager } = makeManager(true, {
            windows: [window],
            plugins: async () => {
                if (holdNext) {
                    holdNext = false;
                    await slow;
                }
                return [gallery];
            },
        });
        await manager.updateSettings({});
        holdNext = true;
        const first = manager.reportPluginTools(window as never, [tool("narraleaf.gallery", "add", true)]);
        await manager.reportPluginTools(window as never, [tool("narraleaf.gallery", "list", false)]);
        release();
        await first;
        expect(manager.listTools().filter(entry => "pluginId" in entry).map(entry => entry.name)).toEqual(["narraleaf_gallery__list"]);
    });

    it("takes a report that arrives before start-up has read the settings", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window], plugins: async () => [gallery] });
        await manager.reportPluginTools(window as never, [tool("narraleaf.gallery", "add", true)]);
        expect(manager.listTools().filter(entry => "pluginId" in entry).map(entry => entry.name)).toEqual(["narraleaf_gallery__add"]);
    });

    it("ignores a command-line job's window, whose closing must not fail the job", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window], plugins: async () => [gallery], commandLineRun: true });
        await manager.reportPluginTools(window as never, [tool("narraleaf.gallery", "add", true)]);
        // The window closing is where a build used to end on an internal error.
        for (const [event, listener] of window.onEvent.mock.calls) {
            if (event === "closed") {
                expect(listener).not.toThrow();
            }
        }
        expect(manager.listTools().some(entry => "pluginId" in entry)).toBe(false);
        // Nor does a job leave an access token behind in the profile.
        expect(fs.existsSync(settingsFile())).toBe(false);
    });

    it("advertises nothing when the installed plugins cannot be read", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window], plugins: async () => Promise.reject(new Error("disk gone")) });
        await manager.updateSettings({});
        await manager.reportPluginTools(window as never, [tool("narraleaf.gallery", "add", true)]);
        expect(manager.listTools().some(entry => "pluginId" in entry)).toBe(false);
    });
});

/**
 * A project the author has not trusted is somebody else's: an agent may read it, but main refuses
 * its changes and its folder grants before the workspace or the author hears of them, and tells the
 * workspace on every call so it can refuse the same again.
 */
describe("an untrusted project", () => {
    const writeTool = AGENT_TOOLS.find(tool => tool.side === "workspace" && tool.write)!;
    const readTool = AGENT_TOOLS.find(tool => tool.side === "workspace" && !tool.write)!;

    function workspace() {
        return {
            getWindowType: () => WindowAppType.Workspace,
            isClosed: () => false,
            getProps: () => ({ projectPath: dir }),
            onEvent: vi.fn(),
            sendIpcEvent: vi.fn(),
            invokeIpcRequest: vi.fn(async () => ({ success: true, data: { ok: true, content: [{ type: "text", text: "done" }] } })),
        };
    }

    it("has its changes refused in main, and its reads carried out with the trust attached", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window], trusted: () => false });
        await manager.updateSettings({ allowWrites: true });

        const write = await manager.callTool(writeTool, {}, { clientName: null });
        expect(write).toMatchObject({ ok: false, error: { code: "untrusted" } });
        expect(window.invokeIpcRequest).not.toHaveBeenCalled();

        expect((await manager.callTool(readTool, {}, { clientName: null })).ok).toBe(true);
        const [, request] = window.invokeIpcRequest.mock.calls[0] as unknown as [unknown, { policy: { projectTrusted?: boolean } }];
        expect(request.policy.projectTrusted).toBe(false);
    });

    it("is given no folder, from a dialog or under full access", async () => {
        const window = workspace();
        const { manager, asked } = makeManager(true, { windows: [window], trusted: () => false });
        await manager.updateSettings({ allowWrites: true, fullAccess: true });
        const handle = { projectPath: dir, name: null, window } as never;
        const answer = await manager.requestFolderAccess(handle, [path.join(dir, "..", "kit", "a.png")], { clientName: null });
        expect(answer.granted).toEqual([]);
        expect(answer.refused.map(entry => entry.reason)).toEqual(["untrusted"]);
        expect(asked).toEqual([]);
    });

    it("leaves a trusted project's calls as they were", async () => {
        const window = workspace();
        const { manager } = makeManager(true, { windows: [window] });
        await manager.updateSettings({ allowWrites: true });
        expect((await manager.callTool(writeTool, {}, { clientName: null })).ok).toBe(true);
        const [, request] = window.invokeIpcRequest.mock.calls[0] as unknown as [unknown, { policy: { projectTrusted?: boolean } }];
        expect(request.policy.projectTrusted).toBe(true);
    });
});

/**
 * Installing the Agent Skill writes into the author's own skill folder. Replacing a SKILL.md that is
 * not Studio's - one the author edited - is asked first, in the agent access window.
 */
describe("installing the Agent Skill into a skill folder", () => {
    const home = () => path.join(dir, "home");
    const installed = (name: string) => path.join(home(), ".claude", "skills", name, "SKILL.md");

    beforeEach(() => {
        vi.spyOn(os, "homedir").mockReturnValue(path.join(dir, "home"));
        for (const name of AGENT_INSTALLED_SKILLS) {
            fs.mkdirSync(path.join(dir, "resources", "agent", "skills", name), { recursive: true });
            fs.writeFileSync(path.join(dir, "resources", "agent", "skills", name, "SKILL.md"), `studio ${name}`);
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("asks nothing when the folder holds no skill of Studio's, or Studio's own", async () => {
        const { manager, asked, window } = makeManager(false);
        expect(await manager.installSkill(window, "claudeCode")).toEqual({ canceled: false, path: path.join(home(), ".claude", "skills") });
        expect(await manager.installSkill(window, "claudeCode")).toMatchObject({ canceled: false });
        expect(asked).toEqual([]);
        expect(fs.readFileSync(installed(AGENT_INSTALLED_SKILLS[0]), "utf8")).toBe(`studio ${AGENT_INSTALLED_SKILLS[0]}`);
    });

    it("asks before replacing an edited SKILL.md, and leaves it when the author declines", async () => {
        fs.mkdirSync(path.dirname(installed(AGENT_INSTALLED_SKILLS[0])), { recursive: true });
        fs.writeFileSync(installed(AGENT_INSTALLED_SKILLS[0]), "my own edits");
        const declined = makeManager(false);
        expect(await declined.manager.installSkill(declined.window, "claudeCode")).toEqual({ canceled: true });
        expect(declined.asked).toEqual([{ kind: "skillOverwrite", folders: [path.dirname(installed(AGENT_INSTALLED_SKILLS[0]))] }]);
        expect(fs.readFileSync(installed(AGENT_INSTALLED_SKILLS[0]), "utf8")).toBe("my own edits");

        const allowed = makeManager(true);
        expect(await allowed.manager.installSkill(allowed.window, "claudeCode")).toMatchObject({ canceled: false });
        expect(fs.readFileSync(installed(AGENT_INSTALLED_SKILLS[0]), "utf8")).toBe(`studio ${AGENT_INSTALLED_SKILLS[0]}`);
    });
});
