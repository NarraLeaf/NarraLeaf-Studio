import { describe, expect, it, vi } from "vitest";
import type {
    AgentCallResult,
    PluginAgentApprovalNotice,
    PluginApp,
    PluginAgentToolSummary,
    PluginNetworkFrame,
    PluginNetworkRequest,
} from "narraleaf-studio/plugin";
import { SIDECHAT_REASONING_LEVELS, createModelConfig, type SidechatUserReference } from "./providers";
import {
    DEFAULT_SETTINGS,
    providerSecretName,
    secretNameFor,
    SidechatSession,
    type SidechatEntry,
    type SidechatSettings,
} from "./session";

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
    const approvalHandlers: ((notice: PluginAgentApprovalNotice) => void)[] = [];
    const approvalSubscriptions: { cancel: ReturnType<typeof vi.fn> }[] = [];
    const stored = options.secrets ? options.secrets.map(secret => ({ ...secret })) : [];

    const answer = <T>(data: T) => ({ success: true as const, data });
    const agent = {
        network: {
            request: vi.fn(async (request: PluginNetworkRequest) => {
                sent.push(request);
                // Answer as a provider would: the body arrives as frames, then the stream ends.
                // A fake that never answered would leave every turn hanging, as a silent server does.
                const listing = request.url.includes("/models");
                const frames = listing
                    ? [JSON.stringify({
                        data: [{
                            id: "listed-model",
                            context_length: 1_048_576,
                            supported_parameters: ["reasoning"],
                            architecture: { input_modalities: ["text", "image"] },
                        }],
                    })]
                    : replyFrames(request.url);
                for (const text of frames) {
                    for (const handler of frameHandlers) {
                        handler({ pluginId: "narraleaf.sidechat", requestId: request.requestId, kind: "chunk", data: text });
                    }
                }
                for (const handler of frameHandlers) {
                    handler({ pluginId: "narraleaf.sidechat", requestId: request.requestId, kind: "end" });
                }
                return answer({ requestId: request.requestId, status: 200, headers: listing ? { "content-type": "application/json" } : { "content-type": "text/event-stream" } });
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
                if (!stored.some(secret => secret.name === request.name)) {
                    stored.push({ name: request.name, available: true });
                }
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
            onAwaitingApproval: vi.fn((handler: (notice: PluginAgentApprovalNotice) => void) => {
                approvalHandlers.push(handler);
                const subscription = { cancel: vi.fn() };
                approvalSubscriptions.push(subscription);
                return subscription;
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
        list: vi.fn(async (namespace: string) => answer({
            keys: [...storageDocuments.keys()].filter(id => id.startsWith(namespace + "/")).map(id => id.slice(namespace.length + 1)),
        })),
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
    return {
        app,
        written,
        sent,
        cancelled,
        toolCalls,
        toolCancels,
        secretSets,
        frameHandlers,
        approvalHandlers,
        approvalSubscriptions,
        agent,
        storage,
        storageDocuments,
    };
}

const PROVIDER_ID = "p-anthropic";
const MODEL_ID = "claude-opus-5-5";
const SETTINGS: SidechatSettings = {
    version: 2,
    providers: [{
        id: PROVIDER_ID,
        name: "Anthropic",
        protocol: "anthropic",
        baseUrl: "https://api.anthropic.com",
        secretName: "api.anthropic.com",
        headers: [],
        models: [createModelConfig(MODEL_ID, MODEL_ID, {
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            supportsImage: true,
            contextLength: 200_000,
            maxOutputTokens: 32_000,
            reasoningLevel: "medium",
        })],
    }],
    activeProviderId: PROVIDER_ID,
    activeModelId: MODEL_ID,
};

const LEGACY_SETTINGS = { protocol: "anthropic" as const, baseUrl: "https://api.anthropic.com", model: MODEL_ID };

function settingsWith(
    provider: Partial<SidechatSettings["providers"][number]>,
    model: Partial<SidechatSettings["providers"][number]["models"][number]> = {},
): SidechatSettings {
    const id = provider.id ?? "p-custom";
    const modelId = model.id ?? "custom-model";
    return {
        version: 2,
        providers: [{
            id,
            name: "Custom",
            protocol: "openai",
            baseUrl: "https://api.openai.com/v1",
            secretName: providerSecretName(id),
            headers: [],
            models: [createModelConfig(modelId, model.name ?? modelId, model)],
            ...provider,
        }],
        activeProviderId: id,
        activeModelId: modelId,
    };
}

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

    it("loads stored state once across concurrent and repeated panel calls", async () => {
        const { app, agent, storage } = makeApp();
        const readSettings = vi.spyOn(app.services.storage, "readJson");
        const session = new SidechatSession(app);

        const first = session.load();
        const second = session.load();
        expect(second).toBe(first);
        await Promise.all([first, second]);

        expect(session.getSnapshot().ready).toBe(true);
        expect(readSettings).toHaveBeenCalledTimes(1);
        expect(agent.tools.state).toHaveBeenCalledTimes(1);
        expect(agent.secrets.list).toHaveBeenCalledTimes(1);
        const storedReads = storage.read.mock.calls.length;

        await session.load();
        expect(readSettings).toHaveBeenCalledTimes(1);
        expect(agent.tools.state).toHaveBeenCalledTimes(1);
        expect(agent.secrets.list).toHaveBeenCalledTimes(1);
        expect(storage.read).toHaveBeenCalledTimes(storedReads);
    });

    it("retries a failed first load when the panel is opened again", async () => {
        const { app } = makeApp();
        const readJson = vi.spyOn(app.services.storage, "readJson");
        readJson.mockRejectedValueOnce(new Error("storage temporarily unavailable"));
        const session = new SidechatSession(app);

        await session.load();
        expect(session.getSnapshot().error).not.toBeNull();

        await session.load();
        expect(readJson).toHaveBeenCalledTimes(2);
        expect(session.getSnapshot().ready).toBe(true);
        expect(session.getSnapshot().error).toBeNull();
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
        expect(session.getSnapshot().settings).toEqual(DEFAULT_SETTINGS);
        expect(session.getSnapshot().configured).toBe(false);
    });

    it("migrates the legacy single provider and keeps its hostname credential name", async () => {
        const { app, written } = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }] });
        written.settings = LEGACY_SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const settings = session.getSnapshot().settings;
        expect(settings.version).toBe(2);
        expect(settings.providers).toHaveLength(1);
        expect(settings.providers[0]).toMatchObject({
            protocol: "anthropic",
            baseUrl: "https://api.anthropic.com",
            secretName: "api.anthropic.com",
            headers: [],
        });
        expect(settings.providers[0].models[0]).toMatchObject({
            id: MODEL_ID,
            name: MODEL_ID,
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            supportsImage: true,
            maxOutputTokens: 32_000,
        });
        expect(settings.activeProviderId).toBe(settings.providers[0].id);
        expect(settings.activeModelId).toBe(MODEL_ID);
        expect(session.getSnapshot()).toMatchObject({ configured: true, credential: "set" });
        expect(written.settings).toEqual(settings);
    });

    it("migrates a saved model from the old extended-thinking flag to supported levels", async () => {
        const { app, written } = makeApp();
        const legacyThinking = {
            id: "legacy-thinking",
            name: "Legacy Thinking",
            supportsThinking: true,
            supportsImage: false,
            contextLength: 100_000,
            maxOutputTokens: 4096,
            reasoningLevel: "high",
        };
        const legacyPlain = {
            ...legacyThinking,
            id: "legacy-plain",
            name: "Legacy Plain",
            supportsThinking: false,
            reasoningLevel: "medium",
        };
        written.settings = {
            version: 2,
            providers: [{
                ...SETTINGS.providers[0],
                models: [legacyThinking, legacyPlain],
            }],
            activeProviderId: PROVIDER_ID,
            activeModelId: "legacy-thinking",
        };
        const session = new SidechatSession(app);
        await session.load();
        const models = session.getSnapshot().settings.providers[0].models;
        expect(models[0]).toMatchObject({
            id: "legacy-thinking",
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            reasoningLevel: "high",
        });
        expect(models[0]).not.toHaveProperty("supportsThinking");
        expect(models[1]).toMatchObject({
            id: "legacy-plain",
            reasoningLevels: [],
        });
    });

    it("reads the display mode from this machine, and writes it back", async () => {
        const { app, written, storageDocuments } = makeApp();
        storageDocuments.set("preferences/display", { displayMode: "detailed" });
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot()).toMatchObject({ displayMode: "detailed" });
        expect(await session.savePreferences({ displayMode: "minimal" })).toBe(true);
        expect(session.getSnapshot()).toMatchObject({ displayMode: "minimal" });
        expect(storageDocuments.get("preferences/display")).toEqual({ displayMode: "minimal" });
        // The provider settings in the project are untouched: this is a preference of this machine.
        expect(written.settings).toBeUndefined();

        const reopened = new SidechatSession(app);
        await reopened.load();
        expect(reopened.getSnapshot()).toMatchObject({ displayMode: "minimal" });
    });

    it("uses standard mode when nothing is stored or the stored preference is unusable", async () => {
        const { app, storageDocuments } = makeApp();
        storageDocuments.set("preferences/display", "not a document");
        const session = new SidechatSession(app);
        await session.load();
        expect(session.getSnapshot()).toMatchObject({ displayMode: "standard" });

        const legacy = makeApp();
        legacy.storageDocuments.set("preferences/display", { showThinking: false, collapseThinking: true });
        const legacySession = new SidechatSession(legacy.app);
        await legacySession.load();
        expect(legacySession.getSnapshot()).toMatchObject({ displayMode: "standard" });
    });
});

describe("saving the provider settings", () => {
    it("stores multiple providers, trims fields and keeps credentials separate", async () => {
        const { app, written, agent } = makeApp({ secrets: [{ name: providerSecretName("p-openai"), available: true }] });
        const session = new SidechatSession(app);
        await session.load();
        const draft = settingsWith({
            id: "p-openai",
            name: "  My OpenAI  ",
            protocol: "openai",
            baseUrl: "  https://api.openai.com/v1 ",
            headers: [{ name: "  X-Custom  ", value: "yes" }],
        }, { id: " gpt-5 ", name: " GPT-5 " });
        expect(await session.saveSettings(draft)).toBe(true);
        const saved = session.getSnapshot().settings;
        expect(saved.providers[0]).toMatchObject({
            id: "p-openai",
            name: "My OpenAI",
            baseUrl: "https://api.openai.com/v1",
            secretName: providerSecretName("p-openai"),
            headers: [{ name: "X-Custom", value: "yes" }],
        });
        expect(saved.providers[0].models[0]).toMatchObject({ id: "gpt-5", name: "GPT-5" });
        expect(saved.activeProviderId).toBe("p-openai");
        expect(saved.activeModelId).toBe("gpt-5");
        expect(session.getSnapshot().configured).toBe(true);
        expect(session.getSnapshot().credentials).toEqual({ "p-openai": "set" });
        expect(agent.secrets.list).toHaveBeenCalled();
    });

    it("selects models across providers and persists a changed thinking level", async () => {
        const { app, written } = makeApp({ tools: [] });
        const first = SETTINGS.providers[0];
        const second = {
            ...first,
            id: "p-openai",
            name: "OpenAI",
            protocol: "openai" as const,
            baseUrl: "https://api.openai.com/v1",
            secretName: providerSecretName("p-openai"),
            models: [createModelConfig("gpt-5", "GPT-5", { reasoningLevels: [...SIDECHAT_REASONING_LEVELS], reasoningLevel: "low" })],
        };
        written.settings = { ...SETTINGS, providers: [first, second], activeProviderId: first.id, activeModelId: MODEL_ID };
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.setActiveModel(second.id, "gpt-5")).toBe(true);
        expect(session.getSnapshot().settings).toMatchObject({ activeProviderId: second.id, activeModelId: "gpt-5" });
        expect(await session.setReasoningLevel("max")).toBe(true);
        const active = session.getSnapshot().settings.providers.find(provider => provider.id === second.id)?.models[0];
        expect(active?.reasoningLevel).toBe("max");
        expect((written.settings as SidechatSettings).providers.find(provider => provider.id === second.id)?.models[0].reasoningLevel).toBe("max");
    });

    it("only accepts reasoning levels the active model supports", async () => {
        const { app, written } = makeApp({ tools: [] });
        const restricted = settingsWith({
            id: "p-openai",
            protocol: "openai",
            baseUrl: "https://api.openai.com/v1",
        }, {
            id: "gpt-5",
            reasoningLevels: ["low", "high"],
            reasoningLevel: "low",
        });
        written.settings = restricted;
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.setReasoningLevel("max")).toBe(false);
        expect(await session.setModelSelection("p-openai", "gpt-5", "max")).toBe(false);
        expect(session.getSnapshot().settings.providers[0].models[0].reasoningLevel).toBe("low");
        expect(written.settings).toBe(restricted);
        expect(await session.setModelSelection("p-openai", "gpt-5", "high")).toBe(true);
        expect(session.getSnapshot().settings.providers[0].models[0].reasoningLevel).toBe("high");
    });

    it("keeps a quick thinking-level and model change together instead of losing one save", async () => {
        const { app, written } = makeApp({ tools: [] });
        const first = SETTINGS.providers[0];
        const second = {
            ...first,
            id: "p-openai",
            name: "OpenAI",
            protocol: "openai" as const,
            baseUrl: "https://api.openai.com/v1",
            secretName: providerSecretName("p-openai"),
            models: [createModelConfig("gpt-5", "GPT-5", { reasoningLevels: [...SIDECHAT_REASONING_LEVELS], reasoningLevel: "low" })],
        };
        written.settings = { ...SETTINGS, providers: [first, second], activeProviderId: first.id, activeModelId: MODEL_ID };
        const session = new SidechatSession(app);
        await session.load();
        await Promise.all([
            session.setReasoningLevel("max"),
            session.setModelSelection(second.id, "gpt-5", "high"),
        ]);
        const settings = session.getSnapshot().settings;
        expect(settings.providers[0].models[0].reasoningLevel).toBe("max");
        expect(settings).toMatchObject({ activeProviderId: second.id, activeModelId: "gpt-5" });
        expect(settings.providers.find(provider => provider.id === second.id)?.models[0].reasoningLevel).toBe("high");
    });

    it("forgets a removed provider's credential", async () => {
        const { app, agent } = makeApp();
        const managed = settingsWith({ id: "p-managed" });
        const session = new SidechatSession(app);
        await session.load();
        await session.saveSettings(managed);
        await session.saveSettings(DEFAULT_SETTINGS);
        expect(agent.secrets.forget).toHaveBeenCalledWith(providerSecretName("p-managed"));
        agent.secrets.forget.mockClear();
        await session.saveSettings(SETTINGS);
        await session.saveSettings(DEFAULT_SETTINGS);
        expect(agent.secrets.forget).toHaveBeenCalledWith("api.anthropic.com");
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
        expect(await session.enterCredential("api.anthropic.com", "API key")).toBe(true);
        expect(secretSets).toEqual([{ name: "api.anthropic.com", label: "API key" }]);
        expect(JSON.stringify(session.getSnapshot())).not.toMatch(/sk-|secret"|value"/);
        expect(session.getSnapshot().storedSecrets).toEqual(["api.anthropic.com"]);
        expect(session.getSnapshot().credentials).toEqual({ [PROVIDER_ID]: "set" });
        expect(agent.secrets.set).toHaveBeenCalledTimes(1);
    });

    it("can store a key before its provider draft has been saved", async () => {
        const { app, secretSets, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        const secretName = providerSecretName("p-draft");
        expect(await session.enterCredential(secretName, "Draft API key")).toBe(true);
        expect(secretSets).toEqual([{ name: secretName, label: "Draft API key" }]);
        expect(session.getSnapshot().storedSecrets).toEqual([secretName]);
        expect(session.getSnapshot().credentials).toEqual({});
        expect(session.getSnapshot().credential).toBe("unset");
        expect(agent.secrets.set).toHaveBeenCalledTimes(1);
    });

    it("keeps a key typed before the provider was saved once the provider is saved", async () => {
        const { app, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        const settings = settingsWith({ id: "p-draft", baseUrl: "https://draft.example/v1" });
        const provider = settings.providers[0];
        expect(await session.enterCredential(provider.secretName, "Draft API key")).toBe(true);
        expect(session.getSnapshot().credentials).toEqual({});
        expect(await session.saveSettings(settings)).toBe(true);
        expect(session.getSnapshot().credentials).toEqual({ [provider.id]: "set" });
        expect(session.getSnapshot().credential).toBe("set");
        expect(agent.secrets.forget).not.toHaveBeenCalled();
    });

    it("is not asked for when the secret name is invalid", async () => {
        const { app, secretSets } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        expect(await session.enterCredential("not a secret name", "API key")).toBe(false);
        expect(secretSets).toEqual([]);
    });

    it("is forgotten by name", async () => {
        const { app, agent } = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }] });
        const session = new SidechatSession(app);
        await session.load();
        await session.saveSettings(SETTINGS);
        expect(session.getSnapshot().credential).toBe("set");
        expect(await session.removeCredential("api.anthropic.com")).toBe(true);
        expect(agent.secrets.forget).toHaveBeenCalledWith("api.anthropic.com");
        expect(session.getSnapshot().credential).toBe("unset");
        expect(session.getSnapshot().storedSecrets).toEqual([]);
    });

    it("uses a stable per-provider secret name instead of the hostname for new providers", async () => {
        const { app, secretSets, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        const settings = settingsWith({ id: "p-stable", baseUrl: "https://api.example.com/v1" });
        await session.saveSettings(settings);
        expect(await session.enterCredential(settings.providers[0].secretName, "Example API key")).toBe(true);
        expect(secretSets).toEqual([{ name: providerSecretName("p-stable"), label: "Example API key" }]);
        expect(agent.secrets.set).toHaveBeenCalledTimes(1);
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
        await session.saveSettings(settingsWith({
            protocol: "anthropic",
            baseUrl: "api.anthropic.com",
        }, { id: "m" }));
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

    it("sends and keeps an attachment-only message, including after reopening the conversation", async () => {
        const { app, written, sent } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const attachment = {
            kind: "image" as const,
            name: "shot.png",
            mimeType: "image/png",
            content: "AAAA",
            size: 4,
        };
        const seen: SidechatEntry[][] = [];
        session.subscribe(() => seen.push([...session.getSnapshot().entries]));
        await session.send("", [attachment]);
        expect(seen[0]).toEqual([{ kind: "user", id: "user-1", text: "", attachments: [attachment] }]);
        expect(sent.length).toBeGreaterThan(0);
        const body = JSON.parse(sent[0].body ?? "{}") as { messages: unknown[] };
        expect(body.messages[0]).toEqual({
            role: "user",
            content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }],
        });

        const reopened = new SidechatSession(app);
        await reopened.load();
        expect(reopened.getSnapshot().entries[0]).toEqual({
            kind: "user",
            id: "user-1",
            text: "",
            attachments: [attachment],
        });
        expect(reopened.getSnapshot().sessions[0].title).toBe("shot.png");
    });

    it("sends and keeps a reference-only message, including after reopening the conversation", async () => {
        const { app, written, sent } = makeApp({ tools: [] });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const reference: SidechatUserReference = {
            kind: "scene",
            name: "Corridor",
            path: "story:story-1/scene:corridor",
            storyId: "story-1",
            storyName: "Starfall",
            sceneId: "corridor",
            sceneName: "Corridor",
        };
        const seen: SidechatEntry[][] = [];
        session.subscribe(() => seen.push([...session.getSnapshot().entries]));
        await session.send("", [], [reference]);
        expect(seen[0]).toEqual([{ kind: "user", id: "user-1", text: "", references: [reference] }]);
        expect(sent.length).toBeGreaterThan(0);
        expect(JSON.stringify(sent[0].body)).toContain("[Referenced scene: Corridor]");

        const reopened = new SidechatSession(app);
        await reopened.load();
        expect(reopened.getSnapshot().entries[0]).toEqual({
            kind: "user",
            id: "user-1",
            text: "",
            references: [reference],
        });
        expect(reopened.getSnapshot().sessions[0].title).toBe("Corridor");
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

    it("uses Bearer auth and custom headers for an OpenAI-compatible provider", async () => {
        const { app, written, sent, agent } = makeApp({
            secrets: [{ name: providerSecretName("p-openai"), available: true }],
            tools: [],
        });
        written.settings = settingsWith({
            id: "p-openai",
            protocol: "openai",
            baseUrl: "https://api.openai.com/v1",
            headers: [{ name: "X-Custom", value: "custom-value" }],
        }, { id: "gpt-5", reasoningLevels: ["low"], reasoningLevel: "low", maxOutputTokens: 2048 });
        const session = new SidechatSession(app);
        await session.load();
        await session.send("go");
        await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
        expect(sent[0].auth).toEqual({
            secret: providerSecretName("p-openai"),
            header: "authorization",
            prefix: "Bearer ",
        });
        expect(sent[0].headers).toMatchObject({ "x-custom": "custom-value" });
        const body = JSON.parse(sent[0].body ?? "{}") as Record<string, unknown>;
        expect(body).toMatchObject({ reasoning_effort: "low", max_completion_tokens: 2048 });
        expect(agent.tools.onAwaitingApproval).toHaveBeenCalledTimes(1);
    });

    it("fetches models for a saved provider through its auth and custom headers", async () => {
        const { app, written, sent, agent } = makeApp({
            secrets: [{ name: "api.anthropic.com", available: true }],
        });
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const models = await session.fetchModels(SETTINGS.providers[0]);
        expect(models).toEqual([{
            id: "listed-model",
            contextLength: 1_048_576,
            supportsThinking: true,
            supportsImage: true,
        }]);
        expect(sent[0]).toMatchObject({
            method: "GET",
            url: "https://api.anthropic.com/v1/models?limit=1000",
            auth: { secret: "api.anthropic.com", header: "x-api-key" },
        });
        expect(agent.secrets.list).toHaveBeenCalled();
    });

    it("fetches models for an unsaved draft provider with its own address, headers and key", async () => {
        const secretName = providerSecretName("p-draft");
        const { app, written, sent } = makeApp({ secrets: [{ name: secretName, available: true }] });
        const session = new SidechatSession(app);
        await session.load();
        const models = await session.fetchModels({
            protocol: "openai",
            baseUrl: "https://draft.example/v1",
            secretName,
            headers: [{ name: "X-Draft", value: "yes" }],
        });
        expect(models.map(model => model.id)).toEqual(["listed-model"]);
        expect(written.settings).toBeUndefined();
        expect(sent[0]).toMatchObject({
            method: "GET",
            url: "https://draft.example/v1/models",
            auth: { secret: secretName, header: "authorization", prefix: "Bearer " },
        });
        expect(sent[0].headers).toMatchObject({ "x-draft": "yes" });
    });

    it("asks once for a list that is already on its way, and again after it has come", async () => {
        const { app, written, sent } = makeApp();
        written.settings = SETTINGS;
        const session = new SidechatSession(app);
        await session.load();
        const [first, second] = await Promise.all([
            session.fetchModels(SETTINGS.providers[0]),
            session.fetchModels({ ...SETTINGS.providers[0] }),
        ]);
        expect(sent).toHaveLength(1);
        expect(second).toEqual(first);
        await session.fetchModels(SETTINGS.providers[0]);
        expect(sent).toHaveLength(2);
        await Promise.all([
            session.fetchModels(SETTINGS.providers[0]),
            session.fetchModels({ ...SETTINGS.providers[0], baseUrl: "https://other.example" }),
        ]);
        expect(sent).toHaveLength(4);
    });

    it("has nothing that answers a write question: the host asks in its own window", async () => {
        const { app, agent } = makeApp();
        const session = new SidechatSession(app);
        await session.load();
        // The session is what the panel can reach. If either of these comes back, a card in the
        // workspace page can allow a write again, and so can any other plugin in that page.
        expect("respondApproval" in session).toBe(false);
        expect("respondApproval" in agent.tools).toBe(false);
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

describe("conversations that will not read back", () => {
    const said = async (options: Parameters<typeof makeApp>[0] = {}) => {
        const made = makeApp({ secrets: [{ name: "api.anthropic.com", available: true }], ...options });
        made.written.settings = SETTINGS;
        const session = new SidechatSession(made.app);
        await session.load();
        await session.send("first");
        await session.startNew();
        await session.send("second");
        return { ...made, ids: session.getSnapshot().sessions.map(summary => summary.id) };
    };
    const reopened = async (app: PluginApp) => {
        const session = new SidechatSession(app);
        await session.load();
        return session;
    };

    it("are listed again from their own documents when the list is damaged, which is kept", async () => {
        const { app, storageDocuments, ids } = await said();
        storageDocuments.set("sessions/index", { version: 1, sessions: "gone" });
        const session = await reopened(app);
        expect(session.getSnapshot().sessions.map(summary => summary.title).sort()).toEqual(["first", "second"]);
        await session.open(ids[1]);
        expect(session.getSnapshot().entries[0]).toMatchObject({ kind: "user", text: "first" });
        await session.send("more");
        expect([...storageDocuments.entries()].filter(([id]) => id.startsWith("unreadable/")).map(([, value]) => value)).toEqual([{ version: 1, sessions: "gone" }]);
        expect((storageDocuments.get("sessions/index") as { sessions: unknown[] }).sessions).toHaveLength(2);
    });

    it("say so when one is opened, and stay as they are", async () => {
        const { app, storageDocuments, ids } = await said();
        storageDocuments.set("sessions/session-" + ids[1], { version: 1, entries: "gone" });
        const session = await reopened(app);
        await session.open(ids[1]);
        expect(session.getSnapshot().error?.kind).toBe("unreadable");
        await session.send("more");
        expect(storageDocuments.get("sessions/session-" + ids[1])).toEqual({ version: 1, entries: "gone" });
        expect(session.getSnapshot().sessions.map(summary => summary.id)).toContain(ids[1]);
    });

    it("are not dropped from the list by a save made while the list could not be read", async () => {
        const { app, storage, storageDocuments } = await said();
        const read = storage.read.getMockImplementation()!;
        let failures = 1;
        storage.read.mockImplementation(async ref => {
            if (ref.key === "index" && failures > 0) {
                failures -= 1;
                return { success: false as const, error: "the file is locked" } as never;
            }
            return read(ref);
        });
        const session = await reopened(app);
        expect(session.getSnapshot()).toMatchObject({ sessions: [], error: { kind: "unreadable" } });
        await session.send("third");
        expect(session.getSnapshot().sessions.map(summary => summary.title).sort()).toEqual(["first", "second", "third"]);
        expect((storageDocuments.get("sessions/index") as { sessions: unknown[] }).sessions).toHaveLength(3);
    });
});
