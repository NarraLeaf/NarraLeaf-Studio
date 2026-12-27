/**
 * What an agent connected to Studio's MCP endpoint and the workspace that carries out its calls say
 * to each other.
 *
 * Two hops, one vocabulary. An MCP client talks JSON-RPC to the main process (`AgentMcpServer`);
 * main answers the calls it owns itself - opening and creating projects, building, the session's
 * state - and hands every other call to the workspace window whose project the call names, over one
 * IPC request (`workspaceAgentCall`). The renderer's `AgentBridgeService` answers it through the same
 * services the editor commits through, so an agent's edit is an edit like any other: on the canvas
 * at once, one step of undo, saved by the same auto-save.
 *
 * Everything that crosses either hop is in this file, so that the two halves cannot disagree about
 * the shape of an answer. The tool table itself is `./tools.ts`.
 *
 * Comments in English per project convention.
 */

/** One piece of an answer, in MCP's own content shapes. */
export type AgentContent =
    | { type: "text"; text: string }
    /** A PNG or JPEG, base64 without the `data:` prefix. */
    | { type: "image"; mimeType: "image/png" | "image/jpeg"; data: string };

/**
 * Why a call was not carried out.
 *
 * Each code is something the agent can act on, and the message says how. A refusal is an answer,
 * not a crash: it reaches the client as a tool result with `isError: true`, so the model reads it and
 * corrects course instead of the client reporting a transport failure.
 */
export type AgentErrorCode =
    /** The arguments do not fit the tool's schema. */
    | "invalid_args"
    /** No tool by that name. */
    | "unknown_tool"
    /** No workspace window has the project open, or more than one does and none was named. */
    | "no_workspace"
    /** The author has not switched on write access for agents. */
    | "writes_disabled"
    /** The author paused the agent from the status bar. */
    | "paused"
    /** The project is frozen for writing (a version-control operation, a recovery, a reload). */
    | "frozen"
    /** The project is a Team project in which the author's role is read-only. (Named for the live sessions it outlived.) */
    | "live_session"
    /** The page or scene changed since the agent read it - read it again and redo the edit. */
    | "stale_revision"
    /** The source did not compile, or the check found something at error severity. Nothing was written. */
    | "check_failed"
    /** A surface, scene, element, asset or character the call names does not exist. */
    | "not_found"
    /**
     * A file path outside the directories the author allowed agents to read, or a folder agents are
     * never handed at all - to read from or to write into (Studio's own folders, the home folder
     * itself, a file-system root).
     */
    | "path_not_allowed"
    /**
     * The project is not trusted: an agent may read it but not change it (every write, imports
     * included), is given no folders outside it, and may not run its code (play-test, build).
     */
    | "untrusted"
    /** The call is valid but the operation is not possible in this state. */
    | "unavailable"
    /**
     * The author did not allow this call to run: they declined it, or the question went unanswered
     * because the conversation was stopped, the window closed or the wait ran out. Nothing was
     * changed. Separate from `unavailable` so a refused write reads as not run rather than as a
     * failure - it is an answer, not a fault.
     */
    | "declined"
    /** Something broke that is not the agent's fault. */
    | "internal";

/**
 * Every {@link AgentErrorCode}, for what has to list them all - the troubleshooting chapter of the
 * guide is held to this. A record rather than an array, so a code added to the type does not compile
 * until it is added here.
 */
const AGENT_ERROR_CODE_SET: Record<AgentErrorCode, true> = {
    invalid_args: true,
    unknown_tool: true,
    no_workspace: true,
    writes_disabled: true,
    paused: true,
    frozen: true,
    live_session: true,
    stale_revision: true,
    check_failed: true,
    not_found: true,
    path_not_allowed: true,
    untrusted: true,
    unavailable: true,
    declined: true,
    internal: true,
};

export const AGENT_ERROR_CODES = Object.keys(AGENT_ERROR_CODE_SET) as AgentErrorCode[];

export type AgentError = {
    code: AgentErrorCode;
    message: string;
    /** What to do next, when there is something better to say than the message. */
    hint?: string;
};

export type AgentCallResult =
    | {
          ok: true;
          content: AgentContent[];
          /**
           * Facts from the answer as data, for Studio itself (main reads the pause and follow state
           * from it, and the tests read it). Not sent to MCP clients: see `toToolResult`.
           */
          structured?: Record<string, unknown>;
      }
    | { ok: false; error: AgentError };

/** Main → workspace renderer: carry out one call. */
export type AgentCallRequest = {
    /** Unique per call; the renderer echoes it in its console channel. */
    callId: string;
    tool: string;
    args: Record<string, unknown>;
    /** The name the MCP client gave in `initialize` (`clientInfo.name`), for the status bar. */
    clientName: string | null;
    /** The author's switches as they are at the moment of the call. */
    policy: AgentSessionPolicy;
    /**
     * When main stops waiting for the answer, in milliseconds since the epoch (`Date.now()`; both
     * processes read the same clock). The workspace runs calls one at a time, so a call can wait in
     * its queue behind a long one; once this has passed main has already told the agent the call
     * timed out, and the agent may be sending it again. A call not started by then is therefore
     * never started - see {@link agentCallExpired}.
     */
    deadline: number;
};

/** Whether a call's deadline has passed: main has given up on it, so it must not start now. */
export function agentCallExpired(request: Pick<AgentCallRequest, "deadline">, now: number): boolean {
    return typeof request.deadline === "number" && now >= request.deadline;
}

/**
 * Calls main makes to a workspace that are not tools an agent can name. They travel on the same
 * IPC request so there is one channel to keep in step; the leading `__` keeps them out of any name
 * the tool table could ever use.
 */
export const AGENT_INTERNAL_TOOL_STATE = "__state";

/**
 * What every internal call's name starts with - and what no tool an agent can name may start with,
 * Studio's or a plugin's. A workspace tells an internal call from a tool by this alone, so a plugin
 * tool advertised under such a name would be carried out by the internal handler of that name (a
 * build, a test) instead of the plugin's, past every check main makes on the real tool.
 */
export const AGENT_INTERNAL_TOOL_PREFIX = "__";

export function isAgentInternalToolName(name: string): boolean {
    return name.startsWith(AGENT_INTERNAL_TOOL_PREFIX);
}

/**
 * Run one registered project test in a workspace that already has the project open.
 *
 * `test` is a main tool because a project nobody has open is tested headlessly, through the same
 * background workspace `--test` opens. One project is one window, though, so a project the author
 * has open cannot be given a second, hidden one: main hands the test to the window that has it,
 * which runs it through its own `TestRunService` exactly as the Run > Test picker would.
 *
 * Args: `{ id: string; parameters?: Record<string, string> }`. Answer: an ordinary
 * {@link AgentCallResult}; `structured` should carry `{ testId, status, ... }` where `status` is the
 * test's terminal status (`passed` / `failed` / `skipped` / `errored`).
 */
export const AGENT_INTERNAL_TOOL_TEST = "__test";

/**
 * Build the project in a workspace that already has it open, through its own `BuildService` - the
 * pipeline the Build menu runs, checks and all. Main has already refused an untrusted project.
 *
 * Args: `{ target: "current" | "windows" | "macos" | "linux" | "web" | "player"; output?: string }`. Answer: an
 * ordinary {@link AgentCallResult}; `structured` should carry `{ outputDir, artifacts }` on success.
 */
export const AGENT_INTERNAL_TOOL_BUILD = "__build";

/**
 * The author's switches, as the workspace needs to know them. Main owns the settings; the renderer
 * gets a copy with every call so that a switch flipped in the settings window takes effect on the
 * next call without a second channel.
 */
export type AgentSessionPolicy = {
    /** Write tools are allowed. Off by default. */
    writesEnabled: boolean;
    /** Directories `assets_import` may read from (absolute, normalised). The project directory is always allowed. */
    allowedImportRoots: string[];
    /**
     * The author turned on full access: `writesEnabled` is already true because of it, and a path
     * outside the allowed roots is readable once main grants its folder - which it does without
     * asking, except for Studio's own folders, the home folder and a file-system root. Optional so a
     * policy built before the switch existed reads as off.
     */
    fullAccess?: boolean;
    /**
     * Plugins whose agent tools the author switched off in Settings > Agent access. Main already
     * refuses their calls; the workspace refuses them again, so the list holds on both hops.
     */
    blockedPluginIds?: string[];
    /**
     * Whether the project of the window this call went to is trusted. Set by main on every call it
     * sends a workspace; an untrusted project may be read but not changed, and is given no folders
     * outside it. Main refuses those calls before they are sent; the workspace refuses them again
     * when this is `false`, so the rule holds on both hops. Absent in a policy built before it
     * existed, which the workspace reads as nothing to add.
     */
    projectTrusted?: boolean;
};

/**
 * Workspace → main: an agent call in flight in this window needs to read files outside the project
 * and the allowed folders. Main asks the author in Studio's agent access window (or, under full access, grants
 * at once) and answers which folders the window may now read.
 *
 * Only `callId` and the paths cross: the window, the client's name and how long the call may still
 * take are read from main's own record of the call it sent, so a plugin in the workspace cannot
 * put words in the author's dialog or ask outside a real agent call.
 */
export type AgentFolderAccessRequest = {
    /** The `callId` of the {@link AgentCallRequest} being carried out. */
    callId: string;
    /** Absolute paths of the files (or folders) the call wants to read. */
    paths: string[];
};

/** Why a folder was not even put to the author. */
export type AgentFolderRefusalReason =
    /** A file-system root, or a folder holding the home folder (`/`, `C:\`, `/Users`). */
    | "root"
    /** The home folder itself. */
    | "home"
    /** Studio's own folders, or a folder holding one: its settings (with the agent token) and the app. */
    | "studio"
    /** More folders than one dialog asks about; ask again for these. */
    | "tooMany"
    /** The project the call is for is not trusted, and an untrusted project is given no folders. */
    | "untrusted"
    /** Not an absolute path. */
    | "relative";

export type AgentFolderAccessAnswer = {
    /** Folders the window may read now - newly allowed, or allowed already. */
    granted: string[];
    /** Folders the author declined. */
    denied: string[];
    /** Folders the author has not answered yet; the dialog is still open. Call again once they do. */
    pending: string[];
    /** Folders that were never asked about, and why. */
    refused: { folder: string; reason: AgentFolderRefusalReason }[];
};

/** The workspace's own state, reported to main for `agent_status` and the status bar. */
export type AgentWorkspaceState = {
    paused: boolean;
    follow: boolean;
    /**
     * Set when the project is a Team project kept in step with its server: every edit is sent to the
     * server and lands only when the server applies it. Absent for a personal project.
     */
    team?: {
        state: "starting" | "syncing" | "online" | "offline";
        /** False for a read-only role: every write is refused. */
        mayEdit: boolean;
    };
};

export function agentText(text: string, structured?: Record<string, unknown>): AgentCallResult {
    return { ok: true, content: [{ type: "text", text }], structured };
}

export function agentRefusal(code: AgentErrorCode, message: string, hint?: string): AgentCallResult {
    return { ok: false, error: { code, message, hint } };
}

/**
 * A refusal as the model is told about it: one piece of text naming the code, the sentence and
 * the hint.
 *
 * Shared so that every way a call can reach an agent says the same thing in the same words. A
 * client that finds `structuredContent` may show the model that alone, so nothing here is data
 * about the answer: the text carries all of it.
 */
export function agentRefusalText(error: AgentError): string {
    return `${error.code}: ${error.message}${error.hint ? `\nHint: ${error.hint}` : ""}`;
}

/** The one content piece a refusal is answered with. */
export function agentRefusalContent(result: Extract<AgentCallResult, { ok: false }>): AgentContent[] {
    return [{ type: "text", text: agentRefusalText(result.error) }];
}

/** MCP protocol revision this server speaks. Older clients that ask for 2025-03-26 are answered in it too. */
export const AGENT_MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

export const AGENT_MCP_SERVER_NAME = "narraleaf-studio";

/** Where the endpoint is served on 127.0.0.1. */
export const AGENT_MCP_PATH = "/mcp";

/**
 * The port a profile's endpoint is on until the author sets another in Settings. Below Windows'
 * dynamic range (49152-65535), where Hyper-V, WSL and Docker reserve blocks of ports and a bind
 * fails with `EACCES`.
 */
export const AGENT_MCP_DEFAULT_PORT = 47219;

/**
 * The ports Studio 1.5 to 1.6.1 moved an endpoint to on its own when the default was taken. Nothing
 * moves there any more - a port that cannot be bound is an error now - but a profile moved then
 * still names one, so a packaged game keeps refusing them (`STUDIO_DEFAULT_LOOPBACK_PORTS`).
 */
export const AGENT_MCP_FORMER_FALLBACK_PORTS: readonly number[] = Array.from({ length: 9 }, (_, index) => AGENT_MCP_DEFAULT_PORT + index + 1);

/** The default before {@link AGENT_MCP_DEFAULT_PORT}. A profile that still names it is moved once; see `normalizeAgentSettings`. */
export const AGENT_MCP_LEGACY_DEFAULT_PORT = 54080;
