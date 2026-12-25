/**
 * One conversation with a model, and the tool calls it makes along the way.
 *
 * The loop is Studio's own: every tool call goes to `app.privileged.agent.tools.call`, which main
 * carries through the same `AgentManager.callTool` an outside agent's goes through. A write is put
 * to the author in Studio's own window before it runs, so a turn can pause for a person and the
 * plugin can take the question back.
 *
 * ## What the model is sent only grows
 *
 * A request repeats the one before it and adds to the end. Current Claude models sign their thinking
 * together with everything that came before it and refuse a request in which that has changed; every
 * provider's prompt cache is lost the same way. So nothing is trimmed on the way out. When the
 * conversation outgrows its budget it is condensed once, in place, far enough that the next steps
 * add to it again, by one rule per kind of thing:
 *
 * - **Tool schemas** are sent every turn. They are the largest fixed cost of a turn and cannot be
 *   trimmed, so the system prompt stays short and the guide stays a tool call away.
 * - **Old tool results** are replaced by a stub that says how to read them again. A scene the agent
 *   read ten turns ago is still on disk, and re-reading it costs a tool call, not a turn of context.
 * - **Tool images** keep the most recent two. A screenshot the model looked at long ago describes a
 *   page that has since changed. The author's attached images keep the four most recent, while
 *   their files and words stay.
 * - **The author's own messages** are never dropped. They are the shortest part of a conversation
 *   and the only part that is not recoverable by calling a tool again.
 *
 * Comments in English per project convention.
 */

import type { AgentCallResult, AgentContent, PluginAgentApprovalNotice, PluginAgentToolSummary } from "narraleaf-studio/plugin";
import { MAX_MESSAGE_IMAGES } from "./attachments";
import {
    DEFAULT_CONTEXT_LENGTH,
    SidechatError,
    withoutThinking,
    type SidechatMessage,
    type SidechatPart,
    type SidechatProtocol,
    type SidechatProvider,
    type SidechatToolContent,
    type SidechatToolResult,
    type SidechatTurn,
    type SidechatUsage,
    type SidechatUserAttachment,
    type SidechatUserReference,
} from "./providers";

/** How many rounds of tool results condensing leaves as they are, tried in turn until it is enough. */
const RECENT_RESULTS_KEPT = [8, 4, 2, 1] as const;

/** How much of the model's context the conversation may fill before it is condensed. */
const CONTEXT_SHARE = 0.6;

/** The most tokens a conversation grows to, however large the model's context: each step pays for all of it. */
const HISTORY_TOKENS_MAX = 150_000;

/** How many images of either kind, and how much image data, the conversation may hold before it is condensed. */
const IMAGES_MAX = 8;
const IMAGE_DATA_MAX = 8 * 1024 * 1024;

/** About what one image costs, whatever its file weighs. */
const IMAGE_TOKENS = 1_600;

/** A tool result longer than this is cut, whether it is recent or not. */
const RESULT_TEXT_MAX = 60_000;

/** How many tool-result screenshots condensing leaves. */
const TOOL_IMAGES_KEPT = 2;

/** How many assistant turns may be dropped before the loop stops. A runaway model ends here. */
const MAX_TURNS = 60;

/** What the conversation looks like to the panel while it runs. */
export type SidechatToolState = "running" | "awaiting_approval" | "done" | "failed";

export type SidechatToolCall = {
    id: string;
    name: string;
    title: string;
    state: SidechatToolState;
    /** The refusal's code, when the tool refused. */
    code?: string;
    /** The refusal's sentence, when the tool refused. */
    message?: string;
    /** Human-readable resource names a successful write changed, for the turn's edited-items card. */
    targets?: string[];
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

const TARGET_KEYS = [
    "surface",
    "page",
    "component",
    "character",
    "asset",
    "blueprint",
    "language",
    "test",
    "group",
    "folder",
    "track",
    "variable",
    "widget",
    "voice",
] as const;

const TARGET_COLLECTION_KEYS = [
    "surfaces",
    "pages",
    "components",
    "characters",
    "assets",
    "blueprints",
    "languages",
    "tests",
    "groups",
    "folders",
    "tracks",
    "variables",
    "widgets",
    "voices",
    "scenes",
] as const;

function targetName(value: unknown): string {
    if (typeof value === "string") {
        return value.trim();
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return "";
    }
    const record = value as Record<string, unknown>;
    if (typeof record.name === "string") {
        return record.name.trim();
    }
    if (typeof record.title === "string") {
        return record.title.trim();
    }
    return "";
}

function targetNames(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value.map(targetName).filter(name => name !== "");
    }
    const name = targetName(value);
    return name === "" ? [] : [name];
}

/**
 * The resource names the edited-items card shows for one successful write.
 *
 * Tools return their own structured answers, and most of the built-in writers name a story/scene,
 * page, character or asset there. Anything without a recognizable name falls back to the tool's
 * own title, so every successful write still leaves a readable row.
 */
export function modifiedTargets(
    structured: Record<string, unknown> | undefined,
    args: Record<string, unknown> | undefined,
    fallback: string,
): string[] {
    if (structured?.dryRun === true || structured?.written === false || structured?.written === 0) {
        return [];
    }
    const names: string[] = [];
    const add = (name: string) => {
        const clean = name.trim();
        if (clean !== "" && !names.includes(clean) && names.length < 24) {
            names.push(clean);
        }
    };
    const story = targetName(structured?.story);
    const scene = targetName(structured?.scene);
    if (story !== "" && scene !== "") {
        add(`${story} / ${scene}`);
    } else if (story !== "") {
        add(story);
    } else if (scene !== "") {
        add(scene);
    }
    if (structured) {
        for (const key of TARGET_KEYS) {
            for (const name of targetNames(structured[key])) {
                add(name);
            }
        }
        for (const key of TARGET_COLLECTION_KEYS) {
            for (const name of targetNames(structured[key])) {
                add(name);
            }
        }
        if (names.length === 0) {
            const top = targetName(structured);
            if (top !== "") {
                add(top);
            }
        }
    }
    if (names.length === 0 && args) {
        const argStory = targetName(args.story);
        const argScene = targetName(args.scene);
        if (argStory !== "" && argScene !== "") {
            add(`${argStory} / ${argScene}`);
        } else if (argStory !== "") {
            add(argStory);
        } else if (argScene !== "") {
            add(argScene);
        }
        for (const key of TARGET_KEYS) {
            for (const name of targetNames(args[key])) {
                add(name);
            }
        }
    }
    if (names.length === 0 && fallback.trim() !== "") {
        add(fallback);
    }
    return names;
}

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
    /** Main is asking the author about a call in its own window. Nothing here answers it. */
    onAwaitingApproval?(handler: (notice: PluginAgentApprovalNotice) => void): { cancel(): void };
};

const SYSTEM_PROMPT = [
    "You are working inside NarraLeaf Studio, a visual-novel editor, on the project the author has open.",
    "Your edits land live in the editor the author is watching. Each write inside the project is one undo step, except project settings, the palette, renaming a scene or choosing the entry scene, and importing or generating assets. In a team project, only project settings lack undo.",
    "At the start of a conversation, call `agent_status`. Before you change anything, read the `workflow` chapter with `agent_guide`.",
    "Questions, brainstorming, and inspection are read-only unless the author clearly asks for a change. Use read tools when the answer depends on the project's current state, and always read the relevant current state before proposing an edit.",
    "The author may quote project locations. A [Referenced ...] block is a locator, not the current contents; use the matching read tool to inspect it when needed.",
    "For scene, page, and blueprint writes, read with `story_show`, `ui_show`, or `blueprint_show` first and pass the returned `revision` as `baseRevision`. If a write fails with `stale_revision`, re-read with the matching show tool, redo the edit on the new text while preserving the author's changes, and submit a new write for approval. Never resend the stale text.",
    "When a write requires approval, a project-changing tool is put to the author in a Studio window before it runs. If the author declines, nothing was changed: ask what they would prefer, or continue with tools that do not change the project. If the author gives a correction instead, nothing was changed: understand what they said was wrong, revise the proposed tool call to address it, and request approval again.",
    "In the author's language, say in one sentence what you are about to do before a change, explicitly noting when it has no undo, and say what you did after it.",
].join("\n\n");

/** The tool result as the model reads it, in the shapes a provider adapter turns back into its own. */
function toolResultContent(content: AgentContent[]): SidechatToolContent[] {
    return content.map(piece => piece.type === "text"
        ? { type: "text" as const, text: piece.text }
        : { type: "image" as const, mimeType: piece.mimeType, data: piece.data });
}

const RESULT_CUT_TAIL = " more characters, which were left out. Call the tool again with a narrower request to read the rest.]";

function cut(text: string, limit: number, what: string): string {
    if (text.length <= limit) {
        return text;
    }
    const marker = `\n\n[${what} continues for `;
    const markerIndex = text.lastIndexOf(marker);
    if (markerIndex >= 0 && text.endsWith(RESULT_CUT_TAIL)) {
        const remaining = text.slice(markerIndex + marker.length, -RESULT_CUT_TAIL.length);
        if (/^\d+$/.test(remaining)) {
            return text;
        }
    }
    return `${text.slice(0, limit)}${marker}${text.length - limit}${RESULT_CUT_TAIL}`;
}

const LEFT_OUT = "was left out to keep the conversation short.";

function stubFor(result: SidechatToolResult): SidechatToolResult {
    const [first] = result.content;
    if (result.content.length === 1 && first.type === "text" && first.text.startsWith("[The ") && first.text.includes(LEFT_OUT)) {
        return result;
    }
    return {
        callId: result.callId,
        name: result.name,
        isError: result.isError,
        content: [{
            type: "text",
            text: result.isError
                ? `[The answer to this call ${LEFT_OUT} Call ${result.name} again if you still need it.]`
                : `[The result of ${result.name} ${LEFT_OUT} It was ${result.content.length} part(s). Call ${result.name} again if you still need it.]`,
        }],
    };
}

function elideOldResults(messages: readonly SidechatMessage[], kept: number): SidechatMessage[] {
    let seenResults = 0;
    const total = messages.reduce((count, message) => count + (message.role === "tool" ? 1 : 0), 0);
    const keepFrom = Math.max(0, total - kept);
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
    let toolImages = 0;
    let userImages = 0;
    for (const message of messages) {
        if (message.role === "tool") {
            toolImages += message.results.reduce((count, result) => count + result.content.filter(piece => piece.type === "image").length, 0);
        } else if (message.role === "user") {
            userImages += (message.attachments ?? []).filter(attachment =>
                attachment.kind === "image" && !attachment.omitted && attachment.content !== "").length;
        }
    }
    let toolToDrop = Math.max(0, toolImages - TOOL_IMAGES_KEPT);
    let userToDrop = Math.max(0, userImages - MAX_MESSAGE_IMAGES);
    return messages.map(message => {
        if (message.role === "user" && userToDrop > 0 && message.attachments) {
            const attachments = message.attachments.map((attachment): SidechatUserAttachment => {
                if (attachment.kind !== "image" || attachment.omitted || attachment.content === "" || userToDrop === 0) {
                    return attachment;
                }
                userToDrop -= 1;
                return { ...attachment, content: "", omitted: true };
            });
            return { ...message, attachments };
        }
        if (message.role !== "tool" || toolToDrop === 0) {
            return message;
        }
        return {
            role: "tool",
            results: message.results.map(result => ({
                ...result,
                content: result.content.map(piece => {
                    if (piece.type === "image" && toolToDrop > 0) {
                        toolToDrop -= 1;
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

function omitUnsupportedImages(messages: readonly SidechatMessage[]): SidechatMessage[] {
    return messages.map(message => {
        if (message.role === "user") {
            const attachments = message.attachments ?? [];
            const omitted = attachments.filter(attachment =>
                attachment.kind === "image" && !attachment.omitted && attachment.content !== "").length;
            if (omitted === 0) {
                return message;
            }
            const kept = attachments.filter(attachment =>
                !(attachment.kind === "image" && !attachment.omitted && attachment.content !== ""));
            const { attachments: _attachments, ...rest } = message;
            const note = `[${omitted} image${omitted === 1 ? "" : "s"} omitted because the selected model does not support image input.]`;
            return {
                ...rest,
                text: message.text === "" ? note : `${message.text}\n\n${note}`,
                ...(kept.length > 0 ? { attachments: kept } : {}),
            };
        }
        if (message.role !== "tool") {
            return message;
        }
        return {
            role: "tool",
            results: message.results.map(result => {
                let omitted = 0;
                const content: SidechatToolContent[] = [];
                for (const piece of result.content) {
                    if (piece.type === "image") {
                        omitted += 1;
                    } else {
                        content.push(piece);
                    }
                }
                if (omitted > 0) {
                    content.push({
                        type: "text",
                        text: `[${omitted} image${omitted === 1 ? "" : "s"} omitted because the selected model does not support image input.]`,
                    });
                }
                return { ...result, content };
            }),
        };
    });
}

/**
 * The conversation as it is sent. A pure function of each message on its own, so that a message is
 * sent the same way every time.
 */
export function messagesForRequest(messages: readonly SidechatMessage[], supportsImage = true): SidechatMessage[] {
    return capResultText(supportsImage ? messages : omitUnsupportedImages(messages));
}

/** The conversation with its old tool results and images taken out, by the rules at the top of this file. */
export function condenseHistory(messages: readonly SidechatMessage[], resultsKept: number = RECENT_RESULTS_KEPT[0]): SidechatMessage[] {
    return capImages(elideOldResults(messages, resultsKept));
}

/** The conversation condensed as little as makes it fit, or as far as it goes when nothing does. */
export function condenseToFit(messages: readonly SidechatMessage[], fits: (messages: SidechatMessage[]) => boolean): SidechatMessage[] {
    let condensed: SidechatMessage[] = [...messages];
    for (const kept of RECENT_RESULTS_KEPT) {
        condensed = condenseHistory(messages, kept);
        if (fits(condensed)) {
            break;
        }
    }
    return condensed;
}

/** About how many tokens a text costs: four Latin characters to one, one or more for a CJK character. */
function textTokens(text: string): number {
    const wide = text.replace(/[\x00-\x7f]+/g, "").length;
    return Math.ceil((text.length - wide) / 4) + wide;
}

function historySize(messages: readonly SidechatMessage[]): { tokens: number; toolImages: number; userImages: number; imageData: number } {
    const size = { tokens: 0, toolImages: 0, userImages: 0, imageData: 0 };
    for (const message of messages) {
        if (message.role === "assistant") {
            size.tokens += textTokens(JSON.stringify(message.raw ?? message.parts));
        } else if (message.role === "user") {
            size.tokens += textTokens(message.text);
            for (const attachment of message.attachments ?? []) {
                if (attachment.kind === "file") {
                    size.tokens += textTokens(attachment.content);
                } else if (attachment.content !== "") {
                    size.userImages += 1;
                    size.imageData += attachment.content.length;
                }
            }
        } else {
            for (const piece of message.results.flatMap(result => result.content)) {
                if (piece.type === "text") {
                    size.tokens += textTokens(piece.text);
                } else {
                    size.toolImages += 1;
                    size.imageData += piece.data.length;
                }
            }
        }
    }
    size.tokens += (size.toolImages + size.userImages) * IMAGE_TOKENS;
    return size;
}

/**
 * Condense the conversation in place once it outgrows its budget, to half of it: the steps after it
 * then add to the end again instead of each one taking a little more out of the middle.
 */
function keepHistoryInBudget(messages: SidechatMessage[], fixedTokens: number, contextLength: number): void {
    const budget = Math.min(contextLength * CONTEXT_SHARE, HISTORY_TOKENS_MAX);
    const size = historySize(messagesForRequest(messages));
    const within = size.tokens + fixedTokens <= budget
        && size.toolImages <= IMAGES_MAX
        && size.userImages <= IMAGES_MAX
        && size.imageData <= IMAGE_DATA_MAX;
    if (within) {
        return;
    }
    const condensed = condenseToFit(messages, candidate =>
        historySize(messagesForRequest(candidate)).tokens + fixedTokens <= budget / 2);
    messages.splice(0, messages.length, ...condensed);
}

type SidechatCall = Extract<SidechatPart, { type: "tool_call" }>;

const NOT_RUN = "This call was not run: the conversation stopped before it. Nothing was changed.";

/**
 * Every call of one step with its answer. No provider accepts a conversation in which a call has
 * none, so one that never ran is answered with that.
 */
function answeredCalls(calls: readonly SidechatCall[], results: readonly SidechatToolResult[]): SidechatToolResult[] {
    return calls.map(call => results.find(result => result.callId === call.id)
        ?? { callId: call.id, name: call.name, isError: true, content: [{ type: "text", text: NOT_RUN }] });
}

/** A conversation read back, with an answer for every call an older version stopped in the middle of. */
export function answerOpenCalls(messages: readonly SidechatMessage[]): SidechatMessage[] {
    const out: SidechatMessage[] = [];
    messages.forEach((message, index) => {
        const previous = messages[index - 1];
        const calls = previous?.role === "assistant" ? callsOf(previous.parts) : [];
        if (calls.length > 0 && message.role !== "tool") {
            out.push({ role: "tool", results: answeredCalls(calls, []) });
        }
        out.push(calls.length > 0 && message.role === "tool" && calls.some(call => !message.results.some(result => result.callId === call.id))
            ? { role: "tool", results: answeredCalls(calls, message.results) }
            : message);
    });
    const last = messages[messages.length - 1];
    const open = last?.role === "assistant" ? callsOf(last.parts) : [];
    if (open.length > 0) {
        out.push({ role: "tool", results: answeredCalls(open, []) });
    }
    return out;
}

function callsOf(parts: readonly SidechatPart[]): SidechatCall[] {
    return parts.filter((part): part is SidechatCall => part.type === "tool_call");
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
    /** Files the author attached to this message; kept with the user turn in the transcript. */
    attachments?: readonly SidechatUserAttachment[];
    /** Locations quoted into this message; kept with the user turn in the transcript. */
    references?: readonly SidechatUserReference[];
    signal: AbortSignal;
    onView: (view: SidechatTurnView) => void;
    titleOf: (name: string) => string;
    /** False omits tool-result images and tells the model they were left out. */
    supportsImage?: boolean;
    /** How many tokens the model reads at once, which decides when the conversation is condensed. */
    contextLength?: number;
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
    const supportsImage = options.supportsImage !== false;
    const startedAt = options.startedAt ?? Date.now();
    messages.push({
        role: "user",
        text: options.text,
        ...(options.attachments && options.attachments.length > 0
            ? { attachments: options.attachments.map(attachment => ({ ...attachment })) }
            : {}),
        ...(options.references && options.references.length > 0
            ? { references: options.references.map(reference => ({ ...reference })) }
            : {}),
    });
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
        onView({
            ...view,
            tools: view.tools.map(tool => ({
                ...tool,
                ...(tool.targets ? { targets: [...tool.targets] } : {}),
            })),
        });
    };
    // Main asks the author in its own window and says here only that it is asking, so the row can
    // read "waiting" instead of "running". The call's answer is still the only thing that ends it.
    const approvalSubscription = tools.onAwaitingApproval?.(notice => {
        const target = view.tools.find(tool => tool.name === notice.tool && tool.state === "running");
        if (!target) {
            return;
        }
        target.state = "awaiting_approval";
        publish();
    });
    publish();

    try {
        const listed = await tools.list();
        if (!listed.success || !listed.data) {
            view.state = "failed";
            view.pending = false;
            view.error = new SidechatError("host", listed.error ?? "Studio refused the request");
            publish();
            return;
        }
        const summaries = listed.data.tools;
        const summariesByName = new Map(summaries.map(tool => [tool.name, tool]));
        const fixedTokens = textTokens(SYSTEM_PROMPT) + textTokens(JSON.stringify(summaries));
        /** End what the panel still shows as going on: it was stopped, or never came to run. */
        const endOpenCalls = (message: string, code?: string) => {
            for (const open of view.tools.filter(tool => tool.state === "running" || tool.state === "awaiting_approval")) {
                open.state = "failed";
                open.message = message;
                if (code !== undefined) {
                    open.code = code;
                }
            }
        };

        for (let turn = 0; turn < MAX_TURNS; turn += 1) {
            if (signal.aborted) {
                endOpenCalls(NOT_RUN, "declined");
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
            keepHistoryInBudget(messages, fixedTokens, options.contextLength ?? DEFAULT_CONTEXT_LENGTH);
            let stepThinkingStarted = false;
            let answer: SidechatTurn;
            try {
                answer = await provider.stream(
                    { system: SYSTEM_PROMPT, messages: messagesForRequest(messages, supportsImage), tools: summaries },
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
                    endOpenCalls(NOT_RUN, "declined");
                } else {
                    view.state = "failed";
                    view.error = error instanceof SidechatError ? error : new SidechatError("generic", error instanceof Error ? error.message : String(error));
                }
                publish();
                return;
            }

            if (answer.thinkingRefused) {
                // The provider took the conversation only without the thinking in it, and what it
                // thinks from here on is signed for the conversation without it.
                messages.splice(0, messages.length, ...withoutThinking(messages));
            }
            messages.push({ role: "assistant", protocol, parts: answer.parts, raw: answer.raw });
            view.usage = answer.usage;
            const calls = callsOf(answer.parts);
            if (calls.length > 0 && (answer.stop === "max_tokens" || answer.stop === "refusal")) {
                messages.push({ role: "tool", results: answeredCalls(calls, []) });
            }
            if (answer.stop === "max_tokens" && calls.length > 0) {
                // A call cut off by the output ceiling parses as a shorter call; it is not one.
                endOpenCalls("The model stopped before it finished writing this call, so it was not run.");
                view.state = "failed";
                view.error = new SidechatError("generic", "The model stopped before it finished writing its answer. Send the message again.");
                publish();
                return;
            }
            if (answer.stop === "refusal") {
                endOpenCalls(NOT_RUN, "declined");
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
            try {
                for (const call of calls) {
                    const shown = view.tools.find(tool => tool.id === call.id && tool.state === "running");
                    if (signal.aborted) {
                        endOpenCalls(NOT_RUN, "declined");
                        view.state = "stopped";
                        view.pending = false;
                        publish();
                        return;
                    }
                    view.activity = activityForTool(summariesByName.get(call.name));
                    publish();
                    const answered = await tools.call({ name: call.name, args: call.args });
                    if (!answered.success || !answered.data) {
                        if (signal.aborted) {
                            // Stopped while it was running, so nobody can say how far it got.
                            const message = `The conversation was stopped while this ran: ${answered.error ?? "Studio gave no answer"}. Check the project before you rely on it.`;
                            if (shown) {
                                shown.state = "failed";
                                shown.message = message;
                            }
                            results.push({ callId: call.id, name: call.name, isError: true, content: [{ type: "text", text: message }] });
                            continue;
                        }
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
                        } else if (summariesByName.get(call.name)?.write) {
                            const targets = modifiedTargets(result.structured, call.args, shown.title);
                            if (targets.length > 0) {
                                shown.targets = targets;
                            }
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
            } finally {
                // However the step ended, or the author's next message is refused for the call it left open.
                messages.push({ role: "tool", results: answeredCalls(calls, results) });
            }
        }

        view.state = "failed";
        view.pending = false;
        view.error = new SidechatError("generic", `The model called tools ${MAX_TURNS} times without finishing.`);
        publish();
    } finally {
        approvalSubscription?.cancel();
    }
}
