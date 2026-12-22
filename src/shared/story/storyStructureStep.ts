import type { StoryBlock, StoryBlockId, StoryChapter, StoryDocument, StoryScene, StorySceneId } from "@shared/types/story";
import { sameJson } from "./storyDiffToOps";

/**
 * What one edit to a story's structure - a deletion, a move, a split, a merge - can touch: the
 * outline, and the scenes whose contents it changed.
 *
 * `scenes` holds the touched scenes only. A scene missing from it either was not touched or does not
 * exist on this side of the edit; {@link StoryStructureStep} pairs two of these, and a scene present
 * on one side alone is one the edit added or removed.
 */
export type StoryStructureState = {
    chapters: StoryChapter[];
    scenes: Record<StorySceneId, StoryScene>;
    /** Every scene id on this side, in record order, so a restore can put a scene back where it was. */
    sceneOrder: StorySceneId[];
    entrySceneId?: StorySceneId;
    unassignedSceneIds?: StorySceneId[];
};

/** One direction of a structural edit: where it started and where it ended. */
export type StoryStructureStep = { from: StoryStructureState; to: StoryStructureState };

/** The whole structure of a document, before it is known which scenes an edit touches. */
export function captureStoryStructureState(document: StoryDocument, sceneIds?: Iterable<StorySceneId>): StoryStructureState {
    const scenes: Record<StorySceneId, StoryScene> = {};
    for (const id of sceneIds ?? Object.keys(document.scenes)) {
        const scene = document.scenes[id];
        if (scene) {
            scenes[id] = copy(scene);
        }
    }
    return {
        chapters: copy(document.chapters),
        scenes,
        sceneOrder: Object.keys(document.scenes),
        ...(document.entrySceneId === undefined ? {} : { entrySceneId: document.entrySceneId }),
        ...(document.unassignedSceneIds === undefined ? {} : { unassignedSceneIds: [...document.unassignedSceneIds] }),
    };
}

/** The scenes that read differently on the two sides, one-sided ones included. */
export function touchedSceneIds(from: StoryStructureState, to: StoryStructureState): StorySceneId[] {
    return [...new Set([...Object.keys(from.scenes), ...Object.keys(to.scenes)])]
        .filter(id => !sameJson(from.scenes[id], to.scenes[id]));
}

/**
 * Take a document from one side of a structural edit to the other, keeping everything written since.
 *
 * Undo of such an edit runs from the project's stack while the author has gone on writing in other
 * scenes, whose rows live on other stacks. So the step is read as what it changed rather than as a
 * state to put back:
 *
 *  - A scene it did not touch is not touched here either.
 *  - Where nothing it touched has changed since, the other side goes in exactly as it was.
 *  - Where something has, the two are merged: what the step changed goes to the other side, and what
 *    was written since stays - a row edited since keeps its words when it moves back to the scene it
 *    came from, a row added since stays beside the rows it was added next to, and a scene added since
 *    keeps its place in the outline.
 */
export function applyStoryStructureStep(document: StoryDocument, step: StoryStructureStep): void {
    const touched = touchedSceneIds(step.from, step.to);
    if (touched.every(id => sameJson(document.scenes[id], step.from.scenes[id]))) {
        for (const id of touched) {
            writeScene(document, id, step.to.scenes[id]);
        }
    } else {
        mergeScenes(document, step, touched);
    }
    orderScenes(document, step.to.sceneOrder);
    if (sameJson(outlineOf(document), outlineOf(step.from))) {
        document.chapters = copy(step.to.chapters);
        writeUnassigned(document, step.to.unassignedSceneIds);
        writeEntry(document, step.to.entrySceneId);
        return;
    }
    mergeOutline(document, step);
}

// --- scenes ------------------------------------------------------------------------------------

type Rows = Map<StoryBlockId, { block: StoryBlock; sceneId: StorySceneId }>;

function rowsOf(scenes: Record<StorySceneId, StoryScene | undefined>, ids: readonly StorySceneId[]): Rows {
    const rows: Rows = new Map();
    for (const sceneId of ids) {
        for (const block of Object.values(scenes[sceneId]?.blocks ?? {})) {
            rows.set(block.id, { block, sceneId });
        }
    }
    return rows;
}

/**
 * The slow half of {@link applyStoryStructureStep}. Row by row across every touched scene at once,
 * because the edits it answers for move rows from one scene to another.
 */
function mergeScenes(document: StoryDocument, step: StoryStructureStep, touched: readonly StorySceneId[]): void {
    const now: Record<StorySceneId, StoryScene | undefined> = {};
    for (const id of touched) {
        now[id] = document.scenes[id];
    }
    const nowRows = rowsOf(now, touched);
    const fromRows = rowsOf(step.from.scenes, touched);
    const toRows = rowsOf(step.to.scenes, touched);

    /** The row as the merge leaves it, or null when it is gone. Its place is decided by the lists. */
    const rowAfter = (id: StoryBlockId): StoryBlock | null => {
        const current = nowRows.get(id)?.block;
        const before = fromRows.get(id);
        const target = toRows.get(id)?.block;
        if (!before) {
            // Added since, or brought back by the step.
            return current ?? target ?? null;
        }
        if (!target) {
            // The step takes it away.
            return null;
        }
        if (!current) {
            // Deleted since: it stays deleted, unless its whole scene went and the rows return elsewhere.
            return now[before.sceneId] ? null : target;
        }
        return sameJson(contentOf(before.block), contentOf(target)) ? current : target;
    };

    const added = new Map<StoryBlockId, string>();
    const lists = new Map<string, StoryBlockId[]>();
    const listKey = (sceneId: StorySceneId | null, parentId: StoryBlockId | null) => (parentId === null ? `scene:${sceneId}` : `row:${parentId}`);
    const planList = (
        key: string,
        current: readonly StoryBlockId[] | undefined,
        before: readonly StoryBlockId[] | undefined,
        target: readonly StoryBlockId[] | undefined,
    ): void => {
        // Nothing to merge against: the list only exists on the side it is being taken from.
        const merged = current === undefined
            ? [...(target ?? [])]
            : before === undefined && target === undefined ? [...current] : mergeIds(current, before ?? [], target ?? []);
        const known = new Set(before ?? []);
        for (const id of target ?? []) {
            if (!known.has(id) || current === undefined) {
                added.set(id, key);
            }
        }
        lists.set(key, merged);
    };
    const survivors = touched.filter(id => step.to.scenes[id] !== undefined && (now[id] !== undefined || step.from.scenes[id] === undefined));
    for (const sceneId of survivors) {
        planList(listKey(sceneId, null), now[sceneId]?.rootBlockIds, step.from.scenes[sceneId]?.rootBlockIds, step.to.scenes[sceneId]?.rootBlockIds);
    }
    for (const id of new Set([...nowRows.keys(), ...toRows.keys()])) {
        if (rowAfter(id)) {
            planList(listKey(null, id), nowRows.get(id)?.block.childrenIds, fromRows.get(id)?.block.childrenIds, toRows.get(id)?.block.childrenIds);
        }
    }
    // A row the step puts in one list has left whichever other list still names it.
    for (const [key, ids] of lists) {
        lists.set(key, ids.filter(id => added.get(id) === undefined || added.get(id) === key));
    }
    // Rows written since into a list the step takes away go with the neighbours they were written beside.
    for (const sceneId of touched) {
        const scene = now[sceneId];
        if (scene && !survivors.includes(sceneId)) {
            rehome(scene.rootBlockIds, id => !fromRows.has(id), lists);
        }
    }

    for (const sceneId of touched) {
        const target = step.to.scenes[sceneId];
        if (!survivors.includes(sceneId)) {
            if (step.to.scenes[sceneId] === undefined) {
                writeScene(document, sceneId, undefined);
            }
            continue;
        }
        const base = now[sceneId];
        const scene = base ? mergeFields(base, step.from.scenes[sceneId], target!) : copy(target!);
        const blocks: Record<StoryBlockId, StoryBlock> = {};
        const build = (ids: readonly StoryBlockId[], parentId: StoryBlockId | null): StoryBlockId[] => ids.filter(id => {
            const row = blocks[id] ? null : rowAfter(id);
            if (!row) {
                return false;
            }
            const next = { ...copy(row), parentId, childrenIds: [] as StoryBlockId[] } as StoryBlock;
            blocks[id] = next;
            next.childrenIds = build(lists.get(listKey(null, id)) ?? [], id);
            return true;
        });
        scene.rootBlockIds = build(lists.get(listKey(sceneId, null)) ?? [], null);
        scene.blocks = blocks;
        writeScene(document, sceneId, scene);
    }
}

/** Everything a row says, without where it sits. */
function contentOf(block: StoryBlock): Omit<StoryBlock, "parentId" | "childrenIds"> {
    const { parentId: _parent, childrenIds: _children, ...content } = block;
    return content;
}

/** Put each row `isNew` accepts straight after the nearest row before it that has a place, or before the nearest one after it. */
function rehome(order: readonly StoryBlockId[], isNew: (id: StoryBlockId) => boolean, lists: Map<string, StoryBlockId[]>): void {
    const listOf = (id: StoryBlockId) => [...lists.entries()].find(([key, ids]) => key !== `row:${id}` && ids.includes(id))?.[1];
    for (const [index, id] of order.entries()) {
        if (!isNew(id) || listOf(id)) {
            continue;
        }
        const left = [...order.slice(0, index)].reverse().find(other => listOf(other));
        const right = left === undefined ? order.slice(index + 1).find(other => listOf(other)) : undefined;
        const beside = left ?? right;
        const list = beside === undefined ? undefined : listOf(beside);
        if (list && beside !== undefined) {
            list.splice(list.indexOf(beside) + (left === undefined ? 0 : 1), 0, id);
        }
    }
}

/** A scene's own fields: those the step changed go to its other side, the rest stay as they are now. */
function mergeFields(current: StoryScene, from: StoryScene | undefined, to: StoryScene): StoryScene {
    const merged = copy(current) as unknown as Record<string, unknown>;
    const before = (from ?? to) as unknown as Record<string, unknown>;
    const target = to as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(before), ...Object.keys(target)])) {
        if (key === "rootBlockIds" || key === "blocks" || sameJson(before[key], target[key])) {
            continue;
        }
        if (target[key] === undefined) {
            delete merged[key];
        } else {
            merged[key] = copy(target[key]);
        }
    }
    return merged as unknown as StoryScene;
}

function writeScene(document: StoryDocument, sceneId: StorySceneId, scene: StoryScene | undefined): void {
    const scenes = document.scenes as Record<StorySceneId, StoryScene>;
    if (scene) {
        scenes[sceneId] = copy(scene);
    } else {
        delete scenes[sceneId];
    }
}

/** The scene record in the order the side being restored held it, scenes made since after them. */
function orderScenes(document: StoryDocument, order: readonly StorySceneId[]): void {
    const present = Object.keys(document.scenes);
    const known = new Set(order);
    const wanted = [...order.filter(id => document.scenes[id]), ...present.filter(id => !known.has(id))];
    if (wanted.every((id, index) => id === present[index])) {
        return;
    }
    document.scenes = Object.fromEntries(wanted.map(id => [id, document.scenes[id]]));
}

// --- outline -----------------------------------------------------------------------------------

type Outline = Pick<StoryDocument, "chapters" | "entrySceneId" | "unassignedSceneIds">;

function outlineOf(source: Outline): unknown {
    return { chapters: source.chapters, entry: source.entrySceneId, unassigned: source.unassignedSceneIds };
}

function mergeOutline(document: StoryDocument, step: StoryStructureStep): void {
    const { from, to } = step;
    const chapterIn = (side: Outline, id: string) => side.chapters.find(chapter => chapter.id === id);
    const placed = new Map<StorySceneId, string | null>();
    const planScenes = (key: string | null, before: readonly StorySceneId[], target: readonly StorySceneId[], fresh: boolean) => {
        const known = new Set(before);
        for (const id of target) {
            if (fresh || !known.has(id)) {
                placed.set(id, key);
            }
        }
    };

    const chapterIds = mergeIds(document.chapters.map(item => item.id), from.chapters.map(item => item.id), to.chapters.map(item => item.id));
    // A chapter the step removes stays while it holds a scene that was filed in it since.
    for (const [index, chapter] of document.chapters.entries()) {
        const before = chapterIn(from, chapter.id);
        if (before && !chapterIds.includes(chapter.id) && chapter.sceneIds.some(id => document.scenes[id] && !before.sceneIds.includes(id))) {
            chapterIds.splice(Math.min(index, chapterIds.length), 0, chapter.id);
        }
    }

    const chapters = chapterIds.flatMap(id => {
        const current = chapterIn(document, id);
        const before = chapterIn(from, id);
        const target = chapterIn(to, id);
        planScenes(id, before?.sceneIds ?? [], target?.sceneIds ?? [], current === undefined);
        if (!current) {
            return target ? [copy(target)] : [];
        }
        const sceneIds = mergeIds(current.sceneIds, before?.sceneIds ?? [], target?.sceneIds ?? []);
        const { sceneIds: _was, ...fields } = current;
        const merged: Record<string, unknown> = { ...copy(fields) };
        if (before && target) {
            for (const key of Object.keys({ ...before, ...target }) as (keyof StoryChapter)[]) {
                if (key !== "sceneIds" && !sameJson(before[key], target[key])) {
                    merged[key] = copy(target[key]);
                }
            }
        }
        return [{ ...merged, sceneIds } as unknown as StoryChapter];
    });
    planScenes(null, from.unassignedSceneIds ?? [], to.unassignedSceneIds ?? [], false);
    let unassigned = mergeIds(document.unassignedSceneIds ?? [], from.unassignedSceneIds ?? [], to.unassignedSceneIds ?? []);

    // Every scene once: where the step puts it, else where it already is.
    const seen = new Set<StorySceneId>();
    const keep = (key: string | null) => (id: StorySceneId) => {
        if (!document.scenes[id] || seen.has(id) || (placed.has(id) && placed.get(id) !== key && chapterOrListExists(placed.get(id)!))) {
            return false;
        }
        seen.add(id);
        return true;
    };
    const chapterOrListExists = (key: string | null) => key === null || chapters.some(chapter => chapter.id === key);
    for (const chapter of chapters) {
        chapter.sceneIds = chapter.sceneIds.filter(keep(chapter.id));
    }
    unassigned = unassigned.filter(keep(null));
    for (const id of Object.keys(document.scenes)) {
        if (!seen.has(id)) {
            unassigned.push(id);
        }
    }
    document.chapters = chapters;
    writeUnassigned(document, unassigned.length > 0 || document.unassignedSceneIds !== undefined ? unassigned : undefined);

    const entry = document.entrySceneId;
    if (entry === from.entrySceneId && to.entrySceneId !== from.entrySceneId) {
        writeEntry(document, to.entrySceneId);
    }
    if (document.entrySceneId !== undefined && !document.scenes[document.entrySceneId]) {
        writeEntry(document, chapters.flatMap(chapter => chapter.sceneIds)[0] ?? unassigned[0]);
    }
}

function writeEntry(document: StoryDocument, entry: StorySceneId | undefined): void {
    if (entry === undefined) {
        delete document.entrySceneId;
    } else {
        document.entrySceneId = entry;
    }
}

function writeUnassigned(document: StoryDocument, ids: readonly StorySceneId[] | undefined): void {
    if (ids === undefined) {
        delete document.unassignedSceneIds;
    } else {
        document.unassignedSceneIds = [...ids];
    }
}

/**
 * A list of ids taken from the step's `from` side to its `to` side, holding whatever was added to it
 * or reordered around it since.
 */
export function mergeIds(current: readonly string[], from: readonly string[], to: readonly string[]): string[] {
    const inFrom = new Set(from);
    const inTo = new Set(to);
    const result = current.filter(id => !inFrom.has(id) || inTo.has(id));
    const keptFrom = from.filter(id => inTo.has(id));
    const keptTo = to.filter(id => inFrom.has(id));
    if (!keptFrom.every((id, index) => id === keptTo[index])) {
        // The step reordered them: into the places they hold now, in the order they go back to.
        const present = keptTo.filter(id => result.includes(id));
        let next = 0;
        for (const [index, id] of result.entries()) {
            if (inFrom.has(id) && inTo.has(id)) {
                result[index] = present[next++];
            }
        }
    }
    // Back to front, so each one's neighbour is already in place when it goes in.
    for (let index = to.length - 1; index >= 0; index -= 1) {
        const id = to[index];
        if (inFrom.has(id) || result.includes(id)) {
            continue;
        }
        const after = to.slice(index + 1).find(other => result.includes(other));
        if (after !== undefined) {
            result.splice(result.indexOf(after), 0, id);
            continue;
        }
        const before = [...to.slice(0, index)].reverse().find(other => result.includes(other));
        result.splice(before === undefined ? result.length : result.indexOf(before) + 1, 0, id);
    }
    return result;
}

function copy<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}
