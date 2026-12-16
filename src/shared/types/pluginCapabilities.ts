import type { AgentCallResult } from "../agent/protocol";
import type { AgentJsonSchema } from "../agent/tools";
import type { PrivilegedActor } from "./privileged";

/**
 * The things a plugin can ask the main process to do for it beyond reading and writing files: make
 * a request to an address the author approved, keep a secret the plugin never sees, call one of
 * Studio's agent tools, and keep data of its own on this machine.
 *
 * Each is a capability string like any other plugin `api` permission: a plugin declares it in its
 * manifest or asks for it at run time through `app.privileged.permissions.request`, and main checks
 * it on every call (`authorizeActorCapabilityRequest`). Nothing here widens what the plugin's own
 * code can reach.
 *
 * ## Why these are main's job and not the plugin's
 *
 * Plugin code runs in the workspace renderer, which is confined to the machine: every remote request
 * it makes is cancelled before it leaves, because a workspace page also runs project code. A plugin
 * has no sealed place to keep a key either - its storage is a plain JSON file inside the project,
 * under version control. And Studio's agent tools have no channel a plugin can call.
 *
 * So each capability is the narrow door main opens, and each keeps its trust in main's hands:
 *
 * - **network** - main makes the request. The plugin names a sealed secret, never a key; main
 *   unseals it and adds the header itself. An address is only used after the author allowed that
 *   origin for that plugin, and the allowance lasts until Studio is closed.
 * - **secrets** - the author types the value into a Studio window. It is sealed with the OS keyring
 *   and never sent to the renderer, so a plugin can ask whether a secret is set and use it, and
 *   cannot read it.
 * - **agentTools** - main carries the call through the same `AgentManager.callTool` an outside
 *   agent's goes through, so it is one undo step, follows the author's pause, and is refused on a
 *   frozen or untrusted project. A tool that changes the project is put to the author in a Studio
 *   window first.
 * - **storage** - main keeps the plugin's own JSON documents outside the project, under the data
 *   directory of this machine. The project's tree is version controlled, so anything a plugin kept
 *   there would be committed with the author's work; a conversation the author had about a project
 *   is not content of that project. The store belongs to the project the window has open, and a
 *   plugin reaches only its own.
 *
 * Comments in English per project convention.
 */

/** The capability strings. Checked per call, against the plugin's own grants. */
export const PluginCapability = {
    /** Make requests to an origin the author allowed, with a sealed secret as a header. */
    NetworkRequest: "network.request",
    /** Have the author enter a secret in a Studio window, and use it without ever reading it. */
    SecretsUse: "secrets.use",
    /** List and call Studio's agent tools. */
    AgentToolsCall: "agentTools.call",
    /** Keep JSON documents of its own in this machine's data directory, outside the project. */
    StorageUse: "storage.use",
} as const;

export type PluginCapability = typeof PluginCapability[keyof typeof PluginCapability];

/** Every {@link PluginCapability}, for what has to list them all. */
export const PLUGIN_CAPABILITIES = Object.values(PluginCapability);

// ── network ────────────────────────────────────────────────────────────────────────────────────

/**
 * One request a plugin asks main to make.
 *
 * `requestId` is the plugin's own, minted before the call: body chunks are pushed to the window as
 * they arrive and can reach the plugin before this request's answer does, so each chunk is matched
 * by this id rather than by arrival order.
 */
export type PluginNetworkRequest = {
    /** Unique per plugin while the request is in flight; at most 100 characters of `[A-Za-z0-9._-]`. */
    requestId: string;
    /** Absolute http(s) URL. Plain http is allowed; the author is warned when it is not on this machine. */
    url: string;
    method: "GET" | "POST";
    headers?: Record<string, string>;
    /** Only with POST. At most 16 MB. */
    body?: string;
    /**
     * A sealed secret to send as a header. Main adds it after removing the authentication headers
     * it knows (`authorization`, `x-api-key`, `api-key`, `x-auth-token`, `x-authorization`, …). A
     * header outside that list is sent as the plugin gave it.
     */
    auth?: {
        /** The secret's name, as `secrets.set` stored it. */
        secret: string;
        /** The header to send it in, e.g. `x-api-key` or `authorization`. */
        header: string;
        /** Put before the value, e.g. `Bearer `. */
        prefix?: string;
    };
    /** How long the whole request may take, in milliseconds. Defaults to ten minutes; at most thirty. */
    timeoutMs?: number;
};

/** What main answers once the server has answered the head of the request. */
export type PluginNetworkResponse = {
    requestId: string;
    status: number;
    /**
     * The response headers, lower-cased. A redirect is answered as it came, never followed.
     *
     * One exception, found by probing Electron: when Studio is set to use the system proxy the
     * request goes through Chromium, which refuses a redirect it may not follow by failing the
     * request instead of answering the 3xx. A redirect is then reported as a failure.
     */
    headers: Record<string, string>;
};

/**
 * One piece of a response body, pushed to the window that asked.
 *
 * `data` is text: main decodes each chunk as UTF-8 in streaming mode, so a character split across
 * two chunks arrives whole in one of them.
 *
 * `pluginId` is main's record of who the piece is for. Studio's own bridge code hands each plugin
 * only the pieces of its own requests, so a plugin sharing the page with another sees none of them.
 */
export type PluginNetworkFrame =
    | { pluginId: string; requestId: string; kind: "chunk"; data: string }
    /** The body ended. Every chunk was sent before this. */
    | { pluginId: string; requestId: string; kind: "end" }
    /** The body failed or was cancelled; nothing further is sent for this request. */
    | { pluginId: string; requestId: string; kind: "error"; message: string };

export type PluginNetworkRequestPayload = {
    actor: PrivilegedActor;
    request: PluginNetworkRequest;
};

export type PluginNetworkCancelPayload = {
    actor: PrivilegedActor;
    requestId: string;
};

// ── secrets ─────────────────────────────────────────────────────────────────────────────────────

export type PluginSecretSetRequest = {
    /** The name the plugin asks for it by: `[A-Za-z0-9._-]`, at most 64 characters. */
    name: string;
    /** What the Studio window calls the value, e.g. `Anthropic API key`. */
    label: string;
};

/**
 * The answer to a request for a secret. `stored` is false when the author closed the window or the
 * machine's keyring would not seal the value - the two are told apart by `cancelled`.
 */
export type PluginSecretSetResult = {
    stored: boolean;
    /** The author closed the window without entering a value. */
    cancelled?: boolean;
};

export type PluginSecretSummary = {
    name: string;
    /** False means "was set, but this machine cannot unseal it" as well as "was never stored". */
    available: boolean;
};

export type PluginSecretListPayload = {
    actor: PrivilegedActor;
};

export type PluginSecretSetPayload = {
    actor: PrivilegedActor;
    request: PluginSecretSetRequest;
};

export type PluginSecretForgetPayload = {
    actor: PrivilegedActor;
    name: string;
};

// ── agent tools ─────────────────────────────────────────────────────────────────────────────────

/** One of Studio's agent tools, as a plugin is told about it. */
export type PluginAgentToolSummary = {
    name: string;
    title: string;
    description: string;
    inputSchema: AgentJsonSchema & { type: "object" };
    /** Changes the project: put to the author before it runs, and one undo step afterwards. */
    write: boolean;
    /** Acts in the running game as a player does. Not a write, but refused while the author paused. */
    drivesGame: boolean;
};

export type PluginAgentToolCall = {
    name: string;
    args?: Record<string, unknown>;
};

/**
 * One write a trusted built-in agent is asked to approve in its own panel.
 *
 * Main mints `approvalId` for one question and accepts exactly one answer for it from the same
 * plugin and window. `detail` is a bounded text preview main made from the arguments; it is plain
 * text to draw, never a value to evaluate or turn into markup.
 */
export type PluginAgentApprovalRequest = {
    approvalId: string;
    pluginId: string;
    tool: string;
    title: string;
    project: string;
    summary: string;
    detail?: string;
};

export type PluginAgentApprovalDecision = "allow" | "deny" | "correct";

/** What a plugin sends back for one approval card. The facade adds its own actor. */
export type PluginAgentApprovalResponse = {
    approvalId: string;
    decision: PluginAgentApprovalDecision;
    /** Only with `correct`: what the author says was wrong and should change. */
    correction?: string;
};

export type PluginAgentApprovalResponsePayload = PluginAgentApprovalResponse & {
    actor: PrivilegedActor;
};

/**
 * What the author has allowed a plugin's tool calls for this session.
 *
 * `fullAccess` is off until the author turns it on in a Studio window. Either way every call is
 * still refused while the author has paused agents, the project is frozen, or the project is not
 * trusted.
 */
export type PluginAgentToolsState = {
    fullAccess: boolean;
};

export type PluginAgentToolCallPayload = {
    actor: PrivilegedActor;
    call: PluginAgentToolCall;
};

export type PluginAgentToolsListPayload = {
    actor: PrivilegedActor;
};

export type PluginAgentToolsStatePayload = {
    actor: PrivilegedActor;
};

/**
 * Stop every call of this plugin that is waiting for the author in this window. Each is answered as
 * a refusal saying nothing was changed, so a conversation the author stopped cannot have a write
 * land in it afterwards because the question was still on screen.
 */
export type PluginAgentToolsCancelPayload = {
    actor: PrivilegedActor;
};

export type PluginAgentToolsFullAccessPayload = {
    actor: PrivilegedActor;
    on: boolean;
};

/** What `agentTools.call` answers: a refusal is a result the caller reads, never a transport failure. */
export type PluginAgentToolCallResult = AgentCallResult;

// ── storage ─────────────────────────────────────────────────────────────────────────────────────

/**
 * One document's address in a plugin's machine-local store.
 *
 * The store is the plugin's own: two plugins may each use a namespace called `settings` and
 * neither sees the other's values. It is also the project's: a document lives under the project the
 * window has open, keyed off the same identity the Dev Mode stores use, so a conversation about one
 * project is not shown in another and moving the project folder keeps it. Nothing here is written
 * into the project tree, which is version controlled and would carry the author's conversations
 * with it.
 *
 * Both parts are `[A-Za-z0-9][A-Za-z0-9._-]*`: a namespace of at most 64 characters, a key of at
 * most 128. A value is any JSON value of at most 4 MB as JSON, and a namespace holds at most 64
 * keys.
 */
export type PluginStorageRef = {
    namespace: string;
    key: string;
};

export type PluginStorageReadPayload = {
    actor: PrivilegedActor;
    ref: PluginStorageRef;
};

export type PluginStorageWritePayload = {
    actor: PrivilegedActor;
    ref: PluginStorageRef;
    /** Any JSON value. `undefined` is not one, and a value over 4 MB is refused. */
    value: unknown;
};

export type PluginStorageRemovePayload = {
    actor: PrivilegedActor;
    ref: PluginStorageRef;
};

/** Every key of one namespace of this plugin's store for this project. */
export type PluginStorageListPayload = {
    actor: PrivilegedActor;
    namespace: string;
};

/**
 * What `storage.read` answers. `found: false` is a key nothing is stored under, and is told apart
 * from a stored `null`; a store that cannot be read is a failure instead, never an empty answer.
 */
export type PluginStorageReadResult =
    | { found: false }
    | { found: true; value: unknown };

/** What `storage.write` answers: the size the document took as JSON. */
export type PluginStorageWriteResult = {
    bytes: number;
};

export type PluginStorageListResult = {
    keys: string[];
};

export type PluginStorageRemoveResult = {
    removed: boolean;
};

