import { SIDECHAT_ACTIVITIES, type SidechatActivity, type SidechatTurnView } from "./conversation";
import { SidechatError, type SidechatErrorKind, type SidechatMessage } from "./providers";
import type { SidechatEntry } from "./session";

/**
 * The conversation as it is kept on this machine, and the reading of it back.
 *
 * It lives outside the project (`app.privileged.storage`), keyed by the project the window has
 * open, so closing Studio no longer ends the conversation and the project's repository never
 * carries it. What is written is what the model would be sent (`messagesForRequest`): old tool
 * results are already stubs there, which also keeps a long conversation inside the store's size.
 *
 * A turn's `SidechatError` is a class and would otherwise lose its message, so it is written as
 * `{ kind, message }` and made an error again on the way in. Everything read back is checked: the
 * file is on disk, was written by an older version, or is a document another tool edited - the
 * panel must not be handed a shape it cannot draw.
 *
 * ## More than one conversation
 *
 * A project keeps a list of conversations, not one. The list is an index document (id, title, when
 * it was last used) and each conversation is its own document, so opening one reads one file and
 * the panel can show the list without reading any. The index names which one was open last, and a
 * conversation becomes a document the first time a message is sent - a blank panel is not a
 * conversation to list.
 */

/** The namespace and key the conversation is kept under in this plugin's store. */
export const CONVERSATION_NAMESPACE = "conversation";
export const CONVERSATION_KEY = "current";
export const CONVERSATION_VERSION = 1;

/** The namespace the list and the conversations are kept under, one document each. */
export const SESSIONS_NAMESPACE = "sessions";
export const SESSION_INDEX_KEY = "index";
export const SESSION_KEY_PREFIX = "session-";
export const SESSION_INDEX_VERSION = 1;

/** How many conversations one project keeps. The oldest goes when another arrives. */
export const MAX_SESSIONS = 50;

/** How much of the first message becomes the title. */
const TITLE_MAX = 48;

/** One conversation in the list: enough to draw a row without reading the conversation itself. */
export type SidechatSessionSummary = {
    id: string;
    /** Taken from the first message; empty for a conversation that has none yet. */
    title: string;
    createdAt: number;
    updatedAt: number;
};

export type SessionIndex = {
    version: typeof SESSION_INDEX_VERSION;
    /** The conversation that was open last, or null when the panel was left on a blank one. */
    activeId: string | null;
    /** Most recently used first. */
    sessions: SidechatSessionSummary[];
};

type StoredError = { kind: SidechatErrorKind; message: string };

/**
 * A turn as an older version stored it has none of thinking, pending, activity or duration, so
 * they stay optional on the way in and are filled when the conversation is restored. An activity
 * name a newer version wrote that this one does not know reads as "thinking".
 */
type StoredTurnView = Omit<SidechatTurnView, "error" | "thinking" | "pending" | "activity" | "durationMs"> & {
    error?: StoredError;
    thinking?: string;
    pending?: boolean;
    activity?: string;
    durationMs?: number;
};

type StoredEntry =
    | { kind: "user"; id: string; text: string }
    | { kind: "agent"; view: StoredTurnView };

type StoredConversation = {
    version: typeof CONVERSATION_VERSION;
    /** Where the id counter stood, so a turn after a restart cannot reuse an id already on screen. */
    entryCounter: number;
    entries: StoredEntry[];
    messages: SidechatMessage[];
};

/** One conversation as the store keeps it. Pure: the caller decides when it is written. */
export function storeConversation(
    entries: readonly SidechatEntry[],
    messages: readonly SidechatMessage[],
    entryCounter: number,
): StoredConversation {
    return {
        version: CONVERSATION_VERSION,
        entryCounter,
        entries: entries.map(storeEntry),
        messages: messages.map(message => ({ ...message })),
    };
}

function storeEntry(entry: SidechatEntry): StoredEntry {
    if (entry.kind === "user") {
        return { kind: "user", id: entry.id, text: entry.text };
    }
    const { error, ...view } = entry.view;
    return { kind: "agent", view: error ? { ...view, error: { kind: error.kind, message: error.message } } : view };
}

/** What a stored conversation is read back into, or null for a document this version cannot use. */
export type RestoredConversation = {
    entries: SidechatEntry[];
    messages: SidechatMessage[];
    entryCounter: number;
};

export function restoreConversation(value: unknown): RestoredConversation | null {
    if (!isRecord(value) || value.version !== CONVERSATION_VERSION) {
        return null;
    }
    const { entryCounter, entries, messages } = value;
    if (typeof entryCounter !== "number" || !Number.isFinite(entryCounter)) {
        return null;
    }
    if (!Array.isArray(entries) || !entries.every(isStoredEntry)) {
        return null;
    }
    if (!Array.isArray(messages) || !messages.every(isMessage)) {
        return null;
    }
    return {
        entries: entries.map(restoreEntry),
        messages: messages as SidechatMessage[],
        entryCounter,
    };
}

function restoreEntry(entry: StoredEntry): SidechatEntry {
    if (entry.kind === "user") {
        return { kind: "user", id: entry.id, text: entry.text };
    }
    const { error, ...view } = entry.view;
    const restored: Omit<SidechatTurnView, "error"> = {
        ...view,
        thinking: typeof view.thinking === "string" ? view.thinking : "",
        pending: false,
        activity: isSidechatActivity(view.activity) ? view.activity : "thinking",
    };
    return { kind: "agent", view: error ? { ...restored, error: new SidechatError(error.kind, error.message) } : restored };
}

function isSidechatActivity(value: unknown): value is SidechatActivity {
    return typeof value === "string" && (SIDECHAT_ACTIVITIES as readonly string[]).includes(value);
}

const TURN_STATES = ["streaming", "done", "stopped", "failed"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoredError(value: unknown): value is StoredError {
    return isRecord(value) && typeof value.kind === "string" && typeof value.message === "string";
}

function isStoredEntry(value: unknown): value is StoredEntry {
    if (!isRecord(value)) {
        return false;
    }
    if (value.kind === "user") {
        return typeof value.id === "string" && typeof value.text === "string";
    }
    if (value.kind !== "agent" || !isRecord(value.view)) {
        return false;
    }
    const view = value.view;
    return typeof view.id === "string"
        && typeof view.text === "string"
        && (view.thinking === undefined || typeof view.thinking === "string")
        && (view.pending === undefined || typeof view.pending === "boolean")
        && (view.activity === undefined || typeof view.activity === "string")
        && (view.durationMs === undefined || (typeof view.durationMs === "number" && Number.isFinite(view.durationMs) && view.durationMs >= 0))
        && Array.isArray(view.tools)
        && typeof view.state === "string" && TURN_STATES.includes(view.state)
        && (view.error === undefined || isStoredError(view.error));
}

function isMessage(value: unknown): value is SidechatMessage {
    if (!isRecord(value)) {
        return false;
    }
    if (value.role === "user") {
        return typeof value.text === "string";
    }
    if (value.role === "assistant") {
        return (value.protocol === "anthropic" || value.protocol === "openai") && Array.isArray(value.parts);
    }
    if (value.role === "tool") {
        return Array.isArray(value.results);
    }
    return false;
}

/** The key one conversation's document is kept under. */
export function sessionKey(id: string): string {
    return SESSION_KEY_PREFIX + id;
}

/** A conversation's id: valid as a storage key and unique enough for one project's list. */
export function createSessionId(now: number, random: string = Math.random().toString(36).slice(2, 8)): string {
    return `s${now.toString(36)}${random}`;
}

/** The first thing the author said, in one line, as the list shows a conversation. */
export function titleOf(entries: readonly SidechatEntry[]): string {
    const first = entries.find(entry => entry.kind === "user");
    if (!first || first.kind !== "user") {
        return "";
    }
    const line = first.text.replace(/\s+/g, " ").trim();
    return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

export function storeSessionIndex(activeId: string | null, sessions: readonly SidechatSessionSummary[]): SessionIndex {
    return {
        version: SESSION_INDEX_VERSION,
        activeId,
        sessions: sessions.map(summary => ({ ...summary })),
    };
}

export function restoreSessionIndex(value: unknown): SessionIndex | null {
    if (!isRecord(value) || value.version !== SESSION_INDEX_VERSION) {
        return null;
    }
    if (value.activeId !== null && typeof value.activeId !== "string") {
        return null;
    }
    if (!Array.isArray(value.sessions) || !value.sessions.every(isSessionSummary)) {
        return null;
    }
    const sessions = [...value.sessions].sort((left, right) => right.updatedAt - left.updatedAt);
    const activeId = typeof value.activeId === "string" && sessions.some(summary => summary.id === value.activeId)
        ? value.activeId
        : null;
    return { version: SESSION_INDEX_VERSION, activeId, sessions };
}

function isSessionSummary(value: unknown): value is SidechatSessionSummary {
    return isRecord(value)
        && typeof value.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value.id)
        && typeof value.title === "string"
        && typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
        && typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt);
}

