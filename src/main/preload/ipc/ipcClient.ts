import { IPC, IPCType, OnlyMessage, OnlyRequest, SubNamespace } from "@shared/types/ipc";
import { IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { ipcRenderer } from "electron";
import { MayPromise } from "@shared/utils/types";
import { AppEventToken } from "@shared/types/app";

/** One subscription to a channel. An object of its own, so the same function may subscribe twice. */
type Subscription = { listener: (data: never) => void };

/** Everything following one channel, behind the one listener Electron is given for it. */
type Channel = {
    subscriptions: Set<Subscription>;
    deliver: (event: Electron.IpcRendererEvent, data: unknown) => void;
};

export class IPCClient extends IPC<IPCEvents, IPCType.Client> {
    /**
     * Who follows each channel the main process sends on.
     *
     * `ipcRenderer` is one emitter for the whole window, and a window has many parts that follow
     * the same channel: some thirty follow the settings in a workspace, each for as long as it is
     * on screen. Registered one by one they are thirty listeners on one event, which Node reports
     * as a possible leak from the eleventh on. They are not one - each takes itself away - so the
     * emitter is given a single listener per channel, and that hands each message to everything
     * subscribed here.
     */
    private readonly channels = new Map<string, Channel>();

    constructor(namespace: string) {
        super(IPCType.Client, namespace);
    }

    invoke<K extends keyof OnlyRequest<IPCEvents, IPCType.Host>>(key: K, data: IPCEvents[K]["data"]): Promise<RequestStatus<Exclude<IPCEvents[K]["response"], never>>> {
        return ipcRenderer.invoke(this.getEventName(key), data);
    }

    send<K extends keyof OnlyMessage<IPCEvents, IPCType.Host>>(key: K, data: IPCEvents[K]["data"]): void {
        return ipcRenderer.send(this.getEventName(key), data);
    }

    onMessage<K extends keyof OnlyMessage<IPCEvents, IPCType.Host>>(key: K, listener: (data: IPCEvents[K]["data"]) => void): AppEventToken {
        const name = this.getEventName(key);
        const subscription: Subscription = { listener: listener as Subscription["listener"] };
        let channel = this.channels.get(name);
        if (!channel) {
            const subscriptions = new Set<Subscription>();
            channel = {
                subscriptions,
                deliver: (_event, data) => {
                    // In the order they subscribed. Whoever subscribes while a message is being
                    // handed out waits for the next; whoever cancels is not called again, not
                    // even for this one.
                    for (const each of [...subscriptions]) {
                        if (!subscriptions.has(each)) {
                            continue;
                        }
                        try {
                            each.listener(data as never);
                        } catch (error) {
                            // One part of the window failing is not a reason for the rest to
                            // miss the message.
                            console.error(`[ipc] a subscriber to ${name} failed`, error);
                        }
                    }
                },
            };
            this.channels.set(name, channel);
            ipcRenderer.on(name, channel.deliver);
        }
        channel.subscriptions.add(subscription);
        const joined = channel;
        return {
            cancel: () => {
                if (!joined.subscriptions.delete(subscription) || joined.subscriptions.size > 0) {
                    return;
                }
                // The last one has gone: nothing is left to listen for.
                ipcRenderer.off(name, joined.deliver);
                if (this.channels.get(name) === joined) {
                    this.channels.delete(name);
                }
            }
        };
    }

    onRequest<K extends keyof OnlyRequest<IPCEvents, IPCType.Host>>(
        key: K,
        listener: (data: IPCEvents[K]["data"]) => MayPromise<Exclude<IPCEvents[K]["response"], never>>
    ): AppEventToken {
        const listenerFn = async (_event: Electron.IpcRendererEvent, data: IPCEvents[K]["data"], requestId?: string) => {
            const response = await listener(data);
            const replyChannel = requestId
                ? this.getEventName(key, SubNamespace.Reply) + "." + requestId
                : this.getEventName(key, SubNamespace.Reply);
            ipcRenderer.send(replyChannel, response);
        };
        ipcRenderer.on(this.getEventName(key), listenerFn);
        return {
            cancel: () => {
                ipcRenderer.off(this.getEventName(key), listenerFn);
            }
        };
    }
}
