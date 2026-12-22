import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeAssetSetAxis, type AssetSet, type AssetSetCandidate } from "@shared/types/assetSet";
import { PUPPET_APPEARANCE_KINDS } from "@shared/utils/characterAppearanceKinds";
import { createTestLintContext } from "@/lib/lint/testContext";
import { ASSETS_LINT_RULES } from "@/lib/lint/rules/assets";
import { collectAssetReferences } from "../assets/assetDeleteGuard";
import { AssetType } from "../assets/assetTypes";
import { CharacterProfile } from "../character/CharacterProfile";
import { ReferenceService } from "./ReferenceService";
import { Services, type WorkspaceContext } from "../services";

/**
 * The installed plugins, as the main process would list them. Empty unless a test says otherwise, so
 * every test that is not about plugin data reads a project with none.
 */
const installedPlugins: { value: unknown[] } = { value: [] };
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        plugins: { list: async () => ({ success: true, data: { plugins: installedPlugins.value } }) },
    }),
}));
beforeEach(() => {
    installedPlugins.value = [];
});

/**
 * `ReferenceService.getIndexResult()` — the answer everything that deletes on this index's word has
 * to consult first.
 *
 * The failure this is about is silent by construction: a slice that throws is caught, logged to the
 * console nobody is reading, and contributes an empty list that is indistinguishable from a project
 * where nothing uses anything. These cases drive the real `buildAll` with one dependency broken at
 * a time, because the point is that the *service* notices, not that the model can hold a gap.
 */

type MountOptions = {
    stories?: Array<{ id: string; name: string }>;
    storyLoadFails?: string;
    animations?: Array<{ id: string; name: string }>;
    animationLoadFails?: string;
    waitForLibrary?: Promise<void>;
    librarySubscriptions?: { active: number };
    /** Break the incremental rescan (`onDocumentChanged`), not the initial build. */
    storyRescanFails?: boolean;
    blueprintFails?: boolean;
    blueprintNodes?: Record<string, unknown>;
    /** Node types the catalogue admits to knowing; everything else reads as unknown. */
    knownNodeTypes?: readonly string[];
    charactersFail?: boolean;
    characters?: unknown[];
    customCommands?: unknown[];
    customCommandsUnreadable?: boolean;
    /** Records what the service subscribes to, so a rescan trigger can be fired at it. */
    hooks?: {
        setsChanged?: () => void; storyLoads?: string[]; configChanged?: () => void;
        storyLibraryChanged?: () => void; animationsChanged?: () => void; commandsChanged?: () => void;
    };
    sets?: AssetSet[];
    assets?: AssetSetCandidate[];
    /** `.nlproj` `app.letterbox`, read through the project service; a holder so a test can change it. */
    letterbox?: { value: unknown };
    projectConfigFails?: boolean;
    /** The project's default font stack, which is a reference site like any other. */
    projectFonts?: ReadonlyArray<{ assetId: string }>;
    designFails?: boolean;
    /** The library, by asset id. Only these ids count when plugin data is swept. */
    libraryAssetIds?: readonly string[];
    /** Plugin stores on disk, by store namespace (`plugin__<id>__<namespace>`). */
    pluginStores?: Record<string, unknown>;
    /** Store namespaces that exist on disk and will not parse. */
    unreadablePluginStores?: readonly string[];
    /** Records the store-write listener, so a plugin's own save can be fired at the service. */
    storeWrites?: { listener?: (namespace: string) => void };
};

const noop = () => () => { };

function mount(options: MountOptions = {}): ReferenceService {
    const stories = options.stories ?? [];
    const storyLoads = options.hooks?.storyLoads;
    const ctx = {
        services: {
            get: (id: Services) => {
                switch (id) {
                    case Services.Story:
                        return {
                            loadLibrary: async () => { await options.waitForLibrary; },
                            listStories: () => stories,
                            loadStory: async (storyId: string) => {
                                storyLoads?.push(storyId);
                                if (storyId === options.storyLoadFails) {
                                    throw new Error("story will not parse");
                                }
                                return { id: storyId, scenes: {} };
                            },
                            getStoryDocument: (storyId: string) => {
                                if (options.storyRescanFails) {
                                    throw new Error("story will not parse");
                                }
                                return { id: storyId, scenes: {} };
                            },
                            listAnimationAssets: () => options.animations ?? [],
                            loadAnimationAsset: async (id: string) => {
                                if (id === options.animationLoadFails) throw new Error("animation will not parse");
                                return { id, name: id, sequences: [] };
                            },
                            onDocumentChanged: noop,
                            onLibraryChanged: (handler: () => void) => {
                                if (options.hooks) options.hooks.storyLibraryChanged = handler;
                                if (options.librarySubscriptions) options.librarySubscriptions.active += 1;
                                return () => {
                                    if (options.librarySubscriptions) options.librarySubscriptions.active -= 1;
                                };
                            },
                            onAnimationsChanged: (handler: () => void) => {
                                if (options.hooks) options.hooks.animationsChanged = handler;
                                return () => {};
                            },
                        };
                    case Services.Voice:
                        return {
                            getConfiguration: () => ({ voicedLocales: [] }),
                            loadDocument: async () => ({ locale: "en", units: {} }),
                            onDocumentChanged: noop,
                        };
                    case Services.LocalBlueprint:
                        return {
                            getBlueprintDocument: () => {
                                if (options.blueprintFails) {
                                    throw new Error("blueprint document will not load");
                                }
                                if (!options.blueprintNodes) {
                                    return { ownerRecords: {}, blueprints: {} };
                                }
                                return {
                                    ownerRecords: { globalMain: { blueprintId: "bp-1" } },
                                    blueprints: {
                                        "bp-1": {
                                            id: "bp-1",
                                            name: "Main",
                                            graphs: { events: { "g-1": { graph: { nodes: options.blueprintNodes } } }, functions: {} },
                                        },
                                    },
                                };
                            },
                        };
                    case Services.BlueprintNodeCatalog:
                        return {
                            get: (type: string) => (options.knownNodeTypes?.includes(type) ? { type, pins: [] } : undefined),
                            resolveCatalogEntry: (type: string) => ({ displayName: type, pins: [] }),
                        };
                    case Services.UIDocument:
                        return { getDocument: () => ({ elements: {} }), onDocumentChanged: noop };
                    case Services.UIGraph:
                        return { onGraphsChanged: noop };
                    case Services.AssetSets:
                        return {
                            listSets: () => options.sets ?? [],
                            onSetsChanged: (handler: () => void) => {
                                if (options.hooks) {
                                    options.hooks.setsChanged = handler;
                                }
                                return () => { };
                            },
                        };
                    case Services.Assets:
                        return {
                            getAssets: () => ({
                                image: Object.fromEntries(options.assets
                                    ? options.assets.map(asset => [asset.id, asset])
                                    : (options.libraryAssetIds ?? []).map(id => [id, { id }])),
                            }),
                            getEvents: () => ({ on: () => () => { } }),
                        };
                    case Services.ServiceAssets:
                        return {
                            readStore: async (namespace: string) => {
                                if (options.unreadablePluginStores?.includes(namespace)) {
                                    return { ok: false, error: { code: "PARSE_ERROR", message: "will not parse" } };
                                }
                                const data = options.pluginStores?.[namespace];
                                return data === undefined
                                    ? { ok: false, error: { code: "NOT_FOUND", message: "missing" } }
                                    : { ok: true, data };
                            },
                            onStoreWritten: (listener: (namespace: string) => void) => {
                                if (options.storeWrites) {
                                    options.storeWrites.listener = listener;
                                }
                                return () => { };
                            },
                        };
                    case Services.Character:
                        return {
                            listCharacter: () => {
                                if (options.charactersFail) {
                                    throw new Error("character store is unreadable");
                                }
                                return options.characters ?? [];
                            },
                            subscribe: noop,
                        };
                    case Services.StoryCustomCommands:
                        return {
                            listCommands: () => options.customCommands ?? [],
                            isUnreadable: () => options.customCommandsUnreadable === true,
                            onCommandsChanged: (handler: () => void) => {
                                if (options.hooks) {
                                    options.hooks.commandsChanged = handler;
                                }
                                return () => { };
                            },
                        };
                    case Services.Project:
                        return {
                            getProjectConfig: () => {
                                if (options.projectConfigFails) {
                                    throw new Error("the project file is unreadable");
                                }
                                return { app: { letterbox: options.letterbox?.value } };
                            },
                            onConfigChanged: (handler: () => void) => {
                                if (options.hooks) {
                                    options.hooks.configChanged = handler;
                                }
                                return () => { };
                            },
                        };
                    case Services.Brand:
                        return {
                            listFonts: () => {
                                if (options.designFails) {
                                    throw new Error("the design document is unreadable");
                                }
                                return options.projectFonts ?? [];
                            },
                            onFontsChanged: noop,
                        };
                    default:
                        throw new Error(`Unexpected service lookup: ${String(id)}`);
                }
            },
        },
    } as unknown as WorkspaceContext;

    const service = new ReferenceService();
    service.setContext(ctx);
    return service;
}

describe("ReferenceService and what an asset set resolves to", () => {
    it("re-reads the stories when the set declarations change", async () => {
        // The defect this pins: a story slice records a row naming a set as a use of the files that
        // set resolves to. Dissolve the set and the index still claims the row uses those files, so
        // the project check reports nothing over a row that now names an id the project does not
        // have - and it only surfaces after a reload.
        const hooks: { setsChanged?: () => void; storyLoads: string[] } = { storyLoads: [] };
        const service = mount({ stories: [{ id: "s1", name: "Main Story" }], hooks });

        await service.ensureReady();
        expect(hooks.storyLoads).toEqual(["s1"]);

        hooks.setsChanged?.();
        await service.flushPendingRebuilds();

        expect(hooks.storyLoads).toEqual(["s1", "s1"]);
    });

    it("rebuilds blueprint references when a set is removed", async () => {
        const hooks: { setsChanged?: () => void } = {};
        const sets: AssetSet[] = [{
            id: "set-1", name: "Picture", type: "image", filter: [], axis: makeAssetSetAxis("locale", ["en"]),
        }];
        const service = mount({
            hooks, sets, assets: [{ id: "img-1", type: "image", tags: ["locale:en"] }],
            blueprintNodes: { n1: { id: "n1", type: "blueprint.image.assetLiteral", params: { asset: "set-1" } } },
            knownNodeTypes: ["blueprint.image.assetLiteral"],
        });
        await service.ensureReady();
        expect(service.getReferences("img-1")).toHaveLength(1);

        sets.length = 0;
        hooks.setsChanged?.();
        await service.flushPendingRebuilds();

        expect(service.getReferences("img-1")).toHaveLength(0);
        expect(service.getReferences("set-1")).toHaveLength(1);
    });
});

describe("ReferenceService lifecycle", () => {
    it("releases subscriptions installed by an initial build that was running during disposal", async () => {
        let release: () => void = () => {};
        const waitForLibrary = new Promise<void>(resolve => { release = resolve; });
        const librarySubscriptions = { active: 0 };
        const service = mount({ waitForLibrary, librarySubscriptions });
        const building = service.ensureReady();
        const closing = service.dispose(service.getContext());
        release();
        await building;
        await closing;

        expect(librarySubscriptions.active).toBe(0);
        expect(service.isReady()).toBe(false);
    });
});

describe("ReferenceService.getIndexResult", () => {
    it("reports an index that has never been built as incomplete, not as empty", async () => {
        // Every asset in the project is unreferenced to an index that has read nothing, so this is
        // the state in which "delete the unused ones" would delete the project.
        const service = mount();

        expect(service.getIndexResult()).toEqual({ complete: false, gaps: [{ reason: "indexNotBuilt" }] });
    });

    it("is complete once every slice has been read", async () => {
        const service = mount({ stories: [{ id: "s1", name: "Main Story" }] });

        await service.ensureReady();

        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
    });

    it("names the slice that threw", async () => {
        const service = mount({ blueprintFails: true });

        await service.ensureReady();
        const result = service.getIndexResult();

        expect(result.complete).toBe(false);
        expect(result.gaps).toEqual([{ reason: "sliceFailed", slice: "blueprint", location: "Blueprint" }]);
    });

    it("names the document that would not load, by the name the author gave it", async () => {
        const service = mount({ stories: [{ id: "s1", name: "Main Story" }], storyLoadFails: "s1" });

        await service.ensureReady();
        const result = service.getIndexResult();

        expect(result.complete).toBe(false);
        expect(result.gaps).toEqual([{
            reason: "documentUnreadable",
            slice: "story",
            location: "Main Story",
            // A story that will not open is reached through its own row in the Story panel.
            target: { kind: "storyEntry", storyId: "s1", storyName: "Main Story" },
        }]);
    });

    it("collects a gap from each slice that failed", async () => {
        const service = mount({ blueprintFails: true, charactersFail: true });

        await service.ensureReady();

        expect(service.getIndexResult().gaps.map(gap => gap.slice).sort()).toEqual(["blueprint", "character"]);
    });

    it("drops a gap once the slice reads cleanly again", async () => {
        // A gap that outlived its cause would leave the index permanently incomplete, and the
        // delete guard permanently refusing.
        const service = mount({ stories: [{ id: "s1", name: "Main Story" }], storyLoadFails: "s1" });
        await service.ensureReady();
        expect(service.getIndexResult().complete).toBe(false);

        const healed = mount({ stories: [{ id: "s1", name: "Main Story" }] });
        await healed.ensureReady();

        expect(healed.getIndexResult().complete).toBe(true);
    });
});

describe("the incremental story rescan", () => {
    /** The path `onDocumentChanged` runs, which is the one that runs on every scene edit. */
    const rescan = (service: ReferenceService, storyId: string) =>
        (service as unknown as { rebuildStorySlice(id: string): void }).rebuildStorySlice(storyId);

    it("keeps the gap when a story that is still in the library will not read", async () => {
        // The build path reports this correctly; the rescan path used to clear the gap it should
        // raise, so a project that opened clean went back to reporting full coverage the moment an
        // edit made a document unreadable - with that story's references already dropped.
        const service = mount({ stories: [{ id: "s1", name: "Main Story" }], storyRescanFails: true });
        await service.ensureReady();
        expect(service.getIndexResult().complete).toBe(true);

        rescan(service, "s1");

        expect(service.getIndexResult()).toEqual({
            complete: false,
            gaps: [{
                reason: "documentUnreadable",
                slice: "story",
                location: "Main Story",
                target: { kind: "storyEntry", storyId: "s1", storyName: "Main Story" },
            }],
        });
    });

    it("reports nothing for a story that has been deleted", async () => {
        // The other failure that arrives at the same catch. A story that is gone contributes no
        // references and no doubt, and a gap here would never clear.
        const service = mount({ stories: [], storyRescanFails: true });
        await service.ensureReady();

        rescan(service, "deleted-story");

        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
    });

    it("clears an unreadable story's gap when that story is removed", async () => {
        const stories = [{ id: "s1", name: "Main Story" }];
        const hooks: { storyLibraryChanged?: () => void } = {};
        const service = mount({ stories, storyLoadFails: "s1", hooks });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await service.ensureReady();
        expect(service.getIndexResult().complete).toBe(false);

        stories.length = 0;
        hooks.storyLibraryChanged?.();
        await service.flushPendingRebuilds();

        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
        warn.mockRestore();
    });

    it("clears an unreadable motion's gap when that motion is removed", async () => {
        const animations = [{ id: "a1", name: "Motion" }];
        const hooks: { animationsChanged?: () => void } = {};
        const service = mount({ animations, animationLoadFails: "a1", hooks });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await service.ensureReady();
        expect(service.getIndexResult().complete).toBe(false);

        animations.length = 0;
        hooks.animationsChanged?.();
        await service.flushPendingRebuilds();

        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
        warn.mockRestore();
    });
});

describe("nodes the catalogue does not know", () => {
    it("reports a gap rather than reading silence as coverage", async () => {
        // `resolveCatalogEntry` answers for an unknown type with a two-exec-pin stub, so it can
        // never throw and never says "unknown". Asking it alone reported an uninstalled plugin's
        // nodes as holding no assets at all.
        const service = mount({
            blueprintNodes: { n1: { id: "n1", type: "acme.showBanner", params: { banner: "img-1" } } },
            knownNodeTypes: [],
        });

        await service.ensureReady();
        const result = service.getIndexResult();

        expect(result.complete).toBe(false);
        expect(result.gaps).toEqual([
            expect.objectContaining({ reason: "unknownNodeType", slice: "blueprint" }),
        ]);
    });

    it("says nothing about a node type the catalogue has", async () => {
        const service = mount({
            blueprintNodes: { n1: { id: "n1", type: "blueprint.flow.branch", params: {} } },
            knownNodeTypes: ["blueprint.flow.branch"],
        });

        await service.ensureReady();

        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
    });
});

/**
 * The project's default fonts are the one asset use that lives outside every document the other
 * five slices walk, so nothing else in this index can catch them going missing.
 */
describe("assets a character and a custom command use", () => {
    const row = (id: string, payload: unknown) => ({ id, kind: "action", parentId: null, childrenIds: [], payload });

    it("counts every frame of an animated pose and the sounds a behaviour plays", async () => {
        const profile = CharacterProfile.create("bea", "Bea");
        profile.appearance.adopt({
            kind: "preset",
            poses: [{ id: "wave", name: "Wave", assetId: "f1", sequence: { frameAssetIds: ["f1", "f2", "f3"], fps: 12, loop: true } }],
            defaultPoseId: "wave",
        });
        profile.getBehaviours = () => ({ speakStart: [row("r1", { action: "audio", assetId: "chirp" })] }) as never;
        const service = mount({ characters: [{ profile }] });
        await service.ensureReady();
        expect([...service.getReferencedAssetIds()].sort()).toEqual(["chirp", "f1", "f2", "f3"]);
        // The first frame is the pose's own picture, and is one use of it.
        expect(service.getReferences("f1")).toHaveLength(1);
        expect(service.getReferences("chirp")[0]).toMatchObject({ label: "Bea", target: { kind: "character", characterId: "bea" } });
    });

    it("counts what a custom command's rows use, and follows an edit to them", async () => {
        vi.useFakeTimers();
        try {
            const hooks: NonNullable<MountOptions["hooks"]> = {};
            const command = { id: "c1", name: "Shake", params: [], rows: [{ block: row("r1", { action: "audio", assetId: "thud" }), bindings: [] }] };
            const service = mount({ customCommands: [command], hooks });
            await service.ensureReady();
            expect(service.getReferences("thud")).toEqual([expect.objectContaining({ kind: "story", label: "Shake" })]);
            command.rows[0].block = row("r1", { action: "audio", assetId: "crash" });
            hooks.commandsChanged?.();
            await service.flushPendingRebuilds();
            expect(service.getReferences("thud")).toEqual([]);
            expect(service.getReferences("crash")).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("is not complete while the custom commands will not read", async () => {
        const service = mount({ customCommandsUnreadable: true });
        await service.ensureReady();
        expect(service.getIndexResult()).toMatchObject({ complete: false, gaps: [{ reason: "documentUnreadable", slice: "story" }] });
    });
});

/**
 * A character drawn by a runtime names one library asset, its model, and nothing else in the project
 * names it. Read as a layered character it has no layers, so the model looked unused and deletable
 * while the build packaged it.
 */
describe("the model of a character drawn by a runtime", () => {
    const hiyori = (kind: (typeof PUPPET_APPEARANCE_KINDS)[number], assetId: string | null = "model-1") => {
        const profile = CharacterProfile.create("c-hiyori", "Hiyori", kind);
        profile.appearance.setPuppetAsset(assetId);
        return { profile };
    };
    const missingAndUnused = async (service: ReferenceService, libraryIds: readonly string[]) => {
        const referencedAssetIds = service.getReferencedAssetIds();
        const ctx = createTestLintContext({
            assets: libraryIds.map(id => ({ id, type: AssetType.Model, name: id, ext: "", meta: {}, tags: [] })),
            referencedAssetIds,
            assetReferences: service.getReferencesForAll([...referencedAssetIds]),
            assetIndex: service.getIndexResult(),
            characters: [{ id: "c-hiyori", name: "Hiyori", assetIds: [] }],
        });
        const run = async (id: string) => await ASSETS_LINT_RULES.find(rule => rule.id === id)!.run(ctx, {});
        return { unused: await run("assets/unused"), missing: await run("assets/missing") };
    };

    it.each(PUPPET_APPEARANCE_KINDS)("counts as used by a %s character, and says where", async kind => {
        const service = mount({ characters: [hiyori(kind)] });
        await service.ensureReady();
        expect(service.getReferences("model-1")).toEqual([{
            id: "char:c-hiyori:model",
            assetId: "model-1",
            kind: "character",
            label: "Hiyori",
            detail: "Model",
            field: "appearance.model",
            target: { kind: "character", characterId: "c-hiyori" },
        }]);
    });

    it("is not listed among the unused assets", async () => {
        const service = mount({ characters: [hiyori("live2d")] });
        await service.ensureReady();
        const { unused, missing } = await missingAndUnused(service, ["model-1", "model-2"]);
        expect(unused.map(finding => finding.messageParams)).toEqual([{ asset: "model-2" }]);
        expect(missing).toEqual([]);
    });

    it("holds back a delete, naming the character", async () => {
        const service = mount({ characters: [hiyori("live2d")] });
        const report = await collectAssetReferences(service, ["model-1"], [AssetType.Model]);
        expect(report.checked).toBe(true);
        expect(report.references.get("model-1")).toEqual([expect.objectContaining({ label: "Hiyori", detail: "Model" })]);
    });

    it("is reported missing at the character once its file is gone", async () => {
        const service = mount({ characters: [hiyori("spine")] });
        await service.ensureReady();
        const { missing } = await missingAndUnused(service, []);
        expect(missing).toEqual([expect.objectContaining({
            messageParams: { location: "Model › Hiyori (appearance.model)" },
            location: { kind: "character", characterId: "c-hiyori", characterName: "Hiyori" },
            target: { kind: "character", characterId: "c-hiyori" },
        })]);
    });

    it("names nothing while no model is chosen", async () => {
        const service = mount({ characters: [hiyori("live2d", null)] });
        await service.ensureReady();
        expect([...service.getReferencedAssetIds()]).toEqual([]);
        expect(service.getIndexResult().complete).toBe(true);
    });

    it("leaves a set id unexpanded, since the build resolves no set there", async () => {
        const set: AssetSet = { id: "set-1", name: "Set", type: AssetType.Model, filter: [], axis: makeAssetSetAxis("locale", ["en"]) };
        const service = mount({
            characters: [hiyori("live2d", "set-1")],
            sets: [set],
            assets: [{ id: "model-1", type: AssetType.Model, tags: ["locale:en"] }],
        });
        await service.ensureReady();
        expect([...service.getReferencedAssetIds()]).toEqual(["set-1"]);
    });
});

describe("the dialog avatars a character was given", () => {
    const sitesOf = (service: ReferenceService, assetId: string) =>
        service.getReferences(assetId).map(({ id, label, detail, field, target }) => ({ id, label, detail, field, target }));

    it("counts the default avatar, the only one a character drawn by a runtime has", async () => {
        const profile = CharacterProfile.create("c-hiyori", "Hiyori", "live2d");
        profile.setDefaultAvatarAssetId("face");
        const service = mount({ characters: [{ profile }] });
        await service.ensureReady();
        expect(sitesOf(service, "face")).toEqual([{
            id: "char:c-hiyori:avatar",
            label: "Hiyori",
            detail: "Default dialog avatar",
            field: "avatar",
            target: { kind: "character", characterId: "c-hiyori" },
        }]);
    });

    it("counts a pose's own avatar, and never shows the id of a pose that is gone", async () => {
        const profile = CharacterProfile.create("c-aoi", "Aoi");
        profile.appearance.adopt({
            kind: "preset",
            poses: [{ id: "p1", name: "Smile", assetId: "smile" }],
            defaultPoseId: "p1",
            avatars: { p1: { overrideAssetId: "smile-face" }, p2: { overrideAssetId: "old-face" }, p3: { baked: "abc" } },
        });
        const service = mount({ characters: [{ profile }] });
        await service.ensureReady();
        expect([...service.getReferencedAssetIds()].sort()).toEqual(["old-face", "smile", "smile-face"]);
        expect(sitesOf(service, "smile-face")[0].detail).toBe("Smile › Dialog avatar");
        // Still in the document, so a build still carries it.
        expect(sitesOf(service, "old-face")[0].detail).toBe("Dialog avatar");
    });

    it("names a layered look by its tags, and counts every file of a set chosen as an avatar", async () => {
        const profile = CharacterProfile.create("c-mei", "Mei", "layered");
        profile.appearance.adopt({
            kind: "layered",
            canvas: null,
            axes: [
                { id: "x1", name: "Face", tags: [{ id: "t1", name: "Happy" }], defaultTagId: "t1" },
                { id: "x2", name: "Outfit", tags: [{ id: "t2", name: "Coat" }], defaultTagId: "t2" },
            ],
            layers: [],
            snapshots: [],
            avatars: { "t1+t2": { overrideAssetId: "set-1" } },
        });
        const set: AssetSet = { id: "set-1", name: "Set", type: AssetType.Image, filter: [], axis: makeAssetSetAxis("locale", ["en", "ja"]) };
        const service = mount({
            characters: [{ profile }],
            sets: [set],
            assets: [
                { id: "mei-en", type: AssetType.Image, tags: ["locale:en"] },
                { id: "mei-ja", type: AssetType.Image, tags: ["locale:ja"] },
            ],
        });
        await service.ensureReady();
        expect([...service.getReferencedAssetIds()].sort()).toEqual(["mei-en", "mei-ja"]);
        expect(sitesOf(service, "mei-ja")[0].detail).toBe("Happy + Coat › Dialog avatar");
    });
});

describe("the project design slice", () => {
    it("reports the default font stack as a reference", async () => {
        const service = mount({ projectFonts: [{ assetId: "font-a" }, { assetId: "font-b" }] });
        await service.ensureReady();

        expect(service.isReferenced("font-a")).toBe(true);
        // The rung's place in the stack is what an author would recognise the row by.
        expect(service.getReferences("font-b")).toEqual([
            {
                id: "design:font:font-b",
                assetId: "font-b",
                kind: "design",
                label: "Default fonts",
                field: "fonts[2]",
                // Project ▸ Design, at the font stack: where the stack is edited.
                target: { kind: "projectPage", page: "design", part: "fonts" },
            },
        ]);
    });

    // The built-in stacks are CSS literals with no file behind them, and `isLibraryAssetId` is what
    // keeps them out of an index whose whole purpose is answering "may I delete this file".
    it("ignores the built-in system stacks", async () => {
        const service = mount({ projectFonts: [{ assetId: "builtin:font:serif" }] });
        await service.ensureReady();

        expect(service.getReferencedAssetIds().size).toBe(0);
        expect(service.getIndexResult().complete).toBe(true);
    });

    it("reports a gap - narrowed to fonts - when the design document will not read", async () => {
        const service = mount({ designFails: true });
        await service.ensureReady();

        expect(service.getIndexResult().gaps).toEqual([
            {
                reason: "sliceFailed",
                slice: "design",
                location: "Default fonts",
                affects: ["font"],
                target: { kind: "projectPage", page: "design", part: "fonts" },
            },
        ]);
    });
});

/**
 * The letterbox picture is named in `.nlproj` and nowhere else, so this slice is the only thing that
 * stops the project check calling a picture drawn around every screen unused.
 */
describe("the project settings slice", () => {
    const PICTURE = "6f0e8f7c-1d2b-4c3a-9e8f-7a6b5c4d3e2f";

    it("reports the letterbox picture as a reference, pointing at the setting", async () => {
        const service = mount({ letterbox: { value: { color: "#000000", image: { assetId: PICTURE, fillMode: "cover" } } } });
        await service.ensureReady();

        expect(service.getReferences(PICTURE)).toEqual([
            expect.objectContaining({
                assetId: PICTURE,
                kind: "projectSettings",
                field: "letterbox.image",
                target: { kind: "projectPage", page: "settings", part: "letterbox" },
            }),
        ]);
        expect(service.getIndexResult().complete).toBe(true);
    });

    it("follows the setting when the project file changes", async () => {
        vi.useFakeTimers();
        try {
            const letterbox = { value: { color: "#000000", image: { assetId: PICTURE, fillMode: "cover" } } as unknown };
            const hooks: { configChanged?: () => void } = {};
            const service = mount({ letterbox, hooks });
            await service.ensureReady();
            expect(service.isReferenced(PICTURE)).toBe(true);

            letterbox.value = { color: "#000000", image: null };
            hooks.configChanged?.();
            await vi.runAllTimersAsync();

            expect(service.isReferenced(PICTURE)).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it("reports a gap - narrowed to images - when the project file will not read", async () => {
        const service = mount({ projectConfigFails: true });
        await service.ensureReady();

        expect(service.getIndexResult().gaps).toEqual([
            expect.objectContaining({
                reason: "sliceFailed",
                slice: "projectSettings",
                affects: ["image"],
                target: { kind: "projectPage", page: "settings", part: "letterbox" },
            }),
        ]);
    });
});

/**
 * A plugin's published data ships inside the game, and the build carries every library asset it
 * names. The index has to say the same, or a picture only the Gallery shows reads as unused.
 */
describe("the plugin data slice", () => {
    const GALLERY_STORE = "plugin__narraleaf.gallery__narraleaf.gallery.items";
    const WASHROOM = "b1a0c227-b4db-4156-875d-d2809aaa4c48";
    const ENTRY_ID = "0f3c2a44-1111-4222-8333-944455556666";
    const gallery = (enabled = true) => ({
        pluginId: "narraleaf.gallery",
        enabled,
        manifest: {
            id: "narraleaf.gallery",
            name: "Gallery",
            entries: { runtime: "runtime.js" },
            contributes: { runtimeData: ["narraleaf.gallery.items"] },
        },
    });
    const catalog = { entries: [{ id: ENTRY_ID, variants: [{ imageAssetId: WASHROOM }] }] };

    it("reports an asset the published data names, under the plugin's own name", async () => {
        installedPlugins.value = [gallery()];
        const service = mount({ libraryAssetIds: [WASHROOM], pluginStores: { [GALLERY_STORE]: catalog } });
        await service.ensureReady();

        expect(service.getReferences(WASHROOM)).toEqual([
            expect.objectContaining({ assetId: WASHROOM, kind: "plugin", label: "Gallery" }),
        ]);
        expect(service.getIndexResult()).toEqual({ complete: true, gaps: [] });
    });

    it("does not read an entry's own id as an asset", async () => {
        // The catalogue keys its entries by id-shaped strings. Reading one as an asset would give
        // `assets/missing` a dangling reference for every entry in the Gallery.
        installedPlugins.value = [gallery()];
        const service = mount({ libraryAssetIds: [WASHROOM], pluginStores: { [GALLERY_STORE]: catalog } });
        await service.ensureReady();

        expect(service.getReferencedAssetIds()).toEqual(new Set([WASHROOM]));
    });

    it("reads nothing from a plugin that is switched off, which the build does not package", async () => {
        installedPlugins.value = [gallery(false)];
        const service = mount({ libraryAssetIds: [WASHROOM], pluginStores: { [GALLERY_STORE]: catalog } });
        await service.ensureReady();

        expect(service.isReferenced(WASHROOM)).toBe(false);
    });

    it("reports a store that exists and will not read, by the plugin's name", async () => {
        installedPlugins.value = [gallery()];
        const service = mount({ libraryAssetIds: [WASHROOM], unreadablePluginStores: [GALLERY_STORE] });
        await service.ensureReady();

        expect(service.getIndexResult().gaps).toEqual([
            { reason: "documentUnreadable", slice: "plugin", location: "Gallery" },
        ]);
    });

    it("re-reads when the plugin writes its store", async () => {
        installedPlugins.value = [gallery()];
        const stores: Record<string, unknown> = {};
        const storeWrites: { listener?: (namespace: string) => void } = {};
        const service = mount({ libraryAssetIds: [WASHROOM], pluginStores: stores, storeWrites });
        await service.ensureReady();
        expect(service.isReferenced(WASHROOM)).toBe(false);

        stores[GALLERY_STORE] = catalog;
        storeWrites.listener?.(GALLERY_STORE);
        await service.flushPendingRebuilds();

        expect(service.isReferenced(WASHROOM)).toBe(true);
    });
});
