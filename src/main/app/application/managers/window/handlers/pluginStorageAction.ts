import { IPCMessageType } from "@shared/types/ipc";
import { IPCEventType, IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { PluginCapability } from "@shared/types/pluginCapabilities";
import type { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";
import { pluginActor } from "./pluginAgentAction";

/**
 * The IPC surface of the JSON documents a plugin keeps on this machine.
 *
 * The same three checks stand in front of every call, from `pluginActor`: the caller is a plugin,
 * it holds `storage.use`, and it is enabled. What it reaches is its own store - the id comes from
 * the actor main resolved, never from the payload - under the project this window has open, which
 * is derived here rather than named. See {@link PluginStorage}.
 */

export class PluginStorageReadHandler extends IPCHandler<IPCEventType.pluginStorageRead> {
    readonly name = IPCEventType.pluginStorageRead;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginStorageRead]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginStorageRead]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.StorageUse);
            return window.getApp().getPluginStorage().read(window, actor.pluginId, data.ref);
        });
    }
}

export class PluginStorageWriteHandler extends IPCHandler<IPCEventType.pluginStorageWrite> {
    readonly name = IPCEventType.pluginStorageWrite;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginStorageWrite]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginStorageWrite]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.StorageUse);
            return window.getApp().getPluginStorage().write(window, actor.pluginId, data.ref, data.value);
        });
    }
}

export class PluginStorageRemoveHandler extends IPCHandler<IPCEventType.pluginStorageRemove> {
    readonly name = IPCEventType.pluginStorageRemove;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginStorageRemove]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginStorageRemove]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.StorageUse);
            return window.getApp().getPluginStorage().remove(window, actor.pluginId, data.ref);
        });
    }
}

export class PluginStorageListHandler extends IPCHandler<IPCEventType.pluginStorageList> {
    readonly name = IPCEventType.pluginStorageList;
    readonly type = IPCMessageType.request;

    public handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.pluginStorageList]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.pluginStorageList]["response"]>> {
        return this.tryUse(async () => {
            const actor = await pluginActor(window, data?.actor, PluginCapability.StorageUse);
            return window.getApp().getPluginStorage().list(window, actor.pluginId, data?.namespace);
        });
    }
}
