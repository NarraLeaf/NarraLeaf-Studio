import { beforeEach, describe, expect, it, vi } from "vitest";
import { FsRejectErrorCode } from "@shared/types/os";
import { AssetsService } from "./AssetsService";
import { AssetOrderManager } from "../assets/mgr/AssetOrderManager";
import { AssetsMetadataManager } from "../assets/mgr/AssetsMetadataManager";
import { GroupAssetsManager } from "../assets/mgr/GroupAssetsManager";
import { AssetCategory, AssetType } from "../assets/assetTypes";
import { AssetSource, type Asset, type AssetGroup, type AssetGroupMap, type AssetsMap } from "../assets/types";
import { HistoryService } from "../history/HistoryService";
import { projectHistoryScope } from "../history/historyScopes";
import { Services } from "../services";
import type { ReferenceIndexResult } from "../references/referenceModel";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

/**
 * A filesystem just real enough for the undo trash: files are keys, directories are prefixes.
 *
 * Deleting an asset now *moves* its payload rather than unlinking it, so "did the bytes survive"
 * is a question these tests have to be able to ask.
 */
const fakeDisk = new Map<string, string>();
const ok = <T>(data: T) => ({ success: true as const, data: { ok: true as const, data } });
/** Set to make the next copies fail the way a full disk does. */
let copyRefusal: string | null = null;
const copyFailed = () => ({ success: true as const, data: { ok: false as const, error: { code: copyRefusal, message: "refused" } } });

vi.mock("@/lib/app/privilegedFacade", () => ({
    appPrivilegedFacade: {
        fs: {
            isFileExists: async (path: string) => ok(fakeDisk.has(path)),
            isDirExists: async (path: string) => ok([...fakeDisk.keys()].some(key => key.startsWith(path))),
            createDir: async () => ok(undefined),
            deleteFile: async (path: string) => { fakeDisk.delete(path); return ok(undefined); },
            deleteDir: async (path: string) => {
                [...fakeDisk.keys()].filter(key => key.startsWith(path)).forEach(key => fakeDisk.delete(key));
                return ok(undefined);
            },
            copyFile: async (src: string, dest: string) => {
                if (copyRefusal) return copyFailed();
                const value = fakeDisk.get(src);
                if (value === undefined) return { success: true as const, data: { ok: false as const, error: { code: "NOT_FOUND" } } };
                fakeDisk.set(dest, value);
                return ok(undefined);
            },
            copyDir: async (src: string, dest: string) => {
                if (copyRefusal) return copyFailed();
                for (const key of [...fakeDisk.keys()].filter(k => k.startsWith(src))) {
                    fakeDisk.set(dest + key.slice(src.length), fakeDisk.get(key)!);
                }
                return ok(undefined);
            },
            moveFile: async (src: string, dest: string) => {
                const value = fakeDisk.get(src);
                if (value === undefined) return { success: true as const, data: { ok: false as const } };
                fakeDisk.delete(src);
                fakeDisk.set(dest, value);
                return ok(undefined);
            },
            moveDir: async (src: string, dest: string) => {
                for (const key of [...fakeDisk.keys()].filter(k => k.startsWith(src))) {
                    fakeDisk.set(dest + key.slice(src.length), fakeDisk.get(key)!);
                    fakeDisk.delete(key);
                }
                return ok(undefined);
            },
        },
    },
}));

/**
 * The asset write path had no coverage at all before this file, which is how the two defects this
 * suite pins could exist: a replacement that never moved the hash or dropped the thumbnail, and a
 * delete guard that lived in a React hook and so was skipped by every other caller.
 *
 * These are seam tests, not filesystem tests — the bytes are somebody else's problem. What is
 * asserted here is the order the service does things in, and that nothing can reach a delete without
 * passing the reference check first.
 */

function emptyAssetsMap(): AssetsMap {
    return {
        [AssetType.Image]: {},
        [AssetType.Audio]: {},
        [AssetType.Video]: {},
        [AssetType.JSON]: {},
        [AssetType.Font]: {},
        [AssetType.Model]: {},
        [AssetType.Other]: {},
    };
}

function emptyGroupMap(): AssetGroupMap {
    return {
        [AssetCategory.Image]: {},
        [AssetCategory.Media]: {},
        [AssetCategory.Data]: {},
        [AssetCategory.Font]: {},
        [AssetCategory.Model]: {},
        [AssetCategory.Other]: {},
    };
}

function imageGroup(id: string, parentGroupId?: string): AssetGroup {
    return { id, name: id, category: AssetCategory.Image, parentGroupId, createdAt: 0, updatedAt: 0 };
}

/** A row of a type no picture-shaped gap can be hiding, for the scoping cases. */
function audioAsset(id: string): Asset<AssetType.Audio, AssetSource.Local> {
    return {
        id,
        type: AssetType.Audio,
        name: `${id}.mp3`,
        hash: `hash-${id}`,
        ext: "mp3",
        source: AssetSource.Local,
        meta: {},
        tags: [],
        description: "",
    } as unknown as Asset<AssetType.Audio, AssetSource.Local>;
}

function imageAsset(id: string, overrides: Partial<Asset<AssetType.Image, AssetSource.Local>> = {}): Asset<AssetType.Image, AssetSource.Local> {
    return {
        id,
        type: AssetType.Image,
        name: `${id}.png`,
        hash: `hash-${id}`,
        ext: "png",
        source: AssetSource.Local,
        meta: {},
        tags: [],
        description: "",
        ...overrides,
    };
}

interface HarnessOptions {
    /** `assetId → reference labels`. Anything listed here counts as "still in use". */
    references?: Record<string, string[]>;
    /** Simulate a reference index that cannot answer (unbuilt, or the service is missing). */
    referenceLookup?: "ok" | "throws" | "missing";
    /** Simulate an index that answered but does not cover the whole project. */
    assetIndex?: ReferenceIndexResult;
    groups?: AssetGroup[];
    /** Answers whether the next shard write is refused; every write succeeds when absent. */
    refuseWrite?: (path: string) => boolean;
    /** Every shard path written, in order. */
    written?: string[];
    /** Every notification the service showed. */
    notifications?: unknown[];
}

function createHarness(assets: Asset[], options: HarnessOptions = {}) {
    const calls: string[] = [];
    const metadata = emptyAssetsMap();
    for (const asset of assets) {
        // Filed under its own type, so a case about one asset kind is not silently a case about
        // another - which is what the coverage-scoping cases below turn on.
        (metadata[asset.type] as Record<string, unknown>)[asset.id] = asset;
    }
    const groupMap = emptyGroupMap();
    for (const group of options.groups ?? []) {
        groupMap[AssetCategory.Image][group.id] = group;
    }

    const referenceService = {
        async ensureReady() {
            if (options.referenceLookup === "throws") {
                throw new Error("index build failed");
            }
        },
        async flushPendingRebuilds() { },
        getReferencesForAll(ids: readonly string[]) {
            const result = new Map<string, unknown[]>();
            for (const id of ids) {
                const labels = options.references?.[id];
                if (labels?.length) {
                    result.set(id, labels.map(label => ({ id: `${id}:${label}`, kind: "story", label })));
                }
            }
            return result;
        },
        // The guard reads coverage as well as references. Complete unless a case says otherwise:
        // an incomplete index refuses every delete, which is a different test.
        getIndexResult() {
            return options.assetIndex ?? { complete: true, gaps: [] };
        },
    };

    const historyService = new HistoryService();
    const context = {
        // Mirrors Porject.resolve, which flattens the convention arrays and joins every segment.
        // A stub that returned only the first argument collapsed every trash slot onto one path,
        // so two files deleted together overwrote each other.
        project: {
            resolve: (...parts: (string | string[])[]) =>
                parts.flatMap(part => (Array.isArray(part) ? part : [part])).join("/").replace(/\/+/g, "/"),
        },
        services: {
            get(serviceId: Services) {
                if (serviceId === Services.FileSystem) {
                    return {
                        writeFileNoFollow: async (path: string) => {
                            options.written?.push(path);
                            return options.refuseWrite?.(path)
                                ? { ok: false, error: { code: "EACCES", message: "refused" } }
                                : { ok: true, data: undefined };
                        },
                        writeFileNoFollowOrCreate: async () => ({ ok: true, data: undefined }),
                        write: async () => ({ ok: true, data: undefined }),
                    };
                }
                if (serviceId === Services.Reference) {
                    if (options.referenceLookup === "missing") {
                        throw new Error("Reference service is not registered");
                    }
                    return referenceService;
                }
                if (serviceId === Services.UI && options.notifications) {
                    return { notifications: { show: (notice: unknown) => options.notifications!.push(notice) } };
                }
                if (serviceId === Services.History) {
                    // Deleting an asset records an undo step; the guard tests only care that the
                    // delete happened, so a real stack with nothing reading it is enough.
                    return historyService;
                }
                throw new Error(`Unexpected service ${serviceId}`);
            },
        },
    };

    const service = new AssetsService();
    historyService.setContext(context as any);
    service.setContext(context as any);

    const metadataManager = new AssetsMetadataManager(service, context as any);
    metadataManager.assetsMetadata = metadata;

    const localAssetsManager = {
        async writeAssetContentFromPath(asset: Asset, sourcePath: string) {
            calls.push("write-bytes");
            // The bytes move too when the source is on the fake disk, which is what a replacement
            // that has to be taken back is asked about; the hash then follows the bytes, as it does.
            const bytes = fakeDisk.get(sourcePath);
            if (bytes !== undefined) {
                fakeDisk.set(`assets/content/${asset.id}`, bytes);
            }
            return {
                success: true as const,
                data: {
                    hash: bytes !== undefined ? `hash-of-bytes:${bytes}` : `hash-of:${sourcePath}`,
                    ext: sourcePath.split(".").pop()?.toLowerCase(),
                },
            };
        },
        getLocalAssetPath(assetId: string) {
            return `assets/content/${assetId}`;
        },
        async deleteAsset(asset: Asset, deleteOptions?: { keepPayload?: boolean }) {
            calls.push(`delete-asset:${asset.id}`);
            if (!deleteOptions?.keepPayload) {
                fakeDisk.delete(`assets/content/${asset.id}`);
            }
            delete metadata[asset.type][asset.id];
            service.getEvents().emit("deleted", asset);
            return { success: true as const, data: undefined };
        },
    };

    // The real group manager, because the cascade is the thing being tested: it deletes contained
    // assets one at a time through `AssetsService.deleteAsset`, which is where the guard now sits.
    const groupAssetsManager = new GroupAssetsManager(service, context as any);
    groupAssetsManager.assetsGroups = groupMap;

    (service as any).assetsMetadataManager = metadataManager;
    (service as any).localAssetsManager = localAssetsManager;
    (service as any).groupAssetsManager = groupAssetsManager;
    (service as any).assetOrderManager = new AssetOrderManager(context as any);

    vi.spyOn(service, "clearThumbnailCache").mockImplementation(async (assetId?: string) => {
        calls.push(`clear-thumbnail:${assetId}`);
    });

    service.getEvents().on("updated", asset => calls.push(`updated:${asset.id}`));

    return { service, metadata, groupMap, calls, history: historyService };
}

/** Put an asset's bytes on the fake disk where the trash expects to find them. */
function seedPayload(assetId: string, bytes = `bytes-of-${assetId}`) {
    fakeDisk.set(`assets/content/${assetId}`, bytes);
}

describe("AssetsService.replaceAssetContent", () => {
    it("moves the hash, drops the thumbnail before announcing, and keeps the id", async () => {
        const asset = imageAsset("asset-1");
        const { service, metadata, calls } = createHarness([asset]);

        const result = await service.replaceAssetContent(asset, "C:/incoming/new-room.png");

        expect(result.success).toBe(true);
        // The id is the whole point of replacing: every reference stores it, so nothing relinks.
        expect(result.success && result.data?.id).toBe("asset-1");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-of:C:/incoming/new-room.png");
        expect(metadata[AssetType.Image]["asset-1"].hash).not.toBe("hash-asset-1");

        // Order matters: a subscriber woken before the thumbnail PNG is gone re-reads the old one.
        expect(calls).toEqual([
            "write-bytes",
            "clear-thumbnail:asset-1",
            "updated:asset-1",
        ]);
    });

    it("follows the new file's extension and keeps the display name unique", async () => {
        const asset = imageAsset("asset-1", { name: "room.png" });
        const sibling = imageAsset("asset-2", { name: "room.jpg", ext: "jpg" });
        const { service, metadata } = createHarness([asset, sibling]);

        await service.replaceAssetContent(asset, "C:/incoming/room.JPG");

        expect(metadata[AssetType.Image]["asset-1"].ext).toBe("jpg");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room-1.jpg");
        expect(metadata[AssetType.Image]["asset-2"].name).toBe("room.jpg");
    });

    it("refuses remote assets, which have no local file to overwrite", async () => {
        const asset = imageAsset("asset-1");
        const { service, calls } = createHarness([asset]);

        const remote = { ...asset, source: AssetSource.Remote } as unknown as Asset<AssetType.Image>;
        const result = await service.replaceAssetContent(remote, "C:/incoming/new-room.png");

        expect(result.success).toBe(false);
        expect(calls).toEqual([]);
    });
});

describe("AssetsService delete guard", () => {
    it("refuses to delete a referenced asset", async () => {
        const asset = imageAsset("asset-1", { name: "room.jpg" });
        const { service, metadata, calls } = createHarness([asset], {
            references: { "asset-1": ["First Day"] },
        });

        const result = await service.deleteAsset(asset);

        expect(result.success).toBe(false);
        expect(result.success === false && result.error).toContain("room.jpg");
        expect(calls).toEqual([]);
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
    });

    it("lets an author who has been shown the references through", async () => {
        const asset = imageAsset("asset-1");
        const { service, metadata, calls } = createHarness([asset], {
            references: { "asset-1": ["First Day"] },
        });

        const result = await service.deleteAsset(asset, { allowReferenced: true });

        expect(result.success).toBe(true);
        expect(calls).toEqual(["delete-asset:asset-1", "clear-thumbnail:asset-1"]);
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
    });

    it("deletes an unreferenced asset without asking anyone", async () => {
        const asset = imageAsset("asset-1");
        const { service, metadata } = createHarness([asset]);

        const result = await service.deleteAsset(asset);

        expect(result.success).toBe(true);
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
    });

    it("refuses when the reference index cannot answer, rather than reading silence as consent", async () => {
        const asset = imageAsset("asset-1");
        const { service, metadata } = createHarness([asset], { referenceLookup: "throws" });

        const result = await service.deleteAsset(asset);

        expect(result.success).toBe(false);
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();

        const missing = createHarness([imageAsset("asset-2")], { referenceLookup: "missing" });
        expect((await missing.service.deleteAsset(imageAsset("asset-2"))).success).toBe(false);
    });

    it("refuses when the index answered but does not cover the whole project", async () => {
        // The index has no reference to this asset, and would have deleted it a moment ago. What
        // stops it is that somewhere in the project a picture is in use under a name the index
        // could not read, and this asset is a candidate for being that picture.
        const asset = imageAsset("asset-1");
        const { service, metadata } = createHarness([asset], {
            assetIndex: {
                complete: false,
                gaps: [{ reason: "hashUrlUnresolved", slice: "ui", location: "Title Screen.backgroundImage" }],
            },
        });

        const result = await service.deleteAsset(asset);

        expect(result.success).toBe(false);
        // The refusal names where coverage stopped, so the author has somewhere to go.
        expect(result.error).toContain("Title Screen.backgroundImage");
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
    });

    it("lets an unrelated asset through a gap that can only be hiding a picture", async () => {
        // The other end of the same rule. A widget with an unreadable picture says nothing about
        // whether a sound is used, and holding it against every asset would leave one pasted URL
        // able to put the whole library beyond deleting for the rest of the project's life.
        const sound = audioAsset("asset-1");
        const { service, metadata } = createHarness([sound], {
            assetIndex: {
                complete: false,
                gaps: [{ reason: "hashUrlUnresolved", slice: "ui", location: "Title Screen.backgroundImage", affects: ["image"] }],
            },
        });

        const result = await service.deleteAsset(sound);

        expect(result.success).toBe(true);
        expect(metadata[AssetType.Audio]["asset-1"]).toBeUndefined();
    });

    it("holds a gap that names no kinds against every asset", async () => {
        // An unread story can hold a use of anything, so it narrows nothing.
        const sound = audioAsset("asset-1");
        const { service, metadata } = createHarness([sound], {
            assetIndex: {
                complete: false,
                gaps: [{ reason: "documentUnreadable", slice: "story", location: "Main Story" }],
            },
        });

        expect((await service.deleteAsset(sound)).success).toBe(false);
        expect(metadata[AssetType.Audio]["asset-1"]).toBeDefined();
    });

    it("still deletes on the author's say-so when the index is incomplete", async () => {
        // The guard warns and defers; it does not take the decision away. A caller that has shown
        // the author what it knows may go ahead, exactly as it may over a live reference.
        const asset = imageAsset("asset-1");
        const { service, metadata } = createHarness([asset], {
            assetIndex: { complete: false, gaps: [{ reason: "indexNotBuilt" }] },
        });

        const result = await service.deleteAsset(asset, { allowReferenced: true });

        expect(result.success).toBe(true);
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
    });

    /**
     * The bypass this closes: deleting a *group* used to walk its contents straight
     * into `deleteAsset` without ever consulting the index, because the check lived in the panel's
     * hook. A folder of referenced backgrounds went quietly.
     */
    it("blocks a group cascade whose contents are still referenced, before deleting anything", async () => {
        const kept = imageAsset("asset-1", { name: "room.jpg", groupId: "group-a" });
        const alsoKept = imageAsset("asset-2", { name: "hall.jpg", groupId: "group-a" });
        const { service, metadata, groupMap, calls } = createHarness([kept, alsoKept], {
            groups: [imageGroup("group-a")],
            references: { "asset-2": ["First Day"] },
        });

        const result = await service.deleteGroup(AssetCategory.Image, "group-a", true);

        expect(result.success).toBe(false);
        expect(result.success === false && result.error).toContain("hall.jpg");
        // Nothing was removed — not even the unreferenced sibling that happened to be enumerated first.
        expect(calls).toEqual([]);
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
        expect(metadata[AssetType.Image]["asset-2"]).toBeDefined();
        expect(groupMap[AssetCategory.Image]["group-a"]).toBeDefined();
    });

    it("sees references inside nested groups the cascade would reach", async () => {
        const nested = imageAsset("asset-1", { name: "sky.jpg", groupId: "group-b" });
        const { service, metadata } = createHarness([nested], {
            groups: [imageGroup("group-a"), imageGroup("group-b", "group-a")],
            references: { "asset-1": ["Prologue"] },
        });

        const result = await service.deleteGroup(AssetCategory.Image, "group-a", true);

        expect(result.success).toBe(false);
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
    });

    it("deletes the whole group once the author has confirmed", async () => {
        const first = imageAsset("asset-1", { groupId: "group-a" });
        const nested = imageAsset("asset-2", { groupId: "group-b" });
        const { service, metadata, groupMap } = createHarness([first, nested], {
            groups: [imageGroup("group-a"), imageGroup("group-b", "group-a")],
            references: { "asset-2": ["Prologue"] },
        });

        const result = await service.deleteGroup(AssetCategory.Image, "group-a", true, { allowReferenced: true });

        expect(result.success).toBe(true);
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
        expect(metadata[AssetType.Image]["asset-2"]).toBeUndefined();
        expect(groupMap[AssetCategory.Image]["group-a"]).toBeUndefined();
        expect(groupMap[AssetCategory.Image]["group-b"]).toBeUndefined();
    });
});

describe("AssetsService deletion undo", () => {
    beforeEach(() => {
        fakeDisk.clear();
    });

    it("brings back the record and the bytes", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1");
        const { service, metadata, history } = createHarness([asset]);

        await service.deleteAsset(asset, { allowReferenced: true });
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
        // Moved, not unlinked - that is the whole point of the trash.
        expect(fakeDisk.get("assets/content/asset-1")).toBeUndefined();
        expect([...fakeDisk.values()]).toContain("bytes-of-asset-1");

        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(metadata[AssetType.Image]["asset-1"]?.name).toBe("asset-1.png");
        expect(fakeDisk.get("assets/content/asset-1")).toBe("bytes-of-asset-1");
    });

    it("restores the record verbatim, so the asset returns to the folder it was in", async () => {
        const asset = imageAsset("asset-1", { groupId: "group-a" });
        seedPayload("asset-1");
        const { service, metadata, history } = createHarness([asset], { groups: [imageGroup("group-a")] });

        await service.deleteAsset(asset, { allowReferenced: true });
        history.undo(projectHistoryScope());
        await history.settled();

        expect(metadata[AssetType.Image]["asset-1"]?.groupId).toBe("group-a");
    });

    it("takes a whole folder back in one step, not one per file", async () => {
        const a = imageAsset("asset-1", { groupId: "group-a" });
        const b = imageAsset("asset-2", { groupId: "group-a" });
        seedPayload("asset-1");
        seedPayload("asset-2");
        const { service, metadata, groupMap, history } = createHarness([a, b], { groups: [imageGroup("group-a")] });

        await service.deleteGroup(AssetCategory.Image, "group-a", true, { allowReferenced: true });
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
        expect(metadata[AssetType.Image]["asset-2"]).toBeUndefined();
        expect(groupMap[AssetCategory.Image]["group-a"]).toBeUndefined();

        // One press, not three: the cascade is one thing the author did.
        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(history.canUndo(projectHistoryScope())).toBe(false);

        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
        expect(metadata[AssetType.Image]["asset-2"]).toBeDefined();
        expect(groupMap[AssetCategory.Image]["group-a"]?.name).toBe("group-a");
        expect(fakeDisk.get("assets/content/asset-1")).toBe("bytes-of-asset-1");
        expect(fakeDisk.get("assets/content/asset-2")).toBe("bytes-of-asset-2");
    });

    it("takes a clean-up's unused assets back in one step, and deletes none of them when one is used", async () => {
        const a = imageAsset("asset-1");
        const b = imageAsset("asset-2");
        seedPayload("asset-1");
        seedPayload("asset-2");
        const { service, metadata, history } = createHarness([a, b]);

        expect(await service.deleteUnusedAssets([a, b])).toBe(2);
        expect(Object.keys(metadata[AssetType.Image])).toEqual([]);
        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(history.canUndo(projectHistoryScope())).toBe(false);
        expect(Object.keys(metadata[AssetType.Image]).sort()).toEqual(["asset-1", "asset-2"]);
        expect(fakeDisk.get("assets/content/asset-2")).toBe("bytes-of-asset-2");

        const used = createHarness([a, b], { references: { "asset-2": ["First Day"] } });
        await expect(used.service.deleteUnusedAssets([a, b])).rejects.toThrow();
        expect(Object.keys(used.metadata[AssetType.Image]).sort()).toEqual(["asset-1", "asset-2"]);
    });

    it("restores a nested folder tree from the inside out", async () => {
        const inner = imageAsset("asset-1", { groupId: "group-child" });
        seedPayload("asset-1");
        const { service, metadata, groupMap, history } = createHarness([inner], {
            groups: [imageGroup("group-root"), imageGroup("group-child", "group-root")],
        });

        await service.deleteGroup(AssetCategory.Image, "group-root", true, { allowReferenced: true });
        expect(groupMap[AssetCategory.Image]["group-child"]).toBeUndefined();

        history.undo(projectHistoryScope());
        await history.settled();
        expect(groupMap[AssetCategory.Image]["group-root"]).toBeDefined();
        expect(groupMap[AssetCategory.Image]["group-child"]?.parentGroupId).toBe("group-root");
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
    });

    it("lets the bytes go once the entry can never run again", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1");
        const { service, history } = createHarness([asset]);

        await service.deleteAsset(asset, { allowReferenced: true });
        expect([...fakeDisk.values()]).toContain("bytes-of-asset-1");

        // A reload from disk throws every stack away; nothing can reach the payload after that.
        history.clearAll();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect([...fakeDisk.values()]).not.toContain("bytes-of-asset-1");
    });

    it("redoes a deletion, setting the bytes aside again", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1");
        const { service, metadata, history } = createHarness([asset]);

        await service.deleteAsset(asset, { allowReferenced: true });
        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("bytes-of-asset-1");

        expect(history.redo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
        // Still recoverable after a redo - not unlinked.
        expect([...fakeDisk.values()]).toContain("bytes-of-asset-1");
    });

    it("still deletes when the payload was already missing", async () => {
        const asset = imageAsset("asset-1");
        const { service, metadata, history } = createHarness([asset]);

        const result = await service.deleteAsset(asset, { allowReferenced: true });
        expect(result.success).toBe(true);
        expect(metadata[AssetType.Image]["asset-1"]).toBeUndefined();
        // The record still comes back; there were simply no bytes to bring with it.
        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(metadata[AssetType.Image]["asset-1"]).toBeDefined();
    });
});

describe("AssetsService folder paste", () => {
    it.each(["parent", "nested"])("rejects copying or moving a folder into %s before any write", async target => {
        const { service, groupMap } = createHarness([], {
            groups: [imageGroup("parent"), imageGroup("child", "parent"), imageGroup("nested", "child")],
        });
        // Stop a regression at the first write instead of letting a copy consume its own output.
        const create = vi.spyOn(service.getGroupAssetsManager(), "createGroup")
            .mockResolvedValue({ success: false, error: "unexpected write" });
        expect((await service.duplicateGroup(AssetCategory.Image, "parent", target)).success).toBe(false);
        expect(create).not.toHaveBeenCalled();
        expect((await service.moveGroupToParent(AssetCategory.Image, "parent", target)).success).toBe(false);
        expect(groupMap.image.parent.parentGroupId).toBeUndefined();

        const handle = vi.fn(() => true);
        service.setOperationSink({ handle });
        expect((await service.moveGroupToParent(AssetCategory.Image, "parent", target)).success).toBe(false);
        expect(handle).not.toHaveBeenCalled();
    });

    it("names failed copies and moves inside a folder and still copies its other children", async () => {
        const { service, groupMap } = createHarness([
            { ...imageAsset("remote", { groupId: "child" }), source: AssetSource.Remote },
            imageAsset("local", { groupId: "parent" }),
        ], { groups: [imageGroup("parent"), imageGroup("child", "parent"), imageGroup("sibling", "parent")] });
        // The new file has disappeared by the time it is filed.
        vi.spyOn(service, "duplicateAsset").mockResolvedValueOnce({ success: true, data: imageAsset("missing") });
        const result = await service.duplicateGroup(AssetCategory.Image, "parent");
        expect(result.success).toBe(false);
        expect(result.failedItems?.map(item => item.name)).toEqual(["local.png", "child/remote.png"]);
        expect(Object.values(groupMap.image).map(group => group.name)).toContain("sibling Copy");
    });
});

describe("AssetsService owed library writes", () => {
    it("keeps metadata owed when the write gate answered success without writing", async () => {
        const { service } = createHarness([imageAsset("asset-1")]);
        const write = vi.spyOn(service as any, "writeAssetsMetadata")
            .mockResolvedValue({ ok: true, data: undefined, refused: true });
        await service.transaction(() => service.markDirty(AssetType.Image));
        await expect(service.flushOwedWrites()).rejects.toThrow(/sections not written: image$/);
        expect(write).toHaveBeenCalledTimes(2);
        write.mockRestore();
        await service.flushOwedWrites();
    });

    it("waits for the in-flight order file and reports a failed retry even without metadata debt", async () => {
        const { service } = createHarness([imageAsset("asset-1")]);
        const order = service.getAssetOrderManager();
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        const write = vi.spyOn(order, "write").mockImplementation(async () => {
            await pending;
            return { ok: true, data: undefined, refused: true };
        });
        service.markOrderDirty(AssetCategory.Image);
        expect(write).toHaveBeenCalledOnce();
        const closing = service.flushOwedWrites();
        release();
        await expect(closing).rejects.toThrow(/image order/);
        expect(write).toHaveBeenCalledTimes(2);

        write.mockRestore();
        await service.flushOwedWrites();
        expect(order.getAssetIds(AssetCategory.Image)).toEqual(["asset-1"]);
    });

    it("reports an order write error after the metadata was saved", async () => {
        const { service } = createHarness([imageAsset("asset-1")]);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        try {
            vi.spyOn(service.getAssetOrderManager(), "write").mockResolvedValue({
                ok: false, error: { code: FsRejectErrorCode.PERMISSION_DENIED, message: "refused" },
            });
            await service.transaction(() => service.markDirty(AssetType.Image));
            await expect(service.flushOwedWrites()).rejects.toThrow(/sections not written: image order/);
        } finally {
            warn.mockRestore();
        }
    });

    it("writes a shard the disk refused once more when the workspace closes", async () => {
        let refusing = true;
        const written: string[] = [];
        const { service } = createHarness([imageAsset("asset-1")], { refuseWrite: () => refusing, written });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        try {
            service.markDirty(AssetType.Image);
            await vi.waitFor(() => expect(written.length).toBeGreaterThan(0));
            const attempts = written.length;

            // Still refused: the close says the library did not reach the disk rather than nothing.
            await expect(service.flushOwedWrites()).rejects.toThrow(/asset library sections not written: image/);
            expect(written.length).toBeGreaterThan(attempts);

            // The disk is back: the close pays the debt, and nothing is owed after it.
            refusing = false;
            const beforeClose = written.length;
            await service.flushOwedWrites();
            expect(written.length).toBeGreaterThan(beforeClose);
            const settled = written.length;
            await service.flushOwedWrites();
            expect(written.length).toBe(settled);
        } finally {
            warn.mockRestore();
        }
    });
});

/**
 * A replacement an operation wants undoable: the asset's bytes are copied aside first, and one step
 * on the project's stack takes the replacement back and puts it in again (`AssetLibraryChange`). What
 * the PSD re-import and the voice pickup leave behind, tested here on the library's real replace path.
 */
describe("AssetsService library changes", () => {
    beforeEach(() => {
        fakeDisk.clear();
        copyRefusal = null;
    });

    /** Replace `asset`'s bytes with `bytes` the way an undoable operation does, leaving its step. */
    async function replaceUndoably(
        service: AssetsService,
        history: HistoryService,
        asset: Asset<AssetType, AssetSource.Local>,
        bytes: string,
        source = "C:/incoming/new.png",
    ) {
        const change = service.beginLibraryChange()!;
        const kept = await change.keep([asset]);
        expect(kept.ok).toBe(true);
        fakeDisk.set(source, bytes);
        const replaced = await service.replaceAssetContent(asset, source);
        expect(replaced.success).toBe(true);
        change.replaced(asset.id);
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.importPsd" as never },
            undo: () => change.undo(),
            redo: () => change.redo(),
            dispose: () => change.dispose(),
        });
        return change;
    }

    const trashed = () => [...fakeDisk.keys()].filter(key => key.startsWith(".nlstudio/trash/"));

    it("puts the bytes it wrote over back on undo, and the new ones on redo", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        const { service, metadata, history, calls } = createHarness([asset]);

        await replaceUndoably(service, history, asset, "NEW");
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");

        calls.length = 0;
        expect(history.undo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-of-bytes:OLD");
        // Through the replace path, so every surface showing the asset refreshes as it did for the
        // replacement: the thumbnail goes, then `updated` is said.
        expect(calls).toEqual(["write-bytes", "clear-thumbnail:asset-1", "updated:asset-1"]);

        expect(history.redo(projectHistoryScope())).toBe(true);
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-of-bytes:NEW");

        // Round trip twice: each step holds the other side's bytes for the next.
        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
        // One copy held at a time, never one per step.
        expect(trashed()).toHaveLength(1);
    });

    it("brings the extension and the name back with the bytes", async () => {
        const asset = imageAsset("asset-1", { name: "room.png" });
        seedPayload("asset-1", "PNG");
        const { service, metadata, history } = createHarness([asset]);

        await replaceUndoably(service, history, asset, "JPEG", "C:/incoming/room.jpg");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room.jpg");

        history.undo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-1"].ext).toBe("png");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room.png");
    });

    it("refuses to hold anything when a copy cannot be made, so the caller writes over nothing", async () => {
        const first = imageAsset("asset-1");
        const second = imageAsset("asset-2");
        seedPayload("asset-1", "ONE");
        seedPayload("asset-2", "TWO");
        const { service } = createHarness([first, second]);

        const change = service.beginLibraryChange()!;
        copyRefusal = "NO_SPACE";
        const kept = await change.keep([first, second]);

        expect(kept).toEqual({ ok: false, name: "asset-1.png", refusal: { kind: "notKept", fsCode: "NO_SPACE" } });
        expect(trashed()).toEqual([]);
        expect(change.isEmpty()).toBe(true);
    });

    it("leaves the step where it was, writes nothing and says why when an undo cannot copy what it would overwrite", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        const notifications: unknown[] = [];
        const { service, history } = createHarness([asset], { notifications });

        await replaceUndoably(service, history, asset, "NEW");
        copyRefusal = "NO_SPACE";
        const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            history.undo(projectHistoryScope());
            await history.settled();
        } finally {
            warn.mockRestore();
        }

        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(history.canUndo(projectHistoryScope())).toBe(true);
        expect(notifications).toHaveLength(1);

        // Once the disk has room again the same step goes through.
        copyRefusal = null;
        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
    });

    it("lets the held bytes go when the step leaves the stack", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        const { service, history } = createHarness([asset]);

        await replaceUndoably(service, history, asset, "NEW");
        expect(trashed()).toHaveLength(1);

        // Pushed past the depth limit by later steps: nothing can reach the copy any more.
        history.setScopeLimit(projectHistoryScope(), 1);
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.edit" as never },
            undo: () => undefined,
            redo: () => undefined,
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(trashed()).toEqual([]);
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
    });

    it("lets the operation's own bytes go when an undone step can never be redone", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        const { service, history } = createHarness([asset]);

        await replaceUndoably(service, history, asset, "NEW");
        history.undo(projectHistoryScope());
        await history.settled();
        expect([...fakeDisk.entries()].filter(([key]) => key.startsWith(".nlstudio/trash/")).map(([, value]) => value)).toEqual(["NEW"]);

        // A new edit drops the redo branch, and the replacement with it.
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.edit" as never },
            undo: () => undefined,
            redo: () => undefined,
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(trashed()).toEqual([]);
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
    });

    it("takes the files an operation imported out of the library on undo, and puts them back on redo", async () => {
        const imported = imageAsset("asset-new");
        seedPayload("asset-new", "LAYER");
        const { service, metadata, history } = createHarness([imported]);

        const change = service.beginLibraryChange()!;
        change.noteImported([imported]);
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.importPsd" as never },
            undo: () => change.undo(),
            redo: () => change.redo(),
            dispose: () => change.dispose(),
        });

        history.undo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]).toBeUndefined();
        expect(fakeDisk.get("assets/content/asset-new")).toBeUndefined();

        history.redo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]).toBeDefined();
        expect(fakeDisk.get("assets/content/asset-new")).toBe("LAYER");
    });

    /** An import that filed what it brought in under a folder it made, as a first PSD import does. */
    function importIntoNewFolder(service: AssetsService, history: HistoryService, imported: Asset<AssetType, AssetSource.Local>) {
        const change = service.beginLibraryChange()!;
        change.noteImported([imported]);
        change.noteCreatedFolder(AssetCategory.Image, "folder-hero");
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.importPsd" as never },
            undo: () => change.undo(),
            redo: () => change.redo(),
            dispose: () => change.dispose(),
        });
        return change;
    }

    it("takes back the folder the operation made once its imports are out of it, and puts it back on redo", async () => {
        const imported = imageAsset("asset-new", { groupId: "folder-hero" });
        seedPayload("asset-new", "LAYER");
        const { service, metadata, groupMap, history } = createHarness([imported], { groups: [imageGroup("folder-hero")] });

        importIntoNewFolder(service, history, imported);

        history.undo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]).toBeUndefined();
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toBeUndefined();

        // The same folder, under the same id, and the import back inside it.
        history.redo(projectHistoryScope());
        await history.settled();
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toEqual(imageGroup("folder-hero"));
        expect(metadata[AssetType.Image]["asset-new"]?.groupId).toBe("folder-hero");

        // And again, since each step leaves the other side for the next.
        history.undo(projectHistoryScope());
        await history.settled();
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toBeUndefined();
    });

    it("leaves the folder it made when something else is in it by the time of the undo", async () => {
        const imported = imageAsset("asset-new", { groupId: "folder-hero" });
        const moved = imageAsset("asset-mine", { groupId: "folder-hero" });
        seedPayload("asset-new", "LAYER");
        seedPayload("asset-mine", "MINE");
        const { service, metadata, groupMap, history } = createHarness([imported, moved], { groups: [imageGroup("folder-hero")] });

        importIntoNewFolder(service, history, imported);

        history.undo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]).toBeUndefined();
        // The author's own image is in it: the folder is theirs as much as the import's now.
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toBeDefined();
        expect(metadata[AssetType.Image]["asset-mine"].groupId).toBe("folder-hero");

        history.redo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]?.groupId).toBe("folder-hero");
    });

    it("leaves the folder it made when a folder has been made inside it", async () => {
        const imported = imageAsset("asset-new", { groupId: "folder-hero" });
        seedPayload("asset-new", "LAYER");
        const { service, groupMap, history } = createHarness([imported], {
            groups: [imageGroup("folder-hero"), imageGroup("folder-poses", "folder-hero")],
        });

        importIntoNewFolder(service, history, imported);

        history.undo(projectHistoryScope());
        await history.settled();
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toBeDefined();
        expect(groupMap[AssetCategory.Image]["folder-poses"]).toBeDefined();
    });

    it("never takes a folder the operation did not make", async () => {
        const imported = imageAsset("asset-new", { groupId: "folder-hero" });
        seedPayload("asset-new", "LAYER");
        const { service, metadata, groupMap, history } = createHarness([imported], { groups: [imageGroup("folder-hero")] });

        // Filed in a folder that was already there: nothing notes it.
        const change = service.beginLibraryChange()!;
        change.noteImported([imported]);
        history.pushCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.importPsd" as never },
            undo: () => change.undo(),
            redo: () => change.redo(),
            dispose: () => change.dispose(),
        });

        history.undo(projectHistoryScope());
        await history.settled();
        expect(metadata[AssetType.Image]["asset-new"]).toBeUndefined();
        expect(groupMap[AssetCategory.Image]["folder-hero"]).toBeDefined();
    });
});

/**
 * Replace File… and the media conversion: one asset's bytes replaced as one step on the project's
 * stack, with the bytes it wrote over copied aside first.
 */
describe("AssetsService.replaceAssetContentUndoably", () => {
    beforeEach(() => {
        fakeDisk.clear();
        copyRefusal = null;
    });

    const label = { key: "assets.history.replaceContent" as never, params: { name: "room.png" } };

    it("leaves one step that writes the old file back, and the new one in again", async () => {
        const asset = imageAsset("asset-1", { name: "room.png" });
        seedPayload("asset-1", "OLD");
        fakeDisk.set("C:/incoming/room.jpg", "NEW");
        const { service, metadata, history } = createHarness([asset]);

        const result = await service.replaceAssetContentUndoably(asset, "C:/incoming/room.jpg", label);
        expect(result.success).toBe(true);
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room.jpg");
        expect(history.canUndo(projectHistoryScope())).toBe(true);

        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-of-bytes:OLD");
        // The name and extension come back with the bytes.
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room.png");
        expect(metadata[AssetType.Image]["asset-1"].ext).toBe("png");

        history.redo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("room.jpg");
    });

    it("gives a record with no extension its own name back, as the starter template's assets have", async () => {
        const asset = imageAsset("asset-1", { name: "classroom", ext: undefined });
        delete (asset as { ext?: string }).ext;
        seedPayload("asset-1", "JPEG");
        fakeDisk.set("C:/incoming/red.png", "PNG");
        const { service, metadata, history } = createHarness([asset]);

        await service.replaceAssetContentUndoably(asset, "C:/incoming/red.png", label);
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("classroom.png");
        expect(metadata[AssetType.Image]["asset-1"].ext).toBe("png");

        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("JPEG");
        // Exactly as it was: no extension made up from the bytes, and none on the name.
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("classroom");
        expect("ext" in metadata[AssetType.Image]["asset-1"]).toBe(false);

        history.redo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("PNG");
        expect(metadata[AssetType.Image]["asset-1"].name).toBe("classroom.png");
        expect(metadata[AssetType.Image]["asset-1"].ext).toBe("png");
    });

    it("tells the author when an undo could not write the old file back", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        fakeDisk.set("C:/incoming/new.png", "NEW");
        const notifications: unknown[] = [];
        const { service, history } = createHarness([asset], { notifications });
        await service.replaceAssetContentUndoably(asset, "C:/incoming/new.png", label);

        const local = (service as any).localAssetsManager;
        local.writeAssetContentFromPath = async () => ({ success: false, error: "disk", refusal: { kind: "copyFailed", fsCode: "NO_SPACE" } });
        const quiet = [vi.spyOn(console, "warn").mockImplementation(() => undefined), vi.spyOn(console, "error").mockImplementation(() => undefined)];
        try {
            history.undo(projectHistoryScope());
            await history.settled();
        } finally {
            quiet.forEach(spy => spy.mockRestore());
        }

        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(notifications).toHaveLength(1);
    });

    it("keeps the step when an undo could not write the old file back, so it can be tried again", async () => {
        const asset = imageAsset("asset-1", { name: "room.png" });
        seedPayload("asset-1", "OLD");
        fakeDisk.set("C:/incoming/room.png", "NEW");
        const { service, metadata, history } = createHarness([asset]);
        await service.replaceAssetContentUndoably(asset, "C:/incoming/room.png", label);

        const local = (service as any).localAssetsManager;
        const write = local.writeAssetContentFromPath;
        local.writeAssetContentFromPath = async () => ({ success: false, error: "disk", refusal: { kind: "copyFailed", fsCode: "NO_SPACE" } });
        const quiet = [vi.spyOn(console, "warn").mockImplementation(() => undefined), vi.spyOn(console, "error").mockImplementation(() => undefined)];
        try {
            history.undo(projectHistoryScope());
            await history.settled();
        } finally {
            quiet.forEach(spy => spy.mockRestore());
        }

        // Still the next thing undo does, and not on the redo side.
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(history.canUndo(projectHistoryScope())).toBe(true);
        expect(history.canRedo(projectHistoryScope())).toBe(false);

        local.writeAssetContentFromPath = write;
        history.undo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-of-bytes:OLD");
        expect(history.canRedo(projectHistoryScope())).toBe(true);

        history.redo(projectHistoryScope());
        await history.settled();
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
    });

    it("writes nothing and leaves no step when the current file cannot be copied aside", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        fakeDisk.set("C:/incoming/new.png", "NEW");
        const { service, metadata, history, calls } = createHarness([asset]);

        copyRefusal = "NO_SPACE";
        const result = await service.replaceAssetContentUndoably(asset, "C:/incoming/new.png", label);

        // Refused in the terms the surfaces word for the author: the disk's reason travels with it.
        expect(result).toMatchObject({ success: false, refusal: { kind: "notKept", fsCode: "NO_SPACE" } });
        expect(calls).not.toContain("write-bytes");
        expect(fakeDisk.get("assets/content/asset-1")).toBe("OLD");
        expect(metadata[AssetType.Image]["asset-1"].hash).toBe("hash-asset-1");
        expect(history.canUndo(projectHistoryScope())).toBe(false);
    });

    it("leaves no step when the asset's file was already missing, since nothing was there to put back", async () => {
        const asset = imageAsset("asset-1");
        fakeDisk.set("C:/incoming/new.png", "NEW");
        const { service, history } = createHarness([asset]);

        const result = await service.replaceAssetContentUndoably(asset, "C:/incoming/new.png", label);

        expect(result.success).toBe(true);
        expect(fakeDisk.get("assets/content/asset-1")).toBe("NEW");
        expect(history.canUndo(projectHistoryScope())).toBe(false);
    });

    it("lets the copy go when the replacement itself is refused", async () => {
        const asset = imageAsset("asset-1");
        seedPayload("asset-1", "OLD");
        const { service, history } = createHarness([asset]);
        const local = (service as any).localAssetsManager;
        local.writeAssetContentFromPath = async () => ({ success: false, error: "not an image", refusal: { kind: "undecodable" } });

        const result = await service.replaceAssetContentUndoably(asset, "C:/incoming/fake.png", label);

        expect(result).toMatchObject({ success: false, refusal: { kind: "undecodable" } });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect([...fakeDisk.keys()].filter(key => key.startsWith(".nlstudio/trash/"))).toEqual([]);
        expect(history.canUndo(projectHistoryScope())).toBe(false);
    });
});
