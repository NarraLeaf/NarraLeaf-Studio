import { ProjectNameConvention } from "@/lib/workspace/project/nameConvention";
import { FsRequestResult } from "@shared/types/os";
import { RendererError } from "@shared/utils/error";
import { FileSystemService } from "../../core/FileSystem";
import { Services, WorkspaceContext } from "../../services";
import { ASSET_CATEGORY_ORDER, ASSET_CATEGORY_TYPES, AssetCategory, AssetType, categoryOfAssetType } from "../assetTypes";
import { Asset, AssetGroup, AssetGroupMap, AssetSource } from "../types";
import { RequestStatus } from "@shared/types/ipcEvents";
import { AssetsService } from "../../core/AssetsService";
import type { AssetDeleteOptions } from "../assetDeleteGuard";
import { reconcileAssetOrder } from "../assetOrder";
import { normalizeAssetGroupRecords } from "../assetCategoryShards";
import {
    ASSET_LIBRARY_WRITE,
    assetFolderWriteFailure,
    assetFolderWriteReport,
    type AssetFolderWriteOptions,
} from "../assetLibraryWrite";

/** A folder may have been created even when some of its contents could not be pasted. */
export type DuplicateGroupResult = RequestStatus<AssetGroup> & {
    failedItems?: { name: string; code?: string; error?: string }[];
};

/** An empty group map — one record per category, in sidebar order. */
function emptyGroupMap(): AssetGroupMap {
    const map = {} as AssetGroupMap;
    for (const category of ASSET_CATEGORY_ORDER) {
        map[category] = {};
    }
    return map;
}

export class GroupAssetsManager {
    public assetsGroups: AssetGroupMap | null = null;
    private dirtyGroupCategories = new Set<AssetCategory>();

    constructor(private assetsService: AssetsService, private context: WorkspaceContext) {
    }

    async init(): Promise<this> {
        this.assetsGroups = await this.fetchAssetsGroups();

        return this;
    }

    /**
     * Write one category's group records as they currently stand.
     *
     * For undo, which puts the whole map back at once rather than re-creating groups one by one -
     * a cascade can remove a group and its children, and re-creating those would mint new ids that
     * nothing points at.
     */
    public async persistGroups(category: AssetCategory): Promise<void> {
        await this.writeAssetsGroupsMetadata(category);
        this.assetsService.markOrderDirty(category);
    }

    public getGroups(category: AssetCategory): AssetGroup[] {
        this.assertGroups();
        const record = this.assetsGroups[category];
        return this.listOrderedGroups(category).map(id => record[id]);
    }

    /**
     * Group ids of `category` in the order the browser draws them — the tree's other half, walked
     * together with the assets by shift-range selection.
     */
    public listOrderedGroups(category: AssetCategory): string[] {
        this.assertGroups();
        return reconcileAssetOrder(this.assetsService.getAssetOrderManager().getGroupIds(category), this.assetsGroups[category]);
    }

    /** Every asset record filed under this category, across all of its member types. */
    private categoryAssets(category: AssetCategory): Asset<AssetType, AssetSource>[] {
        const metadata = this.assetsService.getAssetsMetadataManager().getAssets();
        return ASSET_CATEGORY_TYPES[category]
            .flatMap(type => Object.values(metadata[type])) as Asset<AssetType, AssetSource>[];
    }

    public async createGroup(
        category: AssetCategory,
        name: string,
        parentGroupId?: string,
        options?: AssetFolderWriteOptions,
    ): Promise<RequestStatus<AssetGroup>> {
        this.assertGroups();

        const id = `group_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const group: AssetGroup = {
            id,
            name,
            category,
            parentGroupId,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        // Written before it is held, so a folder whose write failed is never in the list - the same
        // outcome `renameGroup` and `moveGroupToParent` reach by putting their record back. Held
        // first, it stayed on screen under a notice saying the change was not saved, and the next
        // folder edit that did reach the disk wrote it out after all: a folder the author had been
        // told was not created, appearing on the next open. The typed name is not kept.
        const writeResult = await this.writeAssetsGroupsMetadata(category, options, {
            ...this.assetsGroups[category],
            [id]: group,
        });
        if (!writeResult.ok) {
            return assetFolderWriteFailure(writeResult, options);
        }

        this.assetsGroups[category][id] = group;
        this.dirtyGroupCategories.add(category);
        // After the record is held: the order file lists the folders in memory, and this one is
        // only there now.
        this.assetsService.markOrderDirty(category);

        this.assetsService.getEvents().emit("groupsUpdated", { category, groupId: id });

        return {
            success: true,
            data: group,
        };
    }

    /**
     * Every asset a delete of this group would remove: its own, plus — when the delete cascades —
     * everything in the groups below it, to any depth.
     *
     * Split out so the guard can ask the question *before* the first file is unlinked; see
     * {@link AssetsService.deleteGroup}.
     */
    public collectGroupAssets(
        category: AssetCategory,
        groupId: string,
        recursive: boolean = false,
    ): Asset<AssetType, AssetSource>[] {
        this.assertGroups();

        const groupIds = new Set<string>([groupId]);
        if (recursive) {
            // Group nesting has no depth bound, so descend until no new child appears: the folders
            // inside each folder, read once, then walked down from this one. Looking through every
            // folder again for each level found cost the square of the folder count on a deep
            // chain, and in a team project the chain is another member's to build.
            const inside = new Map<string, string[]>();
            for (const group of Object.values(this.assetsGroups[category])) {
                if (group.parentGroupId) {
                    const children = inside.get(group.parentGroupId);
                    if (children === undefined) {
                        inside.set(group.parentGroupId, [group.id]);
                    } else {
                        children.push(group.id);
                    }
                }
            }
            for (const id of groupIds) {
                // A set hands out what is added to it while it is being read, and adds nothing
                // twice, so this reaches every level and a cycle ends.
                for (const child of inside.get(id) ?? []) {
                    groupIds.add(child);
                }
            }
        }

        return this.categoryAssets(category).filter(
            asset => asset.groupId && groupIds.has(asset.groupId)
        );
    }

    public async deleteGroup(
        category: AssetCategory,
        groupId: string,
        recursive: boolean = false,
        options?: AssetDeleteOptions & AssetFolderWriteOptions,
    ): Promise<RequestStatus<void>> {
        this.assertGroups();

        if (!this.assetsGroups![category][groupId]) {
            return {
                success: false,
                error: `Group not found: ${groupId}`,
            };
        }

        // Check for child groups
        const childGroups = Object.values(this.assetsGroups![category]).filter(
            g => g.parentGroupId === groupId
        );

        if (childGroups.length > 0 && !recursive) {
            return {
                success: false,
                error: `Group has ${childGroups.length} child group(s). Use recursive delete or move them first.`,
            };
        }

        // Check for assets in this group
        const assetsInGroup = this.categoryAssets(category).filter(
            a => a.groupId === groupId
        );

        // Delete all assets within this group instead of moving them to root.
        //
        // A refusal stops the cascade instead of being swallowed: the delete goes through
        // `AssetsService.deleteAsset`, which is where the reference guard lives, and carrying on
        // past it would drop the group record while leaving the file it refused to delete behind,
        // stranded at the root with no way back to where it was.
        for (const asset of assetsInGroup) {
            const result = await this.assetsService.deleteAsset(asset, options);
            if (!result.success) {
                return result;
            }
        }

        // Delete child groups recursively
        if (recursive) {
            for (const child of childGroups) {
                const result = await this.deleteGroup(category, child.id, true, options);
                if (!result.success) {
                    return result;
                }
            }
        }

        // Delete the group
        delete this.assetsGroups![category][groupId];
        this.dirtyGroupCategories.add(category);

        // Save changes
        const writeResult = await this.writeAssetsGroupsMetadata(category, options);
        this.assetsService.markOrderDirty(category);
        for (const type of ASSET_CATEGORY_TYPES[category]) {
            this.assetsService.markDirty(type);
        }

        this.assetsService.getEvents().emit("groupsUpdated", { category, groupId });

        // Reported after the redraw rather than instead of it. There is nothing to put back here -
        // the files are already off the disk - so the panel has to stop drawing the folder either
        // way, and only the write of the folder list is what failed.
        if (!writeResult.ok) {
            return assetFolderWriteFailure(writeResult, options);
        }

        return {
            success: true,
            data: void 0,
        };
    }

    public async renameGroup(
        category: AssetCategory,
        groupId: string,
        newName: string,
        options?: AssetFolderWriteOptions,
    ): Promise<RequestStatus<AssetGroup>> {
        this.assertGroups();

        const group = this.assetsGroups![category][groupId];
        if (!group) {
            return {
                success: false,
                error: `Group not found: ${groupId}`,
            };
        }

        const previousName = group.name;
        const previousUpdatedAt = group.updatedAt;

        group.name = newName;
        group.updatedAt = Date.now();
        this.dirtyGroupCategories.add(category);

        const writeResult = await this.writeAssetsGroupsMetadata(category, options);
        if (!writeResult.ok) {
            // The old name goes back: the row is drawn from this record, and the caller's message
            // names the name the author started from as the one still on screen.
            group.name = previousName;
            group.updatedAt = previousUpdatedAt;
            return assetFolderWriteFailure(writeResult, options);
        }
        this.assetsService.markOrderDirty(category);

        this.assetsService.getEvents().emit("groupsUpdated", { category, groupId });

        return {
            success: true,
            data: group,
        };
    }

    /** A move would close a cycle here, and a copy would start copying its own output. */
    public checkGroupTarget(category: AssetCategory, groupId: string, parentId?: string): string | null {
        this.assertGroups();
        const seen = new Set([groupId]);
        while (parentId) {
            if (seen.has(parentId)) {
                return `Circular folder destination: ${parentId}`;
            }
            seen.add(parentId);
            const parent: AssetGroup | undefined = this.assetsGroups[category][parentId];
            if (!parent) {
                return `Parent group not found: ${parentId}`;
            }
            parentId = parent.parentGroupId;
        }
        return null;
    }

    public async moveGroupToParent(
        category: AssetCategory,
        groupId: string,
        newParentGroupId?: string,
        options?: AssetFolderWriteOptions,
    ): Promise<RequestStatus<AssetGroup>> {
        this.assertGroups();

        const group = this.assetsGroups![category][groupId];
        if (!group) {
            return {
                success: false,
                error: `Group not found: ${groupId}`,
            };
        }

        const rejected = this.checkGroupTarget(category, groupId, newParentGroupId);
        if (rejected) {
            return { success: false, error: rejected };
        }

        const previousParentGroupId = group.parentGroupId;
        const previousUpdatedAt = group.updatedAt;

        group.parentGroupId = newParentGroupId;
        group.updatedAt = Date.now();
        this.dirtyGroupCategories.add(category);

        const writeResult = await this.writeAssetsGroupsMetadata(category, options);
        if (!writeResult.ok) {
            // Put back for the reason `renameGroup` restores its name: the tree is drawn from this
            // record, and a folder left hanging under a parent it is not filed under reopens elsewhere.
            group.parentGroupId = previousParentGroupId;
            group.updatedAt = previousUpdatedAt;
            return assetFolderWriteFailure(writeResult, options);
        }
        this.assetsService.markOrderDirty(category);

        this.assetsService.getEvents().emit("groupsUpdated", { category, groupId });

        return {
            success: true,
            data: group,
        };
    }

    /**
     * Whether one asset may be filed in this folder, as the message saying it may not.
     *
     * Split out of the move itself so that a multi-selection can be checked whole before a single
     * record changes - see {@link AssetsService.moveAssetsToGroup}. Half a drag is an arrangement the
     * author never asked for, and the half that landed would look exactly like the whole of it.
     *
     * The category is the asset's own, which is what refuses a cross-category move: an mp3 may join
     * any folder under Media, and no folder anywhere else.
     */
    public checkMoveTarget<T extends AssetType>(asset: Asset<T>, groupId?: string): string | null {
        this.assertGroups();
        const category = categoryOfAssetType(asset.type);
        if (groupId && !this.assetsGroups[category][groupId]) {
            return `Group not found: ${groupId}`;
        }
        if (!this.assetsService.getAssetsMetadataManager().getAssets()[asset.type][asset.id]) {
            return `Asset not found: ${asset.id}`;
        }
        return null;
    }

    /**
     * File one asset in a folder.
     *
     * A thin front on {@link AssetsService.moveAssetsToGroup}, which is where filing actually
     * happens: one asset is a selection of one, and having two paths would mean a live session heard
     * about one of them - the batch verb is stated there.
     */
    public async moveAssetToGroup<T extends AssetType>(
        asset: Asset<T>,
        groupId?: string
    ): Promise<RequestStatus<void>> {
        return this.assetsService.moveAssetsToGroup([asset as Asset<AssetType, AssetSource>], groupId);
    }

    /**
     * Duplicate a group recursively, including all child groups and assets.
     * Returns the newly created group.
     */
    public async duplicateGroup(
        category: AssetCategory,
        groupId: string,
        newParentGroupId?: string,
        options?: AssetFolderWriteOptions,
    ): Promise<DuplicateGroupResult> {
        this.assertGroups();

        const originalGroup = this.assetsGroups![category][groupId];
        if (!originalGroup) {
            return {
                success: false,
                error: `Group not found: ${groupId}`,
            };
        }

        const rejected = this.checkGroupTarget(category, groupId, newParentGroupId);
        if (rejected) {
            return { success: false, error: rejected };
        }

        // Create new group with the same name (with " Copy" suffix)
        const newGroupResult = await this.createGroup(category, `${originalGroup.name} Copy`, newParentGroupId, options);
        if (!newGroupResult.success || !newGroupResult.data) {
            return newGroupResult;
        }
        const newGroup = newGroupResult.data;
        const failedItems: NonNullable<DuplicateGroupResult["failedItems"]> = [];

        // Duplicate all assets in this group
        const assetsInGroup = this.categoryAssets(category).filter(
            a => a.groupId === groupId
        );

        for (const asset of assetsInGroup) {
            const dupResult = await this.assetsService.duplicateAsset(asset);
            const result = dupResult.success ? await this.moveAssetToGroup(dupResult.data, newGroup.id) : dupResult;
            if (!result.success) {
                failedItems.push({ name: asset.name, error: result.error, code: result.code });
            }
        }

        // Recursively duplicate child groups
        const childGroups = Object.values(this.assetsGroups![category]).filter(
            g => g.parentGroupId === groupId
        );

        for (const childGroup of childGroups) {
            const result = await this.duplicateGroup(category, childGroup.id, newGroup.id, options);
            if (result.failedItems) {
                for (const item of result.failedItems) {
                    failedItems.push({ ...item, name: `${childGroup.name}/${item.name}` });
                }
            } else if (!result.success) {
                failedItems.push({ name: childGroup.name, error: result.error, code: result.code });
            }
        }

        if (failedItems.length) {
            return { success: false, failedItems, error: "Some folder contents could not be copied" };
        }

        return {
            success: true,
            data: newGroup,
        };
    }

    /**
     * Write one category's folder list: what is held, or `records` when the caller has not committed
     * them yet (see `createGroup`).
     *
     * The row order lives in a sibling file, not in this one, so an older Studio keeps reading this
     * shard byte-for-byte as it always has - and it is the caller that queues the order file, once
     * the records it lists are the ones held. Queued from here, before the write, a folder edit that
     * failed and was put back still sent an order file out beside it, and a read-only `assets`
     * folder refused that one too: two failures reported for one edit.
     */
    private async writeAssetsGroupsMetadata(
        category: AssetCategory,
        options?: AssetFolderWriteOptions,
        records?: AssetGroupMap[AssetCategory],
    ): Promise<FsRequestResult<void>> {
        this.assertGroups();

        const filesystemService = this.getContext().services.get<FileSystemService>(Services.FileSystem);
        const data = JSON.stringify(records ?? this.assetsGroups[category]);

        // Off the write-grant route with its sibling order shard - see `AssetOrderManager.write` for
        // why both could only take it until `writeFileNoFollowOrCreate` existed.
        return await filesystemService.writeFileNoFollowOrCreate(
            this.getContext().project.resolve(ProjectNameConvention.AssetsGroupsShard(category)),
            data,
            "utf-8",
            assetFolderWriteReport(options),
        );
    }

    private assertGroups(): asserts this is this & { assetsGroups: AssetGroupMap } {
        if (!this.assetsGroups) {
            throw new RendererError("Assets groups not initialized");
        }
    }

    /**
     * The folder list of every category, creating the shard of one that has none yet.
     *
     * **Reading is what this depends on; writing is only an optimisation.** The shape is
     * `AssetOrderManager.init`'s, and for the same reason: every writer on `FileSystemService`
     * answers a refused write - a frozen workspace, a working tree being re-read after a restore - as
     * a no-op success, so creating the shard first and then reading it back is a load path that
     * fails on every project the freeze latch is closed over. The records are resolved in memory
     * here; the file is written afterwards, and its failure costs the next open the same work and
     * nothing else.
     *
     * A shard that is present but unreadable is not an absent one. It still holds the author's
     * folders, and a stat that failed says nothing at all - creating a fresh empty file over either
     * would be a library deleted by a bad read.
     */
    private async fetchAssetsGroups(): Promise<AssetGroupMap> {
        const filesystemService = this.getContext().services.get<FileSystemService>(Services.FileSystem);
        const data: AssetGroupMap = emptyGroupMap();
        /** Categories with no shard on disk yet, i.e. the files to create. */
        const missing: AssetCategory[] = [];

        for (const category of ASSET_CATEGORY_ORDER) {
            const shardPath = this.getContext().project.resolve(ProjectNameConvention.AssetsGroupsShard(category));
            const shardResult = await filesystemService.readJSON<Record<string, Partial<AssetGroup>>>(shardPath);
            if (shardResult.ok) {
                // Key order stands as the group order until the sibling order file says otherwise;
                // for a project that predates that file it *is* the order, and this parse is where
                // it still exists.
                Object.assign(data[category], normalizeAssetGroupRecords(shardResult.data, category));
                continue;
            }

            const existsResult = await filesystemService.isFileExists(shardPath);
            if (!existsResult.ok || existsResult.data) {
                throw new RendererError(`Failed to read assets groups shard: ${shardPath}`);
            }

            missing.push(category);
        }

        await this.createMissingGroupShards(missing, data);

        return data;
    }

    /**
     * Write the category shards this open found absent.
     *
     * Best-effort by construction: a refused write reports success without touching the disk, so
     * there is nothing here to assert on. A genuine failure still reaches the author - every write
     * through `FileSystemService` is observed by `SaveStatusService`, which says the asset library
     * could not be saved.
     */
    private async createMissingGroupShards(categories: readonly AssetCategory[], data: AssetGroupMap): Promise<void> {
        const filesystemService = this.getContext().services.get<FileSystemService>(Services.FileSystem);

        await Promise.all(categories.map(async category => {
            const path = this.getContext().project.resolve(ProjectNameConvention.AssetsGroupsShard(category));
            const result = await filesystemService.writeFileNoFollowOrCreate(
                path,
                JSON.stringify(data[category]),
                "utf-8",
                ASSET_LIBRARY_WRITE,
            );
            if (!result.ok) {
                console.warn(
                    `[assets] could not create the assets groups shard (${category}): ${path}: ${result.error.code} ${result.error.message}`
                );
            }
        }));
    }

    /**
     * Check if a group has neither child groups nor assets.
     */
    private isGroupEmpty(category: AssetCategory, gid: string): boolean {
        const groups = this.assetsGroups![category];
        const group = groups[gid];
        if (!group) return false;
        const hasChildGroup = Object.values(groups).some(g => g.parentGroupId === gid);
        if (hasChildGroup) return false;
        const hasAssets = this.categoryAssets(category).some(a => a.groupId === gid);
        return !hasAssets;
    }

    /**
     * Walk up the parent chain and remove groups that become empty after deleting a child group.
     */
    private async removeEmptyParentGroups(category: AssetCategory, parentGroupId?: string): Promise<void> {
        while (parentGroupId) {
            if (!this.isGroupEmpty(category, parentGroupId)) break;
            const parent = this.assetsGroups![category][parentGroupId];
            delete this.assetsGroups![category][parentGroupId];
            // Move up the chain
            parentGroupId = parent.parentGroupId;
        }
        if (parentGroupId === undefined) {
            // We may have deleted some groups, ensure metadata flushed
            await this.writeAssetsGroupsMetadata(category);
            this.assetsService.markOrderDirty(category);
        }
    }

    private getContext(): WorkspaceContext {
        return this.context;
    }
}
