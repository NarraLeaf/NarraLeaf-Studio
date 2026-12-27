import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_TOOLS, AGENT_TOOLS_BY_NAME } from "@shared/agent/tools";
import type { AgentAccessPromptProps } from "@shared/types/agentAccess";
import { IPCEventType } from "@shared/types/ipcEvents";
import { WindowAppType } from "@shared/types/window";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";

/**
 * What main does for a plugin's own agent, against a real vault in a temp directory and a fake
 * everything else.
 *
 * The properties pinned here are the ones the trust rests on: the author is asked in Studio's own
 * window before anything leaves the machine or changes the project, a plugin names a secret and
 * never holds one, a call goes to the window's own project whatever it says, and an allowance one
 * plugin was given is not another's.
 */

let sealing = true;

vi.mock("electron", () => ({
    safeStorage: {
        isEncryptionAvailable: () => sealing,
        encryptString: (plainText: string) => Buffer.concat([Buffer.from("sealed:"), Buffer.from(plainText, "utf8")]),
        decryptString: (encrypted: Buffer) => {
            const text = encrypted.toString("utf8");
            if (!text.startsWith("sealed:")) {
                throw new Error("not sealed by this keyring");
            }
            return text.slice("sealed:".length);
        },
    },
}));

const { PluginAgentManager } = await import("./pluginAgentManager");

const PLUGIN = { kind: "plugin" as const, pluginId: "narraleaf.sidechat", version: "1.0.0" };
const OTHER = { kind: "plugin" as const, pluginId: "narraleaf.other", version: "1.0.0" };
const THIRD = { kind: "plugin" as const, pluginId: "narraleaf.third", version: "1.0.0" };
const PROJECT = "/Users/author/game";
const SECRET = "sk-author-typed-this";

type Answer = { allowed: true; scope?: "once" | "session"; secret?: string } | { allowed: false; correction?: string } | null;

let vaultRoot: string;
let asked: AgentAccessPromptProps[];
let answers: Record<string, Answer | "wait">;
let callTool: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

function makeWindow(projectPath: string | null = PROJECT) {
    const closedHandlers: (() => void)[] = [];
    const frames: { event: string; data: unknown }[] = [];
    let closed = false;
    const window = {
        getWindowType: () => WindowAppType.Workspace,
        getProps: () => (projectPath === null ? {} : { projectPath }),
        isClosed: () => closed,
        refuseUnattendedPrompt: vi.fn(),
        sendIpcEvent: (event: string, data: unknown) => frames.push({ event, data }),
        onEvent: (name: string, handler: () => void) => {
            if (name === "closed") {
                closedHandlers.push(handler);
            }
            return { cancel: () => undefined };
        },
    } as unknown as AppWindow;
    return {
        window,
        frames,
        close: () => {
            closed = true;
            for (const handler of closedHandlers) {
                handler();
            }
        },
    };
}

function makeManager(options: { language?: string; headless?: boolean; sidechatBuiltIn?: boolean; sidechatManifest?: object; otherName?: string } = {}) {
    const agent = {
        listTools: () => AGENT_TOOLS,
        findTool: (name: string) => AGENT_TOOLS_BY_NAME.get(name) ?? null,
        unknownTool: () => null,
        callTool,
    };
    const app = {
        getAgentManager: () => agent,
        // The interface language tool titles are read in. A headless run has none; every other
        // launch reads the stored setting, which this stands in for.
        getCommandLineBuild: () => (options.headless === true ? {} : null),
        getCommandLineCheck: () => (options.headless === true ? {} : null),
        globalState: { get: (key: string) => (key === "app.language" ? options.language : undefined) },
        pluginManager: {
            listPlugins: async () => [
                { pluginId: PLUGIN.pluginId, manifest: options.sidechatManifest ?? { name: "Sidechat" }, builtIn: options.sidechatBuiltIn !== false, enabled: true, status: "enabled" },
                { pluginId: OTHER.pluginId, manifest: { name: options.otherName ?? "Other" }, builtIn: false, enabled: true, status: "enabled" },
                { pluginId: THIRD.pluginId, manifest: { name: "Third" }, builtIn: false, enabled: true, status: "enabled" },
            ],
        },
        storageManager: { getNamespacePath: () => vaultRoot },
        ownLoopbackPorts: () => [47219],
        logger: { info: vi.fn(), warn: vi.fn() },
        askAgentAccess: vi.fn(async (_window: AppWindow, props: AgentAccessPromptProps, options?: { signal?: AbortSignal }) => {
            asked.push(props);
            if (options?.signal?.aborted) {
                return null;
            }
            const answer = answers[props.kind] ?? null;
            if (answer === "wait") {
                return new Promise<Answer>(resolve => {
                    options?.signal?.addEventListener("abort", () => resolve(null), { once: true });
                });
            }
            return answer;
        }),
    };
    return new PluginAgentManager(app as unknown as App);
}

beforeEach(async () => {
    vaultRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nls-plugin-agent-"));
    asked = [];
    answers = {};
    sealing = true;
    callTool = vi.fn(async () => ({ ok: true as const, content: [{ type: "text" as const, text: "done" }] }));
    fetchMock = vi.fn(async () => new Response("data: {}\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    await fs.rm(vaultRoot, { recursive: true, force: true });
});

const request = (over: Record<string, unknown> = {}) => ({
    requestId: "r1",
    url: "https://model.example/v1/messages",
    method: "POST" as const,
    ...over,
});

/** What the workspace page was told about calls waiting for the author. Never a question. */
const noticesIn = (frames: { event: string; data: unknown }[]) =>
    frames.filter(entry => entry.event === IPCEventType.pluginAgentToolsAwaiting).map(entry => entry.data);

// ── Tools ─────────────────────────────────────────────────────────────────────────────────────

describe("calling a tool", () => {
    it("runs a read without asking, in the window's own project, under the plugin's name", async () => {
        const { window } = makeWindow();
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_show", args: { project: "/somewhere/else", scene: "hallway" } });
        expect(asked).toEqual([]);
        expect(callTool).toHaveBeenCalledTimes(1);
        const [descriptor, args, context] = callTool.mock.calls[0];
        expect(descriptor.name).toBe("story_show");
        expect(args).toEqual({ project: PROJECT, scene: "hallway" });
        expect(context).toEqual({ clientName: "Sidechat", writesConfirmed: false, writesAskPerCall: true });
        expect(result).toEqual({ ok: true, content: [{ type: "text", text: "done" }] });
    });

    it("leaves the arguments of a tool that names no project alone", async () => {
        const { window } = makeWindow();
        await makeManager().callTool(window, PLUGIN, { name: "project_open", args: { path: "/elsewhere/game" } });
        expect(callTool.mock.calls[0][1]).toEqual({ path: "/elsewhere/game" });
    });

    it("refuses arguments that do not fit the tool's schema, and calls nothing", async () => {
        const { window } = makeWindow();
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_show", args: { scene: 7 } });
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error.code).toBe("invalid_args");
        expect(callTool).not.toHaveBeenCalled();
    });

    it("answers an unknown tool as a refusal the model can read", async () => {
        const { window } = makeWindow();
        const result = await makeManager().callTool(window, PLUGIN, { name: "no_such_tool" });
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error.code).toBe("unknown_tool");
    });

    it("is not offered to a window that is not a workspace, or has no project", async () => {
        const launcher = { getWindowType: () => WindowAppType.Launcher, getProps: () => ({}) } as unknown as AppWindow;
        await expect(makeManager().callTool(launcher, PLUGIN, { name: "story_show" })).rejects.toThrow(/Only a workspace window/);
        const { window } = makeWindow(null);
        await expect(makeManager().callTool(window, PLUGIN, { name: "story_show" })).rejects.toThrow(/no project open/);
    });
});

describe("a third-party write", () => {
    it("is put to the author in Studio's own window, naming the plugin, the tool and what it names", async () => {
        const { window, frames } = makeWindow();
        answers.pluginToolCall = { allowed: true, scope: "once" };
        await makeManager().callTool(window, OTHER, { name: "scene_delete", args: { project: "/somewhere/else", scene: "hallway", story: "main" } });
        expect(asked).toEqual([{
            kind: "pluginToolCall",
            clientName: "Other",
            tool: "scene_delete",
            title: AGENT_TOOLS_BY_NAME.get("scene_delete")?.title,
            // The window's own folder in full, not the one the call named and not a bare name.
            projectPath: PROJECT,
            change: [{ name: "scene", value: "hallway" }, { name: "story", value: "main" }],
            answers: "session",
        }]);
        // The page hears that a call is waiting, and nothing it could answer with.
        expect(frames).toEqual([{ event: IPCEventType.pluginAgentToolsAwaiting, data: { pluginId: OTHER.pluginId, tool: "scene_delete" } }]);
        expect(callTool.mock.calls[0][1]).toEqual({ project: PROJECT, scene: "hallway", story: "main" });
        expect(callTool.mock.calls[0][2]).toEqual({ clientName: "Other", writesConfirmed: true, writesAskPerCall: true });
    });

    it("offers a plugin that only claims Sidechat's id the answers of any other plugin", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false, correction: "Keep the hallway." };
        const result = await makeManager({ sidechatBuiltIn: false }).callTool(window, PLUGIN, { name: "scene_delete", args: { scene: "hallway" } });
        expect(asked).toHaveLength(1);
        expect(asked[0]).toMatchObject({ kind: "pluginToolCall", clientName: "Sidechat", answers: "session" });
        // A correction nobody was offered is not read: the call is plainly declined.
        expect(result.ok === false && result.error.message).toBe("The author declined to run scene_delete. Nothing was changed.");
    });

    it("lists every argument whole, however long, and marks nothing as already read", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: true, scope: "once" };
        const source = `# ${"x".repeat(20_000)}\nHIDDEN-PAYLOAD\u202E`;
        await makeManager().callTool(window, OTHER, { name: "story_apply", args: { source, baseRevision: 7, dryRun: false } });
        const question = asked[0];
        expect(question.kind === "pluginToolCall" && question.change).toEqual([
            { name: "source", value: source },
            { name: "baseRevision", value: "7" },
            { name: "dryRun", value: "false" },
        ]);
        // And what runs is what was listed.
        expect(callTool.mock.calls[0][1]).toEqual({ project: PROJECT, source, baseRevision: 7, dryRun: false });
    });

    it("names no folder of its own for a write that does not land in the window's project", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false };
        await makeManager().callTool(window, OTHER, { name: "project_create", args: { name: "New game", dir: "/elsewhere/projects" } });
        // Where it lands is what the call says, listed whole; the window's project is not claimed.
        expect(asked[0]).toEqual({
            kind: "pluginToolCall",
            clientName: "Other",
            tool: "project_create",
            title: AGENT_TOOLS_BY_NAME.get("project_create")?.title,
            change: [{ name: "name", value: "New game" }, { name: "dir", value: "/elsewhere/projects" }],
            answers: "session",
        });
    });

    it("names the tool in the interface language in the panel and in the question", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: true, scope: "once" };
        const manager = makeManager({ language: "zh" });
        const listed = manager.toolsList().tools.find(tool => tool.name === "scene_delete");
        expect(listed?.title).toBe("删除场景");
        await manager.callTool(window, OTHER, { name: "scene_delete", args: { scene: "hallway" } });
        expect(asked[0]).toMatchObject({ kind: "pluginToolCall", title: "删除场景", tool: "scene_delete" });
    });

    it("keeps the table's English title when there is no interface language to read", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: true, scope: "once" };
        const manager = makeManager({ headless: true });
        await manager.callTool(window, OTHER, { name: "scene_delete", args: { scene: "hallway" } });
        expect(asked[0]).toMatchObject({ title: AGENT_TOOLS_BY_NAME.get("scene_delete")?.title });
    });

    it("names the built-in assistant in the interface language, and lets no other plugin be called that", async () => {
        const sidechatManifest = { name: "Sidekick", localized: { zh: { name: "侧栏助手" } } };
        const { window } = makeWindow();
        const options = { language: "zh", sidechatManifest, otherName: "侧栏助手（Sidekick）" };
        const manager = makeManager(options);
        answers.pluginToolCall = { allowed: true, scope: "once" };
        await manager.callTool(window, PLUGIN, { name: "scene_delete", args: { scene: "hallway" } });
        await manager.callTool(window, OTHER, { name: "scene_delete", args: { scene: "hallway" } });
        await manager.toolsFullAccess(window, PLUGIN, true);
        await manager.toolsFullAccess(window, OTHER, true);
        expect(asked.map(prompt => "clientName" in prompt && prompt.clientName)).toEqual([
            "侧栏助手（Sidekick）", OTHER.pluginId,
            "侧栏助手（Sidekick）", OTHER.pluginId,
        ]);
        // The record of a call keeps the plugin's plain name, whatever language the question was in.
        expect(callTool.mock.calls[0][2]).toMatchObject({ clientName: "Sidekick" });

        // It is Studio's record that makes it the built-in one, not its id or its manifest.
        asked = [];
        await makeManager({ ...options, sidechatBuiltIn: false }).callTool(window, PLUGIN, { name: "scene_delete", args: { scene: "hallway" } });
        expect(asked[0]).toMatchObject({ clientName: "Sidekick" });
    });

    it("runs nothing when the author declines, and says so without naming a new refusal code", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false };
        const result = await makeManager().callTool(window, OTHER, { name: "story_apply", args: { source: "hallway" } });
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (result.ok === false) {
            expect(result.error.code).toBe("declined");
            expect(result.error.message).toBe("The author declined to run story_apply. Nothing was changed.");
        }
    });

    it("runs nothing when the window closes without an answer", async () => {
        const { window, close } = makeWindow();
        answers.pluginToolCall = "wait";
        const pending = makeManager().callTool(window, OTHER, { name: "story_apply", args: { source: "hallway" } });
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        close();
        const result = await pending;
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok === false && result.error.message).toMatch(/window closed before they answered/);
    });

    it("runs nothing when the plugin takes the question back", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = "wait";
        const manager = makeManager();
        const pending = manager.callTool(window, OTHER, { name: "story_apply", args: { source: "hallway" } });
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        expect(manager.toolsCancel(window, OTHER)).toEqual({ cancelled: 1 });
        const result = await pending;
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok === false && result.error.message).toMatch(/stopped the conversation/);
    });

    it("runs nothing when nobody answers in time", async () => {
        vi.useFakeTimers();
        const { window } = makeWindow();
        answers.pluginToolCall = "wait";
        const pending = makeManager().callTool(window, OTHER, { name: "story_apply", args: { source: "hallway" } });
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000 + 1);
        const result = await pending;
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok === false && result.error.message).toMatch(/did not answer in time/);
    });

    it("does not ask again for a tool the author allowed for the session, and still asks for another", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: true, scope: "session" };
        const manager = makeManager();
        await manager.callTool(window, OTHER, { name: "story_apply", args: { source: "a" } });
        await manager.callTool(window, OTHER, { name: "story_apply", args: { source: "b" } });
        expect(asked).toHaveLength(1);
        await manager.callTool(window, OTHER, { name: "scene_delete", args: { scene: "a" } });
        expect(asked).toHaveLength(2);
        expect(callTool).toHaveBeenCalledTimes(3);
    });

    it("cancels only the calls of the plugin that asked, in the window that asked", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = "wait";
        const manager = makeManager();
        const mine = manager.callTool(window, OTHER, { name: "story_apply", args: { source: "a" } });
        const theirs = manager.callTool(window, THIRD, { name: "story_apply", args: { source: "b" } });
        await vi.waitFor(() => expect(asked).toHaveLength(2));
        expect(manager.toolsCancel(window, THIRD)).toEqual({ cancelled: 1 });
        const theirResult = await theirs;
        expect(theirResult.ok === false && theirResult.error.message).toMatch(/stopped the conversation/);
        const other = makeWindow();
        expect(manager.toolsCancel(other.window, OTHER)).toEqual({ cancelled: 0 });
        expect(callTool).not.toHaveBeenCalled();
        expect(manager.toolsCancel(window, OTHER)).toEqual({ cancelled: 1 });
        const myResult = await mine;
        expect(myResult.ok === false && myResult.error.message).toMatch(/stopped the conversation/);
    });
});

describe("a built-in Sidechat write", () => {
    it("is put to the author in Studio's own window like any other, with the whole change", async () => {
        const { window, frames } = makeWindow();
        answers.pluginToolCall = { allowed: true };
        const result = await makeManager().callTool(window, PLUGIN, {
            name: "story_apply",
            args: { project: "/somewhere/else", source: "line one\nline two", baseRevision: 7 },
        });
        expect(asked).toEqual([{
            kind: "pluginToolCall",
            clientName: "Sidechat",
            tool: "story_apply",
            title: AGENT_TOOLS_BY_NAME.get("story_apply")?.title,
            projectPath: PROJECT,
            change: [{ name: "source", value: "line one\nline two" }, { name: "baseRevision", value: "7" }],
            answers: "correction",
        }]);
        // Its panel is told a call is waiting. No id, no question, nothing to send back.
        expect(frames).toEqual([{ event: IPCEventType.pluginAgentToolsAwaiting, data: { pluginId: PLUGIN.pluginId, tool: "story_apply" } }]);
        expect(result).toEqual({ ok: true, content: [{ type: "text", text: "done" }] });
        expect(callTool.mock.calls[0][1]).toEqual({ project: PROJECT, source: "line one\nline two", baseRevision: 7 });
        expect(callTool.mock.calls[0][2]).toEqual({ clientName: "Sidechat", writesConfirmed: true, writesAskPerCall: true });
    });

    it("uses the interface language for the question's tool title", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false };
        await makeManager({ language: "zh" }).callTool(window, PLUGIN, { name: "scene_delete", args: { scene: "hallway" } });
        expect(asked[0]).toMatchObject({ kind: "pluginToolCall", title: "删除场景" });
    });

    it("runs nothing when the author denies it", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false };
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_apply", args: { source: "hallway" } });
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (result.ok === false) {
            expect(result.error.code).toBe("declined");
            expect(result.error.message).toBe("The author declined to run story_apply. Nothing was changed.");
        }
    });

    it("runs nothing when the author corrects the proposal, and hands the correction back to the model", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false, correction: "  Keep the existing opening line and change only the ending.  " };
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_apply", args: { source: "hallway" } });
        expect(callTool).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (result.ok === false) {
            expect(result.error.code).toBe("declined");
            expect(result.error.message).toBe(
                "The author did not approve story_apply and asked for a correction. Nothing was changed.\n"
                + "Author's correction: Keep the existing opening line and change only the ending.",
            );
            expect(result.error.hint).toMatch(/revise the proposed tool call/);
        }
    });

    it("reads an empty correction as a plain refusal", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false, correction: "   " };
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_apply", args: { source: "hallway" } });
        expect(result.ok === false && result.error.message).toBe("The author declined to run story_apply. Nothing was changed.");
    });

    it("caps a long correction before handing it to the model", async () => {
        const { window } = makeWindow();
        answers.pluginToolCall = { allowed: false, correction: "x".repeat(5_000) };
        const result = await makeManager().callTool(window, PLUGIN, { name: "story_apply", args: { source: "hallway" } });
        expect(result.ok).toBe(false);
        if (result.ok === false) {
            expect(result.error.message.length).toBeLessThanOrEqual(4_000 + 200);
        }
    });

    it("is not offered an allowance for the rest of the session, and is not given one that was not offered", async () => {
        const { window } = makeWindow();
        // The window offers Sidechat allow, deny and a correction. A close result that claims the
        // wider answer anyway allows this call and no later one.
        answers.pluginToolCall = { allowed: true, scope: "session" };
        const manager = makeManager();
        await manager.callTool(window, PLUGIN, { name: "story_apply", args: { source: "a" } });
        await manager.callTool(window, PLUGIN, { name: "story_apply", args: { source: "b" } });
        expect(asked).toHaveLength(2);
        expect(callTool).toHaveBeenCalledTimes(2);
    });

    it("runs nothing when the window closes, the panel stops it, or time runs out", async () => {
        const first = makeWindow();
        answers.pluginToolCall = "wait";
        const closing = makeManager().callTool(first.window, PLUGIN, { name: "story_apply", args: { source: "a" } });
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        first.close();
        const closedResult = await closing;
        expect(closedResult.ok === false && closedResult.error.message).toMatch(/window closed before they answered/);

        const second = makeWindow();
        const secondManager = makeManager();
        const stopping = secondManager.callTool(second.window, PLUGIN, { name: "story_apply", args: { source: "b" } });
        await vi.waitFor(() => expect(asked).toHaveLength(2));
        expect(secondManager.toolsCancel(second.window, OTHER)).toEqual({ cancelled: 0 });
        expect(secondManager.toolsCancel(second.window, PLUGIN)).toEqual({ cancelled: 1 });
        const stoppedResult = await stopping;
        expect(stoppedResult.ok === false && stoppedResult.error.message).toMatch(/stopped the conversation/);

        vi.useFakeTimers();
        const third = makeWindow();
        const timingOut = makeManager().callTool(third.window, PLUGIN, { name: "story_apply", args: { source: "c" } });
        await vi.advanceTimersByTimeAsync(0);
        expect(asked).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000 + 1);
        const timedOut = await timingOut;
        expect(timedOut.ok === false && timedOut.error.message).toMatch(/did not answer in time/);
        expect(callTool).not.toHaveBeenCalled();
    });

    it("is not asked under full access, and is asked again when full access is taken back", async () => {
        const { window, frames } = makeWindow();
        answers.pluginFullAccess = { allowed: true };
        answers.pluginToolCall = { allowed: true };
        const manager = makeManager();
        expect(await manager.toolsFullAccess(window, PLUGIN, true)).toEqual({ fullAccess: true });
        await manager.callTool(window, PLUGIN, { name: "story_apply", args: { source: "a" } });
        expect(noticesIn(frames)).toEqual([]);
        expect(asked.map(prompt => prompt.kind)).toEqual(["pluginFullAccess"]);
        expect(await manager.toolsFullAccess(window, PLUGIN, false)).toEqual({ fullAccess: false });

        await manager.callTool(window, PLUGIN, { name: "story_apply", args: { source: "b" } });
        expect(asked.map(prompt => prompt.kind)).toEqual(["pluginFullAccess", "pluginToolCall"]);
        expect(noticesIn(frames)).toHaveLength(1);
        expect(callTool).toHaveBeenCalledTimes(2);
    });

    it("gives one plugin's full access to nobody else", async () => {
        const { window } = makeWindow();
        answers.pluginFullAccess = { allowed: true };
        answers.pluginToolCall = { allowed: false };
        const manager = makeManager();
        await manager.toolsFullAccess(window, PLUGIN, true);
        await manager.callTool(window, PLUGIN, { name: "story_apply", args: { source: "a" } });
        asked = [];
        const result = await manager.callTool(window, OTHER, { name: "story_apply", args: { source: "a" } });
        expect(asked.map(prompt => prompt.kind)).toEqual(["pluginToolCall"]);
        expect(asked[0].kind === "pluginToolCall" && asked[0].clientName).toBe("Other");
        expect(result.ok).toBe(false);
    });
});

// ── Network ───────────────────────────────────────────────────────────────────────────────────

describe("sending a request", () => {
    it("asks the author about an address first, and sends nothing when they decline", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: false };
        await expect(makeManager().networkRequest(window, PLUGIN, request())).rejects.toThrow("https://model.example is not allowed for this plugin.");
        expect(asked).toEqual([{ kind: "pluginNetwork", clientName: "Sidechat", origin: "https://model.example" }]);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("asks once for an address, and not again for the same plugin", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        const manager = makeManager();
        await manager.networkRequest(window, PLUGIN, request({ requestId: "r1" }));
        await manager.networkRequest(window, PLUGIN, request({ requestId: "r2" }));
        expect(asked).toHaveLength(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("allows a plain http address, asking like any other", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        await makeManager().networkRequest(window, PLUGIN, request({ url: "http://192.168.1.100:3425/v1/chat/completions" }));
        expect(asked).toEqual([{ kind: "pluginNetwork", clientName: "Sidechat", origin: "http://192.168.1.100:3425" }]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("asks about a plain http address on this machine the same way", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        await makeManager().networkRequest(window, PLUGIN, request({ url: "http://127.0.0.1:11434/v1/chat/completions" }));
        expect(asked).toEqual([{ kind: "pluginNetwork", clientName: "Sidechat", origin: "http://127.0.0.1:11434" }]);
    });

    it("asks another plugin about the same address separately", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        const manager = makeManager();
        await manager.networkRequest(window, PLUGIN, request({ requestId: "r1" }));
        await manager.networkRequest(window, OTHER, request({ requestId: "r1" }));
        expect(asked).toHaveLength(2);
    });

    it("refuses Studio's own local services", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        await expect(makeManager().networkRequest(window, PLUGIN, request({ url: "http://127.0.0.1:47219/mcp" })))
            .rejects.toThrow(/one of NarraLeaf Studio's own local services/);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("answers the status and headers as they came, and never follows a redirect", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://elsewhere.example/v1", "X-Hop": "1" } }));
        const response = await makeManager().networkRequest(window, PLUGIN, request());
        expect(response.status).toBe(302);
        expect(response.headers).toEqual({ location: "https://elsewhere.example/v1", "x-hop": "1" });
        expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
    });

    it("pushes the body to the window under the plugin's own id", async () => {
        const { window, frames } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        await makeManager().networkRequest(window, PLUGIN, request());
        await vi.waitFor(() => expect(frames.some(frame => (frame.data as { kind: string }).kind === "end")).toBe(true));
        expect(frames.map(frame => frame.data)).toEqual([
            { pluginId: PLUGIN.pluginId, requestId: "r1", kind: "chunk", data: "data: {}\n\n" },
            { pluginId: PLUGIN.pluginId, requestId: "r1", kind: "end" },
        ]);
    });

    it("lets one plugin stop only its own request", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        let seen: AbortSignal | undefined;
        fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
            seen = init.signal ?? undefined;
            return new Promise<Response>((_resolve, reject) => {
                init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
            });
        });
        const manager = makeManager();
        const pending = manager.networkRequest(window, PLUGIN, request({ requestId: "r1" }));
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
        manager.networkCancel(window, OTHER, "r1");
        expect(seen?.aborted).toBe(false);
        manager.networkCancel(window, PLUGIN, "r1");
        expect(seen?.aborted).toBe(true);
        await expect(pending).rejects.toThrow(/stopped before the server answered/);
    });

    it("stops a request when the window that asked closes", async () => {
        const { window, close } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }));
        const pending = makeManager().networkRequest(window, PLUGIN, request());
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
        close();
        await expect(pending).rejects.toThrow(/stopped before the server answered/);
    });
});

// ── Secrets ───────────────────────────────────────────────────────────────────────────────────

describe("a credential", () => {
    it("is typed in Studio's own window and never handed to the plugin", async () => {
        const { window, frames } = makeWindow();
        answers.pluginSecret = { allowed: true, secret: SECRET };
        const manager = makeManager();
        expect(await manager.secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" })).toEqual({ stored: true });
        expect(asked).toEqual([{ kind: "pluginSecret", clientName: "Sidechat", name: "anthropic", label: "Anthropic API key" }]);
        expect(await manager.secretList(PLUGIN)).toEqual({ secrets: [{ name: "anthropic", available: true }] });
        expect(JSON.stringify(frames)).not.toContain(SECRET);
    });

    it("is not stored when the author closes the window without typing one", async () => {
        const { window } = makeWindow();
        answers.pluginSecret = { allowed: false };
        const manager = makeManager();
        expect(await manager.secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" })).toEqual({ stored: false, cancelled: true });
        expect(await manager.secretList(PLUGIN)).toEqual({ secrets: [] });
    });

    it("is reported as unavailable, not as set, on a machine whose keyring will not seal it", async () => {
        const { window } = makeWindow();
        answers.pluginSecret = { allowed: true, secret: SECRET };
        sealing = false;
        const manager = makeManager();
        expect(await manager.secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" })).toEqual({ stored: false });
        expect(await manager.secretList(PLUGIN)).toEqual({ secrets: [{ name: "anthropic", available: false }] });
    });

    it("is not on disk in the clear", async () => {
        const { window } = makeWindow();
        answers.pluginSecret = { allowed: true, secret: SECRET };
        await makeManager().secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" });
        expect(await fs.readFile(path.join(vaultRoot, "credentials.json"), "utf8")).not.toContain(SECRET);
    });

    it("is sent by main as the header the plugin names, and nothing the plugin sent authenticates", async () => {
        const { window } = makeWindow();
        answers.pluginSecret = { allowed: true, secret: SECRET };
        answers.pluginNetwork = { allowed: true };
        const manager = makeManager();
        await manager.secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" });
        await manager.networkRequest(window, PLUGIN, request({
            headers: { "content-type": "application/json", authorization: "Bearer sk-plugin-own", "x-api-key": "sk-plugin-own" },
            body: "{}",
            auth: { secret: "anthropic", header: "x-api-key" },
        }));
        const sent = fetchMock.mock.calls[0][1];
        expect(sent.headers).toEqual({ "content-type": "application/json", "x-api-key": SECRET });
        expect(JSON.stringify(sent.headers)).not.toContain("sk-plugin-own");
    });

    it("is refused when the plugin names one it has not got", async () => {
        const { window } = makeWindow();
        answers.pluginNetwork = { allowed: true };
        await expect(makeManager().networkRequest(window, PLUGIN, request({ auth: { secret: "anthropic", header: "x-api-key" } })))
            .rejects.toThrow('No secret named "anthropic" is available for this plugin.');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("belongs to the plugin that stored it", async () => {
        const { window } = makeWindow();
        answers.pluginSecret = { allowed: true, secret: SECRET };
        answers.pluginNetwork = { allowed: true };
        const manager = makeManager();
        await manager.secretSet(window, PLUGIN, { name: "anthropic", label: "Anthropic API key" });
        expect(await manager.secretList(OTHER)).toEqual({ secrets: [] });
        await expect(manager.networkRequest(window, OTHER, request({ auth: { secret: "anthropic", header: "x-api-key" } })))
            .rejects.toThrow(/No secret named "anthropic"/);
        expect(await manager.secretForget(OTHER, "anthropic")).toEqual({ forgotten: false });
        expect(await manager.secretForget(PLUGIN, "anthropic")).toEqual({ forgotten: true });
        expect(await manager.secretList(PLUGIN)).toEqual({ secrets: [] });
    });
});
