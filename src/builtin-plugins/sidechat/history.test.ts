import { describe, expect, it } from "vitest";
import { restoreConversation, storeConversation } from "./history";
import { SidechatError, type SidechatMessage } from "./providers";
import type { SidechatEntry } from "./session";

const MESSAGES: SidechatMessage[] = [
    { role: "user", text: "read the hallway" },
    { role: "assistant", protocol: "anthropic", parts: [{ type: "text", text: "Done." }], raw: { id: "m1" } },
    { role: "tool", results: [{ callId: "c1", name: "story_show", isError: false, content: [{ type: "text", text: "scene" }] }] },
];

const ENTRIES: SidechatEntry[] = [
    { kind: "user", id: "user-1", text: "read the hallway" },
    { kind: "agent", view: { id: "turn-1", text: "Done.", tools: [{ id: "c1", name: "story_show", title: "Read a scene", state: "done" }], state: "done" } },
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

    it("keeps a failed turn's kind and sentence, and makes them an error again", () => {
        const failed: SidechatEntry = {
            kind: "agent",
            view: { id: "turn-2", text: "", tools: [], state: "failed", error: new SidechatError("rate_limit", "slow down") },
        };
        const restored = restoreConversation(throughJson(storeConversation([failed], [], 2)));
        const entry = restored?.entries[0];
        expect(entry?.kind === "agent" && entry.view.error).toBeInstanceOf(SidechatError);
        expect(entry?.kind === "agent" && entry.view.error?.kind).toBe("rate_limit");
        expect(entry?.kind === "agent" && entry.view.error?.message).toBe("slow down");
    });

    it("answers null for a document this version cannot draw", () => {
        expect(restoreConversation(null)).toBeNull();
        expect(restoreConversation({ version: 2, entryCounter: 1, entries: [], messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: "no", messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: [{ kind: "user" }], messages: [] })).toBeNull();
        expect(restoreConversation({ version: 1, entryCounter: 1, entries: [], messages: [{ role: "narrator" }] })).toBeNull();
    });
});
