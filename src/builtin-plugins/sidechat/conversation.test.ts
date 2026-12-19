import { describe, expect, it, vi } from "vitest";
import type { AgentCallResult, PluginAgentApprovalRequest, PluginAgentToolSummary } from "narraleaf-studio/plugin";
import { MAX_MESSAGE_IMAGES } from "./attachments";
import { compactMessagesInMemory, messagesForRequest, modifiedTargets, runExchange, type SidechatActivity, type SidechatTurnView, type ToolsBridge } from "./conversation";
import { SidechatError, type SidechatEvent, type SidechatMessage, type SidechatPart, type SidechatProvider, type SidechatToolContent, type SidechatTurn, type SidechatUserAttachment } from "./providers";

/**
 * The tool loop: what the model is sent, what a tool call does, and when a turn ends.
 *
 * The provider is scripted here - it answers whatever the test tells it to - because what is
 * pinned is the loop around it: every call goes through the host bridge, a refusal is a result the
 * model reads and the turn goes on, and a turn stops when the author stops it.
 */

const TOOLS: PluginAgentToolSummary[] = [
    {
        name: "story_show",
        title: "Read a scene",
        description: "Reads a scene as text.",
        inputSchema: { type: "object", properties: { scene: { type: "string" } }, required: ["scene"], additionalProperties: false },
        write: false,
        drivesGame: false,
    },
    {
        name: "story_apply",
        title: "Write a scene",
        description: "Writes a scene.",
        inputSchema: { type: "object", properties: { source: { type: "string" } }, required: ["source"], additionalProperties: false },
        write: true,
        drivesGame: false,
    },
];

const text = (value: string): SidechatPart => ({ type: "text", text: value });
const call = (id: string, name: string, args: Record<string, unknown> = {}): SidechatPart => ({ type: "tool_call", id, name, args });

function turn(parts: SidechatPart[], stop: SidechatTurn["stop"] = "end_turn"): SidechatTurn {
    return { parts, raw: { role: "assistant", content: parts }, stop, usage: { input: 10, output: 5, cached: 0 } };
}

/** A provider that replays scripted turns and reports every event it is told to. */
function scriptedProvider(turns: SidechatTurn[]): { provider: SidechatProvider; requests: { system: string; messages: SidechatMessage[]; tools: readonly PluginAgentToolSummary[] }[]; signals: AbortSignal[] } {
    const requests: { system: string; messages: SidechatMessage[]; tools: readonly PluginAgentToolSummary[] }[] = [];
    const signals: AbortSignal[] = [];
    let index = 0;
    const provider: SidechatProvider = {
        async stream(request, onEvent, signal) {
            requests.push(request);
            signals.push(signal);
            const next = turns[Math.min(index, turns.length - 1)];
            index += 1;
            for (const part of next.parts) {
                const event: SidechatEvent = part.type === "text" ? { type: "text", text: part.text } : { type: "tool_call", id: part.id, name: part.name, args: part.args };
                onEvent(event);
            }
            onEvent({ type: "usage", usage: next.usage });
            if (signal.aborted) {
                throw new SidechatError("aborted", "");
            }
            return next;
        },
    };
    return { provider, requests, signals };
}

function makeTools(answers: Record<string, AgentCallResult> = {}, listed: PluginAgentToolSummary[] = TOOLS): { tools: ToolsBridge; calls: { name: string; args?: Record<string, unknown> }[]; cancelled: number } {
    const calls: { name: string; args?: Record<string, unknown> }[] = [];
    const state = { cancelled: 0 };
    const tools: ToolsBridge = {
        list: async () => ({ success: true, data: { tools: listed } }),
        call: async request => {
            calls.push(request);
            return { success: true, data: answers[request.name] ?? { ok: true, content: [{ type: "text", text: `ran ${request.name}` }] } };
        },
        cancel: async () => {
            state.cancelled += 1;
        },
    };
    return { tools, calls, get cancelled() { return state.cancelled; } };
}

describe("what the model is sent", () => {
    it("starts with the author's message and the tool table", async () => {
        const { provider, requests } = scriptedProvider([turn([text("Done.")])]);
        const { tools } = makeTools();
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "Read the hallway scene", signal: new AbortController().signal, onView: () => undefined, titleOf: name => name });
        expect(requests[0].tools).toEqual(TOOLS);
        expect(requests[0].messages).toEqual([{ role: "user", text: "Read the hallway scene" }]);
        expect(requests[0].system).toMatch(/NarraLeaf Studio/);
    });

    it("puts the author's attachments on the user message the model receives", async () => {
        const { provider, requests } = scriptedProvider([turn([text("Done.")])]);
        const { tools } = makeTools();
        const messages: SidechatMessage[] = [];
        const attachments: SidechatUserAttachment[] = [{
            kind: "image",
            name: "shot.png",
            mimeType: "image/png",
            content: "AAAA",
            size: 4,
        }, {
            kind: "file",
            name: "notes.txt",
            mimeType: "text/plain",
            content: "remember this",
            size: 13,
        }];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages,
            text: "look",
            attachments,
            signal: new AbortController().signal,
            onView: () => undefined,
            titleOf: name => name,
        });
        expect(requests[0].messages).toEqual([{ role: "user", text: "look", attachments }]);
        expect(messages[0]).toEqual({ role: "user", text: "look", attachments });
    });

    it("replays the provider's own assistant content verbatim", async () => {
        const { provider, requests } = scriptedProvider([turn([call("c1", "story_show", { scene: "hallway" })], "tool_use"), turn([text("Read it.")])]);
        const { tools } = makeTools();
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: () => undefined, titleOf: name => name });
        const assistant = requests[1].messages.find(message => message.role === "assistant");
        expect(assistant && assistant.role === "assistant" && assistant.raw).toEqual({ role: "assistant", content: [call("c1", "story_show", { scene: "hallway" })] });
    });

    it("leaves old tool results as a stub, and the recent ones as they are", () => {
        const messages: SidechatMessage[] = [{ role: "user", text: "start" }];
        for (let index = 0; index < 12; index += 1) {
            messages.push({ role: "assistant", protocol: "openai", parts: [call(`c${index}`, "story_show", { scene: "s" })] });
            messages.push({ role: "tool", results: [{ callId: `c${index}`, name: "story_show", isError: false, content: [{ type: "text", text: `scene ${index}` }] }] });
        }
        const sent = messagesForRequest(messages);
        const results = sent.filter(message => message.role === "tool");
        const textOf = (index: number) => {
            const message = results[index];
            return message && message.role === "tool" ? message.results[0].content.map(piece => (piece.type === "text" ? piece.text : "")).join("") : "";
        };
        expect(textOf(0)).toMatch(/left out to keep the conversation short/);
        expect(textOf(3)).toMatch(/left out to keep the conversation short/);
        expect(textOf(4)).toBe("scene 4");
        expect(textOf(11)).toBe("scene 11");
    });

    it("never drops what the author said", () => {
        const messages: SidechatMessage[] = Array.from({ length: 30 }, (_, index) => ({ role: "user" as const, text: `message ${index}` }));
        expect(messagesForRequest(messages)).toEqual(messages);
    });

    it("cuts one very long tool result and says how to read the rest", () => {
        const long = "x".repeat(70_000);
        const sent = messagesForRequest([
            { role: "tool", results: [{ callId: "c1", name: "story_show", isError: false, content: [{ type: "text", text: long }] }] },
        ]);
        const message = sent[0];
        const text = message && message.role === "tool" ? message.results[0].content.map(piece => (piece.type === "text" ? piece.text : "")).join("") : "";
        expect(text.length).toBeLessThan(long.length);
        expect(text).toMatch(/Call the tool again with a narrower request/);
    });

    it("keeps the two most recent screenshots and stands the rest in for text", () => {
        const image = (id: string) => ({
            role: "tool" as const,
            results: [{ callId: id, name: "ui_screenshot", isError: false, content: [{ type: "text" as const, text: "shot" }, { type: "image" as const, mimeType: "image/png", data: id }] }],
        });
        const sent = messagesForRequest([image("a"), image("b"), image("c")]);
        const images = sent.flatMap(message => message.role === "tool" ? message.results.flatMap(result => result.content.filter(piece => piece.type === "image")) : []);
        expect(images.map(piece => (piece.type === "image" ? piece.data : ""))).toEqual(["b", "c"]);
        const first = sent[0];
        expect(first && first.role === "tool" && first.results[0].content.some(piece => piece.type === "text" && /screenshot was left out/.test(piece.text))).toBe(true);
    });
});

describe("in-memory compaction", () => {
    const userImage = (index: number, content = `user-image-${index}`): SidechatUserAttachment => ({
        kind: "image",
        name: `user-${index}.png`,
        mimeType: "image/png",
        content,
        size: content.length,
    });

    it("replaces a long multimodal history in place without changing the message order", () => {
        const fileAttachment: SidechatUserAttachment = {
            kind: "file",
            name: "notes.txt",
            mimeType: "text/plain",
            content: "keep this file",
            size: 14,
        };
        const messages: SidechatMessage[] = [{
            role: "user",
            text: "Earlier context",
            attachments: [
                ...Array.from({ length: MAX_MESSAGE_IMAGES + 2 }, (_, index) => userImage(index)),
                fileAttachment,
            ],
        }];
        for (let index = 0; index < 12; index += 1) {
            messages.push({
                role: "assistant",
                protocol: "openai",
                parts: [call(`c${index}`, "story_show", { scene: `s${index}` })],
            });
            const content: SidechatToolContent[] = index === 11
                ? [
                    { type: "text", text: "before" },
                    { type: "image" as const, mimeType: "image/png", data: `tool-image-${index}` },
                    { type: "text", text: "long ".repeat(14_000) },
                ]
                : index >= 9
                    ? [
                        { type: "text", text: `recent ${index}` },
                        { type: "image" as const, mimeType: "image/png", data: `tool-image-${index}` },
                    ]
                    : [
                        { type: "text", text: index === 3 ? "x".repeat(70_000) : `old result ${index}` },
                        ...(index % 3 === 0
                            ? [{ type: "image" as const, mimeType: "image/png", data: `tool-image-${index}` }]
                            : []),
                    ];
            messages.push({
                role: "tool",
                results: [{ callId: `c${index}`, name: "story_show", isError: index === 5, content }],
            });
        }

        const uncompressed = structuredClone(messages);
        const messagesRef = messages;
        const originalFirstTool = messages[2];
        const expected = messagesForRequest(uncompressed);
        const returned = compactMessagesInMemory(messages);

        expect(returned).toBe(messagesRef);
        expect(messages).toBe(messagesRef);
        expect(messages).toEqual(expected);
        expect(messages).toEqual(messagesForRequest(messages));
        expect(messages.map(message => message.role)).toEqual(uncompressed.map(message => message.role));
        expect(messages[2]).not.toBe(originalFirstTool);

        const user = messages[0];
        expect(user.role).toBe("user");
        if (user.role === "user") {
            expect(user.text).toContain("Earlier context");
            expect(user.text).toContain("2 earlier images left out");
            expect((user.attachments ?? []).filter(attachment => attachment.kind === "file")).toEqual([fileAttachment]);
            expect((user.attachments ?? []).filter(attachment => attachment.kind === "image").map(attachment => attachment.content)).toEqual([
                "user-image-2",
                "user-image-3",
                "user-image-4",
                "user-image-5",
            ]);
        }

        const toolMessages = messages.filter(message => message.role === "tool");
        expect(toolMessages).toHaveLength(12);
        const firstTool = toolMessages[0];
        expect(firstTool.role === "tool" && firstTool.results[0].content).toEqual([{
            type: "text",
            text: "[The result of story_show was left out to keep the conversation short. It was 2 part(s). Call story_show again if you still need it.]",
        }]);
        const latestImages = toolMessages.flatMap(message => message.role === "tool"
            ? message.results.flatMap(result => result.content.filter(piece => piece.type === "image"))
            : []);
        expect(latestImages.map(piece => piece.type === "image" ? piece.data : "")).toEqual(["tool-image-10", "tool-image-11"]);
        const finalTool = toolMessages[11];
        const longText = finalTool.role === "tool" && finalTool.results[0].content.find(piece =>
            piece.type === "text" && piece.text.includes("long")) || null;
        expect(longText && longText.type === "text" ? longText.text.length : 0).toBeLessThan(70_000);
        expect(longText && longText.type === "text" ? longText.text : "").toMatch(/narrower request/);
        expect(JSON.stringify(messages).length).toBeLessThan(JSON.stringify(uncompressed).length);
        expect(JSON.stringify(messages)).not.toContain("x".repeat(70_000));
        expect(JSON.stringify(messages)).not.toContain("tool-image-0\"");
        expect(JSON.stringify(messages)).not.toContain("tool-image-3\"");
        expect(JSON.stringify(messages)).not.toContain("user-image-0");
    });

    it("keeps later model requests equivalent to the uncompressed history", () => {
        const uncompressed: SidechatMessage[] = [{
            role: "user",
            text: "look",
            attachments: Array.from({ length: MAX_MESSAGE_IMAGES + 1 }, (_, index) => userImage(index)),
        }];
        for (let index = 0; index < 10; index += 1) {
            uncompressed.push({
                role: "assistant",
                protocol: "openai",
                parts: [call(`c${index}`, "story_show")],
            });
            uncompressed.push({
                role: "tool",
                results: [{
                    callId: `c${index}`,
                    name: "story_show",
                    isError: false,
                    content: index === 9
                        ? [
                            { type: "text", text: "y".repeat(65_000) },
                            { type: "image", mimeType: "image/png", data: "recent-image" },
                        ]
                        : [
                            { type: "text", text: `result ${index}` },
                            ...(index % 2 === 0
                                ? [{ type: "image" as const, mimeType: "image/png", data: `image-${index}` }]
                                : []),
                        ],
                }],
            });
        }
        const compacted = structuredClone(uncompressed);
        compactMessagesInMemory(compacted);

        expect(messagesForRequest(compacted)).toEqual(messagesForRequest(uncompressed));
        expect(messagesForRequest(compacted, false)).toEqual(messagesForRequest(uncompressed, false));

        for (const history of [uncompressed, compacted]) {
            history.push({ role: "user", text: "next", attachments: [userImage(99, "user-new")] });
            history.push({ role: "assistant", protocol: "openai", parts: [call("c10", "story_show")] });
            history.push({
                role: "tool",
                results: [{
                    callId: "c10",
                    name: "story_show",
                    isError: false,
                    content: [
                        { type: "text", text: "z".repeat(61_000) },
                        { type: "image", mimeType: "image/png", data: "image-10" },
                    ],
                }],
            });
        }
        compactMessagesInMemory(compacted);

        expect(messagesForRequest(compacted)).toEqual(messagesForRequest(uncompressed));
        expect(messagesForRequest(compacted, false)).toEqual(messagesForRequest(uncompressed, false));
    });

    it("compacts during a turn without changing the request or the panel view", async () => {
        const seeded: SidechatMessage[] = [{ role: "user", text: "earlier history" }];
        for (let index = 0; index < 10; index += 1) {
            seeded.push({
                role: "assistant",
                protocol: "openai",
                parts: [call(`old-${index}`, "story_show")],
            });
            seeded.push({
                role: "tool",
                results: [{
                    callId: `old-${index}`,
                    name: "story_show",
                    isError: false,
                    content: [
                        { type: "text", text: index === 9 ? "y".repeat(70_000) : `old ${index}` },
                        { type: "image", mimeType: "image/png", data: `old-image-${index}` },
                    ],
                }],
            });
        }
        const uncompressed = structuredClone(seeded);
        const messages = seeded;
        const messagesRef = messages;
        const originalFirstTool = messages.find(message => message.role === "tool");
        const toolTurn = turn([call("c-new", "story_show", { scene: "now" })], "tool_use");
        const finalTurn = turn([text("Done.")]);
        const { provider, requests } = scriptedProvider([toolTurn, finalTurn]);
        const toolAnswer: AgentCallResult = {
            ok: true,
            content: [
                { type: "text", text: "x".repeat(70_000) },
                { type: "image", mimeType: "image/png", data: "new-image-a" },
                { type: "image", mimeType: "image/png", data: "new-image-b" },
            ],
        };
        const { tools } = makeTools({ story_show: toolAnswer });
        const views: SidechatTurnView[] = [];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages,
            text: "go",
            signal: new AbortController().signal,
            onView: view => views.push(view),
            titleOf: name => name,
        });

        const userMessage: SidechatMessage = { role: "user", text: "go" };
        const assistantOne: SidechatMessage = { role: "assistant", protocol: "openai", parts: toolTurn.parts, raw: toolTurn.raw };
        const toolMessage: SidechatMessage = {
            role: "tool",
            results: [{
                callId: "c-new",
                name: "story_show",
                isError: false,
                content: [
                    { type: "text", text: "x".repeat(70_000) },
                    { type: "image", mimeType: "image/png", data: "new-image-a" },
                    { type: "image", mimeType: "image/png", data: "new-image-b" },
                ],
            }],
        };
        const assistantTwo: SidechatMessage = { role: "assistant", protocol: "openai", parts: finalTurn.parts, raw: finalTurn.raw };

        expect(requests).toHaveLength(2);
        expect(requests[0].messages).toEqual(messagesForRequest([...uncompressed, userMessage]));
        expect(requests[1].messages).toEqual(messagesForRequest([...uncompressed, userMessage, assistantOne, toolMessage]));
        expect(messages).toBe(messagesRef);
        expect(messages).not.toContain(originalFirstTool);
        expect(messages).toEqual(messagesForRequest([...uncompressed, userMessage, assistantOne, toolMessage, assistantTwo]));
        expect(messages).toEqual(messagesForRequest(messages));
        expect(JSON.stringify(messages)).not.toContain("old-image-");
        expect(views.at(-1)).toMatchObject({ state: "done", text: "Done." });
        expect(views.at(-1)?.tools).toEqual([{ id: "c-new", name: "story_show", title: "story_show", state: "done" }]);
    });
});

describe("a turn", () => {
    it("ends when the model answers without calling a tool", async () => {
        const { provider } = scriptedProvider([turn([text("All done.")])]);
        const { tools, calls } = makeTools();
        const views: { text: string; state: string }[] = [];
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: view => views.push({ text: view.text, state: view.state }), titleOf: name => name });
        expect(calls).toEqual([]);
        expect(views.at(-1)).toEqual({ text: "All done.", state: "done" });
        expect(messages.at(-1)).toMatchObject({ role: "assistant" });
    });

    it("calls each tool through the host and hands the results back", async () => {
        const { provider, requests } = scriptedProvider([
            turn([call("c1", "story_show", { scene: "hallway" }), call("c2", "story_apply", { source: "…" })], "tool_use"),
            turn([text("Read and wrote.")]),
        ]);
        const { tools, calls } = makeTools();
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: () => undefined, titleOf: name => name });
        expect(calls).toEqual([{ name: "story_show", args: { scene: "hallway" } }, { name: "story_apply", args: { source: "…" } }]);
        const second = requests[1].messages.find(message => message.role === "tool");
        expect(second && second.role === "tool" && second.results.map(result => [result.callId, result.name, result.isError])).toEqual([
            ["c1", "story_show", false],
            ["c2", "story_apply", false],
        ]);
    });

    it("carries on after a tool refuses, telling the model what the refusal said", async () => {
        const { provider, requests } = scriptedProvider([
            turn([call("c1", "story_apply", { source: "…" })], "tool_use"),
            turn([text("Understood.")]),
        ]);
        const { tools } = makeTools({
            story_apply: { ok: false, error: { code: "declined", message: "The author declined to run story_apply. Nothing was changed.", hint: "Ask what they would prefer." } },
        });
        const views: { state: string; tools: { state: string; code?: string }[] }[] = [];
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state, tools: view.tools.map(tool => ({ state: tool.state, code: tool.code })) }), titleOf: name => name });
        const tool = requests[1].messages.find(message => message.role === "tool");
        expect(tool && tool.role === "tool" && tool.results[0]).toMatchObject({ isError: true });
        expect(tool && tool.role === "tool" && tool.results[0].content[0]).toEqual({
            type: "text",
            text: "declined: The author declined to run story_apply. Nothing was changed.\nHint: Ask what they would prefer.",
        });
        expect(views.at(-1)?.tools[0]).toEqual({ state: "failed", code: "declined" });
        expect(views.at(-1)?.state).toBe("done");
    });

    it("carries an image a tool returned", async () => {
        const { provider, requests } = scriptedProvider([turn([call("c1", "story_show")], "tool_use"), turn([text("Looked.")])]);
        const { tools } = makeTools({
            story_show: { ok: true, content: [{ type: "text", text: "shot" }, { type: "image", mimeType: "image/png", data: "AAAA" }] },
        });
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: () => undefined, titleOf: name => name });
        const tool = requests[1].messages.find(message => message.role === "tool");
        expect(tool && tool.role === "tool" && tool.results[0].content).toEqual([{ type: "text", text: "shot" }, { type: "image", mimeType: "image/png", data: "AAAA" }]);
    });

    it("does not run a tool call the model was cut off while writing", async () => {
        const { provider } = scriptedProvider([turn([call("c1", "story_apply", { source: "half" })], "max_tokens")]);
        const { tools, calls } = makeTools();
        const views: { state: string }[] = [];
        const messages: SidechatMessage[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages, text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state }), titleOf: name => name });
        expect(calls).toEqual([]);
        expect(views.at(-1)?.state).toBe("failed");
    });

    it("stops at a refusal by the model", async () => {
        const { provider } = scriptedProvider([turn([text("I cannot help with that.")], "refusal")]);
        const { tools, calls } = makeTools();
        const views: { state: string }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state }), titleOf: name => name });
        expect(calls).toEqual([]);
        expect(views.at(-1)?.state).toBe("failed");
    });

    it("reports a provider failure as the panel's own kind", async () => {
        const provider: SidechatProvider = {
            async stream() {
                throw new SidechatError("rate_limit", "slow down");
            },
        };
        const { tools } = makeTools();
        const views: { state: string; error?: SidechatError }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state, error: view.error }), titleOf: name => name });
        expect(views.at(-1)?.state).toBe("failed");
        expect(views.at(-1)?.error?.kind).toBe("rate_limit");
    });

    it("does nothing when the author stopped it before the turn started", async () => {
        const { provider } = scriptedProvider([turn([text("never")])]);
        const { tools } = makeTools();
        const controller = new AbortController();
        controller.abort();
        const views: { state: string }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: controller.signal, onView: view => views.push({ state: view.state }), titleOf: name => name });
        expect(views.at(-1)?.state).toBe("stopped");
    });

    it("stops between tool calls when the author stops it", async () => {
        const controller = new AbortController();
        const { tools } = makeTools();
        const stoppingTools: ToolsBridge = {
            ...tools,
            call: async request => {
                controller.abort();
                return tools.call(request);
            },
        };
        const { provider } = scriptedProvider([turn([call("c1", "story_show"), call("c2", "story_apply")], "tool_use"), turn([text("never")])]);
        const views: { state: string; tools: unknown[] }[] = [];
        await runExchange({ protocol: "openai", provider, tools: stoppingTools, messages: [], text: "go", signal: controller.signal, onView: view => views.push({ state: view.state, tools: view.tools }), titleOf: name => name });
        expect(views.at(-1)?.state).toBe("stopped");
    });

    it("stops when the host refuses a tool call outright", async () => {
        const { provider } = scriptedProvider([turn([call("c1", "story_show")], "tool_use")]);
        const tools: ToolsBridge = {
            list: async () => ({ success: true, data: { tools: TOOLS } }),
            call: async () => ({ success: false, error: "Plugin capability permission denied" }),
            cancel: async () => undefined,
        };
        const views: { state: string; error?: SidechatError }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state, error: view.error }), titleOf: name => name });
        expect(views.at(-1)?.state).toBe("failed");
        expect(views.at(-1)?.error?.kind).toBe("host");
    });

    it("stops when the tool table itself cannot be read", async () => {
        const { provider } = scriptedProvider([turn([text("never")])]);
        const tools: ToolsBridge = {
            list: async () => ({ success: false, error: "The plugin narraleaf.sidechat is not enabled." }),
            call: async () => ({ success: true, data: { ok: true, content: [] } }),
            cancel: async () => undefined,
        };
        const views: { state: string; error?: SidechatError }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state, error: view.error }), titleOf: name => name });
        expect(views.at(-1)?.error?.message).toBe("The plugin narraleaf.sidechat is not enabled.");
    });

    it("gives up after a model that never stops calling tools", async () => {
        const { provider } = scriptedProvider([turn([call("c1", "story_show")], "tool_use")]);
        const { tools, calls } = makeTools();
        const views: { state: string }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push({ state: view.state }), titleOf: name => name });
        expect(calls).toHaveLength(60);
        expect(views.at(-1)?.state).toBe("failed");
    });

    it("names each tool on its card with the title the host gave", async () => {
        const { provider } = scriptedProvider([turn([call("c1", "story_show")], "tool_use"), turn([text("Done.")])]);
        const { tools } = makeTools();
        let last: { id: string; title: string }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => { last = view.tools.map(tool => ({ id: tool.id, title: tool.title })); }, titleOf: name => (name === "story_show" ? "Read a scene" : name) });
        // The view is published many times as a turn progresses; the last one is what the panel shows.
        expect(last).toEqual([{ id: "c1", title: "Read a scene" }]);
    });

    it("shows it is working until the model shows something, and keeps what it thinks", async () => {
        const provider: SidechatProvider = {
            async stream(_request, onEvent) {
                onEvent({ type: "thinking", text: "Look first." });
                onEvent({ type: "thinking", text: " Then answer." });
                onEvent({ type: "text", text: "Done." });
                return turn([text("Done.")]);
            },
        };
        const { tools } = makeTools();
        const views: { state: string; pending: boolean; thinking: string; text: string }[] = [];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages: [],
            text: "go",
            signal: new AbortController().signal,
            onView: view => views.push({ state: view.state, pending: view.pending, thinking: view.thinking, text: view.text }),
            titleOf: name => name,
        });
        expect(views[0]).toMatchObject({ state: "streaming", pending: true, thinking: "", text: "" });
        expect(views.find(view => view.thinking === "Look first.")).toMatchObject({ pending: true });
        expect(views.find(view => view.thinking === "Look first. Then answer.")).toMatchObject({ pending: true, text: "" });
        expect(views.find(view => view.text === "Done.")).toMatchObject({ pending: false });
        expect(views.at(-1)).toMatchObject({ state: "done", pending: false, thinking: "Look first. Then answer.", text: "Done." });
    });

    it("keeps the thinking of each step apart and says it is working again for the next one", async () => {
        let step = 0;
        const provider: SidechatProvider = {
            async stream(_request, onEvent) {
                step += 1;
                if (step === 1) {
                    onEvent({ type: "thinking", text: "Need the scene." });
                    onEvent({ type: "tool_call", id: "c1", name: "story_show", args: {} });
                    return turn([call("c1", "story_show")], "tool_use");
                }
                onEvent({ type: "thinking", text: "Now answer." });
                onEvent({ type: "text", text: "Done." });
                return turn([text("Done.")]);
            },
        };
        const { tools } = makeTools();
        const views: { pending: boolean; thinking: string; tools: { state: string }[] }[] = [];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages: [],
            text: "go",
            signal: new AbortController().signal,
            onView: view => views.push({ pending: view.pending, thinking: view.thinking, tools: view.tools.map(tool => ({ state: tool.state })) }),
            titleOf: name => name,
        });
        expect(views.some(view => view.pending && view.tools[0]?.state === "done" && view.thinking === "Need the scene.")).toBe(true);
        expect(views.at(-1)?.thinking).toBe("Need the scene.\n\nNow answer.");
    });

    it("has no thinking when the model returned none", async () => {
        const { provider } = scriptedProvider([turn([text("All done.")])]);
        const { tools } = makeTools();
        const views: string[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: view => views.push(view.thinking), titleOf: name => name });
        expect(views.at(-1)).toBe("");
    });

    it("records how long the exchange ran when the turn ends", async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(10_000);
            const provider: SidechatProvider = {
                async stream(_request, onEvent) {
                    onEvent({ type: "thinking", text: "Look." });
                    vi.setSystemTime(11_500);
                    onEvent({ type: "text", text: "Done." });
                    return turn([text("Done.")]);
                },
            };
            const { tools } = makeTools();
            const views: { state: string; durationMs?: number }[] = [];
            await runExchange({
                protocol: "openai",
                provider,
                tools,
                messages: [],
                text: "go",
                startedAt: 10_000,
                signal: new AbortController().signal,
                onView: view => views.push({ state: view.state, durationMs: view.durationMs }),
                titleOf: name => name,
            });
            expect(views.find(view => view.state === "streaming")?.durationMs).toBeUndefined();
            expect(views.at(-1)).toEqual({ state: "done", durationMs: 1500 });
        } finally {
            vi.useRealTimers();
        }
    });

    it("says what it is doing as the turn moves from thinking to a tool and back to answering", async () => {
        let step = 0;
        const provider: SidechatProvider = {
            async stream(_request, onEvent) {
                step += 1;
                if (step === 1) {
                    onEvent({ type: "thinking", text: "Need the scene." });
                    onEvent({ type: "tool_call", id: "c1", name: "story_show", args: {} });
                    return turn([call("c1", "story_show")], "tool_use");
                }
                onEvent({ type: "thinking", text: "Now answer." });
                onEvent({ type: "text", text: "Done." });
                return turn([text("Done.")]);
            },
        };
        const { tools } = makeTools();
        const activities: SidechatActivity[] = [];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages: [],
            text: "go",
            signal: new AbortController().signal,
            onView: view => {
                if (activities.at(-1) !== view.activity) {
                    activities.push(view.activity);
                }
            },
            titleOf: name => name,
        });
        expect(activities).toEqual(["thinking", "calling", "reading", "thinking", "replying"]);
    });

    it("calls a running tool reading, writing, playing or calling by what it does", async () => {
        const listed: PluginAgentToolSummary[] = [
            { ...TOOLS[0], name: "story_show", title: "Read a scene" },
            { ...TOOLS[1], name: "story_apply", title: "Write a scene" },
            { ...TOOLS[0], name: "playtest_click", title: "Click in the game", drivesGame: true },
            { ...TOOLS[0], name: "agent_status", title: "Studio status" },
        ];
        const activityWhileRunning = async (name: string): Promise<SidechatActivity | undefined> => {
            let step = 0;
            const provider: SidechatProvider = {
                async stream(_request, onEvent) {
                    step += 1;
                    if (step === 1) {
                        onEvent({ type: "tool_call", id: "c1", name, args: {} });
                        return turn([call("c1", name)], "tool_use");
                    }
                    return turn([text("Done.")]);
                },
            };
            const { tools } = makeTools({}, listed);
            let seen: SidechatActivity | undefined;
            await runExchange({
                protocol: "openai",
                provider,
                tools,
                messages: [],
                text: "go",
                signal: new AbortController().signal,
                onView: view => {
                    if (view.tools.some(tool => tool.state === "running")) {
                        seen = view.activity;
                    }
                },
                titleOf: name => name,
            });
            return seen;
        };
        expect(await activityWhileRunning("story_show")).toBe("reading");
        expect(await activityWhileRunning("story_apply")).toBe("writing");
        expect(await activityWhileRunning("playtest_click")).toBe("playing");
        expect(await activityWhileRunning("agent_status")).toBe("calling");
        expect(await activityWhileRunning("mystery_tool")).toBe("calling");
    });
});

describe("the abort signal", () => {
    it("is the one the provider was handed", async () => {
        const controller = new AbortController();
        const { provider, signals } = scriptedProvider([turn([text("ok")])]);
        const { tools } = makeTools();
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: controller.signal, onView: () => undefined, titleOf: name => name });
        expect(signals[0]).toBe(controller.signal);
    });

    it("marks a provider that threw because of it as stopped", async () => {
        const controller = new AbortController();
        const provider: SidechatProvider = {
            async stream(_request, _onEvent, signal) {
                controller.abort();
                expect(signal.aborted).toBe(true);
                throw new SidechatError("aborted", "");
            },
        };
        const { tools } = makeTools();
        const views: { state: string }[] = [];
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: controller.signal, onView: view => views.push({ state: view.state }), titleOf: name => name });
        expect(views.at(-1)?.state).toBe("stopped");
    });
});

describe("nothing the loop does", () => {
    it("reaches the host's cancel on its own; stopping is the session's call", async () => {
        const spy = vi.fn();
        const { provider } = scriptedProvider([turn([text("ok")])]);
        const tools: ToolsBridge = { list: async () => ({ success: true, data: { tools: TOOLS } }), call: async () => ({ success: true, data: { ok: true, content: [] } }), cancel: async () => { spy(); } };
        await runExchange({ protocol: "openai", provider, tools, messages: [], text: "go", signal: new AbortController().signal, onView: () => undefined, titleOf: name => name });
        expect(spy).not.toHaveBeenCalled();
    });
});

describe("a write approval card", () => {
    it("publishes the pending approval, lets the tool wait, and hands a correction back to the model", async () => {
        const { provider, requests } = scriptedProvider([
            turn([call("c1", "story_apply", { source: "hallway" })], "tool_use"),
            turn([text("Revised.")]),
        ]);
        const callControl: { resolve: ((value: { success: true; data: AgentCallResult }) => void) | null } = { resolve: null };
        const approvalBridge: { handler: ((request: PluginAgentApprovalRequest) => void) | null } = { handler: null };
        const cancel = vi.fn();
        const request: PluginAgentApprovalRequest = {
            approvalId: "approval-1",
            pluginId: "narraleaf.sidechat",
            tool: "story_apply",
            title: "Write a scene",
            project: "game",
            summary: "source: hallway",
            detail: "source:\nhallway",
        };
        const tools: ToolsBridge = {
            list: async () => ({ success: true, data: { tools: TOOLS } }),
            onApproval: handler => {
                approvalBridge.handler = handler;
                return { cancel };
            },
            call: async () => {
                approvalBridge.handler?.(request);
                return new Promise(resolve => {
                    callControl.resolve = resolve;
                });
            },
            cancel: async () => undefined,
        };
        const views: { state: string; tools: { state: string; approval?: unknown }[] }[] = [];
        const messages: SidechatMessage[] = [];
        const running = runExchange({
            protocol: "openai",
            provider,
            tools,
            messages,
            text: "go",
            signal: new AbortController().signal,
            onView: view => views.push({ state: view.state, tools: view.tools.map(tool => ({ state: tool.state, approval: tool.approval })) }),
            titleOf: name => name,
        });
        await vi.waitFor(() => expect(views.some(view => view.tools.some(tool => tool.state === "awaiting_approval"))).toBe(true));
        const pending = views.find(view => view.tools.some(tool => tool.state === "awaiting_approval"))!;
        expect(pending.tools[0].approval).toEqual(request);
        callControl.resolve!({
            success: true,
            data: {
                ok: false,
                error: {
                    code: "declined",
                    message: "The author did not approve story_apply and asked for a correction. Nothing was changed.\nAuthor's correction: keep the ending.",
                    hint: "Understand the author's correction, revise the proposed tool call to address it, and request approval again.",
                },
            },
        });
        await running;
        expect(views.at(-1)?.tools[0]).toMatchObject({ state: "failed" });
        const tool = requests[1].messages.find(message => message.role === "tool");
        expect(tool && tool.role === "tool" && tool.results[0].content[0]).toEqual({
            type: "text",
            text: "declined: The author did not approve story_apply and asked for a correction. Nothing was changed.\nAuthor's correction: keep the ending.\nHint: Understand the author's correction, revise the proposed tool call to address it, and request approval again.",
        });
        expect(cancel).toHaveBeenCalledTimes(1);
    });
});

describe("a model without image input", () => {
    it("omits image parts from tool results and tells the model they were left out", async () => {
        const { provider, requests } = scriptedProvider([
            turn([call("c1", "story_show")], "tool_use"),
            turn([text("Looked without the image.")]),
        ]);
        const { tools } = makeTools({
            story_show: { ok: true, content: [{ type: "text", text: "shot" }, { type: "image", mimeType: "image/png", data: "AAAA" }] },
        });
        const messages: SidechatMessage[] = [];
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages,
            text: "go",
            signal: new AbortController().signal,
            onView: () => undefined,
            titleOf: name => name,
            supportsImage: false,
        });
        const tool = requests[1].messages.find(message => message.role === "tool");
        expect(tool && tool.role === "tool" && tool.results[0].content).toEqual([
            { type: "text", text: "shot" },
            { type: "text", text: "[1 image omitted because the selected model does not support image input.]" },
        ]);
    });

    it("also omits images already in the conversation when sending", () => {
        const sent = messagesForRequest([
            {
                role: "tool",
                results: [{ callId: "c1", name: "ui_screenshot", isError: false, content: [{ type: "image", mimeType: "image/png", data: "AAAA" }] }],
            },
        ], false);
        const first = sent[0];
        expect(first && first.role === "tool" && first.results[0].content).toEqual([
            { type: "text", text: "[1 image omitted because the selected model does not support image input.]" },
        ]);
    });

    it("omits the author's images when the selected model cannot see images", () => {
        const notes: SidechatUserAttachment = {
            kind: "file",
            name: "notes.txt",
            mimeType: "text/plain",
            content: "keep me",
            size: 7,
        };
        const sent = messagesForRequest([{
            role: "user",
            text: "look",
            attachments: [{
                kind: "image",
                name: "shot.png",
                mimeType: "image/png",
                content: "AAAA",
                size: 4,
            }, notes],
        }], false);
        expect(sent[0]).toEqual({
            role: "user",
            text: "look\n\n[1 image omitted because the selected model does not support image input.]",
            attachments: [notes],
        });
    });

    it("keeps the four most recent author images and still names the omitted ones", () => {
        const messages: SidechatMessage[] = Array.from({ length: 6 }, (_, index) => ({
            role: "user" as const,
            text: `message ${index}`,
            attachments: [{
                kind: "image" as const,
                name: `shot-${index}.png`,
                mimeType: "image/png",
                content: String(index),
                size: 1,
            }],
        }));
        const sent = messagesForRequest(messages);
        const images = sent.flatMap(message => message.role === "user"
            ? (message.attachments ?? []).filter(attachment => attachment.kind === "image").map(attachment => attachment.content)
            : []);
        expect(images).toEqual(["2", "3", "4", "5"]);
        expect(sent[0]).toMatchObject({
            role: "user",
            text: expect.stringContaining("1 earlier image left out"),
        });
        expect(sent[1]).toMatchObject({
            role: "user",
            text: expect.stringContaining("1 earlier image left out"),
        });
        expect(sent[0].role === "user" && sent[0].attachments).toBeUndefined();
    });
});

describe("completed turn edit data", () => {
    it("keeps the changed story and scene names from a successful write", async () => {
        const { provider } = scriptedProvider([
            turn([call("c1", "story_apply", { source: "#scene hallway" })], "tool_use"),
            turn([text("Updated the hallway.")]),
        ]);
        const { tools } = makeTools({
            story_apply: {
                ok: true,
                content: [{ type: "text", text: "written" }],
                structured: {
                    story: { id: "st1", name: "Starfall" },
                    scene: { id: "sc1", name: "Hallway" },
                    written: true,
                },
            },
        });
        let last: SidechatTurnView | undefined;
        await runExchange({
            protocol: "openai",
            provider,
            tools,
            messages: [],
            text: "go",
            signal: new AbortController().signal,
            onView: view => { last = view; },
            titleOf: name => name,
        });
        expect(last?.tools[0]?.targets).toEqual(["Starfall / Hallway"]);
    });

    it("extracts entity names and falls back to args, then the tool title", () => {
        expect(modifiedTargets({
            surface: { id: "p1", name: "Title page" },
            character: { id: "c1", name: "Mei" },
        }, undefined, "Edit")).toEqual(["Title page", "Mei"]);
        expect(modifiedTargets(undefined, { scene: "Hallway" }, "Write a scene")).toEqual(["Hallway"]);
        expect(modifiedTargets(undefined, undefined, "Write a scene")).toEqual(["Write a scene"]);
        expect(modifiedTargets({ dryRun: true, story: { name: "Starfall" } }, undefined, "Write a scene")).toEqual([]);
    });
});
