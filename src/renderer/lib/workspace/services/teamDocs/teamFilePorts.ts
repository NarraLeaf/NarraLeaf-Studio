import { collectTransfer, listTransfers, offerTransfer, resumeTransfers, teamTransfer } from "@/lib/team/teamTransfer";
import { isVersioned } from "@shared/vcs/workingSet";
import { ASSET_CONTENT_ROOT, isTeamFilePath } from "@shared/authority/project";
import { FsRejectErrorCode } from "@shared/types/os";
import { BaseFileSystemService } from "../core/FileSystem";
import { Services, type WorkspaceContext } from "../services";
import { flushPendingSaves } from "../autosave/flushPendingSaves";
import { WorkspaceReloadService } from "../core/WorkspaceReloadService";
import type { TeamFilePorts } from "./teamFileSync";
import { ProjectNameConvention, isValidAssetStorageId } from "../../project/nameConvention";
import type { AssetsService } from "../core/AssetsService";
import { AssetType } from "../assets/assetTypes";
import type { Asset } from "../assets/types";

/** Where a window keeps the files it is carrying up or down, inside the project's own state folder. */
const SCRATCH = ".nlstudio/team";
/** Folders that hold no file that travels whole, skipped when only those are looked for. */
const NOT_WHOLE = [ASSET_CONTENT_ROOT, "editor/story/stories"];
/** How long a file coming down from the server may take before it is given up on. */
const COLLECT_TIMEOUT_MS = 10 * 60_000;
/** How often a file going up is asked after, to clear its copy once the server has all of it. */
const SENT_CHECK_MS = 5_000;
/**
 * What a transfer is called: the UUID a Studio mints for one (`crypto.randomUUID()`), and nothing
 * else. The name of a file coming down arrives in an operation the server sent and becomes a file
 * name here, so it is held to that shape before it is joined to a path - `../../../.git/hooks/x`
 * would otherwise have its folders made inside the project before anything refused it.
 */
const TRANSFER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Where a transfer's bytes wait, or null for a name that is not a transfer's. */
export function teamScratchPath(box: "inbox" | "outbox", transferId: string): string | null {
    return TRANSFER_ID.test(transferId) ? `${SCRATCH}/${box}/${transferId}` : null;
}

/**
 * Where bytes put aside under `name` are kept, or null for a name that is not one: a SHA-256 in
 * lowercase hex, which is what an asset's record states for its content. The name comes out of a
 * document another machine can have written, and becomes a file name here.
 */
export function teamKeptPath(name: string): string | null {
    return /^[0-9a-f]{64}$/.test(name) ? `${SCRATCH}/kept/${name}` : null;
}

/**
 * The disk of one workspace, as {@link TeamFilePorts}: the project folder, the editors' savers and
 * re-reading, and the server's blob store for files too large to travel inline.
 *
 * ⚠ **The paths handed to this are another machine's to choose**, and this is the last thing
 * between one of them and the disk. Whoever calls asks `isTeamFilePath` first and reports a path
 * that fails it; `write` and `remove` ask again and throw, so a caller that forgot writes nothing.
 * `read` answers that nothing is there for a path outside the working set, which is where a path
 * that climbs out of the project is too.
 */
export function createTeamFilePorts(ctx: WorkspaceContext, target: { remoteOrigin: string; project: string }): TeamFilePorts {
    const root = ctx.project.getConfig().projectPath.replace(/[\\/]+$/, "");
    const absolute = (path: string) => `${root}/${path}`;
    const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
    const relativeOf = (path: string): string | null => {
        const normalized = path.split("\\").join("/");
        const base = root.split("\\").join("/");
        const folded = separator === "\\";
        const inside = folded ? normalized.toLowerCase().startsWith(`${base.toLowerCase()}/`) : normalized.startsWith(`${base}/`);
        return inside ? normalized.slice(base.length + 1) : null;
    };
    // The last check before the disk, whoever asked: this port changes the files the project
    // shares and no others, so a path that reached it some other way is a fault, not a write.
    const shared = (path: string): string => {
        if (!isTeamFilePath(path)) {
            throw new Error(`Not a file this project shares: ${JSON.stringify(path)}`);
        }
        return path;
    };
    const ensureParent = async (path: string) => {
        const at = path.lastIndexOf("/");
        if (at > 0) await BaseFileSystemService.createDir(absolute(path.slice(0, at)));
    };

    return {
        list: async scope => {
            const found: string[] = [];
            const walk = async (relative: string): Promise<void> => {
                const path = relative === "" ? root : absolute(relative);
                const listed = await BaseFileSystemService.list(path);
                if (!listed.ok) throw new Error(`Could not list ${path}: ${listed.error.message}`);
                for (const entry of listed.data) {
                    const path = relative === "" ? entry.fileName : `${relative}/${entry.fileName}`;
                    if (!isVersioned(path)) continue;
                    if (entry.type === "directory") {
                        if (scope === "whole" && NOT_WHOLE.some(skip => path === skip)) continue;
                        await walk(path);
                    } else {
                        found.push(path);
                    }
                }
            };
            await walk("");
            return found.sort();
        },
        read: async path => {
            // What `list` above would never have named: a path with `..` in it, or one into the
            // folders the working set leaves out - Studio's own state among them.
            if (!isVersioned(path)) return null;
            const read = await BaseFileSystemService.readRaw(absolute(path));
            if (read.ok) return read.data;
            if (read.error.code === FsRejectErrorCode.NOT_FOUND) return null;
            throw new Error(`Could not read ${absolute(path)}: ${read.error.message}`);
        },
        write: async (path, bytes) => {
            await ensureParent(shared(path));
            const written = await BaseFileSystemService.writeRaw(absolute(path), bytes);
            if (!written.ok) throw new Error(written.error.message);
        },
        remove: async path => {
            await BaseFileSystemService.deleteFile(absolute(shared(path)));
        },
        flush: async () => {
            const result = await flushPendingSaves(ctx);
            if (!result.flushed) {
                throw new Error("Pending changes could not be saved before applying Team files");
            }
        },
        reload: async () => {
            await ctx.services.get<WorkspaceReloadService>(Services.WorkspaceReload).reload("external");
        },
        digest: async bytes => {
            const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
            return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
        },
        offer: async (path, bytes) => {
            const transferId = globalThis.crypto.randomUUID();
            const scratch = teamScratchPath("outbox", transferId);
            if (scratch === null) return null;
            await ensureParent(scratch);
            const written = await BaseFileSystemService.writeRaw(absolute(scratch), bytes);
            if (!written.ok) return null;
            const answered = await offerTransfer({ ...target, transferId, label: path, source: absolute(scratch) });
            if (!answered.ok || answered.kind !== "offered") {
                await BaseFileSystemService.deleteFile(absolute(scratch));
                return null;
            }
            void clearOnceSent(transferId, absolute(scratch)).catch(() => undefined);
            return { transferId, digest: answered.digest, size: answered.size };
        },
        collect: async (path, transfer) => {
            const scratch = teamScratchPath("inbox", transfer.transferId);
            if (scratch === null) {
                console.warn(`[Team] ${JSON.stringify(transfer.transferId)} is not a transfer's name, so ${path} was not collected`);
                return null;
            }
            await ensureParent(scratch);
            const started = await collectTransfer({ ...target, ...transfer, label: path, destination: absolute(scratch) });
            if (!started.ok) return null;
            const deadline = Date.now() + COLLECT_TIMEOUT_MS;
            while (Date.now() < deadline) {
                const view = (await listTransfers()).find(entry => entry.transferId === transfer.transferId);
                if (view?.state === "failed") return null;
                if (view === undefined || view.state === "done") {
                    const read = await BaseFileSystemService.readRaw(absolute(scratch));
                    if (read.ok && read.data.length === transfer.size) {
                        await BaseFileSystemService.deleteFile(absolute(scratch));
                        return read.data;
                    }
                    if (view?.state === "done") return null;
                }
                await new Promise(resolve => setTimeout(resolve, 500));
            }
            return null;
        },
        missingAssets: async () => {
            const assets = Object.values(ctx.services.get<AssetsService>(Services.Assets).getAssets())
                .flatMap(ofType => Object.values(ofType) as Asset[]);
            // One call for the whole folder: asking after each asset would be a round trip apiece.
            const measured = await BaseFileSystemService.directorySize(absolute("assets"));
            if (!measured.ok) return [];
            return missingAssetPaths(assets, Object.keys(measured.data.bytesByRelativePath));
        },
        keepAside: async (name, bytes) => {
            const kept = teamKeptPath(name);
            if (kept === null) return;
            await ensureParent(kept);
            const written = await BaseFileSystemService.writeRaw(absolute(kept), bytes);
            if (!written.ok) throw new Error(written.error.message);
        },
        readAside: async name => {
            const kept = teamKeptPath(name);
            if (kept === null) return null;
            const read = await BaseFileSystemService.readRaw(absolute(kept));
            return read.ok ? read.data : null;
        },
        sweepAside: async keep => {
            const folder = absolute(`${SCRATCH}/kept`);
            const listed = await BaseFileSystemService.list(folder);
            if (!listed.ok) return;
            for (const entry of listed.data) {
                if (entry.type !== "directory" && !keep.has(entry.fileName)) await BaseFileSystemService.deleteFile(`${folder}/${entry.fileName}`);
            }
        },
        observe: listener => BaseFileSystemService.observeWrites(outcome => {
            if (!outcome.ok) return;
            const path = relativeOf(outcome.path);
            if (path !== null) listener(path);
        }),
    };
}

/** The content files `assets` name that are not among `present`, the files under `assets/`. */
export function missingAssetPaths(assets: readonly Pick<Asset, "id" | "type">[], present: readonly string[]): string[] {
    const files = new Set(present);
    return assets.flatMap(asset => {
        // A model is a folder of files, which its id does not name one by one.
        if (asset.type === AssetType.Model || !isValidAssetStorageId(asset.id)) return [];
        const path = ProjectNameConvention.AssetsDataShard(asset.id).join("/");
        return files.has(path.slice("assets/".length)) ? [] : [path];
    });
}

/**
 * Remove a sent file's copy once the server has every byte. One whose sending stops short keeps its
 * copy: {@link resumeTeamTransfers} goes on from it.
 */
async function clearOnceSent(transferId: string, scratch: string): Promise<void> {
    for (;;) {
        await new Promise(resolve => setTimeout(resolve, SENT_CHECK_MS));
        const view = (await listTransfers()).find(entry => entry.transferId === transferId);
        if (view === undefined || view.state === "failed") return;
        if (view.state === "done") {
            await BaseFileSystemService.deleteFile(scratch);
            return;
        }
    }
}

/**
 * Go on with the files an earlier window of this project left half-carried - an effect naming one is
 * already in everybody's log, and nobody else has its bytes - and clear the copies nothing carries
 * any more.
 */
export async function resumeTeamTransfers(ctx: WorkspaceContext, target: { remoteOrigin: string; project: string }): Promise<void> {
    const outbox = `${ctx.project.getConfig().projectPath.replace(/[\\/]+$/, "")}/${SCRATCH}/outbox`;
    const listed = await BaseFileSystemService.list(outbox);
    const status = await teamTransfer({ action: "status" });
    if (listed.ok && status.ok && status.kind === "transfers") {
        const carried = new Set(status.transfers.filter(entry => entry.state !== "done").map(entry => entry.transferId));
        for (const entry of listed.data) {
            if (entry.type !== "directory" && !carried.has(entry.fileName)) {
                await BaseFileSystemService.deleteFile(`${outbox}/${entry.fileName}`);
            }
        }
    }
    await resumeTransfers(target.remoteOrigin, target.project);
}
