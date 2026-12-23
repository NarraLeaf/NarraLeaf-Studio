import {IPC, IPCType, OnlyMessage, OnlyRequest, SubNamespace} from "@shared/types/ipc";
import {IPCEvents, RequestStatus} from "@shared/types/ipcEvents";
import {ipcMain} from "electron";
import crypto from "crypto";

export interface IPCWindow {
    getWebContents(): Electron.WebContents;
    isDestroyed(): boolean;
}

/**
 * The `code` of an {@link IPCHost.invoke} rejection whose page went away while its window stayed:
 * a reload, a navigation, or a renderer process that ended. Whatever the request was doing may be
 * half done.
 */
export const IPC_PAGE_GONE = "IPC_PAGE_GONE";

/** The `code` of the rejection a frame inside a window gets for any request. */
export const IPC_NOT_THE_PAGE = "IPC_NOT_THE_PAGE";

/** As much of an IPC event as says which frame sent it. */
export type IPCSenderLike = {
    senderFrame?: { parent?: unknown } | null;
};

/**
 * Whether an IPC message came from a frame inside a window rather than from the window's page.
 *
 * Every handler answers to `event.sender`, which is the window - so a message from any frame in
 * it would be answered as the page's. No frame has the bridge to send one: the preload does not
 * run in them (`windowWebPreferences`) and gives them nothing if it ever did. This is the main
 * process not taking that on trust.
 *
 * A frame that can no longer be named - the page's own, in its last moments as the window closes
 * or reloads - is not called a frame inside the page: what a closing page sends is its last
 * writes, and they are the author's work.
 */
export function isFromFrameInsidePage(event: IPCSenderLike): boolean {
    let frame: IPCSenderLike["senderFrame"];
    try {
        frame = event.senderFrame;
    } catch {
        return false;
    }
    return frame !== null && frame !== undefined && frame.parent !== null && frame.parent !== undefined;
}

export class IPCHost extends IPC<IPCEvents, IPCType.Host> {
    public static readonly DefaultInvokeTimeoutMs = 10_000;

    constructor(namespace: string) {
        super(IPCType.Host, namespace);
    }

    /**
     * Register a process-wide request handler for this event. Called once per
     * event at app startup; the callback resolves the target window from the
     * sender webContents.
     */
    public handleGlobal<K extends keyof OnlyRequest<IPCEvents, IPCType.Host>>(
        key: K,
        handler: (sender: Electron.WebContents, data: IPCEvents[K]["data"]) => Promise<RequestStatus<any>>,
    ): void {
        ipcMain.handle(this.getEventName(key), (event, data) => {
            if (isFromFrameInsidePage(event)) {
                return Promise.resolve(this.failed<never>(Object.assign(
                    new Error("Only a window's own page may make this request"),
                    { code: IPC_NOT_THE_PAGE },
                )));
            }
            return handler(event.sender, data);
        });
    }

    /**
     * Register a process-wide message listener for this event. Called once per
     * event at app startup; the callback resolves the target window from the
     * sender webContents.
     */
    public onMessageGlobal<K extends keyof OnlyMessage<IPCEvents, IPCType.Host>>(
        key: K,
        handler: (sender: Electron.WebContents, data: IPCEvents[K]["data"]) => void,
    ): void {
        ipcMain.on(this.getEventName(key), (event, data) => {
            if (isFromFrameInsidePage(event)) {
                return;
            }
            handler(event.sender, data);
        });
    }

    invoke<K extends keyof OnlyRequest<IPCEvents, IPCType.Host>>(
        win: IPCWindow,
        key: K,
        data: IPCEvents[K]["data"],
        options?: { timeoutMs?: number }
    ): Promise<Exclude<IPCEvents[K]["response"], never>> {
        const channel = this.getEventName(key);
        if (win.isDestroyed()) {
            throw new Error(`Window is destroyed. Tried to invoke IPC request: ${channel}. (invoke)`);
        }
        const timeoutMs = options?.timeoutMs ?? IPCHost.DefaultInvokeTimeoutMs;
        const requestId = crypto.randomUUID();
        const replyChannel = this.getEventName(key, SubNamespace.Reply) + "." + requestId;
        const webContents = win.getWebContents();
        webContents.send(channel, data, requestId);
        return new Promise((resolve, reject) => {
            const cleanup = () => {
                ipcMain.removeListener(replyChannel, handler);
                webContents.removeListener("destroyed", onDestroyed);
                webContents.removeListener("did-navigate", onNavigated);
                webContents.removeListener("render-process-gone", onProcessGone);
                clearTimeout(timer);
            };
            const handler = (_event: Electron.IpcMainEvent, response: Exclude<IPCEvents[K]["response"], never>) => {
                cleanup();
                resolve(response);
            };
            const onDestroyed = () => {
                cleanup();
                reject(new Error(`Window closed before replying to IPC request: ${channel}`));
            };
            // The page that was asked is gone while the window stays: reloaded or navigated (the
            // main frame committed another document), or its renderer process ended. Nothing will
            // reply - the next page never saw the request - so fail now rather than at the timeout,
            // which for an agent's build is twenty minutes. `did-navigate` rather than
            // `did-start-navigation`: a navigation the guard cancels never commits, and the page
            // that started it is still there to answer.
            const pageGone = (what: string) => {
                cleanup();
                reject(Object.assign(new Error(`The page ${what} before replying to IPC request: ${channel}`), { code: IPC_PAGE_GONE }));
            };
            const onNavigated = () => pageGone("reloaded or navigated away");
            const onProcessGone = () => pageGone("lost its renderer process");
            const timer = setTimeout(() => {
                cleanup();
                reject(new Error(`IPC invoke timed out after ${timeoutMs}ms: ${channel}`));
            }, timeoutMs);
            ipcMain.once(replyChannel, handler);
            webContents.once("destroyed", onDestroyed);
            webContents.once("did-navigate", onNavigated);
            webContents.once("render-process-gone", onProcessGone);
        });
    }

    send<K extends keyof OnlyMessage<IPCEvents, IPCType.Host>>(
        win: IPCWindow,
        key: K,
        data: IPCEvents[K]["data"]
    ): void {
        if (win.isDestroyed()) {
            throw new Error(`Window is destroyed. Tried to send IPC event: ${this.getEventName(key)}. (send)`);
        }

        return win.getWebContents().send(this.getEventName(key), data);
    }

    /**
     * A rejection, as the renderer will see it.
     *
     * The message crosses as prose because that is all most failures have. A thrower that gave
     * itself a string `code` gets it carried too - `Error` does not declare one, so this reads the
     * property rather than narrowing to a class, which also means a `code` set by Node (`ENOENT`)
     * or by a library arrives instead of being invented here. Anything non-string is dropped: the
     * field exists to be compared against a literal.
     */
    public failed<T>(err: unknown): RequestStatus<T> {
        const code = err instanceof Error ? (err as Error & { code?: unknown }).code : undefined;
        return {
            success: false,
            error: err instanceof Error ? err.message : String(err),
            ...(typeof code === "string" ? { code } : {}),
        };
    }

    public success<T>(data: T): RequestStatus<T>;
    public success(): RequestStatus<void>;
    public success<T = undefined>(data?: T extends undefined ? never : T): RequestStatus<T extends undefined ? void : T> {
        if (data !== undefined) {
            return {
                success: true,
                data,
            };
        }
        return {
            success: true,
            data: undefined as any,
        };
    }

    public async tryUse<T>(exec: () => T | Promise<T>): Promise<RequestStatus<T>> {
        try {
            const data = await exec();
            return this.success(data);
        } catch (err) {
            return this.failed(err);
        }
    }
}
