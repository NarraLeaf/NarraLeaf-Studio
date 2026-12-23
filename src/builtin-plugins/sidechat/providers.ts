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
import type { PluginAgentToolSummary, PluginNetworkFrame, PluginNetworkRequest, PluginReference } from "narraleaf-studio/plugin";
import { isLoopbackAddress } from "@shared/utils/ownLoopbackGuard";

// ── The neutral conversation ──────────────────────────────────────────────────────────────────

export type SidechatProtocol = "anthropic" | "openai";

/** The reasoning levels both protocols can be asked for, from least to most. */
export const SIDECHAT_REASONING_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type SidechatReasoningLevel = typeof SIDECHAT_REASONING_LEVELS[number];

export const DEFAULT_CONTEXT_LENGTH = 128_000;
export const DEFAULT_MAX_OUTPUT_TOKENS = 8_192;
export const DEFAULT_REASONING_LEVEL: SidechatReasoningLevel = "medium";

/** One configured model under a provider. */
export type SidechatModelConfig = {
    /** The model name sent to the provider. */
    id: string;
    /** What the selector shows; falls back to `id` when empty. */
    name: string;
    /** Reasoning levels the model supports. Empty means extended thinking is off. */
    reasoningLevels: SidechatReasoningLevel[];
    /** Currently selected reasoning level, always one of `reasoningLevels` when that list is not empty. */
    reasoningLevel: SidechatReasoningLevel;
    supportsImage: boolean;
    contextLength: number;
    maxOutputTokens: number;
};

/** The per-request options a configured model gives the provider adapter. */
export type SidechatModelOptions = Partial<Pick<
    SidechatModelConfig,
    "reasoningLevels" | "reasoningLevel" | "supportsImage" | "contextLength" | "maxOutputTokens"
>>;

/** One model returned by a provider's models endpoint, with metadata when the provider sends it. */
export type SidechatModelListing = {
    id: string;
    displayName?: string;
    contextLength?: number;
    maxOutputTokens?: number;
    supportsThinking?: boolean;
    supportsImage?: boolean;
};

export function isSidechatReasoningLevel(value: unknown): value is SidechatReasoningLevel {
    return typeof value === "string" && (SIDECHAT_REASONING_LEVELS as readonly string[]).includes(value);
}

function positiveInteger(value: unknown, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) && value > 0
        ? Math.min(100_000_000, Math.max(1, Math.round(value)))
        : fallback;
}

/** Build a model config with the defaults a newly fetched or added model starts with. */
export function createModelConfig(
    id: string,
    name?: string,
    overrides: Partial<Omit<SidechatModelConfig, "id" | "name">> = {},
): SidechatModelConfig {
    const cleanId = id.trim();
    const cleanName = (name ?? cleanId).trim() || cleanId;
    const reasoningLevels = Array.isArray(overrides.reasoningLevels)
        ? SIDECHAT_REASONING_LEVELS.filter(level => overrides.reasoningLevels?.includes(level))
        : [];
    const requestedLevel = isSidechatReasoningLevel(overrides.reasoningLevel)
        ? overrides.reasoningLevel
        : undefined;
    const reasoningLevel = requestedLevel !== undefined && reasoningLevels.includes(requestedLevel)
        ? requestedLevel
        : reasoningLevels.includes(DEFAULT_REASONING_LEVEL)
            ? DEFAULT_REASONING_LEVEL
            : reasoningLevels[0] ?? DEFAULT_REASONING_LEVEL;
    return {
        id: cleanId,
        name: cleanName,
        reasoningLevels,
        reasoningLevel,
        supportsImage: overrides.supportsImage === true,
        contextLength: positiveInteger(overrides.contextLength, DEFAULT_CONTEXT_LENGTH),
        maxOutputTokens: positiveInteger(overrides.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS),
    };
}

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

/**
 * One thing the author attached to a message: a raster image or a text file.
 *
 * The value is kept with the conversation on this machine. `content` is base64 for an image and
 * UTF-8 text for a file; it is empty when older history kept only the attachment's name and size.
 */
export type SidechatUserAttachment = {
    kind: "image" | "file";
    name: string;
    mimeType: string;
    content: string;
    /** The original file size in bytes, for the tile in the panel. */
    size: number;
    /** A long text file was cut at the attachment limit. */
    truncated?: boolean;
    /** Saved history kept only this attachment's metadata, not its content. */
    omitted?: boolean;
};

/**
 * A location quoted into the conversation. Only the locator and, for a story row, its current
 * words are kept; the model reads the live document through its tools when it needs more.
 */
export type SidechatUserReference = PluginReference;

export type SidechatMessage =
    | { role: "user"; text: string; attachments?: SidechatUserAttachment[]; references?: SidechatUserReference[] }
    | {
        role: "assistant";
        /** Which provider produced the turn; its raw content is only replayed to the same one. */
        protocol: SidechatProtocol;
        parts: SidechatPart[];
        raw?: unknown;
    }
    | { role: "tool"; results: SidechatToolResult[] };

export type SidechatUsage = { input: number; output: number; cached: number };

/** Cached input tokens as a percentage of all input tokens for one model request. */
export function cacheHitPercent(usage: Pick<SidechatUsage, "input" | "cached">): number {
    if (usage.input <= 0) {
        return 0;
    }
    return Math.max(0, Math.min(100, Math.round((usage.cached / usage.input) * 100)));
}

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
    /**
     * The provider refused the thinking of the earlier turns, and answered without it. Leave it out
     * of the conversation from here on: see {@link withoutThinking}.
     */
    thinkingRefused?: true;
};

export type SidechatRequest = {
    system: string;
    messages: SidechatMessage[];
    tools: readonly PluginAgentToolSummary[];
};

export type SidechatProvider = {
    stream(request: SidechatRequest, onEvent: (event: SidechatEvent) => void, signal: AbortSignal): Promise<SidechatTurn>;
};

const THINKING_BLOCKS: ReadonlySet<unknown> = new Set(["thinking", "redacted_thinking"]);

/**
 * The conversation without the model's earlier thinking, which is optional to send back.
 *
 * Current Claude models sign each piece of it together with the system prompt, the tools and every
 * message before it, and refuse it once any of those is different: a conversation that was
 * condensed or read back from disk, a plugin's tool that came or went. Its other blocks stay.
 */
export function withoutThinking(messages: readonly SidechatMessage[]): SidechatMessage[] {
    return messages.map(message => {
        if (message.role !== "assistant" || message.protocol !== "anthropic" || !Array.isArray(message.raw)) {
            return message;
        }
        const raw = (message.raw as unknown[]).filter(block => !THINKING_BLOCKS.has(asRecord(block)?.type));
        return raw.length === message.raw.length ? message : { ...message, raw };
    });
}

/** The answer of a provider that will not take back the thinking it was sent. */
function refusesEarlierThinking(error: unknown): boolean {
    const text = messageOf(error).toLowerCase();
    return text.includes("thinking")
        && (text.includes("bound to a different conversation") || text.includes("signature") || text.includes("cannot be modified"));
}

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
    /** Conversations kept on this machine that will not read back. They are kept as they are. */
    | "unreadable"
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
    if (error instanceof SidechatError) {
        return error;
    }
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

/** The header a protocol authenticates with; main replaces it with the sealed value. */
export function relayAuthFor(protocol: SidechatProtocol, secret: string | null | undefined): RelayAuth | null {
    if (typeof secret !== "string" || secret.trim() === "") {
        return null;
    }
    return protocol === "anthropic"
        ? { secret, header: "x-api-key" }
        : { secret, header: "authorization", prefix: "Bearer " };
}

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
export function createRelay(
    network: NetworkBridge,
    auth: RelayAuth | null,
    customHeaders?: Readonly<Record<string, string>>,
): typeof fetch {
    let counter = 0;
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const requestId = `sidechat-${Date.now().toString(36)}-${(++counter).toString(36)}`;
        const url = addressOf(input);
        const method = methodOf(input, init);
        const headers = headersOf(input, init);
        for (const [name, value] of Object.entries(customHeaders ?? {})) {
            const normalized = name.trim().toLowerCase();
            if (normalized !== "") {
                headers[normalized] = value;
            }
        }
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
type OptionalFeature = {
    id: string;
    markers: readonly string[];
    /** How many times the field is changed or dropped before the refusal is the author's to read. Once, unless said. */
    steps?: number;
};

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

/** Where a ladder stands after so many refusals. */
function stepOf<T>(ladder: readonly T[], refusals: number | undefined): T {
    return ladder[Math.min(refusals ?? 0, ladder.length - 1)];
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
            const feature = features.find(candidate => (counts.get(candidate.id) ?? 0) < (candidate.steps ?? 1) && mentions(error, candidate.markers));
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

// ── Model listing ────────────────────────────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function extractModelRows(value: unknown): unknown[] {
    if (Array.isArray(value)) {
        return value;
    }
    const record = asRecord(value);
    if (!record) {
        return [];
    }
    if (Array.isArray(record.data)) {
        return record.data;
    }
    if (Array.isArray(record.models)) {
        return record.models;
    }
    const nested = asRecord(record.data);
    if (nested) {
        if (Array.isArray(nested.models)) {
            return nested.models;
        }
        if (Array.isArray(nested.data)) {
            return nested.data;
        }
    }
    return [];
}

function firstPositiveNumber(...values: unknown[]): number | undefined {
    for (const value of values) {
        const number = typeof value === "number"
            ? value
            : typeof value === "string" && /^\d+$/.test(value.trim())
                ? Number(value.trim())
                : NaN;
        if (Number.isFinite(number) && number > 0) {
            return Math.min(100_000_000, Math.round(number));
        }
    }
    return undefined;
}

function firstBoolean(...values: unknown[]): boolean | undefined {
    for (const value of values) {
        if (typeof value === "boolean") {
            return value;
        }
    }
    return undefined;
}

function parseModelRecord(raw: unknown): SidechatModelListing | null {
    const record = asRecord(raw);
    if (!record) {
        return null;
    }
    const idCandidate = typeof record.id === "string"
        ? record.id
        : typeof record.model === "string"
            ? record.model
            : typeof record.name === "string"
                ? record.name
                : "";
    const id = idCandidate.trim();
    if (id === "") {
        return null;
    }
    const named = typeof record.display_name === "string"
        ? record.display_name
        : typeof record.displayName === "string"
            ? record.displayName
            : typeof record.name === "string" && record.name.trim() !== id
                ? record.name
                : undefined;
    const displayName = named?.trim();
    const capabilities = asRecord(record.capabilities);
    const limits = asRecord(record.limits);
    const topProvider = asRecord(record.top_provider);
    const architecture = asRecord(record.architecture);
    const contextLength = firstPositiveNumber(
        record.max_input_tokens,
        record.context_length,
        record.contextLength,
        record.context_window,
        record.max_context_length,
        record.max_context_tokens,
        record.input_token_limit,
        capabilities?.context_length,
        capabilities?.context_window,
        limits?.context,
        limits?.context_length,
        topProvider?.context_length,
    );
    const maxOutputTokens = firstPositiveNumber(
        // Anthropic's own list gives both limits, in these two names; elsewhere `max_tokens` can be anything.
        record.max_input_tokens !== undefined ? record.max_tokens : undefined,
        record.max_output_tokens,
        record.maxOutputTokens,
        record.max_completion_tokens,
        record.output_token_limit,
        capabilities?.max_output_tokens,
        limits?.output,
        limits?.max_output_tokens,
        topProvider?.max_completion_tokens,
    );
    const parameterLists = [
        record.supported_parameters,
        record.parameters,
        capabilities?.supported_parameters,
        capabilities?.parameters,
    ].filter(Array.isArray) as unknown[][];
    const hasParameter = (names: readonly string[]) => parameterLists.some(list => list.some(
        item => typeof item === "string" && names.includes(item.toLowerCase()),
    ));
    const modalities = [
        ...(Array.isArray(record.input_modalities) ? record.input_modalities : []),
        ...(Array.isArray(record.modalities) ? record.modalities : []),
        ...(Array.isArray(architecture?.input_modalities) ? architecture.input_modalities : []),
        typeof record.modality === "string" ? record.modality : undefined,
        typeof architecture?.modality === "string" ? architecture.modality : undefined,
    ].filter((item): item is string => typeof item === "string");
    const supportsThinking = firstBoolean(
        record.supports_thinking,
        record.supports_reasoning,
        record.reasoning,
        record.thinking,
        asRecord(capabilities?.thinking)?.supported,
        capabilities?.thinking,
        capabilities?.reasoning,
        capabilities?.supports_thinking,
        capabilities?.supports_reasoning,
    ) ?? (hasParameter(["reasoning", "reasoning_effort", "thinking", "include_reasoning"]) ? true : undefined);
    const supportsImage = firstBoolean(
        record.supports_vision,
        record.supports_image,
        record.supports_image_input,
        record.vision,
        record.image_input,
        capabilities?.vision,
        asRecord(capabilities?.image_input)?.supported,
        capabilities?.image_input,
        capabilities?.image,
    ) ?? (modalities.length > 0 ? modalities.some(item => /image|vision/i.test(item)) : undefined);
    return {
        id,
        ...(displayName && displayName !== id ? { displayName } : {}),
        ...(contextLength !== undefined ? { contextLength } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(supportsThinking !== undefined ? { supportsThinking } : {}),
        ...(supportsImage !== undefined ? { supportsImage } : {}),
    };
}

async function readModelJson(response: Response): Promise<unknown> {
    const text = await response.text();
    let parsed: unknown = null;
    let parsedOk = false;
    try {
        parsed = text.trim() === "" ? {} : JSON.parse(text);
        parsedOk = true;
    } catch {
        parsed = null;
    }
    if (!response.ok) {
        const record = asRecord(parsed);
        const errorRecord = asRecord(record?.error);
        const message = typeof errorRecord?.message === "string"
            ? errorRecord.message
            : typeof record?.message === "string"
                ? record.message
                : typeof record?.error === "string"
                    ? record.error
                    : `The provider answered with status ${response.status}.`;
        const error = new Error(message) as Error & { status?: number };
        error.status = response.status;
        throw error;
    }
    if (!parsedOk) {
        throw new SidechatError("generic", "The provider returned a model list that is not JSON.");
    }
    return parsed;
}

const MODEL_LIST_MAX = 5_000;
const ANTHROPIC_MODEL_PAGE_MAX = 20;

/**
 * Read the models a provider offers through the same relay and sealed credential every chat request
 * uses. Anthropic's list is paginated; an OpenAI-compatible one is the usual `{ data: [...] }` list.
 */
export async function listProviderModels(
    protocol: SidechatProtocol,
    baseUrl: string,
    relay: typeof fetch,
): Promise<SidechatModelListing[]> {
    try {
        const models = new Map<string, SidechatModelListing>();
        const remember = (value: unknown) => {
            const model = parseModelRecord(value);
            if (model && !models.has(model.id) && models.size < MODEL_LIST_MAX) {
                models.set(model.id, model);
            }
        };
        if (protocol === "anthropic") {
            let afterId: string | undefined;
            const seenCursors = new Set<string>();
            for (let page = 0; page < ANTHROPIC_MODEL_PAGE_MAX && models.size < MODEL_LIST_MAX; page += 1) {
                const url = new URL(`${baseUrl}/v1/models`);
                url.searchParams.set("limit", "1000");
                if (afterId) {
                    url.searchParams.set("after_id", afterId);
                }
                const response = await relay(url.toString(), {
                    method: "GET",
                    headers: { "anthropic-version": "2023-06-01", accept: "application/json" },
                });
                const json = await readModelJson(response);
                extractModelRows(json).forEach(remember);
                const record = asRecord(json);
                const lastId = typeof record?.last_id === "string" ? record.last_id : undefined;
                if (record?.has_more !== true || !lastId || seenCursors.has(lastId)) {
                    break;
                }
                seenCursors.add(lastId);
                afterId = lastId;
            }
        } else {
            const response = await relay(`${baseUrl}/models`, {
                method: "GET",
                headers: { accept: "application/json" },
            });
            extractModelRows(await readModelJson(response)).forEach(remember);
        }
        return [...models.values()];
    } catch (error) {
        throw classifyProviderError(error);
    }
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

type AnthropicEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** What each level is on a model that takes a number of tokens instead of an effort. */
const ANTHROPIC_THINKING_BUDGETS: Record<Exclude<SidechatReasoningLevel, "none">, number> = {
    minimal: 1024,
    low: 1024,
    medium: 2048,
    high: 4096,
    xhigh: 8192,
    max: 16_384,
};

const ANTHROPIC_EFFORTS: Record<Exclude<SidechatReasoningLevel, "none">, AnthropicEffort> = {
    minimal: "low",
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
    max: "max",
};

type AnthropicThinking = { thinking: Anthropic.ThinkingConfigParam; effort: readonly (AnthropicEffort | null)[] } | null;

/** The efforts tried for one level. The two highest came later than the rest, so a model may stop at high. */
function anthropicEffortLadder(level: Exclude<SidechatReasoningLevel, "none">): readonly (AnthropicEffort | null)[] {
    const effort = ANTHROPIC_EFFORTS[level];
    return effort === "xhigh" || effort === "max" ? [effort, "high", null] : [effort, null];
}

/**
 * How a level is asked for, in the order tried. Which of these a model takes depends on its age, and
 * the author types the model, so it is learned from the refusals:
 *
 * - a current model thinks as much as it finds useful and is steered by effort; it refuses a budget
 * - an older one takes only a budget
 * - a current one that cannot stop thinking refuses that too, and is asked for as little as it does
 *
 * The last step is always to say nothing about it.
 */
function anthropicThinkingLadder(level: SidechatReasoningLevel | null, maxTokens: number): readonly AnthropicThinking[] {
    const adaptive = { type: "adaptive", display: "summarized" } as const;
    if (level === null) {
        return [{ thinking: adaptive, effort: [null] }, { thinking: { type: "enabled", budget_tokens: ANTHROPIC_THINKING_BUDGETS.medium }, effort: [null] }, null];
    }
    if (level === "none") {
        return [{ thinking: { type: "disabled" }, effort: [null] }, { thinking: adaptive, effort: ["low", null] }, null];
    }
    // The answer is written inside the same ceiling as the thinking; under this there is no room for both.
    const budget = Math.min(ANTHROPIC_THINKING_BUDGETS[level], maxTokens - 1024);
    if (budget < 1024) {
        return [null];
    }
    const effort = anthropicEffortLadder(level);
    return [{ thinking: adaptive, effort }, { thinking: { type: "enabled", budget_tokens: budget }, effort }, null];
}

const ANTHROPIC_FEATURES: readonly OptionalFeature[] = [
    { id: "fallbacks", markers: ["fallbacks", "server-side-fallback", "anthropic-beta"] },
    { id: "cache", markers: ["cache_control"] },
    { id: "max_tokens", markers: ["max_tokens", "max output tokens"] },
    // Before effort: the refusal of a budget names effort as what to use instead.
    { id: "thinking", markers: ["thinking", "budget_tokens"], steps: 2 },
    { id: "effort", markers: ["output_config", "effort"], steps: 2 },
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

type AnthropicImageMimeType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

type SidechatUserMessage = Extract<SidechatMessage, { role: "user" }>;

function referenceLines(reference: SidechatUserReference): string[] {
    const lines = [`[Referenced ${reference.kind}: ${reference.name.trim() || reference.kind}]`];
    const add = (label: string, value: string | number | undefined) => {
        if (value === undefined || value === "") {
            return;
        }
        lines.push(`${label}: ${value}`);
    };
    add("path", reference.path);
    add("story", reference.storyName && reference.storyId
        ? `${reference.storyName} (${reference.storyId})`
        : reference.storyName ?? reference.storyId);
    add("scene", reference.sceneName && reference.sceneId
        ? `${reference.sceneName} (${reference.sceneId})`
        : reference.sceneName ?? reference.sceneId);
    add("line", reference.lineNumber);
    add("block", reference.blockId);
    add("surface", reference.surfaceId);
    add("component", reference.componentId);
    add("blueprint", reference.blueprintId);
    add("character", reference.characterId);
    add("asset", reference.assetId);
    add("assetType", reference.assetType);
    if (reference.text !== undefined && reference.text !== "") {
        lines.push(`text: ${reference.text}`);
    }
    lines.push(`[/Referenced ${reference.kind}]`);
    return lines;
}

/** The text a user message sends: what the author wrote, each text file, and each reference. */
function userMessageText(message: SidechatUserMessage): string {
    let text = message.text;
    for (const attachment of message.attachments ?? []) {
        const name = attachment.name.trim() || attachment.kind;
        if (attachment.kind !== "file") {
            if (attachment.omitted) {
                text += `${text === "" ? "" : "\n\n"}[Attached image: ${name} was left out to keep the conversation short.]`;
            }
            continue;
        }
        const heading = attachment.truncated
            ? `[Attached file: ${name} (truncated)]`
            : `[Attached file: ${name}]`;
        const body = attachment.omitted ? "[Content was omitted from saved history.]" : attachment.content;
        text += `${text === "" ? "" : "\n\n"}${heading}\n${body}\n[/Attached file]`;
    }
    for (const reference of message.references ?? []) {
        text += `${text === "" ? "" : "\n\n"}${referenceLines(reference).join("\n")}`;
    }
    return text;
}

function userMessageImages(message: SidechatUserMessage): { mimeType: string; data: string }[] {
    return (message.attachments ?? [])
        .filter(attachment => attachment.kind === "image" && !attachment.omitted && attachment.content !== "")
        .map(attachment => ({ mimeType: attachment.mimeType, data: attachment.content }));
}

function anthropicContent(content: SidechatToolContent[]): Anthropic.ToolResultBlockParam["content"] {
    return content.map(piece => piece.type === "text"
        ? { type: "text" as const, text: piece.text }
        : { type: "image" as const, source: { type: "base64" as const, media_type: piece.mimeType as AnthropicImageMimeType, data: piece.data } });
}

function anthropicMessages(messages: readonly SidechatMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = [];
    for (const message of messages) {
        if (message.role === "user") {
            const text = userMessageText(message);
            const images = userMessageImages(message);
            if (images.length === 0) {
                out.push({ role: "user", content: text || "(attachment content unavailable)" });
                continue;
            }
            const content: Anthropic.ContentBlockParam[] = [];
            if (text !== "") {
                content.push({ type: "text", text });
            }
            for (const image of images) {
                content.push({
                    type: "image",
                    source: {
                        type: "base64",
                        media_type: image.mimeType as AnthropicImageMimeType,
                        data: image.data,
                    },
                });
            }
            out.push({ role: "user", content });
        } else if (message.role === "assistant") {
            if (message.protocol === "anthropic" && Array.isArray(message.raw)) {
                // A turn with nothing in it - a refusal, or one that only thought - cannot be sent.
                if (message.raw.length > 0) {
                    out.push({ role: "assistant", content: message.raw as Anthropic.ContentBlockParam[] });
                }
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

function createAnthropicProvider(
    baseUrl: string,
    model: string,
    relay: typeof fetch,
    options?: SidechatModelOptions,
): SidechatProvider {
    const client = new Anthropic({
        apiKey: "placeholder",
        baseURL: baseUrl,
        fetch: relay,
        maxRetries: 0,
        dangerouslyAllowBrowser: true,
    });
    const configured = options !== undefined;
    const configuredMaxOutput = positiveInteger(options?.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS);
    const maxTokensLadder = configured
        ? [...new Set([configuredMaxOutput, ...[8192, 4096, 1024].filter(value => value < configuredMaxOutput)])]
        : ANTHROPIC_MAX_TOKENS;
    const reasoningLevels = options?.reasoningLevels ?? [];
    const supportsThinking = configured ? reasoningLevels.length > 0 : true;
    const optionLevel = options?.reasoningLevel;
    const reasoningLevel = configured && supportsThinking
        ? isSidechatReasoningLevel(optionLevel) && reasoningLevels.includes(optionLevel)
            ? optionLevel
            : reasoningLevels.includes(DEFAULT_REASONING_LEVEL)
                ? DEFAULT_REASONING_LEVEL
                : reasoningLevels[0] ?? null
        : null;
    // What was refused at one level says nothing about another.
    const scope = `anthropic ${baseUrl} ${model} ${reasoningLevel ?? ""}`;

    return {
        async stream(request, onEvent, signal): Promise<SidechatTurn> {
            let emitted = false;
            const report = (event: SidechatEvent) => {
                emitted = true;
                onEvent(event);
            };
            let messages = request.messages;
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
                const maxTokens = maxTokensLadder[Math.min(counts.get("max_tokens") ?? 0, maxTokensLadder.length - 1)];
                const asked = supportsThinking
                    ? stepOf(anthropicThinkingLadder(reasoningLevel, maxTokens), counts.get("thinking"))
                    : null;
                const effort = asked ? stepOf(asked.effort, counts.get("effort")) : null;
                const params: Anthropic.MessageCreateParamsStreaming = {
                    model,
                    max_tokens: maxTokens,
                    system: [{ type: "text", text: request.system, ...cache }],
                    messages: anthropicMessages(messages),
                    ...(tools.length > 0 ? { tools } : {}),
                    ...(asked ? { thinking: asked.thinking } : {}),
                    ...(effort ? { output_config: { effort } } : {}),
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
                const cached = message.usage.cache_read_input_tokens ?? 0;
                const cacheCreation = message.usage.cache_creation_input_tokens ?? 0;
                const usage: SidechatUsage = {
                    // Anthropic reports cache reads and cache writes beside input_tokens. Count
                    // them in input so the context meter measures the whole prompt, as OpenAI's
                    // prompt_tokens already does.
                    input: message.usage.input_tokens + cached + cacheCreation,
                    output: message.usage.output_tokens,
                    cached,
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
                return { parts, raw: message.content, stop, usage, ...(messages !== request.messages ? { thinkingRefused: true as const } : {}) };
            };
            const sendWithoutRefusedThinking = async (counts: ReadonlyMap<string, number>): Promise<SidechatTurn> => {
                try {
                    return await send(counts);
                } catch (error) {
                    if (emitted || messages !== request.messages || !refusesEarlierThinking(error)) {
                        throw error;
                    }
                    messages = withoutThinking(request.messages);
                    return send(counts);
                }
            };
            try {
                return await withOptionalFeatures(scope, ANTHROPIC_FEATURES, () => emitted, sendWithoutRefusedThinking);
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

/**
 * The efforts tried for one level, ending with none being named. The levels at either end are known
 * to some models only, so the nearest one every reasoning model has comes before giving up: a model
 * left to its own default would otherwise think more than an author who chose the least asked for.
 */
const OPENAI_EFFORT_LADDERS: Record<SidechatReasoningLevel, readonly (SidechatReasoningLevel | null)[]> = {
    none: ["none", "low", null],
    minimal: ["minimal", "low", null],
    low: ["low", null],
    medium: ["medium", null],
    high: ["high", null],
    xhigh: ["xhigh", "high", null],
    max: ["max", "xhigh", "high", null],
};

const OPENAI_FEATURES: readonly OptionalFeature[] = [
    { id: "reasoning", markers: ["reasoning_effort", "reasoning"] },
    { id: "max_output", markers: ["max_completion_tokens", "max_tokens", "max output tokens"] },
    { id: "usage", markers: ["stream_options", "include_usage"] },
    { id: "parallel", markers: ["parallel_tool_calls"] },
];

/**
 * A tool's answer as Chat Completions carries it.
 *
 * A tool message holds text only. An image a tool returned - a page screenshot - is sent as a user
 * message, which is how a model comes to see it; the text stays in the tool message so the result is
 * still read as the answer to that call. That message comes after the answers to every call of the
 * step: one between them is refused, as the calls after it then have no answer.
 */
function openaiToolMessages(results: readonly SidechatToolResult[]): OpenAI.ChatCompletionMessageParam[] {
    const out: OpenAI.ChatCompletionMessageParam[] = [];
    const pictures: OpenAI.ChatCompletionMessageParam[] = [];
    for (const result of results) {
        const text = result.content.filter((piece): piece is { type: "text"; text: string } => piece.type === "text").map(piece => piece.text).join("");
        out.push({ role: "tool", tool_call_id: result.callId, content: text });
        const images = result.content.filter((piece): piece is { type: "image"; mimeType: string; data: string } => piece.type === "image");
        if (images.length > 0) {
            pictures.push({
                role: "user",
                content: images.map(piece => ({ type: "image_url" as const, image_url: { url: `data:${piece.mimeType};base64,${piece.data}` } })),
            });
        }
    }
    return [...out, ...pictures];
}

function openaiMessages(system: string, messages: readonly SidechatMessage[]): OpenAI.ChatCompletionMessageParam[] {
    const out: OpenAI.ChatCompletionMessageParam[] = [{ role: "system", content: system }];
    for (const message of messages) {
        if (message.role === "user") {
            const text = userMessageText(message);
            const images = userMessageImages(message);
            if (images.length === 0) {
                out.push({ role: "user", content: text || "(attachment content unavailable)" });
                continue;
            }
            const content: OpenAI.ChatCompletionContentPart[] = [];
            if (text !== "") {
                content.push({ type: "text", text });
            }
            for (const image of images) {
                content.push({
                    type: "image_url",
                    image_url: { url: `data:${image.mimeType};base64,${image.data}` },
                });
            }
            out.push({ role: "user", content });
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

function createOpenaiProvider(
    baseUrl: string,
    model: string,
    relay: typeof fetch,
    options?: SidechatModelOptions,
): SidechatProvider {
    const client = new OpenAI({
        apiKey: "placeholder",
        baseURL: baseUrl,
        fetch: relay,
        maxRetries: 0,
        dangerouslyAllowBrowser: true,
    });
    const configured = options !== undefined;
    const configuredMaxOutput = configured
        ? positiveInteger(options?.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS)
        : null;
    const optionLevel = options?.reasoningLevel;
    const reasoningLevels = options?.reasoningLevels ?? [];
    const reasoning = configured
        ? reasoningLevels.length > 0
            ? isSidechatReasoningLevel(optionLevel) && reasoningLevels.includes(optionLevel)
                ? optionLevel
                : reasoningLevels.includes(DEFAULT_REASONING_LEVEL)
                    ? DEFAULT_REASONING_LEVEL
                    : reasoningLevels[0] ?? null
            : null
        : OPENAI_REASONING_EFFORT;
    const effortLadder = reasoning ? OPENAI_EFFORT_LADDERS[reasoning] : [null];
    const features = OPENAI_FEATURES.map(feature => feature.id === "reasoning" ? { ...feature, steps: effortLadder.length - 1 } : feature);
    // What was refused at one level says nothing about another.
    const scope = `openai ${baseUrl} ${model} ${reasoning ?? ""}`;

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
                const maxOutput = configuredMaxOutput !== null && !counts.has("max_output")
                    ? { max_completion_tokens: configuredMaxOutput }
                    : configuredMaxOutput !== null && counts.get("max_output") === 1
                        ? { max_tokens: configuredMaxOutput }
                        : {};
                const reasoningEffort = stepOf(effortLadder, counts.get("reasoning"));
                const stream = await client.chat.completions.create({
                    model,
                    messages: openaiMessages(request.system, request.messages),
                    ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
                    ...(!counts.has("parallel") && tools.length > 0 ? { parallel_tool_calls: true } : {}),
                    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
                    ...maxOutput,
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
                return await withOptionalFeatures(scope, features, () => emitted, send);
            } catch (error) {
                throw classifyProviderError(error);
            }
        },
    };
}

/** The provider for one protocol, sending every request through `relay`. */
export function createProvider(
    protocol: SidechatProtocol,
    baseUrl: string,
    model: string,
    relay: typeof fetch,
    options?: SidechatModelOptions,
): SidechatProvider {
    return protocol === "anthropic"
        ? createAnthropicProvider(baseUrl, model, relay, options)
        : createOpenaiProvider(baseUrl, model, relay, options);
}
