import { describe, expect, it } from "vitest";
import { AssetType } from "../assets/assetTypes";
import { missingAssetPaths } from "./teamFilePorts";

const HERE = "aabbccdd-0000-4000-8000-000000000001";
const GONE = "aabbccdd-0000-4000-8000-000000000002";

describe("missingAssetPaths", () => {
    it("names the content file of each record whose file is not there, by its path in the project", () => {
        expect(missingAssetPaths(
            [{ id: HERE, type: AssetType.Image }, { id: GONE, type: AssetType.Audio }],
            ["assets.metadata.image.json", "content/aa/bb/ccdd000040008000000000000001"],
        )).toEqual(["assets/content/aa/bb/ccdd000040008000000000000002"]);
    });

    it("leaves out a model, which is a folder, and a record whose id names no file", () => {
        expect(missingAssetPaths([{ id: GONE, type: AssetType.Model }, { id: "../x", type: AssetType.Image }], [])).toEqual([]);
    });
});
