import { Service } from "../Service";
import { Services, WorkspaceContext } from "../services";
import { StoryService } from "../story/StoryService";
import { UIDocumentService } from "../ui-editor/UIDocumentService";
import { UIGraphService } from "../ui-editor/UIGraphService";
import { LocalBlueprintService } from "../ui-editor/LocalBlueprintService";
import { BlueprintNodeCatalogService } from "../ui-editor/BlueprintNodeCatalogService";
import { VoiceService } from "../voice/VoiceService";
import { CharacterService } from "../core/CharacterService";
import type { CharacterAppearance } from "../character/CharacterAppearance";
import type { CharacterProfile } from "../character/CharacterProfile";
import { BrandService } from "../brand/BrandService";
import { ProjectService } from "../core/ProjectService";
import { AssetsService } from "../core/AssetsService";
import { AssetSetService } from "../assets/AssetSetService";
import { resolveAssetSetContents, type AssetSet, type AssetSetCandidate } from "@shared/types/assetSet";
import {
    assetNameGapToIndexGap,
    buildReferenceIndex,
    CHARACTER_MODEL_FIELD,
    extractBlueprintAssetReferences,
    extractCharacterAssetReferences,
    extractCustomCommandAssetReferences,
    extractLetterboxReferences,
    PROJECT_LETTERBOX_TARGET,
    extractPluginDataAssetReferences,
    extractProjectFontReferences,
    extractStoryAnimationAssetReferences,
    scanStoryAssetReferences,
    splitAssetSetReferences,
    type AssetSetExpander,
    extractUIDocumentAssetReferences,
    extractVoiceAssetReferences,
    type AssetReference,
    type PublishedPluginStore,
    type ReferenceIndexGap,
    type ReferenceIndexResult,
    type ReferenceScannableCharacter,
    type ReferenceScannableCharacterAsset,
    type ReferenceSliceKind,
} from "./referenceModel";
import { lookupAssetIdForToken } from "@/lib/workspace/assets/assetUrlTokens";
import { uiAssetSlotAcceptsSets } from "@shared/build/uiAssetSlots";
import { characterAvatarKeyLabel } from "@shared/utils/characterAvatar";
import { BLUEPRINT_SET_LEGAL_PARAM_KEYS } from "@shared/build/blueprintAssetSlots";
import { parsePluginStore, pluginStoreNamespace } from "@shared/utils/pluginStorage";
import { FsRejectErrorCode } from "@shared/types/os";
import { getInterface } from "@/lib/app/bridge";
import { i18nStore, translate } from "@/lib/i18n/store";
import type { TranslationKey } from "@shared/i18n";
import { normalizeLetterboxConfiguration } from "@shared/types/letterbox";
import { pluginDisplayName } from "@shared/utils/pluginDisplayText";
import { workspacePluginSession } from "@/lib/plugins/workspacePluginSession";
import type { StoryCustomCommandService } from "../story/StoryCustomCommandService";
import { ServiceAssetsService } from "../core/ServiceAssetsService";
import { catalogAssetPins, createAssetNameDescriber } from "./assetNameCatalog";
import {
    extractStoryVariableWrites,
    findAssetNameGaps,
    type AssetNameGap,
    type AssetNameProject,
    type StoryVariableWrite,
} from "./assetNameGaps";
import type { SearchJumpTarget } from "../search/searchIndexModel";

/** A story's own row in the Story panel: where a story whose document will not load is reached. */
function storyEntryTarget(entry: { id: string; name: string }): SearchJumpTarget {
    return { kind: "storyEntry", storyId: entry.id, storyName: entry.name };
}

/**
 * The property name a UI reference's `field` path ends in.
 *
 * `field` is a dotted path (`imageFill`, `scrollbar.thumb.imageFill`, `appearance.fontAssetId`), and
 * what decides whether a set is legal there is the last segment alone.
 */
function uiReferenceSlotKey(field: string | undefined): string {
    const path = field ?? "";
    const cut = path.lastIndexOf(".");
    return cut >= 0 ? path.slice(cut + 1) : path;
}

/**
 * Every asset an appearance names, one entry per place that names it.
 *
 * Exhaustive over the kinds rather than defaulted, so a new kind has to be given an answer here
 * instead of quietly being read as another one: the kinds a runtime draws were once read as layered,
 * had no layers, and so reported the model a character stands on as unused.
 */
function listAppearanceAssets(appearance: CharacterAppearance): ReferenceScannableCharacterAsset[] {
    const kind = appearance.getKind();
    switch (kind) {
        case "preset":
            return appearance.getPoses().flatMap(pose => [
                { slot: `pose:${pose.id}`, detail: pose.name, assetId: pose.assetId },
                // An animated pose keeps its first frame as its picture and names every frame.
                ...(pose.sequence?.frameAssetIds ?? []).flatMap((assetId, index) =>
                    assetId === pose.assetId
                        ? []
                        : [{ slot: `pose:${pose.id}:frame:${index}`, detail: pose.name, assetId }]),
            ]);
        case "layered":
            // A layered character references one image per layer *per tag*, so the slot key has to
            // name both — a layer alone would collide across its own options.
            return appearance.getLayers().flatMap(layer => {
                if (!layer.axisId) {
                    return [{ slot: `layer:${layer.id}`, detail: layer.name, assetId: layer.assetId }];
                }
                const axis = appearance.getAxis(layer.axisId);
                return Object.entries(layer.options ?? {}).map(([tagId, assetId]) => ({
                    slot: `layer:${layer.id}:${tagId}`,
                    detail: `${layer.name} › ${axis?.tags.find(tag => tag.id === tagId)?.name ?? tagId}`,
                    assetId,
                }));
            });
        case "puppet":
        case "live2d":
        case "spine":
            // The model is the only library asset a puppet names. `entry` is a path inside that
            // bundle, `backend` a folder of the project, and `options` is the runtime's own
            // vocabulary, which Studio does not read.
            return [{
                slot: "model",
                detail: translate(CHARACTER_MODEL_LABEL),
                assetId: appearance.getPuppet()?.assetId,
                field: CHARACTER_MODEL_FIELD,
            }];
    }
}

/**
 * The pictures an author chose as a character's dialog avatars: the default, which is the only one a
 * character drawn by a runtime has, and one per look that was given artwork of its own.
 */
function listAvatarAssets(profile: CharacterProfile): ReferenceScannableCharacterAsset[] {
    const { appearance } = profile;
    const looks = { poses: appearance.getPoses(), axes: appearance.getAxes() };
    return [
        {
            slot: "avatar",
            detail: translate(CHARACTER_DEFAULT_AVATAR_LABEL),
            assetId: profile.getDefaultAvatarAssetId(),
            field: "avatar",
        },
        ...Object.entries(appearance.getAvatars()).map(([key, entry]) => ({
            slot: `avatar:${key}`,
            detail: [characterAvatarKeyLabel(looks, key), translate(CHARACTER_AVATAR_LABEL)]
                .filter(Boolean)
                .join(" › "),
            assetId: entry.overrideAssetId,
            field: "avatar",
        })),
    ];
}

const REBUILD_DEBOUNCE_MS = 300;

/**
 * What a whole-slice failure names as its place, as catalogue keys.
 *
 * These slices are one document each, and the document has no name an author gave it - the
 * blueprint document is the project's graphs, the UI document is its interface. The word is the
 * one this index's own rows name that kind of reference with, read in the interface language when
 * the gap is recorded: it lands in a sentence ("… could not be read") in every locale, where English
 * literals stood before.
 */
const BLUEPRINT_SLICE_LOCATION: TranslationKey = "properties.references.kind.blueprint";
const UI_SLICE_LOCATION: TranslationKey = "properties.references.kind.uiElement";
const CHARACTER_SLICE_LOCATION: TranslationKey = "properties.references.kind.character";
/** What the character editor calls the row a model is chosen in. */
const CHARACTER_MODEL_LABEL: TranslationKey = "characters.editor.puppet.stepModel";
const CHARACTER_DEFAULT_AVATAR_LABEL: TranslationKey = "characters.properties.defaultAvatar";
const CHARACTER_AVATAR_LABEL: TranslationKey = "characters.editor.avatar";
/** Project -> Design. One per project, named for the sub-page an author would go to. */
const DESIGN_SLICE_LOCATION: TranslationKey = "properties.references.defaultFonts";
/** What a failure to list the plugins names as its place: the panel an author would go to. */
const PLUGIN_SLICE_LOCATION: TranslationKey = "properties.references.kind.plugin";

/**
 * Reference Service — the asset reverse-lookup index ("what uses this file?").
 *
 * Renderer-side for the same reason as `SearchService`: every document that can hold an asset id
 * already lives in this process complete with change events, so the index reflects *unsaved* edits.
 * A main-process index would answer "is this asset safe to delete" from whatever the debounced
 * savers last flushed — which is exactly when the answer is most likely to be stale and destructive.
 *
 * The index is six slices, each rebuilt from its own change event:
 *  - story (per story): `StoryService.onDocumentChanged` / `onLibraryChanged`
 *  - story animation (per animation): `StoryService.onAnimationsChanged`
 *  - blueprint: `UIGraphService.onGraphsChanged` (the blueprint document lives inside the graph doc)
 *  - ui: `UIDocumentService.onDocumentChanged`
 *  - voice (per locale): `VoiceService.onDocumentChanged`
 *  - character: `CharacterService.subscribe`
 *  - design: `BrandService.onFontsChanged` (the project's default font stack)
 *  - project settings: `ProjectService.onConfigChanged` (the letterbox picture, in `.nlproj`)
 *  - plugin: the data enabled plugins publish into the game, re-read when a plugin writes one of
 *    its stores or starts or stops in this window, and re-matched when the library gains or loses
 *    an asset
 *  - asset names: no references, only gaps - where an asset is picked by a name assembled at run
 *    time (`findAssetNameGaps`). Re-followed when a graph, the interface or a story changes, since
 *    a name can travel through all three
 *
 * This is the whole of the answer to "is this referenced", and the only thing `deleteAsset`
 * consults. What came before covered story blocks and character variants alone, so an image used
 * solely from a widget or a blueprint node reported as unused and the delete guard let it through
 * without a warning.
 *
 * Every slice also reports what it could not read, and {@link getIndexResult} is the honest answer
 * to "does this index cover the project". A caller that deletes on this index's word has to consult
 * it: an empty reference list from a slice that threw looks exactly like an unused asset.
 */
export class ReferenceService extends Service<ReferenceService> {
    private storyReferences = new Map<string, AssetReference[]>();
    /**
     * Story sites that named an asset set, by story id.
     *
     * Held beside the index rather than in it, for the reason `StoryAssetReferenceScan` gives: the
     * index is keyed by asset id, and a set is not an asset. {@link findAssetSetReferences} is the
     * only reader - what a set is worth to a build is decided by the members it resolves to, and
     * those the index already covers.
     */
    private storySetReferences = new Map<string, AssetReference[]>();
    private storyAnimationReferences = new Map<string, AssetReference[]>();
    private voiceReferences = new Map<string, AssetReference[]>();
    private blueprintReferences: AssetReference[] = [];
    private uiReferences: AssetReference[] = [];
    private characterReferences: AssetReference[] = [];
    /**
     * Character sites that named a set.
     *
     * The same bargain {@link storySetReferences} makes, for the one row-less slice a set is usable
     * in: the index is keyed by asset id and a set is not an asset, so the set id stays out of it and
     * the site is recorded here instead. Keyed by slice because a slice replaces its own half on
     * every rebuild - and because the interface and the blueprints will want the same thing the day
     * their references can name a set.
     */
    private sliceSetReferences = new Map<string, AssetReference[]>();
    private customCommandReferences: AssetReference[] = [];
    private designReferences: AssetReference[] = [];
    private projectSettingsReferences: AssetReference[] = [];
    /**
     * The published plugin stores as last read, held so the library can change under them without a
     * second read: which of their ids count is decided against the library at the time of asking.
     */
    private pluginStores: PublishedPluginStore[] = [];
    /** What each story writes into variables, captured on every scan for the asset-name pass. */
    private storyVariableWrites = new Map<string, StoryVariableWrite[]>();
    private pluginReferences: AssetReference[] = [];

    /**
     * Coverage gaps keyed the same way the reference slices are, so a rebuild replaces the gaps its
     * slice reported last time instead of appending to them forever.
     */
    private sliceGaps = new Map<string, ReferenceIndexGap[]>();

    /**
     * `assetId → references`, rebuilt lazily on first query after any slice changes.
     *
     * The panel queries per asset (and the delete guard queries per selected asset), so the
     * alternative — scanning the flattened list per lookup — is O(all references) per row rendered.
     */
    private indexCache: Map<string, AssetReference[]> | null = null;

    private readyPromise: Promise<void> | null = null;
    private unsubs: Array<() => void> = [];
    /**
     * Debounced slice rebuilds, keyed by slice. The action is held alongside its timer so
     * {@link flushPendingRebuilds} can run it early — a guard that reads through this index cannot
     * afford to see a 300ms-old answer.
     */
    private rebuildTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; action: () => void | Promise<void> }>();
    private readonly changeListeners = new Set<() => void>();

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        await depend([
            ctx.services.get<StoryService>(Services.Story),
            ctx.services.get<UIDocumentService>(Services.UIDocument),
            ctx.services.get<UIGraphService>(Services.UIGraph),
            ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint),
            ctx.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog),
            ctx.services.get<VoiceService>(Services.Voice),
            ctx.services.get<CharacterService>(Services.Character),
            ctx.services.get<BrandService>(Services.Brand),
            ctx.services.get<StoryCustomCommandService>(Services.StoryCustomCommands),
            ctx.services.get<ServiceAssetsService>(Services.ServiceAssets),
        ]);
    }

    /**
     * Build the full index once (loading every story and voice document) and attach the incremental
     * subscriptions. Subsequent calls await the same build. Safe to call eagerly from UI mounts.
     */
    public ensureReady(): Promise<void> {
        if (!this.readyPromise) {
            this.readyPromise = this.buildAll().catch(error => {
                // A failed build must not poison future attempts (e.g. one unreadable story file).
                this.readyPromise = null;
                throw error;
            });
        }
        return this.readyPromise;
    }

    /** True once the initial full build has completed and subscriptions are live. */
    public isReady(): boolean {
        return this.readyPromise !== null && this.unsubs.length > 0;
    }

    /**
     * Every reference to `assetId`, dormant ones included. Empty when the asset is unused — call
     * {@link ensureReady} first, or an unbuilt index reports everything as unused.
     */
    public getReferences(assetId: string): AssetReference[] {
        return this.getIndex().get(assetId) ?? [];
    }

    /** Whether anything references `assetId`. Cheaper than {@link getReferences} for guards. */
    public isReferenced(assetId: string): boolean {
        return this.getIndex().has(assetId);
    }

    /**
     * The rows naming these sets, keyed by set id, with the index brought up to date first.
     *
     * What a command that removes a set has to ask. Deleting or dissolving one leaves every row that
     * named it pointing at an id the project no longer has - the reference index cannot say so,
     * because it reads a set reference as a reference to the files it resolves to, and those files
     * may well survive.
     */
    public async findAssetSetReferences(setIds: readonly string[]): Promise<Map<string, AssetReference[]>> {
        const wanted = new Set(setIds);
        const result = new Map<string, AssetReference[]>();
        if (wanted.size === 0) {
            return result;
        }
        try {
            await this.ensureReady();
            await this.flushPendingRebuilds();
        } catch {
            // An index that could not be brought up to date answers with what it has. The caller
            // warns about what it found; it never reads an empty answer as "nothing points here".
        }
        for (const slice of [...this.storySetReferences.values(), ...this.sliceSetReferences.values()]) {
            for (const reference of slice) {
                if (!wanted.has(reference.assetId)) {
                    continue;
                }
                const existing = result.get(reference.assetId);
                if (existing) {
                    existing.push(reference);
                } else {
                    result.set(reference.assetId, [reference]);
                }
            }
        }
        return result;
    }

    /** Bulk lookup for multi-select delete guards — one index pass instead of one per asset. */
    public getReferencesForAll(assetIds: readonly string[]): Map<string, AssetReference[]> {
        const index = this.getIndex();
        const result = new Map<string, AssetReference[]>();
        for (const assetId of assetIds) {
            const references = index.get(assetId);
            if (references?.length) {
                result.set(assetId, references);
            }
        }
        return result;
    }

    /** Every asset id that has at least one reference (drives "unused asset" views). */
    public getReferencedAssetIds(): Set<string> {
        return new Set(this.getIndex().keys());
    }

    /**
     * Whether the index covers the whole project, and where it does not.
     *
     * An index that has not been built is incomplete rather than empty: nothing has been read, so
     * every asset in the project would otherwise read as unreferenced. That distinction is the whole
     * reason this exists — "nothing uses this" and "I have not looked" produce the same empty list.
     */
    public getIndexResult(): ReferenceIndexResult {
        if (!this.isReady()) {
            return { complete: false, gaps: [{ reason: "indexNotBuilt" }] };
        }
        const gaps = [...this.sliceGaps.values()].flat();
        return { complete: gaps.length === 0, gaps };
    }

    /**
     * Every place an asset is picked by a name the project does not write down, as of the last pass.
     *
     * The canvas reads this rather than judging its own graph, so a node it marks is exactly a node
     * the build refuses - the same pass, not a second opinion formed from the graph in front of it.
     */
    public getAssetNameGaps(): AssetNameGap[] {
        return [...this.sliceGaps.values()].flat().flatMap(gap => (gap.assetName ? [gap.assetName] : []));
    }

    private getIndex(): Map<string, AssetReference[]> {
        if (!this.indexCache) {
            const all: AssetReference[] = [];
            for (const slice of this.storyReferences.values()) {
                all.push(...slice);
            }
            for (const slice of this.storyAnimationReferences.values()) {
                all.push(...slice);
            }
            for (const slice of this.voiceReferences.values()) {
                all.push(...slice);
            }
            all.push(
                ...this.blueprintReferences,
                ...this.uiReferences,
                ...this.characterReferences,
                ...this.customCommandReferences,
                ...this.designReferences,
                ...this.projectSettingsReferences,
                ...this.pluginReferences,
            );
            this.indexCache = buildReferenceIndex(all);
        }
        return this.indexCache;
    }

    /** Notifies whenever any slice rebuilds (so open reference lists can refresh). */
    public onIndexChanged(listener: () => void): () => void {
        this.changeListeners.add(listener);
        return () => {
            this.changeListeners.delete(listener);
        };
    }

    public override async dispose(_ctx: WorkspaceContext): Promise<void> {
        try {
            await this.readyPromise;
        } catch {
            // A failed build still has state to release.
        }
        for (const unsub of this.unsubs) {
            unsub();
        }
        this.unsubs = [];
        for (const { timer } of this.rebuildTimers.values()) {
            clearTimeout(timer);
        }
        this.rebuildTimers.clear();
        this.storyReferences.clear();
        this.storySetReferences.clear();
        this.storyAnimationReferences.clear();
        this.voiceReferences.clear();
        this.blueprintReferences = [];
        this.uiReferences = [];
        this.characterReferences = [];
        this.customCommandReferences = [];
        this.designReferences = [];
        this.projectSettingsReferences = [];
        this.pluginStores = [];
        this.pluginReferences = [];
        this.storyVariableWrites.clear();
        this.sliceGaps.clear();
        this.indexCache = null;
        this.readyPromise = null;
        this.changeListeners.clear();
    }

    /**
     * Replace one slice's gaps. Always called on a rebuild, with an empty list when the slice read
     * cleanly, so a gap can never outlive the problem that produced it.
     */
    /**
     * How a story reference to an asset set is read: as a reference to every asset it can resolve to.
     *
     * Built per scan rather than held, because it reads two things that change under it - the sets
     * the project declares and the tags on the library - and a stale copy would report an asset as
     * unused the moment its tag was corrected.
     */
    private assetSetExpander(): AssetSetExpander | undefined {
        let sets: AssetSet[];
        try {
            sets = this.getContext().services.get<AssetSetService>(Services.AssetSets).listSets();
        } catch {
            return undefined;
        }
        if (sets.length === 0) {
            return undefined;
        }
        const setsById = new Map(sets.map(set => [set.id, set]));
        const assetsService = this.getContext().services.get<AssetsService>(Services.Assets);
        const candidates: AssetSetCandidate[] = [];
        for (const bucket of Object.values(assetsService.getAssets())) {
            for (const asset of Object.values(bucket ?? {})) {
                candidates.push({ id: asset.id, type: asset.type, tags: asset.tags });
            }
        }
        return assetId => {
            const set = setsById.get(assetId);
            if (!set) {
                return null;
            }
            const members = new Set<string>();
            for (const cell of resolveAssetSetContents(set, candidates).cells) {
                for (const memberId of cell.assetIds) {
                    members.add(memberId);
                }
            }
            return [...members];
        };
    }

    private setSliceGaps(key: string, gaps: readonly ReferenceIndexGap[]): void {
        if (gaps.length === 0) {
            this.sliceGaps.delete(key);
        } else {
            this.sliceGaps.set(key, [...gaps]);
        }
    }

    /**
     * The one gap a document that will not load produces, named by whatever the author calls it, and
     * opening on the place that document is listed - a story's row, a motion's editor, a language's
     * table - since it cannot be opened at a site inside.
     */
    private setDocumentUnreadable(key: string, slice: ReferenceSliceKind, location: string, target?: SearchJumpTarget): void {
        this.sliceGaps.set(key, [{ reason: "documentUnreadable", slice, location, ...(target ? { target } : {}) }]);
    }

    // ---------------------------------------------------------------------
    // Build + incremental rebuilds
    // ---------------------------------------------------------------------

    private async buildAll(): Promise<void> {
        const ctx = this.getContext();
        const storyService = ctx.services.get<StoryService>(Services.Story);
        const voiceService = ctx.services.get<VoiceService>(Services.Voice);

        // Stories load lazily elsewhere; a reverse lookup needs all of them or it under-reports.
        await storyService.loadLibrary();
        await Promise.all(
            storyService.listStories().map(async entry => {
                try {
                    const document = await storyService.loadStory(entry.id);
                    const scan = scanStoryAssetReferences(document, entry.name, this.assetSetExpander());
                    this.storyReferences.set(entry.id, scan.references);
                    this.storyVariableWrites.set(entry.id, extractStoryVariableWrites(document, entry.name));
                    this.storySetReferences.set(entry.id, scan.setReferences);
                    this.setSliceGaps(`story:${entry.id}`, []);
                } catch (error) {
                    console.warn(`[ReferenceService] Failed to scan story ${entry.id}:`, error);
                    this.setDocumentUnreadable(`story:${entry.id}`, "story", entry.name, storyEntryTarget(entry));
                }
            }),
        );

        await this.resyncStoryAnimations();

        // Voice documents are lazy per locale — an unopened language would otherwise contribute no
        // references, and its takes would look deletable.
        await Promise.all(
            voiceService.getConfiguration().voicedLocales.map(async locale => {
                try {
                    const document = await voiceService.loadDocument(locale.code);
                    this.voiceReferences.set(locale.code, extractVoiceAssetReferences(document));
                    this.setSliceGaps(`voice:${locale.code}`, []);
                } catch (error) {
                    console.warn(`[ReferenceService] Failed to scan voice locale ${locale.code}:`, error);
                    this.setDocumentUnreadable(`voice:${locale.code}`, "voice", locale.code, { kind: "voiceLine", locale: locale.code });
                }
            }),
        );

        this.rebuildBlueprintSlice();
        this.rebuildUISlice();
        this.rebuildCharacterSlice();
        this.rebuildCustomCommandSlice();
        this.rebuildDesignSlice();
        this.rebuildProjectSettingsSlice();
        await this.rebuildPluginSlice();
        this.rebuildAssetNameSlice();
        this.subscribe();
        this.emitChanged();
    }

    private subscribe(): void {
        if (this.unsubs.length > 0) {
            return;
        }
        const ctx = this.getContext();
        const storyService = ctx.services.get<StoryService>(Services.Story);
        const graphService = ctx.services.get<UIGraphService>(Services.UIGraph);
        const uiDocumentService = ctx.services.get<UIDocumentService>(Services.UIDocument);
        const voiceService = ctx.services.get<VoiceService>(Services.Voice);
        const characterService = ctx.services.get<CharacterService>(Services.Character);
        const brandService = ctx.services.get<BrandService>(Services.Brand);
        const customCommandService = ctx.services.get<StoryCustomCommandService>(Services.StoryCustomCommands);

        this.unsubs.push(
            storyService.onDocumentChanged(({ storyId }) => {
                this.scheduleRebuild(`story:${storyId}`, () => this.rebuildStorySlice(storyId));
                this.scheduleAssetNameRebuild();
            }),
            storyService.onLibraryChanged(() => {
                // Adds, deletes and renames all land here; renames change the story name baked into
                // every reference's detail line, so resync the whole slice set.
                this.scheduleRebuild("story-library", () => this.resyncStoryLibrary());
                this.scheduleAssetNameRebuild();
            }),
            storyService.onAnimationsChanged(() => {
                this.scheduleRebuild("story-animations", async () => {
                    await this.resyncStoryAnimations();
                    this.emitChanged();
                });
            }),
            graphService.onGraphsChanged(() => {
                this.scheduleRebuild("blueprint", () => {
                    this.rebuildBlueprintSlice();
                    this.emitChanged();
                });
                this.scheduleAssetNameRebuild();
            }),
            uiDocumentService.onDocumentChanged(() => {
                this.scheduleRebuild("ui", () => {
                    this.rebuildUISlice();
                    this.emitChanged();
                });
                this.scheduleAssetNameRebuild();
            }),
            voiceService.onDocumentChanged(({ locale, document }) => {
                this.scheduleRebuild(`voice:${locale}`, () => {
                    this.voiceReferences.set(locale, extractVoiceAssetReferences(document));
                    this.emitChanged();
                });
            }),
            characterService.subscribe(() => {
                this.scheduleRebuild("character", () => {
                    this.rebuildCharacterSlice();
                    this.emitChanged();
                });
            }),
            customCommandService.onCommandsChanged(() => {
                this.scheduleRebuild("customCommands", () => {
                    this.rebuildCustomCommandSlice();
                    this.emitChanged();
                });
            }),
            ...this.subscribeToAssetSetResolution(),
            brandService.onFontsChanged(() => {
                this.scheduleRebuild("design", () => {
                    this.rebuildDesignSlice();
                    this.emitChanged();
                });
            }),
            ...this.subscribeToPluginData(),
            ...this.subscribeToProjectSettings(),
        );
    }

    /**
     * Every manifest write and re-read, whoever made it. Rebuilt and announced only when the answer
     * moved: most writes to `.nlproj` are about something else entirely, and every open "used by" list
     * re-renders on an announcement.
     */
    private subscribeToProjectSettings(): Array<() => void> {
        let projectService: ProjectService;
        try {
            projectService = this.getContext().services.get<ProjectService>(Services.Project);
        } catch {
            return [];
        }
        return [
            projectService.onConfigChanged(() => {
                this.scheduleRebuild("projectSettings", () => {
                    const before = this.projectSettingsReferences.map(reference => reference.assetId).join(",");
                    this.rebuildProjectSettingsSlice();
                    if (this.projectSettingsReferences.map(reference => reference.assetId).join(",") !== before) {
                        this.emitChanged();
                    }
                });
            }),
        ];
    }

    /**
     * The three things that change what the plugin slice answers.
     *
     * A plugin writing one of its stores and a plugin starting or stopping here both mean a re-read:
     * the first changes the bytes, the second changes which plugins' bytes ship. The library gaining
     * or losing an asset needs no read at all - the stores are held, and only which of their ids are
     * library assets can have changed - so it re-matches and announces only when the answer moved.
     */
    private subscribeToPluginData(): Array<() => void> {
        const ctx = this.getContext();
        const reread = () => {
            this.scheduleRebuild("plugin", async () => {
                await this.rebuildPluginSlice();
                this.emitChanged();
            });
            // A plugin starting or stopping also adds or takes away the nodes it contributes, and a
            // node nobody can describe is one the asset-name walk has to assume the worst of.
            this.scheduleRebuild("blueprint", () => {
                this.rebuildBlueprintSlice();
                this.emitChanged();
            });
            this.scheduleAssetNameRebuild();
        };
        const unsubs: Array<() => void> = [];
        try {
            const storage = ctx.services.get<ServiceAssetsService>(Services.ServiceAssets);
            unsubs.push(storage.onStoreWritten(namespace => {
                if (parsePluginStore(namespace)) {
                    reread();
                }
            }));
        } catch {
            // A workspace with no store service has no plugin data to go stale.
        }
        unsubs.push(workspacePluginSession(ctx).subscribe(reread));
        try {
            const assetsService = ctx.services.get<AssetsService>(Services.Assets);
            const rematch = () => {
                this.scheduleRebuild("plugin-library", () => {
                    if (this.matchPluginReferences()) {
                        this.emitChanged();
                    }
                });
            };
            unsubs.push(
                assetsService.getEvents().on("updated", rematch),
                assetsService.getEvents().on("deleted", rematch),
            );
        } catch {
            // No library, so nothing a plugin names can be one of its assets.
        }
        return unsubs;
    }

    /**
     * Re-read everything that reads a set when what an asset set resolves to changes.
     *
     * A slice that can name a set is not a function of its own document alone: the reference is
     * indexed as a use of the files that set currently resolves to, and that reading depends on two
     * things this service does not own - the set declarations, and the tags on the library. Without
     * this, a set that has just been dissolved leaves the index still claiming the field uses the
     * files it used to resolve to, so the project check reports no error over a field that names an
     * id nothing has.
     *
     * Four slices, not one: a set is nameable by a character, a widget and a blueprint node as well as
     * by a row. A slice left out of this is the one whose stale answer survives a rescan.
     *
     * Every feed lands on one key per slice, so a burst of tag writes (an import, a wizard) costs
     * one rescan each rather than one per file.
     */
    private subscribeToAssetSetResolution(): Array<() => void> {
        const ctx = this.getContext();
        let assetSetService: AssetSetService;
        let assetsService: AssetsService;
        try {
            assetSetService = ctx.services.get<AssetSetService>(Services.AssetSets);
            assetsService = ctx.services.get<AssetsService>(Services.Assets);
        } catch {
            // A workspace without these services has no sets to resolve, so there is nothing here
            // that could go stale.
            return [];
        }
        const rescan = () => {
            this.scheduleRebuild("story-library", () => this.resyncStoryLibrary());
            // Announces for itself, the way its own document subscription does: `resyncStoryLibrary`
            // above emits at the end of its own run, and a rebuild nobody is told about leaves the
            // grouped view cached against the answers it just replaced.
            this.scheduleRebuild("character", () => {
                this.rebuildCharacterSlice();
                this.emitChanged();
            });
            this.scheduleRebuild("customCommands", () => {
                this.rebuildCustomCommandSlice();
                this.emitChanged();
            });
            this.scheduleRebuild("blueprint", () => {
                this.rebuildBlueprintSlice();
                this.emitChanged();
            });
            this.scheduleRebuild("ui", () => {
                this.rebuildUISlice();
                this.emitChanged();
            });
        };
        // Only the tags matter here, and only while the project declares a set. A project with none
        // reads every id literally, so no asset edit can change the index.
        const rescanIfSetsExist = () => {
            if (assetSetService.listSets().length > 0) {
                rescan();
            }
        };
        return [
            assetSetService.onSetsChanged(rescan),
            assetsService.getEvents().on("updated", rescanIfSetsExist),
            // Deletion counts for exactly the reason a tag edit does: a set resolves to the tagged
            // files that exist right now, so removing one changes what every row naming that set is
            // indexed as using. Leaving it out made the index go on claiming a use of a file the
            // project no longer has - the same stale claim the doc above is about, reached by the
            // one door that was not watched.
            assetsService.getEvents().on("deleted", rescanIfSetsExist),
        ];
    }

    /**
     * Queued behind the story slices it reads from: a scheduled story rescan captures that story's
     * writes, so the asset-name pass runs once it has - the timers fire in the order they were set.
     */
    private scheduleAssetNameRebuild(): void {
        this.scheduleRebuild("assetNames", () => {
            this.rebuildAssetNameSlice();
            this.emitChanged();
        });
    }

    private scheduleRebuild(key: string, action: () => void | Promise<void>): void {
        const existing = this.rebuildTimers.get(key);
        if (existing) {
            clearTimeout(existing.timer);
        }
        this.rebuildTimers.set(key, {
            action,
            timer: setTimeout(() => {
                this.rebuildTimers.delete(key);
                action();
            }, REBUILD_DEBOUNCE_MS),
        });
    }

    /**
     * Run every debounced rebuild now instead of waiting out its timer.
     *
     * Staleness is harmless where the index only feeds a readout, but the delete guard decides
     * whether an asset is safe to remove: an author who drops an image into a scene and deletes it
     * from the browser a moment later would otherwise be told it is unused, and lose it.
     *
     * Awaited, because two slices (story library, story animations) reload documents from disk to
     * rebuild. Kicking those off and returning would flush the timer without flushing the staleness.
     */
    public async flushPendingRebuilds(): Promise<void> {
        if (this.rebuildTimers.size === 0) {
            return;
        }
        const pending = [...this.rebuildTimers.values()];
        this.rebuildTimers.clear();
        await Promise.all(pending.map(({ timer, action }) => {
            clearTimeout(timer);
            return action();
        }));
    }

    private rebuildStorySlice(storyId: string): void {
        const storyService = this.getContext().services.get<StoryService>(Services.Story);
        try {
            const document = storyService.getStoryDocument(storyId);
            const name = storyService.listStories().find(entry => entry.id === storyId)?.name ?? storyId;
            const scan = scanStoryAssetReferences(document, name, this.assetSetExpander());
            this.storyReferences.set(storyId, scan.references);
            this.storyVariableWrites.set(storyId, extractStoryVariableWrites(document, name));
            this.storySetReferences.set(storyId, scan.setReferences);
            this.setSliceGaps(`story:${storyId}`, []);
        } catch (error) {
            this.storyReferences.delete(storyId);
            this.storySetReferences.delete(storyId);
            this.storyVariableWrites.delete(storyId);
            /**
             * Two different failures arrive here and they must not be treated alike.
             *
             * A story that has been deleted is gone from the library, contributes nothing, and is
             * nothing to report. A story that is still in the library and will not read is a hole:
             * its references have just been dropped, and clearing its gap as well would leave the
             * index reporting full coverage over a document it could not open. This runs on every
             * scene edit, so getting it wrong here is the likeliest way for the whole signal to be
             * silently false.
             */
            const entry = storyService.listStories().find(story => story.id === storyId);
            if (entry) {
                console.warn(`[ReferenceService] Failed to rescan story ${storyId}:`, error);
                this.setDocumentUnreadable(`story:${storyId}`, "story", entry.name, storyEntryTarget(entry));
            } else {
                this.setSliceGaps(`story:${storyId}`, []);
            }
        }
        this.emitChanged();
    }

    private async resyncStoryLibrary(): Promise<void> {
        const storyService = this.getContext().services.get<StoryService>(Services.Story);
        const entries = storyService.listStories();
        const liveIds = new Set(entries.map(entry => entry.id));

        this.clearRemovedDocumentGaps("story:", liveIds);
        for (const storyId of [...this.storyReferences.keys()]) {
            if (!liveIds.has(storyId)) {
                this.storyReferences.delete(storyId);
                this.storySetReferences.delete(storyId);
                this.storyVariableWrites.delete(storyId);
                // A story that is gone contributes no references and no gap; leaving its gap behind
                // would keep the index incomplete over a document nobody can open any more.
                this.setSliceGaps(`story:${storyId}`, []);
            }
        }
        for (const entry of entries) {
            try {
                const document = await storyService.loadStory(entry.id);
                const scan = scanStoryAssetReferences(document, entry.name, this.assetSetExpander());
                this.storyReferences.set(entry.id, scan.references);
                this.storyVariableWrites.set(entry.id, extractStoryVariableWrites(document, entry.name));
                this.storySetReferences.set(entry.id, scan.setReferences);
                this.setSliceGaps(`story:${entry.id}`, []);
            } catch (error) {
                console.warn(`[ReferenceService] Failed to scan story ${entry.id}:`, error);
                this.setDocumentUnreadable(`story:${entry.id}`, "story", entry.name, storyEntryTarget(entry));
            }
        }
        this.emitChanged();
    }

    /**
     * Animation documents are lazy like stories: the index lists them, the bodies load on demand.
     * A reverse lookup has to open all of them, or an animation the author has not visited this
     * session contributes nothing and its preview images look deletable.
     */
    private async resyncStoryAnimations(): Promise<void> {
        const storyService = this.getContext().services.get<StoryService>(Services.Story);
        const entries = storyService.listAnimationAssets();
        const liveIds = new Set(entries.map(entry => entry.id));

        this.clearRemovedDocumentGaps("storyAnimation:", liveIds);
        for (const animationId of [...this.storyAnimationReferences.keys()]) {
            if (!liveIds.has(animationId)) {
                this.storyAnimationReferences.delete(animationId);
                this.setSliceGaps(`storyAnimation:${animationId}`, []);
            }
        }
        await Promise.all(
            entries.map(async entry => {
                try {
                    const animation = await storyService.loadAnimationAsset(entry.id);
                    this.storyAnimationReferences.set(entry.id, extractStoryAnimationAssetReferences(animation));
                    this.setSliceGaps(`storyAnimation:${entry.id}`, []);
                } catch (error) {
                    console.warn(`[ReferenceService] Failed to scan animation ${entry.id}:`, error);
                    this.setDocumentUnreadable(`storyAnimation:${entry.id}`, "storyAnimation", entry.name, {
                        kind: "storyMotion",
                        animationId: entry.id,
                    });
                }
            }),
        );
    }

    private clearRemovedDocumentGaps(prefix: string, liveIds: ReadonlySet<string>): void {
        for (const key of this.sliceGaps.keys()) {
            if (key.startsWith(prefix) && !liveIds.has(key.slice(prefix.length))) {
                this.sliceGaps.delete(key);
            }
        }
    }

    private rebuildBlueprintSlice(): void {
        const ctx = this.getContext();
        const blueprintService = ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        const catalog = ctx.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog);

        try {
            const document = blueprintService.getBlueprintDocument();
            const extraction = extractBlueprintAssetReferences(document, {
                resolveNodeLabel: type => {
                    try {
                        return catalog.resolveCatalogEntry(type).displayName;
                    } catch {
                        return undefined;
                    }
                },
                resolveAssetPins: type => catalogAssetPins(catalog, type),
            });
            // An asset pin may name a set, and a set id is not an asset: left unexpanded it reaches
            // `assets/missing` as a reference to a file the project does not have, which refuses the
            // build. Only the pins a build can resolve are expanded - see
            // `BLUEPRINT_SET_LEGAL_PARAM_KEYS` for why this list is shorter than the one this scan
            // just walked.
            const split = splitAssetSetReferences(
                extraction.references,
                this.assetSetExpander(),
                reference => BLUEPRINT_SET_LEGAL_PARAM_KEYS.has(reference.field ?? ""),
            );
            this.blueprintReferences = split.references;
            this.sliceSetReferences.set("blueprint", split.setReferences);
            this.setSliceGaps("blueprint", extraction.gaps);
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan blueprints:", error);
            this.blueprintReferences = [];
            this.sliceSetReferences.set("blueprint", []);
            this.setSliceGaps("blueprint", [{ reason: "sliceFailed", slice: "blueprint", location: translate(BLUEPRINT_SLICE_LOCATION) }]);
        }
    }

    /**
     * Where the project picks an asset by a name assembled at run time.
     *
     * A slice of its own because the answer is about the whole project rather than one document: a
     * story row can write the variable a graph reads, and a graph can fill the list whose rows a
     * widget draws. So it re-reads on any of those changing, and it reads them as the other slices
     * last left them - the story writes are captured on every story scan for exactly this.
     *
     * The canvas, the build and the delete guard all read this pass, so a node the canvas marks is a
     * node the build refuses.
     */
    private rebuildAssetNameSlice(): void {
        const ctx = this.getContext();
        let project: AssetNameProject;
        try {
            project = {
                blueprintDocument: ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint).getBlueprintDocument(),
                uiDocument: ctx.services.get<UIDocumentService>(Services.UIDocument).getDocument(),
                storyWrites: [...this.storyVariableWrites.values()].flat(),
            };
        } catch {
            // A document that will not read is the gap its own slice reports; saying it a second time
            // from here would name one failure twice.
            this.setSliceGaps("assetNames", []);
            return;
        }
        try {
            const catalog = ctx.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog);
            const gaps = findAssetNameGaps(project, createAssetNameDescriber(catalog));
            this.setSliceGaps("assetNames", gaps.map(assetNameGapToIndexGap));
        } catch (error) {
            console.warn("[ReferenceService] Failed to follow asset names:", error);
            // Which kinds are in doubt is unknown when nothing was followed, so every kind is.
            this.setSliceGaps("assetNames", [{ reason: "sliceFailed", slice: "blueprint", location: translate(BLUEPRINT_SLICE_LOCATION) }]);
        }
    }

    private rebuildUISlice(): void {
        const uiDocumentService = this.getContext().services.get<UIDocumentService>(Services.UIDocument);
        try {
            const extraction = extractUIDocumentAssetReferences(uiDocumentService.getDocument(), {
                resolveAssetToken: lookupAssetIdForToken,
            });
            // A widget or a Surface background may name an asset set, and a set id is not an asset:
            // left unexpanded it reaches `assets/missing` as a reference to a file the project does
            // not have, which is an error and refuses the build. The typeface slot is excluded on
            // purpose - see `uiAssetSlotAcceptsSets`.
            const split = splitAssetSetReferences(
                extraction.references,
                this.assetSetExpander(),
                reference => uiAssetSlotAcceptsSets(uiReferenceSlotKey(reference.field)),
            );
            this.uiReferences = split.references;
            this.sliceSetReferences.set("ui", split.setReferences);
            this.setSliceGaps("ui", extraction.gaps);
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan the UI document:", error);
            this.uiReferences = [];
            this.sliceSetReferences.set("ui", []);
            this.setSliceGaps("ui", [{ reason: "sliceFailed", slice: "ui", location: translate(UI_SLICE_LOCATION) }]);
        }
    }

    private rebuildCharacterSlice(): void {
        const characterService = this.getContext().services.get<CharacterService>(Services.Character);
        try {
            const characters: ReferenceScannableCharacter[] = characterService.listCharacter().map(character => {
                return {
                    id: character.profile.getId(),
                    name: character.profile.getName(),
                    appearanceAssets: [
                        ...listAppearanceAssets(character.profile.appearance),
                        ...listAvatarAssets(character.profile),
                    ],
                    behaviours: character.profile.getBehaviours(),
                };
            });
            const split = splitAssetSetReferences(
                extractCharacterAssetReferences(characters),
                this.assetSetExpander(),
                reference => reference.field !== CHARACTER_MODEL_FIELD,
            );
            this.characterReferences = split.references;
            this.sliceSetReferences.set("character", split.setReferences);
            this.setSliceGaps("character", []);
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan characters:", error);
            this.characterReferences = [];
            this.sliceSetReferences.set("character", []);
            this.setSliceGaps("character", [{ reason: "sliceFailed", slice: "character", location: translate(CHARACTER_SLICE_LOCATION) }]);
        }
    }

    private rebuildCustomCommandSlice(): void {
        const location = translate("story.customCommands.title");
        try {
            const service = this.getContext().services.get<StoryCustomCommandService>(Services.StoryCustomCommands);
            const split = splitAssetSetReferences(
                extractCustomCommandAssetReferences(service.listCommands(), location),
                this.assetSetExpander(),
            );
            this.customCommandReferences = split.references;
            this.sliceSetReferences.set("customCommands", split.setReferences);
            if (service.isUnreadable()) {
                this.setDocumentUnreadable("customCommands", "story", location);
            } else {
                this.setSliceGaps("customCommands", []);
            }
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan the custom commands:", error);
            this.customCommandReferences = [];
            this.sliceSetReferences.set("customCommands", []);
            this.setSliceGaps("customCommands", [{ reason: "sliceFailed", slice: "story", location }]);
        }
    }

    /**
     * Project settings slice: the letterbox picture, which `.nlproj` names and no document does.
     *
     * Guarded like the design slice, and narrowed the same way on failure: this slice can only hold a
     * picture, so a manifest it could not read casts no doubt on any sound or typeface.
     */
    private rebuildProjectSettingsSlice(): void {
        try {
            const projectService = this.getContext().services.get<ProjectService>(Services.Project);
            this.projectSettingsReferences = extractLetterboxReferences(
                normalizeLetterboxConfiguration(projectService.getProjectConfig().app?.letterbox),
                translate("project.settings.letterboxImageTitle"),
            );
            this.setSliceGaps("projectSettings", []);
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan the project settings:", error);
            this.projectSettingsReferences = [];
            this.setSliceGaps("projectSettings", [{
                reason: "sliceFailed",
                slice: "projectSettings",
                location: translate("project.group.letterbox"),
                affects: ["image"],
                target: PROJECT_LETTERBOX_TARGET,
            }]);
        }
    }

    private rebuildDesignSlice(): void {
        try {
            // Inside the guard, unlike its siblings: this slice was added to an index that had five,
            // and a host that does not register a brand service at all must degrade to a reported
            // gap rather than take the whole build down with it.
            const brandService = this.getContext().services.get<BrandService>(Services.Brand);
            this.designReferences = extractProjectFontReferences(brandService.listFonts(), translate(DESIGN_SLICE_LOCATION));
            this.setSliceGaps("design", []);
        } catch (error) {
            console.warn("[ReferenceService] Failed to scan the project design:", error);
            this.designReferences = [];
            // `affects` narrowed to fonts: this slice can only ever hold typefaces, so a failure here
            // says nothing about whether a picture or a sound is used — and without the narrowing one
            // unreadable design document would make the whole library undeletable.
            this.setSliceGaps("design", [{
                reason: "sliceFailed",
                slice: "design",
                location: translate(DESIGN_SLICE_LOCATION),
                affects: ["font"],
                // The one slice that is a single place: the font stack it failed to read.
                target: { kind: "projectPage", page: "design", part: "fonts" },
            }]);
        }
    }

    /**
     * Plugin slice: the library assets named by the data enabled plugins publish into the game.
     *
     * The same plugins and the same stores the build sweeps (`planShippedAssets`): an enabled plugin
     * that ships a runtime entry, and each namespace it lists in `contributes.runtimeData`. Without
     * this, a picture the Gallery shows and nothing else names read as unused - offered for deletion
     * by the project check, and deleted without a word - while every build went on carrying it.
     */
    private async rebuildPluginSlice(): Promise<void> {
        const gaps: ReferenceIndexGap[] = [];
        try {
            this.pluginStores = await this.readPublishedPluginStores(gaps);
        } catch (error) {
            console.warn("[ReferenceService] Failed to read the plugins' published data:", error);
            this.pluginStores = [];
            this.pluginReferences = [];
            this.setSliceGaps("plugin", [{ reason: "sliceFailed", slice: "plugin", location: translate(PLUGIN_SLICE_LOCATION) }]);
            return;
        }
        this.matchPluginReferences();
        this.setSliceGaps("plugin", gaps);
    }

    /**
     * Every published store of every plugin whose data ships, as it is on disk now.
     *
     * A store that was never written is nothing to report - a plugin must tolerate absent data, and
     * the build skips it the same way. A store that exists and will not read is a gap: the build
     * would leave its data out, but the author still has an entry naming a picture this index can no
     * longer see.
     */
    private async readPublishedPluginStores(gaps: ReferenceIndexGap[]): Promise<PublishedPluginStore[]> {
        let listed: Awaited<ReturnType<ReturnType<typeof getInterface>["plugins"]["list"]>>;
        let storage: ServiceAssetsService;
        try {
            listed = await getInterface().plugins.list();
            storage = this.getContext().services.get<ServiceAssetsService>(Services.ServiceAssets);
        } catch {
            // No bridge or no store service is a harness rather than a project: nothing is installed
            // there, so nothing can publish.
            return [];
        }
        if (!listed.success || !listed.data) {
            throw new Error(listed.success ? "The plugin list was empty" : (listed.error ?? "Failed to list plugins"));
        }
        const stores: PublishedPluginStore[] = [];
        for (const plugin of listed.data.plugins) {
            const namespaces = plugin.manifest.contributes?.runtimeData ?? [];
            if (!plugin.enabled || !plugin.manifest.entries?.runtime || namespaces.length === 0) {
                continue;
            }
            const pluginName = pluginDisplayName(plugin.manifest, i18nStore.getLocale()) || plugin.manifest.id;
            for (const namespace of namespaces) {
                const result = await storage.readStore(pluginStoreNamespace(plugin.manifest.id, namespace));
                if (result.ok) {
                    stores.push({ pluginId: plugin.manifest.id, pluginName, namespace, data: result.data });
                } else if (result.error.code !== FsRejectErrorCode.NOT_FOUND) {
                    gaps.push({ reason: "documentUnreadable", slice: "plugin", location: pluginName });
                }
            }
        }
        return stores;
    }

    /**
     * Re-match the held stores against the library as it is now. Answers whether anything changed, so
     * a burst of library edits that moves nothing announces nothing.
     */
    private matchPluginReferences(): boolean {
        let libraryAssetIds: Set<string>;
        try {
            const assets = this.getContext().services.get<AssetsService>(Services.Assets).getAssets();
            libraryAssetIds = new Set(Object.values(assets).flatMap(bucket => Object.keys(bucket ?? {})));
        } catch {
            libraryAssetIds = new Set();
        }
        const next = extractPluginDataAssetReferences(this.pluginStores, libraryAssetIds);
        const changed = next.length !== this.pluginReferences.length
            || next.some((reference, index) => reference.id !== this.pluginReferences[index]?.id);
        this.pluginReferences = next;
        return changed;
    }

    /**
     * Announce a slice rebuild. Every mutation path ends here, so this is also where the grouped
     * view is dropped — see {@link indexCache}.
     */
    private emitChanged(): void {
        this.indexCache = null;
        for (const listener of this.changeListeners) {
            listener();
        }
    }
}
