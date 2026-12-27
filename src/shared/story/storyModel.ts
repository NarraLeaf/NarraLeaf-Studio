import {
    listSceneBlocksInDocumentOrder,
    listScenesInDocumentOrder,
    STORY_ANIMATION_SCHEMA_VERSION,
    STORY_DOCUMENT_SCHEMA_VERSION,
    STORY_LIBRARY_INDEX_SCHEMA_VERSION,
    StoryAnimationAsset,
    StoryAnimationAssetId,
    StoryAnimationConfig,
    StoryAnimationIndex,
    StoryAnimationIndexEntry,
    StoryAnimationKeyframe,
    StoryAnimationSequence,
    StoryAnimationSequenceOptions,
    StoryAnimationTimeline,
    StoryAnimationTrack,
    StoryAnimationTrackProperty,
    StoryAlignPositionValue,
    StoryBlock,
    StoryBlockId,
    StoryChapter,
    StoryDialogueSpeaker,
    StoryDocument,
    StoryId,
    StoryLibraryEntry,
    StoryLibraryIndex,
    StoryNodeActionPayload,
    StoryScene,
    StorySceneId,
    StoryTextId,
    StoryTextSegment,
    StoryTransformSequenceProps,
} from "@shared/types/story";
import { isForbiddenRecordKey, ownEntry } from "@shared/utils/recordKeys";
import { assertValidStoryEntityId, assertValidStoryId, isValidStoryEntityId, isValidStoryId } from "@shared/utils/storyId";
import { migrateStoryDocumentToLatest, STORY_DOCUMENT_MIN_SUPPORTED_VERSION, type StoryMigrationOptions } from "@shared/story/migrateStoryDocument";
import {
    assertSupportedStoryDocument,
    normalizeOptionalNonNegativeNumber,
    normalizeOptionalString,
    normalizeStoryDocument as normalizeDocument,
} from "@shared/story/normalizeStoryDocument";

export type StoryIdFactory = () => string;

export function createEmptyStoryLibraryIndex(now: string): StoryLibraryIndex {
    return {
        schemaVersion: STORY_LIBRARY_INDEX_SCHEMA_VERSION,
        stories: [],
        meta: {
            createdAt: now,
            updatedAt: now,
        },
    };
}

export function createEmptyStoryAnimationIndex(now: string): StoryAnimationIndex {
    return {
        schemaVersion: STORY_ANIMATION_SCHEMA_VERSION,
        animations: [],
        meta: {
            createdAt: now,
            updatedAt: now,
        },
    };
}

export function createStoryLibraryEntry(input: {
    id: StoryId;
    name: string;
    documentPath: string;
    now: string;
}): StoryLibraryEntry {
    assertValidStoryId(input.id);
    return {
        id: input.id,
        name: input.name,
        documentPath: input.documentPath,
        createdAt: input.now,
        updatedAt: input.now,
    };
}

export function createStoryAnimationIndexEntry(input: {
    id: StoryAnimationAssetId;
    name: string;
    targetKind: StoryAnimationIndexEntry["targetKind"];
    documentPath: string;
    now: string;
}): StoryAnimationIndexEntry {
    assertValidStoryEntityId(input.id, "Story animation id");
    return {
        id: input.id,
        name: input.name,
        targetKind: input.targetKind,
        documentPath: input.documentPath,
        createdAt: input.now,
        updatedAt: input.now,
    };
}

export function createStoryAnimationAsset(input: {
    id: StoryAnimationAssetId;
    name: string;
    targetKind: StoryAnimationAsset["targetKind"];
    timeline?: StoryAnimationTimeline;
    sequences?: StoryAnimationSequence[];
    /** Seeded by the preset library — a looping idle motion is its repeat count, not just its keyframes. */
    config?: StoryAnimationConfig;
    now: string;
}): StoryAnimationAsset {
    assertValidStoryEntityId(input.id, "Story animation id");
    const sequences = hasEmptyAnimationTimeline(input.timeline)
        ? [createEmptyAnimationSequence(input.id)]
        : input.sequences ?? [createDefaultAnimationSequence(input.id)];
    return {
        schemaVersion: STORY_ANIMATION_SCHEMA_VERSION,
        id: input.id,
        name: input.name,
        targetKind: input.targetKind,
        timeline: normalizeAnimationTimeline(input.timeline, sequences, input.id),
        sequences,
        config: input.config ?? {},
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
}

export function createEmptyStoryDocument(input: {
    id: StoryId;
    name: string;
    now: string;
    generateId: StoryIdFactory;
    /**
     * What the first chapter and scene are called. The editor passes them in the author's language;
     * code with no locale (the Team server, tests) gets the English defaults.
     */
    firstChapterName?: string;
    firstSceneName?: string;
}): StoryDocument {
    assertValidStoryId(input.id);
    const chapterId = input.generateId();
    const sceneId = input.generateId();
    assertValidStoryEntityId(chapterId, "Story chapter id");
    assertValidStoryEntityId(sceneId, "Story scene id");
    const chapter: StoryChapter = {
        id: chapterId,
        name: input.firstChapterName || "Chapter 1",
        sceneIds: [sceneId],
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
    const scene: StoryScene = {
        id: sceneId,
        name: input.firstSceneName || "Scene 1",
        runtimeName: "scene_1",
        description: "",
        rootBlockIds: [],
        blocks: {},
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
    return {
        schemaVersion: STORY_DOCUMENT_SCHEMA_VERSION,
        id: input.id,
        name: input.name,
        entrySceneId: sceneId,
        chapters: [chapter],
        scenes: {
            [sceneId]: scene,
        },
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
}

export function storyDocumentRelativePath(storyId: StoryId): string {
    assertValidStoryId(storyId);
    return `editor/story/stories/${storyId}/storydoc.json`;
}

export function storyAnimationDocumentRelativePath(animationId: StoryAnimationAssetId): string {
    assertValidStoryEntityId(animationId, "Story animation id");
    return `editor/story/animations/${animationId}.json`;
}

/**
 * Older is read and stamped, newer is refused.
 *
 * Every version below the current one so far differs only by fields it does not have, so there is
 * nothing to convert - `normalizeStoryLibraryIndex` writes the current version out and that is the
 * whole migration. A version this Studio has never heard of is the other direction and stays a
 * refusal: the entries could say things about how the project ships that this build would ignore.
 */
export function assertSupportedStoryLibraryIndex(index: StoryLibraryIndex): void {
    if (index.schemaVersion > STORY_LIBRARY_INDEX_SCHEMA_VERSION) {
        throw new Error("Story library index schema is newer than this Studio version");
    }
}

export function assertSupportedStoryAnimationIndex(index: StoryAnimationIndex): void {
    if (index.schemaVersion > STORY_ANIMATION_SCHEMA_VERSION) {
        throw new Error("Story animation index schema is newer than this Studio version");
    }
    if (index.schemaVersion !== STORY_ANIMATION_SCHEMA_VERSION) {
        throw new Error("Story animation index migration is not implemented");
    }
}

export function assertSupportedStoryAnimationAsset(asset: StoryAnimationAsset): void {
    if (asset.schemaVersion > STORY_ANIMATION_SCHEMA_VERSION) {
        throw new Error("Story animation asset schema is newer than this Studio version");
    }
    if (asset.schemaVersion !== STORY_ANIMATION_SCHEMA_VERSION) {
        throw new Error("Story animation asset migration is not implemented");
    }
}

export function normalizeStoryLibraryIndex(index: StoryLibraryIndex, now: string): StoryLibraryIndex {
    assertSupportedStoryLibraryIndex(index);
    const seen = new Set<string>();
    const sourceStories = Array.isArray(index.stories) ? index.stories : [];
    const stories = sourceStories.flatMap(entry => {
        if (!entry || typeof entry !== "object") {
            return [];
        }
        if (!isValidStoryId(entry.id) || seen.has(entry.id)) {
            return [];
        }
        seen.add(entry.id);
        return [{
            ...entry,
            documentPath: storyDocumentRelativePath(entry.id),
        }];
    });
    const defaultStoryId =
        index.defaultStoryId && stories.some(entry => entry.id === index.defaultStoryId)
            ? index.defaultStoryId
            : undefined;
    return {
        ...index,
        // Stamped rather than carried through: an index read at an older version has been brought
        // up to this one by being read, and writing the old number back would migrate it again on
        // every load.
        schemaVersion: STORY_LIBRARY_INDEX_SCHEMA_VERSION,
        stories,
        defaultStoryId,
        meta: {
            ...index.meta,
            updatedAt: index.meta?.updatedAt ?? now,
        },
    };
}

export function normalizeStoryAnimationIndex(index: StoryAnimationIndex, now: string): StoryAnimationIndex {
    assertSupportedStoryAnimationIndex(index);
    const seen = new Set<string>();
    const sourceAnimations = Array.isArray(index.animations) ? index.animations : [];
    const animations = sourceAnimations.flatMap(entry => {
        if (!entry || typeof entry !== "object") {
            return [];
        }
        if (!isValidStoryEntityId(entry.id) || seen.has(entry.id)) {
            return [];
        }
        seen.add(entry.id);
        return [{
            ...entry,
            name: normalizeOptionalString(entry.name) ?? "Untitled Motion",
            targetKind: normalizeAnimationTargetKind(entry.targetKind),
            documentPath: storyAnimationDocumentRelativePath(entry.id),
            createdAt: entry.createdAt ?? now,
            updatedAt: entry.updatedAt ?? now,
        }];
    });
    return {
        ...index,
        animations,
        meta: {
            ...index.meta,
            updatedAt: index.meta?.updatedAt ?? now,
        },
    };
}

// ---------------------------------------------------------------------------
// Schema migration
// ---------------------------------------------------------------------------

export {
    assertSupportedStoryDocument,
    migrateStoryDocumentToLatest,
    STORY_DOCUMENT_MIN_SUPPORTED_VERSION,
};

type InvalidBlockPlacement = { sceneId: StorySceneId; parentId: StoryBlockId | null; blockId: StoryBlockId };

function warnInvalidPlacement(issue: InvalidBlockPlacement): void {
    console.warn("Invalid story block placement", issue);
}

/** Preserve authored rows and their order. The compiler also checks the live tree after edits. */
export function normalizeStoryDocument(
    document: StoryDocument,
    now?: string,
    options?: StoryMigrationOptions & { onInvalidPlacement?: (issue: InvalidBlockPlacement) => void },
): StoryDocument {
    const normalized = normalizeDocument(document, now, options);
    const report = options?.onInvalidPlacement ?? warnInvalidPlacement;
    for (const scene of Object.values(normalized.scenes)) {
        // Follow the same lists as the compiler, even when a row's parentId is stale.
        const check = (parent: StoryBlock | null, ids: StoryBlockId[]) => {
            for (const blockId of ids) {
                const child = ownEntry(scene.blocks, blockId);
                if (child && !canPlaceBlockUnder(parent, child)) {
                    report({ sceneId: scene.id, parentId: parent?.id ?? null, blockId });
                }
            }
        };
        check(null, scene.rootBlockIds);
        for (const parent of Object.values(scene.blocks)) {
            check(parent, parent.childrenIds);
        }
    }
    return normalized;
}

export function normalizeStoryAnimationAsset(asset: StoryAnimationAsset, now: string): StoryAnimationAsset {
    assertSupportedStoryAnimationAsset(asset);
    assertValidStoryEntityId(asset.id, "Story animation id");
    const sequences = normalizeAnimationSequences(asset.sequences);
    const normalizedSequences = hasEmptyAnimationTimeline(asset.timeline)
        ? [createEmptyAnimationSequence(asset.id)]
        : sequences.length > 0 ? sequences : [createDefaultAnimationSequence(asset.id)];
    const config = {
        repeat: normalizeOptionalPositiveNumber(asset.config?.repeat),
        repeatDelayMs: normalizeOptionalNonNegativeNumber(asset.config?.repeatDelayMs),
    };
    return {
        ...asset,
        name: normalizeOptionalString(asset.name) ?? "Untitled Motion",
        targetKind: normalizeAnimationTargetKind(asset.targetKind),
        timeline: normalizeAnimationTimeline(asset.timeline, normalizedSequences, asset.id),
        sequences: normalizedSequences,
        config: Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined)),
        previewAssetId: normalizeOptionalString(asset.previewAssetId),
        previewBackgroundAssetId: normalizeOptionalString(asset.previewBackgroundAssetId),
        meta: {
            ...asset.meta,
            updatedAt: asset.meta?.updatedAt ?? now,
        },
    };
}

export function createChapter(input: { id: string; name: string; now: string }): StoryChapter {
    assertValidStoryEntityId(input.id, "Story chapter id");
    return {
        id: input.id,
        name: input.name,
        sceneIds: [],
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
}

export function createScene(input: { id: string; name: string; runtimeName: string; now: string }): StoryScene {
    assertValidStoryEntityId(input.id, "Story scene id");
    return {
        id: input.id,
        name: input.name,
        runtimeName: input.runtimeName,
        description: "",
        rootBlockIds: [],
        blocks: {},
        meta: {
            createdAt: input.now,
            updatedAt: input.now,
        },
    };
}

function assertBlockPlacement(
    scene: StoryScene,
    block: StoryBlock,
    parentId: StoryBlockId | null,
    pending?: ReadonlyMap<StoryBlockId, StoryBlock>,
): void {
    const parent = parentId === null ? null : pending?.get(parentId) ?? ownEntry(scene.blocks, parentId);
    if (parentId !== null && !parent) {
        throw new Error("Target parent block not found");
    }
    if (!canPlaceBlockUnder(parent, block)) {
        throw new Error("Target parent cannot accept child blocks of this kind");
    }
}

type BlockInsertTarget = { parentId: StoryBlockId | null; beforeBlockId?: StoryBlockId | null };

function assertBlockInsertAllowed(
    scene: StoryScene,
    block: StoryBlock,
    target: BlockInsertTarget,
    pending?: ReadonlyMap<StoryBlockId, StoryBlock>,
): void {
    if (block.kind === "jump" && block.childrenIds.length > 0) {
        throw new Error("Jump blocks cannot have children");
    }
    assertBlockPlacement(scene, block, target.parentId, pending);
    if (isForbiddenRecordKey(block.id)) {
        // Refused the way a row that is already there is. Two of these ids always were, because a
        // plain object answers for them without holding them; see `recordKeys.ts`.
        throw new Error(`A block cannot be filed under this id: ${String(block.id)}`);
    }
    if (ownEntry(scene.blocks, block.id) || pending?.has(block.id)) {
        throw new Error(`Block already exists: ${block.id}`);
    }
}

export function insertBlockInScene(scene: StoryScene, block: StoryBlock, target: BlockInsertTarget): void {
    assertBlockInsertAllowed(scene, block, target);
    insertValidatedBlock(scene, block, target);
}

export function insertBlocksInScene(
    scene: StoryScene,
    inserts: readonly { block: StoryBlock; target: BlockInsertTarget }[],
): void {
    // A later row can name an earlier parent. Validate the whole batch before touching either input.
    const pending = new Map<StoryBlockId, StoryBlock>();
    for (const { block, target } of inserts) {
        assertBlockInsertAllowed(scene, block, target, pending);
        pending.set(block.id, block);
    }
    for (const { block, target } of inserts) {
        insertValidatedBlock(scene, block, target);
    }
}

function insertValidatedBlock(scene: StoryScene, block: StoryBlock, target: BlockInsertTarget): void {
    block.parentId = target.parentId;
    block.childrenIds = [];
    scene.blocks[block.id] = block;
    const siblings = target.parentId
        ? ownEntry(scene.blocks, target.parentId)!.childrenIds
        : scene.rootBlockIds;
    insertId(siblings, block.id, target.beforeBlockId ?? null);
}

export function updateBlockPayload(scene: StoryScene, blockId: StoryBlockId, nextPayload: StoryBlock["payload"]): void {
    const block = ownEntry(scene.blocks, blockId);
    if (!block) {
        throw new Error(`Block not found: ${blockId}`);
    }
    block.payload = preserveTextIds(block.payload, nextPayload) as StoryBlock["payload"];
}

export function deleteBlockFromScene(scene: StoryScene, blockId: StoryBlockId): void {
    const block = ownEntry(scene.blocks, blockId);
    if (!block) {
        return;
    }
    const ids = collectBlockSubtree(scene, blockId);
    const siblings = block.parentId ? ownEntry(scene.blocks, block.parentId)?.childrenIds : scene.rootBlockIds;
    if (siblings) {
        removeId(siblings, blockId);
    }
    for (const id of ids) {
        delete scene.blocks[id];
    }
}

function assertBlockMoveAllowed(
    scene: StoryScene,
    blockId: StoryBlockId,
    target: { parentId: StoryBlockId | null; beforeBlockId?: StoryBlockId | null },
): void {
    const block = ownEntry(scene.blocks, blockId);
    if (!block) {
        throw new Error(`Block not found: ${blockId}`);
    }
    assertBlockPlacement(scene, block, target.parentId);
    if (target.parentId && collectBlockSubtree(scene, blockId).has(target.parentId)) {
        throw new Error("Cannot move a block into its own subtree");
    }
}

export function moveBlockInScene(
    scene: StoryScene,
    blockId: StoryBlockId,
    target: { parentId: StoryBlockId | null; beforeBlockId?: StoryBlockId | null },
): void {
    assertBlockMoveAllowed(scene, blockId, target);
    moveValidatedBlock(scene, blockId, target);
}

/** The move itself, for a caller that has just asked {@link assertBlockMoveAllowed} of this very tree. */
function moveValidatedBlock(
    scene: StoryScene,
    blockId: StoryBlockId,
    target: { parentId: StoryBlockId | null; beforeBlockId?: StoryBlockId | null },
): void {
    const block = ownEntry(scene.blocks, blockId)!;
    const oldSiblings = block.parentId ? ownEntry(scene.blocks, block.parentId)?.childrenIds : scene.rootBlockIds;
    if (oldSiblings) {
        removeId(oldSiblings, blockId);
    }
    block.parentId = target.parentId;
    const nextSiblings = target.parentId ? ownEntry(scene.blocks, target.parentId)!.childrenIds : scene.rootBlockIds;
    insertId(nextSiblings, blockId, target.beforeBlockId ?? null);
}

/**
 * Move groups of blocks, each group to one target, in the order given — how a multi-row selection
 * travels. A drag is one group (everything lands in one place); a keyboard nudge is one group per run
 * of adjacent rows, since each run steps over its own neighbour and stays where it is in the scene.
 *
 * Within a group every block is inserted before the same anchor, so `[a, b, c]` land as `a b c` in
 * front of it (and appended in that order when the anchor is `null`). The caller owes us anchors that
 * are not themselves moving: {@link insertId} silently appends when it cannot find its anchor, which
 * would scatter a group to the end of the parent instead of failing.
 *
 * Validated whole before anything moves. A half-applied move would leave the document mutated with the
 * change event never emitted — the editor would be showing a scene that no longer exists.
 *
 * A block named more than once in a group is moved once, where it was named last: every naming
 * lands it in front of the same anchor, so only the last one decides where it ends up, and the
 * earlier ones were work for nothing. That work is why they are dropped. The lists arrive from other
 * machines, and one that named a single wide group twelve thousand times held every machine
 * applying it for as long as twelve thousand walks of that group take.
 */
export function moveBlocksInScene(
    scene: StoryScene,
    moves: { blockIds: StoryBlockId[]; target: { parentId: StoryBlockId | null; beforeBlockId?: StoryBlockId | null } }[],
): void {
    // A previous group can turn a later target into a descendant of the block being moved - or
    // detach one, which makes a move that is invalid against the starting tree valid. Replay those
    // moves in order, copying only blocks whose parent or children can change, and check each one
    // against the tree it will actually see rather than the one the batch started from.
    const groups = moves.map(move => ({ blockIds: lastNamedOnce(move.blockIds), target: move.target }));
    const preview = groups.length > 1
        ? { ...scene, rootBlockIds: [...scene.rootBlockIds], blocks: { ...scene.blocks } }
        : null;
    for (const move of groups) {
        for (const blockId of move.blockIds) {
            assertBlockMoveAllowed(preview ?? scene, blockId, move.target);
            if (preview) {
                for (const id of [blockId, ownEntry(preview.blocks, blockId)!.parentId, move.target.parentId]) {
                    // Only a row the scene itself holds: its own key in the copy, so writing it
                    // there replaces that row and nothing else.
                    const block = id ? ownEntry(scene.blocks, id) : undefined;
                    if (id && block && ownEntry(preview.blocks, id) === block) {
                        preview.blocks[id] = { ...block, childrenIds: [...block.childrenIds] };
                    }
                }
                // Asked of this tree a few lines up, and copying a block changes no answer.
                moveValidatedBlock(preview, blockId, move.target);
            }
        }
    }
    for (const move of groups) {
        for (const blockId of move.blockIds) {
            moveBlockInScene(scene, blockId, move.target);
        }
    }
}

/** `ids` with every id once, each where it was named last. */
function lastNamedOnce(ids: readonly StoryBlockId[]): StoryBlockId[] {
    const seen = new Set<StoryBlockId>();
    const kept: StoryBlockId[] = [];
    for (let index = ids.length - 1; index >= 0; index -= 1) {
        const id = ids[index];
        if (!seen.has(id)) {
            seen.add(id);
            kept.push(id);
        }
    }
    return kept.reverse();
}

export function createTextId(generateId: StoryIdFactory): StoryTextId {
    const textId = generateId();
    assertValidStoryEntityId(textId, "Story text id");
    return textId;
}

/**
 * Whether a row is a container: something other rows can be placed inside.
 *
 * The one answer every reader of the tree asks - the editor draws these rows with a body and offers
 * to add a line inside them, the insert and move mutators refuse any other parent, the story CLI and
 * the script import decide by it whether an indented line nests, and the compiler compiles the
 * children of exactly these rows. Two copies of this list once disagreed about `/nvl`: the editor
 * drew an NVL row as a container and the compiler compiled its children, while this check refused
 * every row put inside it, so an NVL passage could not be written at all.
 *
 * `label`, `goto`, `break`, `cut`, `ending` and `quit` are the control rows that are NOT containers:
 * a label is a point, a goto is a move, a break is an exit, a cut is where one edition stops, an
 * ending is where the story does and a quit is where the run does - none has a body. Every other
 * control row groups rows, an `/nvl` row holds the lines shown on its page, and a menu holds its
 * options, each of which holds the rows that run when it is picked.
 */
export function canAcceptChildren(block: StoryBlock | undefined): boolean {
    if (!block) {
        return false;
    }
    if (block.kind === "control") {
        const { control } = block.payload;
        return control !== "label" && control !== "goto" && control !== "break"
            && control !== "cut" && control !== "ending" && control !== "quit";
    }
    if (block.kind === "action") {
        return block.payload.action === "nvl";
    }
    if (block.kind === "nodeAction") {
        return block.payload.action === "choice" || block.payload.action === "choiceOption";
    }
    return false;
}

/**
 * Whether `child` may sit directly under `parent` (`null` = the scene's top level).
 *
 * `canAcceptChildren` answers "is this a container at all"; this answers "would the compiler accept
 * this tree". Two containers are typed: a condition holds only its branches and a choice holds only
 * its options, and those two kinds live nowhere else. The editor, model and compiler share this rule.
 */
export function canPlaceBlockUnder(parent: StoryBlock | null | undefined, child: StoryBlock): boolean {
    const isBranch = child.kind === "control" && child.payload.control === "conditionBranch";
    const isOption = child.kind === "nodeAction" && child.payload.action === "choiceOption";
    if (!parent) {
        return !isBranch && !isOption;
    }
    if (!canAcceptChildren(parent)) {
        return false;
    }
    if (parent.kind === "control" && parent.payload.control === "condition") {
        return isBranch;
    }
    if (parent.kind === "nodeAction" && parent.payload.action === "choice") {
        return isOption;
    }
    return !isBranch && !isOption;
}

function normalizeOptionalPositiveNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Unknown kinds fall back to `image`, which is also what a Studio older than the camera-motion
 * change does when it reads a `camera` asset — so this list is the one place a new motion target
 * kind has to be registered, and forgetting it silently reassigns the asset rather than failing.
 */
function normalizeAnimationTargetKind(value: unknown): StoryAnimationIndexEntry["targetKind"] {
    return value === "image" || value === "text" || value === "layer" || value === "character" || value === "camera"
        ? value
        : "image";
}

const DEFAULT_ANIMATION_DURATION_MS = 300;
const MAX_ANIMATION_DURATION_MS = 300_000;
const ANIMATION_TRACK_PROPERTIES: StoryAnimationTrackProperty[] = [
    "position",
    "opacity",
    "zoom",
    "scaleX",
    "scaleY",
    "rotation",
    "fontColor",
    "maskImage",
    "maskSize",
    "maskPosition",
    "maskRepeat",
    "maskMode",
    "clipPath",
    "filter",
    "backdropFilter",
    "mixBlendMode",
];
const NUMERIC_TRACK_PROPERTIES = new Set<StoryAnimationTrackProperty>(["opacity", "zoom", "scaleX", "scaleY", "rotation"]);
const STRING_TRACK_PROPERTIES = new Set<StoryAnimationTrackProperty>([
    "fontColor",
    "maskImage",
    "maskSize",
    "maskPosition",
    "maskRepeat",
    "maskMode",
    "clipPath",
    "filter",
    "backdropFilter",
    "mixBlendMode",
]);

function hasEmptyAnimationTimeline(timeline: StoryAnimationTimeline | undefined): boolean {
    return Boolean(timeline && Array.isArray(timeline.tracks) && timeline.tracks.length === 0);
}

function normalizeAnimationTimeline(
    timeline: StoryAnimationTimeline | undefined,
    fallbackSequences: StoryAnimationSequence[],
    animationId: string,
): StoryAnimationTimeline {
    const migrated = migrateAnimationSequencesToTimeline(fallbackSequences, animationId);
    if (!timeline || typeof timeline !== "object" || !Array.isArray(timeline.tracks)) {
        return migrated;
    }
    const tracks = timeline.tracks
        .map((track, index) => normalizeAnimationTrack(track, index))
        .filter((track): track is StoryAnimationTrack => Boolean(track));
    const durationMs = Math.min(MAX_ANIMATION_DURATION_MS, Math.max(
        DEFAULT_ANIMATION_DURATION_MS,
        normalizeOptionalNonNegativeNumber(timeline.durationMs) ?? 0,
        ...tracks.flatMap(track => track.keyframes.map(keyframe => keyframe.timeMs)),
    ));
    return {
        durationMs,
        tracks: hasEmptyAnimationTimeline(timeline) ? [] : tracks.length > 0 ? tracks : migrated.tracks,
    };
}

function normalizeAnimationTrack(track: StoryAnimationTrack | undefined, index: number): StoryAnimationTrack | null {
    if (!track || typeof track !== "object" || !isAnimationTrackProperty(track.property)) {
        return null;
    }
    const keyframesByTime = new Map<number, StoryAnimationKeyframe>();
    const sourceKeyframes = Array.isArray(track.keyframes) ? track.keyframes : [];
    for (let i = 0; i < sourceKeyframes.length; i += 1) {
        const keyframe = normalizeAnimationKeyframe(track.property, sourceKeyframes[i], i);
        if (keyframe) {
            keyframesByTime.set(keyframe.timeMs, keyframe);
        }
    }
    const keyframes = [...keyframesByTime.values()].sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id));
    if (keyframes.length === 0) {
        return null;
    }
    return {
        id: normalizeOptionalString(track.id) ?? `track-${track.property}-${index + 1}`,
        property: track.property,
        keyframes,
    };
}

function normalizeAnimationKeyframe(
    property: StoryAnimationTrackProperty,
    keyframe: StoryAnimationKeyframe | undefined,
    index: number,
): StoryAnimationKeyframe | null {
    if (!keyframe || typeof keyframe !== "object") {
        return null;
    }
    const value = normalizeAnimationKeyframeValue(property, keyframe.value);
    if (value === undefined) {
        return null;
    }
    const timeMs = clampAnimationTimeMs(normalizeOptionalNonNegativeNumber(keyframe.timeMs) ?? 0);
    return {
        id: normalizeOptionalString(keyframe.id) ?? `kf-${property}-${timeMs}-${index + 1}`,
        timeMs,
        value,
        easing: normalizeOptionalString(keyframe.easing),
    };
}

function clampAnimationTimeMs(timeMs: number): number {
    return Math.max(0, Math.min(MAX_ANIMATION_DURATION_MS, Math.round(timeMs)));
}

function normalizeAnimationKeyframeValue(property: StoryAnimationTrackProperty, value: unknown): StoryAnimationKeyframe["value"] | undefined {
    if (property === "position") {
        const props = normalizeTransformSequenceProps({ position: value as StoryTransformSequenceProps["position"] });
        return props.position;
    }
    if (NUMERIC_TRACK_PROPERTIES.has(property)) {
        return normalizeOptionalNumber(value);
    }
    if (STRING_TRACK_PROPERTIES.has(property)) {
        return normalizeOptionalString(typeof value === "string" ? value : undefined);
    }
    return undefined;
}

function isAnimationTrackProperty(value: unknown): value is StoryAnimationTrackProperty {
    return typeof value === "string" && ANIMATION_TRACK_PROPERTIES.includes(value as StoryAnimationTrackProperty);
}

function migrateAnimationSequencesToTimeline(sequences: StoryAnimationSequence[], animationId: string): StoryAnimationTimeline {
    const tracksByProperty = new Map<StoryAnimationTrackProperty, StoryAnimationKeyframe[]>();
    const spans = buildAnimationSequenceSpans(sequences);
    spans.forEach(({ sequence, endMs }, sequenceIndex) => {
        const props = normalizeTransformSequenceProps(sequence.props);
        for (const [property, value] of Object.entries(props) as [StoryAnimationTrackProperty, unknown][]) {
            if (!isAnimationTrackProperty(property)) {
                continue;
            }
            const normalizedValue = normalizeAnimationKeyframeValue(property, value);
            if (normalizedValue === undefined) {
                continue;
            }
            const keyframes = tracksByProperty.get(property) ?? [];
            const timeMs = clampAnimationTimeMs(endMs);
            keyframes.push({
                id: `kf-${property}-${timeMs}-${sequenceIndex + 1}`,
                timeMs,
                value: normalizedValue,
                easing: normalizeOptionalString(sequence.options?.easing),
            });
            tracksByProperty.set(property, keyframes);
        }
    });
    const tracks = [...tracksByProperty.entries()].map(([property, keyframes], index) => ({
        id: `track-${property}-${index + 1}`,
        property,
        keyframes: keyframes.sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id)),
    }));
    const durationMs = Math.min(MAX_ANIMATION_DURATION_MS, Math.max(DEFAULT_ANIMATION_DURATION_MS, ...spans.map(span => span.endMs)));
    return {
        durationMs: Math.round(durationMs),
        tracks: tracks.length > 0 || isEmptyAnimationSequence(sequences)
            ? tracks
            : createDefaultAnimationTimeline(animationId).tracks,
    };
}

/** A zero-duration sequence without properties is an empty motion. */
function isEmptyAnimationSequence(sequences: StoryAnimationSequence[]): boolean {
    if (sequences.length !== 1) return false;
    const sequence = sequences[0];
    return Object.keys(normalizeTransformSequenceProps(sequence.props)).length === 0
        && sequence.options?.durationMs === 0
        && (sequence.options.delayMs ?? 0) === 0
        && (sequence.options.at ?? 0) === 0;
}

function buildAnimationSequenceSpans(sequences: StoryAnimationSequence[]): {
    sequence: StoryAnimationSequence;
    startMs: number;
    durationMs: number;
    endMs: number;
}[] {
    let cursorMs = 0;
    return sequences.map(sequence => {
        const durationMs = sequence.options?.durationMs ?? DEFAULT_ANIMATION_DURATION_MS;
        const delayMs = sequence.options?.delayMs ?? 0;
        const at = sequence.options?.at;
        let startMs = cursorMs;
        if (typeof at === "number") {
            startMs = at;
        } else if (typeof at === "string") {
            startMs = cursorMs + Number(at);
        }
        startMs = Math.max(0, startMs + delayMs);
        const endMs = Math.max(startMs, startMs + durationMs);
        cursorMs = Math.max(cursorMs, endMs);
        return {
            sequence,
            startMs,
            durationMs,
            endMs,
        };
    });
}

function normalizeAnimationSequences(sequences: StoryAnimationSequence[] | undefined): StoryAnimationSequence[] {
    if (!Array.isArray(sequences)) {
        return [];
    }
    return sequences
        .map((sequence, index) => normalizeAnimationSequence(sequence, index))
        .filter((sequence): sequence is StoryAnimationSequence => Boolean(sequence));
}

function normalizeAnimationSequence(sequence: StoryAnimationSequence | undefined, index: number): StoryAnimationSequence | null {
    if (!sequence || typeof sequence !== "object") {
        return null;
    }
    const props = normalizeTransformSequenceProps(sequence.props);
    return {
        id: normalizeOptionalString(sequence.id) ?? `step-${index + 1}`,
        props,
        options: {
            durationMs: normalizeOptionalNonNegativeNumber(sequence.options?.durationMs),
            easing: normalizeOptionalString(sequence.options?.easing),
            delayMs: normalizeOptionalNonNegativeNumber(sequence.options?.delayMs),
            at: normalizeSequenceAt(sequence.options?.at),
        },
    };
}

function normalizeTransformSequenceProps(props: StoryTransformSequenceProps | undefined): StoryTransformSequenceProps {
    if (!props || typeof props !== "object") {
        return {};
    }
    const next: StoryTransformSequenceProps = {};
    if (props.position && typeof props.position === "object") {
        // Only the axes actually written survive, as *absent* keys. An `xalign: undefined` key is
        // not the same thing as no key at all: it overwrites the default in any `{...defaults,
        // ...value}` merge downstream, and an unwritten axis is exactly the one that has to keep
        // whatever the target already had. The motion preview merged a normalized offset-only
        // keyframe that way and got `xalign: undefined`, which rendered as `calc(NaN% + 0px)` —
        // an invalid declaration the browser drops, parking the frame in the stage's corner.
        const position: StoryAlignPositionValue = {};
        assignPositionAxis(position, "xalign", props.position.xalign);
        assignPositionAxis(position, "yalign", props.position.yalign);
        assignPositionAxis(position, "xoffset", props.position.xoffset);
        assignPositionAxis(position, "yoffset", props.position.yoffset);
        if (Object.keys(position).length > 0) {
            next.position = position;
        }
    }
    assignOptionalNumber(next, "opacity", props.opacity);
    assignOptionalNumber(next, "zoom", props.zoom);
    assignOptionalNumber(next, "scaleX", props.scaleX);
    assignOptionalNumber(next, "scaleY", props.scaleY);
    assignOptionalNumber(next, "rotation", props.rotation);
    assignOptionalString(next, "fontColor", props.fontColor);
    assignOptionalString(next, "maskImage", props.maskImage);
    assignOptionalString(next, "maskSize", props.maskSize);
    assignOptionalString(next, "maskPosition", props.maskPosition);
    assignOptionalString(next, "maskRepeat", props.maskRepeat);
    assignOptionalString(next, "maskMode", props.maskMode);
    assignOptionalString(next, "clipPath", props.clipPath);
    assignOptionalString(next, "filter", props.filter);
    assignOptionalString(next, "backdropFilter", props.backdropFilter);
    assignOptionalString(next, "mixBlendMode", props.mixBlendMode);
    return next;
}

function assignPositionAxis(target: StoryAlignPositionValue, axis: keyof StoryAlignPositionValue, value: unknown): void {
    const normalized = normalizeOptionalNumber(value);
    if (normalized !== undefined) {
        target[axis] = normalized;
    }
}

function normalizeOptionalNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function assignOptionalNumber<K extends keyof StoryTransformSequenceProps>(
    target: StoryTransformSequenceProps,
    key: K,
    value: unknown,
): void {
    const normalized = normalizeOptionalNumber(value);
    if (normalized !== undefined) {
        (target as Record<string, unknown>)[key] = normalized;
    }
}

function assignOptionalString<K extends keyof StoryTransformSequenceProps>(
    target: StoryTransformSequenceProps,
    key: K,
    value: unknown,
): void {
    const normalized = normalizeOptionalString(typeof value === "string" ? value : undefined);
    if (normalized !== undefined) {
        (target as Record<string, unknown>)[key] = normalized;
    }
}

function normalizeSequenceAt(value: unknown): StoryAnimationSequenceOptions["at"] | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && /^[+-]\d+(\.\d+)?$/.test(value)) {
        return value as `+${number}` | `-${number}`;
    }
    return undefined;
}

/**
 * The runtime and motion exchange also read sequences. A zero-duration empty sequence carries an
 * empty timeline through those paths without restoring an older sequence's values.
 */
function createEmptyAnimationSequence(id: string): StoryAnimationSequence {
    return { id: `${id}-empty`, props: {}, options: { durationMs: 0 } };
}

function createDefaultAnimationSequence(id: string): StoryAnimationSequence {
    return {
        id: `${id}-step-1`,
        props: {
            opacity: 1,
        },
        options: {
            durationMs: 300,
            easing: "easeOut",
        },
    };
}

function createDefaultAnimationTimeline(id: string): StoryAnimationTimeline {
    return {
        durationMs: DEFAULT_ANIMATION_DURATION_MS,
        tracks: [
            {
                id: `${id}-track-opacity`,
                property: "opacity",
                keyframes: [
                    {
                        id: `${id}-opacity-${DEFAULT_ANIMATION_DURATION_MS}`,
                        timeMs: DEFAULT_ANIMATION_DURATION_MS,
                        value: 1,
                        easing: "easeOut",
                    },
                ],
            },
        ],
    };
}

function insertId(ids: string[], id: string, beforeId: string | null): void {
    removeId(ids, id);
    if (!beforeId) {
        ids.push(id);
        return;
    }
    const index = ids.indexOf(beforeId);
    if (index === -1) {
        ids.push(id);
        return;
    }
    ids.splice(index, 0, id);
}

function removeId(ids: string[], id: string): void {
    const index = ids.indexOf(id);
    if (index !== -1) {
        ids.splice(index, 1);
    }
}

/**
 * A block and everything under it, in the order a walk down the tree meets them.
 *
 * A set, because the walk asks "have I been here" once per block: asked of a list, a group of ten
 * thousand rows cost fifty million comparisons to walk once, and every machine following a team
 * project walks whatever another member's operation names.
 */
function collectBlockSubtree(scene: StoryScene, blockId: StoryBlockId): Set<StoryBlockId> {
    const ids = new Set<StoryBlockId>();
    const visit = (id: StoryBlockId) => {
        if (ids.has(id)) {
            return;
        }
        ids.add(id);
        ownEntry(scene.blocks, id)?.childrenIds.forEach(visit);
    };
    visit(blockId);
    return ids;
}

function preserveTextIds(previous: StoryBlock["payload"], next: StoryBlock["payload"]): StoryBlock["payload"] {
    if (isNodeTextPayload(previous) && isNodeTextPayload(next) && previous.action === next.action) {
        if ("text" in previous && "text" in next && isStoryTextSegment(previous.text) && isStoryTextSegment(next.text)) {
            return {
                ...next,
                text: {
                    ...next.text,
                    textId: previous.text.textId,
                },
            } as StoryBlock["payload"];
        }
        if ("prompt" in previous && "prompt" in next && isStoryTextSegment(previous.prompt) && isStoryTextSegment(next.prompt)) {
            return {
                ...next,
                prompt: {
                    ...next.prompt,
                    textId: previous.prompt.textId,
                },
            } as StoryBlock["payload"];
        }
    }
    if ("text" in previous && "text" in next && isStoryTextSegment(previous.text) && isStoryTextSegment(next.text)) {
        return {
            ...next,
            text: {
                ...next.text,
                textId: previous.text.textId,
            },
        } as StoryBlock["payload"];
    }
    return next;
}

function isNodeTextPayload(payload: StoryBlock["payload"]): payload is StoryNodeActionPayload {
    return "action" in payload;
}

function isStoryTextSegment(value: unknown): value is StoryTextSegment {
    return Boolean(value && typeof value === "object" && "textId" in value && "value" in value);
}

/** An unresolved command line, located well enough for the console to send the author to it. */
export type InvalidStoryBlockRef = {
    storyId: StoryId;
    storyName: string;
    sceneId: StorySceneId;
    sceneName: string;
    blockId: StoryBlockId;
    /** The line as the author typed it. */
    source: string;
};

/**
 * Find every unresolved command line in a story.
 *
 * Preview compiles around these (a half-typed command is a normal thing to have on screen while
 * writing), which is exactly why the build has to be the thing that refuses them - otherwise an
 * unfinished line ships, and the whole point of making it a distinct block kind is lost.
 */
/**
 * Whether a block is compiled out (schema v7): disabled itself, or nested inside a disabled ancestor.
 * A disabled container skips its whole subtree, so a child is effectively disabled when any ancestor
 * is. Ancestor-walk (bounded by a seen-set against a malformed cycle) rather than tree-descent, so it
 * suits callers that iterate the flat block map.
 */
export function isBlockDisabled(scene: StoryScene, block: StoryBlock): boolean {
    let current: StoryBlock | undefined = block;
    const seen = new Set<StoryBlockId>();
    while (current) {
        if (current.disabled) {
            return true;
        }
        if (!current.parentId || seen.has(current.id)) {
            break;
        }
        seen.add(current.id);
        current = ownEntry(scene.blocks, current.parentId);
    }
    return false;
}

export function collectInvalidBlocks(document: StoryDocument): InvalidStoryBlockRef[] {
    const found: InvalidStoryBlockRef[] = [];
    for (const scene of listScenesInDocumentOrder(document)) {
        for (const block of listSceneBlocksInDocumentOrder(scene)) {
            // A disabled invalid row (or one under a disabled container) is compiled out, so the build
            // does not gate on it — that is exactly what disabling a half-written line is for.
            if (block.kind === "invalid" && !isBlockDisabled(scene, block)) {
                found.push({
                    storyId: document.id,
                    storyName: document.name,
                    sceneId: scene.id,
                    sceneName: scene.name,
                    blockId: block.id,
                    source: block.payload.source,
                });
            }
        }
    }
    return found;
}

/** A speaker the author typed that no Studio character backs, and every line currently using it. */
export type TempSpeakerRef = {
    name: string;
    blockIds: StoryBlockId[];
};

/**
 * Every temp speaker alive in a story, in first-appearance order.
 *
 * "Alive" is derived, not stored: a temp speaker exists exactly as long as some line still uses it,
 * so deleting the last line that names one retires it. That is what lets the speaker picker offer
 * previously-used names back without keeping a registry that drifts from the document.
 *
 * `characterId` losing its character does NOT make a line a temp speaker - resolving that is the
 * caller's job, since only it knows which characters exist.
 */
export function collectTempSpeakers(document: StoryDocument): TempSpeakerRef[] {
    const byName = new Map<string, TempSpeakerRef>();
    // "First appearance" is a claim about the script, so both loops have to walk the declared order.
    // Read out of the records instead and the first line to name a speaker is whichever one the JSON
    // happened to hold first, which after a canonical write means whichever block has the lowest id.
    for (const scene of listScenesInDocumentOrder(document)) {
        for (const block of listSceneBlocksInDocumentOrder(scene)) {
            if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            const name = block.payload.speakerName?.trim();
            if (!name || block.payload.characterId?.trim()) {
                continue;
            }
            const existing = byName.get(name);
            if (existing) {
                existing.blockIds.push(block.id);
            } else {
                byName.set(name, { name, blockIds: [block.id] });
            }
        }
    }
    return [...byName.values()];
}

/**
 * Bind every line spoken by a temp speaker to a real character, in place.
 *
 * `speakerName` is dropped rather than kept as a fallback: once the line has a character, the name
 * is the character's to own, and a stale copy here would silently win back if the character were
 * ever deleted. Returns the number of lines rebound.
 */
export function promoteTempSpeaker(document: StoryDocument, name: string, characterId: string): number {
    const target = name.trim();
    if (!target || !characterId.trim()) {
        return 0;
    }
    let rebound = 0;
    for (const scene of Object.values(document.scenes)) {
        for (const block of Object.values(scene.blocks)) {
            if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            if (block.payload.speakerName?.trim() !== target || block.payload.characterId?.trim()) {
                continue;
            }
            const { speakerName: _dropped, ...rest } = block.payload;
            block.payload = { ...rest, characterId };
            rebound += 1;
        }
    }
    return rebound;
}

/**
 * {@link promoteTempSpeaker} as edits rather than a mutation: every line in the document spoken by
 * the temp speaker `name`, pointed at `characterId`.
 *
 * Writing them through `StoryService.updateBlocks` is what gives the rebinding a document revision, a
 * save and an undo step. Rewritten in place, it had none of the three, and undoing 「创建角色」 took
 * back only the one row it was made from.
 */
export function promoteTempSpeakerEdits(document: StoryDocument, name: string, characterId: string): StorySpeakerEdit[] {
    const target = name.trim();
    if (!target || !characterId.trim()) {
        return [];
    }
    const rows: StoryDialogueRowRef[] = [];
    for (const scene of Object.values(document.scenes)) {
        for (const block of Object.values(scene.blocks)) {
            if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            if (block.payload.speakerName?.trim() !== target || block.payload.characterId?.trim()) {
                continue;
            }
            rows.push({ sceneId: scene.id, blockId: block.id });
        }
    }
    return bindRowsToCharacter(document, rows, characterId);
}

/** A dialogue row and the scene it sits in - enough to write it back through the story service. */
export type StoryDialogueRowRef = {
    sceneId: StorySceneId;
    blockId: StoryBlockId;
    /**
     * Who the row currently speaks as, when that speaker resolves to nothing.
     *
     * Present on the rows {@link collectUnresolvedSpeakerRows} returns, so a caller can tell one
     * broken speaker from another without re-reading the payload. Two rows repair together only if
     * these match: a bare name and an unresolvable id are different speakers even when the name on
     * screen is the same, and rebinding them as one would merge two people into one.
     */
    speaker?: StoryUnresolvedSpeaker;
};

/** An unresolved speaker's identity: the bare name it carries, or the id that answers to nothing. */
export type StoryUnresolvedSpeaker =
    | { kind: "name"; value: string }
    | { kind: "characterId"; value: string };

/** Whether two unresolved speakers are the same one. */
export function isSameUnresolvedSpeaker(a: StoryUnresolvedSpeaker, b: StoryUnresolvedSpeaker): boolean {
    return a.kind === b.kind && a.value === b.value;
}

/**
 * The subset of `rows` that speaks as one unresolved speaker, or nothing when that cannot be settled.
 *
 * Repairing binds rows to a character, so the rows it acts on must all be the same person. A
 * selection is free to hold lines by several speakers none of whom resolve - a chapter carried in
 * from another project usually does - and binding those together would make two people one.
 *
 * `anchorBlockId` is the row the gesture was aimed at. When that row is itself unresolved its
 * speaker decides, which is what lets the gesture mean "this speaker" rather than "this selection".
 * When it is not, the rows must agree among themselves; a selection spanning two unresolved
 * speakers yields nothing rather than a guess at which was meant.
 */
export function narrowToOneUnresolvedSpeaker(
    rows: readonly StoryDialogueRowRef[],
    anchorBlockId?: StoryBlockId | null,
): StoryDialogueRowRef[] {
    const speakerOf = (row: StoryDialogueRowRef) => row.speaker;
    const first = rows[0] && speakerOf(rows[0]);
    if (!first) {
        return [];
    }
    const anchor = rows.find(row => row.blockId === anchorBlockId)?.speaker
        ?? (rows.every(row => row.speaker && isSameUnresolvedSpeaker(row.speaker, first)) ? first : undefined);
    if (!anchor) {
        return [];
    }
    return rows.filter(row => row.speaker && isSameUnresolvedSpeaker(row.speaker, anchor));
}

/** One row's rewritten payload, shaped for `StoryService.updateBlocks`. */
export type StorySpeakerEdit = StoryDialogueRowRef & {
    payload: StoryBlock["payload"];
};

/**
 * Dialogue rows among `blockIds` whose speaker resolves to nothing.
 *
 * Two different states qualify, and treating only the first as "broken" is the mistake that makes
 * the repair unavailable exactly when it is needed:
 *
 *  - a bare {@link StoryNodeActionPayload} `speakerName` with no character behind it, which is what
 *    typing an unknown name leaves; and
 *  - a `characterId` no character in this project answers to, which is what rows carried in from
 *    another project have, since a character id is a UUID minted in the project that created it.
 *
 * A row carrying neither is not broken - it is a line nobody speaks - so it is left alone.
 *
 * `knownCharacterIds` is supplied rather than looked up because this module has no view of the cast;
 * only the caller knows which characters exist.
 */
export function collectUnresolvedSpeakerRows(
    document: StoryDocument,
    blockIds: Iterable<StoryBlockId>,
    knownCharacterIds: ReadonlySet<string>,
): StoryDialogueRowRef[] {
    const wanted = new Set(blockIds);
    const rows: StoryDialogueRowRef[] = [];
    if (wanted.size === 0) {
        return rows;
    }
    for (const scene of Object.values(document.scenes)) {
        for (const block of Object.values(scene.blocks)) {
            if (!wanted.has(block.id) || block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            const characterId = block.payload.characterId?.trim();
            const speakerName = block.payload.speakerName?.trim();
            if (characterId ? knownCharacterIds.has(characterId) : !speakerName) {
                continue;
            }
            rows.push({
                sceneId: scene.id,
                blockId: block.id,
                speaker: characterId
                    ? { kind: "characterId", value: characterId }
                    : { kind: "name", value: speakerName as string },
            });
        }
    }
    return rows;
}

/**
 * Bind the given rows to a character, dropping any bare name they carried.
 *
 * The name goes rather than staying as a fallback for the same reason it does in
 * {@link promoteTempSpeaker}: once the line has a character, the name is the character's to own, and
 * a stale copy here would silently win back if that character were ever deleted.
 */
export function bindRowsToCharacter(
    document: StoryDocument,
    rows: readonly StoryDialogueRowRef[],
    characterId: string,
): StorySpeakerEdit[] {
    const edits: StorySpeakerEdit[] = [];
    if (!characterId.trim()) {
        return edits;
    }
    for (const row of rows) {
        const block = ownEntry(ownEntry(document.scenes, row.sceneId)?.blocks, row.blockId);
        if (!block || block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
            continue;
        }
        const { speakerName: _dropped, ...rest } = block.payload;
        edits.push({ ...row, payload: { ...rest, characterId } });
    }
    return edits;
}

/**
 * Repair the speaker on an explicit set of rows: the sibling of {@link promoteTempSpeaker}, scoped by
 * block id instead of by name.
 *
 * The scope is the difference and it is the whole point. {@link promoteTempSpeaker} rewrites every
 * line in the document that shares a name, which is right when the author has just invented the
 * character and wrong for a repair: a repair reaches rows the author is not looking at, and rows they
 * never selected must not change under a gesture aimed at the ones they did. The paste path refuses
 * that function for the same reason.
 *
 * Returns payload edits rather than mutating: writing them through `StoryService.updateBlocks` is
 * what makes the whole set one document revision, one save and one undo step.
 */
export function rebindSpeakersInBlocks(
    document: StoryDocument,
    blockIds: Iterable<StoryBlockId>,
    characterId: string,
    knownCharacterIds: ReadonlySet<string>,
): StorySpeakerEdit[] {
    return bindRowsToCharacter(
        document,
        collectUnresolvedSpeakerRows(document, blockIds, knownCharacterIds),
        characterId,
    );
}

/**
 * Point an explicit set of rows at one speaker, whoever they were speaking as before.
 *
 * The third member of the family, and the widest: {@link promoteTempSpeaker} reaches every row that
 * shares a name, {@link rebindSpeakersInBlocks} reaches only the rows whose speaker is unresolved,
 * and this one reaches every dialogue row the author selected - which is what "change the speaker on
 * these lines" means. Rows that are not dialogue are skipped rather than refused: a selection made
 * by dragging down the list will contain actions, and the gesture is about the lines in it.
 *
 * Returns payload edits rather than mutating, so the whole set is one document revision, one save
 * and one undo step.
 */
export function setSpeakerOnBlocks(
    document: StoryDocument,
    blockIds: Iterable<StoryBlockId>,
    speaker: StoryDialogueSpeaker,
): StorySpeakerEdit[] {
    const wanted = new Set(blockIds);
    const rows: StoryDialogueRowRef[] = [];
    for (const scene of Object.values(document.scenes)) {
        for (const blockId of wanted) {
            const block = ownEntry(scene.blocks, blockId);
            if (block?.kind === "nodeAction" && block.payload.action === "dialogue") {
                rows.push({ sceneId: scene.id, blockId });
            }
        }
    }
    return "characterId" in speaker
        ? bindRowsToCharacter(document, rows, speaker.characterId)
        : setRowsSpeakerName(document, rows, speaker.speakerName);
}

/**
 * Every dialogue row in a document spoken by a given character.
 *
 * Only dialogue rows. Character *stage* rows (`payload.action === "character"`) also carry a
 * `characterId`, and they are deliberately not here: they have no bare-name arm to fall back to, so
 * they keep the id and are reported by the project lint instead.
 */
export function collectRowsSpokenBy(document: StoryDocument, characterId: string): StoryDialogueRowRef[] {
    const target = characterId.trim();
    const rows: StoryDialogueRowRef[] = [];
    if (!target) {
        return rows;
    }
    for (const scene of Object.values(document.scenes)) {
        for (const block of Object.values(scene.blocks)) {
            if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            if (block.payload.characterId?.trim() !== target) {
                continue;
            }
            rows.push({ sceneId: scene.id, blockId: block.id });
        }
    }
    return rows;
}

/**
 * Every dialogue row in a document spoken by a bare name, matched exactly.
 *
 * The twin of {@link collectRowsSpokenBy} on the other arm of the speaker payload. Rows that carry a
 * `characterId` are excluded even when their leftover `speakerName` matches: the character is what
 * they speak as, and the name they would show follows it.
 */
export function collectRowsSpokenByName(document: StoryDocument, speakerName: string): StoryDialogueRowRef[] {
    const target = speakerName.trim();
    const rows: StoryDialogueRowRef[] = [];
    if (!target) {
        return rows;
    }
    for (const scene of Object.values(document.scenes)) {
        for (const block of Object.values(scene.blocks)) {
            if (block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
                continue;
            }
            if (block.payload.characterId || block.payload.speakerName?.trim() !== target) {
                continue;
            }
            rows.push({ sceneId: scene.id, blockId: block.id });
        }
    }
    return rows;
}

/**
 * Make the given rows speak as a bare name, dropping whatever character they were bound to.
 *
 * This is what a character's deletion leaves behind. The line reads in the player's dialogue box
 * exactly as it did before - the engine's box displays whatever name its `Character` carries, and a
 * bare name is a first-class, shippable state - and it stays repairable, because
 * {@link collectUnresolvedSpeakerRows} counts a bare name as a speaker waiting for a character.
 */
export function setRowsSpeakerName(
    document: StoryDocument,
    rows: readonly StoryDialogueRowRef[],
    speakerName: string,
): StorySpeakerEdit[] {
    const name = speakerName.trim();
    const edits: StorySpeakerEdit[] = [];
    if (!name) {
        return edits;
    }
    for (const row of rows) {
        const block = ownEntry(ownEntry(document.scenes, row.sceneId)?.blocks, row.blockId);
        if (!block || block.kind !== "nodeAction" || block.payload.action !== "dialogue") {
            continue;
        }
        const { characterId: _dropped, ...rest } = block.payload;
        edits.push({ ...row, payload: { ...rest, speakerName: name } });
    }
    return edits;
}
