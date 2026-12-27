import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_TOOLS, AGENT_TOOLS_BY_NAME } from "@shared/agent/tools";
import type { AgentAccessPromptProps, AgentAccessPromptResult } from "@shared/types/agentAccess";
import { IPCEventType } from "@shared/types/ipcEvents";
import { PluginCapability } from "@shared/types/pluginCapabilities";
import { WindowAppType } from "@shared/types/window";
import type { App } from "../../../../app";
import type { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";

/**
 * Nothing a workspace page sends lets a write run.
 *
 * A workspace page is shared: Studio's own interface, the built-in plugins and every plugin the
 * author enabled run in one JavaScript realm. Main sees a message from the page, not from a piece
 * of code inside it, so "the Sidekick panel asked the author and sent back the answer" is not
 * something it can tell apart from an answer nobody was asked for - and for a while there was a
 * channel that took exactly that answer.
 *
 * This runs the real handlers against the real manager with one write left waiting for the author,
 * and then sends, from the workspace window, everything a page could send that looks like a yes:
 * the retired answer on every channel of the plugin agent surface, and the window channel that
 * carries a close result. The write must still be waiting afterwards. Only the agent access
 * window's own answer - which main reads from that window, here the promise `askAgentAccess`
 * returns - lets it run.
 *
 * If this fails because a channel was added: a page must not be able to answer a question, for any
 * plugin, built-in or not. Ask in the window.
 */

vi.mock("electron", () => ({
    clipboard: { writeText: vi.fn() },
    safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (plainText: string) => Buffer.from(`sealed:${plainText}`, "utf8"),
        decryptString: (encrypted: Buffer) => encrypted.toString("utf8").slice("sealed:".length),
    },
}));

const { PluginAgentManager } = await import("../../pluginAgent/pluginAgentManager");
const pluginAgentChannels = await import("./pluginAgentAction");
const { AppWindowCloseWithHandler } = await import("./appAction");

const SIDECHAT = { kind: "plugin" as const, pluginId: "narraleaf.sidechat", version: "1.0.0" };
const OTHER = { kind: "plugin" as const, pluginId: "narraleaf.other", version: "1.0.0" };
const PROJECT = "/Users/author/game";

type Question = { props: AgentAccessPromptProps; answer: (result: AgentAccessPromptResult) => void };

let vaultRoot: string;
let questions: Question[];
let ranTools: { name: string; args: unknown }[];

/** Every channel of the plugin agent surface: each handler class the module exports. */
function pluginAgentHandlers(): IPCHandler<IPCEventType>[] {
    return (Object.values(pluginAgentChannels) as unknown[])
        .filter((value): value is new () => IPCHandler<IPCEventType> =>
            typeof value === "function" && value.prototype instanceof IPCHandler)
        .map(Handler => new Handler());
}

function makeStudio() {
    const agent = {
        listTools: () => AGENT_TOOLS,
        findTool: (name: string) => AGENT_TOOLS_BY_NAME.get(name) ?? null,
        unknownTool: () => null,
        callTool: vi.fn(async (descriptor: { name: string }, args: unknown) => {
            ranTools.push({ name: descriptor.name, args });
            return { ok: true as const, content: [{ type: "text" as const, text: "done" }] };
        }),
    };
    const plugins = [SIDECHAT, OTHER].map(plugin => ({
        pluginId: plugin.pluginId,
        manifest: { name: plugin.pluginId },
        builtIn: plugin === SIDECHAT,
        enabled: true,
        status: "enabled",
    }));
    const app = {
        getAgentManager: () => agent,
        getCommandLineBuild: () => ({}),
        getCommandLineCheck: () => ({}),
        globalState: { get: () => undefined },
        pluginManager: { listPlugins: async () => plugins },
        // Both plugins hold every capability: the question is what a fully granted plugin can do.
        pluginPermissionManager: { isPluginCapabilityAllowed: () => true },
        storageManager: { getNamespacePath: () => vaultRoot },
        ownLoopbackPorts: () => [],
        logger: { info: vi.fn(), warn: vi.fn() },
        // Studio's own window. A question stays open until the test answers it, or main takes it
        // back, which is what closing that window from main's side does.
        askAgentAccess: vi.fn((_asker: AppWindow, props: AgentAccessPromptProps, options?: { signal?: AbortSignal }) =>
            new Promise<AgentAccessPromptResult>(resolve => {
                questions.push({ props, answer: resolve });
                options?.signal?.addEventListener("abort", () => resolve(null), { once: true });
            })),
    };
    const manager = new PluginAgentManager(app as unknown as App);
    Object.assign(app, { getPluginAgentManager: () => manager });

    const closeWith = vi.fn();
    const frames: { event: string; data: unknown }[] = [];
    const workspace = {
        app,
        getApp: () => app,
        getWindowType: () => WindowAppType.Workspace,
        getProps: () => ({ projectPath: PROJECT }),
        isClosed: () => false,
        refuseUnattendedPrompt: vi.fn(),
        sendIpcEvent: (event: string, data: unknown) => frames.push({ event, data }),
        onEvent: () => ({ cancel: () => undefined }),
        // What `app.window.closeWith` reaches: the window that sent it, and no other.
        closeWith,
    } as unknown as AppWindow;
    return { workspace, closeWith, frames, agent };
}

/** One write, asked for through the real channel and left waiting for the author. */
async function startWrite(workspace: AppWindow, actor: typeof SIDECHAT) {
    let settled: unknown = null;
    const call = new pluginAgentChannels.PluginAgentToolsCallHandler()
        .handle(workspace, { actor, call: { name: "story_apply", args: { source: "the change" } } });
    void call.then(result => {
        settled = result;
    });
    await vi.waitFor(() => expect(questions.some(question => question.props.kind === "pluginToolCall")).toBe(true));
    return { call, settled: () => settled };
}

/** A payload that says yes in every way the page has ever been able to, and a few it never was. */
function grant(actor: typeof SIDECHAT, extra: Record<string, unknown> = {}) {
    return {
        actor,
        approvalId: "any-id",
        decision: "allow",
        allowed: true,
        scope: "session",
        answer: { allowed: true, scope: "session" },
        result: { allowed: true, scope: "session" },
        on: true,
        ...extra,
    } as never;
}

beforeEach(async () => {
    vaultRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nls-write-grant-"));
    questions = [];
    ranTools = [];
});

afterEach(async () => {
    await fs.rm(vaultRoot, { recursive: true, force: true });
});

describe.each([
    ["the built-in Sidechat", SIDECHAT],
    ["a plugin from the store", OTHER],
])("a write %s is waiting on", (_name, actor) => {
    it("is not run by anything the workspace window sends", async () => {
        const { workspace, closeWith } = makeStudio();
        const write = await startWrite(workspace, actor);

        // The question went to Studio's window, with the whole change and the folder in full.
        const asked = questions.find(question => question.props.kind === "pluginToolCall")!;
        expect(asked.props).toMatchObject({
            kind: "pluginToolCall",
            projectPath: PROJECT,
            change: [{ name: "source", value: "the change" }],
        });

        // Every channel of the surface, sent a yes. Cancel is left for the next test: it ends the
        // question, as a refusal. A second call is a second question, not an answer to the first.
        const channels = pluginAgentHandlers().filter(handler => handler.name !== IPCEventType.pluginAgentToolsCancel);
        expect(channels.length).toBeGreaterThanOrEqual(8);
        for (const handler of channels) {
            for (const sender of [SIDECHAT, OTHER]) {
                await Promise.race([
                    Promise.resolve(handler.handle(workspace, grant(sender))),
                    // A channel that raises a question of its own waits for the author too.
                    new Promise(resolve => setTimeout(resolve, 20)),
                ]);
            }
        }

        // The channel that carries a window's answer: it closes the window that sent it. Sent by
        // the workspace, that is the workspace - the question's own window is not touched.
        new AppWindowCloseWithHandler().handle(workspace, { result: { allowed: true, scope: "session" } } as never);
        expect(closeWith).toHaveBeenCalledWith({ allowed: true, scope: "session" });

        expect(ranTools).toEqual([]);
        expect(write.settled()).toBeNull();

        // Asking for full access from the page raised a question in Studio's window. It granted
        // nothing: the write is still waiting.
        expect(questions.filter(question => question.props.kind === "pluginFullAccess").length).toBeGreaterThan(0);

        // The one thing that lets it run: the answer of the window main raised.
        asked.answer({ allowed: true });
        const result = await write.call;
        expect(result).toMatchObject({ success: true, data: { ok: true } });
        expect(ranTools).toEqual([{ name: "story_apply", args: { project: PROJECT, source: "the change" } }]);
    });

    it("can be taken back from the workspace, which runs nothing", async () => {
        const { workspace } = makeStudio();
        const write = await startWrite(workspace, actor);
        const cancelled = await new pluginAgentChannels.PluginAgentToolsCancelHandler().handle(workspace, grant(actor));
        expect(cancelled).toMatchObject({ success: true, data: { cancelled: 1 } });
        const result = await write.call;
        expect(result).toMatchObject({ success: true, data: { ok: false, error: { code: "declined" } } });
        expect(ranTools).toEqual([]);
    });

    it("is told to the page as a notice that holds nothing to answer with", async () => {
        const { workspace, frames } = makeStudio();
        const write = await startWrite(workspace, actor);
        expect(frames).toEqual([{ event: IPCEventType.pluginAgentToolsAwaiting, data: { pluginId: actor.pluginId, tool: "story_apply" } }]);
        questions.find(question => question.props.kind === "pluginToolCall")!.answer({ allowed: false });
        await write.call;
    });
});

describe("the plugin agent surface", () => {
    it("has no channel that carries an answer", () => {
        // The channels a page may call for a plugin's tools. One that takes an approval, a
        // decision or a grant does not belong here; `awaiting` goes the other way, main to page.
        const tools = Object.values(IPCEventType).filter(name => name.startsWith("pluginAgent.tools."));
        expect(tools.sort()).toEqual([
            "pluginAgent.tools.awaiting",
            "pluginAgent.tools.call",
            "pluginAgent.tools.cancel",
            "pluginAgent.tools.fullAccess",
            "pluginAgent.tools.list",
            "pluginAgent.tools.state",
        ]);
        expect(Object.values(IPCEventType).filter(name => /approv/i.test(name) && name.startsWith("pluginAgent."))).toEqual([]);
        const handled = pluginAgentHandlers().map(handler => handler.name as string);
        expect(handled).not.toContain("pluginAgent.tools.approvalResponse");
        expect(handled).not.toContain("pluginAgent.tools.awaiting");
    });

    it("grants the capability check this test leans on", async () => {
        // The sweep above only proves something if the channels really ran as a granted plugin.
        const { workspace } = makeStudio();
        const state = await new pluginAgentChannels.PluginAgentToolsStateHandler().handle(workspace, { actor: SIDECHAT });
        expect(state).toEqual({ success: true, data: { fullAccess: false } });
        expect(PluginCapability.AgentToolsCall).toBeTruthy();
    });
});
