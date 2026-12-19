import { describe, expect, it } from "vitest";
import {
    createSessionId,
    restoreConversation,
    restoreSessionIndex,
    sessionKey,
    storeConversation,
    storeSessionIndex,
    titleOf,
} from "./history";
import { SidechatError, type SidechatMessage, type SidechatUserAttachment, type SidechatUserReference } from "./providers";
import type { SidechatEntry } from "./session";

const MESSAGES: SidechatMessage[] = [
    { role: "user", text: "read the hallway" },
    { role: "assistant", protocol: "anthropic", parts: [{ type: "text", text: "Done." }], raw: { id: "m1" } },
    { role: "tool", results: [{ callId: "c1", name: "story_show", isError: false, content: [{ type: "text", text: "scene" }] }] },
];

const ENTRIES: SidechatEntry[] = [
    { kind: "user", id: "user-1", text: "read the hallway" },
    { kind: "agent", view: { id: "turn-1", text: "Done.", thinking: "Read first.", tools: [{ id: "c1", name: "story_show", title: "Read a scene", state: "done" }], state: "done", pending: false, activity: "replying", durationMs: 1250 } },
];

/** The document as the store would hand it back: a copy with no classes left in it. */
function throughJson(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value));
}

describe("the conversation as it is kept", () => {
    it("comes back with its entries, its model messages and the id counter", () => {
        const restored = restoreConversation(throughJson(storeConversation(ENTRIES, MESSAGES, 3)));
        expect(restored?.entryCounter).toBe(3);
        expect(restored?.messages).toEqual(MESSAGES);
        expect(restored?.entries).toEqual(ENTRIES);
    });

    it("keeps each turn's changed resource names", () => {
        const entries: SidechatEntry[] = [{
            kind: "agent",
            view: {
                id: "turn-edited",
                text: "Done.",
                thinking: "",
                tools: [{
                    id: "c1",
                    name: "story_apply",
                    title: "Write a scene",
                    state: "done",
                    targets: ["Starfall / Hallway"],
                }],
                state: "done",
                pending: false,
                activity: "replying",
            },
        }];
        const restored = restoreConversation(throughJson(storeConversation(entries, [], 1)));
        expect(restored?.entries).toEqual(entries);
    });

    it("keeps a failed turn's kind and sentence, and makes them an error again", () => {
        const failed: SidechatEntry = {
            kind: "agent",
            view: { id: "turn-2", text: "", thinking: "", tools: [], state: "failed", pending: false, activity: "thinking", error: new SidechatError("rate_limit", "slow down") },
        };
        const restored = restoreConversation(throughJson(storeConversation([failed], [], 2)));
        const entry = restored?.entries[0];
        expect(entry?.kind === "agent" && entry.view.error).toBeInstanceOf(SidechatError);
        expect(entry?.kind === "agent" && entry.view.error?.kind).toBe("rate_limit");
        expect(entry?.kind === "agent" && entry.view.error?.message).toBe("slow down");
    });

    it("draws a turn stored before thinking existed as one without it", () => {
        const restored = restoreConversation({
            version: 1,
            entryCounter: 1,
            entries: [
                { kind: "user", id: "user-1", text: "hello" },
                { kind: "agent", view: { id: "turn-1", text: "Done.", tools: [], state: "done" } },
            ],
            messages: [{ role: "user", text: "hello" }],
        });
        const entry = restored?.entries[1];
        expect(entry?.kind === "agent" && entry.view).toMatchObject({ thinking: "", pending: false, activity: "thinking", text: "Done." });
        expect(entry?.kind === "agent" && entry.view.durationMs).toBeUndefined();
    });

    it("reads an activity a newer version wrote that this one does not know as thinking", () => {
        const restored = restoreConversation({
            version: 1,
            entryCounter: 1,
            entries: [
                { kind: "user", id: "user-1", text: "hello" },
                { kind: "agent", view: { id: "turn-1", text: "Done.", thinking: "", tools: [], state: "done", pending: false, activity: "dreaming" } },
            ],
            messages: [{ role: "user", text: "hello" }],
        });
        const entry = restored?.entries[1];
        expect(entry?.kind === "agent" && entry.view.activity).toBe("thinking");
    });

    it("answers null for a document this version cannot draw", () => {
        expect(restoreConversation(null)).toBeNull();
        expect(restoreConversation({ version: 2, entryCounter: 1, entries: [], messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: "no", messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: [{ kind: "user" }], messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: [], messages: [{ role: "narrator" }] })).toBeNull();
        const badDuration = [{ kind: "agent", view: { id: "turn-1", text: "Done.", thinking: "", tools: [], state: "done", pending: false, activity: "replying", durationMs: -1 } }];
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: badDuration, messages: [] })).toBeNull();
    });

    it("stores an attachment once and puts it back on both the entry and the model message", () => {
        const attachment: SidechatUserAttachment = {
            kind: "image",
            name: "shot.png",
            mimeType: "image/png",
            content: "AAAA",
            size: 4,
        };
        const entries: SidechatEntry[] = [{ kind: "user", id: "user-1", text: "look", attachments: [attachment] }];
        const messages: SidechatMessage[] = [{ role: "user", text: "look", attachments: [attachment] }];
        const stored = throughJson(storeConversation(entries, messages, 1)) as {
            entries: { attachments?: SidechatUserAttachment[] }[];
            messages: SidechatMessage[];
        };
        expect(stored.messages[0]).toEqual({ role: "user", text: "look" });
        expect(stored.entries[0]?.attachments).toEqual([attachment]);
        const restored = restoreConversation(stored);
        expect(restored?.entries).toEqual(entries);
        expect(restored?.messages).toEqual(messages);
    });

    it("stores a reference once and puts it back on both the entry and the model message", () => {
        const reference: SidechatUserReference = {
            kind: "line",
            name: "12 Corridor:67",
            subtitle: "Starfall",
            path: "story:story-1/scene:corridor/line:12",
            storyId: "story-1",
            storyName: "Starfall",
            sceneId: "corridor",
            sceneName: "Corridor",
            blockId: "block-12",
            lineNumber: 12,
            text: "The last bell rang twenty minutes ago.",
        };
        const entries: SidechatEntry[] = [{ kind: "user", id: "user-1", text: "", references: [reference] }];
        const messages: SidechatMessage[] = [{ role: "user", text: "", references: [reference] }];
        const stored = throughJson(storeConversation(entries, messages, 1)) as {
            entries: { references?: SidechatUserReference[] }[];
            messages: SidechatMessage[];
        };
        expect(stored.messages[0]).toEqual({ role: "user", text: "" });
        expect(stored.entries[0]?.references).toEqual([reference]);
        const restored = restoreConversation(stored);
        expect(restored?.entries).toEqual(entries);
        expect(restored?.messages).toEqual(messages);
    });

    it("keeps attachments and references together on one user message", () => {
        const attachment: SidechatUserAttachment = {
            kind: "file",
            name: "notes.txt",
            mimeType: "text/plain",
            content: "line one",
            size: 8,
        };
        const reference: SidechatUserReference = {
            kind: "scene",
            name: "Corridor",
            path: "story:story-1/scene:corridor",
            storyId: "story-1",
            storyName: "Starfall",
            sceneId: "corridor",
            sceneName: "Corridor",
        };
        const entries: SidechatEntry[] = [{
            kind: "user",
            id: "user-1",
            text: "look at both",
            attachments: [attachment],
            references: [reference],
        }];
        const messages: SidechatMessage[] = [{
            role: "user",
            text: "look at both",
            attachments: [attachment],
            references: [reference],
        }];
        const stored = throughJson(storeConversation(entries, messages, 1)) as {
            entries: { attachments?: SidechatUserAttachment[]; references?: SidechatUserReference[] }[];
            messages: SidechatMessage[];
        };
        expect(stored.messages[0]).toEqual({ role: "user", text: "look at both" });
        expect(stored.entries[0]?.attachments).toEqual([attachment]);
        expect(stored.entries[0]?.references).toEqual([reference]);
        const restored = restoreConversation(stored);
        expect(restored?.entries).toEqual(entries);
        expect(restored?.messages).toEqual(messages);
    });

    it("rejects a stored reference that lacks a known kind or a name", () => {
        expect(restoreConversation({
            version: 1,
            entryCounter: 1,
            entries: [{ kind: "user", id: "user-1", text: "", references: [{ kind: "mystery", name: "x" }] }],
            messages: [],
        })).toBeNull();
        expect(restoreConversation({
            version: 1,
            entryCounter: 1,
            entries: [{ kind: "user", id: "user-1", text: "", references: [{ kind: "scene" }] }],
            messages: [],
        })).toBeNull();
    });

    it("keeps only the newest four image payloads in a saved document", () => {
        const entries: SidechatEntry[] = Array.from({ length: 6 }, (_, index) => ({
            kind: "user" as const,
            id: `user-${index}`,
            text: `message ${index}`,
            attachments: [{
                kind: "image" as const,
                name: `shot-${index}.png`,
                mimeType: "image/png",
                content: `data-${index}`,
                size: 1,
            }],
        }));
        const stored = storeConversation(entries, [], 6);
        const users = stored.entries.filter((entry): entry is Extract<typeof entry, { kind: "user" }> => entry.kind === "user");
        expect(users.slice(0, 2).map(entry => entry.attachments?.[0])).toEqual([
            expect.objectContaining({ content: "", omitted: true }),
            expect.objectContaining({ content: "", omitted: true }),
        ]);
        expect(users.slice(2).map(entry => entry.attachments?.[0]?.content)).toEqual(["data-2", "data-3", "data-4", "data-5"]);
    });

    it("rejects a stored attachment that lacks the fields the panel draws", () => {
        expect(restoreConversation({
            version: 1,
            entryCounter: 1,
            entries: [{ kind: "user", id: "user-1", text: "", attachments: [{ kind: "image" }] }],
            messages: [],
        })).toBeNull();
    });
});

describe("the list of conversations", () => {
    const SUMMARIES = [
        { id: "solder", title: "the hallway", createdAt: 10, updatedAt: 20 },
        { id: "snewer", title: "the garden", createdAt: 30, updatedAt: 40 },
    ];

    it("keeps which one was open and gives the list back most recently used first", () => {
        const restored = restoreSessionIndex(throughJson(storeSessionIndex("snewer", SUMMARIES)));
        expect(restored?.activeId).toBe("snewer");
        expect(restored?.sessions.map(summary => summary.id)).toEqual(["snewer", "solder"]);
    });

    it("forgets which one was open when the list no longer has it", () => {
        const restored = restoreSessionIndex({ version: 1, activeId: "sgone", sessions: SUMMARIES });
        expect(restored?.activeId).toBeNull();
        expect(restored?.sessions).toHaveLength(2);
    });

    it("answers null for a list this version cannot draw", () => {
        expect(restoreSessionIndex(null)).toBeNull();
        expect(restoreSessionIndex({ version: 2, activeId: null, sessions: [] })).toBeNull();
        expect(restoreSessionIndex({ version: 1, activeId: 7, sessions: [] })).toBeNull();
        const badId = [{ id: "bad id", title: "", createdAt: 1, updatedAt: 1 }];
        expect(restoreSessionIndex({ version: 1, activeId: null, sessions: badId })).toBeNull();
        const badTitle = [{ id: "s1", title: 7, createdAt: 1, updatedAt: 1 }];
        expect(restoreSessionIndex({ version: 1, activeId: null, sessions: badTitle })).toBeNull();
    });
});

describe("a conversation's id and its title", () => {
    it("makes an id that is a valid store key, and a key that carries it", () => {
        const id = createSessionId(1000, "abcdef");
        expect(id).toBe("srsabcdef");
        expect(sessionKey(id)).toBe("session-srsabcdef");
        expect(createSessionId(1000, "abcdef")).not.toBe(createSessionId(1000, "ghijkl"));
    });

    it("takes the title from the first thing the author said, in one line", () => {
        expect(titleOf([])).toBe("");
        expect(titleOf([{ kind: "user", id: "u", text: "  read\n\nthe   hallway  " }])).toBe("read the hallway");
        expect(titleOf([{ kind: "user", id: "u", text: "x".repeat(60) }])).toBe("x".repeat(47) + "…");
        expect(titleOf([{
            kind: "user",
            id: "u",
            text: "",
            attachments: [{ kind: "image", name: "diagram.png", mimeType: "image/png", content: "AAAA", size: 4 }],
        }])).toBe("diagram.png");
        expect(titleOf([{
            kind: "user",
            id: "u",
            text: "",
            references: [{ kind: "scene", name: "Corridor", storyId: "story-1", sceneId: "corridor" }],
            attachments: [{ kind: "image", name: "diagram.png", mimeType: "image/png", content: "AAAA", size: 4 }],
        }])).toBe("Corridor");
    });
});
