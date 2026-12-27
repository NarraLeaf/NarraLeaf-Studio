import { describe, expect, it } from "vitest";
import type { LiveAssetSetOp } from "@shared/live/ops";
import { FsRejectErrorCode } from "@shared/types/os";
import { join } from "@shared/utils/path";
import { Services, type WorkspaceContext } from "../services";
import { HistoryService } from "../history/HistoryService";
import { AssetSetService } from "./AssetSetService";
import { AssetType } from "./assetTypes";

/**
 * Asset set edits in a team project: every update states the whole set, so a second edit made before
 * the first one's effect comes back has to be built on the set still on its way, not on the copy
 * the server last confirmed - or the server keeps only the second.
 */

const ROOT = join("D:/projects", "my-game");

async function createService(): Promise<AssetSetService> {
    let nextId = 0;
    const registry: Record<string, unknown> = {
        [Services.FileSystem]: {
            read: async () => ({ ok: false, error: { code: FsRejectErrorCode.NOT_FOUND, message: "missing" } }),
            createDir: async () => ({ ok: true, data: undefined }),
            writeFileNoFollowOrCreate: async () => ({ ok: true, data: undefined }),
        },
        [Services.Project]: {},
        [Services.Uuid]: { generate: () => `set-${++nextId}` },
        [Services.SaveStatus]: { register: () => undefined },
        [Services.History]: new HistoryService(),
    };
    const context = {
        project: { getConfig: () => ({ projectPath: ROOT }) },
        services: { get: (id: string) => registry[id] },
    } as unknown as WorkspaceContext;
    const service = new AssetSetService();
    await service.initialize(context, async () => undefined);
    return service;
}

describe("asset set edits a team server has not confirmed yet", () => {
    it("builds a second edit on the set still on its way, so the server keeps both", async () => {
        const service = await createService();
        const set = service.createSet({ name: "Portraits", type: AssetType.Image });
        const ops: LiveAssetSetOp[] = [];
        service.setOperationSink({ handle: op => (ops.push(op), true) });

        service.renameSet(set.id, "Faces");
        service.setFilter(set.id, ["smile"]);

        expect(ops.map(op => op.op)).toEqual(["update-asset-set", "update-asset-set"]);
        const second = ops[1];
        expect(second.op === "update-asset-set" && second.set).toMatchObject({ name: "Faces", filter: ["smile"] });
        for (const op of ops) {
            service.applyLiveOp(op);
        }
        expect(service.getSet(set.id)).toMatchObject({ name: "Faces", filter: ["smile"] });
    });
});
