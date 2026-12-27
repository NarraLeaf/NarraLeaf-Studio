import type { DocumentChangeKind, DocumentDiffEntry } from "@shared/documents/diff";
import {
    documentSetAt,
    documentSetPathsAmong,
    foldDocumentSetPaths,
    type DocumentSetLookup,
    type DocumentUnit,
} from "@shared/documents/documentSet";
import type { RevisionId, VcsChangeKind, VcsStatus, VcsWorkingTreeDiffResult } from "@shared/types/vcs";
import {
    contentClassOf,
    CONTENT_CLASS_SNIFF_BYTES,
    resolveContentClass,
    type ContentClass,
} from "@shared/vcs/contentClass";
import { LABEL_MOVED, type ContentSide } from "./contentDiff";
import {
    classOfReadSides,
    DIFF_MOVE_CONFIRM_BYTE_CEILING,
    DIFF_TOTAL_BYTE_BUDGET,
    DIFF_UNIT_LIMIT,
    diffDocumentBytes,
    diffDocumentContent,
    diffDocumentSet,
    differsInStampsOnly,
    DOCUMENT_DIFF_CHANGE_LIMIT,
    DOCUMENT_SET_MEMBER_LIMIT,
    planPathRead,
    specForDocumentPath,
    unreadDocumentDiff,
} from "./documentDiff";
import type { RevisionEntry } from "./revisionDiff";

/**
 * What the author has changed since the last version, document by document.
 *
 * The same list as {@link import("./revisionDiff").diffRevisions}, anchored differently: one
 * side is a revision and the other is the files on disk right now. That asymmetry is the whole
 * reason this result **must never be cached** - see {@link diffWorkingTree}.
 *
 * The status read that starts it is not a pure read. Discovering a new DIRECTORY records it
 * into the repository's staged state, after which removing that directory is reported as a
 * deletion for the rest of the session even though it was never committed
 * (docs/version-control.md §4.17). So this runs when someone asks for it and never on a timer -
 * the same rule the status handler already carries.
 *
 * **Sizes are settled before any bytes are.** Both sides can say how big a file is without
 * opening it - the recorded side from its tree walk, the working side from a `stat` - and that
 * is enough to decide which files are worth reading. Before this, a working tree holding a
 * freshly re-exported 200 MB video pulled both copies into the main process to report two
 * numbers that were already in hand.
 *
 * **What a file IS is settled before that, and here it costs a few dozen bytes.** Studio stores
 * asset contents under an id with no extension at all
 * (`assets/content/99/55/3d15abb54213bad7203798a1adc4`), so classifying by name puts every asset
 * in a real project on `unknown` - which reads as "this might be JSON" and buys both whole
 * copies of a sprite to find out that it is not. A positioned read of the front of the working
 * file settles it (`shared/vcs/contentClass.ts`), through a port of its own so a probe is never
 * mistaken for a read. The recorded side gets none and needs none: it is the same file's class
 * either way, and the backend could not answer cheaply if it were asked.
 *
 * **Renames are paired, and here that costs a read.** A rename arrives as a delete plus an add
 * (§4.18), and the two sides' identities are not comparable: the recorded side carries the
 * backend's own content address and nothing on disk has one. So where a comparison between two
 * REVISIONS settles a rename out of the tree walk for nothing, this one has to prove it from
 * the bytes. Three steps, each only reached by what the one before it left standing:
 *
 *  1. **Sizes.** Both sides state one without being opened, and two files of different lengths
 *     cannot hold the same bytes. A removal and an addition are candidates only at equal sizes;
 *     everything else is out before a byte is read, which is most of a tidy-up.
 *  2. **{@link DIFF_MOVE_CONFIRM_BYTE_CEILING}.** A candidate above it is left as it arrived.
 *  3. **The bytes.** Both sides are read in full and compared with `Buffer.equals`.
 *
 * **Nothing weaker than the whole file may confirm one.** Same size and a matching first
 * kilobyte is a cheap test that looks convincing, and when it is wrong it tells the author that
 * a file of theirs merely moved while its contents were in fact replaced. A few extra rows are
 * noise; that is a false statement about their work. So a candidate is either read in full or
 * reported exactly as it arrived, as one addition and one removal.
 */

export interface WorkingTreeDiffSource {
    /** What differs from the last commit. Scans, so see the note above. */
    status(): Promise<VcsStatus>;
    /**
     * Every file at one revision with its size and content address, from one walk of its tree.
     * Reads nothing.
     */
    entriesAt(revision: RevisionId): Promise<ReadonlyMap<string, RevisionEntry>>;
    /** Bytes for named paths at one revision; `null` where the revision does not hold the path. */
    readAt(revision: RevisionId, paths: readonly string[]): Promise<ReadonlyMap<string, Buffer | null>>;
    /**
     * The size of one working file, or `null` if it is not there.
     *
     * Null rather than a throw for a missing file, because a status entry can name a path that
     * has since been deleted: the scan and this read are separated by however long the author
     * took, and a race there must read as "removed", not as a failed diff.
     */
    statWorking(repositoryRelativePath: string): Promise<{ size: number } | null>;
    /**
     * The first `length` bytes of one working file, or `null` if it is not there.
     *
     * **A separate port from {@link readWorking} rather than a length argument on it**, and the
     * separation is load-bearing twice over. It is a different COST - a positioned `fs.read`
     * that stops after a few dozen bytes, against pulling a 200 MB video into the main process -
     * and the tests here assert on the call list, so a probe and a whole-file read that arrived
     * under one name could not be told apart by the thing that exists to tell them apart.
     *
     * Working tree only. The recorded side has no counterpart because the backend has no ranged
     * fetch: `storageGet` answers with the whole blob or nothing (see
     * {@link import("./documentDiff").CONTENT_HEAD_READ_CEILING}).
     */
    readWorkingHead(repositoryRelativePath: string, length: number): Promise<Buffer | null>;
    /** Bytes of one working file, or `null` if it is not there. Same reasoning as above. */
    readWorking(repositoryRelativePath: string): Promise<Buffer | null>;
}

export interface WorkingTreeDiffOptions {
    readonly limit?: number;
    readonly onDegrade?: (reason: string) => void;
    /**
     * Which paths belong to a document that is stored as several files.
     *
     * A port, defaulting to the registry Studio uses - which claims nothing today. See the same
     * field on {@link import("./revisionDiff").RevisionDiffOptions}.
     */
    readonly sets?: DocumentSetLookup;
}

/**
 * How Lore's five change kinds land on the document model's four.
 *
 * A copy is an addition as far as a diff is concerned - there is nothing on the other
 * side to compare against - and a move keeps its own kind because the bytes usually did
 * not change at all, which is the one thing worth saying about it.
 */
const CHANGE_KINDS: Readonly<Record<VcsChangeKind, DocumentChangeKind>> = {
    added: "added",
    modified: "changed",
    deleted: "removed",
    moved: "moved",
    copied: "added",
};

/** One status entry, flattened onto the document model but still knowing where it came from. */
interface WorkingFile {
    readonly path: string;
    readonly kind: DocumentChangeKind;
    /** The name the recorded side holds this file under. See where it is built. */
    readonly was: string;
    /**
     * The backend's own word, which {@link CHANGE_KINDS} has already flattened.
     *
     * Kept because the two words it collapses mean different things to rename pairing: a
     * `copied` file's source is still there, so the backend has already said this is not a move
     * and there is no removal for it to pair with. Reading it back out of `kind` is impossible.
     */
    readonly reported: VcsChangeKind;
}

export async function diffWorkingTree(
    source: WorkingTreeDiffSource,
    options: WorkingTreeDiffOptions = {},
): Promise<VcsWorkingTreeDiffResult> {
    const limit = options.limit ?? DOCUMENT_DIFF_CHANGE_LIMIT;
    const status = await source.status();
    const head = status.head;

    // Directories dropped: the backend reports them as changes in their own right (one new
    // folder with one file in it is two entries), and a directory has no bytes to compare.
    const files: WorkingFile[] = status.files
        .filter((file) => !file.directory)
        .map((file) => ({
            path: file.path,
            kind: CHANGE_KINDS[file.kind],
            // A rename arrives as delete + add rather than as a move (§4.18), so this is only
            // populated by the explicit move verbs - but where it IS set, the committed bytes
            // live under the old name and looking for them under the new one finds nothing.
            // The pairing below is the other road to a `moved` row and the two never meet: it
            // only ever looks at a `deleted` and an `added` entry, neither of which carries one.
            was: file.fromPath ?? file.path,
            reported: file.kind,
        }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

    // Folded before the budget is spent, on the paths alone. See `DIFF_UNIT_LIMIT`: the unit a
    // comparison counts in is a document, and a document can be many files.
    const units = foldDocumentSetPaths(files.map((file) => file.path), options.sets ?? documentSetAt);
    const changedFile = new Map(files.map((file) => [file.path, file]));

    if (units.length > DIFF_UNIT_LIMIT) {
        options.onDegrade?.(
            `${units.length} documents have changed, over the ${DIFF_UNIT_LIMIT} document limit,`
            + " so they are listed without being read",
        );
        return {
            ...(head ? { head } : {}),
            documents: units.slice(0, DIFF_UNIT_LIMIT).map((unit) => unreadEntry(
                unit.path,
                unit.kind === "set" ? "changed" : changedFile.get(unit.path)?.kind ?? "changed",
                unit,
            )),
            pathCount: units.length,
            complete: false,
            readFailure: null,
        };
    }

    // **A set needs it even when every change is an addition**, which is the one case the first
    // clause misses: an author who adds one scene to a story changes nothing else, so without this
    // the recorded listing would be empty, the set's other files would be invisible, and a document
    // that gained a scene would be reported as a stray file with no manifest.
    const needsRecorded = files.some((file) => file.kind !== "added") || units.some((unit) => unit.kind === "set");
    let recorded: ReadonlyMap<string, RevisionEntry> = new Map();
    if (head && needsRecorded) {
        try {
            recorded = await source.entriesAt(head);
        } catch (error) {
            // The author's working tree is still readable, but with nothing to compare against
            // every change would look like an addition - which is a worse lie than saying the
            // recorded side could not be listed.
            const readFailure = messageOf(error);
            options.onDegrade?.(`could not list version ${head}: ${readFailure}`);
            return {
                head,
                documents: units.map((unit) => unreadEntry(
                    unit.path,
                    unit.kind === "set" ? "changed" : changedFile.get(unit.path)?.kind ?? "changed",
                    unit,
                )),
                pathCount: units.length,
                complete: false,
                readFailure,
            };
        }
    }

    // One `stat` per file, in place of one read per file. This is the step that stops a
    // comparison touching a large asset at all.
    const working = new Map<string, { size: number } | null>();
    for (const file of files) {
        working.set(file.path, file.kind === "removed" ? null : await source.statWorking(file.path));
    }

    const classes = await classifyFiles(source, files, working);
    const classOf = (path: string): ContentClass => classes.get(path) ?? contentClassOf(path);

    // **A set's files come from the two SIDES, not from the changed list.** A document that is
    // several files is compared whole or not at all, so the members nobody touched are part of
    // this comparison too - and a file that is not in `status` is by definition identical to the
    // recorded one, which is what lets the recorded listing stand in for a working-tree walk this
    // source has no port for.
    const listing = new Set([...recorded.keys(), ...files.map((file) => file.path)]);
    const setFiles = new Map<string, readonly string[]>();
    /** Every file that belongs to a set, so nothing here treats one as a standalone document. */
    const setPaths = new Set<string>();
    /**
     * The subset a comparison will actually open.
     *
     * **Two sets rather than one, because the two questions have different answers for a set over
     * {@link DOCUMENT_SET_MEMBER_LIMIT}.** Such a document is reported as one unread row, so none of
     * its bytes are worth reading - but its members are still not standalone files, and leaving them
     * out of `setPaths` put them back into the rename pairing and into the read plan. Both read them
     * in full, out of the one shared {@link DIFF_TOTAL_BYTE_BUDGET}, and `workingSetEntry` then threw
     * every byte away - so one large story the author never touched could push documents they DID
     * touch out of the plan and flip `complete` to false, with the reason nowhere on screen.
     */
    const plannedSetPaths = new Set<string>();
    for (const unit of units) {
        if (unit.kind !== "set") continue;
        const members = documentSetPathsAmong(unit.spec, unit.key, listing);
        setFiles.set(unit.path, members);
        for (const path of members) setPaths.add(path);
        if (members.length <= DOCUMENT_SET_MEMBER_LIMIT) {
            for (const path of members) plannedSetPaths.add(path);
        }
    }

    // Renames are settled before anything else is planned, so a file that only moved is never
    // read a second time by the plan below - the same order `diffRevisions` takes. **A set's
    // members are held out of it**: a member that moved inside its own document is a change to
    // that document, and pairing it would put a per-file "moved" row beside the document's row.
    const pairable = files.filter((file) => !setPaths.has(file.path));
    const pairing = head ? await pairRenames(source, head, pairable, recorded, working) : NOTHING_PAIRED;
    const paired = new Set([...pairing.moves.keys(), ...pairing.moves.values()]);

    const plan: string[] = [];
    // What the pairing already spent comes out of the same allowance, so one comparison reads
    // DIFF_TOTAL_BYTE_BUDGET whoever spends it. A candidate that failed to pair therefore leaves
    // less for the documents after it, which is the honest accounting: those bytes were read.
    let budget = DIFF_TOTAL_BYTE_BUDGET - pairing.spent;
    let complete = true;
    const wantRead = (path: string): number => {
        const file = changedFile.get(path);
        const before = file?.kind === "added" ? undefined : recorded.get(file?.was ?? path);
        // An unchanged member is the same file on both sides, so its recorded size is its working
        // size and no `stat` is owed for it.
        const after = file ? working.get(path)?.size ?? 0 : before?.size ?? 0;
        return planPathRead(path, before?.size ?? 0, after, classOf(path));
    };
    for (const path of [...files.filter((file) => !setPaths.has(file.path)).map((file) => file.path), ...plannedSetPaths]) {
        if (paired.has(path)) continue;
        const wanted = wantRead(path);
        if (wanted === 0) continue;
        if (wanted > budget) {
            complete = false;
            continue;
        }
        budget -= wanted;
        plan.push(path);
    }
    const planned = new Set(plan);

    // One batched read for the whole recorded side, before the per-file working reads: the
    // first read of a revision on a project with a remote goes to the network, and asking per
    // path would pay that once per document. Paths the pairing already pulled are left out of
    // it and taken from what it kept.
    const recordedPaths = [
        ...files
            .filter((file) => !setPaths.has(file.path))
            .filter((file) => planned.has(file.path) && file.kind !== "added" && !pairing.recorded.has(file.was))
            .map((file) => file.was),
        // **At the path itself, not under `was`.** A moved file's recorded bytes belong to its OLD
        // name, and inside a set that old name is a member of the same document in its own right -
        // so it is fetched by its own entry here, and the new name has no recorded side at all.
        // Reading `was` under the new name would give the destination a base it never had, and the
        // rename would then compare as no change.
        ...[...plannedSetPaths].filter((path) => planned.has(path) && recorded.has(path)),
    ];
    let recordedBytes: ReadonlyMap<string, Buffer | null> = new Map();
    let readFailure: string | null = null;
    if (head && recordedPaths.length > 0) {
        try {
            recordedBytes = await source.readAt(head, recordedPaths);
        } catch (error) {
            // The tree listed fine and only the blobs are unreachable - the measured case being
            // content written by an online commit, which the writing process cannot fetch back
            // (docs/version-control.md §4.29). The sizes are still true, so the files that
            // needed no bytes keep their proper rows and only the planned ones go unread.
            readFailure = messageOf(error);
            options.onDegrade?.(`could not read version ${head}: ${readFailure}`);
            complete = false;
        }
    }

    const documents: DocumentDiffEntry[] = [];
    for (const unit of units) {
        if (unit.kind === "set") {
            const setMembers = setFiles.get(unit.path) ?? [];
            if (setMembers.length === 0) {
                // Neither side holds a single file of it - the set-shaped version of the directory
                // case: a path that matched a member pattern without being a file is not a document.
                continue;
            }
            documents.push(await workingSetEntry({
                unit,
                files: setMembers,
                changedFile,
                recorded,
                planned,
                recordedBytes,
                pairing,
                source,
                readFailure,
                limit,
                onDegrade: options.onDegrade,
            }));
            continue;
        }
        const file = changedFile.get(unit.path);
        if (!file) {
            continue;
        }
        const before = file.kind === "added" ? undefined : recorded.get(file.was);
        const after = working.get(file.path) ?? undefined;
        if (!before && !after) {
            // Deleted between the scan and this read, and never recorded either: there is
            // nothing on either side to describe.
            continue;
        }
        // The removal half of a rename; the pair is reported once, on the path it moved to.
        if (!pairing.moves.has(file.path) && paired.has(file.path)) {
            continue;
        }
        const spec = specForDocumentPath(file.path);
        const documentKind = spec ? { documentKind: spec.kind } : {};
        // Settled once for every branch below, off `classifyFiles` - which probed the header of
        // every path whose name said nothing, so a content-store asset is placed here rather than
        // being reported as `unknown` to whatever draws it.
        const contentClass = classOf(file.path);

        const movedFrom = pairing.moves.get(file.path);
        if (movedFrom !== undefined) {
            documents.push({
                path: file.path,
                kind: "moved",
                ...documentKind,
                contentClass,
                diff: {
                    changes: [{ path: [], kind: "moved", label: { key: LABEL_MOVED, params: { from: movedFrom } } }],
                    complete: true,
                    total: 1,
                    tier: "opaque",
                },
            });
            continue;
        }

        if (planned.has(file.path)) {
            if (readFailure) {
                documents.push({
                    path: file.path,
                    kind: file.kind,
                    ...documentKind,
                    contentClass,
                    diff: unreadDocumentDiff(file.kind),
                });
                continue;
            }
            const base = before ? pairing.recorded.get(file.was) ?? recordedBytes.get(file.was) ?? null : null;
            const bytes = after ? await bytesOnDisk(source, pairing, file.path) : null;
            if (!base && !bytes) {
                continue;
            }
            if (differsInStampsOnly(file.path, base, bytes, spec)) {
                continue;
            }
            /**
             * The class again, now that there are bytes - which for a DELETION is the only chance
             * there is.
             *
             * `classifyFiles` cannot place a removal: the probe it uses is a positioned read of
             * the working file, and the file is gone. So an asset deleted out of the content
             * store, where the path carries no extension, reached the renderer as `unknown` and
             * was drawn as the sentence "removed, 58.7 KB" - with no picture of what went, which
             * is the one thing worth seeing about a deletion.
             *
             * **This costs no read.** Both buffers are the ones the plan already paid for, and
             * every ceiling that decided whether to pay is untouched: a path over them arrives
             * here with nothing in hand and stays `unknown`, which is the honest answer for a
             * file nobody opened. The recorded side deliberately gets no probe of its own - the
             * backend has no ranged fetch, so a header from a revision costs the whole blob, and
             * sniffing one would be a read this comparison had already decided against.
             */
            const readClass = classOfReadSides(file.path, bytes, base, contentClass);
            documents.push({
                path: file.path,
                kind: file.kind,
                ...documentKind,
                contentClass: readClass,
                diff: diffDocumentBytes(
                    { path: file.path, base, head: bytes, spec, contentClass: readClass },
                    { limit, onDegrade: options.onDegrade },
                ),
            });
            continue;
        }

        documents.push({
            path: file.path,
            kind: file.kind,
            ...documentKind,
            contentClass,
            diff: diffDocumentContent(
                { path: file.path, base: sideOf(before), head: sideOf(after), contentClass },
                { limit, onDegrade: options.onDegrade },
            ),
        });
    }

    return {
        ...(head ? { head } : {}),
        documents,
        pathCount: documents.length,
        complete,
        readFailure,
    };
}

/**
 * What each changed file is, by name where the name says something and by header where it does not.
 *
 * **Only the paths whose name answered `unknown` are probed**, which is the cheap half of a
 * useful trade: a project's documents and its properly named assets cost nothing here, and the
 * ones that do cost something are Studio's own content store, where the answer is worth having
 * for every single file. The probe is {@link CONTENT_CLASS_SNIFF_BYTES} long whatever the file
 * is, so a 200 MB video costs the same as a 2 KB icon.
 *
 * A deleted file is skipped rather than probed: there is nothing on disk to probe, and the
 * recorded side has no ranged fetch, so a header from a revision would cost the whole blob. Its
 * class stays whatever its name said until the loop in {@link diffWorkingTree} reaches it with the
 * recorded bytes the plan already pulled, where `classOfReadSides` places it for nothing. Over the
 * ceilings that decide whether to pull them, nothing is in hand and the class stays `unknown`.
 *
 * The probe result is deliberately NOT kept as a provider's header. A provider wants kilobytes
 * and gets them from a whole-file read the plan already paid for; passing it a few dozen bytes
 * instead would have it answer from a truncated header, which is how a comparison reports a
 * dimension that is not the file's.
 */
async function classifyFiles(
    source: WorkingTreeDiffSource,
    files: readonly WorkingFile[],
    working: ReadonlyMap<string, { size: number } | null>,
): Promise<Map<string, ContentClass>> {
    const classes = new Map<string, ContentClass>();
    for (const file of files) {
        const named = contentClassOf(file.path);
        if (named !== "unknown" || !working.get(file.path)) {
            classes.set(file.path, named);
            continue;
        }
        const head = await source.readWorkingHead(file.path, CONTENT_CLASS_SNIFF_BYTES);
        classes.set(file.path, resolveContentClass(file.path, head));
    }
    return classes;
}

/** What one pass of rename pairing decided, and what it read on the way. */
interface RenamePairing {
    /** Added path -> the removed path holding the same bytes. */
    readonly moves: ReadonlyMap<string, string>;
    /** Bytes read while deciding, whether or not the candidate turned out to be a rename. */
    readonly spent: number;
    /** What was pulled, so the comparison after this does not pull any of it again. */
    readonly recorded: ReadonlyMap<string, Buffer | null>;
    readonly working: ReadonlyMap<string, Buffer | null>;
}

const NOTHING_PAIRED: RenamePairing = {
    moves: new Map(),
    spent: 0,
    recorded: new Map(),
    working: new Map(),
};

/**
 * Which removals and additions are the same file under two names.
 *
 * The three steps are set out at the top of this module. What is worth adding here is what each
 * one is allowed to conclude:
 *
 *  - **A size can only rule a pair OUT.** Two files of different lengths are certainly not the
 *    same bytes; two of the same length are nothing more than worth looking at. Every candidate
 *    that survives step one is still read.
 *  - **A `copied` entry is not a candidate.** The backend says a copy's source is still on disk,
 *    so there is no removal it could be paired with, and overriding that with a guess of our own
 *    would turn a copy into a move - the one reading under which the original is gone.
 *  - **Declining to pair is not an incomplete comparison.** A candidate over the ceiling, or one
 *    the budget ran out on, is reported as the addition and the removal it arrived as. Both rows
 *    are true; `complete` is about a document nobody could describe, which is a different claim.
 *
 * **Ambiguity is resolved by sorting, exactly as `pairMoves` does it.** Several files really can
 * hold identical bytes at one size, and nothing anywhere says which removal became which
 * addition. Both lists are walked in path order and paired greedily, and each removal is
 * consumed once - arbitrary, but the same arbitrary answer on every run, which is what stops a
 * change list from reshuffling between two looks at the same working tree. The comparisons are
 * quadratic within one size, the reads are not: every candidate is read once and the pairing is
 * `Buffer.equals` over what is already in memory.
 */
async function pairRenames(
    source: WorkingTreeDiffSource,
    head: RevisionId,
    files: readonly WorkingFile[],
    recorded: ReadonlyMap<string, RevisionEntry>,
    working: ReadonlyMap<string, { size: number } | null>,
): Promise<RenamePairing> {
    const removals = new Map<number, { path: string; was: string }[]>();
    const additions = new Map<number, string[]>();
    for (const file of files) {
        if (file.kind === "removed") {
            const entry = recorded.get(file.was);
            if (entry) {
                push(removals, entry.size, { path: file.path, was: file.was });
            }
        } else if (file.reported === "added") {
            const stat = working.get(file.path);
            if (stat) {
                push(additions, stat.size, file.path);
            }
        }
    }

    // Steps one and two, and after this line nothing is decided without reading. Ascending, so
    // a budget that runs out takes the most expensive groups rather than whichever ones the
    // status happened to name first.
    const candidates = [...removals.keys()]
        // `size > 0` for the reason `probesMatch` excludes it on the other side: two empty files
        // do have the same bytes, and emptiness is still not evidence that one became the other,
        // so a pairing among them would be decided by path order and shown as a fact.
        .filter((size) => size > 0 && additions.has(size) && size <= DIFF_MOVE_CONFIRM_BYTE_CEILING)
        .sort((a, b) => a - b);

    let spent = 0;
    const sizes: number[] = [];
    for (const size of candidates) {
        const cost = size * (removals.get(size)!.length + additions.get(size)!.length);
        if (spent + cost > DIFF_TOTAL_BYTE_BUDGET) continue;
        spent += cost;
        sizes.push(size);
    }
    if (sizes.length === 0) {
        return NOTHING_PAIRED;
    }

    let recordedBytes: ReadonlyMap<string, Buffer | null>;
    try {
        // One call for every candidate at once, for the same reason the plan's read is batched.
        recordedBytes = await source.readAt(head, sizes.flatMap((size) => removals.get(size)!.map((one) => one.was)));
    } catch {
        // Nothing can be paired, and that is all this failure means here: the comparison's own
        // read of the same revision is still to come and is where it gets reported (§4.29).
        return NOTHING_PAIRED;
    }

    const workingBytes = new Map<string, Buffer | null>();
    for (const size of sizes) {
        for (const path of additions.get(size)!) {
            workingBytes.set(path, await source.readWorking(path));
        }
    }

    const moves = new Map<string, string>();
    for (const size of sizes) {
        const pool = [...removals.get(size)!];
        for (const path of additions.get(size)!) {
            const bytes = workingBytes.get(path);
            if (!bytes) continue;
            const index = pool.findIndex((one) => recordedBytes.get(one.was)?.equals(bytes) === true);
            if (index < 0) continue;
            moves.set(path, pool[index].path);
            pool.splice(index, 1);
        }
    }
    return { moves, spent, recorded: recordedBytes, working: workingBytes };
}

function push<K, V>(into: Map<K, V[]>, key: K, value: V): void {
    const existing = into.get(key);
    if (existing) {
        existing.push(value);
    } else {
        into.set(key, [value]);
    }
}

/**
 * A working file's bytes, from the pairing if it already pulled them.
 *
 * `has` rather than a `??`, because the pairing records a file that vanished under it as `null`
 * and that is an answer - asking the disk again would only get the same one.
 */
async function bytesOnDisk(
    source: WorkingTreeDiffSource,
    pairing: RenamePairing,
    path: string,
): Promise<Buffer | null> {
    return pairing.working.has(path) ? pairing.working.get(path) ?? null : source.readWorking(path);
}

/**
 * One side as the content step sees it.
 *
 * The working side carries a size and no address - nothing on disk has one - so a working file
 * never satisfies {@link import("./contentDiff").probesMatch}, which is exactly right: a length
 * is not evidence, and {@link pairRenames} is the only thing here allowed to say two files hold
 * the same bytes, having read them both.
 */
function sideOf(entry: { size: number; hash?: string } | undefined): ContentSide | null {
    return entry ? { probe: { size: entry.size, ...(entry.hash ? { hash: entry.hash } : {}) } } : null;
}

interface WorkingSetEntryRequest {
    readonly unit: Extract<DocumentUnit, { kind: "set" }>;
    /** Every file of the set on either side - what has to be read to assemble it. */
    readonly files: readonly string[];
    readonly changedFile: ReadonlyMap<string, WorkingFile>;
    readonly recorded: ReadonlyMap<string, RevisionEntry>;
    readonly planned: ReadonlySet<string>;
    readonly recordedBytes: ReadonlyMap<string, Buffer | null>;
    readonly pairing: RenamePairing;
    readonly source: WorkingTreeDiffSource;
    readonly readFailure: string | null;
    readonly limit: number;
    readonly onDegrade?: (reason: string) => void;
}

/**
 * One row for one document the author is part-way through editing, stored as several files.
 *
 * `diffRevisions` has the same function next door and the two differ in one thing only: the newer
 * side here is the disk, so a member that `status` did not name is read off it with the recorded
 * bytes rather than being stat'd first. That is sound because `status` lists everything that
 * differs - a file it does not name holds exactly what the revision holds - and it is what keeps a
 * five-hundred-scene story from costing five hundred `stat` calls on every look at the Changes tab.
 *
 * All or nothing, for `setEntry`'s reason: a whole-document `diff` cannot be run with one member
 * missing, and running it anyway would report the author's scene as deleted.
 */
async function workingSetEntry(request: WorkingSetEntryRequest): Promise<DocumentDiffEntry> {
    const { unit, files, changedFile, recorded } = request;
    const changed = changedFile.get(unit.path);
    const kind: DocumentChangeKind = changed && changed.kind !== "changed"
        ? changed.kind
        : recorded.has(unit.path) ? "changed" : "added";
    const common = {
        path: unit.path,
        kind,
        documentKind: unit.spec.kind,
        members: unit.paths,
        contentClass: contentClassOf(unit.path),
    };

    if (files.length > DOCUMENT_SET_MEMBER_LIMIT) {
        request.onDegrade?.(
            `${unit.path} is one document made of ${files.length} files, over the ${DOCUMENT_SET_MEMBER_LIMIT}`
            + " a comparison will assemble, so it is listed without being read",
        );
        return { ...common, diff: unreadDocumentDiff(kind) };
    }
    if (request.readFailure) {
        return { ...common, diff: unreadDocumentDiff(kind) };
    }
    const unplanned = files.filter((path) => !request.planned.has(path));
    if (unplanned.length > 0) {
        request.onDegrade?.(
            `${unit.path} could not be assembled because ${unplanned.length} of its ${files.length} files`
            + " were outside the read budget, so it is listed without being read",
        );
        return { ...common, diff: unreadDocumentDiff(kind) };
    }

    // **Where an explicit move left its source.** Lore reports a move as ONE entry, at the
    // destination (§4.18 names the other spelling, delete+add, which arrives as two entries and is
    // handled by the two of them being ordinary members). So the source path is in the recorded
    // tree and in no status entry at all - which is, from `changedFile` alone, indistinguishable
    // from a member nobody touched. Read as untouched it would go onto the working side too, the
    // destination would borrow its bytes for a base it never had, both sides would come out
    // identical, and a renamed scene would report NO CHANGES AT ALL.
    const movedAway = new Set(
        [...changedFile.values()]
            .filter((entry) => entry.kind === "moved" && entry.was !== entry.path)
            .map((entry) => entry.was),
    );

    const base = new Map<string, Buffer>();
    const head = new Map<string, Buffer>();
    for (const path of files) {
        const file = changedFile.get(path);
        // What the recorded side holds AT THIS PATH. An addition has nothing there, and neither has
        // the destination of a move: its recorded bytes live under the source name, which is a
        // member of this same document and gets its own turn in this loop.
        const recordedSide = file?.kind === "added" || file?.kind === "moved" || !recorded.has(path)
            ? null
            : request.pairing.recorded.get(path) ?? request.recordedBytes.get(path) ?? null;
        if (recordedSide) {
            base.set(path, recordedSide);
        }
        if (!file) {
            // Not in `status`: either untouched - the disk holds the recorded bytes, and reading it
            // again would answer the same thing at the price of a syscall per member - or the
            // source of a move, which is not on disk under this name any more.
            if (recordedSide && !movedAway.has(path)) head.set(path, recordedSide);
            continue;
        }
        if (file.kind === "removed") {
            continue;
        }
        const bytes = await bytesOnDisk(request.source, request.pairing, path);
        if (bytes) {
            head.set(path, bytes);
        }
    }

    return {
        ...common,
        diff: diffDocumentSet(
            {
                path: unit.path,
                spec: unit.spec,
                key: unit.key,
                base: base.size > 0 ? { parts: base } : null,
                head: head.size > 0 ? { parts: head } : null,
            },
            { limit: request.limit, onDegrade: request.onDegrade },
        ),
    };
}

/**
 * A document that changed and was deliberately not read.
 *
 * `unit` is passed where the caller has already folded - the only way this can name the kind of a
 * document nothing has been read of, since for a set the manifest path alone says nothing.
 */
function unreadEntry(path: string, kind: DocumentChangeKind, unit?: DocumentUnit): DocumentDiffEntry {
    const spec = unit?.kind === "set" ? unit.spec : specForDocumentPath(path);
    return {
        path,
        kind,
        ...(unit?.kind === "set" ? { members: unit.paths } : {}),
        ...(spec ? { documentKind: spec.kind } : {}),
        // The name only: this is the path a comparison takes before anything has been classified.
        contentClass: contentClassOf(path),
        diff: unreadDocumentDiff(kind),
    };
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
