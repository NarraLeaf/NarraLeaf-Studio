import type { StoryAnimationAsset, StoryBlock, StoryDocument, StoryTextSegment } from "@shared/types/story";
import { listSceneBlocksInDocumentOrder, listScenesInDocumentOrder } from "@shared/types/story";
import type { BlueprintDocument, BlueprintGraphIr } from "@shared/types/blueprint/document";
import type { BlueprintAssetPinKind } from "@shared/types/blueprint/valueTypes";
import { hasScriptLayer } from "@shared/blueprint/blueprintLayers";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import type { StoryCustomCommand } from "@shared/types/story/customCommands";
import type { CharacterBehaviours } from "@shared/story/characterBehaviours";
import type { VoiceDocument } from "@shared/types/voice";
import { isAppearanceModel, type AppearanceVariant } from "@shared/types/ui-editor/appearance";
import { readUIPageMusic } from "@shared/types/ui-editor/pageMusic";
import { blueprintImageAssetId } from "@shared/types/blueprint/valueTypes";
import { BUILTIN_EDITOR_FONT_ID_PREFIX } from "@/lib/ui-editor/fonts/builtinVirtualEditorFonts";
import { DEV_MODE_SAVE_PREVIEW_ASSET_ID_PREFIX } from "@shared/types/devModeSave";
import { parseAssetUrlToken } from "@/lib/workspace/assets/assetUrlTokens";
import { collectReferencedIds } from "@shared/build/variantPayload";
import type { BlueprintAssetPinResolver } from "./assetNameCatalog";
import {
    createAssetPinLookup,
    groupIncomingEdges,
    incomingEdgeKey,
    judgeAssetPinSource,
    type AssetNameGap,
} from "./assetNameGaps";
import type { SearchJumpTarget } from "../search/searchIndexModel";

/**
 * Asset reverse lookup — the pure model.
 *
 * Extraction turns each document that can *hold* an asset id into a flat {@link AssetReference}
 * list plus the {@link ReferenceIndexGap}s it could not turn into one; the service owns *when*
 * slices rebuild, this file owns *what counts as a reference* and *what counts as not knowing*.
 *
 * Three decisions worth knowing before editing an extractor:
 *
 *  - **Structural sweep, not resolved state.** UI element props are walked structurally rather than
 *    through `AppearanceResolver`. A reference is a reference regardless of which appearance variant
 *    happens to be active, and resolving would report only the variant the resolver picked — the
 *    exact case where "delete is safe" is most likely to be wrong. The cost is that dormancy has to
 *    be judged per site (see below) instead of read off the resolved props.
 *  - **Dormant references are still references.** `ImageFill.assetId` deliberately survives a
 *    `fillType` flip to `"color"` (so the image comes back when the user flips back), so the id sits
 *    in the document doing nothing visible. Those sites are reported with `dormant: true` rather
 *    than dropped: deleting the asset would silently empty the fill the user is about to restore.
 *    `resourceDiagnostics` gates on `fillType === "image"` because it asks a different question —
 *    "is this widget broken *right now*" — and that gate is wrong for deletion safety.
 *  - **Not every id is a library asset.** Builtin font stacks and dev-mode save previews are
 *    id-shaped but have no library row behind them; they are filtered at the single choke point
 *    {@link isLibraryAssetId} so no extractor can forget.
 *
 * ## The index says when it does not know
 *
 * Two shapes hold an asset without naming its id, and neither can be read by pattern-matching the
 * value. Both are covered as far as they can be, and what remains is *reported*, because the caller
 * that matters is deciding whether deleting a file is safe:
 *
 *  - **`app://fs/{token}` URLs.** A widget's `backgroundImage` and the legacy `imageUrl` are
 *    free-text URL fields, and a grant token carries no information about the file it opens. The
 *    tokens this session minted are recorded as they are minted (`assets/assetUrlTokens.ts`) and
 *    resolved back to an asset id here. Any other token yields a `hashUrlUnresolved` gap.
 *  - **`blueprint.data.jsonLiteral` params.** Covered structurally rather than by scanning JSON for
 *    id-shaped strings, which would report references that do not exist and block legitimate
 *    deletes. A pin declares that it carries an asset (`BlueprintNodePinDef.assetRef`), and an edge
 *    into such a pin is followed to its source: a JSON or String literal there is read as the asset
 *    it feeds. Where the value is computed instead, `findAssetNameGaps` (`assetNameGaps.ts`) is the
 *    one judgement of whether that is a gap; the service reports its answer as `computedAssetPin`.
 *
 * Every reason that clears {@link ReferenceIndexResult.complete} is listed on
 * {@link ReferenceGapReason}, and that union is the whole list: an index that never built, a slice
 * that threw, a document that would not load, a blueprint this walk cannot read (a script module,
 * or one no owner claims), a node type the catalogue does not know, and the two above. A gap says
 * which kinds of asset it could be hiding a use of, so one unreadable widget does not put the
 * sounds beyond deleting — see {@link ReferenceIndexGap.affects}.
 *
 * **Known and deliberately not covered:** `UIComponentLink.params` is a bag of author-typed strings
 * (`document.ts`), and a component param is declared `type: "string"` with no asset-typed variant to
 * declare instead. Reporting a gap per component instance would fire on every project that uses a
 * param for a label, which is nearly all of them; reading the values would be the id-shaped-string
 * heuristic this file refuses everywhere else. Closing it needs an asset-typed component param.
 *
 * Nothing may treat an incomplete index as "nothing uses this": the asset delete guard refuses for
 * the kinds in doubt, and `assets/unused` withholds those kinds and says why.
 */

/** Which kind of document holds the reference — drives grouping and the icon in the UI. */
export type ReferenceSiteKind = "story" | "blueprint" | "uiElement" | "voice" | "character" | "design"
    | "projectSettings" | "plugin";

export interface AssetReference {
    /** Stable unique id (React key, and the dedupe key when slices are merged). */
    id: string;
    assetId: string;
    kind: ReferenceSiteKind;
    /** Primary label — the containing entity (scene, blueprint, widget, character). */
    label: string;
    /** Context line: `story › scene`, the variant name, the locale… */
    detail?: string;
    /**
     * Dotted path of the field holding the id (`audio.assetId`, `appearance.imageFill`). Shown
     * verbatim as the "where" column, so it should read as the field an author would recognise.
     */
    field: string;
    /** Stored but not currently rendered — see the dormancy note in the file header. */
    dormant?: boolean;
    /** Reuse of the global-search navigation layer; absent when a site has no deep link yet. */
    target?: SearchJumpTarget;
}

/** The slices the index is assembled from; a gap names the one it came from. */
export type ReferenceSliceKind = "story" | "storyAnimation" | "blueprint" | "ui" | "voice" | "character"
    | "design" | "projectSettings" | "plugin";

/**
 * Why one site could not be turned into a reference.
 *
 * Enumerated rather than free text so a consumer can act on the kind (and a message can be written
 * for it) without parsing a sentence.
 */
export type ReferenceGapReason =
    /** Nothing has been read yet, so the index describes no part of the project. */
    | "indexNotBuilt"
    /** A slice threw while being built, so everything it would have contributed is missing. */
    | "sliceFailed"
    /** A document could not be loaded or parsed, so its references were never seen. */
    | "documentUnreadable"
    /** A blueprint this walk cannot read: a script module, or one no owner claims. */
    | "blueprintProgramNotWalked"
    /** A node type the catalogue does not know, so which of its params hold assets is unknown. */
    | "unknownNodeType"
    /** An `app://fs/{token}` URL whose token this session did not mint, so it names no asset. */
    | "hashUrlUnresolved"
    /** An asset picked by a name assembled at run time, which no package can carry (`findAssetNameGaps`). */
    | "computedAssetPin";

/**
 * The kinds of library asset a gap can cast doubt on.
 *
 * Narrower than `AssetType` on purpose: what a gap knows is what the *site* could hold, and a site
 * holds a picture, a clip or a typeface. Nothing in the project can put a sound behind an image URL,
 * which is what keeps one unreadable widget from putting the whole library beyond deleting.
 */
export type ReferenceAssetKind = "image" | "audio" | "font";

export interface ReferenceIndexGap {
    reason: ReferenceGapReason;
    /** Absent when the gap is the whole index rather than one slice of it. */
    slice?: ReferenceSliceKind;
    /**
     * Where it is, in the words the author's own document uses (`Main Story › Opening`,
     * `Title Screen.backgroundImage`). Shown verbatim, so it has to read as a place they can go to.
     * Absent only when the gap has no site: an index that never built is not anywhere.
     */
    location?: string;
    /**
     * Which kinds of asset this gap could be hiding a use of. **Absent means every kind** — an
     * unread document can hold anything.
     *
     * This is what keeps one bad site from disabling the whole library. A widget with a picture the
     * index cannot identify says nothing about whether a sound is used, and without the distinction
     * a single pasted URL would make every asset in the project undeletable and silence the unused
     * report entirely.
     */
    affects?: readonly ReferenceAssetKind[];
    /** Reuse of the global-search navigation layer; absent when a site has no deep link. */
    target?: SearchJumpTarget;
    /**
     * For a `computedAssetPin` gap, the use itself: where the name is used and where it is made.
     *
     * What every surface renders the gap from, so the canvas, the build, the project check and the
     * delete dialog all say the same sentence about it, naming the node in the author's language.
     */
    assetName?: AssetNameGap;
}

/**
 * Whether the index covers the whole project, and where it does not.
 *
 * A boolean alone would be unactionable: "something is missing" with no way to say what, and no way
 * for a message to send the author anywhere. `complete` is `gaps.length === 0` for a built index,
 * and false for an index that never finished building at all.
 *
 * `complete` answers the project-wide question. A consumer asking about particular assets asks
 * {@link referenceGapsAffecting} instead, which is the difference between "one widget is unclear"
 * and "nothing may be deleted".
 */
export interface ReferenceIndexResult {
    complete: boolean;
    gaps: readonly ReferenceIndexGap[];
}

/**
 * The gaps that cast doubt on assets of these kinds.
 *
 * A gap with no `affects` is returned for every question, because an unread document can hold a use
 * of anything. Passing no kinds asks the project-wide question and returns every gap.
 */
export function referenceGapsAffecting(
    gaps: readonly ReferenceIndexGap[],
    kinds?: readonly ReferenceAssetKind[],
): ReferenceIndexGap[] {
    if (!kinds) {
        return [...gaps];
    }
    return gaps.filter(gap => !gap.affects || gap.affects.some(kind => kinds.includes(kind)));
}

/**
 * What an extractor that can fail to understand a site returns.
 *
 * Only the two extractors that can produce a gap return this shape; the rest return references,
 * because their fields are typed and there is nothing for them to fail to understand. Adding a gap
 * site to one of those is a signature change, which is the point: it cannot be added quietly.
 */
export interface ReferenceExtraction {
    references: AssetReference[];
    gaps: ReferenceIndexGap[];
}

/** Resolves an `app://fs/{token}` token back to the asset the renderer minted it for. */
export type AssetUrlTokenResolver = (token: string) => string | null;

/**
 * Reject id-shaped values that have no asset-library row behind them.
 *
 * Every extractor funnels through here rather than filtering locally, because each of these
 * prefixes reaches more than one extractor (builtin fonts land in both UI props and appearance
 * rows) and a missed one shows up as a phantom usage that blocks a legitimate delete.
 */
export function isLibraryAssetId(value: unknown): value is string {
    if (typeof value !== "string") {
        return false;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return false;
    }
    return (
        !trimmed.startsWith(BUILTIN_EDITOR_FONT_ID_PREFIX) &&
        !trimmed.startsWith(DEV_MODE_SAVE_PREVIEW_ASSET_ID_PREFIX)
    );
}

/**
 * The project's default font stack, as references.
 *
 * Small, and the only reason it is a slice of its own: these are the one asset use that lives
 * outside every document the other five walk. Without it a font that the whole game is set in reads
 * as unreferenced — the unused-asset report offers it for deletion, and the delete guard lets it go
 * without a word, taking the typeface out of every line of text at once.
 *
 * `label` is a fixed word rather than something the author named, the way `BLUEPRINT_SLICE_LOCATION`
 * is: there is one of these per project and nobody named it. The rung's place in the stack goes in
 * `field`, because the order is what an author would need to recognise the row.
 */
/** Project ▸ Design, scrolled to the font stack: where the stack is edited. */
const PROJECT_FONT_STACK_TARGET: SearchJumpTarget = { kind: "projectPage", page: "design", part: "fonts" };

export function extractProjectFontReferences(
    fonts: readonly { assetId: string }[],
    label: string,
): AssetReference[] {
    const references: AssetReference[] = [];
    fonts.forEach((entry, index) => {
        if (!isLibraryAssetId(entry.assetId)) {
            return;
        }
        references.push({
            id: `design:font:${entry.assetId.trim()}`,
            assetId: entry.assetId.trim(),
            kind: "design",
            label,
            field: `fonts[${index + 1}]`,
            target: PROJECT_FONT_STACK_TARGET,
        });
    });
    return references;
}

/** Project ▸ Settings, scrolled to the letterbox: where its picture is chosen. */
export const PROJECT_LETTERBOX_TARGET: SearchJumpTarget = { kind: "projectPage", page: "settings", part: "letterbox" };

/**
 * The project's letterbox picture, as a reference.
 *
 * A slice of its own for the reason the font stack is one: it lives in `.nlproj`, outside every
 * document the other slices walk, and a picture drawn around every screen of the game would
 * otherwise read as unused - offered for deletion by the project check, and deleted without a word.
 */
export function extractLetterboxReferences(
    letterbox: { image: { assetId: string } | null },
    label: string,
): AssetReference[] {
    const assetId = letterbox.image?.assetId.trim() ?? "";
    if (!isLibraryAssetId(assetId)) {
        return [];
    }
    return [{
        id: `projectSettings:letterbox:${assetId}`,
        assetId,
        kind: "projectSettings",
        label,
        field: "letterbox.image",
        target: PROJECT_LETTERBOX_TARGET,
    }];
}

/** Group references by asset id — the shape the panel queries. */
export function buildReferenceIndex(references: readonly AssetReference[]): Map<string, AssetReference[]> {
    const index = new Map<string, AssetReference[]>();
    for (const reference of references) {
        const bucket = index.get(reference.assetId);
        if (bucket) {
            bucket.push(reference);
        } else {
            index.set(reference.assetId, [reference]);
        }
    }
    return index;
}

// ---------------------------------------------------------------------------
// Story
// ---------------------------------------------------------------------------

/**
 * Expands an asset set id to the assets it can resolve to, or null for an ordinary asset.
 *
 * Supplied by `ReferenceService`, which has the project's sets and its library; the model stays a
 * pure function of a document and this.
 */
export type AssetSetExpander = (assetId: string) => readonly string[] | null;

/**
 * What a reference to `assetId` actually uses.
 *
 * A set id names no bytes of its own - it resolves to one of its members, and *which* one depends on
 * the language the game runs in, so all of them are used. Answering with the members is what keeps
 * two rules honest at once: the set id is not a dangling reference (it names assets that exist), and
 * the members are not unused (a row reaches every one of them).
 *
 * A set that resolves to nothing contributes no reference rather than its own id. The row is broken
 * either way, and `assets/group-incomplete` says so in words an author can act on - where a dangling
 * asset id would send them looking for a file that was never supposed to exist.
 */
function expandReferencedAsset(assetId: string, expand?: AssetSetExpander): readonly string[] {
    const members = expand?.(assetId);
    return members ? members : [assetId];
}

/**
 * Split a slice's references into "what this uses" and "what named a set".
 *
 * The story scan does this as it walks, because it is building both lists from one pass over a
 * document it is already inside. Every other slice produces its references first and asks afterwards,
 * which is the same answer arrived at from the other end: a reference whose id is a set stands for
 * one reference per member, and the site itself is recorded so removing the set can name it.
 *
 * Applied per slice rather than once over the whole index, because the two lists are stored per
 * slice and rebuilt per slice - a slice that re-reads has to replace both of its own halves.
 *
 * Without this, a set id in a character or a widget reaches the index as an ordinary asset id, and
 * `assets/missing` - an error, which refuses the build - reports it as a reference to a file that
 * does not exist. That is the whole reason a set is usable in those fields at all.
 */
export function splitAssetSetReferences(
    references: readonly AssetReference[],
    expand?: AssetSetExpander,
    /**
     * Whether this particular site may name a set at all.
     *
     * Absent means every site in the slice may, which is true of stories. The interface has one
     * field that may not - a typeface, see `uiAssetSlotAcceptsSets` - and so does a character: its
     * model, see {@link CHARACTER_MODEL_FIELD}. Leaving such a site unexpanded is what keeps
     * `assets/missing` pointed at it: a set id there is a reference the build cannot resolve, and it
     * has to stay reported as one rather than be quietly counted as a use of the set's files.
     */
    accepts?: (reference: AssetReference) => boolean,
): { references: AssetReference[]; setReferences: AssetReference[] } {
    if (!expand) {
        return { references: [...references], setReferences: [] };
    }
    const out: AssetReference[] = [];
    const setReferences: AssetReference[] = [];
    for (const reference of references) {
        const members = accepts && !accepts(reference) ? null : expand(reference.assetId);
        if (!members) {
            out.push(reference);
            continue;
        }
        // Recorded whether or not it resolves to anything: a set with no files is exactly the one
        // whose removal leaves a field naming an id nothing in the project has.
        setReferences.push(reference);
        for (const memberId of members) {
            // The member is in the key for the reason the story scan gives: one field naming a set
            // uses several assets, and a single key would leave every language after the first
            // invisible to the index.
            out.push({ ...reference, id: `${reference.id}:${memberId}`, assetId: memberId });
        }
    }
    return { references: out, setReferences };
}

/** One story read: what the index answers with, and the sites that named an asset set. */
export interface StoryAssetReferenceScan {
    references: AssetReference[];
    /**
     * Sites naming a set, carrying the set's own id.
     *
     * Deliberately not in `references`: that index answers "what uses this asset", and a set is not
     * an asset - a set id in there would be a dangling id to every rule that reads it. This list
     * answers the question asked just before a set is removed, which the index cannot: a row names
     * the set, not the file, so it goes on naming it after the file is gone.
     */
    setReferences: AssetReference[];
}

/** One field on a row that can name an asset, and whatever that field currently holds. */
export interface StoryBlockAssetSite {
    /** Dotted field path, rendered verbatim as the references panel's "where" column. */
    field: string;
    /** An asset id, a set id, or nothing - the caller decides what a value is worth. */
    assetId: unknown;
}

/**
 * Every field on one row that can name an asset.
 *
 * The single statement of which fields those are, read from two ends: the reference index asks so
 * it can record what uses a file, and a row copied to the clipboard asks so the files it needs can
 * be offered to whichever project it is pasted into. Stating it twice would let a new
 * asset-carrying action be added to one and be silently invisible to the other.
 */
export function listBlockAssetSites(block: StoryBlock): StoryBlockAssetSite[] {
    const sites: StoryBlockAssetSite[] = [];
    // Inline images and reveal-time sound effects live inside a text segment's rich runs. They are
    // collected here, beside the flat payload fields, so the reference index, the unused-asset rule
    // and the foreign-paste asset transfer all see them. A note is editor-only, but its text still
    // owns the picture the author picked and must keep it from looking unused.
    const pushSegmentSites = (prefix: string, segment: StoryTextSegment | undefined): void => {
        if (!segment?.rich) {
            return;
        }
        segment.rich.forEach((run, index) => {
            if ("image" in run) {
                sites.push({ field: `${prefix}.rich[${index}].image`, assetId: run.image.assetId });
            } else if ("event" in run && run.event.sound) {
                sites.push({ field: `${prefix}.rich[${index}].event.sound`, assetId: run.event.sound.assetId });
            }
        });
    };
    if (block.kind === "note") {
        pushSegmentSites("note.text", block.payload.text);
        return sites;
    }
    if (block.kind === "nodeAction") {
        const payload = block.payload;
        if (payload.action === "dialogue") {
            sites.push({ field: "dialogue.voiceAssetId", assetId: payload.voiceAssetId });
            pushSegmentSites("dialogue.text", payload.text);
        } else if (payload.action === "narration") {
            pushSegmentSites("narration.text", payload.text);
        } else if (payload.action === "choice") {
            pushSegmentSites("choice.prompt", payload.prompt);
        } else if (payload.action === "choiceOption") {
            pushSegmentSites("choiceOption.text", payload.text);
        }
        return sites;
    }
    // A jump is its own block kind, not an action, so the switch below never sees it - and it
    // carries a transition, which since 0.30.0 can name a rule image.
    if (block.kind === "jump") {
        sites.push({ field: "transition.ruleAssetId", assetId: block.payload.transition?.ruleAssetId });
        return sites;
    }
    if (block.kind !== "action") {
        return sites;
    }
    const payload = block.payload;
    // Every transition-carrying payload can name a rule image, and it is the one asset a row uses
    // without the id sitting on the payload itself. Collected before the switch so a new
    // transition-carrying action cannot forget it.
    // `nvl` is excluded because its `transition` is a StoryTransformRef and not a transition at all
    // - the panel animates through its own transform, and it has no kind.
    if ("transition" in payload && payload.action !== "nvl") {
        sites.push({ field: "transition.ruleAssetId", assetId: payload.transition?.ruleAssetId });
    }
    switch (payload.action) {
        case "setBackground":
            sites.push({ field: "background.assetId", assetId: payload.assetId });
            break;
        case "character":
            sites.push({ field: "character.assetId", assetId: payload.assetId });
            break;
        case "audio":
            sites.push({ field: "audio.assetId", assetId: payload.assetId });
            break;
        case "image":
            sites.push({ field: "image.assetId", assetId: payload.assetId });
            break;
        case "video":
            sites.push({ field: "video.assetId", assetId: payload.assetId });
            break;
        case "vfx":
            // An overlay plays a video asset - the same pipeline `/video` uses - and a scene full of
            // `/vfx fire name=…` rows was reporting its clips as unused, which the guide reads as
            // "safe to delete".
            sites.push({ field: "vfx.assetId", assetId: payload.assetId });
            break;
        default:
            break;
    }
    // Every transform a row carries can name a mask picture - a `/transform`, and equally the pose a
    // `/show`, `/image`, `/text`, `/layer` or character row brings an object on with - and so can the
    // `from=` bag it starts from. Collected after the switch for every payload that has one, so a new
    // transform-carrying action cannot forget it. `displayable` keeps its historical field name.
    if ("transform" in payload && payload.transform) {
        const prefix = payload.action === "displayable" ? "displayable" : `${payload.action}.transform`;
        const to = payload.transform.to?.maskAssetId;
        const from = payload.transform.from?.maskAssetId;
        sites.push({ field: payload.action === "displayable" ? "displayable.maskAssetId" : `${prefix}.maskAssetId`, assetId: to ?? undefined });
        if (from) {
            sites.push({ field: `${prefix}.from.maskAssetId`, assetId: from });
        }
    }
    return sites;
}

export function extractStoryAssetReferences(
    document: StoryDocument,
    storyName: string,
    expandAssetSet?: AssetSetExpander,
): AssetReference[] {
    return scanStoryAssetReferences(document, storyName, expandAssetSet).references;
}

export function scanStoryAssetReferences(
    document: StoryDocument,
    storyName: string,
    expandAssetSet?: AssetSetExpander,
): StoryAssetReferenceScan {
    const references: AssetReference[] = [];
    const setReferences: AssetReference[] = [];

    for (const scene of listScenesInDocumentOrder(document)) {
        const sceneName = scene.name;
        const detail = `${storyName} › ${sceneName}`;

        const pushBlockReference = (blockId: string, field: string, assetId: unknown) => {
            if (!isLibraryAssetId(assetId)) {
                return;
            }
            const trimmed = assetId.trim();
            const members = expandAssetSet?.(trimmed);
            if (members) {
                // Recorded whether or not it resolves to anything. A set with no files is exactly
                // the one whose removal leaves a row naming an id nothing in the project has.
                setReferences.push({
                    id: `assetSet:${document.id}:${scene.id}:${blockId}:${field}`,
                    assetId: trimmed,
                    kind: "story",
                    label: sceneName,
                    detail,
                    field,
                    target: {
                        kind: "storyBlock",
                        storyId: document.id,
                        sceneId: scene.id,
                        blockId,
                        storyName,
                        sceneName,
                    },
                });
            }
            for (const memberId of expandReferencedAsset(trimmed, expandAssetSet)) {
                references.push({
                    // The member is in the key: one row naming a set uses several assets, and a
                    // single key would leave every language after the first invisible to the index.
                    id: memberId === trimmed
                        ? `story:${document.id}:${scene.id}:${blockId}:${field}`
                        : `story:${document.id}:${scene.id}:${blockId}:${field}:${memberId}`,
                    assetId: memberId,
                    kind: "story",
                    label: sceneName,
                    detail,
                    field,
                    target: {
                        kind: "storyBlock",
                        storyId: document.id,
                        sceneId: scene.id,
                        blockId,
                        storyName,
                        sceneName,
                    },
                });
            }
        };

        /**
         * One of the scene's own two asset fields, read the way a row's is.
         *
         * Sets are expanded here too, for the reason `expandReferencedAsset` gives: a scene naming a
         * set uses every file it can resolve to, and recording the set id itself would report a
         * dangling reference for a scene whose background resolves perfectly well.
         */
        const pushSceneReference = (field: string, assetId: unknown, suffix: string) => {
            if (!isLibraryAssetId(assetId)) {
                return;
            }
            const trimmed = assetId.trim();
            const target = {
                kind: "storyScene" as const,
                storyId: document.id,
                sceneId: scene.id,
                storyName,
                sceneName,
            };
            if (expandAssetSet?.(trimmed)) {
                setReferences.push({
                    id: `assetSet:${document.id}:${scene.id}:__scene__:${suffix}`,
                    assetId: trimmed,
                    kind: "story",
                    label: sceneName,
                    detail,
                    field,
                    target,
                });
            }
            for (const memberId of expandReferencedAsset(trimmed, expandAssetSet)) {
                references.push({
                    id: memberId === trimmed
                        ? `story:${document.id}:${scene.id}:__scene__:${suffix}`
                        : `story:${document.id}:${scene.id}:__scene__:${suffix}:${memberId}`,
                    assetId: memberId,
                    kind: "story",
                    label: sceneName,
                    detail,
                    field,
                    target,
                });
            }
        };

        pushSceneReference(
            "scene.defaultBackgroundAssetId",
            scene.defaultBackgroundAssetId,
            "defaultBackgroundAssetId",
        );

        pushSceneReference("scene.bgm.assetId", scene.bgm?.assetId, "bgm");

        // Depth first, so the "used by" list under an asset reads down the scene the way the author
        // wrote it. The record's key order would be UUID order once it has been rewritten once.
        for (const block of listSceneBlocksInDocumentOrder(scene)) {
            for (const site of listBlockAssetSites(block)) {
                pushBlockReference(block.id, site.field, site.assetId);
            }
        }
    }

    return { references, setReferences };
}

/**
 * Story animation slice: the two preview images on an animation asset.
 *
 * Editor-only - the compiler ignores both, and neither affects the produced Transform. They are
 * still library assets an author picked, so deleting one silently empties the Story Motion preview
 * they set up. "Unused by the runtime" and "safe to delete" are different questions, and this index
 * answers the second.
 */
export function extractStoryAnimationAssetReferences(animation: StoryAnimationAsset): AssetReference[] {
    const references: AssetReference[] = [];

    const push = (field: string, assetId: unknown) => {
        if (!isLibraryAssetId(assetId)) {
            return;
        }
        references.push({
            id: `storyAnimation:${animation.id}:${field}`,
            assetId: assetId.trim(),
            kind: "story",
            label: animation.name,
            detail: animation.targetKind,
            field: `animation.${field}`,
            // The motion's own editor, where both previews are picked.
            target: { kind: "storyMotion", animationId: animation.id },
        });
    };

    push("previewAssetId", animation.previewAssetId);
    push("previewBackgroundAssetId", animation.previewBackgroundAssetId);

    return references;
}

// ---------------------------------------------------------------------------
// Blueprint
// ---------------------------------------------------------------------------

export type { BlueprintAssetPin, BlueprintAssetPinResolver } from "./assetNameCatalog";

/**
 * The asset id a pin value holds, by the kind of asset the pin declares.
 *
 * A clip and a typeface are both the bare id; only the picture grew an envelope, and a graph saved
 * before it existed still stores the raw string, which `blueprintImageAssetId` also accepts.
 */
function readAssetPinValue(kind: BlueprintAssetPinKind, value: unknown): string | null {
    if (kind === "image") {
        const imageAssetId = blueprintImageAssetId(value);
        return isLibraryAssetId(imageAssetId) ? imageAssetId : null;
    }
    return isLibraryAssetId(value) ? value.trim() : null;
}

/**
 * Blueprint slice: every pin the catalogue declares as asset-bearing, on every graph node.
 *
 * Walks events, functions **and macros**. `extractBlueprintEntries` in the search index omits
 * macros; a node buried in a macro is exactly the kind of usage a delete guard must not miss.
 *
 * An asset pin fed by an edge is read through the one judgement every surface shares
 * (`judgeAssetPinSource`): a literal source is the asset it holds, a declared source is already
 * accounted for, and anything else is not a reference this walk can read. Those last ones are not
 * reported from here: whether such a value names an asset the package carries is a question about
 * the whole project rather than about this document, and `findAssetNameGaps` is what answers it.
 */
export function extractBlueprintAssetReferences(
    document: BlueprintDocument,
    options: {
        resolveNodeLabel?: (nodeType: string) => string | undefined;
        resolveAssetPins?: BlueprintAssetPinResolver;
    } = {},
): ReferenceExtraction {
    const { resolveNodeLabel, resolveAssetPins } = options;
    const references: AssetReference[] = [];
    const gaps: ReferenceIndexGap[] = [];

    const unknownNodeTypes = new Set<string>();
    const reportedUnknownSites = new Set<string>();
    const assetPinsFor = createAssetPinLookup(nodeType => {
        const declared = resolveAssetPins ? resolveAssetPins(nodeType) : [];
        if (declared === null) {
            unknownNodeTypes.add(nodeType);
        }
        return declared;
    });

    const ownerKeyByBlueprintId = new Map<string, string>();
    for (const [ownerKey, record] of Object.entries(document.ownerRecords)) {
        if (record.blueprintId) {
            ownerKeyByBlueprintId.set(record.blueprintId, ownerKey);
        }
    }

    for (const blueprint of Object.values(document.blueprints)) {
        const ownerKey = ownerKeyByBlueprintId.get(blueprint.id);
        if (!ownerKey || hasScriptLayer(blueprint)) {
            /**
             * Two shapes this walk cannot read, and both used to leave no trace at all.
             *
             * A script layer is TypeScript the author wrote, and an asset id in that source is a
             * plain string literal this file has no business parsing - so a blueprint holding one
             * cannot be proven to use nothing, whatever its graph layers say. A blueprint no
             * `ownerRecords` entry claims is unreachable from here for a different reason: without
             * an owner there is no jump target to report it under. Either way an asset used only
             * from it was reported as used by nothing.
             */
            gaps.push({
                reason: "blueprintProgramNotWalked",
                slice: "blueprint",
                location: blueprint.name,
                // A script layer's blueprint opens like any other; one no owner claims is reached
                // from no editor at all, and says only its name.
                ...(ownerKey ? { target: { kind: "blueprint" as const, blueprintId: blueprint.id, ownerKey } } : {}),
            });
            continue;
        }

        const graphs = blueprint.graphs;
        const slots: Array<{ focus: "event" | "function" | "macro"; graphId: string; ir: BlueprintGraphIr | undefined }> = [
            ...Object.entries(graphs.events).map(([graphId, slot]) => ({ focus: "event" as const, graphId, ir: slot.graph })),
            ...Object.entries(graphs.functions).map(([graphId, slot]) => ({ focus: "function" as const, graphId, ir: slot.graph })),
            ...Object.entries(graphs.macros ?? {}).map(([graphId, slot]) => ({ focus: "macro" as const, graphId, ir: slot.graph })),
        ];

        for (const { focus, graphId, ir } of slots) {
            const nodes = ir?.nodes ?? {};
            // Grouped by the pin they land on, so following one asset pin is a lookup rather than a
            // scan of every edge in the graph per pin.
            const incomingEdges = groupIncomingEdges(ir);

            for (const node of Object.values(nodes)) {
                const nodeLabel = resolveNodeLabel?.(node.type) ?? node.type;
                const target: SearchJumpTarget = {
                    kind: "blueprint",
                    blueprintId: blueprint.id,
                    ownerKey,
                    focusNodeId: node.id,
                    // Macro graphs have no focus slot of their own; the node id still lands the
                    // editor on the right graph.
                    ...(focus === "event" ? { focusEventId: graphId } : {}),
                    ...(focus === "function" ? { focusFunctionId: graphId } : {}),
                };

                const params = node.params ?? {};
                const push = (suffix: string, field: string, assetId: string) => {
                    references.push({
                        id: `bp:${blueprint.id}:${graphId}:${node.id}:${suffix}`,
                        assetId,
                        kind: "blueprint",
                        label: nodeLabel,
                        detail: blueprint.name,
                        field,
                        target,
                    });
                };

                const assetPins = assetPinsFor(node.type);
                if (unknownNodeTypes.has(node.type) && !reportedUnknownSites.has(`${blueprint.id} ${node.type}`)) {
                    // Reported once per blueprint rather than once per node: an uninstalled plugin
                    // leaves dozens of identical nodes behind, and dozens of identical findings say
                    // nothing the first one did not.
                    reportedUnknownSites.add(`${blueprint.id} ${node.type}`);
                    gaps.push({
                        reason: "unknownNodeType",
                        slice: "blueprint",
                        location: `${blueprint.name} › ${nodeLabel}`,
                        target,
                    });
                }
                // Keyed by stored key rather than by pin, because two pins can name the same one
                // (`value` publishes what `asset` stores) and reading it twice would list one site
                // twice in the "used by" panel.
                const readParamKeys = new Set<string>();

                for (const pin of assetPins) {
                    if (pin.origin !== "published" && !readParamKeys.has(pin.paramKey)) {
                        readParamKeys.add(pin.paramKey);
                        // `normalizeBlueprintImageAssetValue` also accepts a bare string, so legacy
                        // graphs that stored the raw id instead of the `{kind:"imageAsset"}` wrapper
                        // are covered.
                        const stored = readAssetPinValue(pin.kind, params[pin.paramKey]);
                        if (stored) {
                            push(pin.paramKey, pin.paramKey, stored);
                        }
                    }
                    if (!pin.input) {
                        continue;
                    }
                    for (const edge of incomingEdges.get(incomingEdgeKey(node.id, pin.pinId)) ?? []) {
                        const source = nodes[edge.from.nodeId];
                        if (!source) {
                            continue;
                        }
                        // A declared source is not read again: either its own node already named
                        // the asset it stores, or it publishes one the host resolves at run time,
                        // which is no library reference at all.
                        const judgement = judgeAssetPinSource(source, edge.from.port, assetPinsFor);
                        if (judgement.kind !== "literal") {
                            continue;
                        }
                        const wired = readAssetPinValue(pin.kind, judgement.value);
                        if (wired) {
                            push(`${pin.pinId}:from:${source.id}`, pin.paramKey, wired);
                        }
                    }
                }

                // The pin was renamed `assetId` → `asset`, and Set Image Asset still falls back to
                // the old name when `asset` is unset (widgetPropertyNodes.ts). Mirroring that
                // precedence rather than reading both keeps a graph saved before the rename from
                // reporting its image as unused, without inventing a second live reference for a
                // node that has already been migrated. A node that declares `assetId` as a pin of
                // its own has just read it above.
                if (params.asset === undefined && !readParamKeys.has("assetId")) {
                    const legacyAssetId = readAssetPinValue("image", params.assetId);
                    if (legacyAssetId) {
                        push("assetId", "assetId", legacyAssetId);
                    }
                }
            }
        }
    }

    return { references, gaps };
}

/**
 * An asset-name gap as the index reports it.
 *
 * `location` is the English fallback for the one reader that prints it unrendered (a log line);
 * every surface an author reads renders {@link ReferenceIndexGap.assetName} instead, which names the
 * node the way the canvas does.
 */
export function assetNameGapToIndexGap(gap: AssetNameGap): ReferenceIndexGap {
    const sink = gap.sink;
    const target = assetNameGapTarget(gap);
    return {
        reason: "computedAssetPin",
        slice: sink.kind === "pin" ? "blueprint" : "ui",
        location: sink.kind === "pin"
            ? `${sink.blueprintName} › ${sink.nodeTitle}.${sink.pinId}`
            : `${sink.surfaceName ?? sink.componentName ?? ""} › ${sink.elementName}.${sink.propPath}`,
        // The sink says which kind of asset can arrive on it, so this casts no doubt on the rest of
        // the library.
        affects: [gap.assetKind],
        ...(target ? { target } : {}),
        assetName: gap,
    };
}

/**
 * Where a gap sends the author: the node that takes the name, or for a bound property the value
 * blueprint it reads - and failing that, the widget itself, selected on its page or in its component
 * definition.
 */
export function assetNameGapTarget(gap: AssetNameGap): SearchJumpTarget | undefined {
    const sink = gap.sink;
    if (sink.kind === "pin") {
        return {
            kind: "blueprint",
            blueprintId: sink.blueprintId,
            ownerKey: sink.ownerKey,
            focusNodeId: sink.nodeId,
            ...(sink.graphKind === "event" ? { focusEventId: sink.graphId } : {}),
            ...(sink.graphKind === "function" ? { focusFunctionId: sink.graphId } : {}),
        };
    }
    if (sink.blueprintId && sink.ownerKey) {
        const origin = gap.origin;
        return {
            kind: "blueprint",
            blueprintId: sink.blueprintId,
            ownerKey: sink.ownerKey,
            ...(origin.kind === "node" && origin.blueprintId === sink.blueprintId
                ? { focusNodeId: origin.nodeId, ...(origin.graphKind === "event" ? { focusEventId: origin.graphId } : {}) }
                : {}),
        };
    }
    if (sink.surfaceId) {
        return { kind: "uiSurface", surfaceId: sink.surfaceId, elementId: sink.elementId };
    }
    return sink.componentId ? { kind: "uiComponent", componentId: sink.componentId, elementId: sink.elementId } : undefined;
}

// ---------------------------------------------------------------------------
// UI editor
// ---------------------------------------------------------------------------

function readRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * An `ImageFill` is dormant when its containing prop bag currently fills with a colour. The sibling
 * `fillType` lives next to the fill, so dormancy is decided at the same nesting level rather than
 * from the element root — a scrollbar track can fill with an image while the widget itself does not.
 */
function isDormantFill(container: Record<string, unknown>): boolean {
    return "fillType" in container && container.fillType !== "image";
}

/**
 * The free-text URL props. Both take whatever the author types, so either can hold an
 * `app://fs/{token}` grant URL, which names a file without naming the asset it belongs to.
 */
const URL_VALUED_PROP_KEYS: ReadonlySet<string> = new Set(["backgroundImage", "imageUrl"]);

function extractElementAssetReferences(
    element: UIElement,
    ownerLabel: string | undefined,
    resolveAssetToken: AssetUrlTokenResolver | undefined,
    gaps: ReferenceIndexGap[],
    /** Where the widget is edited - its page or component definition, with it selected. */
    target?: SearchJumpTarget,
): AssetReference[] {
    const references: AssetReference[] = [];
    const props = readRecord(element.props);
    if (!props) {
        return references;
    }

    const label = element.name?.trim() || element.type;
    const push = (suffix: string, field: string, assetId: unknown, dormant?: boolean, detail?: string) => {
        if (!isLibraryAssetId(assetId)) {
            return;
        }
        references.push({
            id: `ui:${element.id}:${suffix}`,
            assetId: assetId.trim(),
            kind: "uiElement",
            label,
            detail: detail ?? ownerLabel,
            field,
            ...(dormant ? { dormant: true } : {}),
            ...(target ? { target } : {}),
        });
    };

    /**
     * A URL prop resolves to an asset only when this session minted the token in it.
     *
     * Anything else is a gap rather than a resolution. The likeliest such URL is a dead one — a
     * grant token pasted in from an earlier run, whose grant died with that process, so the widget
     * draws nothing. But "likeliest" is not "certain", and the two are indistinguishable from here:
     * a token this session did not mint may still be a live grant another window holds. The gap is
     * scoped to pictures, which is what a URL prop can draw, so a widget nobody has fixed does not
     * put every sound and typeface in the project beyond deleting.
     *
     * A plain `https:` address is neither reference nor gap — it names no library asset at all.
     */
    const pushUrlValue = (suffix: string, field: string, value: unknown, dormant?: boolean, detail?: string) => {
        const token = parseAssetUrlToken(value);
        if (!token) {
            return;
        }
        const assetId = resolveAssetToken?.(token);
        if (assetId) {
            push(suffix, field, assetId, dormant, detail);
            return;
        }
        gaps.push({
            reason: "hashUrlUnresolved",
            slice: "ui",
            location: `${label}.${field}`,
            affects: ["image"],
            // The widget, selected, which is where the URL is replaced with a picked picture.
            ...(target ? { target } : {}),
        });
    };

    /**
     * Recursive because `imageFill` appears at four different depths on flat props alone (root,
     * scrollbar track, scrollbar thumb, and list item chrome). Enumerating the known paths meant a
     * new nested chrome prop silently stopped being scanned; the walk cannot drift that way.
     *
     * Arrays are descended too. No widget stores an asset-bearing bag in one today, so this buys
     * nothing right now - but "the walk cannot drift" is only true if it holds for a prop shape
     * nobody has written yet, and an array is the obvious next one.
     */
    const walkValue = (value: unknown, childPath: string, depth: number) => {
        if (depth > 6) {
            return;
        }
        if (Array.isArray(value)) {
            value.forEach((item, index) => walkValue(item, `${childPath}[${index}]`, depth + 1));
            return;
        }
        const child = readRecord(value);
        if (child) {
            walk(child, childPath, depth + 1);
        }
    };

    const walk = (node: Record<string, unknown>, path: string, depth: number) => {
        if (depth > 6) {
            return;
        }
        for (const [key, value] of Object.entries(node)) {
            // `appearance` is handled separately — it is a structured variant model, not a prop bag,
            // and it carries a variant name worth surfacing.
            if (key === "appearance") {
                continue;
            }
            const childPath = path ? `${path}.${key}` : key;

            if (key === "imageFill") {
                const fill = readRecord(value);
                if (fill) {
                    push(childPath, childPath, fill.assetId, isDormantFill(node));
                }
                continue;
            }
            if (key === "fontAssetId") {
                push(childPath, childPath, value);
                continue;
            }
            /**
             * The literal names `surfaceAssetWarmup.ts` keys its preload walk on. Until
             * `nl.video` there was no widget storing a bare asset id under `assetId`, so this walk
             * only knew `imageFill` and `fontAssetId`, which meant a new widget naming its prop
             * `assetId` was preloaded by the shipped game and simultaneously invisible to "what uses
             * this asset", the one place an author looks before deleting it. The two walks now agree
             * on the same names.
             */
            if (key === "assetId" || key === "posterAssetId") {
                push(childPath, childPath, value);
                continue;
            }
            if (URL_VALUED_PROP_KEYS.has(key)) {
                // The picture a URL prop draws is as much a use of an asset as a picked id is; the
                // only difference is that the URL cannot say so by itself.
                pushUrlValue(childPath, childPath, value);
                continue;
            }
            walkValue(value, childPath, depth);
        }
    };
    walk(props, "", 0);

    const appearance = props.appearance;
    if (isAppearanceModel(appearance)) {
        for (const variant of appearance.variants as AppearanceVariant[]) {
            const variantDetail = ownerLabel ? `${ownerLabel} › ${variant.name}` : variant.name;
            const fillTypeGroup = variant.propertyGroups.find(group => group.key === "fillType");
            // A variant that pins fillType to a non-image value makes its own imageFill rows
            // dormant; with no fillType group the variant inherits the element's flat prop.
            const variantDormant = fillTypeGroup
                ? !fillTypeGroup.rows.some(row => (row as { value?: unknown }).value === "image")
                : isDormantFill(props);

            for (const group of variant.propertyGroups) {
                if (group.key !== "imageFill" && group.key !== "fontAssetId" && !URL_VALUED_PROP_KEYS.has(group.key)) {
                    continue;
                }
                group.rows.forEach((row, rowIndex) => {
                    const value = (row as { value?: unknown }).value;
                    const suffix = `appearance:${variant.id}:${group.key}:${rowIndex}`;
                    const field = `appearance.${group.key}`;
                    if (group.key === "fontAssetId") {
                        push(suffix, field, value, false, variantDetail);
                        return;
                    }
                    if (URL_VALUED_PROP_KEYS.has(group.key)) {
                        pushUrlValue(suffix, field, value, variantDormant, variantDetail);
                        return;
                    }
                    const fill = readRecord(value);
                    if (fill) {
                        push(suffix, field, fill.assetId, variantDormant, variantDetail);
                    }
                });
            }
        }
    }

    return references;
}

/**
 * The library asset ids one element names, in the order they are met, each once.
 *
 * The same sweep the index runs, asked of a single element: what a clipboard has to carry when a
 * selection is copied into another project is exactly what "where is this used?" would report for
 * those elements, dormant sites included. A second opinion written next to the copy would drift
 * from this one the first time a widget grew a prop.
 *
 * URL props are deliberately not followed. An `app://fs/{token}` value names a grant this session
 * minted, and a grant does not survive the trip: importing the file behind it would leave the
 * pasted URL naming a token the other window has never heard of, so there is nothing to be gained
 * by bringing it. Those sites are `hashUrlUnresolved` gaps here and are simply not collected.
 */
export function listUIElementAssetIds(element: UIElement): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const reference of extractElementAssetReferences(element, undefined, undefined, [])) {
        if (!seen.has(reference.assetId)) {
            seen.add(reference.assetId);
            ids.push(reference.assetId);
        }
    }
    return ids;
}

/**
 * Which page each element of the stage pool is on, walked down from every page's root and from a
 * stage page's slot roots - the elements a page draws. First claim wins, which also stops a ring.
 */
function indexElementSurfaces(document: UIDocument): Map<string, string> {
    const owner = new Map<string, string>();
    for (const surface of document.surfaces ?? []) {
        const roots = [
            surface.rootElementId,
            ...(surface.kind === "stageSurface" ? Object.values(surface.slots ?? {}).map(slot => slot.rootElementId) : []),
        ];
        const stack = roots.filter((id): id is string => typeof id === "string" && id.length > 0);
        while (stack.length > 0) {
            const id = stack.pop()!;
            if (owner.has(id)) {
                continue;
            }
            owner.set(id, surface.id);
            for (const child of document.elements[id]?.childrenIds ?? []) {
                stack.push(child);
            }
        }
    }
    return owner;
}

/**
 * The page an element no root reaches still names through its `parentId` chain, when it names one.
 * Bounded by the pool's size, so a ring of parents ends.
 */
function surfaceByParent(
    document: UIDocument,
    element: UIElement,
    owners: ReadonlyMap<string, string>,
): string | undefined {
    let current: UIElement | undefined = element;
    for (let step = 0, limit = Object.keys(document.elements).length; current?.parentId && step < limit; step += 1) {
        const owner = owners.get(current.parentId);
        if (owner) {
            return owner;
        }
        current = document.elements[current.parentId];
    }
    return undefined;
}

/**
 * UI slice: both element pools. `document.elements` is the stage; `document.components[].elements`
 * is a disjoint pool — a component's elements are not mirrored into the stage pool, so scanning
 * only the stage misses every asset used inside a reusable component.
 */
export function extractUIDocumentAssetReferences(
    document: UIDocument,
    options: { resolveAssetToken?: AssetUrlTokenResolver } = {},
): ReferenceExtraction {
    const references: AssetReference[] = [];
    const gaps: ReferenceIndexGap[] = [];

    /**
     * A Surface's background picture is held by the Surface, not by any element in it, so the two
     * element pools below cannot see it. Left out, the one page-sized image in a project would be
     * the one asset "where is this used?" swore nothing used.
     */
    for (const surface of document.surfaces ?? []) {
        const assetId = surface.settings?.backgroundImage?.assetId;
        if (!isLibraryAssetId(assetId)) {
            continue;
        }
        references.push({
            id: `ui:surface:${surface.id}:backgroundImage`,
            assetId: assetId.trim(),
            kind: "uiElement",
            label: surface.name,
            field: "backgroundImage",
            target: { kind: "uiSurface", surfaceId: surface.id },
        });
    }
    // A page's music is held by the page in the same way, and is the one audio asset the interface
    // document names outside its elements.
    for (const surface of document.surfaces ?? []) {
        const assetId = readUIPageMusic(surface)?.assetId;
        if (!isLibraryAssetId(assetId)) {
            continue;
        }
        references.push({
            id: `ui:surface:${surface.id}:music`,
            assetId: assetId.trim(),
            kind: "uiElement",
            label: surface.name,
            field: "music",
            target: { kind: "uiSurface", surfaceId: surface.id },
        });
    }

    const surfaceOfElement = indexElementSurfaces(document);
    for (const element of Object.values(document.elements)) {
        // An element no page reaches is drawn nowhere and no editor shows it, so it has no address;
        // its references are still references, and still listed.
        const surfaceId = surfaceOfElement.get(element.id) ?? surfaceByParent(document, element, surfaceOfElement);
        const target: SearchJumpTarget | undefined = surfaceId
            ? { kind: "uiSurface", surfaceId, elementId: element.id }
            : undefined;
        references.push(...extractElementAssetReferences(element, undefined, options.resolveAssetToken, gaps, target));
    }
    for (const component of document.components ?? []) {
        for (const element of Object.values(component.elements)) {
            references.push(...extractElementAssetReferences(
                element,
                component.name,
                options.resolveAssetToken,
                gaps,
                { kind: "uiComponent", componentId: component.id, elementId: element.id },
            ));
        }
    }

    return { references, gaps };
}

// ---------------------------------------------------------------------------
// Voice
// ---------------------------------------------------------------------------

/** Voice slice: one document per locale, each unit keyed by the story `textId` it voices. */
export function extractVoiceAssetReferences(document: VoiceDocument): AssetReference[] {
    const references: AssetReference[] = [];
    for (const [textId, unit] of Object.entries(document.units)) {
        if (!isLibraryAssetId(unit.assetId)) {
            continue;
        }
        references.push({
            id: `voice:${document.locale}:${textId}`,
            assetId: unit.assetId.trim(),
            kind: "voice",
            label: textId,
            detail: document.locale,
            field: "voice.assetId",
            // The line's row in that language's voice table, which is where a take is linked. The
            // document does not know which story the line is in; the table looks it up.
            target: { kind: "voiceLine", locale: document.locale, unitId: textId },
        });
    }
    return references;
}

// ---------------------------------------------------------------------------
// Character
// ---------------------------------------------------------------------------

/** One place a character names an asset. */
export interface ReferenceScannableCharacterAsset {
    /** Names the place within its character, and stays the same across renames. */
    slot: string;
    /** What the author calls the place. Shown as is, so never an id. */
    detail: string;
    assetId: string | null | undefined;
    /** The field holding the id, where it is not one of the appearance's own pictures. */
    field?: string;
}

/**
 * The field a character's model is reported under.
 *
 * Its own name because it is the one place in a character that may not name an asset set: the build
 * leaves a model alone when it resolves sets (`characterAssetSets`), so a set id there reaches the
 * game as an asset nobody has.
 */
export const CHARACTER_MODEL_FIELD = "appearance.model";

/** The slice of a character the extractor needs; matches `Character` structurally. */
export interface ReferenceScannableCharacter {
    id: string;
    name: string;
    /**
     * Every asset the appearance and the dialog avatars use, with a slot key that stays stable
     * across renames and a human-readable detail. Flattened by the caller because the appearance
     * kinds address their assets differently — a preset character by pose, a layered one by layer
     * and tag, one drawn by a runtime by its single model — and a reference does not care which.
     */
    appearanceAssets: readonly ReferenceScannableCharacterAsset[];
    /** The rows its behaviours play, by the event that plays them: a line's speaking pose, its sound. */
    behaviours?: CharacterBehaviours;
}

/**
 * Character slice: every asset the appearance and the dialog avatars use, and every asset its
 * behaviours' rows name.
 *
 * The profile thumbnail and the avatars Studio bakes are not among them. They are crops Studio
 * writes to files of its own, not assets in the library, so they have no library entry to find and
 * nothing an asset rename or delete could break.
 */
export function extractCharacterAssetReferences(
    characters: readonly ReferenceScannableCharacter[],
): AssetReference[] {
    const references: AssetReference[] = [];

    for (const character of characters) {
        // The character's own editor, which is where every one of these assets is chosen.
        const target: SearchJumpTarget = { kind: "character", characterId: character.id };
        for (const entry of character.appearanceAssets) {
            if (!isLibraryAssetId(entry.assetId)) {
                continue;
            }
            references.push({
                id: `char:${character.id}:${entry.slot}`,
                assetId: entry.assetId.trim(),
                kind: "character",
                label: character.name,
                detail: entry.detail,
                field: entry.field ?? "appearance",
                target,
            });
        }
        for (const [event, blocks] of Object.entries(character.behaviours ?? {})) {
            for (const block of blocks ?? []) {
                for (const site of listBlockAssetSites(block)) {
                    if (isLibraryAssetId(site.assetId)) {
                        references.push({
                            id: `char:${character.id}:behaviour:${event}:${block.id}:${site.field}`,
                            assetId: site.assetId.trim(),
                            kind: "character",
                            label: character.name,
                            field: site.field,
                            target,
                        });
                    }
                }
            }
        }
    }

    return references;
}

// ---------------------------------------------------------------------------
// Custom commands
// ---------------------------------------------------------------------------

/**
 * Custom command slice: the assets named by the rows of the project's own commands.
 *
 * A call in a scene names the command and its arguments, never the files its rows use, so the story
 * scan does not see them. An argument is no reference either: no parameter can stand for a file.
 */
export function extractCustomCommandAssetReferences(
    commands: readonly StoryCustomCommand[],
    detail: string,
): AssetReference[] {
    return commands.flatMap(command => command.rows.flatMap(({ block }) => listBlockAssetSites(block).flatMap((site): AssetReference[] =>
        isLibraryAssetId(site.assetId)
            ? [{
                id: `storyCommand:${command.id}:${block.id}:${site.field}`,
                assetId: site.assetId.trim(),
                kind: "story",
                label: command.name,
                detail,
                field: site.field,
            }]
            : [])));
}

// ---------------------------------------------------------------------------
// Plugin data
// ---------------------------------------------------------------------------

/**
 * One namespace of the data a plugin publishes into the game (`contributes.runtimeData`).
 *
 * The Gallery's catalogue is the one that ships today: every picture and track an EXTRA screen
 * shows is named there and nowhere else.
 */
export interface PublishedPluginStore {
    pluginId: string;
    /** The plugin's own name, which is what an author knows it by. */
    pluginName: string;
    namespace: string;
    data: unknown;
}

/**
 * Plugin slice: the library assets a plugin's published data names.
 *
 * Read **the way the build reads it** rather than structurally, because Studio does not know the
 * shape of a plugin's data and the build does not try to: a package carries every library id that
 * occurs in the bytes it ships, plugin data included (`collectReferencedAssetIds`). Answering "is
 * this used" by any other rule would let the two disagree about the same picture - the build
 * carrying an image the index calls unused, and a delete that drops a Gallery entry's art without a
 * word.
 *
 * Only ids the library actually has count. A catalogue names its own entries by id-shaped keys too,
 * and those are not assets; reporting them would give `assets/missing` a dangling reference for
 * every entry in the Gallery.
 */
export function extractPluginDataAssetReferences(
    stores: readonly PublishedPluginStore[],
    libraryAssetIds: ReadonlySet<string>,
): AssetReference[] {
    const references: AssetReference[] = [];
    for (const store of stores) {
        for (const assetId of collectReferencedIds(store.data, libraryAssetIds)) {
            references.push({
                id: `plugin:${store.pluginId}:${store.namespace}:${assetId}`,
                assetId,
                kind: "plugin",
                label: store.pluginName,
                field: store.namespace,
            });
        }
    }
    return references;
}
