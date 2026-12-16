import { describe, expect, it, vi } from "vitest";
import type { AgentCallResult, PluginAgentToolSummary, PluginApp, PluginNetworkFrame, PluginNetworkRequest } from "narraleaf-studio/plugin";
import { secretNameFor, SidechatSession, type SidechatEntry } from "./session";

/**
 * What the panel holds: the provider settings, the credential's state as the host reports it, the
 * conversation, and what happens when the author stops one.
 *
 * The `app` is a stand-in. The properties pinned here are the ones the author relies on: nothing is
 * sent before a provider is connected, a credential's value never comes back, what the author
 * stopped stays stopped, and the settings are not written while the project is read-only.
 */

type Stored = Record<string, unknown>;

/** One finished reply, as the protocol at `url` streams it. */
function replyFrames(url: string): string[] {
    if (url.includes("/v1/messages")) {
        const event = (value: unknown) => {
            const frame = value as { type: string };
            return `event: ${frame.type}\ndata: ${JSON.stringify(value)}\n\n`;
        };
        return [
            { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
            { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
            { type: "content_block_stop", index: 0 },
            { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
            { type: "message_stop" },
        ].map(event);
    }
    const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
    return [
        { id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta: { role: "assistant", content: "Done." }, finish_reason: null }] },
        { id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ].map(chunk).concat("data: [DONE]\n\n");
}

function makeApp(options: { frozen?: boolean; storageFails?: boolean; secrets?: { name: string; available: boolean }[]; fullAccess?: boolean; tools?: PluginAgentToolSummary[] } = {}) {
    const written: Stored = {};
    const sent: PluginNetworkRequest[] = [];
    const cancelled: string[] = [];
    const toolCalls: { name: string; args?: Record<string, unknown> }[] = [];
    const toolCancels = { count: 0 };
    const secretSets: { name: string; label: string }[] = [];
    const frameHandlers: ((frame: PluginNetworkFrame) => void)[] = [];
    const stored = options.secrets ?? [];

    const answer = <T>(data: T) => ({ success: true as const, data });
    const agent = {
        network: {
            request: vi.fn(async (request: PluginNetworkRequest) => {
                sent.push(request);
                // Answer as a provider would: the body arrives as frames, then the stream ends.
                // A fake that never answered would leave every turn hanging, as a silent server does.
                for (const text of replyFrames(request.url)) {
                    for (const handler of frameHandlers) {
                        handler({ pluginId: "narraleaf.sidechat", requestId: request.requestId, kind: "chunk", data: text });
                    }
                }
                for (const handler of frameHandlers) {
                    handler({ pluginId: "narraleaf.sidechat", requestId: request.requestId, kind: "end" });
                }
                return answer({ requestId: request.requestId, status: 200, headers: { "content-type": "text/event-stream" } });
            }),
            cancel: vi.fn(async (requestId: string) => {
                cancelled.push(requestId);
            }),
            onFrame: (handler: (frame: PluginNetworkFrame) => void) => {
                frameHandlers.push(handler);
                return { cancel: () => undefined };
            },
        },
        secrets: {
            list: vi.fn(async () => answer({ secrets: stored })),
            set: vi.fn(async (request: { name: string; label: string }) => {
                secretSets.push(request);
                return answer({ stored: true });
            }),
            forget: vi.fn(async (name: string) => {
                const index = stored.findIndex(secret => secret.name === name);
                if (index >= 0) {
                    stored.splice(index, 1);
                    return answer({ forgotten: true });
                }
                return answer({ forgotten: false });
            }),
        },
        tools: {
            list: vi.fn(async () => answer({ tools: options.tools ?? [] })),
            call: vi.fn(async (call: { name: string; args?: Record<string, unknown> }) => {
                toolCalls.push(call);
                return answer({ ok: true, content: [{ type: "text", text: "ran" }] } as AgentCallResult);
            }),
            state: vi.fn(async () => answer({ fullAccess: options.fullAccess ?? false })),
            setFullAccess: vi.fn(async (on: boolean) => answer({ fullAccess: on })),
            cancel: vi.fn(async () => {
                toolCancels.count += 1;
                return answer({ cancelled: 1 });
            }),
        },
    };
    const storageDocuments = new Map<string, unknown>();
    const storage = {
        read: vi.fn(async (ref: { namespace: string; key: string }) => {
            const id = ref.namespace + "/" + ref.key;
            return storageDocuments.has(id)
                ? answer({ found: true as const, value: storageDocuments.get(id) })
                : answer({ found: false as const });
        }),
        write: vi.fn(async (ref: { namespace: string; key: string }, value: unknown) => {
            if (options.storageFails) {
                return { success: false as const, error: "the disk is full" };
            }
            storageDocuments.set(ref.namespace + "/" + ref.key, value);
            return answer({ bytes: 1 });
        }),
        remove: vi.fn(async (ref: { namespace: string; key: string }) => {
            return answer({ removed: storageDocuments.delete(ref.namespace + "/" + ref.key) });
        }),
        list: vi.fn(async () => answer({ keys: [...storageDocuments.keys()] })),
    };
    const app = {
        services: {
            storage: {
                readJson: async (namespace: string) => written[namespace] ?? null,
                writeJson: async (namespace: string, value: unknown) => {
                    if (options.frozen) {
                        return;
                    }
                    written[namespace] = value;
                },
            },
            workspace: { frozen: options.frozen ?? false },
        },
        privileged: { agent, storage },
    } as unknown as PluginApp;
    return { app, written, sent, cancelled, toolCalls, toolCancels, secretSets, frameHandlers, agent, storage, storageDocuments };
}

const SETTINGS = { protocol: "anthropic" as const, baseUrl: "https://api.anthropic.com", model: "claude-opus-5-5" };

describe("the name a credential is kept under", () => {
    it("is the address, so two projects on one provider share a key and two providers keep two", () => {
        expect(secretNameFor("https://api.anthropic.com")).toBe("api.anthropic.com");
        expect(secretNameFor("https://api.anthropic.com/v1")).toBe("api.anthropic.com");
        expect(secretNameFor("http://localhost:11434/v1")).toBe("localhost-11434");
        expect(secretNameFor("https://api.example.com:8443/v1")).toBe("api.example.com-8443");
    });

    it("is null for an address that is not one yet", () => {
        expect(secretNameFor("")).toBeNull();
        expect(secretNameFor("api.anthropic.com")).toBeNull();
    });
});

describe("reading what is stored", () => {
    it("starts unconfigured and learns the settings, the credential and the access the host reports", async () => {
        const { app, written } = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }], fullAccess: true });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        expect(session.getSnapshot().ready).toBe(false);
        await session.load();
        expect(session.getSnapshot()).toMatchObject({
            ready: true,
            configured: true,
            settings: SETTINGS,
            credential: "set",
            fullAccess: true,
            running: false,
            entries: [],
        });
    });

    it("reads a credential this machine cannot unseal as not stored", async () => {
        const { app, written } = makeApp({ secrets: [{ name: "api.anthropic.com", available: false }] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot().credential).toBe("unset");
    });

    it("reads a stored file that is not what was written as the defaults", async () => {
        const { app, written } = makeApp();
        written.settings = { protocol: "something-else", baseUrl: 7, model: null };
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot().settings).toEqual({ protocol: "anthropic", baseUrl: "", model: "" });
        expect(session.getSnapshot().configured).toBe(false);
    });

    it("reads the display preferences from this machine, and writes them back", async () => {
        const { app, written, storageDocuments } = makeApp();
        storageDocuments.set("preferences/display", { showThinking: false, collapseThinking: true });
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot()).toMatchObject({ showThinking: false, collapseThinking: true });
        expect(await session.savePreferences({ showThinking: true })).toBe(true);
        expect(session.getSnapshot()).toMatchObject({ showThinking: true, collapseThinking: true });
        expect(storageDocuments.get("preferences/display")).toEqual({ showThinking: true, collapseThinking: true });
        // The provider settings in the project are untouched: this is a preference of this machine.
        expect(written.settings).toBeUndefined();

        const reopened = new SidechatSession(app);
        await reopened.load();
        expect(reopened.getSnapshot()).toMatchObject({ showThinking: true, collapseThinking: true });
    });

    it("shows thinking and leaves it open when nothing is stored or the stored value is unusable", async () => {
        const { app, storageDocuments } = makeApp();
        storageDocuments.set("preferences/display", "not a document");
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot()).toMatchObject({ showThinking: true, collapseThinking: false });
    });
});

describe("saving the provider settings", () => {
    it("stores the address and the model, and tells whether a credential for the address exists", async () => {
        const { app, written, agent } = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }] });
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.saveSettings({ protocol: "openai", baseUrl: "  https://api.openai.com/v1 ", model: " gpt-5 " })).toBe(true);
        expect(written.settings).toEqual({ protocol: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-5" });
        expect(session.getSnapshot().configured).toBe(true);
        expect(agent.secrets.list).toHaveBeenCalled();
    });

    it("writes nothing while the project is read-only, and says so", async () => {
        const { app, written } = makeApp({ frozen: true });
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.saveSettings(SETTINGS)).toBe(false);
        expect(written.settings).toBeUndefined();
        expect(session.getSnapshot().error?.message).toMatch(/read-only/);
        expect(session.getSnapshot().configured).toBe(false);
    });
});

describe("a credential", () => {
    it("is asked for by name and label, and the session learns only whether one is stored", async () => {
        const { app, secretSets, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        await session.saveSettings(SETTINGS);
        expect(await session.enterCredential("API key")).toBe(true);
        expect(secretSets).toEqual([{ name: "api.anthropic.com", label: "API key" }]);
        expect(JSON.stringify(session.getSnapshot())).not.toMatch(/sk-|secret"|value"/);
        expect(agent.secrets.set).toHaveBeenCalledTimes(1);
    });

    it("is not asked for before an address is stored", async () => {
        const { app, secretSets } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.enterCredential("API key")).toBe(false);
        expect(secretSets).toEqual([]);
    });

    it("is forgotten by name", async () => {
        const { app, agent } = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }] });
        const session = new SidechatSession(app);
        await session.load();
        await session.saveSettings(SETTINGS);
        expect(session.getSnapshot().credential).toBe("set");
        expect(await session.removeCredential()).toBe(true);
        expect(agent.secrets.forget).toHaveBeenCalledWith("api.anthropic.com");
        expect(session.getSnapshot().credential).toBe("unset");
    });
});

describe("full access", () => {
    it("is whatever the host answers, not what was asked", async () => {
        const { app, agent } = makeApp();
        agent.tools.setFullAccess = vi.fn(async () => ({ success: true as const, data: { fullAccess: false } }));
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.setFullAccess(true)).toBe(true);
        expect(session.getSnapshot().fullAccess).toBe(false);
    });

    it("is reported as failed when the host refuses", async () => {
        const { app, agent } = makeApp();
        agent.tools.setFullAccess = vi.fn(async () => ({ success: false as const, error: "Plugin capability permission denied" })) as unknown as typeof agent.tools.setFullAccess;
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.setFullAccess(true)).toBe(false);
        expect(session.getSnapshot().error?.kind).toBe("host");
    });
});

describe("sending a message", () => {
    it("sends nothing when no provider is connected", async () => {
        const { app, sent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        await session.send("hello");
        expect(sent).toEqual([]);
        expect(session.getSnapshot().entries).toEqual([]);
    });

    it("sends nothing when the address is not a web address", async () => {
        const { app, sent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        await session.saveSettings({ protocol: "anthropic", baseUrl: "api.anthropic.com", model: "m" });
        await session.send("hello");
        expect(sent).toEqual([]);
        expect(session.getSnapshot().error?.kind).toBe("not_found");
    });

    it("puts what the author wrote on screen at once, before the model answers", async () => {
        const { app, written } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const seen: SidechatEntry[][] = [];
        session.subscribe(() => seen.push([...session.getSnapshot().entries]));
        await session.send("  read the hallway scene  ");
        expect(seen[0]).toEqual([{ kind: "user", id: "user-1", text: "read the hallway scene" }]);
    });

    it("counts the elapsed time while an exchange runs and clears it when the exchange ends", async () => {
        const { app, written, agent } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        let releaseToolList: () => void = () => undefined;
        agent.tools.list = vi.fn(() => new Promise(resolve => {
            releaseToolList = () => resolve({ success: true as const, data: { tools: [] } });
        })) as unknown as typeof agent.tools.list;
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot().runStartedAt).toBeNull();
        const before = Date.now();
        void session.send("go");
        await Promise.resolve();
        expect(session.getSnapshot().running).toBe(true);
        const startedAt = session.getSnapshot().runStartedAt;
        expect(typeof startedAt).toBe("number");
        expect(startedAt ?? 0).toBeGreaterThanOrEqual(before);
        releaseToolList();
        await vi.waitFor(() => expect(session.getSnapshot().running).toBe(false));
        expect(session.getSnapshot().runStartedAt).toBeNull();
        const turn = session.getSnapshot().entries.find(entry => entry.kind === "agent");
        expect(turn?.kind === "agent" ? turn.view.durationMs : undefined).toEqual(expect.any(Number));
    });

    it("ignores an empty message, and a second message while one is running", async () => {
        const { app, written, agent } = makeApp();
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("   ");
        expect(agent.tools.list).not.toHaveBeenCalled();
        // A turn that never finishes leaves the session running, which is what a real stream looks like.
        agent.tools.list = vi.fn(() => new Promise(() => undefined)) as typeof agent.tools.list;
        void session.send("first");
        await Promise.resolve();
        expect(session.getSnapshot().running).toBe(true);
        void session.send("second");
        expect(session.getSnapshot().entries.filter(entry => entry.kind === "user")).toHaveLength(1);
        session.dispose();
    });

    it("names the sealed credential when the host has one, and sends none otherwise", async () => {
        const withKey = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }], tools: [] });
        withKey.written.settings = SETTINGS;
        const withSession = new SidechatSession(withKey.app);
        await withSession.load();
        await withSession.send("go");
        await vi.waitFor(() => expect(withKey.sent.length).toBeGreaterThan(0));
        expect(withKey.sent[0].auth).toEqual({ secret: "api.anthropic.com", header: "x-api-key" });

        const without = makeApp({ tools: [] });
        without.written.settings = SETTINGS;
        const withoutSession = new SidechatSession(without.app);
        await withoutSession.load();
        await withoutSession.send("go");
        await vi.waitFor(() => expect(without.sent.length).toBeGreaterThan(0));
        expect(without.sent[0].auth).toBeUndefined();
    });

    it("stops when the host refuses to list the tools", async () => {
        const { app, written, agent } = makeApp();
        written.settings = SETTINGS;
        agent.tools.list = vi.fn(async () => ({ success: false as const, error: "The plugin narraleaf.sidechat is not enabled." })) as unknown as typeof agent.tools.list;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        expect(session.getSnapshot().running).toBe(false);
        expect(session.getSnapshot().error?.message).toBe("The plugin narraleaf.sidechat is not enabled.");
    });
});

describe("stopping", () => {
    it("takes back the question the host is asking, so no change lands after the stop", async () => {
        const { app, written, agent } = makeApp();
        written.settings = SETTINGS;
        agent.tools.list = vi.fn(() => new Promise(() => undefined)) as typeof agent.tools.list;
        const session = new SidechatSession(app);
        await session.load();
        void session.send("go");
        await Promise.resolve();
        session.stop();
        expect(agent.tools.cancel).toHaveBeenCalledTimes(1);
        expect(session.getSnapshot().running).toBe(true);
        session.dispose();
    });

    it("does nothing when nothing is running", async () => {
        const { app, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        session.stop();
        expect(agent.tools.cancel).not.toHaveBeenCalled();
    });

    it("takes the question back when the panel goes away", async () => {
        const { app, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        session.dispose();
        expect(agent.tools.cancel).toHaveBeenCalledTimes(1);
    });
});

describe("deleting", () => {
    it("forgets the conversation and keeps the provider settings", async () => {
        const { app, written, agent } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        expect(session.getSnapshot().entries.length).toBeGreaterThan(0);
        await session.remove(session.getSnapshot().activeId!);
        expect(session.getSnapshot().entries).toEqual([]);
        expect(session.getSnapshot().settings).toEqual(SETTINGS);
        expect(agent.network.cancel).not.toHaveBeenCalled();
    });

    it("does nothing while a turn is running", async () => {
        const { app, written, agent } = makeApp();
        written.settings = SETTINGS;
        agent.tools.list = vi.fn(() => new Promise(() => undefined)) as typeof agent.tools.list;
        const session = new SidechatSession(app);
        await session.load();
        void session.send("go");
        await Promise.resolve();
        await session.remove(session.getSnapshot().activeId!);
        expect(session.getSnapshot().entries).toHaveLength(1);
        session.dispose();
    });
});

describe("what a subscriber is given", () => {
    it("is a new snapshot only when something changed", async () => {
        const { app } = makeApp();
        const session = new SidechatSession(app);
        const before = session.getSnapshot();
        expect(session.getSnapshot()).toBe(before);
        await session.load();
        expect(session.getSnapshot()).not.toBe(before);
    });

    it("stops arriving once the panel is gone", async () => {
        const { app } = makeApp();
        const session = new SidechatSession(app);
        const listener = vi.fn();
        session.subscribe(listener);
        session.dispose();
        listener.mockClear();
        await session.saveSettings(SETTINGS);
        expect(listener).not.toHaveBeenCalled();
    });
});

describe("the conversation on this machine", () => {
    const sessionDocuments = (documents: Map<string, unknown>) => [...documents.keys()].filter(key => key.startsWith("sessions/session-"));

    it("is written when an exchange ends and comes back when the panel opens again", async () => {
        const { app, written, storageDocuments } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const first = new SidechatSession(app);
        await first.load();
        await first.send("read the hallway");
        expect(sessionDocuments(storageDocuments)).toHaveLength(1);
        const second = new SidechatSession(app);
        await second.load();
        expect(second.getSnapshot().entries).toEqual(first.getSnapshot().entries);
    });

    it("is removed when the conversation is cleared", async () => {
        const { app, written, storageDocuments } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        expect(sessionDocuments(storageDocuments)).toHaveLength(1);
        await session.remove(session.getSnapshot().activeId!);
        expect(sessionDocuments(storageDocuments)).toHaveLength(0);
    });

    it("says so when the store cannot be written, and keeps the turn on screen", async () => {
        const { app, written } = makeApp({ tools: [], storageFails: true });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        expect(session.getSnapshot().error?.kind).toBe("storage");
        expect(session.getSnapshot().entries.length).toBeGreaterThan(0);
    });
});

describe("several conversations", () => {
    it("lists a conversation once its first message is sent, not before", async () => {
        const { app, written } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot().sessions).toEqual([]);
        expect(session.getSnapshot().activeId).toBeNull();
        await session.send("read the hallway");
        const snapshot = session.getSnapshot();
        expect(snapshot.sessions).toHaveLength(1);
        expect(snapshot.sessions[0].title).toBe("read the hallway");
        expect(snapshot.activeId).toBe(snapshot.sessions[0].id);
    });

    it("keeps what is on screen when another is started, and opens it again", async () => {
        const { app, written } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("first conversation");
        const firstId = session.getSnapshot().activeId;
        const firstEntries = session.getSnapshot().entries;
        await session.startNew();
        expect(session.getSnapshot().activeId).toBeNull();
        expect(session.getSnapshot().entries).toEqual([]);
        expect(session.getSnapshot().sessions).toHaveLength(1);
        await session.send("second conversation");
        expect(session.getSnapshot().sessions).toHaveLength(2);
        expect(session.getSnapshot().sessions[0].title).toBe("second conversation");
        await session.open(firstId!);
        expect(session.getSnapshot().activeId).toBe(firstId);
        expect(session.getSnapshot().entries).toEqual(firstEntries);
    });

    it("removes a conversation and its document when it is deleted", async () => {
        const { app, written, storageDocuments } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("first conversation");
        const firstId = session.getSnapshot().activeId!;
        await session.startNew();
        await session.send("second conversation");
        expect(storageDocuments.has("sessions/session-" + firstId)).toBe(true);
        await session.remove(firstId);
        expect(session.getSnapshot().sessions).toHaveLength(1);
        expect(storageDocuments.has("sessions/session-" + firstId)).toBe(false);
    });

    it("empties the panel when the conversation it is showing is deleted", async () => {
        const { app, written } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        const id = session.getSnapshot().activeId!;
        await session.remove(id);
        expect(session.getSnapshot().activeId).toBeNull();
        expect(session.getSnapshot().entries).toEqual([]);
        expect(session.getSnapshot().sessions).toEqual([]);
    });

    it("adopts a store written before conversations were listed", async () => {
        const { app, storageDocuments } = makeApp({ tools: [] });
        const legacyEntries = [
            { kind: "user", id: "user-1", text: "hello" },
            { kind: "agent", view: { id: "turn-1", text: "Done.", tools: [], state: "done" } },
        ];
        storageDocuments.set("conversation/current", {
            version: 1,
            entryCounter: 1,
            entries: legacyEntries,
            messages: [{ role: "user", text: "hello" }],
        });
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot().entries).toEqual([
            legacyEntries[0],
            { kind: "agent", view: { ...legacyEntries[1].view, thinking: "", pending: false, activity: "thinking" } },
        ]);
        expect(session.getSnapshot().sessions).toHaveLength(1);
        expect(session.getSnapshot().sessions[0].title).toBe("hello");
        expect(storageDocuments.has("conversation/current")).toBe(false);
        const id = session.getSnapshot().activeId;
        expect(storageDocuments.has("sessions/session-" + id)).toBe(true);
    });

    it("comes back on the conversation that was open, or on a blank one if that is where it was left", async () => {
        const { app, written } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const first = new SidechatSession(app);
        await first.load();
        await first.send("go");
        const openId = first.getSnapshot().activeId;
        const entries = first.getSnapshot().entries;

        const reopened = new SidechatSession(app);
        await reopened.load();
        expect(reopened.getSnapshot().activeId).toBe(openId);
        expect(reopened.getSnapshot().entries).toEqual(entries);

        await reopened.startNew();
        const blank = new SidechatSession(app);
        await blank.load();
        expect(blank.getSnapshot().activeId).toBeNull();
        expect(blank.getSnapshot().entries).toEqual([]);
        expect(blank.getSnapshot().sessions).toHaveLength(1);
        await blank.open(openId!);
        expect(blank.getSnapshot().entries).toEqual(entries);
    });
});
