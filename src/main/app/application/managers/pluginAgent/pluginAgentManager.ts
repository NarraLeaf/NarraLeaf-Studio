import { IPCEventType } from "@shared/types/ipcEvents";
import { WindowAppType } from "@shared/types/window";
import { UserDataNamespace } from "@shared/types/constants";
import type { AgentAccessPromptProps, AgentAccessPromptResult } from "@shared/types/agentAccess";
import type {
    PluginAgentApprovalNotice,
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
import { pluginAskerName } from "@shared/utils/pluginAttribution";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";
import { windowProjectPath } from "../../utils/windowProject";
import { refuseOwnLoopbackDestination } from "../../utils/ownLoopbackDestination";
import { currentUseSystemProxy } from "../downloadProxy";
import { machineVault } from "../security/machineVault";
import { describeCallChange } from "./callSummary";
import { getMainLocale, getMainTranslator } from "../../i18n";
import {
    originOf,
    pluginRequestHeaders,
    requestShapeRefusal,
    requestTimeoutMs,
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
 * That holds for the built-in Sidekick as much as for a plugin from the store. Its panel is Studio's
 * own code, but it is drawn in the same page as every other enabled plugin, and whatever that page
 * draws they can read, rewrite and click. For a while its write questions were cards in its own
 * panel, answered over a channel of this manager; any enabled plugin could answer that channel, or
 * change what the card said before the author read it. There is no such channel now. The only
 * thing that lets a write run is the close result of the agent access window, which arrives from
 * that window and from nowhere else.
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

/**
 * The built-in plugin whose conversation takes a correction: beside allow and deny, its author may
 * say what is wrong with a proposed change, and the model is handed that instead of a bare refusal.
 * Which answers a question offers is all this decides. Where the question is asked, and what lets a
 * write run, is the same for every plugin.
 */
const CORRECTION_PLUGIN_ID = "narraleaf.sidechat";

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

/** How one write question ended. Only `allowed` lets the call run. */
type WriteDecision =
    | { kind: "allowed" }
    | { kind: "declined" }
    | { kind: "corrected"; correction: string }
    | { kind: PendingReason };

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
        if (!(await this.allowOrigin(window, actor.pluginId, origin))) {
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
    private async allowOrigin(window: AppWindow, pluginId: string, origin: string): Promise<boolean> {
        if (this.allowedOrigins.get(pluginId)?.has(origin)) {
            return true;
        }
        const clientName = await this.clientName(pluginId);
        const asker = await this.askerName(pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked to send requests to ${origin}`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginNetwork", clientName: asker, origin },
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
        const asker = await this.askerName(actor.pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked for a credential`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginSecret", clientName: asker, name, label },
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
        const asker = await this.askerName(actor.pluginId);
        window.refuseUnattendedPrompt(`${clientName} asked to change projects without asking`);
        const answer = await this.app.askAgentAccess(
            window,
            { kind: "pluginFullAccess", clientName: asker },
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
        return { cancelled };
    }

    /**
     * Call one of Studio's agent tools for this plugin.
     *
     * The call goes through `AgentManager.callTool`, so it is the same call an outside agent's is:
     * routed to this window's project, one undo step, in the Agent log, refused while the author
     * has paused agents, the workspace is frozen, the project is not trusted or the Team role is
     * read-only. A tool that changes the project is put to the author first, one call at a time,
     * in Studio's own agent access window - for every plugin, the built-in ones included.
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

        // This window's project, whatever the call said: a call is routed by `project`, and a write
        // that names none is refused while several are open. Worked out before the author is asked,
        // so the arguments in the question are the arguments that run.
        const routesByProject = Object.prototype.hasOwnProperty.call(descriptor.inputSchema.properties ?? {}, "project");
        const routed = routesByProject ? { ...args, project: projectPath } : args;

        if (descriptor.write && !this.writeAllowed(actor.pluginId, descriptor.name)) {
            const answers = (await this.takesCorrection(actor.pluginId)) ? "correction" : "session";
            const decision = await this.confirmWrite(window, actor.pluginId, {
                kind: "pluginToolCall",
                clientName: await this.askerName(actor.pluginId),
                tool: descriptor.name,
                title: this.toolTitle(descriptor.name, descriptor.title),
                // Named as where the change lands only when it does land there. The project is
                // then printed in full above the list and left out of it.
                ...(routesByProject ? { projectPath } : {}),
                change: describeCallChange(routed, routesByProject ? ["project"] : []),
                answers,
            });
            if (decision.kind === "corrected") {
                return notRunWithCorrection(name, decision.correction);
            }
            if (decision.kind !== "allowed") {
                return notRun(name, decision.kind);
            }
        }

        return agent.callTool(descriptor, routed, { clientName, writesConfirmed: descriptor.write, writesAskPerCall: true });
    }

    /** Whether the author already let this plugin make this write: full access, or the tool for this run. */
    private writeAllowed(pluginId: string, tool: string): boolean {
        return this.fullAccess.has(pluginId) || this.sessionTools.get(pluginId)?.has(tool) === true;
    }

    /** Whether this plugin's question offers a correction: the built-in Sidekick, enabled. */
    private async takesCorrection(pluginId: string): Promise<boolean> {
        if (pluginId !== CORRECTION_PLUGIN_ID) {
            return false;
        }
        try {
            const record = (await this.app.pluginManager.listPlugins()).find(entry => entry.pluginId === pluginId);
            return record?.builtIn === true && record.enabled === true && record.status === "enabled";
        } catch {
            return false;
        }
    }

    /**
     * Put one write to the author.
     *
     * The answer is the close result of Studio's own window and nothing else. The workspace page is
     * told that a call of this tool is waiting, so a panel can say so; it is told nothing it could
     * answer with, and no channel of this manager takes an answer.
     */
    private async confirmWrite(
        window: AppWindow,
        pluginId: string,
        question: Extract<AgentAccessPromptProps, { kind: "pluginToolCall" }>,
    ): Promise<WriteDecision> {
        const tool = question.tool;
        // Allowed while the plugin's record was being read: a second call of a tool the author
        // has just allowed for the run is not asked about again.
        if (this.writeAllowed(pluginId, tool)) {
            return { kind: "allowed" };
        }
        // The window may have closed while the plugin's name was being read, before this call was
        // registered: the event it would have waited for has already been delivered.
        if (window.isClosed()) {
            return { kind: "window_closed" };
        }
        window.refuseUnattendedPrompt(`${this.names.get(pluginId) ?? pluginId} asked to run ${tool}`);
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
            const notice: PluginAgentApprovalNotice = { pluginId, tool };
            try {
                window.sendIpcEvent(IPCEventType.pluginAgentToolsAwaiting, notice);
            } catch {
                // The page is not there to be told. The question is still asked.
            }
            const answer: AgentAccessPromptResult = await this.app.askAgentAccess(
                window,
                question,
                { activate: false, signal: controller.signal },
            );
            if (answer?.allowed === true) {
                if (question.answers === "session" && answer.scope === "session") {
                    const tools = this.sessionTools.get(pluginId) ?? new Set<string>();
                    tools.add(tool);
                    this.sessionTools.set(pluginId, tools);
                }
                return { kind: "allowed" };
            }
            if (window.isClosed()) {
                return { kind: "window_closed" };
            }
            if (pending.reason) {
                return { kind: pending.reason };
            }
            const correction = question.answers === "correction" && answer?.allowed === false && typeof answer.correction === "string"
                ? answer.correction.trim().slice(0, MAX_CORRECTION_CHARS)
                : "";
            return correction === "" ? { kind: "declined" } : { kind: "corrected", correction };
        } finally {
            clearTimeout(timer);
            this.pending.delete(pluginId, callNumber);
        }
    }

    // ── Shared ────────────────────────────────────────────────────────────────────────────────

    private vault() {
        return machineVault(this.app.storageManager.getNamespacePath(UserDataNamespace.Signing));
    }

    /**
     * What a question calls the plugin that asks it; see `pluginAskerName`. Read afresh each time,
     * so it is in the language the interface is in now.
     */
    private async askerName(pluginId: string): Promise<string> {
        let locale: string | undefined;
        try {
            locale = getMainLocale(this.app);
        } catch {
            // No language to be had; the plugin's plain name serves.
        }
        return pluginAskerName(pluginId, await this.app.pluginManager.listPlugins(), locale);
    }

    /**
     * The plugin's own name, as its manifest gives it: what logs and the Agent log record a call
     * under. Main's record, never the renderer's. A question is asked under {@link askerName}.
     */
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
