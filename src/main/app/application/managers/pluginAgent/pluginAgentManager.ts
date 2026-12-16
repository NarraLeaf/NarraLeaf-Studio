import { randomUUID } from "node:crypto";
import { IPCEventType } from "@shared/types/ipcEvents";
import { WindowAppType } from "@shared/types/window";
import { UserDataNamespace } from "@shared/types/constants";
import type { AgentAccessPromptResult } from "@shared/types/agentAccess";
import type {
    PluginAgentApprovalRequest,
    PluginAgentApprovalResponse,
    PluginAgentToolCall,
    PluginAgentToolCallResult,
    PluginAgentToolsState,
    PluginAgentToolSummary,
    PluginNetworkFrame,
    PluginNetworkRequest,
    PluginNetworkResponse,
    PluginSecretSetRequest,
    PluginSecretSetResult,
    PluginSecretSummary,
} from "@shared/types/pluginCapabilities";
import { agentRefusal, type AgentCallResult } from "@shared/agent/protocol";
import { agentToolTitle } from "@shared/agent/toolTitles";
import { validateAgentArgs } from "@shared/agent/validateArgs";
import { isRecord } from "@shared/utils/isRecord";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";
import { windowProjectPath } from "../../utils/windowProject";
import { lookupHostAddresses, refuseOwnLoopbackDestination } from "../../utils/ownLoopbackDestination";
import { currentUseSystemProxy } from "../downloadProxy";
import { machineVault } from "../security/machineVault";
import { formatCallDetail, summarizeCallArgs } from "./callSummary";
import { getMainTranslator } from "../../i18n";
import {
    originOf,
    pluginRequestHeaders,
    requestShapeRefusal,
    requestTimeoutMs,
    isPlainHttpOffMachine,
    requestUrlRefusal,
    RESPONSE_BODY_MAX_BYTES,
    SECRET_NAME_PATTERN,
} from "./networkRules";

/**
 * What a plugin may ask main to do for an agent it runs itself.
 *
 * ## The shape of the trust
 *
 * Plugin code shares the workspace page with Studio. It is not isolated, so nothing a plugin draws
 * or stores in that page decides anything here: the author is asked in Studio's own agent access
 * window, the key is typed there and sealed on this machine, a destination is allowed there, and
 * every tool call goes through the same `AgentManager.callTool` an outside agent's goes through.
 * What a plugin names is an id - a secret's name, a tool's name, an address - and what it gets back
 * is an answer that never contains a key.
 *
 * ## What is remembered, and for how long
 *
 * Everything an author allows here is for this run of Studio only: an address a plugin may reach,
 * a tool it may run without being asked again, its full access. None of it is written to disk. A
 * secret is the one exception and is sealed in the machine vault, so it survives a restart and is
 * still never readable by the plugin.
 *
 * ## One window, one project
 *
 * A call is answered to the window that asked, and a tool call goes to the project that window has
 * open - never to one the plugin named. A window that is not a workspace has no plugin studio entry
 * and no project, so it is refused.
 *
 * Comments in English per project convention.
 */

/** The actor a plugin's calls carry, once the handler has checked it is one. */
export type PluginAgentActor = { kind: "plugin"; pluginId: string; version?: string };

/** How long a question waits for the author before the call is answered as not run. */
const CONFIRM_TIMEOUT_MS = 30 * 60 * 1000;

/** The one built-in plugin whose approval cards main may put in its own chat panel. */
const INLINE_APPROVAL_PLUGIN_ID = "narraleaf.sidechat";

/** How much of an author's correction a model is handed. */
const MAX_CORRECTION_CHARS = 4_000;

/** Why a call that was waiting for the author ended without an answer. */
type PendingReason = "timed_out" | "stopped" | "window_closed";

type PendingCall = {
    pluginId: string;
    window: AppWindow;
    controller: AbortController;
    reason: PendingReason | null;
};

type InlineDecision =
    | { kind: "allow" }
    | { kind: "deny" }
    | { kind: "correct"; correction: string };

type InlineApprovalOutcome = InlineDecision | PendingReason;

type PendingInlineApproval = {
    pluginId: string;
    window: AppWindow;
    approvalId: string;
    settle: (outcome: InlineApprovalOutcome) => void;
};

type InFlightRequest = {
    window: AppWindow;
    controller: AbortController;
    timer: ReturnType<typeof setTimeout>;
};

/**
 * A registry keyed by plugin and then by the plugin's own id.
 *
 * Two plugins may each call a request `1`, and a plugin id may hold the characters another uses, so
 * one flat map keyed by a string built from both could be made to collide. Nesting keeps each
 * plugin's entries its own.
 */
class ByPlugin<V> {
    private readonly byPlugin = new Map<string, Map<string, V>>();

    public has(pluginId: string, id: string): boolean {
        return this.byPlugin.get(pluginId)?.has(id) ?? false;
    }

    public get(pluginId: string, id: string): V | undefined {
        return this.byPlugin.get(pluginId)?.get(id);
    }

    public set(pluginId: string, id: string, value: V): void {
        const entries = this.byPlugin.get(pluginId) ?? new Map<string, V>();
        entries.set(id, value);
        this.byPlugin.set(pluginId, entries);
    }

    public delete(pluginId: string, id: string): void {
        const entries = this.byPlugin.get(pluginId);
        if (!entries) {
            return;
        }
        entries.delete(id);
        if (entries.size === 0) {
            this.byPlugin.delete(pluginId);
        }
    }

    /** Every entry, whoever it belongs to. */
    public values(): IterableIterator<V> {
        return [...this.byPlugin.values()].flatMap(entries => [...entries.values()])[Symbol.iterator]();
    }
}

/** The partition the requests go through when the author asked Studio to follow the system proxy. */
const PROXY_PARTITION = "studio-plugin-agent";

let proxySessionReady: Promise<Electron.Session> | null = null;

export class PluginAgentManager {
    /** Origins each plugin's agent may send requests to. This run only. */
    private readonly allowedOrigins = new Map<string, Set<string>>();
    /** Plugins whose writes run without a question for each call. This run only. */
    private readonly fullAccess = new Set<string>();
    /** Tools each plugin's author allowed for this session. This run only. */
    private readonly sessionTools = new Map<string, Set<string>>();
    /** Requests in flight, by plugin and then by the plugin's own id for the request. */
    private readonly requests = new ByPlugin<InFlightRequest>();
    /** Calls waiting for the author, by plugin and then by a number only this run uses. */
    private readonly pending = new ByPlugin<PendingCall>();
    /** Inline write questions waiting for the built-in Sidechat panel, keyed by one-time id. */
    private readonly inlineApprovals = new Map<string, PendingInlineApproval>();
    private nextCallNumber = 0;
    private readonly watched = new WeakSet<AppWindow>();
    private readonly names = new Map<string, string>();

    constructor(private readonly app: App) {}

    // ── Network ───────────────────────────────────────────────────────────────────────────────

    /**
     * Send one request. Answers once the server has answered the head of it; the body is pushed to
     * the window as it arrives, under the plugin's own id for the request.
     */
    public async networkRequest(
        window: AppWindow,
        actor: PluginAgentActor,
        request: PluginNetworkRequest,
    ): Promise<PluginNetworkResponse> {
        const shape = requestShapeRefusal((request ?? {}) as Parameters<typeof requestShapeRefusal>[0]);
        if (shape) {
            throw new Error(shape);
        }
        const url = new URL(request.url);
        const addressRefusal = await requestUrlRefusal(url);
        if (addressRefusal) {
            throw new Error(addressRefusal);
        }
        // Studio's own local services are reached by no request a renderer names: the agent MCP
        // endpoint judges callers by the absence of an origin, and a request from here has none.
        const own = await refuseOwnLoopbackDestination(this.app, request.url);
        if (own) {
            throw new Error(own);
        }
        const origin = originOf(url);
        const plainHttp = await isPlainHttpOffMachine(url, lookupHostAddresses);
        if (!(await this.allowOrigin(window, actor.pluginId, origin, plainHttp))) {
            throw new Error(`${origin} is not allowed for this plugin.`);
        }
        if (this.requests.has(actor.pluginId, request.requestId)) {
            throw new Error("A request with this id is already in flight.");
        }

        const headers = pluginRequestHeaders(request.headers);
        if (request.auth) {
            const secret = await this.vault().resolvePluginRuntimeSecret(actor.pluginId, request.auth.secret);
            if (secret === null) {
                throw new Error(`No secret named "${request.auth.secret}" is available for this plugin.`);
            }
            headers[request.auth.header] = `${request.auth.prefix ?? ""}${secret}`;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), requestTimeoutMs(request.timeoutMs));
        this.requests.set(actor.pluginId, request.requestId, { window, controller, timer });
        this.watch(window);
        try {
            const response = await this.send(request.url, {
                method: request.method,
                headers,
                ...(request.body === undefined ? {} : { body: request.body }),
                redirect: "manual",
                signal: controller.signal,
            });
            void this.pump(window, actor.pluginId, request.requestId, response);
            return {
                requestId: request.requestId,
                status: response.status,
                headers: lowerCasedHeaders(response.headers),
            };
        } catch (error) {
            this.endRequest(actor.pluginId, request.requestId);
            throw new Error(describeRequestFailure(error, currentUseSystemProxy()));
        }
    }

    /** Stop one request of this plugin. The body then ends with an error frame. */
    public networkCancel(window: AppWindow, actor: PluginAgentActor, requestId: string): void {
        const entry = this.requests.get(actor.pluginId, requestId);
        if (entry && entry.window === window) {
            entry.controller.abort();
        }
    }

    /**
     * Whether the author has allowed this origin for this plugin, asking if not.
     *
     * The allowance is per plugin and per origin: one plugin's agent may reach an address another's
     * was refused. It lasts until Studio closes.
     */
    private async allowOrigin(window: AppWindow, pluginId: string, origin: string, plainHttp: boolean): Promise<boolean> {
        if (this.allowedOrigins.get(pluginId)?.has(origin)) {
            return true;
        }
        const clientName = await this.clientName(pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked to send requests to ${origin}`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginNetwork", clientName, origin, plainHttp },
            { activate: false },
        );
        if (answer?.allowed !== true) {
            return false;
        }
        const origins = this.allowedOrigins.get(pluginId) ?? new Set<string>();
        origins.add(origin);
        this.allowedOrigins.set(pluginId, origins);
        return true;
    }

    /**
     * The request itself. The author's "use system proxy" switch is honoured through a Chromium
     * session of its own, never Studio's download session, so reconfiguring one does not disturb
     * the other. That session refuses a redirect it may not follow by failing the request, where
     * Node's `fetch` answers the 3xx as it came.
     */
    private async send(url: string, init: RequestInit): Promise<Response> {
        if (!currentUseSystemProxy()) {
            return fetch(url, init);
        }
        const session = await systemProxySession();
        return session.fetch(url, init) as unknown as Response;
    }

    /** Push a response body to the window that asked, as it arrives. */
    private async pump(
        window: AppWindow,
        pluginId: string,
        requestId: string,
        response: Response,
    ): Promise<void> {
        const push = (frame: PluginNetworkFrame): boolean => {
            try {
                window.sendIpcEvent(IPCEventType.pluginAgentNetworkFrame, frame);
                return true;
            } catch {
                // The window is gone. Nothing can read what arrives any more.
                return false;
            }
        };
        let delivered = 0;
        try {
            const body = response.body;
            if (body) {
                const reader = body.getReader();
                const decoder = new TextDecoder();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) {
                        break;
                    }
                    if (!value) {
                        continue;
                    }
                    delivered += value.byteLength;
                    if (delivered > RESPONSE_BODY_MAX_BYTES) {
                        throw new Error("The response is larger than 64 MB and was not read in full.");
                    }
                    const text = decoder.decode(value, { stream: true });
                    if (text && !push({ pluginId, requestId, kind: "chunk", data: text })) {
                        return;
                    }
                }
                const tail = decoder.decode();
                if (tail) {
                    push({ pluginId, requestId, kind: "chunk", data: tail });
                }
            }
            push({ pluginId, requestId, kind: "end" });
        } catch (error) {
            push({ pluginId, requestId, kind: "error", message: error instanceof Error ? error.message : String(error) });
        } finally {
            this.endRequest(pluginId, requestId);
        }
    }

    private endRequest(pluginId: string, requestId: string): void {
        const entry = this.requests.get(pluginId, requestId);
        if (entry) {
            clearTimeout(entry.timer);
            this.requests.delete(pluginId, requestId);
        }
    }

    // ── Secrets ───────────────────────────────────────────────────────────────────────────────

    /** What this plugin has stored, and whether this machine can read each. Never a value. */
    public async secretList(actor: PluginAgentActor): Promise<{ secrets: PluginSecretSummary[] }> {
        const stored = await this.vault().listPluginRuntimeSecrets(actor.pluginId);
        return { secrets: stored.map(secret => ({ name: secret.name, available: secret.state === "set" })) };
    }

    /**
     * Ask the author for a credential. The value is typed in Studio's own window and goes from
     * there into the vault; the plugin is answered whether it was stored, and nothing else.
     */
    public async secretSet(
        window: AppWindow,
        actor: PluginAgentActor,
        request: PluginSecretSetRequest,
    ): Promise<PluginSecretSetResult> {
        const name = typeof request?.name === "string" ? request.name : "";
        if (!SECRET_NAME_PATTERN.test(name)) {
            throw new Error("A secret's name may only hold letters, digits, dots, dashes and underscores.");
        }
        const label = typeof request.label === "string" && request.label.trim() ? request.label.trim().slice(0, 80) : name;
        const clientName = await this.clientName(actor.pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked for a credential`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginSecret", clientName, name, label },
            { activate: true },
        );
        const value = answer?.allowed === true ? answer.secret : undefined;
        if (typeof value !== "string" || value.length === 0) {
            return { stored: false, cancelled: true };
        }
        const stored = await this.vault().setPluginRuntimeSecret(actor.pluginId, name, value);
        return { stored: stored.state === "set" };
    }

    /** Forget one of this plugin's secrets. Answers whether there was one to forget. */
    public async secretForget(actor: PluginAgentActor, name: string): Promise<{ forgotten: boolean }> {
        if (typeof name !== "string" || !SECRET_NAME_PATTERN.test(name)) {
            throw new Error("A secret's name may only hold letters, digits, dots, dashes and underscores.");
        }
        return { forgotten: await this.vault().forgetPluginRuntimeSecret(actor.pluginId, name) };
    }

    // ── Tools ─────────────────────────────────────────────────────────────────────────────────

    /** Every tool Studio offers an agent right now, built-in and plugin alike. */
    public toolsList(): { tools: PluginAgentToolSummary[] } {
        return {
            tools: this.app.getAgentManager().listTools().map(tool => ({
                name: tool.name,
                title: this.toolTitle(tool.name, tool.title),
                description: tool.description,
                inputSchema: tool.inputSchema,
                write: tool.write,
                drivesGame: tool.drivesGame === true,
            })),
        };
    }

    /**
     * A tool's title in the interface language.
     *
     * The title is what the author reads - in the panel's tool rows and in the window that asks
     * before a write - so it follows the interface language, the way the Agent log's does. The name
     * is what the model calls and never changes with it. A run with no language to read (a test, a
     * headless build) keeps the table's English title.
     */
    private toolTitle(name: string, fallback: string): string {
        try {
            const { t, has } = getMainTranslator(this.app);
            return agentToolTitle({ t, has }, name);
        } catch {
            return fallback;
        }
    }

    /** What this plugin's author has allowed for this session. */
    public toolsState(actor: PluginAgentActor): PluginAgentToolsState {
        return { fullAccess: this.fullAccess.has(actor.pluginId) };
    }

    /**
     * Let this plugin's agent change projects without a question for each call, or stop letting it.
     * Turning it on is the widest thing a plugin can be handed and is asked in Studio's own window;
     * turning it off takes effect at once.
     */
    public async toolsFullAccess(
        window: AppWindow,
        actor: PluginAgentActor,
        on: boolean,
    ): Promise<PluginAgentToolsState> {
        if (!on) {
            this.fullAccess.delete(actor.pluginId);
            return this.toolsState(actor);
        }
        if (this.fullAccess.has(actor.pluginId)) {
            return this.toolsState(actor);
        }
        const clientName = await this.clientName(actor.pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked to change projects without asking`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginFullAccess", clientName },
            { activate: false },
        );
        if (answer?.allowed === true) {
            this.fullAccess.add(actor.pluginId);
        }
        return this.toolsState(actor);
    }

    /**
     * Stop every call of this plugin that is waiting for the author in this window. Each is
     * answered as not run, so a conversation the author stopped cannot have a write land in it
     * afterwards because the question was still on screen.
     */
    public toolsCancel(window: AppWindow, actor: PluginAgentActor): { cancelled: number } {
        let cancelled = 0;
        for (const call of this.pending.values()) {
            if (call.pluginId === actor.pluginId && call.window === window) {
                call.reason = "stopped";
                call.controller.abort();
                cancelled += 1;
            }
        }
        for (const approval of [...this.inlineApprovals.values()]) {
            if (approval.pluginId === actor.pluginId && approval.window === window) {
                approval.settle("stopped");
                cancelled += 1;
            }
        }
        return { cancelled };
    }

    /** Answer one inline approval card. The id, plugin and window must all match a live request. */
    public respondApproval(window: AppWindow, actor: PluginAgentActor, response: PluginAgentApprovalResponse): void {
        const approvalId = typeof response?.approvalId === "string" ? response.approvalId : "";
        const pending = approvalId ? this.inlineApprovals.get(approvalId) : undefined;
        if (!pending) {
            throw new Error("That approval request is no longer pending.");
        }
        if (pending.window !== window || pending.pluginId !== actor.pluginId) {
            throw new Error("That approval request belongs to another plugin or window.");
        }
        if (response.decision === "allow") {
            pending.settle({ kind: "allow" });
            return;
        }
        if (response.decision === "deny") {
            pending.settle({ kind: "deny" });
            return;
        }
        if (response.decision === "correct") {
            const correction = typeof response.correction === "string"
                ? response.correction.trim().slice(0, MAX_CORRECTION_CHARS)
                : "";
            if (correction === "") {
                throw new Error("A correction needs some text.");
            }
            pending.settle({ kind: "correct", correction });
            return;
        }
        throw new Error("Unknown approval decision.");
    }

    /**
     * Call one of Studio's agent tools for this plugin.
     *
     * The call goes through `AgentManager.callTool`, so it is the same call an outside agent's is:
     * routed to this window's project, one undo step, in the Agent log, refused while the author
     * has paused agents, the workspace is frozen, the project is not trusted or the Team role is
     * read-only. A tool that changes the project is put to the author first, one call at a time:
     * built-in Sidechat gets a card in its own panel, and every other plugin gets Studio's native
     * access window.
     */
    public async callTool(
        window: AppWindow,
        actor: PluginAgentActor,
        call: PluginAgentToolCall,
    ): Promise<PluginAgentToolCallResult> {
        if (window.getWindowType() !== WindowAppType.Workspace) {
            throw new Error("Only a workspace window runs a plugin's agent.");
        }
        const projectPath = windowProjectPath(window);
        if (!projectPath) {
            throw new Error("This window has no project open.");
        }
        const agent = this.app.getAgentManager();
        const name = typeof call?.name === "string" ? call.name : "";
        const descriptor = agent.findTool(name);
        if (!descriptor) {
            return agent.unknownTool(name)
                ?? agentRefusal("unknown_tool", `There is no tool called "${name}".`, "List the tools again for the tools this Studio offers.");
        }
        const args = call?.args === undefined || call?.args === null ? {} : call.args;
        if (!isRecord(args)) {
            return agentRefusal("invalid_args", "arguments: expected an object", `Check ${name}'s input schema in the tools list.`);
        }
        const validation = validateAgentArgs(descriptor.inputSchema, args);
        if (!validation.ok) {
            return agentRefusal("invalid_args", validation.errors.join("; "), `Check ${name}'s input schema in the tools list.`);
        }
        const clientName = await this.clientName(actor.pluginId);

        let writesConfirmed = false;
        if (descriptor.write) {
            const alreadyAllowed = this.fullAccess.has(actor.pluginId)
                || this.sessionTools.get(actor.pluginId)?.has(descriptor.name) === true;
            if (alreadyAllowed) {
                writesConfirmed = true;
            } else if (await this.usesInlineApproval(actor.pluginId)) {
                const title = this.toolTitle(descriptor.name, descriptor.title);
                const outcome = await this.confirmWriteInline(window, actor.pluginId, clientName, descriptor.name, title, projectPath, args);
                if (typeof outcome === "string") {
                    return notRun(name, outcome);
                }
                if (outcome.kind === "correct") {
                    return notRunWithCorrection(name, outcome.correction);
                }
                if (outcome.kind === "deny") {
                    return notRun(name, "declined");
                }
                writesConfirmed = true;
            } else {
                const title = this.toolTitle(descriptor.name, descriptor.title);
                const decision = await this.confirmWrite(window, actor.pluginId, clientName, descriptor.name, title, projectPath, args);
                if (decision !== "allowed") {
                    return notRun(name, decision);
                }
                writesConfirmed = true;
            }
        }

        // This window's project, whatever the call said: a call is routed by `project`, and a write
        // that names none is refused while several are open.
        const routed = Object.prototype.hasOwnProperty.call(descriptor.inputSchema.properties ?? {}, "project")
            ? { ...args, project: projectPath }
            : args;
        return agent.callTool(descriptor, routed, { clientName, writesConfirmed, writesAskPerCall: true });
    }

    /** Whether this plugin is the built-in Sidechat whose own panel is trusted to draw approval cards. */
    private async usesInlineApproval(pluginId: string): Promise<boolean> {
        if (pluginId !== INLINE_APPROVAL_PLUGIN_ID) {
            return false;
        }
        try {
            const record = (await this.app.pluginManager.listPlugins()).find(entry => entry.pluginId === pluginId);
            return record?.builtIn === true && record.enabled === true && record.status === "enabled";
        } catch {
            return false;
        }
    }

    /** Put one write in Sidechat's own chat as a card, waiting for allow, deny or a correction. */
    private async confirmWriteInline(
        window: AppWindow,
        pluginId: string,
        clientName: string,
        tool: string,
        title: string,
        projectPath: string,
        args: Record<string, unknown>,
    ): Promise<InlineApprovalOutcome> {
        if (window.isClosed()) {
            return "window_closed";
        }
        window.refuseUnattendedPrompt(`${clientName} asked to run ${tool}`);
        const approvalId = randomUUID();
        const detail = formatCallDetail(args);
        const request: PluginAgentApprovalRequest = {
            approvalId,
            pluginId,
            tool,
            title,
            project: basename(projectPath),
            summary: summarizeCallArgs(args),
            ...(detail ? { detail } : {}),
        };
        return await new Promise<InlineApprovalOutcome>(resolve => {
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | null = null;
            const pending: PendingInlineApproval = {
                pluginId,
                window,
                approvalId,
                settle: outcome => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    if (timer) {
                        clearTimeout(timer);
                    }
                    this.inlineApprovals.delete(approvalId);
                    resolve(outcome);
                },
            };
            this.inlineApprovals.set(approvalId, pending);
            this.watch(window);
            timer = setTimeout(() => pending.settle("timed_out"), CONFIRM_TIMEOUT_MS);
            try {
                window.sendIpcEvent(IPCEventType.pluginAgentToolsApproval, request);
            } catch {
                pending.settle("window_closed");
            }
        });
    }

    /** Put one write to the author, unless this plugin is already allowed to make it. */
    private async confirmWrite(
        window: AppWindow,
        pluginId: string,
        clientName: string,
        tool: string,
        title: string,
        projectPath: string,
        args: Record<string, unknown>,
    ): Promise<"allowed" | "declined" | "timed_out" | "stopped" | "window_closed"> {
        if (this.fullAccess.has(pluginId) || this.sessionTools.get(pluginId)?.has(tool)) {
            return "allowed";
        }
        // The window may have closed while the plugin's name was being read, before this call was
        // registered: the event it would have waited for has already been delivered.
        if (window.isClosed()) {
            return "window_closed";
        }
        window.refuseUnattendedPrompt(`${clientName} asked to run ${tool}`);
        const controller = new AbortController();
        this.nextCallNumber += 1;
        const callNumber = String(this.nextCallNumber);
        const pending: PendingCall = { pluginId, window, controller, reason: null };
        this.pending.set(pluginId, callNumber, pending);
        this.watch(window);
        const timer = setTimeout(() => {
            pending.reason = "timed_out";
            controller.abort();
        }, CONFIRM_TIMEOUT_MS);
        try {
            const answer: AgentAccessPromptResult = await this.app.askAgentAccess(
                window,
                {
                    kind: "pluginToolCall",
                    clientName,
                    tool,
                    title,
                    project: basename(projectPath),
                    summary: summarizeCallArgs(args),
                },
                { activate: false, signal: controller.signal },
            );
            if (answer?.allowed === true) {
                if (answer.scope === "session") {
                    const tools = this.sessionTools.get(pluginId) ?? new Set<string>();
                    tools.add(tool);
                    this.sessionTools.set(pluginId, tools);
                }
                return "allowed";
            }
            if (window.isClosed()) {
                return "window_closed";
            }
            return pending.reason ?? "declined";
        } finally {
            clearTimeout(timer);
            this.pending.delete(pluginId, callNumber);
        }
    }

    // ── Shared ────────────────────────────────────────────────────────────────────────────────

    private vault() {
        return machineVault(this.app.storageManager.getNamespacePath(UserDataNamespace.Signing));
    }

    /** The plugin's own name, as its manifest gives it. Main's record, never the renderer's. */
    private async clientName(pluginId: string): Promise<string> {
        const known = this.names.get(pluginId);
        if (known) {
            return known;
        }
        const plugin = (await this.app.pluginManager.listPlugins()).find(entry => entry.pluginId === pluginId);
        const name = plugin?.manifest.name?.trim() || pluginId;
        this.names.set(pluginId, name);
        return name;
    }

    /**
     * End what this window was waiting on when it closes: its requests and its questions.
     *
     * A prompt is a dependent child of the window and is destroyed with it, which answers a
     * pending call - but that is a fact about how the prompt was raised, not something this
     * manager arranged, so the calls are ended here as well. A request still streaming has nobody
     * to deliver to.
     */
    private watch(window: AppWindow): void {
        if (this.watched.has(window)) {
            return;
        }
        this.watched.add(window);
        window.onEvent("closed", () => {
            for (const entry of this.requests.values()) {
                if (entry.window === window) {
                    entry.controller.abort();
                }
            }
            for (const call of this.pending.values()) {
                if (call.window === window && call.reason === null) {
                    call.reason = "window_closed";
                    call.controller.abort();
                }
            }
            for (const approval of [...this.inlineApprovals.values()]) {
                if (approval.window === window) {
                    approval.settle("window_closed");
                }
            }
        });
    }
}

/** The Chromium session requests go through when the author asked Studio to follow the system proxy. */
function systemProxySession(): Promise<Electron.Session> {
    proxySessionReady ??= (async () => {
        const { session } = await import("electron");
        const partition = session.fromPartition(PROXY_PARTITION);
        await partition.setProxy({ mode: "system" });
        return partition;
    })().catch((error: unknown) => {
        proxySessionReady = null;
        throw error;
    });
    return proxySessionReady;
}

function lowerCasedHeaders(headers: Headers): Record<string, string> {
    const result: Record<string, string> = {};
    headers.forEach((value, name) => {
        result[name.toLowerCase()] = value;
    });
    return result;
}

/** Why a request did not reach a server, in words that say which of the two it was. */
function describeRequestFailure(error: unknown, throughProxy: boolean): string {
    const message = error instanceof Error ? error.message : String(error);
    if (/redirect/i.test(message)) {
        return throughProxy
            ? "The server answered with a redirect, which is not followed while Studio uses the system proxy. Send the request to the address the redirect names."
            : "The server answered with a redirect, which is not followed. Send the request to the address the redirect names.";
    }
    if (error instanceof Error && error.name === "AbortError") {
        return "The request was stopped before the server answered.";
    }
    return message;
}

function basename(value: string): string {
    const parts = value.split(/[\\/]+/).filter(Boolean);
    return parts[parts.length - 1] ?? value;
}

/** What the model is told when the author did not let a write run. Nothing was changed. */
function notRun(
    tool: string,
    reason: "declined" | "timed_out" | "stopped" | "window_closed",
): AgentCallResult {
    const sentences: Record<typeof reason, string> = {
        declined: `The author declined to run ${tool}. Nothing was changed.`,
        timed_out: `The author did not answer in time, so ${tool} was not run. Nothing was changed.`,
        stopped: `The author stopped the conversation, so ${tool} was not run. Nothing was changed.`,
        window_closed: `The author's window closed before they answered, so ${tool} was not run. Nothing was changed.`,
    };
    return agentRefusal(
        "declined",
        sentences[reason],
        "Ask what they would prefer, or continue with tools that do not change the project.",
    );
}

/** What the model is told when the author corrected a proposed change instead of allowing it. */
function notRunWithCorrection(tool: string, correction: string): AgentCallResult {
    return agentRefusal(
        "declined",
        `The author did not approve ${tool} and asked for a correction. Nothing was changed.\nAuthor's correction: ${correction}`,
        "Understand the author's correction, revise the proposed tool call to address it, and request approval again.",
    );
}
