import { applyProjectOp, projectDocumentPath, type KernelProjectView, type ProjectDocument, type ProjectOp, type TeamStoryLibraryOp } from "@shared/authority/project";
import {
    assetsMetadataSpec,
    charactersSpec,
    dictionarySpec,
    localizationDocumentSpec,
    localizationKeysSpec,
    uiDocumentSpec,
    uiGraphsSpec,
    variableRegistrySpec,
    voiceDocumentSpec,
} from "@shared/authority/projectSpecs";
import { compileDocumentPathPattern, matchDocumentPath } from "@shared/documents/documentPath";
import { sameJsonValue } from "@shared/documents/specs/diffHelpers";
import type { LiveDerived, LiveDocument, LiveStoryOp } from "@shared/live/ops";
import { diffUIGraphParts, type LiveUIGraphParts } from "@shared/live/uiGraphParts";
import { diffUIParts, type LiveUIParts } from "@shared/live/uiParts";
import { storyDiffToOps } from "@shared/story/storyDiffToOps";
import type { StoryDocument, StoryScene } from "@shared/types/story";
import { TEAM_DOC_INTENT_LIMIT } from "@shared/types/team";

/**
 * Edits larger than the server takes in one piece, as several that it does.
 *
 * One `doc.intent` carries at most {@link TEAM_DOC_INTENT_LIMIT} bytes. Three things an author makes
 * go past it: a paste or an import that is one gesture; a scene or a story made offline, which is
 * replayed whole; and a whole document changed offline - an interface document is larger than the
 * limit in any project of some size, however small the change to it was.
 *
 * Each is stated here as smaller operations of the same vocabulary, in an order in which every one
 * applies: what holds something before what goes in it. Answering null means there is no such
 * statement - one row or record is too large by itself, or the change is one no operation says - and
 * the edit is then kept for its author rather than sent.
 *
 * Pure: nothing here knows of a connection, so all of it runs in a test.
 */
export type EditPiece = { document: ProjectDocument; op: ProjectOp };

/** Whether the server takes this as one edit. Measured as it measures it: as JSON, in bytes. */
export function fitsOneEdit(document: ProjectDocument, op: ProjectOp, derived?: LiveDerived): boolean {
    return jsonSize({ document, op, derived }) <= TEAM_DOC_INTENT_LIMIT;
}

function jsonSize(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
}

/** Every piece, if each of them fits; null otherwise. */
function ifAllFit(pieces: EditPiece[] | null): EditPiece[] | null {
    return pieces !== null && pieces.length > 0 && pieces.every(piece => fitsOneEdit(piece.document, piece.op)) ? pieces : null;
}

/** `items` in runs, each as long as fits in the operation `make` states with it. Null when one does not fit alone. */
function inRuns<T>(document: ProjectDocument, items: readonly T[], make: (run: T[]) => ProjectOp): EditPiece[] | null {
    const room = TEAM_DOC_INTENT_LIMIT - jsonSize({ document, op: make([]) });
    const pieces: EditPiece[] = [];
    let run: T[] = [];
    let used = 0;
    for (const item of items) {
        // The separator beside it, and the braces an entry of a record is measured without.
        const size = jsonSize(item) + 2;
        if (size > room) return null;
        if (run.length > 0 && used + size > room) {
            pieces.push({ document, op: make(run) });
            run = [];
            used = 0;
        }
        run.push(item);
        used += size;
    }
    if (run.length > 0) pieces.push({ document, op: make(run) });
    return pieces;
}

/** One edit as several that fit. See the module comment. */
export function splitEdit(document: ProjectDocument, op: ProjectOp, derived?: LiveDerived): EditPiece[] | null {
    const own = fitsOneEdit(document, op) ? [{ document, op }] : splitOp(document, op);
    const entries = derivedPieces(derived);
    return own === null || entries === null ? null : ifAllFit([...own, ...entries]);
}

/** What an edit derives in the language libraries, as the edits of those libraries they are. */
function derivedPieces(derived: LiveDerived | undefined): EditPiece[] | null {
    const pieces: EditPiece[] = [];
    const add = (more: EditPiece[] | null): boolean => more !== null && pieces.push(...more) >= 0;
    for (const [locale, units] of Object.entries(derived?.translations ?? {})) {
        if (!add(unitPieces({ doc: "localization", locale }, Object.entries(units)))) return null;
    }
    for (const [locale, units] of Object.entries(derived?.voice ?? {})) {
        if (!add(unitPieces({ doc: "voice", locale }, Object.entries(units)))) return null;
    }
    return pieces;
}

function unitPieces(document: LiveDocument & { doc: "localization" | "voice" }, units: ReadonlyArray<[string, unknown]>): EditPiece[] | null {
    return inRuns(document, units.map(([unitId, unit]) => ({ unitId, unit })), run =>
        ({ op: document.doc === "voice" ? "set-takes" : "set-translations", locale: document.locale, units: run }) as unknown as ProjectOp);
}

function splitOp(document: ProjectDocument, op: ProjectOp): EditPiece[] | null {
    switch (op.op) {
        case "insert-blocks":
            return inRuns(document, op.inserts, inserts => ({ ...op, inserts }));
        case "update-blocks":
            return inRuns(document, op.edits, edits => ({ ...op, edits }));
        case "delete-blocks":
            return inRuns(document, op.blockIds, blockIds => ({ ...op, blockIds }));
        case "move-blocks":
            return inRuns(document, op.moves, moves => ({ ...op, moves }));
        case "create-scene":
            return withRows(document, { ...op, scene: withoutRows(op.scene) }, [op.scene]);
        case "create-story": {
            const scenes = Object.values(op.document.scenes);
            const empty: StoryDocument = { ...op.document, scenes: Object.fromEntries(scenes.map(scene => [scene.id, withoutRows(scene)])) };
            return withRows(document, { ...op, document: empty }, scenes);
        }
        case "set-translations":
        case "set-takes":
            return inRuns(document, op.units as readonly unknown[], units => ({ ...op, units }) as unknown as ProjectOp);
        case "write-ui":
            return uiPieces(document, op.parts);
        case "write-ui-graphs":
            return graphPieces(document, op.parts);
        case "create-assets":
            return inRuns(document, op.creates, creates => ({ ...op, creates }));
        case "delete-assets":
            return inRuns(document, op.assetIds, assetIds => ({ ...op, assetIds }));
        case "move-assets":
            return inRuns(document, op.moves, moves => ({ ...op, moves }));
        case "create-asset-sets":
            return inRuns(document, op.creates, creates => ({ ...op, creates }));
        default:
            return null;
    }
}

function withoutRows(scene: StoryScene): StoryScene {
    return { ...scene, rootBlockIds: [], blocks: {} };
}

/** `making` scenes empty, and then their rows: a parent before what is in it, as many together as fit. */
function withRows(document: ProjectDocument, making: ProjectOp, scenes: readonly StoryScene[]): EditPiece[] | null {
    const story = (shape: (scene: StoryScene) => StoryScene) =>
        ({ id: "", name: "", chapters: [], scenes: Object.fromEntries(scenes.map(scene => [scene.id, shape(scene)])) }) as unknown as StoryDocument;
    const rows = inBatches(document, storyDiffToOps(story(withoutRows), story(scene => scene)));
    return rows === null ? null : [{ document, op: making }, ...rows];
}

/** Consecutive single-row inserts into one scene as one operation each, as many rows as fit. */
function inBatches(document: ProjectDocument, ops: readonly LiveStoryOp[]): EditPiece[] | null {
    const pieces: EditPiece[] = [];
    for (let at = 0; at < ops.length;) {
        const op = ops[at]!;
        if (op.op !== "insert-block") {
            pieces.push({ document, op });
            at += 1;
            continue;
        }
        const inserts: Array<Pick<typeof op, "block" | "target">> = [];
        for (let next = ops[at]; next?.op === "insert-block" && next.sceneId === op.sceneId; next = ops[at]) {
            inserts.push({ block: next.block, target: next.target });
            at += 1;
        }
        const batches = inRuns(document, inserts, run => ({ op: "insert-blocks", sceneId: op.sceneId, inserts: run }));
        if (batches === null) return null;
        pieces.push(...batches);
    }
    return pieces;
}

/**
 * An interface change, record by record: a component before its elements, and the records that point
 * at an element after it. What is removed goes last, when nothing left in the document names it.
 */
function uiPieces(document: ProjectDocument, parts: LiveUIParts): EditPiece[] | null {
    const { elements, componentElements, components, componentOrder, surfaces, surfaceOrder, structs, actions, ...rest } = parts;
    const write = (some: LiveUIParts): ProjectOp => ({ op: "write-ui", parts: some });
    const pieces: EditPiece[] = [];
    const add = (more: EditPiece[] | null): boolean => more !== null && pieces.push(...more) >= 0;
    const records = <V>(all: Readonly<Record<string, V>> | undefined, gone: boolean, make: (some: Record<string, V>) => LiveUIParts): boolean =>
        add(inRuns(document, Object.entries(all ?? {}).filter(([, record]) => (record === null) === gone), run => write(make(Object.fromEntries(run)))));
    const ordered: LiveUIParts = {
        ...(components === undefined ? {} : { components }),
        ...(componentOrder === undefined ? {} : { componentOrder }),
    };
    const drawn: LiveUIParts = {
        ...(surfaces === undefined ? {} : { surfaces }),
        ...(surfaceOrder === undefined ? {} : { surfaceOrder }),
        ...rest,
    };
    if (!records(structs, false, some => ({ structs: some })) || !records(actions, false, some => ({ actions: some }))) return null;
    if (Object.keys(ordered).length > 0) pieces.push({ document, op: write(ordered) });
    for (const gone of [false, true]) {
        for (const [componentId, own] of Object.entries(componentElements ?? {})) {
            if (!records(own, gone, some => ({ componentElements: { [componentId]: some } }))) return null;
        }
        if (!records(elements, gone, some => ({ elements: some }))) return null;
        if (!gone && Object.keys(drawn).length > 0) pieces.push({ document, op: write(drawn) });
    }
    if (!records(structs, true, some => ({ structs: some })) || !records(actions, true, some => ({ actions: some }))) return null;
    return pieces;
}

/** A blueprint change: a blueprint before its graphs, a graph's nodes before the wires between them. */
function graphPieces(document: ProjectDocument, parts: LiveUIGraphParts): EditPiece[] | null {
    const write = (some: LiveUIGraphParts): ProjectOp => ({ op: "write-ui-graphs", parts: some });
    const pieces: EditPiece[] = [];
    const add = (more: EditPiece[] | null): boolean => more !== null && pieces.push(...more) >= 0;
    if (!add(inRuns(document, Object.entries(parts.blueprints ?? {}), run => write({ blueprints: Object.fromEntries(run) })))) return null;
    for (const [blueprintId, slots] of Object.entries(parts.graphs ?? {})) {
        for (const kind of ["events", "functions"] as const) {
            for (const [graphId, delta] of Object.entries(slots[kind] ?? {})) {
                const one = (some: typeof delta): ProjectOp => write({ graphs: { [blueprintId]: { [kind]: { [graphId]: some } } } });
                if (delta === null || fitsOneEdit(document, one(delta))) {
                    pieces.push({ document, op: one(delta) });
                    continue;
                }
                const { nodes, edges, slot, ...rest } = delta;
                if (slot !== undefined) pieces.push({ document, op: one({ slot }) });
                if (!add(inRuns(document, Object.entries(nodes ?? {}), run => one({ nodes: Object.fromEntries(run) })))) return null;
                if (edges !== undefined) pieces.push({ document, op: one({ edges }) });
                if (Object.keys(rest).length > 0) pieces.push({ document, op: one(rest) });
            }
        }
    }
    if (!add(inRuns(document, Object.entries(parts.owners ?? {}), run => write({ owners: Object.fromEntries(run) })))) return null;
    return pieces;
}

/**
 * What turns one of the project's documents from `before` into `after`, as edits that fit. `before`
 * is undefined where the server has no such document. Null for a change no operation states.
 *
 * Checked before it is answered: the edits are applied to `before` with the appliers the server
 * runs, and anything but `after` coming out answers null. So a kind of document, or a field of one,
 * that is not understood here is never sent as something else.
 */
export function documentPieces(path: string, before: unknown, after: unknown): EditPiece[] | null {
    const document = documentAt(path);
    if (document === null || !isRecord(after)) return null;
    const pieces: EditPiece[] = [];
    let from = before;
    if (from === undefined) {
        const empty = emptied(document, after);
        if (empty === null) return null;
        pieces.push({ document: { doc: "file", path }, op: { op: "put-file", content: { encoding: "utf8", data: JSON.stringify(empty, null, 2) } } });
        from = empty;
    }
    if (!isRecord(from)) return null;
    const ops = documentOps(document, structuredClone(from), after);
    if (ops === null) return null;
    for (const op of ops) {
        const split = fitsOneEdit(document, op) ? [{ document, op }] : splitOp(document, op);
        if (split === null) return null;
        pieces.push(...split);
    }
    const held = new Map<string, unknown>([[path, structuredClone(from)]]);
    const view: KernelProjectView = {
        get: at => held.get(at),
        set: (at, value) => void held.set(at, value),
        delete: at => void held.delete(at),
    };
    try {
        for (const piece of pieces) {
            if (piece.document.doc !== "file") applyProjectOp(view, piece.document, structuredClone(piece.op), { now: "" });
        }
    } catch {
        return null;
    }
    if (!sameJsonValue(authored(JSON.parse(JSON.stringify(held.get(path)))), authored(after))) return null;
    return pieces.length === 0 ? [] : ifAllFit(pieces);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A document without what its editor stamps on every save, which no operation carries. */
function authored(document: unknown): unknown {
    if (!isRecord(document)) return document;
    const { meta: _meta, schemaVersion: _version, ...rest } = document;
    return isRecord(rest.blueprintDocument) ? { ...rest, blueprintDocument: authored(rest.blueprintDocument) } : rest;
}

/** The kinds of document that can outgrow one edit, and the address operations on each are sent to. */
const ADDRESSES: ReadonlyArray<{ paths: readonly string[]; address: (parameters: Record<string, string>) => LiveDocument }> = [
    { paths: uiDocumentSpec.paths, address: () => ({ doc: "ui" }) },
    { paths: uiGraphsSpec.paths, address: () => ({ doc: "ui-graphs" }) },
    { paths: charactersSpec.paths, address: () => ({ doc: "characters" }) },
    { paths: variableRegistrySpec.paths, address: () => ({ doc: "variables" }) },
    { paths: localizationKeysSpec.paths, address: () => ({ doc: "localization-keys" }) },
    { paths: dictionarySpec.paths, address: () => ({ doc: "dictionary" }) },
    { paths: localizationDocumentSpec.paths, address: ({ locale }) => ({ doc: "localization", locale: locale! }) },
    { paths: voiceDocumentSpec.paths, address: ({ locale }) => ({ doc: "voice", locale: locale! }) },
    { paths: assetsMetadataSpec.paths, address: ({ type }) => ({ doc: "assets", assetType: type! }) },
];
const PATTERNS = ADDRESSES.flatMap(({ paths, address }) => paths.map(path => ({ pattern: compileDocumentPathPattern(path), address })));

function documentAt(path: string): LiveDocument | null {
    for (const { pattern, address } of PATTERNS) {
        const parameters = matchDocumentPath(pattern, path);
        // Only where operations on that address reach this very file.
        if (parameters !== null) return projectDocumentPath(address(parameters)) === path ? address(parameters) : null;
    }
    return null;
}

/** A document of this kind that holds nothing yet, for the operations to fill. */
function emptied(document: LiveDocument, after: Record<string, unknown>): Record<string, unknown> | null {
    switch (document.doc) {
        case "localization":
        case "voice":
            return { ...after, units: {} };
        case "localization-keys":
            return { ...after, keys: {} };
        case "variables":
            return { ...after, entries: {} };
        case "assets":
            return {};
        default:
            return null;
    }
}

function documentOps(document: LiveDocument, before: Record<string, unknown>, after: Record<string, unknown>): ProjectOp[] | null {
    const map = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
    switch (document.doc) {
        case "ui": {
            const parts = diffUIParts(before as never, after as never);
            return parts === null ? [] : [{ op: "write-ui", parts }];
        }
        case "ui-graphs": {
            const parts = diffUIGraphParts(before as never, after as never);
            return parts === null ? [] : [{ op: "write-ui-graphs", parts }];
        }
        case "localization":
        case "voice": {
            const units = changedRecords(map(before.units), map(after.units)).map(([unitId, unit]) => ({ unitId, unit }));
            return units.length === 0 ? [] : [{ op: document.doc === "voice" ? "set-takes" : "set-translations", locale: document.locale, units } as unknown as ProjectOp];
        }
        case "localization-keys":
            return changedRecords(map(before.keys), map(after.keys)).map(([name, definition]) =>
                (definition === null ? { op: "remove-key", name } : { op: "set-key", name, definition }) as unknown as ProjectOp);
        case "variables":
            return changedRecords(map(before.entries), map(after.entries)).map(([variableId, entry]) => {
                if (entry === null) return { op: "delete-variable", variableId };
                return (map(before.entries)[variableId] === undefined ? { op: "create-variable", entry } : { op: "update-variable", variableId, entry }) as unknown as ProjectOp;
            });
        case "dictionary":
            return dictionaryOps(before, after);
        case "characters":
            return characterOps(before, after);
        case "assets":
            return assetOps(document.assetType, before, after);
        default:
            return null;
    }
}

/** The records of `after` that differ from `before`'s, by id; null for one that is gone. */
function changedRecords(before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>): Array<[string, unknown]> {
    return [
        ...Object.entries(after).filter(([id, record]) => !sameJsonValue(before[id], record)),
        ...Object.keys(before).filter(id => after[id] === undefined).map(id => [id, null] as [string, unknown]),
    ];
}

/** A list of records as a record of them, by what identifies each. */
function byKey(list: unknown, key: (record: Record<string, unknown>) => unknown): Record<string, unknown> {
    return Object.fromEntries((Array.isArray(list) ? list : []).filter(isRecord).map(record => [String(key(record)), record]));
}

function dictionaryOps(before: Record<string, unknown>, after: Record<string, unknown>): ProjectOp[] {
    const terms = (document: Record<string, unknown>) => byKey(document.entries, entry => entry.term);
    const ops = changedRecords(terms(before), terms(after)).map(([term, entry]) => ({ op: "set-dictionary-entry", term, entry }) as unknown as ProjectOp);
    if (!sameJsonValue(before.options, after.options)) ops.push({ op: "set-dictionary-options", options: after.options } as unknown as ProjectOp);
    return ops;
}

function characterOps(before: Record<string, unknown>, after: Record<string, unknown>): ProjectOp[] {
    const cast = (document: Record<string, unknown>) => byKey(document.characters, record => (isRecord(record.profile) ? record.profile.id : undefined));
    const groups = (document: Record<string, unknown>) => (isRecord(document.groups) ? document.groups : {});
    const was = cast(before);
    const moved = changedRecords(groups(before), groups(after));
    return [
        ...moved.filter(([, group]) => group === null).map(([groupId]) => ({ op: "delete-character-group", groupId })),
        ...moved.filter(([, group]) => group !== null).map(([groupId, group]) => ({ op: "set-character-group", groupId, group })),
        ...changedRecords(was, cast(after)).map(([characterId, character]) => {
            if (character === null) return { op: "delete-character", characterId };
            return was[characterId] === undefined ? { op: "create-character", character } : { op: "update-character", characterId, character };
        }),
    ] as unknown as ProjectOp[];
}

/**
 * Records only. The files they describe are content files, which go up on their own beside this, so a
 * new record says of its bytes what costs nobody anything: they are where the record's always were.
 */
function assetOps(assetType: string, before: Record<string, unknown>, after: Record<string, unknown>): ProjectOp[] {
    const changed = changedRecords(before, after);
    const creates = changed.filter(([id, record]) => record !== null && before[id] === undefined).map(([, record]) => ({ record, bytes: { from: "trash" } }));
    const gone = changed.filter(([, record]) => record === null).map(([assetId]) => assetId);
    return [
        ...(creates.length === 0 ? [] : [{ op: "create-assets", assetType, creates }]),
        ...changed.filter(([id, record]) => record !== null && before[id] !== undefined).map(([assetId, record]) => ({ op: "update-asset", assetType, assetId, record })),
        ...(gone.length === 0 ? [] : [{ op: "delete-assets", assetType, assetIds: gone }]),
    ] as unknown as ProjectOp[];
}

/** How many rows one after another are worth sending together rather than each on its own. */
const MANY_ROWS = 50;

/**
 * A story's replay with a long run of new rows sent as a few operations rather than one round trip
 * per row. Short runs stay as they are: a row that cannot land is then refused by itself.
 */
export function batchRows(storyId: string, ops: readonly LiveStoryOp[]): LiveStoryOp[] {
    if (ops.filter(op => op.op === "insert-block").length < MANY_ROWS) return [...ops];
    return inBatches({ doc: "story", storyId }, ops)?.map(piece => piece.op as LiveStoryOp) ?? [...ops];
}

/** One operation on a story as several that fit, still about that story. */
export function splitStoryOp(storyId: string, op: LiveStoryOp | TeamStoryLibraryOp): Array<LiveStoryOp | TeamStoryLibraryOp> | null {
    return splitEdit({ doc: "story", storyId }, op)?.map(piece => piece.op as LiveStoryOp | TeamStoryLibraryOp) ?? null;
}
