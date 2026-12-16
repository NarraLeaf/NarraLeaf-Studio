/**
 * The model providers Sidechat talks to, behind one small interface.
 *
 * Two official SDKs (`@anthropic-ai/sdk` for the Messages API, `openai` for Chat Completions, which
 * every OpenAI-compatible endpoint speaks) each sit behind a thin adapter. The adapters normalize
 * only what the conversation needs - text, tool calls, tool results, usage, the reason the model
 * stopped - and keep the provider's own assistant content untouched so a turn can be replayed
 * verbatim, thinking blocks and all.
 *
 * ## No request leaves the renderer
 *
 * A workspace renderer is confined to this machine, so neither SDK is given a real `fetch`. Each is
 * handed {@link createRelay}, which turns a request into one `app.privileged.agent.network.request`
 * and its response body into the `Response` the SDK expects. Main asks the author about an address
 * before anything is sent there, replaces the authentication headers it knows with the sealed
 * credential, and is the only process that ever holds the key.
 *
 * Comments in English per project convention.
 */

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { PluginAgentToolSummary, PluginNetworkFrame, PluginNetworkRequest } from "narraleaf-studio/plugin";
import { isLoopbackAddress } from "@shared/utils/ownLoopbackGuard";

// ── The neutral conversation ──────────────────────────────────────────────────────────────────

export type SidechatProtocol = "anthropic" | "openai";

/** What one tool answered, in the shapes MCP uses. */
export type SidechatToolContent =
    | { type: "text"; text: string }
    | { type: "image"; mimeType: string; data: string };

/** One piece of an assistant turn. */
export type SidechatPart =
    | { type: "text"; text: string }
    | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> };

export type SidechatToolResult = {
    /** The id the model gave the call it is answering. */
    callId: string;
    name: string;
    content: SidechatToolContent[];
    /** The tool refused, or its answer is a failure the model should read as one. */
    isError: boolean;
};

export type SidechatMessage =
    | { role: "user"; text: string }
    | {
        role: "assistant";
        /** Which provider produced the turn; its raw content is only replayed to the same one. */
        protocol: SidechatProtocol;
        parts: SidechatPart[];
        raw?: unknown;
    }
    | { role: "tool"; results: SidechatToolResult[] };

export type SidechatUsage = { input: number; output: number; cached: number };

export type SidechatStop = "end_turn" | "tool_use" | "max_tokens" | "refusal";

/** What an adapter reports while a turn is being produced. */
export type SidechatEvent =
    | { type: "text"; text: string }
    /** One piece of the model's own reasoning, when the provider sends it. */
    | { type: "thinking"; text: string }
    | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
    | { type: "usage"; usage: SidechatUsage };

export type SidechatTurn = {
    parts: SidechatPart[];
    /** The provider's own content, replayed verbatim on the next request to the same provider. */
    raw: unknown;
    stop: SidechatStop;
    usage: SidechatUsage;
};

export type SidechatRequest = {
    system: string;
    messages: SidechatMessage[];
    tools: readonly PluginAgentToolSummary[];
};

export type SidechatProvider = {
    stream(request: SidechatRequest, onEvent: (event: SidechatEvent) => void, signal: AbortSignal): Promise<SidechatTurn>;
};

// ── Errors ────────────────────────────────────────────────────────────────────────────────────

export type SidechatErrorKind =
    | "auth"
    | "not_found"
    | "rate_limit"
    | "network"
    | "no_tools"
    | "context_length"
    | "generic"
    | "host"
    | "storage"
    | "aborted";

/** A failure the panel has words for. `message` is the provider's own sentence when it gave one. */
export class SidechatError extends Error {
    constructor(readonly kind: SidechatErrorKind, message: string) {
        super(message);
        this.name = "SidechatError";
    }
}

/** The host refused a request before it was sent: a capability, an address, a credential. */
export class HostRequestError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "HostRequestError";
    }
}

const NO_TOOLS_PATTERNS = [
    "does not support tool",
    "tools are not supported",
    "tool use is not supported",
    "unknown field \"tools\"",
    "unrecognized request argument supplied: tools",
];

const CONTEXT_LENGTH_PATTERNS = ["context length", "context_length_exceeded", "prompt is too long", "maximum context", "too many tokens"];

/** What a failure says, from an `Error` or from anything else that carries a `message`. */
function messageOf(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    const message = (error as { message?: unknown } | null)?.message;
    return typeof message === "string" ? message : String(error);
}

/** What a provider's failure is, in the kinds the panel has words for. */
export function classifyProviderError(error: unknown): SidechatError {
    const cause = (error as { cause?: unknown } | null)?.cause;
    if (cause instanceof HostRequestError || error instanceof HostRequestError) {
        return new SidechatError("host", (cause instanceof HostRequestError ? cause : error as HostRequestError).message);
    }
    const name = (error as { name?: unknown } | null)?.name;
    if (name === "APIUserAbortError" || name === "AbortError") {
        return new SidechatError("aborted", "");
    }
    const status = (error as { status?: unknown } | null)?.status;
    const message = messageOf(error);
    const text = message.toLowerCase();
    if (status === 401 || status === 403) {
        return new SidechatError("auth", message);
    }
    if (status === 404) {
        return new SidechatError("not_found", message);
    }
    if (status === 429) {
        return new SidechatError("rate_limit", message);
    }
    if (status === 400 || status === 422) {
        if (CONTEXT_LENGTH_PATTERNS.some(pattern => text.includes(pattern))) {
            return new SidechatError("context_length", message);
        }
        if (NO_TOOLS_PATTERNS.some(pattern => text.includes(pattern))) {
            return new SidechatError("no_tools", message);
        }
        return new SidechatError("generic", message);
    }
    if (typeof status !== "number") {
        return new SidechatError("network", message);
    }
    return new SidechatError("generic", message);
}

// ── The relay ─────────────────────────────────────────────────────────────────────────────────

/** The host half of `app.privileged.agent.network`, as the relay needs it. */
export type NetworkBridge = {
    request(request: PluginNetworkRequest): Promise<{
        success: boolean;
        data?: { requestId: string; status: number; headers: Record<string, string> };
        error?: string;
    }>;
    cancel(requestId: string): Promise<unknown>;
    onFrame(handler: (frame: PluginNetworkFrame) => void): { cancel(): void };
};

/** How the sealed credential is sent. The host strips every other authentication header first. */
export type RelayAuth = { secret: string; header: string; prefix?: string };

type PendingBody = {
    controller: ReadableStreamDefaultController<Uint8Array> | null;
    queued: string[];
    ended: boolean;
    failure: Error | null;
    finish: () => void;
};

function abortError(): Error {
    if (typeof DOMException === "function") {
        return new DOMException("The operation was aborted.", "AbortError");
    }
    const error = new Error("The operation was aborted.");
    error.name = "AbortError";
    return error;
}

function addressOf(input: RequestInfo | URL): string {
    if (typeof input === "string") {
        return input;
    }
    if (input instanceof URL) {
        return input.href;
    }
    return (input as Request).url;
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): "GET" | "POST" {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" && method !== "POST") {
        throw new HostRequestError(`Sidechat sends GET and POST, not ${method}.`);
    }
    return method;
}

function headersOf(input: RequestInfo | URL, init?: RequestInit): Record<string, string> {
    const source = init?.headers ?? (input instanceof Request ? input.headers : undefined);
    const record: Record<string, string> = {};
    if (!source) {
        return record;
    }
    new Headers(source as HeadersInit).forEach((value, name) => {
        record[name] = value;
    });
    return record;
}

function bodyOf(input: RequestInfo | URL, init?: RequestInit): string | undefined {
    const body = init?.body ?? (input instanceof Request ? (input as Request).clone().body : undefined);
    if (body === undefined || body === null) {
        return undefined;
    }
    if (typeof body === "string") {
        return body;
    }
    if (body instanceof URLSearchParams) {
        return body.toString();
    }
    if (body instanceof Uint8Array) {
        return new TextDecoder().decode(body);
    }
    throw new HostRequestError("Sidechat sends text bodies only.");
}

/** Statuses a `Response` may not be built with a body. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * A `fetch` for the SDKs that sends through main instead of from the page.
 *
 * Body frames can reach the window before the request's own answer does - they travel on a
 * different channel - so frames for a request are queued until its status and headers arrive, and
 * then fed to the response body in order.
 */
export function createRelay(network: NetworkBridge, auth: RelayAuth | null): typeof fetch {
    let counter = 0;
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const requestId = `sidechat-${Date.now().toString(36)}-${(++counter).toString(36)}`;
        const url = addressOf(input);
        const method = methodOf(input, init);
        const headers = headersOf(input, init);
        const body = bodyOf(input, init);
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        if (signal?.aborted) {
            throw abortError();
        }

        let subscription: { cancel(): void } | null = null;
        const encoder = new TextEncoder();
        const pending: PendingBody = {
            controller: null,
            queued: [],
            ended: false,
            failure: null,
            finish: () => {
                subscription?.cancel();
                signal?.removeEventListener("abort", onAbort);
            },
        };
        const settled = () => pending.ended || pending.failure !== null;
        const push = (text: string) => {
            if (settled()) {
                return;
            }
            if (pending.controller) {
                pending.controller.enqueue(encoder.encode(text));
            } else {
                pending.queued.push(text);
            }
        };
        const close = () => {
            if (settled()) {
                return;
            }
            pending.ended = true;
            if (pending.controller) {
                pending.controller.close();
                pending.finish();
            }
        };
        const fail = (error: Error) => {
            if (settled()) {
                return;
            }
            pending.failure = error;
            if (pending.controller) {
                pending.controller.error(error);
                pending.finish();
            }
        };
        const feed = (frame: PluginNetworkFrame) => {
            if (frame.requestId !== requestId) {
                return;
            }
            if (frame.kind === "chunk") {
                push(frame.data);
            } else if (frame.kind === "end") {
                close();
            } else {
                fail(signal?.aborted ? abortError() : new Error(frame.message));
            }
        };
        function onAbort() {
            void network.cancel(requestId);
            fail(abortError());
        }
        subscription = network.onFrame(feed);
        signal?.addEventListener("abort", onAbort, { once: true });

        try {
            const answer = await network.request({
                requestId,
                url,
                method,
                ...(Object.keys(headers).length > 0 ? { headers } : {}),
                ...(body === undefined ? {} : { body }),
                ...(auth ? { auth } : {}),
            });
            if (!answer.success || !answer.data) {
                throw new HostRequestError(answer.error ?? "Studio refused the request.");
            }
            const { status, headers: responseHeaders } = answer.data;
            if (status < 200 || status > 599) {
                throw new HostRequestError(`The server answered with status ${status}.`);
            }
            const hasBody = !NULL_BODY_STATUSES.has(status);
            const stream = hasBody
                ? new ReadableStream<Uint8Array>({
                    start(controller) {
                        pending.controller = controller;
                        for (const text of pending.queued) {
                            controller.enqueue(encoder.encode(text));
                        }
                        pending.queued = [];
                        if (pending.failure) {
                            controller.error(pending.failure);
                            pending.finish();
                        } else if (pending.ended) {
                            controller.close();
                            pending.finish();
                        }
                    },
                    cancel() {
                        pending.finish();
                        void network.cancel(requestId);
                    },
                })
                : null;
            if (!hasBody) {
                pending.finish();
            }
            return new Response(stream, { status, headers: new Headers(responseHeaders) });
        } catch (error) {
            pending.finish();
            throw error;
        }
    };
}

// ── Optional request fields ────────────────────────────────────────────────────────────────────

/**
 * A field the adapter adds because current providers take it, and drops for good when the provider
 * says it does not know it. The author types the model and the address, so Studio cannot know in
 * advance which of these a given endpoint accepts.
 */
type OptionalFeature = { id: string; markers: readonly string[] };

/** How many times a feature was dropped for one scope, which is what the ladders read. */
const dropped = new Map<string, Map<string, number>>();

function droppedFor(scope: string): Map<string, number> {
    const counts = dropped.get(scope) ?? new Map<string, number>();
    dropped.set(scope, counts);
    return counts;
}

/** For tests: forget what was learned about every endpoint. */
export function resetLearnedFeatures(): void {
    dropped.clear();
}

function mentions(error: unknown, markers: readonly string[]): boolean {
    const text = messageOf(error).toLowerCase();
    return markers.some(marker => text.includes(marker));
}

/**
 * Run `send`, dropping one optional field and trying again whenever the provider refuses the
 * request by name for one of them. A request that already produced output is never repeated: by
 * then the model has answered, and the failure is not about a field.
 */
async function withOptionalFeatures<T>(
    scope: string,
    features: readonly OptionalFeature[],
    hasEmitted: () => boolean,
    send: (counts: ReadonlyMap<string, number>) => Promise<T>,
): Promise<T> {
    const counts = droppedFor(scope);
    for (;;) {
        try {
            return await send(counts);
        } catch (error) {
            if (hasEmitted()) {
                throw error;
            }
            const feature = features.find(candidate => !counts.has(candidate.id) && mentions(error, candidate.markers));
            if (!feature) {
                throw error;
            }
            counts.set(feature.id, (counts.get(feature.id) ?? 0) + 1);
        }
    }
}

// ── Addresses ─────────────────────────────────────────────────────────────────────────────────

/**
 * The base address for a provider, from what the author typed.
 *
 * The SDKs append their own path (`/v1/messages`, `/chat/completions`), so an address that already
 * ends in it, or in the version segment before it, would double it. Only http and https are
 * accepted, and an address with a user name or password in it is refused rather than sent.
 */
export function normalizeBaseUrl(protocol: SidechatProtocol, typed: string): string {
    const trimmed = typed.trim();
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new SidechatError("not_found", "The address is not a web address.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new SidechatError("not_found", "The address is not a web address.");
    }
    if (url.username || url.password) {
        throw new SidechatError("generic", "The address must not carry a user name or password.");
    }
    url.search = "";
    url.hash = "";
    let path = url.pathname.replace(/\/+$/, "");
    if (protocol === "anthropic") {
        path = path.replace(/\/v1\/messages$/, "").replace(/\/v1$/, "");
    } else {
        path = path.replace(/\/chat\/completions$/, "");
    }
    url.pathname = path;
    return url.href.replace(/\/+$/, "");
}

/**
 * Whether an address typed for a provider is plain http and off this machine.
 *
 * Sidechat warns about such an address when settings are saved, because the conversation, what the
 * agent reads and any credential sent with it travel the network unencrypted. Only addresses that
 * are visibly local are exempt: `localhost`, a name under it, and loopback literals. Whether another
 * name resolves to this machine cannot be known here, so it counts as off-machine and warns.
 */
export function isPlainHttpOffMachineAddress(typed: string): boolean {
    let url: URL;
    try {
        url = new URL(typed.trim());
    } catch {
        return false;
    }
    if (url.protocol !== "http:") {
        return false;
    }
    let host = url.hostname.toLowerCase();
    if (host.endsWith(".")) {
        host = host.slice(0, -1);
    }
    if (host === "localhost" || host.endsWith(".localhost")) {
        return false;
    }
    return !isLoopbackAddress(host);
}

/** Tool names every provider accepts. The tool table already stays inside this; a plugin's might not. */
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;

function usableTools(tools: readonly PluginAgentToolSummary[]): PluginAgentToolSummary[] {
    return tools.filter(tool => TOOL_NAME.test(tool.name));
}

function parseToolArgs(json: string, name: string): Record<string, unknown> {
    if (json.trim() === "") {
        return {};
    }
    try {
        const parsed: unknown = JSON.parse(json);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
        throw new SidechatError("generic", `The model sent arguments for ${name} that are not JSON.`);
    }
}

// ── Anthropic ─────────────────────────────────────────────────────────────────────────────────

/** Output ceilings tried in turn when a model says the first is too large. */
const ANTHROPIC_MAX_TOKENS = [32000, 8192, 4096];

/**
 * Tokens the model may spend thinking before it answers.
 *
 * Kept below the smallest output ceiling above, because the API requires the ceiling to leave
 * room for the answer after the thinking budget. A model that refuses thinking loses it through
 * the feature ladder and answers without.
 */
const ANTHROPIC_THINKING_BUDGET = 2048;

const ANTHROPIC_FEATURES: readonly OptionalFeature[] = [
    { id: "fallbacks", markers: ["fallbacks", "server-side-fallback", "anthropic-beta"] },
    { id: "cache", markers: ["cache_control"] },
    { id: "max_tokens", markers: ["max_tokens", "max output tokens"] },
    { id: "thinking", markers: ["thinking", "budget_tokens"] },
];

/**
 * The models with a server-side refusal fallback, which is opt-in per request.
 *
 * A decline by one of these is not the end of the request: with `fallbacks` the API re-runs it on
 * another model inside the same call. Any other model is asked without it.
 */
const ANTHROPIC_FALLBACK_MODELS = new Set([
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
]);

function anthropicContent(content: SidechatToolContent[]): Anthropic.ToolResultBlockParam["content"] {
    return content.map(piece => piece.type === "text"
        ? { type: "text" as const, text: piece.text }
        : { type: "image" as const, source: { type: "base64" as const, media_type: piece.mimeType as "image/png" | "image/jpeg", data: piece.data } });
}

function anthropicMessages(messages: readonly SidechatMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = [];
    for (const message of messages) {
        if (message.role === "user") {
            out.push({ role: "user", content: message.text });
        } else if (message.role === "assistant") {
            if (message.protocol === "anthropic" && message.raw) {
                out.push({ role: "assistant", content: message.raw as Anthropic.ContentBlockParam[] });
                continue;
            }
            const content: Anthropic.ContentBlockParam[] = [];
            for (const part of message.parts) {
                content.push(part.type === "text"
                    ? { type: "text", text: part.text }
                    : { type: "tool_use", id: part.id, name: part.name, input: part.args });
            }
            // An assistant turn that says nothing and calls nothing cannot be sent; one that calls
            // a tool must be, or the results after it have nothing to answer.
            if (content.length > 0) {
                out.push({ role: "assistant", content });
            }
        } else {
            out.push({
                role: "user",
                content: message.results.map(result => ({
                    type: "tool_result" as const,
                    tool_use_id: result.callId,
                    content: anthropicContent(result.content),
                    is_error: result.isError,
                })),
            });
        }
    }
    return out;
}

function createAnthropicProvider(baseUrl: string, model: string, relay: typeof fetch): SidechatProvider {
    const client = new Anthropic({
        apiKey: "placeholder",
        baseURL: baseUrl,
        fetch: relay,
        maxRetries: 0,
        dangerouslyAllowBrowser: true,
    });
    const scope = `anthropic ${baseUrl} ${model}`;

    return {
        async stream(request, onEvent, signal): Promise<SidechatTurn> {
            let emitted = false;
            const report = (event: SidechatEvent) => {
                emitted = true;
                onEvent(event);
            };
            const send = async (counts: ReadonlyMap<string, number>): Promise<SidechatTurn> => {
                const tools: Anthropic.Tool[] = usableTools(request.tools).map(tool => ({
                    name: tool.name,
                    description: tool.description,
                    input_schema: tool.inputSchema,
                }));
                const cache = !counts.has("cache") ? { cache_control: { type: "ephemeral" as const } } : {};
                if (tools.length > 0) {
                    Object.assign(tools[tools.length - 1], cache);
                }
                const params: Anthropic.MessageCreateParamsStreaming = {
                    model,
                    max_tokens: ANTHROPIC_MAX_TOKENS[Math.min(counts.get("max_tokens") ?? 0, ANTHROPIC_MAX_TOKENS.length - 1)],
                    system: [{ type: "text", text: request.system, ...cache }],
                    messages: anthropicMessages(request.messages),
                    ...(tools.length > 0 ? { tools } : {}),
                    ...(!counts.has("thinking") ? { thinking: { type: "enabled" as const, budget_tokens: ANTHROPIC_THINKING_BUDGET } } : {}),
                    stream: true,
                };
                const withFallbacks = !counts.has("fallbacks") && ANTHROPIC_FALLBACK_MODELS.has(model);
                const stream = withFallbacks
                    ? client.beta.messages.stream(
                        { ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as unknown as Parameters<typeof client.beta.messages.stream>[0],
                        { signal },
                    )
                    : client.messages.stream(params, { signal });

                const open = new Map<number, { id: string; name: string; json: string }>();
                for await (const event of stream) {
                    if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
                        open.set(event.index, { id: event.content_block.id, name: event.content_block.name, json: "" });
                    } else if (event.type === "content_block_delta") {
                        if (event.delta.type === "text_delta") {
                            report({ type: "text", text: event.delta.text });
                        } else if (event.delta.type === "thinking_delta") {
                            report({ type: "thinking", text: event.delta.thinking });
                        } else if (event.delta.type === "input_json_delta") {
                            const tool = open.get(event.index);
                            if (tool) {
                                tool.json += event.delta.partial_json;
                            }
                        }
                    } else if (event.type === "content_block_stop") {
                        const tool = open.get(event.index);
                        if (tool) {
                            open.delete(event.index);
                            report({ type: "tool_call", id: tool.id, name: tool.name, args: parseToolArgs(tool.json, tool.name) });
                        }
                    }
                }
                const message = await stream.finalMessage();
                const usage: SidechatUsage = {
                    input: message.usage.input_tokens,
                    output: message.usage.output_tokens,
                    cached: message.usage.cache_read_input_tokens ?? 0,
                };
                report({ type: "usage", usage });
                const parts: SidechatPart[] = [];
                for (const block of message.content) {
                    if (block.type === "text") {
                        parts.push({ type: "text", text: block.text });
                    } else if (block.type === "tool_use") {
                        parts.push({ type: "tool_call", id: block.id, name: block.name, args: (block.input ?? {}) as Record<string, unknown> });
                    }
                }
                const stop: SidechatStop = message.stop_reason === "tool_use"
                    ? "tool_use"
                    : message.stop_reason === "max_tokens"
                        ? "max_tokens"
                        : message.stop_reason === "refusal"
                            ? "refusal"
                            : "end_turn";
                return { parts, raw: message.content, stop, usage };
            };
            try {
                return await withOptionalFeatures(scope, ANTHROPIC_FEATURES, () => emitted, send);
            } catch (error) {
                throw classifyProviderError(error);
            }
        },
    };
}

// ── OpenAI-compatible ─────────────────────────────────────────────────────────────────────────

/**
 * How much reasoning an OpenAI-compatible model is asked to spend.
 *
 * The protocol has no separate "send thinking" switch: a reasoning model returns its reasoning
 * only when asked, through this field. A model that does not know the field refuses it and the
 * ladder drops it for that endpoint, so an ordinary model is asked without on the second try.
 */
const OPENAI_REASONING_EFFORT = "high";

const OPENAI_FEATURES: readonly OptionalFeature[] = [
    { id: "reasoning", markers: ["reasoning_effort", "reasoning"] },
    { id: "usage", markers: ["stream_options", "include_usage"] },
    { id: "parallel", markers: ["parallel_tool_calls"] },
];

/**
 * A tool's answer as Chat Completions carries it.
 *
 * A tool message holds text only. An image a tool returned - a page screenshot - is sent as a user
 * message after it, which is how a model comes to see it; the text stays in the tool message so the
 * result is still read as the answer to that call.
 */
function openaiToolMessages(results: readonly SidechatToolResult[]): OpenAI.ChatCompletionMessageParam[] {
    const out: OpenAI.ChatCompletionMessageParam[] = [];
    for (const result of results) {
        const text = result.content.filter((piece): piece is { type: "text"; text: string } => piece.type === "text").map(piece => piece.text).join("");
        out.push({ role: "tool", tool_call_id: result.callId, content: text });
        const images = result.content.filter((piece): piece is { type: "image"; mimeType: string; data: string } => piece.type === "image");
        if (images.length > 0) {
            out.push({
                role: "user",
                content: images.map(piece => ({ type: "image_url" as const, image_url: { url: `data:${piece.mimeType};base64,${piece.data}` } })),
            });
        }
    }
    return out;
}

function openaiMessages(system: string, messages: readonly SidechatMessage[]): OpenAI.ChatCompletionMessageParam[] {
    const out: OpenAI.ChatCompletionMessageParam[] = [{ role: "system", content: system }];
    for (const message of messages) {
        if (message.role === "user") {
            out.push({ role: "user", content: message.text });
        } else if (message.role === "assistant") {
            if (message.protocol === "openai" && message.raw) {
                out.push(message.raw as OpenAI.ChatCompletionAssistantMessageParam);
                continue;
            }
            const text = message.parts.filter((part): part is { type: "text"; text: string } => part.type === "text").map(part => part.text).join("");
            const calls = message.parts.filter((part): part is { type: "tool_call"; id: string; name: string; args: Record<string, unknown> } => part.type === "tool_call");
            if (text === "" && calls.length === 0) {
                continue;
            }
            out.push({
                role: "assistant",
                content: text === "" ? null : text,
                ...(calls.length > 0
                    ? { tool_calls: calls.map(call => ({ id: call.id, type: "function" as const, function: { name: call.name, arguments: JSON.stringify(call.args) } })) }
                    : {}),
            });
        } else {
            out.push(...openaiToolMessages(message.results));
        }
    }
    return out;
}

function createOpenaiProvider(baseUrl: string, model: string, relay: typeof fetch): SidechatProvider {
    const client = new OpenAI({
        apiKey: "placeholder",
        baseURL: baseUrl,
        fetch: relay,
        maxRetries: 0,
        dangerouslyAllowBrowser: true,
    });
    const scope = `openai ${baseUrl} ${model}`;

    return {
        async stream(request, onEvent, signal): Promise<SidechatTurn> {
            let emitted = false;
            const report = (event: SidechatEvent) => {
                emitted = true;
                onEvent(event);
            };
            const send = async (counts: ReadonlyMap<string, number>): Promise<SidechatTurn> => {
                const tools: OpenAI.ChatCompletionTool[] = usableTools(request.tools).map(tool => ({
                    type: "function",
                    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
                }));
                const stream = await client.chat.completions.create({
                    model,
                    messages: openaiMessages(request.system, request.messages),
                    ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
                    ...(!counts.has("parallel") && tools.length > 0 ? { parallel_tool_calls: true } : {}),
                    ...(!counts.has("reasoning") ? { reasoning_effort: OPENAI_REASONING_EFFORT } : {}),
                    ...(!counts.has("usage") ? { stream_options: { include_usage: true } } : {}),
                    stream: true,
                }, { signal });

                let text = "";
                let thinking = "";
                // Which non-standard field the provider used for reasoning, so a replay can carry it back the same way.
                let reasoningKey: "reasoning_content" | "reasoning" | null = null;
                let refusal = "";
                let finish: string | null = null;
                let usage: SidechatUsage = { input: 0, output: 0, cached: 0 };
                const calls = new Map<number, { id: string; name: string; json: string }>();
                for await (const chunk of stream) {
                    const choice = chunk.choices[0];
                    if (choice?.delta?.content) {
                        text += choice.delta.content;
                        report({ type: "text", text: choice.delta.content });
                    }
                    const delta = choice?.delta as { reasoning_content?: string | null; reasoning?: string | null; refusal?: string | null } | undefined;
                    const reasoningContent = typeof delta?.reasoning_content === "string" ? delta.reasoning_content : "";
                    const reasoningText = typeof delta?.reasoning === "string" ? delta.reasoning : "";
                    if (reasoningContent !== "" || reasoningText !== "") {
                        const piece = reasoningContent !== "" ? reasoningContent : reasoningText;
                        reasoningKey ??= reasoningContent !== "" ? "reasoning_content" : "reasoning";
                        thinking += piece;
                        report({ type: "thinking", text: piece });
                    }
                    const deltaRefusal = delta?.refusal;
                    if (deltaRefusal) {
                        refusal += deltaRefusal;
                    }
                    for (const delta of choice?.delta?.tool_calls ?? []) {
                        const call = calls.get(delta.index) ?? { id: "", name: "", json: "" };
                        if (delta.id) {
                            call.id = delta.id;
                        }
                        if (delta.function?.name) {
                            call.name += delta.function.name;
                        }
                        if (delta.function?.arguments) {
                            call.json += delta.function.arguments;
                        }
                        calls.set(delta.index, call);
                    }
                    if (choice?.finish_reason) {
                        finish = choice.finish_reason;
                    }
                    if (chunk.usage) {
                        usage = {
                            input: chunk.usage.prompt_tokens,
                            output: chunk.usage.completion_tokens,
                            cached: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
                        };
                    }
                }

                const parts: SidechatPart[] = [];
                if (text !== "") {
                    parts.push({ type: "text", text });
                }
                const rawCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
                for (const call of rawCalls) {
                    const args = parseToolArgs(call.json, call.name);
                    parts.push({ type: "tool_call", id: call.id, name: call.name, args });
                    report({ type: "tool_call", id: call.id, name: call.name, args });
                }
                report({ type: "usage", usage });
                const raw: OpenAI.ChatCompletionAssistantMessageParam = {
                    role: "assistant",
                    content: text === "" ? null : text,
                    ...(rawCalls.length > 0
                        ? { tool_calls: rawCalls.map(call => ({ id: call.id, type: "function" as const, function: { name: call.name, arguments: call.json } })) }
                        : {}),
                    ...(refusal !== "" ? { refusal } : {}),
                    // DeepSeek's thinking mode asks for the reasoning of a tool-calling turn back in
                    // the same chain; a provider that does not read it ignores the field.
                    ...(thinking !== "" && reasoningKey ? { [reasoningKey]: thinking } : {}),
                } as OpenAI.ChatCompletionAssistantMessageParam;
                const stop: SidechatStop = finish === "tool_calls"
                    ? "tool_use"
                    : finish === "length"
                        ? "max_tokens"
                        : finish === "content_filter" || refusal !== ""
                            ? "refusal"
                            : "end_turn";
                return { parts, raw, stop, usage };
            };
            try {
                return await withOptionalFeatures(scope, OPENAI_FEATURES, () => emitted, send);
            } catch (error) {
                throw classifyProviderError(error);
            }
        },
    };
}

/** The provider for one protocol, sending every request through `relay`. */
export function createProvider(protocol: SidechatProtocol, baseUrl: string, model: string, relay: typeof fetch): SidechatProvider {
    return protocol === "anthropic"
        ? createAnthropicProvider(baseUrl, model, relay)
        : createOpenaiProvider(baseUrl, model, relay);
}
