import type { FileDetails, FileStat, FileEntry } from "@shared/utils/fs";
import { FsRejectErrorCode, type FsRequestResult } from "@shared/types/os";
import type { FsTextEncoding } from "@shared/types/textEncoding";
import type { RequestStatus } from "@shared/types/ipcEvents";
import type { PluginIdentity, PluginPermissionRequest, PluginPermissionPromptResult } from "@shared/types/pluginPermissions";
import type { AppEventToken } from "@shared/types/app";
import type {
    PluginAgentApprovalRequest,
    PluginAgentApprovalResponse,
    PluginAgentToolCall,
    PluginNetworkFrame,
    PluginNetworkRequest,
    PluginSecretSetRequest,
    PluginStorageRef,
} from "@shared/types/pluginCapabilities";
import type { PrivilegedBashExecuteResult, PrivilegedWriteBatchEntry } from "@shared/types/privileged";
import { getPrivilegedInterface } from "./bridge";
import {
    createPluginFacadeToken,
    defaultFacadeToken,
    resolvePrivilegedActor,
    revokePrivilegedToken,
    type PrivilegedFacadeToken,
} from "./privilegedTokens";
import { refuseFrozenWrite } from "./writeFreeze";

export type BoundPrivilegedFacade = ReturnType<typeof createBoundPrivilegedFacade>;

/**
 * A mutation that did not happen because the workspace is frozen, reported to the caller as if it
 * had.
 *
 * Success rather than an error, deliberately. `DebouncedSaver` keeps a rejected write as a debt and
 * retries it forever, so an error here would park the frozen-out write and replay it the instant the
 * author left the historical revision - which is precisely the write this gate exists to stop. A
 * refusal has to end the write, not defer it. Visibility comes from the refusal observers
 * (`SaveStatusService` raises the notice), never from this return value.
 *
 * `refused` marks it all the same, for the one kind of caller the paragraph above does not cover: a
 * writer that remembers what it still owes the disk. To that caller "succeeded" and "was dropped"
 * are different answers, and reading them as the same one loses the author's edit rather than
 * writing it late. Ignoring the flag keeps the historical meaning exactly.
 */
function frozenNoOp(): Promise<RequestStatus<FsRequestResult<void>>> {
    return Promise.resolve({ success: true, data: { ok: true, data: undefined, refused: true } });
}

/**
 * The refusal for the two verbs that mint a write URL. They have no representable no-op - there is
 * no URL that writes nothing - so they answer a rejection instead. Unreachable in practice:
 * `BaseFileSystemService` checks the same latch before asking for one. This is the backstop for
 * anything that reaches the facade directly, including plugins.
 */
function frozenRejection(path: string): Promise<RequestStatus<FsRequestResult<string>>> {
    return Promise.resolve({
        success: true,
        data: {
            ok: false,
            error: {
                code: FsRejectErrorCode.PERMISSION_DENIED,
                message: `The workspace is frozen; ${path} was not written.`,
            },
        },
    });
}

/**
 * Every privileged filesystem verb the renderer has, bound to one actor.
 *
 * The mutating verbs consult the freeze latch first. This is the layer that does it because it is
 * the only one every write passes through: `BaseFileSystemService` is a convenience wrapper over
 * this object, asset import calls `appPrivilegedFacade.fs.copyFile` directly, and plugins get their
 * own binding of this same factory. Gating the wrapper alone would have left the last two open, and
 * asset import writes straight into `assets/content/` - the most versioned tree in the project.
 */
function createBoundPrivilegedFacade(token: PrivilegedFacadeToken, subscriptions?: Set<AppEventToken>) {
    const actor = () => resolvePrivilegedActor(token);
    const privileged = () => getPrivilegedInterface();
    return {
        fs: {
            /** Native file picker. `title` titles the dialog; omitting it keeps the historical default. */
            selectFile: (filters: string[], multiple: boolean, title?: string): Promise<RequestStatus<FsRequestResult<string[]>>> =>
                privileged().fs.selectFile(actor(), filters, multiple, title),
            /** Native save dialog; resolves to the chosen path, or null when cancelled. */
            selectSaveFile: (defaultFileName: string, filters: string[]): Promise<RequestStatus<FsRequestResult<string | null>>> =>
                privileged().fs.selectSaveFile(actor(), defaultFileName, filters),
            stat: (path: string): Promise<RequestStatus<FsRequestResult<FileStat>>> =>
                privileged().fs.stat(actor(), path),
            list: (path: string): Promise<RequestStatus<FsRequestResult<FileEntry[]>>> =>
                privileged().fs.list(actor(), path),
            details: (path: string): Promise<RequestStatus<FsRequestResult<FileDetails>>> =>
                privileged().fs.details(actor(), path),
            requestRead: (path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>> =>
                privileged().fs.requestRead(actor(), path, encoding),
            requestReadRaw: (path: string): Promise<RequestStatus<FsRequestResult<string>>> =>
                privileged().fs.requestReadRaw(actor(), path),
            /**
             * One read grant per path, in one round trip.
             *
             * Reads are not gated by the freeze latch, so this is a straight pass-through; the
             * authorization each path passes is the same one `requestReadRaw` applies to it
             * alone. Answers `null` in place of a path it could not grant.
             */
            requestReadManyRaw: (paths: string[]): Promise<RequestStatus<FsRequestResult<(string | null)[]>>> =>
                privileged().fs.requestReadManyRaw(actor(), paths),
            requestWrite: (path: string, encoding: FsTextEncoding): Promise<RequestStatus<FsRequestResult<string>>> =>
                refuseFrozenWrite(path)
                    ? frozenRejection(path)
                    : privileged().fs.requestWrite(actor(), path, encoding),
            requestWriteRaw: (path: string): Promise<RequestStatus<FsRequestResult<string>>> =>
                refuseFrozenWrite(path)
                    ? frozenRejection(path)
                    : privileged().fs.requestWriteRaw(actor(), path),
            /**
             * One grant for N files. Refused whole when the latch objects to *any* of them: like the
             * two verbs above there is no URL that writes nothing, and a batch that quietly dropped
             * its frozen members would report the rest as a complete write.
             *
             * `BaseFileSystemService.writeBatch` sifts frozen paths out before it gets here, so the
             * whole-batch refusal is the backstop for direct callers, plugins included.
             */
            requestWriteBatch: (entries: PrivilegedWriteBatchEntry[]): Promise<RequestStatus<FsRequestResult<string>>> => {
                const frozen = entries.find(entry => refuseFrozenWrite(entry.path));
                return frozen
                    ? frozenRejection(frozen.path)
                    : privileged().fs.requestWriteBatch(actor(), entries);
            },
            ensureRegularFile: (path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.ensureRegularFile(actor(), path, data, encoding),
            writeFileNoFollow: (path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.writeFileNoFollow(actor(), path, data, encoding),
            writeFileNoFollowOrCreate: (path: string, data: string, encoding?: BufferEncoding): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.writeFileNoFollowOrCreate(actor(), path, data, encoding),
            createDir: (path: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.createDir(actor(), path),
            deleteFile: (path: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.deleteFile(actor(), path),
            deleteDir: (path: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(path)
                    ? frozenNoOp()
                    : privileged().fs.deleteDir(actor(), path),
            // Both ends: a rename unlinks the old name as surely as it creates the new one.
            rename: (oldPath: string, newName: string, isDir: boolean): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(oldPath, newName)
                    ? frozenNoOp()
                    : privileged().fs.rename(actor(), oldPath, newName, isDir),
            copyFile: (src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(dest)
                    ? frozenNoOp()
                    : privileged().fs.copyFile(actor(), src, dest),
            copyDir: (src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(dest)
                    ? frozenNoOp()
                    : privileged().fs.copyDir(actor(), src, dest),
            moveFile: (src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(src, dest)
                    ? frozenNoOp()
                    : privileged().fs.moveFile(actor(), src, dest),
            moveDir: (src: string, dest: string): Promise<RequestStatus<FsRequestResult<void>>> =>
                refuseFrozenWrite(src, dest)
                    ? frozenNoOp()
                    : privileged().fs.moveDir(actor(), src, dest),
            isFileExists: (path: string): Promise<RequestStatus<FsRequestResult<boolean>>> =>
                privileged().fs.isFileExists(actor(), path),
            isDirExists: (path: string): Promise<RequestStatus<FsRequestResult<boolean>>> =>
                privileged().fs.isDirExists(actor(), path),
            isFile: (path: string): Promise<RequestStatus<FsRequestResult<boolean>>> =>
                privileged().fs.isFile(actor(), path),
            isDir: (path: string): Promise<RequestStatus<FsRequestResult<boolean>>> =>
                privileged().fs.isDir(actor(), path),
            hash: (path: string): Promise<RequestStatus<FsRequestResult<string>>> =>
                privileged().fs.hash(actor(), path),
        },
        permissions: {
            request: (request: PluginPermissionRequest): Promise<RequestStatus<PluginPermissionPromptResult>> =>
                privileged().permissions.request(actor(), request),
            revokePlugin: (pluginId: string): Promise<RequestStatus<void>> =>
                privileged().permissions.revokePlugin(actor(), pluginId),
        },
        bash: {
            execute: (command: string, cwd?: string): Promise<RequestStatus<PrivilegedBashExecuteResult>> =>
                privileged().bash.execute(actor(), command, cwd),
        },
        /**
         * What this plugin may ask main to do for an agent it runs itself: send a request to an
         * address the author allowed, keep a secret the plugin never sees, call Studio's agent
         * tools. Every call carries this plugin's actor, and main checks it against the grants the
         * author approved for this plugin.
         *
         * `network.onFrame` keeps only the frames of this plugin's own requests. Main pushes every
         * plugin's frames to the window on one channel, and plugin code shares the page, so the
         * filter is here rather than left to the caller.
         */
        agent: {
            network: {
                request: (request: PluginNetworkRequest) => privileged().agent.network.request(actor(), request),
                cancel: (requestId: string) => privileged().agent.network.cancel(actor(), requestId),
                onFrame: (handler: (frame: PluginNetworkFrame) => void): AppEventToken => {
                    const who = actor();
                    const pluginId = who.kind === "plugin" ? who.pluginId : "";
                    const subscription = privileged().agent.network.onFrame(frame => {
                        if (frame.pluginId === pluginId) {
                            handler(frame);
                        }
                    });
                    subscriptions?.add(subscription);
                    return {
                        cancel: () => {
                            subscriptions?.delete(subscription);
                            subscription.cancel();
                        },
                    };
                },
            },
            secrets: {
                list: () => privileged().agent.secrets.list(actor()),
                set: (request: PluginSecretSetRequest) => privileged().agent.secrets.set(actor(), request),
                forget: (name: string) => privileged().agent.secrets.forget(actor(), name),
            },
            tools: {
                list: () => privileged().agent.tools.list(actor()),
                call: (call: PluginAgentToolCall) => privileged().agent.tools.call(actor(), call),
                onApproval: (handler: (request: PluginAgentApprovalRequest) => void): AppEventToken => {
                    const who = actor();
                    const pluginId = who.kind === "plugin" ? who.pluginId : "";
                    const subscription = privileged().agent.tools.onApproval(request => {
                        if (request.pluginId === pluginId) {
                            handler(request);
                        }
                    });
                    subscriptions?.add(subscription);
                    return {
                        cancel: () => {
                            subscriptions?.delete(subscription);
                            subscription.cancel();
                        },
                    };
                },
                respondApproval: (response: PluginAgentApprovalResponse) =>
                    privileged().agent.tools.respondApproval(actor(), response),
                state: () => privileged().agent.tools.state(actor()),
                setFullAccess: (on: boolean) => privileged().agent.tools.setFullAccess(actor(), on),
                cancel: () => privileged().agent.tools.cancel(actor()),
            },
        },
        /**
         * The plugin's own JSON documents on this machine, for the project this window has open.
         *
         * Not project content: they live under the machine's data directory, keyed by the
         * project's identity, so they are never committed with the author's work. A plugin reaches
         * only its own store, since main takes the id from the actor this facade resolved.
         */
        storage: {
            read: (ref: PluginStorageRef) => privileged().storage.read(actor(), ref),
            write: (ref: PluginStorageRef, value: unknown) => privileged().storage.write(actor(), ref, value),
            remove: (ref: PluginStorageRef) => privileged().storage.remove(actor(), ref),
            list: (namespace: string) => privileged().storage.list(actor(), namespace),
        },
    };
}

export const appPrivilegedFacade = createBoundPrivilegedFacade(defaultFacadeToken);

export function createPluginPrivilegedFacade(plugin: PluginIdentity) {
    const token = createPluginFacadeToken(plugin);
    const subscriptions = new Set<AppEventToken>();
    return {
        app: createBoundPrivilegedFacade(token, subscriptions),
        /**
         * The plugin is going away. Its token stops resolving, and the listeners it left on the
         * window's frame channel go with it: a listener outliving its plugin would keep receiving
         * what main pushes for that plugin's requests, and plugin code shares the page with nothing
         * that would take it back.
         */
        revoke: () => {
            for (const subscription of subscriptions) {
                subscription.cancel();
            }
            subscriptions.clear();
            revokePrivilegedToken(token);
        },
    };
}
