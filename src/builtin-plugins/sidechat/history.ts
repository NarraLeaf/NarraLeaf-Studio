import type { SidechatTurnView } from "./conversation";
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
 */

/** The namespace and key the conversation is kept under in this plugin's store. */
export const CONVERSATION_NAMESPACE = "conversation";
export const CONVERSATION_KEY = "current";
export const CONVERSATION_VERSION = 1;

type StoredError = { kind: SidechatErrorKind; message: string };

type StoredTurnView = Omit<SidechatTurnView, "error"> & { error?: StoredError };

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
    const view = entry.view;
    return { kind: "agent", view: view.error ? { ...view, error: new SidechatError(view.error.kind, view.error.message) } : view };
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
