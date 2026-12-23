import { PERSISTENT_STATE_DB_EXTENSION, PERSISTENT_STATE_DEFAULT_DB_NAME, UserDataNamespace } from "@shared/types/constants";
import {
    PersistentStateConfig,
    StorageNamespaceInfo
} from "@shared/types/persistentState";
import type { AssetTransferEntry } from "@shared/types/assetTransfer";
import type { FsTextEncoding } from "@shared/types/textEncoding";
import crypto from "crypto";
import type { FileHandle } from "fs/promises";
import { app as electronApp } from "electron";
import { unpatchedFsPromises as fs } from "../../../utils/unpatchedFs";
import { loadKoffi } from "../../../utils/koffi";
import { resolvePhysicalPath } from "../../../utils/physicalPath";
import path from "path";
import { PersistentState } from "../../../../shared/utils/persistentState";
import { Manager } from "./manager";
import { BaseApp } from "../baseApp";
import type { AppWindow } from "./window/appWindow";
import { FileSystemAccessMode, FileSystemGrant, FileSystemGrantMode, getDeclaredFileSystemGrants } from "./window/permissions";

export type FileStorageLifetime = "once" | "session";

let getDarwinHandlePath: ((fd: number, command: number, kind: string, output: Buffer) => number) | undefined;
let getWindowsHandlePath: ((fd: number) => string | null) | undefined;

async function windowsPathFromFileHandle(fd: number): Promise<string | null> {
    if (!getWindowsHandlePath) {
        const koffi = await loadKoffi();
        const getOsHandle = koffi.load(null).func("uv_get_osfhandle", "intptr_t", ["int"]);
        const getFinalPath = koffi.load("kernel32.dll").func(
            "GetFinalPathNameByHandleW", "uint32_t", ["intptr_t", "void *", "uint32_t", "uint32_t"],
        );
        getWindowsHandlePath = (fileDescriptor: number): string | null => {
            const handle = getOsHandle(fileDescriptor);
            if (handle === -1 || handle === -1n) return null;
            const buffer = Buffer.alloc(32768 * 2);
            const length = getFinalPath(handle, buffer, 32768, 0);
            if (length === 0 || length >= 32768) return null;
            const result = buffer.toString("utf16le", 0, length * 2);
            if (result.startsWith("\\\\?\\UNC\\")) return `\\\\${result.slice(8)}`;
            return result.startsWith("\\\\?\\") ? result.slice(4) : result;
        };
    }
    return getWindowsHandlePath(fd);
}

export interface FileStorageInfo {
    path: string;
    raw: boolean;
    operation: FileSystemAccessMode;
    /**
     * The encoding the text at `path` is stored in. Widened past `BufferEncoding` for the text
     * editor (GBK, Shift_JIS, a UTF-8 that keeps its mark); see `@shared/types/textEncoding`.
     */
    encoding?: FsTextEncoding;
    status: "allocated" | "ready" | "error";
    error?: string;
    /**
     * When set, `path` is a directory root rather than one file, and `app://fs/{hash}/{rel}` serves
     * the file at `rel` inside it (containment re-checked per request).
     *
     * This exists for one reason: a model bundle's manifest names its siblings by *relative path*
     * (`Hiyori.2048/texture_00.png`), so the URL its entry file is served from has to be one those
     * relative references resolve against. A flat per-file grant cannot be that URL - every sibling
     * would resolve to `app://fs/{some-other-hash}` and 404.
     *
     * Directory grants are read-only and always session-lived: a bundle is fetched many times (one
     * request per texture, per motion), so a one-shot grant would die on the first file.
     */
    directory?: boolean;
    /** Physical root fixed when a directory grant is issued. */
    directoryRoot?: string;
    /**
     * "once" (default when absent): destroyed after the first successful use.
     * "session": stays usable until the owner webContents goes away, so the
     * same app://fs/{hash} URL can be fetched repeatedly (e.g. the game engine
     * re-fetching evicted assets on scene changes in Dev Mode).
     */
    lifetime?: FileStorageLifetime;
    /**
     * webContents id of the window this grant was minted for.
     *
     * Set on every grant. Its destruction revokes the grant, and the protocol handler reads it to
     * decide whether the bytes may be served as something the window would execute - a question
     * answered by that window's project, which an anonymous grant could not be asked. Optional in
     * the type only because promoted and re-keyed grants copy it from the record they replace.
     */
    ownerWebContentsId?: number;
    /**
     * When set, this grant covers N files written together through one `PUT`, and `path` is only the
     * first of them (kept as a real path so a log line still names something).
     *
     * Write grants only, one-shot like every other write grant. The entries are in the order the
     * requester named them, and that order is the *only* thing that binds a payload in the body to a
     * file on disk - see `writeBatchFrame.ts`.
     */
    batch?: FileStorageBatchEntry[];
}

/** One file inside a batched write grant; see {@link FileStorageInfo.batch}. */
export type FileStorageBatchEntry = {
    path: string;
    raw: boolean;
    encoding?: FsTextEncoding;
};

export type SecurityScopedResourceLifetime = "window" | "session";
type SecurityScopedBookmarkGrant = {
    path: string;
    recursive: boolean;
    bookmark: string;
};

/** A manifest one window offered to the others, addressed by a token. */
type AssetTransferOffer = {
    /** Storage key of the offering window. The offer dies when that window does. */
    ownerKey: number;
    entries: AssetTransferEntry[];
};

export class StorageManager extends Manager {
    private storage = new Map<string, FileStorageInfo>();
    private runtimeFileSystemGrants = new Map<number, FileSystemGrant[]>();
    /** webContents ids memoized while windows are alive; see revokeWindowFileSystemAccess. */
    private windowStorageKeys = new WeakMap<AppWindow, number>();
    private runtimeSecurityScopedResourceStops = new Map<number, Array<() => void>>();
    private sessionSecurityScopedResourceStops: Array<() => void> = [];
    private securityScopedBookmarkGrants: SecurityScopedBookmarkGrant[] = [];
    /** Asset manifests offered for a cross-window paste; see {@link recordAssetTransferOffer}. */
    private assetTransferOffers = new Map<string, AssetTransferOffer>();
    private namespaces = new Map<string, StorageNamespaceInfo>();
    private reportedHandlePathFailure = false;
    /** `mode:path` pairs already reported by {@link allowUnscopedFileAccess}, so each is logged once. */
    private unscopedFileAccessSeen = new Set<string>();
    
    constructor(app: BaseApp) {
        super(app);
    }

    public initialize(): Promise<void> {
        return Promise.resolve();
    }

    /**
     * Allocate a unique hash for file operations.
     *
     * Every grant names the window it was minted for. That is what lets the protocol handler ask
     * whether the bytes it is about to serve may run as code in that window - a question answered
     * by the project the window has open, and one an anonymous grant cannot be asked. It is also
     * what revokes the grant when the window goes: a one-shot token the renderer never spent used
     * to outlive its window, which was harmless only because nobody else could guess it.
     */
    public allocateHash(
        path: string,
        raw: boolean,
        operation: FileSystemAccessMode,
        ownerWebContentsId: number,
        encoding?: FsTextEncoding,
    ): string {
        const hash = crypto.randomBytes(32).toString("base64url");
        this.storage.set(hash, { path, raw, operation, encoding, status: "allocated", ownerWebContentsId });
        return hash;
    }

    /**
     * Allocate one write grant covering several files at once.
     *
     * Deliberately not a loop over {@link allocateHash}: N grants would be N URLs and therefore N
     * `PUT`s, which is the cost this exists to remove. The caller has already authorized every path
     * (see `PrivilegedFsCallHandler`), and this records them in order so the protocol handler can
     * bind payload `i` to entry `i` without the renderer naming a path again.
     */
    public allocateWriteBatchHash(entries: FileStorageBatchEntry[], ownerWebContentsId: number): string {
        const hash = crypto.randomBytes(32).toString("base64url");
        this.storage.set(hash, {
            path: entries[0]?.path ?? "",
            raw: true,
            operation: "write",
            status: "allocated",
            batch: entries,
            ownerWebContentsId,
        });
        return hash;
    }

    /**
     * Allocate a hash that serves a whole directory tree: `app://fs/{hash}/{relative/path}`.
     *
     * Session-lived and owned by the requesting webContents, because the consumer is a renderer that
     * will fetch many files under the root and is expected to keep doing so for as long as it is
     * showing the bundle. It dies with that webContents, exactly like a promoted read grant.
     */
    public async allocateDirectoryHash(dirPath: string, ownerWebContentsId: number, authorizedRoot?: string): Promise<string> {
        const directoryRoot = authorizedRoot ?? await fs.realpath(dirPath);
        const hash = crypto.randomBytes(32).toString("base64url");
        this.storage.set(hash, {
            path: path.resolve(dirPath),
            raw: true,
            operation: "read",
            // Ready on allocation, unlike a file grant. The allocate-then-ready dance exists because
            // `allocateHash` is called *before* its existence check; a directory grant checks first
            // and re-stats per request anyway, so a separate "not yet usable" state would only be a
            // way to forget the second call.
            status: "ready",
            directory: true,
            directoryRoot,
            lifetime: "session",
            ownerWebContentsId,
        });
        return hash;
    }

    /**
     * The absolute path a directory grant's relative request maps to, or null when the request
     * escapes the granted root.
     *
     * Containment is re-checked here rather than trusted from the URL: the relative part of the URL
     * is attacker-controllable in the same sense every renderer-supplied path is, and `..` segments
     * survive `new URL()` normalization when they are percent-encoded.
     */
    public async resolveDirectoryGrantPath(info: FileStorageInfo, relativePath: string): Promise<string | null> {
        if (!info.directory) {
            return null;
        }
        const decoded = relativePath.replace(/^\/+/, "");
        if (!decoded) {
            return null;
        }
        // Reject NUL and Windows drive/UNC prefixes before joining; `path.join` would happily
        // absorb "C:/..." into a traversal that `isSameOrChild` then has to catch.
        if (decoded.includes("\0") || path.isAbsolute(decoded) || /^[a-zA-Z]:/.test(decoded)) {
            return null;
        }
        const root = path.resolve(info.path);
        const target = path.resolve(root, decoded);
        if (!this.isSameOrChild(target, root) || target === root || !info.directoryRoot) {
            return null;
        }
        const physicalTarget = await this.resolvePathForAuthorization(target);
        return this.isSameOrChild(physicalTarget, info.directoryRoot) && physicalTarget !== info.directoryRoot
            ? physicalTarget
            : null;
    }

    /** Check the opened file itself before returning any bytes to a directory-grant reader. */
    public async isDirectoryGrantHandleAllowed(info: FileStorageInfo, handle: FileHandle): Promise<boolean> {
        if (!info.directoryRoot) return false;
        try {
            let openedPath: string;
            if (process.platform === "darwin") {
                if (!getDarwinHandlePath) {
                    const koffi = await loadKoffi();
                    getDarwinHandlePath = koffi.load(null).func("fcntl", "int", ["int", "int", "..."]);
                }
                const buffer = Buffer.alloc(1024);
                if (getDarwinHandlePath(handle.fd, 50, "void *", buffer) !== 0) return false;
                openedPath = buffer.toString("utf8").split("\0", 1)[0];
            } else if (process.platform === "linux") {
                openedPath = await fs.realpath(`/proc/self/fd/${handle.fd}`);
            } else if (process.platform === "win32") {
                const resolved = await windowsPathFromFileHandle(handle.fd);
                if (!resolved) return false;
                openedPath = resolved;
            } else {
                return false;
            }
            return this.isSameOrChild(openedPath, info.directoryRoot) && openedPath !== info.directoryRoot;
        } catch (error) {
            if (!this.reportedHandlePathFailure) {
                this.reportedHandlePathFailure = true;
                this.app.logger.warn("Unable to verify an opened directory-grant file:", error);
            }
            return false;
        }
    }

    public grantFileSystemAccess(
        window: AppWindow,
        fsPath: string,
        mode: FileSystemGrantMode = "readwrite",
        recursive: boolean = true,
        securityScopedBookmark?: string,
        securityScopedResourceLifetime: SecurityScopedResourceLifetime = "window",
    ): void {
        const grants = this.runtimeFileSystemGrants.get(this.getWindowStorageKey(window)) ?? [];
        this.startSecurityScopedResource(window, fsPath, securityScopedBookmark, securityScopedResourceLifetime);
        this.rememberSecurityScopedBookmark(fsPath, recursive, securityScopedBookmark);
        const modes: FileSystemAccessMode[] = mode === "readwrite" ? ["read", "write"] : [mode];
        for (const grantMode of modes) {
            grants.push({ path: path.resolve(fsPath), recursive, mode: grantMode });
        }
        this.runtimeFileSystemGrants.set(this.getWindowStorageKey(window), grants);
        this.resolvedGrantRoots.clear();
    }

    /**
     * Open the macOS security scope for a path the MAIN process is about to touch on the author's
     * behalf, without handing the renderer any grant over it.
     *
     * {@link grantFileSystemAccess} bundles these two, which is right when the renderer is the side
     * that will do the reading or writing. It is wrong for work main does itself out of a fresh
     * picker result - exporting library files to a chosen folder - because registering a grant there
     * widens what the renderer may reach on its own for the rest of the session, well past the
     * read-only scope `selectDirectory` deliberately hands back.
     */
    public startSecurityScopedAccess(
        window: AppWindow,
        fsPath: string,
        securityScopedBookmark?: string,
        lifetime: SecurityScopedResourceLifetime = "window",
    ): void {
        this.startSecurityScopedResource(window, fsPath, securityScopedBookmark, lifetime);
    }

    public async isPathAllowed(window: AppWindow, fsPath: string, mode: FileSystemAccessMode): Promise<boolean> {
        return this.hasFileSystemGrant(window, fsPath, mode, false);
    }

    /**
     * Whether `window` may reach everything *below* `fsPath`, not only `fsPath` itself.
     *
     * The question a directory-backed asset asks. A non-recursive grant on a directory answers
     * `isPathAllowed` yes - the path it names is the directory - while reaching none of the files
     * that are the asset, so the two have to be asked apart. Used before a window is allowed to
     * offer a model bundle to another window: what is handed out has to be covered by what the
     * offering window holds.
     */
    public async isPathTreeAllowed(window: AppWindow, fsPath: string, mode: FileSystemAccessMode): Promise<boolean> {
        return this.hasFileSystemGrant(window, fsPath, mode, true);
    }

    /**
     * Both halves of a window's file-system policy for one path, answered from a single resolve.
     *
     * Exists because asking them separately resolves the same path twice, and resolving a path is
     * the expensive half: it walks the real path of every component, which on Windows is a file
     * open per component and is what an on-access virus scanner sees. That is affordable for one
     * file and is not for a library - see {@link resolvedGrantRoots} for the measurement.
     *
     * The two answers are handed back separately rather than folded into one boolean because the
     * caller says something different about each: reaching into Studio's own storage is not the
     * same refusal as reaching a path nothing granted.
     */
    public async inspectWindowPathAccess(
        window: AppWindow,
        fsPath: string,
        mode: FileSystemAccessMode,
    ): Promise<{ protectedStorage: boolean; granted: boolean }> {
        const target = await this.resolvePathForAuthorization(fsPath);
        if (await this.isProtectedStoragePath(target)) {
            return { protectedStorage: true, granted: false };
        }
        return { protectedStorage: false, granted: await this.hasResolvedFileSystemGrant(window, target, mode, false) };
    }

    private async hasFileSystemGrant(
        window: AppWindow,
        fsPath: string,
        mode: FileSystemAccessMode,
        requireSubtree: boolean,
    ): Promise<boolean> {
        const target = await this.resolvePathForAuthorization(fsPath);
        if (await this.isProtectedStoragePath(target)) {
            return false;
        }
        if (requireSubtree && (await this.getResolvedProtectedStorageRoots()).some(root => this.isSameOrChild(root, target))) {
            return false;
        }
        return this.hasResolvedFileSystemGrant(window, target, mode, requireSubtree);
    }

    /** {@link hasFileSystemGrant} once the path has been resolved and cleared of protected storage. */
    private async hasResolvedFileSystemGrant(
        window: AppWindow,
        target: string,
        mode: FileSystemAccessMode,
        requireSubtree: boolean,
    ): Promise<boolean> {
        for (const grant of this.getFileSystemGrants(window, mode)) {
            if (requireSubtree && !grant.recursive) {
                continue;
            }
            const root = await this.resolveGrantRoot(grant.path);
            if (grant.recursive ? this.isSameOrChild(target, root) : target === root) {
                return true;
            }
        }
        return this.allowUnscopedFileAccess(window, target, mode);
    }

    /**
     * The experimental `unscoped-file-access` escape hatch: nothing granted this path, and the mode
     * says to allow it anyway.
     *
     * It exists so a scripted run can put a file somewhere and have the window read it back without
     * first walking a picker to mint the grant. It is the most abusable thing in the experimental
     * registry, because what it produces is a Studio that reaches paths the shipped one refuses -
     * and an acceptance run that leans on it is testing a product nobody has. Two things keep that
     * visible rather than silent:
     *
     * - It is reached only after the real policy has already said no, so a launch with the flag on
     *   behaves identically for every path a grant covers. The flag changes what happens to the
     *   refusals, and nothing else.
     * - Every distinct path it lets through is named in the log the first time. That line is the
     *   record of what the run would have been refused without the flag, and the answer to "did
     *   this pass on its own merits" is whether the paths it touched appear there.
     *
     * Protected storage is not included. Authorization, signing credentials and the plugin
     * directories are refused before this is reached (see {@link getProtectedStorageRoots}), and a
     * test flag is not a reason for a renderer to reach a sealed private key. Plugin permissions
     * are untouched for the same reason: they are checked separately, against what the author
     * installed the plugin with, and widening them would make a plugin look capable of things it
     * was never granted.
     */
    private allowUnscopedFileAccess(window: AppWindow, target: string, mode: FileSystemAccessMode): boolean {
        if (!this.app.hasExperimentalCondition("unscoped-file-access")) {
            return false;
        }

        const seen = `${mode}:${target}`;
        if (!this.unscopedFileAccessSeen.has(seen)) {
            this.unscopedFileAccessSeen.add(seen);
            this.app.logger.warn(
                `[Experimental] unscoped-file-access allowed ${mode} on ${target} for the `
                + `${window.getWindowType()} window. Nothing granted that path; Studio as shipped `
                + "refuses it.",
            );
        }
        return true;
    }

    public async isPathProtected(fsPath: string): Promise<boolean> {
        return this.isProtectedStoragePath(await this.resolvePathForAuthorization(fsPath));
    }

    public async isPathTreeProtected(fsPath: string): Promise<boolean> {
        const target = await this.resolvePathForAuthorization(fsPath);
        return (await this.getResolvedProtectedStorageRoots()).some(root =>
            this.isSameOrChild(target, root) || this.isSameOrChild(root, target));
    }

    public getSecurityScopedBookmarkForPath(fsPath: string): string | undefined {
        const target = path.resolve(fsPath);
        return this.securityScopedBookmarkGrants
            .filter(grant => grant.recursive ? this.isSameOrChild(target, grant.path) : target === grant.path)
            .sort((a, b) => b.path.length - a.path.length)
            .at(0)?.bookmark;
    }

    /**
     * Record a manifest of files `window` has already been shown to be allowed to read, and return
     * the token that stands for it.
     *
     * The token is the only thing that crosses to another window - a paste carries it on the
     * clipboard alongside a description of the files, never their paths and never their bytes. The
     * caller is responsible for the verification: this stores what it is given, and stores nothing
     * unless the whole manifest passed. See `@shared/types/assetTransfer` for why the table has to
     * be recorded here rather than derived, and why it is never written to disk.
     *
     * Paths are resolved on the way in, so a redeem cannot be handed a different spelling of one
     * that was checked.
     */
    public recordAssetTransferOffer(window: AppWindow, entries: AssetTransferEntry[]): string {
        const token = crypto.randomBytes(32).toString("base64url");
        this.assetTransferOffers.set(token, {
            ownerKey: this.getWindowStorageKey(window),
            entries: entries.map(entry => ({ ...entry, sourcePath: path.resolve(entry.sourcePath) })),
        });
        return token;
    }

    /**
     * The manifest a token stands for, or null when this process never minted it.
     *
     * Reading an offer does not spend it. A clipboard is a durable thing the author may paste any
     * number of times, and a one-shot token would make the second paste behave differently from the
     * first for no reason they could see. Repetition widens nothing: every redeem hands out read
     * access to the same files, and each redeeming window's grants die with that window. The
     * lifetime that matters is the offering window's - once the project the bytes belong to is
     * closed, the offer is gone.
     */
    public getAssetTransferOffer(token: string): AssetTransferEntry[] | null {
        const offer = this.assetTransferOffers.get(token);
        return offer ? offer.entries.map(entry => ({ ...entry })) : null;
    }

    public revokeWindowFileSystemAccess(window: AppWindow): void {
        // Revocation runs from unregisterWindow, which can fire after the
        // BrowserWindow is already destroyed - at that point webContents (and
        // its id) is gone. Grants are always issued while the window is alive,
        // so the cached key covers every window that has anything to revoke.
        let key = this.windowStorageKeys.get(window);
        if (key === undefined) {
            try {
                key = this.getWindowStorageKey(window);
            } catch {
                // Destroyed before any grant was issued: nothing to revoke.
                return;
            }
        }
        this.runtimeFileSystemGrants.delete(key);
        this.resolvedGrantRoots.clear();
        this.stopSecurityScopedResources(this.runtimeSecurityScopedResourceStops.get(key) ?? []);
        this.runtimeSecurityScopedResourceStops.delete(key);
        // Every hash grant dies with the window it was minted for: a closed Dev Mode session
        // cannot leave repeatable-read tokens behind, and a one-shot token the renderer never
        // spent does not outlive its window either.
        for (const [hash, info] of this.storage) {
            if (info.ownerWebContentsId === key) {
                this.storage.delete(hash);
            }
        }
        // An offered manifest outlives neither its window nor the process. The project it points
        // into is closed, so a token still on the clipboard now names nothing - which the paste
        // side reads as "rows only" rather than as an error.
        for (const [token, offer] of this.assetTransferOffers) {
            if (offer.ownerKey === key) {
                this.assetTransferOffers.delete(token);
            }
        }
    }

    /**
     * Get storage info by hash
     */
    public get(hash: string): FileStorageInfo | undefined {
        return this.storage.get(hash);
    }

    /**
     * Re-key an existing read grant under a token DERIVED from what it points at, and hand that
     * token back. The caller then serves `app://fs/{stable}` instead of the random one.
     *
     * Why this exists: a random per-read token makes the URL a fact about *this run*, and the game
     * engine writes the URLs it was given into the SavedGame (`Image.state.currentSrc`). Restart
     * Studio and every one of them 404s, so a loaded save came up with a blank stage - the whole
     * feature lost, with no error an author could act on. The packaged runtime never had the bug
     * because it mints `nlr://asset/{assetId}`; this gives Dev Mode the same property without a
     * second protocol.
     *
     * The token covers path AND the bytes' identity (size + mtime), which is what keeps
     * {@link FileSystemHashHandler}'s `max-age` honest: replacing an asset mints a different token,
     * so a cached response can never outlive the file it came from. The cost is the other side of
     * the same coin - a save that references an asset the author has since replaced 404s on that one
     * image, which is the truth rather than a stale picture of it.
     *
     * Deriving a capability token is not a widening here: the grant being re-keyed already exists
     * and already names this file - the workspace issued it for one asset of the project this
     * preview is of - and the only thing that changes is how long it lasts and who holds it.
     *
     * Returns null when the grant is missing, is not a read, or its target cannot be stat'd - the
     * caller keeps the original token in that case.
     */
    public async stabilizeSessionRead(hash: string, ownerWebContentsId: number): Promise<string | null> {
        const info = this.storage.get(hash);
        if (!info || info.operation !== "read") {
            return null;
        }
        const target = path.resolve(info.path);
        let stats: Awaited<ReturnType<typeof fs.stat>>;
        try {
            stats = await fs.stat(target);
        } catch {
            return null;
        }
        const stable = crypto
            .createHash("sha256")
            .update(
                [
                    "nls.stable-read",
                    target,
                    info.directory ? "d" : "f",
                    String(stats.size),
                    String(stats.mtimeMs),
                ].join("\0"),
            )
            .digest("base64url");
        this.storage.set(stable, { ...info, lifetime: "session", ownerWebContentsId });
        if (stable !== hash) {
            this.storage.delete(hash);
        }
        return stable;
    }

    /**
     * Promote an existing one-shot read grant to a session-lived, repeatable-read
     * grant owned by the given webContents. The same app://fs/{hash} URL then
     * stays readable until the owner window closes, at which point
     * {@link revokeWindowFileSystemAccess} destroys the grant. Write grants are
     * never promoted: a repeatable write token would widen the attack surface far
     * more than repeated reads of a single pre-authorized file.
     */
    public promoteToSessionRead(hash: string, ownerWebContentsId: number): boolean {
        const item = this.storage.get(hash);
        if (!item || item.operation !== "read") {
            return false;
        }
        item.lifetime = "session";
        item.ownerWebContentsId = ownerWebContentsId;
        this.storage.set(hash, item);
        return true;
    }

    /**
     * Update storage info status
     */
    public updateStatus(hash: string, status: "allocated" | "ready" | "error", error?: string): void {
        const item = this.storage.get(hash);
        if (item) {
            item.status = status;
            if (error) {
                item.error = error;
            }
            this.storage.set(hash, item);
        }
    }

    /**
     * Check if hash is ready for operations
     */
    public isReady(hash: string): boolean {
        const item = this.storage.get(hash);
        return item?.status === "ready";
    }

    /**
     * Cleanup storage entry by hash
     */
    public cleanup(hash: string): void {
        this.storage.delete(hash);
    }

    /**
     * Get all active hashes
     */
    public getActiveHashes(): string[] {
        return Array.from(this.storage.keys());
    }

    /**
     * Get storage info for all active hashes
     */
    public getAllStorage(): Map<string, FileStorageInfo> {
        return new Map(this.storage);
    }

    /**
     * Get or create a namespace path for the given UserDataNamespace enum
     * This is idempotent - same enum always returns the same path
     * @param namespace The predefined namespace enum value
     * @returns Full path to the namespace directory
     */
    public getNamespacePath(namespace: UserDataNamespace): string {
        const namespaceId = `ns_${namespace}`;
        const namespacePath = path.join(this.app.getUserDataDir(), namespace);

        // Cache namespace info for cleanup purposes
        if (!this.namespaces.has(namespaceId)) {
            this.namespaces.set(namespaceId, {
                id: namespaceId,
                name: namespace,
                path: namespacePath
            });

            // Ensure directory exists
            fs.mkdir(namespacePath, { recursive: true }).catch(error => {
                this.app.logger.error(`Failed to create namespace directory ${namespacePath}:`, error);
            });
        }

        return namespacePath;
    }

    /**
     * List all active namespaces
     * @returns Array of namespace info
     */
    public getNamespaces(): StorageNamespaceInfo[] {
        return Array.from(this.namespaces.values());
    }

    /**
     * Remove a namespace and its directory
     * @param namespace The namespace enum value
     * @returns true if removed successfully, false otherwise
     */
    public async removeNamespace(namespace: UserDataNamespace): Promise<boolean> {
        const namespacePath = this.getNamespacePath(namespace);
        const namespaceId = `ns_${namespace}`;

        try {
            await fs.rm(namespacePath, { recursive: true, force: true });
            this.namespaces.delete(namespaceId);
            return true;
        } catch (error) {
            this.app.logger.error(`Failed to remove namespace ${namespace}:`, error);
            return false;
        }
    }

    /**
     * Create a new PersistentState instance for the given namespace
     * @param namespace The namespace enum value
     * @param name Database name (without extension)
     * @returns PersistentState instance
     */
    public createState<T extends Record<string, any>>(namespace: UserDataNamespace, name: string, defaults: T): PersistentState<T> {
        const dbPath = path.join(this.getNamespacePath(namespace), name);
        const config: PersistentStateConfig<T> = {
            dbPath,
            defaults
        };

        return new PersistentState(config);
    }

    /**
     * Cleanup all storage entries and namespaces
     */
    public cleanupAll(): void {
        this.storage.clear();
        this.runtimeFileSystemGrants.clear();
        this.resolvedGrantRoots.clear();
        for (const stopAccessingList of this.runtimeSecurityScopedResourceStops.values()) {
            this.stopSecurityScopedResources(stopAccessingList);
        }
        this.runtimeSecurityScopedResourceStops.clear();
        this.stopSecurityScopedResources(this.sessionSecurityScopedResourceStops);
        this.sessionSecurityScopedResourceStops = [];
        this.securityScopedBookmarkGrants = [];
        this.assetTransferOffers.clear();
        this.namespaces.clear();
    }

    private rememberSecurityScopedBookmark(fsPath: string, recursive: boolean, securityScopedBookmark?: string): void {
        if (!securityScopedBookmark) {
            return;
        }

        const bookmarkGrant: SecurityScopedBookmarkGrant = {
            path: path.resolve(fsPath),
            recursive,
            bookmark: securityScopedBookmark,
        };
        this.securityScopedBookmarkGrants = [
            bookmarkGrant,
            ...this.securityScopedBookmarkGrants.filter(grant => grant.path !== bookmarkGrant.path || grant.bookmark !== bookmarkGrant.bookmark),
        ];
    }

    private startSecurityScopedResource(
        window: AppWindow,
        fsPath: string,
        securityScopedBookmark: string | undefined,
        lifetime: SecurityScopedResourceLifetime,
    ): void {
        if (!securityScopedBookmark) {
            return;
        }

        try {
            const stopAccessing = electronApp.startAccessingSecurityScopedResource(securityScopedBookmark);
            if (lifetime === "session") {
                this.sessionSecurityScopedResourceStops.push(() => stopAccessing());
            } else {
                const key = this.getWindowStorageKey(window);
                const stops = this.runtimeSecurityScopedResourceStops.get(key) ?? [];
                stops.push(() => stopAccessing());
                this.runtimeSecurityScopedResourceStops.set(key, stops);
            }
        } catch (error) {
            this.app.logger.warn(`Failed to start accessing security scoped resource for ${fsPath}:`, error);
        }
    }

    private stopSecurityScopedResources(stopAccessingList: Array<() => void>): void {
        for (const stopAccessing of stopAccessingList) {
            try {
                stopAccessing();
            } catch (error) {
                this.app.logger.warn("Failed to stop accessing security scoped resource:", error);
            }
        }
    }

    private getFileSystemGrants(window: AppWindow, mode: FileSystemAccessMode): FileSystemGrant[] {
        return [
            ...getDeclaredFileSystemGrants(window, mode),
            ...(this.runtimeFileSystemGrants.get(this.getWindowStorageKey(window)) ?? []).filter(grant => grant.mode === mode),
        ];
    }

    private getWindowStorageKey(window: AppWindow): number {
        const cached = this.windowStorageKeys.get(window);
        if (cached !== undefined) {
            return cached;
        }
        const key = window.getWebContents().id;
        this.windowStorageKeys.set(window, key);
        return key;
    }

    /** See {@link StorageManager.getResolvedProtectedStorageRoots}. */
    private resolvedProtectedStorageRoots: Promise<string[]> | null = null;

    /**
     * The grant roots with their symlinks followed, keyed by the path the grant was written with.
     *
     * Same argument as {@link resolvedProtectedStorageRoots}, and the same measurement: an
     * authorization walks the window's grants and resolves each one, and an authorization happens
     * per path - so minting the read grants for a library of 1,653 assets asked the filesystem for
     * the same two or three real paths several thousand times. Measured 2026-09-04 on Windows, that
     * pass was 3.0s of a 6.9s Dev Mode boot, and 75s of summed authorization across the pool.
     *
     * Dropped whenever the grant set changes, which is the event that can introduce a path this
     * has never resolved. A grant whose own directory is replaced by a link to somewhere else while
     * the grant stands is out of scope here exactly as it is for the protected roots: the answer is
     * about what the window was allowed to reach, and that decision was made when the grant was.
     */
    private readonly resolvedGrantRoots = new Map<string, Promise<string>>();

    /** {@link resolvedGrantRoots}, filled on the first authorization that needs this root. */
    private resolveGrantRoot(grantPath: string): Promise<string> {
        const cached = this.resolvedGrantRoots.get(grantPath);
        if (cached) {
            return cached;
        }
        const pending = this.resolvePathForAuthorization(grantPath);
        this.resolvedGrantRoots.set(grantPath, pending);
        return pending;
    }

    private async resolvePathForAuthorization(fsPath: string): Promise<string> {
        return resolvePhysicalPath(fsPath);
    }

    private async isProtectedStoragePath(target: string): Promise<boolean> {
        for (const root of await this.getResolvedProtectedStorageRoots()) {
            if (this.isSameOrChild(target, root)) {
                return true;
            }
        }
        return false;
    }

    /**
     * The protected storage roots with their symlinks followed, resolved once for the process.
     *
     * They are four fixed directories - three user-data namespaces and the built-in plugin folder
     * - decided at startup, created by Studio, and the same for as long as it runs. Every
     * authorization used to walk all four again, and an authorization happens per path: minting
     * the read grants for a project's asset library asked for those same four real paths several
     * thousand times, which MEASURED as most of the 1.6s a 954-asset Dev Mode boot spent in
     * authorization.
     *
     * The path being asked *about* is still resolved on every single call. That is the check that
     * catches a symlink pointing somewhere it should not, and nothing a caller supplies is
     * remembered here.
     */
    private async getResolvedProtectedStorageRoots(): Promise<string[]> {
        if (!this.resolvedProtectedStorageRoots) {
            this.resolvedProtectedStorageRoots = Promise.all(
                this.getProtectedStorageRoots().map(root => this.resolvePathForAuthorization(root)),
            );
        }
        return this.resolvedProtectedStorageRoots;
    }

    private getProtectedStorageRoots(): string[] {
        return [
            path.join(this.app.getUserDataDir(), UserDataNamespace.Authorization),
            path.join(this.app.getUserDataDir(), UserDataNamespace.Plugins),
            // Signing credentials: sealed passwords and imported private keys.
            // Reachable only through the signing IPC surface, which never hands
            // back a secret - the file-system facade must not be a way around it.
            path.join(this.app.getUserDataDir(), UserDataNamespace.Signing),
            // Every plugin's own documents. Reachable only through `storage.use`, which hands a
            // plugin its own directory and nobody else's - a file-system grant over this root
            // would be a way around that.
            path.join(this.app.getUserDataDir(), UserDataNamespace.PluginStorage),
            this.app.getBuiltInPluginsDir(),
        ];
    }

    private isSameOrChild(target: string, root: string): boolean {
        const relativePath = path.relative(root, target);
        return relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath));
    }
}

