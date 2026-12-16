import { IPCMessageType } from "@shared/types/ipc";
import { IPCEventType, IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { PluginCapability } from "@shared/types/pluginCapabilities";
import type { PrivilegedActor } from "@shared/types/privileged";
import { authorizeActorCapabilityRequest } from "../actorAuthorization";
import { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";
import type { PluginAgentActor, PluginAgentManager } from "../../pluginAgent/pluginAgentManager";

/**
 * The IPC surface of the three things a plugin may ask main to do for an agent it runs itself.
 *
 * ## Who may call
 *
 * A plugin, and only a plugin: every payload carries the actor the privileged facade resolved, and
 * a payload without a plugin actor is refused here before anything else looks at it. Studio's own
 * renderer code has no use for these channels and goes through its own.
 *
 * Three checks stand in front of every call, in this order:
 *
 * 1. the actor is a plugin;
 * 2. that plugin holds the capability this channel is (`authorizeActorCapabilityRequest`, which
 *    reads the grants the author approved - a capability the plugin never declared, or was
 *    refused, gets nothing);
 * 3. the plugin is enabled. Its facade token is revoked when it unloads, so this is the second
 *    lock on a door that is already shut, kept because the cost is one lookup in memory.
 *
 * ## What is answered
 *
 * A request that was made answers with what the server said, including an error status: that is a
 * result the plugin's agent reads. An IPC failure is reserved for a request that was never sent -
 * a refused capability, an address the author has not allowed, a machine that cannot unseal the
 * secret - so the two are never confused on the way to a model.
 *
 * A tool call answers a refusal as a result too, in the shape every agent tool answers one.
 *
 * Comments in English per project convention.
 */

/** The plugin behind a payload, once it is known to be one that may use this channel. */
export async function pluginActor(window: AppWindow, actor: PrivilegedActor | undefined, capability: string): Promise<PluginAgentActor> {
    if (!actor || actor.kind !== "plugin" || typeof actor.pluginId !== "string" || actor.pluginId.length === 0) {
        throw new Error("This channel answers a plugin's own agent, and nothing else.");
    }
    const authorization = authorizeActorCapabilityRequest(window, actor, capability);
    if (!authorization.allowed) {
        throw new Error(authorization.reason ?? `Plugin capability permission denied: ${capability}`);
    }
    const record = (await window.getApp().pluginManager.listPlugins()).find(entry => entry.pluginId === actor.pluginId);
    if (!record || record.status !== "enabled") {
        throw new Error(`The plugin ${actor.pluginId} is not enabled.`);
    }
    return { kind: "plugin", pluginId: actor.pluginId, ...(actor.version ? { version: actor.version } : {}) };
}

function managerOf(window: AppWindow): PluginAgentManager {
    return window.getApp().getPluginAgentManager();
}

// ── Network ───────────────────────────────────────────────────────────────────────────────────

export class PluginAgentNetworkRequestHandler extends IPCHandler<IPCEventType.pluginAgentNetworkRequest> {
    readonly name = IPCEventType.pluginAgentNetworkRequest;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentNetworkRequest]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentNetworkRequest]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.NetworkRequest);
            return managerOf(window).networkRequest(window, actor, data.request);
        });
    }
}

export class PluginAgentNetworkCancelHandler extends IPCHandler<IPCEventType.pluginAgentNetworkCancel> {
    readonly name = IPCEventType.pluginAgentNetworkCancel;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentNetworkCancel]["data"],
    ): Promise<RequestStatus<void>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.NetworkRequest);
            managerOf(window).networkCancel(window, actor, typeof data?.requestId === "string" ? data.requestId : "");
            return undefined;
        });
    }
}

// ── Secrets ───────────────────────────────────────────────────────────────────────────────────

export class PluginAgentSecretListHandler extends IPCHandler<IPCEventType.pluginAgentSecretList> {
    readonly name = IPCEventType.pluginAgentSecretList;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentSecretList]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentSecretList]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.SecretsUse);
            return managerOf(window).secretList(actor);
        });
    }
}

/**
 * Asks the author for a credential. The value is typed in Studio's own window and goes straight
 * into the vault; the answer says whether it was stored and nothing more.
 */
export class PluginAgentSecretSetHandler extends IPCHandler<IPCEventType.pluginAgentSecretSet> {
    readonly name = IPCEventType.pluginAgentSecretSet;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentSecretSet]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentSecretSet]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.SecretsUse);
            return managerOf(window).secretSet(window, actor, data.request);
        });
    }
}

export class PluginAgentSecretForgetHandler extends IPCHandler<IPCEventType.pluginAgentSecretForget> {
    readonly name = IPCEventType.pluginAgentSecretForget;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentSecretForget]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentSecretForget]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.SecretsUse);
            return managerOf(window).secretForget(actor, typeof data?.name === "string" ? data.name : "");
        });
    }
}

// ── Tools ─────────────────────────────────────────────────────────────────────────────────────

export class PluginAgentToolsListHandler extends IPCHandler<IPCEventType.pluginAgentToolsList> {
    readonly name = IPCEventType.pluginAgentToolsList;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsList]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentToolsList]["response"]>> {
        return this.tryUse(async () => {
            await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            return managerOf(window).toolsList();
        });
    }
}

/**
 * One tool call. A tool that changes the project is put to the author in Studio's own agent access
 * window first, so this may wait for a person; the plugin can take the question back with
 * {@link PluginAgentToolsCancelHandler}.
 */
export class PluginAgentToolsCallHandler extends IPCHandler<IPCEventType.pluginAgentToolsCall> {
    readonly name = IPCEventType.pluginAgentToolsCall;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsCall]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentToolsCall]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            return managerOf(window).callTool(window, actor, data.call);
        });
    }
}

/** One answer to an approval card main put in the built-in Sidechat panel. */
export class PluginAgentToolsApprovalResponseHandler extends IPCHandler<IPCEventType.pluginAgentToolsApprovalResponse> {
    readonly name = IPCEventType.pluginAgentToolsApprovalResponse;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsApprovalResponse]["data"],
    ): Promise<RequestStatus<void>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            const decision = data?.decision;
            if (decision !== "allow" && decision !== "deny" && decision !== "correct") {
                throw new Error("Unknown approval decision.");
            }
            managerOf(window).respondApproval(window, actor, {
                approvalId: typeof data?.approvalId === "string" ? data.approvalId : "",
                decision,
                ...(typeof data?.correction === "string" ? { correction: data.correction } : {}),
            });
        });
    }
}

export class PluginAgentToolsStateHandler extends IPCHandler<IPCEventType.pluginAgentToolsState> {
    readonly name = IPCEventType.pluginAgentToolsState;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsState]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentToolsState]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            return managerOf(window).toolsState(actor);
        });
    }
}

export class PluginAgentToolsFullAccessHandler extends IPCHandler<IPCEventType.pluginAgentToolsFullAccess> {
    readonly name = IPCEventType.pluginAgentToolsFullAccess;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsFullAccess]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentToolsFullAccess]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            return managerOf(window).toolsFullAccess(window, actor, data?.on === true);
        });
    }
}

export class PluginAgentToolsCancelHandler extends IPCHandler<IPCEventType.pluginAgentToolsCancel> {
    readonly name = IPCEventType.pluginAgentToolsCancel;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginAgentToolsCancel]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginAgentToolsCancel]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.AgentToolsCall);
            return managerOf(window).toolsCancel(window, actor);
        });
    }
}
