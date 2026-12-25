import { describe, expect, it } from "vitest";
import type { PluginNetworkFrame, PluginNetworkRequest } from "narraleaf-studio/plugin";
import {
    HostRequestError,
    SidechatError,
    SIDECHAT_REASONING_LEVELS,
    cacheHitPercent,
    classifyProviderError,
    createModelConfig,
    createProvider,
    createRelay,
    isPlainHttpOffMachineAddress,
    listProviderModels,
    normalizeBaseUrl,
    relayAuthFor,
    resetLearnedFeatures,
    type NetworkBridge,
    type SidechatEvent,
    type SidechatMessage,
    type SidechatUserAttachment,
    type SidechatUserReference,
} from "./providers";

/**
 * The half of the provider layer that does not need a model: the address an author types, the
 * `fetch` that sends every request through main, and how a failure is read.
 */

type Recorded = { request?: PluginNetworkRequest; cancelled: string[]; frames: ((frame: PluginNetworkFrame) => void)[] };

function makeNetwork(
    answer: (request: PluginNetworkRequest) => Promise<{ success: boolean; data?: { requestId: string; status: number; headers: Record<string, string> }; error?: string }>,
): { network: NetworkBridge; recorded: Recorded } {
    const recorded: Recorded = { cancelled: [], frames: [] };
    const network: NetworkBridge = {
        request: async request => {
            recorded.request = request;
            return answer(request);
        },
        cancel: async requestId => {
            recorded.cancelled.push(requestId);
        },
        onFrame: handler => {
            recorded.frames.push(handler);
            return { cancel: () => undefined };
        },
    };
    return { network, recorded };
}

const ok = async (request: PluginNetworkRequest) => ({
    success: true as const,
    data: { requestId: request.requestId, status: 200, headers: { "content-type": "text/event-stream" } },
});

describe("the address an author types", () => {
    it("is accepted with or without the path and version the SDK adds itself", () => {
        expect(normalizeBaseUrl("anthropic", "https://api.anthropic.com")).toBe("https://api.anthropic.com");
        expect(normalizeBaseUrl("anthropic", "https://api.anthropic.com/")).toBe("https://api.anthropic.com");
        expect(normalizeBaseUrl("anthropic", "https://api.anthropic.com/v1")).toBe("https://api.anthropic.com");
        expect(normalizeBaseUrl("anthropic", "https://api.anthropic.com/v1/messages")).toBe("https://api.anthropic.com");
        expect(normalizeBaseUrl("anthropic", "https://proxy.example/anthropic/v1/")).toBe("https://proxy.example/anthropic");
        expect(normalizeBaseUrl("openai", "https://api.openai.com/v1")).toBe("https://api.openai.com/v1");
        expect(normalizeBaseUrl("openai", "https://api.openai.com/v1/chat/completions")).toBe("https://api.openai.com/v1");
        expect(normalizeBaseUrl("openai", "http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    });

    it("keeps a version segment the OpenAI path needs", () => {
        expect(normalizeBaseUrl("openai", "https://api.openai.com")).toBe("https://api.openai.com");
    });

    it("drops a query and a fragment, which mean nothing to an API address", () => {
        expect(normalizeBaseUrl("anthropic", "https://api.anthropic.com/v1?x=1#top")).toBe("https://api.anthropic.com");
    });

    it("is refused when it is not a web address", () => {
        for (const typed of ["", "api.anthropic.com", "ftp://example.com", "javascript:alert(1)"]) {
            expect(() => normalizeBaseUrl("anthropic", typed)).toThrow(SidechatError);
        }
    });

    it("is refused when it carries a user name or password", () => {
        expect(() => normalizeBaseUrl("openai", "https://user:secret@api.example.com/v1")).toThrow(/user name or password/);
    });
});

describe("whether an address is plain http off this machine", () => {
    it("is true for plain http to another machine", () => {
        expect(isPlainHttpOffMachineAddress("http://192.168.1.100:3425/v1")).toBe(true);
        expect(isPlainHttpOffMachineAddress("http://model.example/v1")).toBe(true);
        expect(isPlainHttpOffMachineAddress("http://8.8.8.8")).toBe(true);
    });

    it("is false for https", () => {
        expect(isPlainHttpOffMachineAddress("https://model.example/v1")).toBe(false);
        expect(isPlainHttpOffMachineAddress("https://192.168.1.100:3425/v1")).toBe(false);
    });

    it("is false for plain http to this machine", () => {
        for (const typed of [
            "http://localhost:11434/v1",
            "http://LOCALHOST:11434/v1",
            "http://localhost.:11434/v1",
            "http://api.localhost:11434/v1",
            "http://127.0.0.1:11434/v1",
            "http://127.5.6.7:11434/v1",
            "http://[::1]:11434/v1",
            "http://2130706433:11434/v1",
        ]) {
            expect(isPlainHttpOffMachineAddress(typed), typed).toBe(false);
        }
    });

    it("is false when the address is not a web address", () => {
        expect(isPlainHttpOffMachineAddress("")).toBe(false);
        expect(isPlainHttpOffMachineAddress("not a url")).toBe(false);
    });
});

describe("the fetch the SDKs are given", () => {
    it("sends the request through main and answers the status and headers as they came", async () => {
        const { network, recorded } = makeNetwork(async request => ({
            success: true,
            data: { requestId: request.requestId, status: 302, headers: { Location: "https://elsewhere.example/v1", "X-Hop": "1" } },
        }));
        const response = await createRelay(network, null)("https://model.example/v1/messages", { method: "POST", body: "{}" });
        expect(response.status).toBe(302);
        expect(response.headers.get("location")).toBe("https://elsewhere.example/v1");
        expect(response.headers.get("x-hop")).toBe("1");
        expect(recorded.request).toMatchObject({ url: "https://model.example/v1/messages", method: "POST", body: "{}" });
    });

    it("passes the headers the SDK set, and asks main to add the sealed credential", async () => {
        const { network, recorded } = makeNetwork(ok);
        await createRelay(network, { secret: "anthropic", header: "x-api-key" })("https://model.example/v1/messages", {
            method: "POST",
            headers: { "content-type": "application/json", "anthropic-version": "2026-10-21" },
            body: "{}",
        });
        expect(recorded.request?.headers).toEqual({ "content-type": "application/json", "anthropic-version": "2026-10-21" });
        expect(recorded.request?.auth).toEqual({ secret: "anthropic", header: "x-api-key" });
    });

    it("hands main the headers the SDK set and names the sealed credential to send", async () => {
        const { network, recorded } = makeNetwork(ok);
        await createRelay(network, { secret: "anthropic", header: "x-api-key", prefix: "Bearer " })("https://model.example/v1", {
            method: "POST",
            headers: { authorization: "Bearer sk-sdk-own" },
            body: "{}",
        });
        // The SDK's own placeholder key travels with the request, and main drops every
        // authentication header before adding the sealed one. Stripping it here would be a second
        // rule in a place plugin code can reach; the host is where it is enforced.
        expect(recorded.request?.headers).toEqual({ authorization: "Bearer sk-sdk-own" });
        expect(recorded.request?.auth).toEqual({ secret: "anthropic", header: "x-api-key", prefix: "Bearer " });
    });

    it("refuses a method the host does not send", async () => {
        const { network } = makeNetwork(ok);
        await expect(createRelay(network, null)("https://model.example/v1", { method: "DELETE" })).rejects.toThrow(HostRequestError);
    });

    it("answers a refusal from the host as a failure, with the host's own sentence", async () => {
        const { network } = makeNetwork(async () => ({ success: false, error: "https://model.example is not allowed for this plugin." }));
        await expect(createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}" }))
            .rejects.toThrow("https://model.example is not allowed for this plugin.");
    });

    it("carries the body, in order, even when frames arrive before the answer", async () => {
        // Held on an object: a plain `let` assigned inside a callback is still read as null here.
        const gate: { release?: () => void } = {};
        const { network, recorded } = makeNetwork(request => new Promise(resolve => {
            gate.release = () => resolve({ success: true, data: { requestId: request.requestId, status: 200, headers: {} } });
        }));
        const pending = createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}" });
        await Promise.resolve();
        await Promise.resolve();
        const id = recorded.request?.requestId ?? "";
        const feed = recorded.frames[0];
        feed({ pluginId: "p", requestId: id, kind: "chunk", data: "data: one\n\n" });
        feed({ pluginId: "p", requestId: id, kind: "chunk", data: "data: two\n\n" });
        feed({ pluginId: "p", requestId: id, kind: "end" });
        gate.release?.();
        const response = await pending;
        expect(await response.text()).toBe("data: one\n\ndata: two\n\n");
    });

    it("ignores a frame meant for another request", async () => {
        const { network, recorded } = makeNetwork(ok);
        const response = await createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}" });
        const id = recorded.request?.requestId ?? "";
        const feed = recorded.frames[0];
        feed({ pluginId: "p", requestId: "someone-else", kind: "chunk", data: "wrong" });
        feed({ pluginId: "p", requestId: id, kind: "chunk", data: "right" });
        feed({ pluginId: "p", requestId: id, kind: "end" });
        expect(await response.text()).toBe("right");
    });

    it("ends the body with the failure when the host reports one mid-stream", async () => {
        const { network, recorded } = makeNetwork(ok);
        const response = await createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}" });
        const id = recorded.request?.requestId ?? "";
        recorded.frames[0]({ pluginId: "p", requestId: id, kind: "chunk", data: "data: one\n\n" });
        recorded.frames[0]({ pluginId: "p", requestId: id, kind: "error", message: "The response is larger than 64 MB and was not read in full." });
        await expect(response.text()).rejects.toThrow(/larger than 64 MB/);
    });

    it("stops the request when the caller aborts", async () => {
        const { network, recorded } = makeNetwork(ok);
        const controller = new AbortController();
        const response = await createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}", signal: controller.signal });
        controller.abort();
        expect(recorded.cancelled).toEqual([recorded.request?.requestId]);
        await expect(response.text()).rejects.toThrow();
    });

    it("refuses at once when the caller had already aborted", async () => {
        const { network } = makeNetwork(ok);
        const controller = new AbortController();
        controller.abort();
        await expect(createRelay(network, null)("https://model.example/v1", { method: "POST", body: "{}", signal: controller.signal }))
            .rejects.toThrow();
    });
});

describe("how a failure is read", () => {
    it("tells a refused credential, an unknown model, a rate limit and a network failure apart", () => {
        expect(classifyProviderError({ status: 401, message: "invalid x-api-key" }).kind).toBe("auth");
        expect(classifyProviderError({ status: 403, message: "forbidden" }).kind).toBe("auth");
        expect(classifyProviderError({ status: 404, message: "model not found" }).kind).toBe("not_found");
        expect(classifyProviderError({ status: 429, message: "slow down" }).kind).toBe("rate_limit");
        expect(classifyProviderError(new TypeError("fetch failed")).kind).toBe("network");
    });

    it("reads a refusal the host raised, whatever the SDK wrapped it in", () => {
        const host = new HostRequestError("https://model.example is not allowed for this plugin.");
        expect(classifyProviderError(host).kind).toBe("host");
        expect(classifyProviderError(new Error("Connection error.", { cause: host })).kind).toBe("host");
    });

    it("reads a model that does not accept tools, and a conversation too long for it", () => {
        expect(classifyProviderError({ status: 400, message: "This model does not support tools" }).kind).toBe("no_tools");
        expect(classifyProviderError({ status: 400, message: "unrecognized request argument supplied: tools" }).kind).toBe("no_tools");
        expect(classifyProviderError({ status: 400, message: "prompt is too long" }).kind).toBe("context_length");
        expect(classifyProviderError({ status: 400, message: "maximum context length is 8192 tokens" }).kind).toBe("context_length");
    });

    it("reads an abort as an abort", () => {
        expect(classifyProviderError({ name: "APIUserAbortError", message: "Request was aborted." }).kind).toBe("aborted");
        expect(classifyProviderError({ name: "AbortError", message: "The operation was aborted." }).kind).toBe("aborted");
    });

    it("never says more than the provider's own sentence", () => {
        expect(classifyProviderError({ status: 500, message: "Internal server error" }).message).toBe("Internal server error");
    });
});

describe("what an endpoint has already refused", () => {
    it("is forgotten on request, so a new conversation starts from nothing", () => {
        resetLearnedFeatures();
        expect(() => resetLearnedFeatures()).not.toThrow();
    });
});

describe("the thinking a provider returns", () => {
    const sse = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    const openaiChunk = (delta: Record<string, unknown>, finish: string | null = null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const anthropicFrame = (value: { type: string }) => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;

    it("asks an OpenAI-compatible endpoint for reasoning, streams it, and keeps it for the replay", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(
                openaiChunk({ role: "assistant", reasoning_content: "Think " })
                + openaiChunk({ reasoning_content: "first." })
                + openaiChunk({ content: "Done." })
                + openaiChunk({}, "stop")
                + "data: [DONE]\n\n",
            );
        }) as typeof fetch;
        const provider = createProvider("openai", "https://model.example/v1", "m", relay);
        const events: SidechatEvent[] = [];
        const answer = await provider.stream({ system: "s", messages: [], tools: [] }, event => events.push(event), new AbortController().signal);
        expect(bodies[0]).toMatchObject({ reasoning_effort: "high", model: "m", stream: true });
        expect(events.filter(event => event.type === "thinking")).toEqual([
            { type: "thinking", text: "Think " },
            { type: "thinking", text: "first." },
        ]);
        expect(answer.raw).toMatchObject({ reasoning_content: "Think first.", content: "Done." });
        expect(answer.parts).toEqual([{ type: "text", text: "Done." }]);
    });

    it("sends again without reasoning when an endpoint refuses the field", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
            bodies.push(body);
            if (bodies.length === 1) {
                return new Response(
                    JSON.stringify({ error: { message: "Unsupported parameter: reasoning_effort is not supported with this model.", type: "invalid_request_error", param: "reasoning_effort", code: null } }),
                    { status: 400, headers: { "content-type": "application/json" } },
                );
            }
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://plain.example/v1", "m", relay);
        const answer = await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies).toHaveLength(2);
        expect(bodies[0]).toMatchObject({ reasoning_effort: "high" });
        expect(bodies[1]).not.toHaveProperty("reasoning_effort");
        expect(answer.parts).toEqual([{ type: "text", text: "Done." }]);
    });

    it("asks Anthropic for thinking, streams it, and keeps the thinking blocks in the raw content", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const frames = [
            { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
            { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
            { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Hmm" } },
            { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
            { type: "content_block_stop", index: 0 },
            { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Done." } },
            { type: "content_block_stop", index: 1 },
            { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
            { type: "message_stop" },
        ];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(frames.map(frame => anthropicFrame(frame)).join(""));
        }) as typeof fetch;
        const provider = createProvider("anthropic", "https://anthropic.example", "m", relay);
        const events: SidechatEvent[] = [];
        const answer = await provider.stream({ system: "s", messages: [], tools: [] }, event => events.push(event), new AbortController().signal);
        expect(bodies[0]).toMatchObject({ thinking: { type: "adaptive", display: "summarized" }, stream: true });
        expect(events.filter(event => event.type === "thinking")).toEqual([{ type: "thinking", text: "Hmm" }]);
        expect(answer.raw).toEqual([
            { type: "thinking", thinking: "Hmm", signature: "sig" },
            { type: "text", text: "Done." },
        ]);
        expect(answer.parts).toEqual([{ type: "text", text: "Done." }]);
    });

    it("sends again without thinking when an Anthropic model refuses it", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
            bodies.push(body);
            if (bodies.length <= 2) {
                return new Response(
                    JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "thinking is not supported for this model" } }),
                    { status: 400, headers: { "content-type": "application/json" } },
                );
            }
            const frames = [
                { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
                { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
                { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
                { type: "content_block_stop", index: 0 },
                { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
                { type: "message_stop" },
            ];
            return sse(frames.map(frame => anthropicFrame(frame)).join(""));
        }) as typeof fetch;
        const provider = createProvider("anthropic", "https://plain-anthropic.example", "m", relay);
        const answer = await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies.map(body => (body.thinking as { type: string } | undefined)?.type)).toEqual(["adaptive", "enabled", undefined]);
        expect(answer.parts).toEqual([{ type: "text", text: "Done." }]);
    });
});

describe("model settings and provider options", () => {
    it("builds a safe default model config and normalizes supported reasoning levels", () => {
        expect(createModelConfig("  m1  ")).toEqual({
            id: "m1",
            name: "m1",
            reasoningLevels: [],
            reasoningLevel: "medium",
            supportsImage: false,
            contextLength: 128_000,
            maxOutputTokens: 8_192,
        });
        expect(createModelConfig("m2", "Model Two", {
            reasoningLevels: ["high", "low", "medium"],
            supportsImage: true,
            contextLength: 1_048_576,
            maxOutputTokens: 131_072,
            reasoningLevel: "high",
        })).toEqual({
            id: "m2",
            name: "Model Two",
            reasoningLevels: ["low", "medium", "high"],
            reasoningLevel: "high",
            supportsImage: true,
            contextLength: 1_048_576,
            maxOutputTokens: 131_072,
        });
        expect(createModelConfig("m3", "Model Three", {
            reasoningLevels: ["max", "low"],
            reasoningLevel: "high",
        })).toMatchObject({
            reasoningLevels: ["low", "max"],
            reasoningLevel: "low",
        });
        expect(createModelConfig("m4", "Model Four", {
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            reasoningLevel: "high",
        })).toMatchObject({
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            reasoningLevel: "high",
        });
    });

    it("uses the authentication header each protocol expects", () => {
        expect(relayAuthFor("anthropic", "key-name")).toEqual({ secret: "key-name", header: "x-api-key" });
        expect(relayAuthFor("openai", "key-name")).toEqual({ secret: "key-name", header: "authorization", prefix: "Bearer " });
        expect(relayAuthFor("openai", null)).toBeNull();
    });

    it("merges custom request headers into the relay and lets them override SDK defaults", async () => {
        const { network, recorded } = makeNetwork(async request => ({
            success: true,
            data: { requestId: request.requestId, status: 200, headers: { "content-type": "application/json" } },
        }));
        const relay = createRelay(network, { secret: "api-key", header: "authorization", prefix: "Bearer " }, {
            "X-Custom": "custom-value",
            "Content-Type": "application/custom+json",
        });
        await relay("https://model.example/v1/chat/completions", {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: "{}",
        });
        expect(recorded.request?.headers).toMatchObject({
            "x-custom": "custom-value",
            "content-type": "application/custom+json",
            accept: "application/json",
        });
        expect(recorded.request?.auth).toEqual({ secret: "api-key", header: "authorization", prefix: "Bearer " });
    });
});

describe("listing models from a provider", () => {
    it("reads OpenAI-compatible model metadata", async () => {
        const seen: { url: string; headers: Headers }[] = [];
        const relay = (async (input: RequestInfo | URL, init?: RequestInit) => {
            seen.push({ url: String(input), headers: new Headers(init?.headers) });
            return new Response(JSON.stringify({
                data: [
                    {
                        id: "m-large",
                        display_name: "Large Model",
                        context_length: 1_048_576,
                        max_completion_tokens: 131_072,
                        supported_parameters: ["tools", "reasoning"],
                        architecture: { input_modalities: ["text", "image"] },
                    },
                    { id: "m-small" },
                    { id: "m-large" },
                ],
            }), { status: 200, headers: { "content-type": "application/json" } });
        }) as typeof fetch;
        const models = await listProviderModels("openai", "https://model.example/v1", relay);
        expect(seen[0].url).toBe("https://model.example/v1/models");
        expect(models).toEqual([
            {
                id: "m-large",
                displayName: "Large Model",
                contextLength: 1_048_576,
                maxOutputTokens: 131_072,
                supportsThinking: true,
                supportsImage: true,
            },
            { id: "m-small" },
        ]);
    });

    it("follows Anthropic model pages and sends its API version header", async () => {
        const urls: string[] = [];
        let version: string | null = null;
        const relay = (async (input: RequestInfo | URL, init?: RequestInit) => {
            urls.push(String(input));
            version = new Headers(init?.headers).get("anthropic-version");
            const page = urls.length === 1
                ? { data: [{ id: "claude-a", display_name: "Claude A" }], has_more: true, last_id: "claude-a" }
                : { data: [{ id: "claude-b", display_name: "Claude B" }], has_more: false, last_id: "claude-b" };
            return new Response(JSON.stringify(page), { status: 200, headers: { "content-type": "application/json" } });
        }) as typeof fetch;
        const models = await listProviderModels("anthropic", "https://api.anthropic.com", relay);
        expect(urls).toHaveLength(2);
        expect(urls[0]).toBe("https://api.anthropic.com/v1/models?limit=1000");
        expect(urls[1]).toContain("after_id=claude-a");
        expect(version).toBe("2023-06-01");
        expect(models.map(model => [model.id, model.displayName])).toEqual([
            ["claude-a", "Claude A"],
            ["claude-b", "Claude B"],
        ]);
    });

    it("reads the limits and abilities Anthropic's own list gives", async () => {
        const relay = (async () => new Response(JSON.stringify({
            data: [{
                id: "claude-a",
                display_name: "Claude A",
                max_input_tokens: 1_000_000,
                max_tokens: 128_000,
                capabilities: { image_input: { supported: true }, thinking: { supported: false } },
            }],
            has_more: false,
        }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
        expect(await listProviderModels("anthropic", "https://api.anthropic.com", relay)).toEqual([
            { id: "claude-a", displayName: "Claude A", contextLength: 1_000_000, maxOutputTokens: 128_000, supportsThinking: false, supportsImage: true },
        ]);
    });

    it("classifies an authentication failure from the models endpoint", async () => {
        const relay = (async () => new Response(
            JSON.stringify({ error: { message: "Invalid API key" } }),
            { status: 401, headers: { "content-type": "application/json" } },
        )) as typeof fetch;
        await expect(listProviderModels("openai", "https://model.example/v1", relay)).rejects.toMatchObject({ kind: "auth" });
    });
});

describe("configured model request fields", () => {
    const sse = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    const openaiChunk = (delta: Record<string, unknown>, finish: string | null = null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const anthropicFrame = (value: { type: string }) => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
    const anthropicDone = [
        { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
    ].map(frame => anthropicFrame(frame)).join("");

    it("sends OpenAI's configured output ceiling and thinking level", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://configured.example/v1", "m", relay, {
            reasoningLevels: ["low"],
            reasoningLevel: "low",
            maxOutputTokens: 2048,
        });
        await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies[0]).toMatchObject({ reasoning_effort: "low", max_completion_tokens: 2048 });
    });

    it("keeps a provider request within the configured reasoning levels", async () => {
        resetLearnedFeatures();
        const openaiBodies: Record<string, unknown>[] = [];
        const openaiRelay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            openaiBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const openaiProvider = createProvider("openai", "https://subset.example/v1", "m", openaiRelay, {
            reasoningLevels: ["high"],
            reasoningLevel: "low",
            maxOutputTokens: 2048,
        });
        await openaiProvider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(openaiBodies[0]).toMatchObject({ reasoning_effort: "high" });

        resetLearnedFeatures();
        const anthropicBodies: Record<string, unknown>[] = [];
        const anthropicRelay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            anthropicBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(anthropicDone);
        }) as typeof fetch;
        const anthropicProvider = createProvider("anthropic", "https://subset-anthropic.example", "m", anthropicRelay, {
            reasoningLevels: ["low"],
            reasoningLevel: "max",
            maxOutputTokens: 8192,
        });
        await anthropicProvider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(anthropicBodies[0]).toMatchObject({
            thinking: { type: "adaptive" },
            output_config: { effort: "low" },
        });
    });

    it("leaves OpenAI reasoning out when extended thinking is off", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://plain-configured.example/v1", "m", relay, {
            reasoningLevels: [],
            reasoningLevel: "high",
            maxOutputTokens: 2048,
        });
        await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies[0]).not.toHaveProperty("reasoning_effort");
        expect(bodies[0]).toMatchObject({ max_completion_tokens: 2048 });
    });

    it("falls back from max_completion_tokens to max_tokens on an older compatible endpoint", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            if (bodies.length === 1) {
                return new Response(JSON.stringify({ error: { message: "Unknown parameter: max_completion_tokens" } }), {
                    status: 400,
                    headers: { "content-type": "application/json" },
                });
            }
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://older.example/v1", "m", relay, {
            reasoningLevels: [],
            maxOutputTokens: 4096,
        });
        await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies[0]).toMatchObject({ max_completion_tokens: 4096 });
        expect(bodies[1]).toMatchObject({ max_tokens: 4096 });
        expect(bodies[1]).not.toHaveProperty("max_completion_tokens");
    });

    it("sends Anthropic's configured output ceiling, thinking and effort", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(anthropicDone);
        }) as typeof fetch;
        const provider = createProvider("anthropic", "https://configured-anthropic.example", "m", relay, {
            reasoningLevels: ["high"],
            reasoningLevel: "high",
            maxOutputTokens: 12_000,
        });
        await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies[0]).toMatchObject({
            max_tokens: 12_000,
            thinking: { type: "adaptive" },
            output_config: { effort: "high" },
        });
    });

    it("omits Anthropic thinking when extended thinking is off or the output ceiling cannot hold a budget", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(anthropicDone);
        }) as typeof fetch;
        const provider = createProvider("anthropic", "https://no-thinking.example", "m", relay, {
            reasoningLevels: [],
            reasoningLevel: "high",
            maxOutputTokens: 4096,
        });
        await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(bodies[0]).not.toHaveProperty("thinking");
        expect(bodies[0]).not.toHaveProperty("output_config");

        resetLearnedFeatures();
        const smallBodies: Record<string, unknown>[] = [];
        const smallRelay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            smallBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(anthropicDone);
        }) as typeof fetch;
        const small = createProvider("anthropic", "https://small-output.example", "m", smallRelay, {
            reasoningLevels: ["high"],
            reasoningLevel: "high",
            maxOutputTokens: 1024,
        });
        await small.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(smallBodies[0]).not.toHaveProperty("thinking");
    });
});

describe("the thinking level, on models that ask for it in different ways", () => {
    const json = (status: number, message: string) => new Response(
        JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } }),
        { status, headers: { "content-type": "application/json" } },
    );
    const sse = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    const anthropicDone = [
        { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
    ].map(frame => `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`).join("");
    const openaiDone = `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;

    type Body = { messages: unknown[]; thinking?: { type: string; budget_tokens?: number }; output_config?: { effort?: string }; reasoning_effort?: string };

    /** The last request sent for one level, by a server that refuses what `refusal` names. */
    async function settled(
        protocol: "anthropic" | "openai",
        level: typeof SIDECHAT_REASONING_LEVELS[number],
        refusal: (body: Body) => string | null,
        messages: SidechatMessage[] = [],
    ) {
        resetLearnedFeatures();
        const bodies: Body[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}")) as Body;
            bodies.push(body);
            const message = refusal(body);
            return message !== null ? json(400, message) : sse(protocol === "anthropic" ? anthropicDone : openaiDone);
        }) as typeof fetch;
        const provider = createProvider(protocol, "https://levels.example", "m", relay, {
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            reasoningLevel: level,
            maxOutputTokens: 32_000,
        });
        const answer = await provider.stream({ system: "s", messages, tools: [] }, () => undefined, new AbortController().signal);
        return { bodies, last: bodies[bodies.length - 1], answer };
    }

    /** A current Claude model: it thinks as it sees fit, steered by effort, and cannot be told not to. */
    const current = (body: Body) => body.thinking?.type === "enabled"
        ? "\"thinking.type.enabled\" is not supported for this model. Use \"thinking.type.adaptive\" and \"output_config.effort\" to control thinking behavior."
        : body.thinking?.type === "disabled" ? "\"thinking.type.disabled\" is not supported for this model." : null;

    /** One that takes only a budget, and knows nothing of effort. */
    const budgetOnly = (body: Body) => body.thinking?.type === "adaptive"
        ? "adaptive thinking is not supported on this model"
        : body.output_config ? "This model does not support the effort parameter." : null;

    it("reaches a current Claude model as effort, on the first try", async () => {
        for (const [level, effort] of [["minimal", "low"], ["low", "low"], ["medium", "medium"], ["high", "high"], ["xhigh", "xhigh"], ["max", "max"]] as const) {
            const { bodies, last } = await settled("anthropic", level, current);
            expect(bodies).toHaveLength(1);
            expect(last).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort } });
        }
    });

    it("is the least a current Claude model does when the author chose none", async () => {
        expect((await settled("anthropic", "none", current)).last).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort: "low" } });
        expect((await settled("anthropic", "none", () => null)).last).toMatchObject({ thinking: { type: "disabled" } });
    });

    it("reaches an older Claude model as a budget", async () => {
        const budgets = [];
        for (const level of ["low", "medium", "high", "max"] as const) {
            const { last } = await settled("anthropic", level, budgetOnly);
            expect(last).not.toHaveProperty("output_config");
            budgets.push(last.thinking?.budget_tokens);
        }
        expect(budgets).toEqual([1024, 2048, 4096, 16_384]);
    });

    it("steps down to high where the two highest are not known", async () => {
        const highest = (body: Body) => ["xhigh", "max"].includes(body.output_config?.effort ?? body.reasoning_effort ?? "")
            ? `Unsupported value for effort (reasoning_effort): ${body.output_config?.effort ?? body.reasoning_effort}`
            : null;
        expect((await settled("anthropic", "xhigh", highest)).last).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort: "high" } });
        expect((await settled("openai", "max", highest)).last).toMatchObject({ reasoning_effort: "high" });
    });

    it("is said to an OpenAI-compatible model even when it is none", async () => {
        expect((await settled("openai", "none", () => null)).last).toMatchObject({ reasoning_effort: "none" });
        expect((await settled("openai", "none", body => body.reasoning_effort === "none" ? "Unsupported value: reasoning_effort" : null)).last)
            .toMatchObject({ reasoning_effort: "low" });
    });

    it("outlasts a refusal of the thinking in the conversation, which is sent again without it", async () => {
        const messages: SidechatMessage[] = [
            { role: "user", text: "go" },
            {
                role: "assistant",
                protocol: "anthropic",
                parts: [{ type: "tool_call", id: "c1", name: "story_show", args: {} }],
                raw: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "c1", name: "story_show", input: {} }],
            },
            { role: "tool", results: [{ callId: "c1", name: "story_show", isError: false, content: [{ type: "text", text: "[condensed]" }] }] },
        ];
        const { bodies, last, answer } = await settled("anthropic", "high", body => JSON.stringify(body.messages).includes("\"thinking\"")
            ? "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\"."
            : null, messages);
        expect(bodies).toHaveLength(2);
        expect(last.messages[1]).toEqual({ role: "assistant", content: [{ type: "tool_use", id: "c1", name: "story_show", input: {} }] });
        expect(last).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort: "high" } });
        expect(answer.thinkingRefused).toBe(true);
    });
});

describe("the messages a provider is sent", () => {
    it("answers every call of a step before it shows the pictures the calls returned", async () => {
        resetLearnedFeatures();
        const bodies: { messages: { role: string }[] }[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as { messages: { role: string }[] });
            return new Response("data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
        }) as typeof fetch;
        const shot = (callId: string) => ({ callId, name: "ui_screenshot", isError: false, content: [{ type: "text" as const, text: "shot" }, { type: "image" as const, mimeType: "image/png", data: "AAAA" }] });
        await createProvider("openai", "https://pictures.example/v1", "m", relay).stream({
            system: "s",
            messages: [
                { role: "user", text: "look" },
                { role: "assistant", protocol: "openai", parts: ["c1", "c2"].map(id => ({ type: "tool_call" as const, id, name: "ui_screenshot", args: {} })) },
                { role: "tool", results: [shot("c1"), shot("c2")] },
            ],
            tools: [],
        }, () => undefined, new AbortController().signal);
        expect(bodies[0].messages.map(message => message.role)).toEqual(["system", "user", "assistant", "tool", "tool", "user", "user"]);
    });

    it("leaves out an Anthropic turn with nothing in it", async () => {
        resetLearnedFeatures();
        const bodies: { messages: unknown[] }[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as { messages: unknown[] });
            return new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
        }) as typeof fetch;
        await expect(createProvider("anthropic", "https://empty.example", "m", relay).stream({
            system: "s",
            messages: [{ role: "user", text: "a" }, { role: "assistant", protocol: "anthropic", parts: [], raw: [] }, { role: "user", text: "b" }],
            tools: [],
        }, () => undefined, new AbortController().signal)).rejects.toThrow();
        expect(bodies[0].messages).toEqual([{ role: "user", content: "a" }, { role: "user", content: "b" }]);
    });
});

describe("user attachments sent to providers", () => {
    const sse = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    const openaiChunk = (delta: Record<string, unknown>, finish: string | null = null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const anthropicFrame = (value: { type: string }) => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
    const anthropicDone = [
        { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
    ].map(frame => anthropicFrame(frame)).join("");

    const image: SidechatUserAttachment = {
        kind: "image",
        name: "shot.png",
        mimeType: "image/png",
        content: "AAAA",
        size: 4,
    };
    const notes: SidechatUserAttachment = {
        kind: "file",
        name: "notes.txt",
        mimeType: "text/plain",
        content: "line one",
        size: 8,
    };

    it("sends user images and text files to an OpenAI-compatible endpoint", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://attachments.example/v1", "m", relay, {
            reasoningLevels: [],
            supportsImage: true,
            maxOutputTokens: 2048,
        });
        const messages: SidechatMessage[] = [{
            role: "user",
            text: "Look at both.",
            attachments: [image, notes],
        }];
        await provider.stream({ system: "s", messages, tools: [] }, () => undefined, new AbortController().signal);
        expect((bodies[0].messages as unknown[])[1]).toEqual({
            role: "user",
            content: [
                {
                    type: "text",
                    text: "Look at both.\n\n[Attached file: notes.txt]\nline one\n[/Attached file]",
                },
                {
                    type: "image_url",
                    image_url: { url: "data:image/png;base64,AAAA" },
                },
            ],
        });
    });

    it("sends user images and text files to Anthropic as content blocks", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(anthropicDone);
        }) as typeof fetch;
        const provider = createProvider("anthropic", "https://attachments.example", "m", relay, {
            reasoningLevels: [],
            supportsImage: true,
            maxOutputTokens: 2048,
        });
        const messages: SidechatMessage[] = [{
            role: "user",
            text: "Look at both.",
            attachments: [image, notes],
        }];
        await provider.stream({ system: "s", messages, tools: [] }, () => undefined, new AbortController().signal);
        expect((bodies[0].messages as unknown[])[0]).toEqual({
            role: "user",
            content: [
                {
                    type: "text",
                    text: "Look at both.\n\n[Attached file: notes.txt]\nline one\n[/Attached file]",
                },
                {
                    type: "image",
                    source: { type: "base64", media_type: "image/png", data: "AAAA" },
                },
            ],
        });
    });

    it("sends a quoted location as a locator block, not as copied project content", async () => {
        resetLearnedFeatures();
        const bodies: Record<string, unknown>[] = [];
        const relay = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
            return sse(openaiChunk({ content: "Done." }) + openaiChunk({}, "stop") + "data: [DONE]\n\n");
        }) as typeof fetch;
        const provider = createProvider("openai", "https://references.example/v1", "m", relay, {
            reasoningLevels: [],
            supportsImage: false,
            maxOutputTokens: 2048,
        });
        const reference: SidechatUserReference = {
            kind: "line",
            name: "12 Corridor:67",
            path: "story:story-1/scene:corridor/line:12",
            storyId: "story-1",
            storyName: "Starfall",
            sceneId: "corridor",
            sceneName: "Corridor",
            blockId: "block-12",
            lineNumber: 12,
            text: "The last bell rang twenty minutes ago.",
        };
        const messages: SidechatMessage[] = [{
            role: "user",
            text: "Look at this line.",
            attachments: [notes],
            references: [reference],
        }];
        await provider.stream({ system: "s", messages, tools: [] }, () => undefined, new AbortController().signal);
        expect((bodies[0].messages as unknown[])[1]).toEqual({
            role: "user",
            content: "Look at this line.\n\n[Attached file: notes.txt]\nline one\n[/Attached file]\n\n"
                + "[Referenced line: 12 Corridor:67]\n"
                + "path: story:story-1/scene:corridor/line:12\n"
                + "story: Starfall (story-1)\n"
                + "scene: Corridor (corridor)\n"
                + "line: 12\n"
                + "block: block-12\n"
                + "text: The last bell rang twenty minutes ago.\n"
                + "[/Referenced line]",
        });
    });

    it("counts Anthropic cache tokens in the context usage it reports", async () => {
        resetLearnedFeatures();
        const frames = [
            { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, cache_read_input_tokens: 20, output_tokens: 0 } } },
            { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
            { type: "content_block_stop", index: 0 },
            { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } },
            { type: "message_stop" },
        ].map(frame => anthropicFrame(frame)).join("");
        const relay = (async () => sse(frames)) as typeof fetch;
        const provider = createProvider("anthropic", "https://usage.example", "m", relay, {
            reasoningLevels: [],
            maxOutputTokens: 2048,
        });
        const answer = await provider.stream({ system: "s", messages: [], tools: [] }, () => undefined, new AbortController().signal);
        expect(answer.usage).toEqual({ input: 30, output: 3, cached: 20 });
    });
});

describe("cache hit percentage", () => {
    it("uses input tokens as the denominator and rounds to a percentage", () => {
        expect(cacheHitPercent({ input: 1000, cached: 990 })).toBe(99);
        expect(cacheHitPercent({ input: 1000, cached: 995 })).toBe(100);
        expect(cacheHitPercent({ input: 0, cached: 0 })).toBe(0);
        expect(cacheHitPercent({ input: 100, cached: 120 })).toBe(100);
    });
});
