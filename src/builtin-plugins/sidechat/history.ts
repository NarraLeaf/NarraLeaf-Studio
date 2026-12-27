import { SIDECHAT_ACTIVITIES, answerOpenCalls, type SidechatActivity, type SidechatToolCall, type SidechatTurnView } from "./conversation";
import { MAX_MESSAGE_IMAGES, MAX_MESSAGE_TEXT_CHARS } from "./attachments";
import { SidechatError, type SidechatErrorKind, type SidechatMessage, type SidechatUserAttachment, type SidechatUserReference } from "./providers";
import type { SidechatEntry } from "./session";

/**
 * The conversation as it is kept on this machine, and the reading of it back.
 *
 * It lives outside the project (`app.privileged.storage`), keyed by the project the window has
 * open, so closing Studio no longer ends the conversation and the project's repository never
 * carries it. What is written is what the model would be sent, condensed further when that is more
 * than the store takes.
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

/** Where a list that could not be read is kept, since a new one is written over it. */
export const UNREADABLE_NAMESPACE = "unreadable";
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
    | { kind: "user"; id: string; text: string; attachments?: SidechatUserAttachment[]; references?: SidechatUserReference[] }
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
    const storedEntries = entries.map(storeEntry);
    budgetStoredAttachments(storedEntries);
    const userEntries = storedEntries.filter((entry): entry is Extract<StoredEntry, { kind: "user" }> => entry.kind === "user");
    let userIndex = 0;
    return {
        version: CONVERSATION_VERSION,
        entryCounter,
        entries: storedEntries,
        messages: messages.map(message => {
            if (message.role !== "user") {
                return { ...message };
            }
            const entry = userEntries[userIndex];
            userIndex += 1;
            const stripAttachments = Boolean(entry?.attachments?.length && message.attachments !== undefined);
            const stripReferences = Boolean(entry?.references?.length && message.references !== undefined);
            if (stripAttachments || stripReferences) {
                // The entry is the one copy of an attachment or reference in the saved document;
                // restore attaches it back to the model message in the same order.
                const { attachments: _attachments, references: _references, ...rest } = message;
                return rest;
            }
            return {
                ...message,
                ...(message.attachments !== undefined
                    ? { attachments: message.attachments.map(attachment => ({ ...attachment })) }
                    : {}),
                ...(message.references !== undefined
                    ? { references: message.references.map(reference => ({ ...reference })) }
                    : {}),
            };
        }),
    };
}

function storeEntry(entry: SidechatEntry): StoredEntry {
    if (entry.kind === "user") {
        return {
            kind: "user",
            id: entry.id,
            text: entry.text,
            ...(entry.attachments && entry.attachments.length > 0
                ? { attachments: entry.attachments.map(attachment => ({ ...attachment })) }
                : {}),
            ...(entry.references && entry.references.length > 0
                ? { references: entry.references.map(reference => ({ ...reference })) }
                : {}),
        };
    }
    const { error, ...view } = entry.view;
    return { kind: "agent", view: error ? { ...view, error: { kind: error.kind, message: error.message } } : view };
}

/**
 * Keep only the newest attachment payloads in a saved document.
 *
 * The store allows 4 MB per value. Four normalized images and 120 000 characters of text leave
 * room for the conversation and tool results that share the document; an older attachment keeps
 * its name and size so the band in the transcript still says what was there.
 */
function budgetStoredAttachments(entries: StoredEntry[]): void {
    let images = 0;
    let text = 0;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        if (entry.kind !== "user" || !entry.attachments) {
            continue;
        }
        entry.attachments = entry.attachments.map(attachment => {
            if (attachment.omitted) {
                return attachment;
            }
            if (attachment.kind === "image") {
                if (images < MAX_MESSAGE_IMAGES) {
                    images += 1;
                    return attachment;
                }
                return { ...attachment, content: "", omitted: true };
            }
            const room = MAX_MESSAGE_TEXT_CHARS - text;
            if (room <= 0) {
                return { ...attachment, content: "", omitted: true };
            }
            if (attachment.content.length <= room) {
                text += attachment.content.length;
                return attachment;
            }
            text = MAX_MESSAGE_TEXT_CHARS;
            return { ...attachment, content: attachment.content.slice(0, room), truncated: true };
        });
    }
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
    const restoredEntries = entries.map(restoreEntry);
    const userEntries = restoredEntries.filter((entry): entry is Extract<SidechatEntry, { kind: "user" }> => entry.kind === "user");
    let userIndex = 0;
    const restoredMessages = (messages as SidechatMessage[]).map(message => {
        if (message.role !== "user") {
            return message;
        }
        const entry = userEntries[userIndex];
        userIndex += 1;
        const attachments = message.attachments?.length ? message.attachments : entry?.attachments;
        const references = message.references?.length ? message.references : entry?.references;
        if (attachments === message.attachments && references === message.references) {
            return message;
        }
        return {
            ...message,
            ...(attachments?.length ? { attachments: attachments.map(attachment => ({ ...attachment })) } : {}),
            ...(references?.length ? { references: references.map(reference => ({ ...reference })) } : {}),
        };
    });
    return {
        entries: restoredEntries,
        messages: answerOpenCalls(restoredMessages),
        entryCounter,
    };
}

function restoreEntry(entry: StoredEntry): SidechatEntry {
    if (entry.kind === "user") {
        return {
            kind: "user",
            id: entry.id,
            text: entry.text,
            ...(entry.attachments && entry.attachments.length > 0
                ? { attachments: entry.attachments.map(attachment => ({ ...attachment })) }
                : {}),
            ...(entry.references && entry.references.length > 0
                ? { references: entry.references.map(reference => ({ ...reference })) }
                : {}),
        };
    }
    const { error, ...view } = entry.view;
    const tools: SidechatToolCall[] = view.tools.map(tool => tool.state === "awaiting_approval"
        ? { ...tool, state: "failed" as const, code: "declined", message: "The conversation stopped before this change was approved." }
        : tool);
    const restored: Omit<SidechatTurnView, "error"> = {
        ...view,
        tools,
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

function isAttachment(value: unknown): value is SidechatUserAttachment {
    return isRecord(value)
        && (value.kind === "image" || value.kind === "file")
        && typeof value.name === "string"
        && typeof value.mimeType === "string"
        && typeof value.content === "string"
        && typeof value.size === "number" && Number.isFinite(value.size) && value.size >= 0
        && (value.truncated === undefined || typeof value.truncated === "boolean")
        && (value.omitted === undefined || typeof value.omitted === "boolean");
}

function isAttachments(value: unknown): value is SidechatUserAttachment[] {
    return value === undefined || (Array.isArray(value) && value.every(isAttachment));
}

const REFERENCE_KINDS = ["story", "scene", "line", "surface", "component", "blueprint", "character", "asset", "text"] as const;

function isOptionalString(value: unknown): boolean {
    return value === undefined || typeof value === "string";
}

function isReference(value: unknown): value is SidechatUserReference {
    return isRecord(value)
        && typeof value.kind === "string"
        && (REFERENCE_KINDS as readonly string[]).includes(value.kind)
        && typeof value.name === "string"
        && isOptionalString(value.path)
        && isOptionalString(value.subtitle)
        && isOptionalString(value.storyId)
        && isOptionalString(value.storyName)
        && isOptionalString(value.sceneId)
        && isOptionalString(value.sceneName)
        && isOptionalString(value.blockId)
        && (value.lineNumber === undefined || (typeof value.lineNumber === "number" && Number.isFinite(value.lineNumber)))
        && isOptionalString(value.text)
        && isOptionalString(value.surfaceId)
        && isOptionalString(value.componentId)
        && isOptionalString(value.blueprintId)
        && isOptionalString(value.characterId)
        && isOptionalString(value.assetId)
        && isOptionalString(value.assetType);
}

function isReferences(value: unknown): value is SidechatUserReference[] {
    return value === undefined || (Array.isArray(value) && value.every(isReference));
}

function isStoredTool(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }
    return typeof value.id === "string"
        && typeof value.name === "string"
        && typeof value.title === "string"
        && typeof value.state === "string"
        && ["running", "awaiting_approval", "done", "failed"].includes(value.state)
        && (value.targets === undefined
            || (Array.isArray(value.targets) && value.targets.every(target => typeof target === "string")));
}

function isStoredEntry(value: unknown): value is StoredEntry {
    if (!isRecord(value)) {
        return false;
    }
    if (value.kind === "user") {
        return typeof value.id === "string"
            && typeof value.text === "string"
            && isAttachments(value.attachments)
            && isReferences(value.references);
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
        && Array.isArray(view.tools) && view.tools.every(isStoredTool)
        && typeof view.state === "string" && TURN_STATES.includes(view.state)
        && (view.error === undefined || isStoredError(view.error));
}

function isMessage(value: unknown): value is SidechatMessage {
    if (!isRecord(value)) {
        return false;
    }
    if (value.role === "user") {
        return typeof value.text === "string"
            && isAttachments(value.attachments)
            && isReferences(value.references);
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
    const said = first.text.replace(/\s+/g, " ").trim();
    const line = said !== ""
        ? said
        : (first.references ?? []).map(reference => reference.name.trim()).find(name => name !== "")
            ?? (first.attachments ?? []).map(attachment => attachment.name.trim()).find(name => name !== "")
            ?? "";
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

/** When a conversation was started, which its id carries; 0 for an id that does not say. */
export function sessionStartedAt(id: string): number {
    const at = parseInt(id.slice(1, -6), 36);
    return Number.isFinite(at) ? at : 0;
}

function isSessionSummary(value: unknown): value is SidechatSessionSummary {
    return isRecord(value)
        && typeof value.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value.id)
        && typeof value.title === "string"
        && typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
        && typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt);
}

