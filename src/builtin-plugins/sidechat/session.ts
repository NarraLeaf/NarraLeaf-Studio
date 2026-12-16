/**
 * What one open panel of Sidechat holds: the model provider the author connected, and the
 * conversation so far.
 *
 * Kept apart from the panel component so the whole of it can be driven without React: the panel
 * subscribes and draws the snapshot, and tests hand it an `app` of their own.
 *
 * ## What is stored where
 *
 * - **Address, protocol and model** are project content: they are written with
 *   `app.services.storage`, so they travel with the project and are versioned with it.
 * - **The credential** is the host's. This class names it, asks the host to have the author type it
 *   in a Studio window, and learns whether one is stored. It never sees the value.
 * - **The conversation** is kept through `app.privileged.storage`: on this machine and outside the
 *   project, keyed to the project the window has open. It is written when an exchange ends and read
 *   back when the panel opens, so closing Studio does not end it.
 *
 * Comments in English per project convention.
 */

import type { AgentCallResult, PluginAgentToolSummary, PluginApp } from "narraleaf-studio/plugin";
import { messagesForRequest, runExchange, type SidechatTurnView, type ToolsBridge } from "./conversation";
import {
    CONVERSATION_KEY,
    CONVERSATION_NAMESPACE,
    MAX_SESSIONS,
    SESSIONS_NAMESPACE,
    SESSION_INDEX_KEY,
    createSessionId,
    restoreConversation,
    restoreSessionIndex,
    sessionKey,
    storeConversation,
    storeSessionIndex,
    titleOf,
    type SessionIndex,
    type SidechatSessionSummary,
} from "./history";
import {
    SidechatError,
    createProvider,
    createRelay,
    normalizeBaseUrl,
    type NetworkBridge,
    type SidechatMessage,
    type SidechatProtocol,
} from "./providers";

export type SidechatSettings = {
    protocol: SidechatProtocol;
    /** As the author typed it. Normalized when a conversation starts. */
    baseUrl: string;
    model: string;
};

export const DEFAULT_SETTINGS: SidechatSettings = { protocol: "anthropic", baseUrl: "", model: "" };

/** The namespace the settings are stored under; the file is `plugin__<id>__settings.json`. */
const STORAGE_NAMESPACE = "settings";

/** How the panel shows what the model thinks, kept with the conversations on this machine. */
export type SidechatPreferences = {
    /** Draw the thinking a model returns. */
    showThinking: boolean;
    /** Start each thinking block folded; clicking its title opens it. */
    collapseThinking: boolean;
};

export const DEFAULT_PREFERENCES: SidechatPreferences = { showThinking: true, collapseThinking: false };

const PREFERENCES_NAMESPACE = "preferences";
const PREFERENCES_KEY = "display";

/** One thing on screen in the conversation: what the author sent, or one turn of the agent's. */
export type SidechatEntry =
    | { kind: "user"; id: string; text: string }
    | { kind: "agent"; view: SidechatTurnView };

/** What the panel draws. A new object is made only when something changed. */
export type SidechatSnapshot = {
    /** The stored settings have been read. */
    ready: boolean;
    settings: SidechatSettings;
    /** An address and a model are set, so a conversation can start. */
    configured: boolean;
    /** Whether a credential is stored on this machine for the current address. */
    credential: "set" | "unset";
    fullAccess: boolean;
    running: boolean;
    /** When the exchange that is running was sent, or null while the panel is idle. */
    runStartedAt: number | null;
    /** Whether the model's thinking is drawn, and whether its block starts folded. */
    showThinking: boolean;
    collapseThinking: boolean;
    entries: readonly SidechatEntry[];
    /** The conversations this project keeps, most recently used first. */
    sessions: readonly SidechatSessionSummary[];
    /** The conversation on screen; null while the author is on a blank one. */
    activeId: string | null;
    /** A failure that happened before a turn started, one that ended it, or one that kept the conversation from being saved. */
    error: SidechatError | null;
};

/**
 * The name a credential for an address is kept under.
 *
 * One credential per address, so two projects that use different providers keep both keys, and two
 * that use the same provider share one. Null for an address that is not one yet.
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

function readSettings(value: unknown): SidechatSettings {
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        protocol: record.protocol === "openai" ? "openai" : "anthropic",
        baseUrl: typeof record.baseUrl === "string" ? record.baseUrl : "",
        model: typeof record.model === "string" ? record.model : "",
    };
}

function readPreferences(value: unknown): SidechatPreferences {
    const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
        showThinking: record.showThinking !== false,
        collapseThinking: record.collapseThinking === true,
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
        fullAccess: false,
        running: false,
        runStartedAt: null,
        showThinking: DEFAULT_PREFERENCES.showThinking,
        collapseThinking: DEFAULT_PREFERENCES.collapseThinking,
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

    constructor(private readonly app: PluginApp) {}

    public readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    public readonly getSnapshot = (): SidechatSnapshot => this.snapshot;

    /** Read what is stored, and what the host knows about this plugin's access. */
    public async load(): Promise<void> {
        try {
            const settings = readSettings(await this.app.services.storage.readJson(STORAGE_NAMESPACE));
            const access = await this.host.tools.state();
            const preferences = await this.readPreferences();
            this.patch({
                ready: true,
                settings,
                configured: settings.baseUrl.trim() !== "" && settings.model.trim() !== "",
                fullAccess: access.success && access.data?.fullAccess === true,
                ...preferences,
            });
            await this.refreshCredential();
            await this.restore();
        } catch (error) {
            this.patch({ ready: true, error: toSidechatError(error) });
        }
    }

    /** Store the display preferences. They stay on this machine, like the conversations. */
    public async savePreferences(next: Partial<SidechatPreferences>): Promise<boolean> {
        const preferences: SidechatPreferences = {
            showThinking: next.showThinking ?? this.snapshot.showThinking,
            collapseThinking: next.collapseThinking ?? this.snapshot.collapseThinking,
        };
        this.patch(preferences);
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
    }

    /** Store the provider settings. The credential is not part of this; see {@link enterCredential}. */
    public async saveSettings(next: SidechatSettings): Promise<boolean> {
        if (this.app.services.workspace.frozen) {
            this.patch({ error: new SidechatError("host", "The project is read-only right now, so the model provider was not saved.") });
            return false;
        }
        const settings: SidechatSettings = {
            protocol: next.protocol === "openai" ? "openai" : "anthropic",
            baseUrl: next.baseUrl.trim(),
            model: next.model.trim(),
        };
        try {
            await this.app.services.storage.writeJson(STORAGE_NAMESPACE, settings);
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
        this.patch({ settings, configured: settings.baseUrl !== "" && settings.model !== "", error: null });
        await this.refreshCredential();
        return true;
    }

    /**
     * Have the author type a credential for the current address in a Studio window. Answers
     * whether one is stored now; the value never comes back here.
     */
    public async enterCredential(label: string): Promise<boolean> {
        const name = this.credentialName();
        if (!name) {
            this.patch({ error: new SidechatError("not_found", "The address is not a web address.") });
            return false;
        }
        try {
            const answer = await this.host.secrets.set({ name, label });
            await this.refreshCredential();
            return answer.success && answer.data?.stored === true;
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
    }

    /** Forget the credential for the current address. */
    public async removeCredential(): Promise<boolean> {
        const name = this.credentialName();
        if (!name) {
            return false;
        }
        try {
            const answer = await this.host.secrets.forget(name);
            await this.refreshCredential();
            return answer.success && answer.data?.forgotten === true;
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return false;
        }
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
    public async send(text: string): Promise<void> {
        const message = text.trim();
        if (message === "" || this.snapshot.running) {
            return;
        }
        const { settings } = this.snapshot;
        let baseUrl: string;
        try {
            baseUrl = normalizeBaseUrl(settings.protocol, settings.baseUrl);
        } catch (error) {
            this.patch({ error: toSidechatError(error) });
            return;
        }
        const controller = new AbortController();
        this.controller = controller;
        this.ensureSession();
        this.entryCounter += 1;
        const startedAt = Date.now();
        const userEntry: SidechatEntry = { kind: "user", id: `user-${this.entryCounter}`, text: message };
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
            const network: NetworkBridge = {
                request: request => this.host.network.request(request),
                cancel: requestId => this.host.network.cancel(requestId),
                onFrame: handler => this.host.network.onFrame(handler),
            };
            const name = this.credentialName();
            const auth = name && this.snapshot.credential === "set" ? { secret: name, header: "x-api-key" } : null;
            const relay = createRelay(network, auth);
            const provider = createProvider(settings.protocol, baseUrl, settings.model, relay);
            const tools: ToolsBridge = {
                list: async () => listed,
                call: (call: { name: string; args?: Record<string, unknown> }) => this.host.tools.call(call) as Promise<HostAnswer<AgentCallResult>>,
                cancel: () => this.host.tools.cancel(),
            };
            await runExchange({
                protocol: settings.protocol,
                provider,
                tools,
                messages: this.messages,
                text: message,
                id: `turn-${this.entryCounter}`,
                signal: controller.signal,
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
            const answer = await this.storage.write(
                { namespace: SESSIONS_NAMESPACE, key: sessionKey(id) },
                storeConversation(this.snapshot.entries, messagesForRequest(this.messages), this.entryCounter),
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
        } catch {
            // The conversation stays empty; sending a message starts a new one.
        }
    }

    private async readIndex() {
        const answer = await this.storage.read({ namespace: SESSIONS_NAMESPACE, key: SESSION_INDEX_KEY });
        if (!answer.success) {
            throw new Error(answer.error ?? "Studio refused the request");
        }
        return answer.data.found ? restoreSessionIndex(answer.data.value) : null;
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
            return;
        }
        this.messages.length = 0;
        this.messages.push(...stored.messages);
        this.entryCounter = stored.entryCounter;
        this.activeId = id;
        this.patch({ entries: stored.entries, activeId: id });
    }

    private credentialName(): string | null {
        return secretNameFor(this.snapshot.settings.baseUrl);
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

    private async refreshCredential(): Promise<void> {
        const name = this.credentialName();
        if (!name) {
            this.patch({ credential: "unset" });
            return;
        }
        try {
            const listed = await this.host.secrets.list();
            const stored = listed.success && listed.data?.secrets.some(secret => secret.name === name && secret.available) === true;
            this.patch({ credential: stored ? "set" : "unset" });
        } catch {
            this.patch({ credential: "unset" });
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
