/**
 * One conversation with a model, and the tool calls it makes along the way.
 *
 * The loop is Studio's own: every tool call goes to `app.privileged.agent.tools.call`, which main
 * carries through the same `AgentManager.callTool` an outside agent's goes through. A write is put
 * to the author in Studio's own window before it runs, so a turn can pause for a person and the
 * plugin can take the question back.
 *
 * What is kept out of the model's context is decided here, by one rule per kind of thing:
 *
 * - **Tool schemas** are sent every turn. They are the largest fixed cost of a turn and cannot be
 *   trimmed, so the system prompt stays short and the guide stays a tool call away.
 * - **Old tool results** are replaced by a stub that says how to read them again. A scene the agent
 *   read ten turns ago is still on disk, and re-reading it costs a tool call, not a turn of context.
 * - **Images** are kept for the most recent two only. A screenshot the model looked at long ago
 *   describes a page that has since changed.
 * - **The author's own messages** are never dropped. They are the shortest part of a conversation
 *   and the only part that is not recoverable by calling a tool again.
 *
 * Comments in English per project convention.
 */

import type { AgentCallResult, AgentContent, PluginAgentToolSummary } from "narraleaf-studio/plugin";
import {
    SidechatError,
    type SidechatMessage,
    type SidechatPart,
    type SidechatProtocol,
    type SidechatProvider,
    type SidechatToolContent,
    type SidechatToolResult,
    type SidechatTurn,
    type SidechatUsage,
} from "./providers";

/** How many tool results at the end of the conversation are sent as they are. */
const RECENT_RESULTS_KEPT = 8;

/** A tool result longer than this is cut, whether it is recent or not. */
const RESULT_TEXT_MAX = 60_000;

/** How many images stay in the context. */
const IMAGES_KEPT = 2;

/** How many assistant turns may be dropped before the loop stops. A runaway model ends here. */
const MAX_TURNS = 60;

/** What the conversation looks like to the panel while it runs. */
export type SidechatToolState = "running" | "done" | "failed";

export type SidechatToolCall = {
    id: string;
    name: string;
    title: string;
    state: SidechatToolState;
    /** The refusal's code, when the tool refused. */
    code?: string;
    /** The refusal's sentence, when the tool refused. */
    message?: string;
};

/**
 * What the model is doing right now, which the panel shows in words beside the elapsed time.
 * Reading and writing come from the tool's own flags, playing from the game tools; calling is an
 * auxiliary tool (status, guide, checks), a tool the table does not classify, or a tool call whose
 * arguments are still streaming.
 */
export type SidechatActivity = "thinking" | "reading" | "writing" | "playing" | "calling" | "replying";

export const SIDECHAT_ACTIVITIES: readonly SidechatActivity[] = [
    "thinking",
    "reading",
    "writing",
    "playing",
    "calling",
    "replying",
];

/** Tools that neither read project content nor change it, so the author is told a tool is running. */
const GENERIC_TOOLS = new Set([
    "agent_status",
    "agent_guide",
    "request_folder_access",
    "project_info",
    "project_open",
    "project_create",
    "editor_lock",
    "editor_unlock",
    "lint",
    "test",
    "build",
]);

export type SidechatTurnView = {
    id: string;
    text: string;
    /** The model's own reasoning, when it returned any. Empty when it does not think out loud. */
    thinking: string;
    tools: SidechatToolCall[];
    state: "streaming" | "done" | "stopped" | "failed";
    /** Waiting for the model to show something: nothing of this step has arrived yet. */
    pending: boolean;
    /** What the model is doing now. */
    activity: SidechatActivity;
    /** How long the exchange ran, set when the turn ends. */
    durationMs?: number;
    error?: SidechatError;
    usage?: SidechatUsage;
};

/** The activity a running tool calls for, from the tool table's own flags. */
function activityForTool(tool: PluginAgentToolSummary | undefined): SidechatActivity {
    if (!tool) {
        return "calling";
    }
    if (GENERIC_TOOLS.has(tool.name)) {
        return "calling";
    }
    if (tool.drivesGame) {
        return "playing";
    }
    if (tool.write) {
        return "writing";
    }
    return "reading";
}

export type ConversationListener = (view: SidechatTurnView) => void;

/** The host half of `app.privileged.agent.tools`, as the loop needs it. */
export type ToolsBridge = {
    list(): Promise<{ success: boolean; data?: { tools: PluginAgentToolSummary[] }; error?: string }>;
    call(call: { name: string; args?: Record<string, unknown> }): Promise<{ success: boolean; data?: AgentCallResult; error?: string }>;
    cancel(): Promise<unknown>;
};

const SYSTEM_PROMPT = [
    "You are working inside NarraLeaf Studio, a visual-novel editor, on the project the author has open.",
    "Your edits land live in the editor the author is watching; each write is one undo step for them, except project settings, the palette, renaming a scene or choosing the entry scene, and importing or generating assets, which have no undo in Studio's own editors either.",
    "Start by calling agent_status, then read the `workflow` chapter with agent_guide before you change anything.",
    "Read before you write: the show tools return a revision that every write must carry back.",
    "A tool that changes the project is shown to the author in a Studio window before it runs. If the author declines, nothing was changed: ask what they would prefer, or continue with tools that do not change the project.",
    "Say what you are about to do in a sentence before a change, and say what you did after it, in the author's language.",
].join(" ");

/** The tool result as the model reads it, in the shapes a provider adapter turns back into its own. */
function toolResultContent(content: AgentContent[]): SidechatToolContent[] {
    return content.map(piece => piece.type === "text"
        ? { type: "text" as const, text: piece.text }
        : { type: "image" as const, mimeType: piece.mimeType, data: piece.data });
}

function cut(text: string, limit: number, what: string): string {
    return text.length <= limit ? text : `${text.slice(0, limit)}\n\n[${what} continues for ${text.length - limit} more characters, which were left out. Call the tool again with a narrower request to read the rest.]`;
}

function stubFor(result: SidechatToolResult): SidechatToolResult {
    return {
        callId: result.callId,
        name: result.name,
        isError: result.isError,
        content: [{
            type: "text",
            text: result.isError
                ? `[The answer to this call was left out to keep the conversation short. Call ${result.name} again if you still need it.]`
                : `[The result of ${result.name} was left out to keep the conversation short. It was ${result.content.length} part(s). Call ${result.name} again if you still need it.]`,
        }],
    };
}

function elideOldResults(messages: readonly SidechatMessage[]): SidechatMessage[] {
    let seenResults = 0;
    const total = messages.reduce((count, message) => count + (message.role === "tool" ? 1 : 0), 0);
    const keepFrom = Math.max(0, total - RECENT_RESULTS_KEPT);
    return messages.map(message => {
        if (message.role !== "tool") {
            return message;
        }
        const keep = seenResults >= keepFrom;
        seenResults += 1;
        return keep ? message : { role: "tool", results: message.results.map(stubFor) };
    });
}

function capImages(messages: readonly SidechatMessage[]): SidechatMessage[] {
    let images = 0;
    for (const message of messages) {
        if (message.role === "tool") {
            images += message.results.reduce((count, result) => count + result.content.filter(piece => piece.type === "image").length, 0);
        }
    }
    let toDrop = Math.max(0, images - IMAGES_KEPT);
    return messages.map(message => {
        if (message.role !== "tool" || toDrop === 0) {
            return message;
        }
        return {
            role: "tool",
            results: message.results.map(result => ({
                ...result,
                content: result.content.map(piece => {
                    if (piece.type === "image" && toDrop > 0) {
                        toDrop -= 1;
                        return { type: "text" as const, text: "[A screenshot was left out to keep the conversation short. Take another if you need to see the page as it is now.]" };
                    }
                    return piece;
                }),
            })),
        };
    });
}

function capResultText(messages: readonly SidechatMessage[]): SidechatMessage[] {
    return messages.map(message => message.role === "tool"
        ? {
            role: "tool",
            results: message.results.map(result => ({
                ...result,
                content: result.content.map(piece => piece.type === "text"
                    ? { type: "text", text: cut(piece.text, RESULT_TEXT_MAX, `The result of ${result.name}`) }
                    : piece),
            })),
        }
        : message);
}

/** The conversation as it is sent: the author's messages whole, old results as stubs, images capped. */
export function messagesForRequest(messages: readonly SidechatMessage[]): SidechatMessage[] {
    return capImages(capResultText(elideOldResults(messages)));
}

function lastText(parts: readonly SidechatPart[]): string {
    return parts.filter((part): part is { type: "text"; text: string } => part.type === "text").map(part => part.text).join("");
}

let turnCounter = 0;

/**
 * Run one exchange: send the author's message, let the model call tools until it stops, and report
 * every step to `onView`. Resolves when the model is done, the author stopped it, or it failed.
 */
export async function runExchange(options: {
    protocol: SidechatProtocol;
    provider: SidechatProvider;
    tools: ToolsBridge;
    messages: SidechatMessage[];
    text: string;
    signal: AbortSignal;
    onView: (view: SidechatTurnView) => void;
    titleOf: (name: string) => string;
    /**
     * The id this turn's view is known by. The session passes one from its own counter, which
     * survives a restart with the conversation it saved; a caller that does not gets the next id
     * of this run's counter.
     */
    id?: string;
    /**
     * When the author sent the message, so the recorded duration matches the timer the panel
     * showed. A caller that does not pass one starts counting when the exchange begins.
     */
    startedAt?: number;
}): Promise<void> {
    const { protocol, provider, tools, messages, signal, onView, titleOf } = options;
    const startedAt = options.startedAt ?? Date.now();
    messages.push({ role: "user", text: options.text });
    turnCounter += 1;
    const view: SidechatTurnView = {
        id: options.id ?? `turn-${turnCounter}`,
        text: "",
        thinking: "",
        tools: [],
        state: "streaming",
        pending: true,
        activity: "thinking",
    };
    const publish = () => {
        if (view.state !== "streaming" && view.durationMs === undefined) {
            view.durationMs = Math.max(0, Date.now() - startedAt);
        }
        onView({ ...view, tools: view.tools.map(tool => ({ ...tool })) });
    };
    publish();

    let listed = await tools.list();
    if (!listed.success || !listed.data) {
        view.state = "failed";
        view.pending = false;
        view.error = new SidechatError("host", listed.error ?? "Studio refused the request");
        publish();
        return;
    }
    const summaries = listed.data.tools;
    const summariesByName = new Map(summaries.map(tool => [tool.name, tool]));

    for (let turn = 0; turn < MAX_TURNS; turn += 1) {
        if (signal.aborted) {
            view.state = "stopped";
            view.pending = false;
            publish();
            return;
        }
        if (turn > 0) {
            view.pending = true;
            view.activity = "thinking";
            publish();
        }
        let stepThinkingStarted = false;
        let answer: SidechatTurn;
        try {
            answer = await provider.stream(
                { system: SYSTEM_PROMPT, messages: messagesForRequest(messages), tools: summaries },
                event => {
                    if (event.type === "text") {
                        view.pending = false;
                        view.activity = "replying";
                        view.text += event.text;
                    } else if (event.type === "thinking") {
                        view.activity = "thinking";
                        if (!stepThinkingStarted) {
                            stepThinkingStarted = true;
                            if (view.thinking !== "") {
                                view.thinking = view.thinking.replace(/\n+$/, "") + "\n\n";
                            }
                        }
                        view.thinking += event.text;
                    } else if (event.type === "tool_call") {
                        view.pending = false;
                        view.activity = "calling";
                        view.tools.push({ id: event.id, name: event.name, title: titleOf(event.name), state: "running" });
                    } else {
                        view.usage = event.usage;
                    }
                    publish();
                },
                signal,
            );
            view.pending = false;
        } catch (error) {
            view.pending = false;
            if (signal.aborted) {
                view.state = "stopped";
            } else {
                view.state = "failed";
                view.error = error instanceof SidechatError ? error : new SidechatError("generic", error instanceof Error ? error.message : String(error));
            }
            publish();
            return;
        }

        messages.push({ role: "assistant", protocol, parts: answer.parts, raw: answer.raw });
        view.usage = answer.usage;
        const calls = answer.parts.filter((part): part is { type: "tool_call"; id: string; name: string; args: Record<string, unknown> } => part.type === "tool_call");
        if (answer.stop === "max_tokens" && calls.length > 0) {
            // A call cut off by the output ceiling parses as a shorter call; it is not one.
            for (const call of view.tools.filter(tool => tool.state === "running")) {
                call.state = "failed";
                call.message = "The model stopped before it finished writing this call, so it was not run.";
            }
            view.state = "failed";
            view.error = new SidechatError("generic", "The model stopped before it finished writing its answer. Send the message again.");
            publish();
            return;
        }
        if (answer.stop === "refusal") {
            view.state = "failed";
            view.error = new SidechatError("generic", "The model declined to answer.");
            publish();
            return;
        }
        if (calls.length === 0) {
            view.text = lastText(answer.parts) || view.text;
            view.state = "done";
            publish();
            return;
        }

        const results: SidechatToolResult[] = [];
        for (const call of calls) {
            const shown = view.tools.find(tool => tool.id === call.id && tool.state === "running");
            if (signal.aborted) {
                view.state = "stopped";
                view.pending = false;
                publish();
                return;
            }
            view.activity = activityForTool(summariesByName.get(call.name));
            publish();
            const answered = await tools.call({ name: call.name, args: call.args });
            if (!answered.success || !answered.data) {
                if (shown) {
                    shown.state = "failed";
                    shown.message = answered.error ?? "Studio refused the request";
                }
                view.state = "failed";
                view.error = new SidechatError("host", answered.error ?? "Studio refused the request");
                publish();
                return;
            }
            const result = answered.data;
            if (shown) {
                shown.state = result.ok ? "done" : "failed";
                if (!result.ok) {
                    shown.code = result.error.code;
                    shown.message = result.error.message;
                }
            }
            publish();
            results.push({
                callId: call.id,
                name: call.name,
                isError: !result.ok,
                content: result.ok
                    ? toolResultContent(result.content)
                    : [{ type: "text", text: `${result.error.code}: ${result.error.message}${result.error.hint ? `\nHint: ${result.error.hint}` : ""}` }],
            });
        }
        messages.push({ role: "tool", results });
    }

    view.state = "failed";
    view.pending = false;
    view.error = new SidechatError("generic", `The model called tools ${MAX_TURNS} times without finishing.`);
    publish();
}
