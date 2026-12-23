import { afterEach, describe, expect, it, vi } from "vitest";
import { Character } from "./Character";
import { applyAutoFrames, autoFrameAfterArtChange, autoFrameAvatars, avatarKeysAfterArtChange, captureAvatarLooks, planAutoFrame } from "./avatarAutoFrame";
import { Services, type WorkspaceContext } from "../services";
import { AssetType } from "../assets/assetTypes";

const crop = { x: 0.3, y: 0.02, w: 0.4, h: 0.2 };

function preset(): Character {
    return Character.fromJSON({
        profile: {
            id: "c1",
            name: "Heroine",
            description: "",
            tags: [],
            attributes: {},
            nicknames: [],
            thumbnail: null,
            appearance: {
                kind: "preset",
                defaultPoseId: "p1",
                poses: [
                    { id: "p1", name: "Smiling", assetId: "a1" },
                    { id: "p2", name: "Angry", assetId: "a2", portrait: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } },
                    { id: "p3", name: "Drawn by hand", assetId: "a3" },
                    { id: "p4", name: "No art" },
                ],
                avatars: { p3: { overrideAssetId: "face" }, p1: { portrait: { x: 0.5, y: 0.5, w: 0.1, h: 0.05 } } },
            },
        },
    } as never);
}

function layered(): Character {
    return Character.fromJSON({
        profile: {
            id: "c2",
            name: "Rival",
            description: "",
            tags: [],
            attributes: {},
            nicknames: [],
            thumbnail: null,
            appearance: {
                kind: "layered",
                canvas: { width: 100, height: 200 },
                axes: [
                    { id: "face", name: "face", tags: [{ id: "t1", name: "calm" }, { id: "t2", name: "smile" }], defaultTagId: "t1" },
                ],
                layers: [
                    { id: "l-body", name: "body", assetId: "body" },
                    { id: "l-face", name: "face", axisId: "face", options: { t1: "face-calm", t2: "face-smile" } },
                ],
                avatarAxisIds: ["face"],
                avatars: {},
            },
        },
    } as never);
}

describe("planAutoFrame", () => {
    it("keeps framings, hand-drawn avatars and empty poses out of a default run", () => {
        const plan = planAutoFrame(preset(), false);
        expect(plan.map(item => [item.label, item.skip ?? "detect"])).toEqual([
            ["Smiling", "framed"],
            ["Angry", "framed"],
            ["Drawn by hand", "override"],
            ["No art", "empty"],
        ]);
    });

    it("looks again at framed differentials when told to overwrite, never at a hand-drawn one", () => {
        const plan = planAutoFrame(preset(), true);
        expect(plan.map(item => item.skip ?? "detect")).toEqual(["detect", "detect", "override", "empty"]);
        expect(plan[0].layers).toEqual(["a1"]);
    });

    it("plans one look per avatar tag, drawing the whole stack, named by tag", () => {
        const plan = planAutoFrame(layered(), false);
        expect(plan.map(item => item.label)).toEqual(["calm", "smile"]);
        expect(plan[1].layers).toEqual(["body", "face-smile"]);
        expect(plan.every(item => !item.skip)).toBe(true);
    });
});

describe("applyAutoFrames", () => {
    it("writes a preset framing on the pose and drops an entry framing that would outrank it", () => {
        const character = preset();
        const record = applyAutoFrames(character, new Map([["p1", { selection: { poseId: "p1" }, crop }]]));
        const appearance = record.profile.appearance as { poses: { id: string; portrait?: unknown }[]; avatars: Record<string, { portrait?: unknown }> };
        expect(appearance.poses.find(pose => pose.id === "p1")?.portrait).toEqual(crop);
        expect(appearance.avatars.p1).toBeUndefined();
        // The live character is untouched until the record is committed.
        expect(character.profile.appearance.getPose("p1")?.portrait).toBeUndefined();
        expect(character.profile.appearance.getAvatarPortrait("p1")).not.toBeNull();
    });

    it("writes a layered framing on the look's avatar entry, keeping its bake stamp", () => {
        const character = layered();
        character.profile.appearance.setAvatar("t2", { baked: "abcd1234" });
        const record = applyAutoFrames(character, new Map([["t2", { selection: { tags: { face: "t2" } }, crop }]]));
        const avatars = (record.profile.appearance as { avatars: Record<string, unknown> }).avatars;
        expect(avatars.t2).toEqual({ baked: "abcd1234", portrait: crop });
    });
});

describe("autoFrameAvatars", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("keeps a framing the author places while the pictures are looked at", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 100, height: 200, close: () => undefined }));
        const character = preset();
        const placed = { x: 0.6, y: 0.1, w: 0.2, h: 0.1 };
        const written: unknown[] = [];
        const services: Record<string, unknown> = {
            [Services.Assets]: {
                getAssets: () => ({ [AssetType.Image]: new Proxy({}, { get: (_target, id) => ({ id }) }) }),
                fetch: async () => ({ success: true, data: { data: new Uint8Array([1]) } }),
            },
            [Services.Character]: {
                getCharacter: () => character,
                commitCharacterRecord: (record: unknown) => { written.push(record); return true; },
            },
        };
        const ctx = { services: { get: (name: string) => services[name] } } as unknown as WorkspaceContext;
        const report = await autoFrameAvatars(ctx, {
            characterIds: ["c1"],
            keys: ["p2"],
            overwrite: true,
            detect: async () => {
                character.profile.appearance.setPosePortrait("p2", placed);
                return crop;
            },
        });
        expect(written).toEqual([]);
        expect(report).toMatchObject({ framed: 0, kept: 1, characters: [{ outcomes: [{ key: "p2", result: "skipped" }] }] });
    });
});

describe("framing avatars after an art edit", () => {
    afterEach(() => vi.unstubAllGlobals());

    /** The run after p1's picture was replaced; `during` happens while the detector looks at the new one. */
    async function afterReplacing(during: (character: Character) => void = () => undefined) {
        const { ctx, detect } = setup({ "new-art": crop });
        const character = preset();
        character.profile.appearance.setAvatarPortrait("p1", null);
        const before = Character.fromJSON(structuredClone(character.toJSON()));
        character.profile.appearance.setPoseAsset("p1", "new-art");
        const committed: { follows?: (earlier: Character) => boolean }[] = [];
        const cast = {
            getCharacter: () => character,
            commitCharacterRecord: (_record: unknown, _label: unknown, follows?: (earlier: Character) => boolean) => { committed.push({ follows }); return true; },
        };
        const get = ctx.services.get.bind(ctx.services);
        const withCast = { services: { get: (name: Services) => name === Services.Character ? cast : get(name) } } as unknown as WorkspaceContext;
        const report = await autoFrameAfterArtChange(withCast, character, captureAvatarLooks(before), async layers => {
            during(character);
            return detect(layers);
        });
        return { committed, before, character, report };
    }

    it("belongs to the edit that changed the picture, and to no other", async () => {
        const { committed, before, character } = await afterReplacing();
        expect(committed).toHaveLength(1);
        expect(committed[0].follows?.(before)).toBe(true);
        expect(committed[0].follows?.(Character.fromJSON(structuredClone(character.toJSON())))).toBe(false);
    });

    it("writes nothing when the picture was taken back while the detector looked at it", async () => {
        const { committed, report } = await afterReplacing(character => character.profile.appearance.setPoseAsset("p1", "a1"));
        expect(committed).toEqual([]);
        expect(report).toMatchObject({ framed: 0, noHead: 0, characters: [{ outcomes: [] }] });
    });

    /** Pictures decode to a tag naming their asset, so the fake model can answer per picture. */
    function setup(model: Record<string, typeof crop | null>) {
        vi.stubGlobal("createImageBitmap", async (blob: Blob) => ({ asset: await blob.text(), width: 100, height: 200, close: () => undefined }));
        const assets = {
            getAssets: () => ({ [AssetType.Image]: new Proxy({}, { get: (_target, id) => ({ id }) }) }),
            fetch: async (asset: { id: string }) => ({ success: true, data: { data: new TextEncoder().encode(asset.id) } }),
        };
        const ctx = { services: { get: (name: string) => (name === Services.Assets ? assets : undefined) } } as unknown as WorkspaceContext;
        const detect = vi.fn(async (layers: readonly ImageBitmap[]) => model[(layers[0] as unknown as { asset: string }).asset] ?? null);
        return { ctx, detect };
    }

    it("frames a differential whose picture changed and that has no framing of its own", async () => {
        const { ctx, detect } = setup({});
        const character = preset();
        const before = captureAvatarLooks(character);
        character.profile.appearance.setPoseAsset("p4", "a4");
        expect(await avatarKeysAfterArtChange(ctx, character, before, detect)).toEqual(["p4"]);
        // Nothing to compare for a differential with no framing, so the detector was not asked.
        expect(detect).not.toHaveBeenCalled();
    });

    it("refits a framing the detector placed on the old picture, keeps one the author placed", async () => {
        const { ctx, detect } = setup({ a2: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, a1: { x: 0.2, y: 0.2, w: 0.3, h: 0.15 } });
        const character = preset();
        const before = captureAvatarLooks(character);
        // p2's framing is what the detector finds on a2; p1's (an entry framing) is not what it finds on a1.
        character.profile.appearance.setPoseAsset("p2", "b2");
        character.profile.appearance.setPoseAsset("p1", "b1");
        expect(await avatarKeysAfterArtChange(ctx, character, before, detect)).toEqual(["p2"]);
    });

    it("leaves differentials whose pictures did not change, and hand-drawn avatars", async () => {
        const { ctx, detect } = setup({});
        const character = preset();
        const before = captureAvatarLooks(character);
        character.profile.appearance.setPoseAsset("p3", "b3");
        expect(await avatarKeysAfterArtChange(ctx, character, before, detect)).toEqual([]);
    });
});
