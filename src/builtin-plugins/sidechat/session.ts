/**
 * What one open panel of Sidechat holds: the model providers the author connected, and the
 * conversation so far.
 *
 * Kept apart from the panel component so the whole of it can be driven without React: the panel
 * subscribes and draws the snapshot, and tests hand it an `app` of their own.
 *
 * ## What is stored where
 *
 * - **Providers, models and custom headers** are project content: they are written with
 *   `app.services.storage`, so they travel with the project and are versioned with it. A legacy
 *   single-provider file is read as one provider and written back in the multi-provider shape.
 * - **API credentials** are the host's. This class names each provider's secret, asks the host to
 *   have the author type it in a Studio window, and learns whether one is stored. It never sees the
 *   value. Removing a provider that uses a Sidechat-generated secret also forgets that secret.
 * - **The conversation** is kept through `app.privileged.storage`: on this machine and outside the
 *   project, keyed to the project the window has open. It is written when an exchange ends and read
 *   back when the panel opens, so closing Studio does not end it.
 *
 * Comments in English per project convention.
 */

import type {
    AgentCallResult,
    PluginAgentApprovalNotice,
    PluginAgentToolSummary,
    PluginApp,
} from "narraleaf-studio/plugin";
import { condenseToFit, messagesForRequest, runExchange, type SidechatTurnView, type ToolsBridge } from "./conversation";
import {
    CONVERSATION_KEY,
    CONVERSATION_NAMESPACE,
    MAX_SESSIONS,
    SESSIONS_NAMESPACE,
    SESSION_INDEX_KEY,
    SESSION_KEY_PREFIX,
    UNREADABLE_NAMESPACE,
    createSessionId,
    restoreConversation,
    restoreSessionIndex,
    sessionKey,
    sessionStartedAt,
    storeConversation,
    storeSessionIndex,
    titleOf,
    type SessionIndex,
    type SidechatSessionSummary,
} from "./history";
import {
    DEFAULT_MAX_OUTPUT_TOKENS,
    SIDECHAT_REASONING_LEVELS,
    SidechatError,
    createModelConfig,
    createProvider,
    createRelay,
    isSidechatReasoningLevel,
    listProviderModels,
    normalizeBaseUrl,
    relayAuthFor,
    type NetworkBridge,
    type SidechatMessage,
    type SidechatModelConfig,
    type SidechatModelListing,
    type SidechatProtocol,
    type SidechatReasoningLevel,
    type SidechatUserAttachment,
    type SidechatUserReference,
} from "./providers";

export type SidechatHeaderConfig = { name: string; value: string };

export type SidechatProviderConfig = {
    id: string;
    name: string;
    protocol: SidechatProtocol;
    /** As the author typed it. Normalized when a conversation starts. */
    baseUrl: string;
    /** The sealed credential's name in the host vault; the value never enters this file. */
    secretName: string;
    headers: SidechatHeaderConfig[];
    models: SidechatModelConfig[];
};

export type SidechatSettings = {
    version: 2;
    providers: SidechatProviderConfig[];
    activeProviderId: string;
    activeModelId: string;
};

export const DEFAULT_SETTINGS: SidechatSettings = {
    version: 2,
    providers: [],
    activeProviderId: "",
    activeModelId: "",
};

/** The largest a saved conversation is written: the store takes 4 MB per value. */
const STORED_BYTES_MAX = 3.5 * 1024 * 1024;

/** The namespace the settings are stored under; the file is `plugin__<id>__settings.json`. */
const STORAGE_NAMESPACE = "settings";

/** How much of a turn's thinking and tool calls the panel draws, kept with conversations on this machine. */
export const SIDECHAT_DISPLAY_MODES = ["detailed", "standard", "minimal"] as const;

export type SidechatDisplayMode = (typeof SIDECHAT_DISPLAY_MODES)[number];

export type SidechatPreferences = {
    displayMode: SidechatDisplayMode;
};

export const DEFAULT_PREFERENCES: SidechatPreferences = { displayMode: "standard" };

const PREFERENCES_NAMESPACE = "preferences";
const PREFERENCES_KEY = "display";

/** One thing on screen in the conversation: what the author sent, or one turn of the agent's. */
export type SidechatEntry =
    | { kind: "user"; id: string; text: string; attachments?: SidechatUserAttachment[]; references?: SidechatUserReference[] }
    | { kind: "agent"; view: SidechatTurnView };

/** What the panel draws. A new object is made only when something changed. */
export type SidechatSnapshot = {
    /** The stored settings have been read. */
    ready: boolean;
    settings: SidechatSettings;
    /** An active provider has an address and a model, so a conversation can start. */
    configured: boolean;
    /** Whether a credential is stored on this machine for the active provider. */
    credential: "set" | "unset";
    /** The same state for every configured provider, so the settings dialog can show each row. */
    credentials: Readonly<Record<string, "set" | "unset">>;
    /** Secret names the host vault holds for this plugin, whether a saved provider uses one or not. */
    storedSecrets: readonly string[];
    fullAccess: boolean;
    running: boolean;
    /** When the exchange that is running was sent, or null while the panel is idle. */
    runStartedAt: number | null;
    /** How much of each turn's thinking and tool calls is expanded. */
    displayMode: SidechatDisplayMode;
    entries: readonly SidechatEntry[];
    /** The conversations this project keeps, most recently used first. */
    sessions: readonly SidechatSessionSummary[];
    /** The conversation on screen; null while the author is on a blank one. */
    activeId: string | null;
    /** A failure that happened before a turn started, one that ended it, or one that kept the conversation from being saved. */
    error: SidechatError | null;
};

/**
 * The name a legacy credential for an address was kept under.
 *
 * Kept for migrating a single-provider project written before providers had ids: the existing key
 * under this name stays usable, and two projects on the same host continue to share it. New
 * providers get a stable id-derived name from {@link providerSecretName} instead.
 */
export function secretNameFor(baseUrl: string): string | null {
    let url: URL;
    try {
        url = new URL(baseUrl.trim());
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
    const port = url.port !== "" && url.port !== "80" && url.port !== "443" ? "-" + url.port : "";
    const name = host + port;
    return /^[A-Za-z0-9._-]{1,64}$/.test(name) ? name : null;
}

const SECRET_NAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MANAGED_SECRET_PREFIX = "sp-";

/** A new provider id, valid as a storage key and unlikely to collide with another project's. */
export function createProviderId(now: number = Date.now(), random: string = Math.random().toString(36).slice(2, 8)): string {
    const clean = random.replace(/[^A-Za-z0-9]/g, "").slice(0, 8);
    return `p${now.toString(36)}${clean}`.slice(0, 48);
}

/** The vault name for a provider's credential. Stable across edits to its address and protocol. */
export function providerSecretName(providerId: string): string {
    const clean = providerId.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 60) || "provider";
    return `${MANAGED_SECRET_PREFIX}${clean}`.slice(0, 64);
}

function recordOf(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function providerNameFromBaseUrl(protocol: SidechatProtocol, baseUrl: string): string {
    try {
        const hostname = new URL(baseUrl.trim()).hostname;
        if (hostname !== "") {
            return hostname;
        }
    } catch {
        // The address is not complete yet; use the protocol's name instead.
    }
    return protocol === "anthropic" ? "Anthropic" : "OpenAI";
}

function readModelConfig(value: unknown): SidechatModelConfig | null {
    const record = recordOf(value);
    if (!record) {
        return null;
    }
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (id === "") {
        return null;
    }
    const name = typeof record.name === "string" && record.name.trim() !== "" ? record.name.trim() : id;
    const reasoningLevels = Array.isArray(record.reasoningLevels)
        ? record.reasoningLevels.filter(isSidechatReasoningLevel)
        : record.supportsThinking === true
            ? [...SIDECHAT_REASONING_LEVELS]
            : [];
    return createModelConfig(id, name, {
        reasoningLevels,
        supportsImage: record.supportsImage === true,
        contextLength: typeof record.contextLength === "number" ? record.contextLength : undefined,
        maxOutputTokens: typeof record.maxOutputTokens === "number" ? record.maxOutputTokens : undefined,
        reasoningLevel: isSidechatReasoningLevel(record.reasoningLevel) ? record.reasoningLevel : undefined,
    });
}

function readHeaderConfig(value: unknown): SidechatHeaderConfig | null {
    const record = recordOf(value);
    if (!record) {
        return null;
    }
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (name === "") {
        return null;
    }
    return {
        name: name.slice(0, 256),
        value: typeof record.value === "string" ? record.value.slice(0, 16_384) : "",
    };
}

function readProviderConfig(value: unknown): SidechatProviderConfig | null {
    const record = recordOf(value);
    if (!record) {
        return null;
    }
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!PROVIDER_ID_PATTERN.test(id)) {
        return null;
    }
    const protocol: SidechatProtocol = record.protocol === "anthropic" ? "anthropic" : "openai";
    const baseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
    const name = typeof record.name === "string" && record.name.trim() !== ""
        ? record.name.trim().slice(0, 120)
        : providerNameFromBaseUrl(protocol, baseUrl);
    const secretName = typeof record.secretName === "string" && SECRET_NAME_PATTERN.test(record.secretName)
        ? record.secretName
        : providerSecretName(id);
    const headers = Array.isArray(record.headers)
        ? record.headers.slice(0, 64).map(readHeaderConfig).filter((header): header is SidechatHeaderConfig => header !== null)
        : [];
    const modelIds = new Set<string>();
    const models: SidechatModelConfig[] = [];
    if (Array.isArray(record.models)) {
        for (const raw of record.models.slice(0, 500)) {
            const model = readModelConfig(raw);
            if (model && !modelIds.has(model.id)) {
                modelIds.add(model.id);
                models.push(model);
            }
        }
    }
    return { id, name, protocol, baseUrl, secretName, headers, models };
}

/**
 * Read either the current multi-provider document or the legacy flat one.
 *
 * The legacy branch picks a deterministic provider id and keeps the old hostname-derived secret
 * name when it has one, so a key stored before the upgrade is still found after it.
 */
function readSettings(value: unknown): { settings: SidechatSettings; migrated: boolean } {
    const record = recordOf(value);
    if (!record) {
        return { settings: DEFAULT_SETTINGS, migrated: false };
    }
    if (record.version === 2 && Array.isArray(record.providers)) {
        const seen = new Set<string>();
        const providers: SidechatProviderConfig[] = [];
        for (const raw of record.providers.slice(0, 128)) {
            const provider = readProviderConfig(raw);
            if (provider && !seen.has(provider.id)) {
                seen.add(provider.id);
                providers.push(provider);
            }
        }
        const requestedProvider = typeof record.activeProviderId === "string" ? record.activeProviderId : "";
        const activeProvider = providers.find(provider => provider.id === requestedProvider) ?? providers[0];
        const activeProviderId = activeProvider?.id ?? "";
        const requestedModel = typeof record.activeModelId === "string" ? record.activeModelId : "";
        const activeModel = activeProvider?.models.find(model => model.id === requestedModel) ?? activeProvider?.models[0];
        return {
            settings: {
                version: 2,
                providers,
                activeProviderId,
                activeModelId: activeModel?.id ?? "",
            },
            migrated: false,
        };
    }
    const legacy = "protocol" in record || "baseUrl" in record || "model" in record;
    if (!legacy) {
        return { settings: DEFAULT_SETTINGS, migrated: false };
    }
    const protocol: SidechatProtocol = record.protocol === "openai" ? "openai" : "anthropic";
    const baseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
    const model = typeof record.model === "string" ? record.model.trim() : "";
    if (baseUrl === "" && model === "") {
        return { settings: DEFAULT_SETTINGS, migrated: true };
    }
    let hash = 2166136261;
    const seed = `${protocol}\0${baseUrl}\0${model}`;
    for (let index = 0; index < seed.length; index += 1) {
        hash ^= seed.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    const id = `legacy${(hash >>> 0).toString(36)}`;
    const secretName = secretNameFor(baseUrl) ?? providerSecretName(id);
    const models = model === ""
        ? []
        : [createModelConfig(model, model, {
            reasoningLevels: [...SIDECHAT_REASONING_LEVELS],
            supportsImage: true,
            reasoningLevel: protocol === "openai" ? "high" : "medium",
            maxOutputTokens: protocol === "anthropic" ? 32_000 : DEFAULT_MAX_OUTPUT_TOKENS,
        })];
    return {
        settings: {
            version: 2,
            providers: [{
                id,
                name: providerNameFromBaseUrl(protocol, baseUrl),
                protocol,
                baseUrl,
                secretName,
                headers: [],
                models,
            }],
            activeProviderId: id,
            activeModelId: models[0]?.id ?? "",
        },
        migrated: true,
    };
}

function activeProviderOf(settings: SidechatSettings): SidechatProviderConfig | undefined {
    return settings.providers.find(provider => provider.id === settings.activeProviderId);
}

function activeModelOf(settings: SidechatSettings): SidechatModelConfig | undefined {
    const provider = activeProviderOf(settings);
    return provider?.models.find(model => model.id === settings.activeModelId);
}

function configuredOf(settings: SidechatSettings): boolean {
    const provider = activeProviderOf(settings);
    const model = activeModelOf(settings);
    return provider !== undefined
        && model !== undefined
        && provider.baseUrl.trim() !== ""
        && model.id.trim() !== "";
}

function headersRecord(headers: readonly SidechatHeaderConfig[]): Record<string, string> {
    const result: Record<string, string> = {};
    for (const header of headers) {
        const name = header.name.trim();
        if (name !== "") {
            result[name] = header.value;
        }
    }
    return result;
}

function isSidechatDisplayMode(value: unknown): value is SidechatDisplayMode {
    return typeof value === "string" && (SIDECHAT_DISPLAY_MODES as readonly string[]).includes(value);
}

function readPreferences(value: unknown): SidechatPreferences {
    const record = recordOf(value) ?? {};
    return {
        displayMode: isSidechatDisplayMode(record.displayMode)
            ? record.displayMode
            : DEFAULT_PREFERENCES.displayMode,
    };
}

/** The host's answer to a call, as a result the conversation can read. */
type HostAnswer<T> = { success: boolean; data?: T; error?: string };

export class SidechatSession {
    private snapshot: SidechatSnapshot = {
        ready: false,
        settings: DEFAULT_SETTINGS,
        configured: false,
        credential: "unset",
        credentials: {},
        storedSecrets: [],
        fullAccess: false,
        running: false,
        runStartedAt: null,
        displayMode: DEFAULT_PREFERENCES.displayMode,
        entries: [],
        sessions: [],
        activeId: null,
        error: null,
    };
    private readonly listeners = new Set<() => void>();
    private readonly messages: SidechatMessage[] = [];
    private sessions: SidechatSessionSummary[] = [];
    private activeId: string | null = null;
    private controller: AbortController | null = null;
    private entryCounter = 0;
    private disposed = false;
    private loaded = false;
    private loadPromise: Promise<void> | null = null;
    private settingsQueue: Promise<unknown> = Promise.resolve();
    /** The list on this machine is in `sessions`. Until it is, writing the list would drop what it names. */
    private indexRead = false;
    private readonly modelRequests = new Map<string, Promise<SidechatModelListing[]>>();

    constructor(private readonly app: PluginApp) {}

    public readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    public readonly getSnapshot = (): SidechatSnapshot => this.snapshot;

    /**
     * Read what is stored, and what the host knows about this plugin's access.
     *
     * The panel can be remounted by the keep-alive stack, so the first call owns the work and every
     * later call shares its result instead of reading and restoring the conversation again.
     */
    public load(): Promise<void> {
        if (!this.loadPromise) {
            const attempt = this.loadOnce();
            this.loadPromise = attempt;
            void attempt.then(
                () => {
                    if (!this.loaded && this.loadPromise === attempt) {
                        this.loadPromise = null;
                    }
                },
                () => {
                    if (this.loadPromise === attempt) {
                        this.loadPromise = null;
                    }
                },
            );
        }
        return this.loadPromise;
    }

    private async loadOnce(): Promise<void> {
        try {
            const raw = await this.app.services.storage.readJson(STORAGE_NAMESPACE);
            const { settings, migrated } = readSettings(raw);
            const access = await this.host.tools.state();
            const preferences = await this.readPreferences();
            if (migrated && !this.app.services.workspace.frozen) {
                try {
                    await this.app.services.storage.writeJson(STORAGE_NAMESPACE, settings);
                } catch {
                    // The migrated shape is usable in memory; a later save can write it.
                }
            }
            this.patch({
                ready: true,
                error: null,
                settings,
                configured: configuredOf(settings),
                fullAccess: access.success && access.data?.fullAccess === true,
                ...preferences,
            });
            await this.refreshCredentials();
            await this.restore();
            this.loaded = true;
        } catch (error) {
            this.patch({ ready: true, error: toSidechatError(error) });
        }
    }

    /** Store the display preferences. They stay on this machine, like the conversations. */
    public savePreferences(next: Partial<SidechatPreferences>): Promise<boolean> {
        const displayMode = next.displayMode ?? this.snapshot.displayMode;
        if (!isSidechatDisplayMode(displayMode)) {
            return Promise.resolve(false);
        }
        this.patch({ displayMode });
        const preferences: SidechatPreferences = { displayMode };
        return this.enqueueSettings(async () => {
            try {
                const answer = await this.storage.write(
                    { namespace: PREFERENCES_NAMESPACE, key: PREFERENCES_KEY },
                    preferences,
                );
                if (!answer.success) {
                    throw new Error(answer.error ?? "Studio refused the request");
                }
                return true;
            } catch (error) {
                this.patch({ error: new SidechatError("storage", error instanceof Error ? error.message : String(error)) });
                return false;
            }
        });
    }

    /** Store the providers, models and active selection. Credentials are not part of this file. */
    public saveSettings(next: SidechatSettings): Promise<boolean> {
        return this.enqueueSettings(() => this.writeSettings(next));
    }

    private enqueueSettings<T>(task: () => Promise<T>): Promise<T> {
        const run = this.settingsQueue.then(task, task);
        this.settingsQueue = run.then(() => undefined, () => undefined);
        return run;
    }

    private async writeSettings(next: SidechatSettings): Promise<boolean> {
        if (this.app.services.workspace.frozen) {
            this.patch({ error: new SidechatError("host", "The project is read-only right now, so the model provider was not saved.") });
            return false;
        }
        const previous = this.snapshot.settings;
        const settings = readSettings({ ...next, version: 2 }).settings;
        try {
            await this.app.services.storage.writeJson(STORAGE_NAMESPACE, settings);
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
        this.patch({ settings, configured: configuredOf(settings), error: null });
        const retained = new Set(settings.providers.map(provider => provider.secretName));
        for (const provider of previous.providers) {
            if (!retained.has(provider.secretName)) {
                try {
                    await this.host.secrets.forget(provider.secretName);
                } catch {
                    // A provider removed from the project is gone even if its old vault entry remains.
                }
            }
        }
        await this.refreshCredentials();
        return true;
    }

    /** Select a model across any configured provider and remember it as the active one. */
    public setActiveModel(providerId: string, modelId: string): Promise<boolean> {
        return this.setModelSelection(providerId, modelId);
    }

    /** Select a model and, optionally, its thinking level in one settings write. */
    public setModelSelection(
        providerId: string,
        modelId: string,
        level?: SidechatReasoningLevel,
    ): Promise<boolean> {
        if (level !== undefined && !isSidechatReasoningLevel(level)) {
            return Promise.resolve(false);
        }
        return this.enqueueSettings(async () => {
            const settings = this.snapshot.settings;
            const provider = settings.providers.find(candidate => candidate.id === providerId);
            const model = provider?.models.find(entry => entry.id === modelId);
            if (!provider || !model) {
                return false;
            }
            if (level !== undefined && !model.reasoningLevels.includes(level)) {
                return false;
            }
            const nextLevel = level ?? model.reasoningLevel;
            if (
                settings.activeProviderId === providerId
                && settings.activeModelId === modelId
                && model.reasoningLevel === nextLevel
            ) {
                return true;
            }
            const providers = level === undefined
                ? settings.providers
                : settings.providers.map(candidate => candidate.id !== providerId
                    ? candidate
                    : {
                        ...candidate,
                        models: candidate.models.map(entry => entry.id !== modelId
                            ? entry
                            : { ...entry, reasoningLevel: level }),
                    });
            return this.writeSettings({
                ...settings,
                providers,
                activeProviderId: providerId,
                activeModelId: modelId,
            });
        });
    }

    /** Change the active model's thinking level. */
    public setReasoningLevel(level: SidechatReasoningLevel): Promise<boolean> {
        if (!isSidechatReasoningLevel(level)) {
            return Promise.resolve(false);
        }
        return this.enqueueSettings(async () => {
            const settings = this.snapshot.settings;
            const provider = activeProviderOf(settings);
            const model = activeModelOf(settings);
            if (!provider || !model) {
                return false;
            }
            if (!model.reasoningLevels.includes(level)) {
                return false;
            }
            if (model.reasoningLevel === level) {
                return true;
            }
            const providers = settings.providers.map(candidate => candidate.id !== provider.id
                ? candidate
                : {
                    ...candidate,
                    models: candidate.models.map(entry => entry.id !== model.id
                        ? entry
                        : { ...entry, reasoningLevel: level }),
                });
            return this.writeSettings({ ...settings, providers });
        });
    }

    /**
     * Have the author type a credential for one provider in a Studio window. The provider may be
     * an unsaved draft: the secret name is stable per provider, so the key can be stored before the
     * provider itself is saved. Answers whether one is stored now; the value never comes back here.
     */
    public async enterCredential(secretName: string, label: string): Promise<boolean> {
        if (!SECRET_NAME_PATTERN.test(secretName)) {
            this.patch({ error: new SidechatError("not_found", "The provider has no credential name yet.") });
            return false;
        }
        try {
            const answer = await this.host.secrets.set({ name: secretName, label });
            await this.refreshCredentials();
            return answer.success && answer.data?.stored === true;
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
    }

    /** Forget one provider's credential, whether or not the provider has been saved. */
    public async removeCredential(secretName: string): Promise<boolean> {
        if (!SECRET_NAME_PATTERN.test(secretName)) {
            return false;
        }
        try {
            const answer = await this.host.secrets.forget(secretName);
            await this.refreshCredentials();
            return answer.success && answer.data?.forgotten === true;
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
    }

    /**
     * Fetch the models a provider offers, through the same relay and sealed credential. Takes the
     * provider from the dialog draft rather than saved settings, so models can be fetched before
     * the provider is saved.
     *
     * Asked again while the same list is on its way, it answers with that one: the address may be
     * waiting for the author's permission, and a second request would ask for it a second time.
     */
    public fetchModels(provider: Pick<SidechatProviderConfig, "protocol" | "baseUrl" | "secretName" | "headers">): Promise<SidechatModelListing[]> {
        const key = JSON.stringify([provider.protocol, provider.baseUrl, provider.secretName, provider.headers]);
        const underWay = this.modelRequests.get(key);
        if (underWay) {
            return underWay;
        }
        const request = this.requestModels(provider).finally(() => this.modelRequests.delete(key));
        this.modelRequests.set(key, request);
        return request;
    }

    private async requestModels(provider: Pick<SidechatProviderConfig, "protocol" | "baseUrl" | "secretName" | "headers">): Promise<SidechatModelListing[]> {
        if (provider.baseUrl.trim() === "") {
            throw new SidechatError("not_found", "The provider has no base URL yet.");
        }
        const baseUrl = normalizeBaseUrl(provider.protocol, provider.baseUrl);
        await this.refreshCredentials();
        const auth = this.snapshot.storedSecrets.includes(provider.secretName)
            ? relayAuthFor(provider.protocol, provider.secretName)
            : null;
        const relay = createRelay(this.networkBridge(), auth, headersRecord(provider.headers));
        return listProviderModels(provider.protocol, baseUrl, relay);
    }

    /** Let the agent change projects without a confirmation for each change, or stop letting it. */
    public async setFullAccess(on: boolean): Promise<boolean> {
        try {
            const answer = await this.host.tools.setFullAccess(on);
            if (!answer.success) {
                // The switch would otherwise move and snap back with nothing said. The host's own
                // sentence is the reason: the author declined, or the plugin may not ask.
                this.patch({ error: new SidechatError("host", answer.error ?? "Studio refused the request") });
                return false;
            }
            this.patch({ fullAccess: answer.data?.fullAccess === true, error: null });
            return true;
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
    }

    /** Send one message and let the agent work until it is done, stopped or failed. */
    public async send(
        text: string,
        attachments: readonly SidechatUserAttachment[] = [],
        references: readonly SidechatUserReference[] = [],
    ): Promise<void> {
        const message = text.trim();
        const files = attachments.map(attachment => ({ ...attachment }));
        const quoted = references.map(reference => ({ ...reference }));
        if ((message === "" && files.length === 0 && quoted.length === 0) || this.snapshot.running) {
            return;
        }
        const { settings } = this.snapshot;
        const providerConfig = activeProviderOf(settings);
        const modelConfig = activeModelOf(settings);
        if (!providerConfig || !modelConfig || providerConfig.baseUrl.trim() === "" || modelConfig.id.trim() === "") {
            return;
        }
        let baseUrl: string;
        try {
            baseUrl = normalizeBaseUrl(providerConfig.protocol, providerConfig.baseUrl);
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return;
        }
        const controller = new AbortController();
        this.controller = controller;
        this.ensureSession();
        this.entryCounter += 1;
        const startedAt = Date.now();
        const userEntry: SidechatEntry = {
            kind: "user",
            id: `user-${this.entryCounter}`,
            text: message,
            ...(files.length > 0 ? { attachments: files } : {}),
            ...(quoted.length > 0 ? { references: quoted } : {}),
        };
        this.patch({
            running: true,
            runStartedAt: startedAt,
            error: null,
            entries: [...this.snapshot.entries, userEntry],
            sessions: [...this.sessions],
            activeId: this.activeId,
        });
        try {
            const listed = await this.host.tools.list();
            if (!listed.success || !listed.data) {
                this.patch({ running: false, error: new SidechatError("host", listed.error ?? "Studio refused the request") });
                return;
            }
            const titles = new Map(listed.data.tools.map((tool: PluginAgentToolSummary) => [tool.name, tool.title]));
            const auth = this.snapshot.credentials[providerConfig.id] === "set"
                ? relayAuthFor(providerConfig.protocol, providerConfig.secretName)
                : null;
            const relay = createRelay(this.networkBridge(), auth, headersRecord(providerConfig.headers));
            const provider = createProvider(providerConfig.protocol, baseUrl, modelConfig.id, relay, {
                reasoningLevels: modelConfig.reasoningLevels,
                supportsImage: modelConfig.supportsImage,
                contextLength: modelConfig.contextLength,
                maxOutputTokens: modelConfig.maxOutputTokens,
                reasoningLevel: modelConfig.reasoningLevel,
            });
            const tools: ToolsBridge = {
                list: async () => listed,
                call: (call: { name: string; args?: Record<string, unknown> }) => this.host.tools.call(call) as Promise<HostAnswer<AgentCallResult>>,
                cancel: () => this.host.tools.cancel(),
                onAwaitingApproval: (handler: (notice: PluginAgentApprovalNotice) => void) => this.host.tools.onAwaitingApproval(handler),
            };
            await runExchange({
                protocol: providerConfig.protocol,
                provider,
                tools,
                messages: this.messages,
                text: message,
                attachments: files,
                references: quoted,
                id: `turn-${this.entryCounter}`,
                signal: controller.signal,
                supportsImage: modelConfig.supportsImage,
                contextLength: modelConfig.contextLength,
                startedAt,
                titleOf: (toolName: string) => titles.get(toolName) ?? toolName,
                onView: view => {
                    const entry: SidechatEntry = { kind: "agent", view };
                    const kept = this.snapshot.entries.filter(existing => existing.kind === "user" || existing.view.id !== view.id);
                    this.patch({ entries: [...kept, entry] });
                },
            });
        } catch (error) {
            this.patch({ error: controller.signal.aborted ? null : toSidechatError(error) });
        } finally {
            this.controller = null;
            this.patch({ running: false, runStartedAt: null });
            await this.save();
        }
    }

    /**
     * Stop the conversation. The turn that was running stays on screen, marked stopped; a question
     * the author has not answered yet is taken back, so no change lands after the stop.
     */
    public stop(): void {
        if (!this.controller) {
            return;
        }
        this.controller.abort();
        void this.host.tools.cancel().catch(() => undefined);
    }

    /**
     * Start a new conversation. What is on screen is saved first, so a blank panel is reached by
     * pressing this and never by losing the conversation that was there.
     */
    public async startNew(): Promise<void> {
        if (this.snapshot.running) {
            return;
        }
        await this.flush();
        this.messages.length = 0;
        this.entryCounter = 0;
        this.activeId = null;
        this.patch({ entries: [], activeId: null, error: null });
        await this.saveIndex();
    }

    /** Open one of the conversations this project keeps. */
    public async open(id: string): Promise<void> {
        if (this.snapshot.running || id === this.activeId) {
            return;
        }
        await this.flush();
        try {
            const answer = await this.storage.read({ namespace: SESSIONS_NAMESPACE, key: sessionKey(id) });
            if (!answer.success) {
                throw new Error(answer.error ?? "Studio refused the request");
            }
            const stored = answer.data.found ? restoreConversation(answer.data.value) : null;
            if (answer.data.found && !stored) {
                this.patch({ error: new SidechatError("unreadable", id) });
                return;
            }
            this.messages.length = 0;
            this.entryCounter = 0;
            if (stored) {
                this.messages.push(...stored.messages);
                this.entryCounter = stored.entryCounter;
            }
            this.activeId = stored ? id : null;
            this.patch({ entries: stored ? stored.entries : [], activeId: this.activeId, error: null });
            await this.saveIndex();
        } catch (error) {
            this.patch({ error: new SidechatError("storage", error instanceof Error ? error.message : String(error)) });
        }
    }

    /** Forget one conversation, whichever is open. The provider settings stay. */
    public async remove(id: string): Promise<void> {
        if (this.snapshot.running) {
            return;
        }
        this.sessions = this.sessions.filter(summary => summary.id !== id);
        if (this.activeId === id) {
            this.messages.length = 0;
            this.entryCounter = 0;
            this.activeId = null;
            this.patch({ entries: [], sessions: [...this.sessions], activeId: null, error: null });
        } else {
            this.patch({ sessions: [...this.sessions] });
        }
        await this.removeDocument(id);
        await this.saveIndex();
    }

    /** The panel is going away. */
    public dispose(): void {
        this.disposed = true;
        this.controller?.abort();
        void this.host.tools.cancel().catch(() => undefined);
        this.listeners.clear();
    }

    private get host() {
        return this.app.privileged.agent;
    }

    private get storage() {
        return this.app.privileged.storage;
    }

    /** Write the conversation where it is kept. A failure is shown, never thrown. */
    private async save(): Promise<void> {
        if (this.disposed) {
            return;
        }
        const id = this.activeId;
        if (!id || this.snapshot.entries.length === 0) {
            await this.saveIndex();
            return;
        }
        try {
            const stored = (messages: readonly SidechatMessage[]) =>
                storeConversation(this.snapshot.entries, messagesForRequest(messages), this.entryCounter);
            const fits = (messages: readonly SidechatMessage[]) =>
                new TextEncoder().encode(JSON.stringify(stored(messages))).length <= STORED_BYTES_MAX;
            const answer = await this.storage.write(
                { namespace: SESSIONS_NAMESPACE, key: sessionKey(id) },
                stored(fits(this.messages) ? this.messages : condenseToFit(this.messages, fits)),
            );
            if (!answer.success) {
                throw new Error(answer.error ?? "Studio refused the request");
            }
            const title = titleOf(this.snapshot.entries);
            const now = Date.now();
            const existing = this.sessions.find(summary => summary.id === id);
            this.sessions = [
                { id, title, createdAt: existing?.createdAt ?? now, updatedAt: now },
                ...this.sessions.filter(summary => summary.id !== id),
            ];
            this.trimSessions();
            this.patch({ sessions: [...this.sessions] });
            await this.saveIndex();
        } catch (error) {
            this.patch({ error: new SidechatError("storage", error instanceof Error ? error.message : String(error)) });
        }
    }

    /** Write the list of conversations, including which one was open. */
    private async saveIndex(): Promise<void> {
        if (this.disposed) {
            return;
        }
        try {
            if (!this.indexRead) {
                const index = await this.readIndex();
                const known = new Set(this.sessions.map(summary => summary.id));
                this.sessions = [...this.sessions, ...(index?.sessions ?? []).filter(summary => !known.has(summary.id))];
                this.patch({ sessions: [...this.sessions] });
            }
            const answer = await this.storage.write(
                { namespace: SESSIONS_NAMESPACE, key: SESSION_INDEX_KEY },
                storeSessionIndex(this.activeId, this.sessions),
            );
            if (!answer.success) {
                throw new Error(answer.error ?? "Studio refused the request");
            }
        } catch (error) {
            this.patch({ error: new SidechatError("storage", error instanceof Error ? error.message : String(error)) });
        }
    }

    /** Save what is on screen before the panel moves to another conversation. */
    private async flush(): Promise<void> {
        if (this.activeId && this.snapshot.entries.length > 0) {
            await this.save();
        }
    }

    /** Give the conversation on screen an id, so the next save has somewhere to put it. */
    private ensureSession(): void {
        if (this.activeId) {
            return;
        }
        const id = createSessionId(Date.now());
        const now = Date.now();
        this.activeId = id;
        this.sessions = [{ id, title: "", createdAt: now, updatedAt: now }, ...this.sessions];
    }

    /** Keep the list inside the store's limits: the oldest conversation goes first. */
    private trimSessions(): void {
        const dropped = this.sessions.slice(MAX_SESSIONS);
        if (dropped.length === 0) {
            return;
        }
        this.sessions = this.sessions.slice(0, MAX_SESSIONS);
        for (const summary of dropped) {
            void this.removeDocument(summary.id);
        }
    }

    private async removeDocument(id: string): Promise<void> {
        try {
            await this.storage.remove({ namespace: SESSIONS_NAMESPACE, key: sessionKey(id) });
        } catch {
            // The list no longer names it; a file left behind is the store's to reclaim.
        }
    }

    /**
     * Read the list this project keeps, and open the conversation that was open last.
     *
     * A store written before conversations were listed has one document under `conversation`, so
     * that one is adopted into the list rather than left invisible: the author had it on screen,
     * and an upgrade must not read as losing it.
     */
    private async restore(): Promise<void> {
        try {
            const index = await this.readIndex();
            if (index) {
                this.sessions = index.sessions;
                this.activeId = null;
                this.patch({ sessions: [...this.sessions], activeId: null });
                if (index.activeId) {
                    await this.openStored(index.activeId);
                }
                return;
            }
            await this.adoptLegacyConversation();
        } catch (error) {
            // The conversation stays empty; sending a message starts a new one.
            this.patch({ error: new SidechatError("unreadable", error instanceof Error ? error.message : String(error)) });
        }
    }

    private async readIndex(): Promise<SessionIndex | null> {
        const answer = await this.storage.read({ namespace: SESSIONS_NAMESPACE, key: SESSION_INDEX_KEY });
        if (!answer.success) {
            throw new Error(answer.error ?? "Studio refused the request");
        }
        const index = answer.data.found
            ? restoreSessionIndex(answer.data.value) ?? await this.rebuildIndex(answer.data.value)
            : null;
        this.indexRead = true;
        return index;
    }

    /**
     * The list made again from the conversations themselves, when the stored one is not a list. That
     * one is put aside first, as the new one is written in its place.
     */
    private async rebuildIndex(unreadable: unknown): Promise<SessionIndex> {
        const kept = await this.storage.write({ namespace: UNREADABLE_NAMESPACE, key: `index-${Date.now().toString(36)}` }, unreadable);
        const listed = await this.storage.list(SESSIONS_NAMESPACE);
        if (!kept.success || !listed.success) {
            throw new Error((!kept.success ? kept.error : undefined) ?? (!listed.success ? listed.error : undefined) ?? "Studio refused the request");
        }
        const sessions: SidechatSessionSummary[] = [];
        for (const key of listed.data.keys.filter(name => name.startsWith(SESSION_KEY_PREFIX))) {
            const id = key.slice(SESSION_KEY_PREFIX.length);
            const document = await this.storage.read({ namespace: SESSIONS_NAMESPACE, key });
            const stored = document.success && document.data.found ? restoreConversation(document.data.value) : null;
            const at = sessionStartedAt(id);
            sessions.push({ id, title: stored ? titleOf(stored.entries) : "", createdAt: at, updatedAt: at });
        }
        return storeSessionIndex(null, sessions.sort((left, right) => right.updatedAt - left.updatedAt).slice(0, MAX_SESSIONS));
    }

    private async adoptLegacyConversation(): Promise<void> {
        const answer = await this.storage.read({ namespace: CONVERSATION_NAMESPACE, key: CONVERSATION_KEY });
        if (!answer.success || !answer.data.found) {
            return;
        }
        const stored = restoreConversation(answer.data.value);
        if (!stored) {
            return;
        }
        const id = createSessionId(Date.now());
        const now = Date.now();
        this.sessions = [{ id, title: titleOf(stored.entries), createdAt: now, updatedAt: now }];
        this.activeId = id;
        this.messages.length = 0;
        this.messages.push(...stored.messages);
        this.entryCounter = stored.entryCounter;
        this.patch({ sessions: [...this.sessions], activeId: id, entries: stored.entries });
        await this.storage.write(
            { namespace: SESSIONS_NAMESPACE, key: sessionKey(id) },
            storeConversation(stored.entries, stored.messages, stored.entryCounter),
        );
        await this.storage.remove({ namespace: CONVERSATION_NAMESPACE, key: CONVERSATION_KEY });
        await this.saveIndex();
    }

    private async openStored(id: string): Promise<void> {
        const answer = await this.storage.read({ namespace: SESSIONS_NAMESPACE, key: sessionKey(id) });
        if (!answer.success || !answer.data.found) {
            return;
        }
        const stored = restoreConversation(answer.data.value);
        if (!stored) {
            this.patch({ error: new SidechatError("unreadable", id) });
            return;
        }
        this.messages.length = 0;
        this.messages.push(...stored.messages);
        this.entryCounter = stored.entryCounter;
        this.activeId = id;
        this.patch({ entries: stored.entries, activeId: id });
    }

    private async readPreferences(): Promise<SidechatPreferences> {
        try {
            const answer = await this.storage.read({ namespace: PREFERENCES_NAMESPACE, key: PREFERENCES_KEY });
            if (!answer.success) {
                throw new Error(answer.error ?? "Studio refused the request");
            }
            return answer.data.found ? readPreferences(answer.data.value) : DEFAULT_PREFERENCES;
        } catch {
            return DEFAULT_PREFERENCES;
        }
    }

    private networkBridge(): NetworkBridge {
        return {
            request: request => this.host.network.request(request),
            cancel: requestId => this.host.network.cancel(requestId),
            onFrame: handler => this.host.network.onFrame(handler),
        };
    }

    private async refreshCredentials(): Promise<void> {
        const providers = this.snapshot.settings.providers;
        try {
            const listed = await this.host.secrets.list();
            const storedSecrets = listed.success && listed.data
                ? listed.data.secrets.filter(secret => secret.available).map(secret => secret.name)
                : [];
            const available = new Set(storedSecrets);
            const credentials: Record<string, "set" | "unset"> = {};
            for (const provider of providers) {
                credentials[provider.id] = available.has(provider.secretName) ? "set" : "unset";
            }
            this.patch({
                credentials,
                credential: credentials[this.snapshot.settings.activeProviderId] ?? "unset",
                storedSecrets,
            });
        } catch {
            const credentials: Record<string, "set" | "unset"> = {};
            for (const provider of providers) {
                credentials[provider.id] = "unset";
            }
            this.patch({ credentials, credential: "unset", storedSecrets: [] });
        }
    }

    private patch(change: Partial<SidechatSnapshot>): void {
        if (this.disposed) {
            return;
        }
        this.snapshot = { ...this.snapshot, ...change };
        for (const listener of this.listeners) {
            listener();
        }
    }
}

/** The failure as the panel has words for it. */
export function toSidechatError(error: unknown): SidechatError {
    if (error instanceof SidechatError) {
        return error;
    }
    return new SidechatError("host", error instanceof Error ? error.message : String(error));
}
