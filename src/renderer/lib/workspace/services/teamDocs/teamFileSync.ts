import {
    ASSET_CONTENT_ROOT,
    isProjectDocumentPath,
    isTeamFilePath,
    isWholeFilePath,
    type TeamFileContent,
} from "@shared/authority/project";
import { REMOTE_ASSET_MAX_BYTES } from "@shared/constants/remoteAsset";
import { TEAM_DOC_INTENT_LIMIT } from "@shared/types/team";
import { foldPath } from "@shared/vcs/workingSet";
import { isValidAssetStorageId, splitAssetStorageId } from "@shared/utils/assetStorageId";
import { unsharedName, type TeamUnsharedFile } from "./teamFileNames";

/**
 * The files of a team project that have no finer operations, kept in step with the server whole.
 *
 * Every document the server applies operations to travels as those operations. Everything else the
 * project keeps - the project file, story animations, the save schema, presets, whatever a later
 * Studio adds - is written by its editor exactly as in a personal project, and this notices the
 * write and sends the file whole (`put-file`), stamped with the seq this window stood at. Somebody
 * who wrote the same file after that gets their version kept and this one refused, which is
 * reported with the author's bytes so nothing is lost. A file somebody else put arrives as an
 * effect and is written here, and the editors re-read it.
 *
 * Offline it is the same thing with a longer gap: every file of the project - the documents too -
 * is compared on reconnecting with what it was when the connection went, and what changed is sent
 * whole with the seq it was based on. (Stories never travel whole: their rows are replayed.)
 *
 * This module is the bookkeeping - what this window and the server last agreed each file was, and
 * what differs - over ports, so it runs in a test without a disk.
 */

/** What a window needs from the world to keep files in step. Paths are project-relative. */
export type TeamFilePorts = {
    /**
     * Every file on disk under the project that `scope` admits: `whole` is the files that only
     * travel whole; `all` adds the documents and the asset files (for an offline replay).
     */
    list(scope: "whole" | "all"): Promise<string[]>;
    read(path: string): Promise<Uint8Array | null>;
    write(path: string, bytes: Uint8Array): Promise<void>;
    remove(path: string): Promise<void>;
    /** Put everything the editors owe the disk on it, so a re-read loses nothing. */
    flush(): Promise<void>;
    /** Every editor re-reads what it owns from disk. */
    reload(): Promise<void>;
    /** SHA-256, lowercase hex. */
    digest(bytes: Uint8Array): Promise<string>;
    /** Send a file's bytes up to the server's blob store. Null when it would not take them. */
    offer(path: string, bytes: Uint8Array): Promise<{ transferId: string; digest: string; size: number } | null>;
    /** Bring a file's bytes down from the server's blob store. Null when they cannot be had. */
    collect(path: string, transfer: { transferId: string; digest: string; size: number }): Promise<Uint8Array | null>;
    /** The content files the project's asset records name and its folder does not have. */
    missingAssets?(): Promise<string[]>;
    /**
     * Put bytes aside under a name, outside everything the project shares, and read them back.
     * For an asset's content the author replaced and the project has not taken: the file itself
     * goes on following the project. A disk that keeps nothing aside answers null for every name.
     */
    keepAside?(name: string, bytes: Uint8Array): Promise<void>;
    readAside?(name: string): Promise<Uint8Array | null>;
    /** Let go of everything put aside but what is under these names. */
    sweepAside?(keep: ReadonlySet<string>): Promise<void>;
    /** Be told of every write this window makes to a project file. */
    observe(listener: (path: string) => void): () => void;
};

/** A file's content as the server holds or sends it, decoded; null for no file. */
export type TeamFileBytes = Uint8Array | null;

/**
 * Whether a transfer's id is one a transfer can have: letters, digits, `-` and `_`.
 *
 * This window mints a UUID for each of its own. One that arrives is another machine's to choose,
 * and it ends up in the name of a file on this one - the scratch file a transfer is brought down
 * into - so it is held to a shape that cannot be more than one path segment, or a name the
 * filesystem keeps for something else.
 */
export function isTransferId(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

/** One file whose content differs from what this window and the server last agreed. */
export type TeamFileChange = {
    path: string;
    bytes: TeamFileBytes;
    /**
     * On an asset's content file: the digest its record states for these bytes, where one does. What
     * is agreed of the file once it is sent, since nothing else here reads an asset's bytes to know them.
     */
    recorded?: string;
    /**
     * On a file put under a new spelling of its name: the spelling it was agreed under. That one's
     * removal is the change just before this one, and this one is not sent unless it landed - see
     * {@link surveySince}.
     */
    respells?: string;
};

/**
 * The most a file the server holds itself - a document, or a file small enough to travel inline -
 * may come to when it is read a chunk at a time.
 *
 * ⚠ **A backstop, and deliberately not one of the inline limits below.** Those bound what this side
 * sends inline; how large a file a server goes on holding whole, rather than naming by its digest,
 * is the server's own figure and is written nowhere in this tree, so a ceiling taken from them
 * could leave a project that cannot be opened. This is {@link REMOTE_ASSET_MAX_BYTES} instead, the
 * most Studio takes from another machine as one file anywhere else, and far past any document a
 * Studio can parse. The working bound is the size the server announced: see {@link ChunkedFile}.
 */
export const TEAM_FILE_READ_LIMIT = REMOTE_ASSET_MAX_BYTES;

/**
 * One file as it arrives from the server a chunk at a time, held to what was announced for it.
 *
 * Every answer carries the chunk and the size of the whole file. The loops that read one used to
 * take the size afresh from each answer and stop when the bytes reached it - so a server that kept
 * raising it was read for as long as it cared to send, into memory, and a chunk longer than the
 * file was kept whole. Here the first answer's size is the file's: it may not pass `limit`, no later
 * answer may state another, and no chunk may take the total past it.
 */
export class ChunkedFile {
    private readonly chunks: Uint8Array[] = [];
    private total = 0;
    private size: number | null = null;

    /** `limit`: the most this file may come to - a size somebody already stated, or the ceiling. */
    public constructor(private readonly limit: number = TEAM_FILE_READ_LIMIT) {}

    /** Where the next chunk starts. */
    public get offset(): number {
        return this.total;
    }

    /**
     * Take one answer: its chunk, and the size it announced for the whole file. `more` asks for the
     * chunk at {@link offset}, `whole` is the end of the file, and `refused` is a file that is not
     * the one announced, of which nothing is to be kept.
     */
    public take(announced: number | undefined, bytes: Uint8Array): "more" | "whole" | "refused" {
        if (this.size === null) {
            // An answer that states no size is the whole file, as it always was.
            const size = announced ?? bytes.length;
            if (!Number.isSafeInteger(size) || size < 0 || size > this.limit) return "refused";
            this.size = size;
        } else if (announced !== undefined && announced !== this.size) {
            return "refused";
        }
        this.total += bytes.length;
        if (this.total > this.size) return "refused";
        this.chunks.push(bytes);
        // An empty chunk ends a file early, as it always did: a server with no more to give.
        return this.total === this.size || bytes.length === 0 ? "whole" : "more";
    }

    public bytes(): Uint8Array {
        const out = new Uint8Array(this.total);
        let at = 0;
        for (const chunk of this.chunks) {
            out.set(chunk, at);
            at += chunk.length;
        }
        return out;
    }
}

/**
 * An asset file's entry in a manifest when nothing says what its bytes are: it is there, and that is
 * all that is known. Held against any other entry it is taken as the same file.
 *
 * ❗ **An asset's content is named by the asset's id, not by its bytes.** Replacing an image, or
 * saving a text asset, writes new bytes at the same path, so "it is there" told a replaced file
 * from nothing: one replaced offline was never sent. Its record states its digest
 * ({@link recordedDigests}), and that is its entry wherever a record does. This entry is what is
 * left for the rest - a file no record names, a model's folder of files, a record without a digest -
 * and what a Studio from before this one wrote for every asset file there was.
 */
export const PRESENT = "*";

/** The largest text a file travels inline as; larger, or binary past {@link INLINE_BINARY}, goes as a transfer. */
const INLINE_TEXT = 64 * 1024;
const INLINE_BINARY = 48 * 1024;
/** And the most that text may come to once written as JSON, which is how an edit is measured: quotes and line ends grow. */
const INLINE_TEXT_AS_JSON = TEAM_DOC_INTENT_LIMIT - 8 * 1024;

/** Whether a path is one of the asset library's content files. */
export function isAssetContentPath(path: string): boolean {
    return path.startsWith(`${ASSET_CONTENT_ROOT}/`);
}

/** Whether a path is one asset type's records (`assets/assets.metadata.<type>.json`). */
export function isAssetMetadataPath(path: string): boolean {
    return /^assets\/assets\.metadata\.[^/]+\.json$/.test(path);
}

/**
 * The digest each record of one asset type's records states for its asset's content, by the path
 * of that content file. Nothing for a record that states none, for a model (whose content is a
 * folder, and whose digest is of the folder's listing), or for bytes that are not such records.
 */
export function recordedDigests(shard: Uint8Array): Map<string, string> {
    const out = new Map<string, string>();
    let records: unknown;
    try {
        records = JSON.parse(new TextDecoder().decode(shard));
    } catch {
        return out;
    }
    if (typeof records !== "object" || records === null || Array.isArray(records)) return out;
    for (const [id, record] of Object.entries(records)) {
        if (!isValidAssetStorageId(id) || typeof record !== "object" || record === null) continue;
        const { hash, type } = record as { hash?: unknown; type?: unknown };
        if (typeof hash !== "string" || hash === "" || hash === PRESENT || type === "model") continue;
        out.set(`${ASSET_CONTENT_ROOT}/${splitAssetStorageId(id).join("/")}`, hash);
    }
    return out;
}

/**
 * Asset records as `mine` has them, except for the assets whose content files are `files`: each of
 * those as `theirs` has it, or not at all where `theirs` does not. Null when `mine` is not records.
 *
 * For records that are to stand over the project's while some of the bytes they describe cannot be
 * had any more: a record of bytes nobody holds is worse than the record the project already has.
 */
export function recordsKeeping(mine: Uint8Array, theirs: Uint8Array | null, files: ReadonlySet<string>): Uint8Array | null {
    const read = (bytes: Uint8Array | null): Record<string, unknown> | null => {
        if (bytes === null) return {};
        try {
            const records: unknown = JSON.parse(new TextDecoder().decode(bytes));
            return typeof records === "object" && records !== null && !Array.isArray(records) ? records as Record<string, unknown> : null;
        } catch {
            return null;
        }
    };
    const kept = read(mine);
    const from = read(theirs) ?? {};
    if (kept === null) return null;
    // Rebuilt rather than edited in place, so that no id - `__proto__` among them - is assigned through.
    const out = new Map<string, unknown>();
    for (const [id, record] of Object.entries(kept)) {
        const file = isValidAssetStorageId(id) ? `${ASSET_CONTENT_ROOT}/${splitAssetStorageId(id).join("/")}` : null;
        if (file === null || !files.has(file)) out.set(id, record);
        else if (Object.hasOwn(from, id)) out.set(id, from[id]);
    }
    return new TextEncoder().encode(JSON.stringify(Object.fromEntries(out)));
}

/**
 * Whether a path is an asset section's row order (`assets/assets.order.<category>.json`).
 *
 * ❗ **A hint, never a record of what is there**: which assets a section holds is decided by its
 * metadata alone, and an id the order does not mention is appended (`reconcileAssetOrder`). So when
 * two people import at once and the server keeps the other one's order, nothing is lost by taking
 * theirs - and reporting it as an edit that "could not be applied" only alarms the author about a
 * file they never edited. Every import rewrites it, so this collided on nearly every simultaneous one.
 */
export function isAssetOrderPath(path: string): boolean {
    return /^assets\/assets\.order\.[a-z]+\.json$/.test(path);
}

/** Whether an offline replay sends a path whole: any shared file but the stories (rows) and the comments. */
export function isReplayedWhole(path: string): boolean {
    return isTeamFilePath(path);
}

/**
 * Read every file `scope` admits and answer its digest, by path. Asset content files are not read:
 * each answers the digest its record states, or {@link PRESENT} where none does.
 */
export async function manifestOf(ports: TeamFilePorts, scope: "whole" | "all"): Promise<Map<string, string>> {
    return (await look(ports, scope)).manifest;
}

/**
 * One walk of the project folder: the digest of every file `scope` admits, and every file it found
 * that is not shared because of what it is called (see `unsharedName`).
 */
async function look(ports: TeamFilePorts, scope: "whole" | "all"): Promise<{ manifest: Map<string, string>; unshared: TeamUnsharedFile[] }> {
    const manifest = new Map<string, string>();
    const unshared: TeamUnsharedFile[] = [];
    const recorded = new Map<string, string>();
    for (const path of await ports.list(scope)) {
        if (scope === "whole" ? !isWholeFilePath(path) : !isReplayedWhole(path)) {
            // Left out of what is compared, and so never sent. Most of what is left out travels
            // another way; a file left out for its name travels no way at all, which is said.
            const fault = unsharedName(path);
            if (fault !== null) unshared.push({ path, ...fault });
            continue;
        }
        if (isAssetContentPath(path)) {
            manifest.set(path, PRESENT);
            continue;
        }
        const bytes = await ports.read(path);
        if (bytes === null) continue;
        manifest.set(path, await ports.digest(bytes));
        if (isAssetMetadataPath(path)) {
            for (const [file, digest] of recordedDigests(bytes)) recorded.set(file, digest);
        }
    }
    // In place, so the files stay in the order the folder listed them.
    for (const [file, digest] of recorded) {
        if (manifest.get(file) === PRESENT) manifest.set(file, digest);
    }
    return { manifest, unshared };
}

/** What one look at the project folder found, held against what was agreed. */
export type TeamFileSurvey = {
    /** What differs from what was agreed, in the order it is to be sent. */
    changes: TeamFileChange[];
    /** Files that are in the folder and are not sent, each with the reason. */
    unshared: TeamUnsharedFile[];
    /**
     * Agreed files this disk keeps no file of their own for: each by its path, with the spelling the
     * folder lists the one file under. Not removed - see {@link surveySince} - and no longer this
     * window's to compare.
     */
    merged: Map<string, string>;
    /**
     * Files of their own in the folder that are not sent: each a second spelling made beside a file
     * the project shares, on a disk that tells the two apart. Also in {@link unshared}, with the reason.
     *
     * ❗ **Not sent is not the same as not there.** Such a file is in no change, so nothing that
     * keeps "what was written here and has not gone out" keeps it, and it is in the folder, so
     * whatever brings the folder to a version removes it. It is this machine's only copy: whoever
     * replaces the folder leaves it where it is.
     */
    heldBack: string[];
};

/**
 * Another spelling of `path` among `paths`: one that a disk which ignores case and form keeps as the
 * same file (`Scripts/INTRO.ts` beside `scripts/intro.ts`, an accented letter composed and not).
 */
export function otherSpelling(paths: Iterable<string>, path: string): string | undefined {
    const key = foldPath(path);
    for (const other of paths) {
        if (other !== path && foldPath(other) === key) return other;
    }
    return undefined;
}

/** Whether two paths are in the same folder, spelled the same way: they differ in the file's own name at most. */
export function inSameFolder(a: string, b: string): boolean {
    return a.slice(0, a.lastIndexOf("/") + 1) === b.slice(0, b.lastIndexOf("/") + 1);
}

/** A file's own name: the last part of its path. */
export function nameOf(path: string): string {
    return path.slice(path.lastIndexOf("/") + 1);
}

/** Paths by the name a disk that ignores case and form knows them by. */
function bySpelling(paths: Iterable<string>): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const path of paths) {
        const key = foldPath(path);
        const held = out.get(key);
        if (held === undefined) out.set(key, [path]);
        else held.push(path);
    }
    return out;
}

/**
 * What differs between `reference` (what was agreed) and the disk now: files written, made, or
 * removed. A removed asset file is not a change - asset files go when nothing names them, which the
 * asset records say - and neither is an unchanged one, nor one whose bytes either side cannot say
 * ({@link PRESENT}).
 */
export async function changesSince(
    ports: TeamFilePorts,
    reference: ReadonlyMap<string, string>,
    scope: "whole" | "all",
): Promise<TeamFileChange[]> {
    return (await surveySince(ports, reference, scope)).changes;
}

/**
 * {@link changesSince}, with what the same walk of the folder found that will not be sent at all.
 * Whoever sends the changes is who can tell the author about the rest: it is the only place the
 * folder is read with the question "what of this goes to the team" in hand.
 *
 * ❗ **A project shares one spelling of a file, and two spellings are never read as one file removed.**
 * A server from before it refused a second spelling can hold `scripts/intro.ts` and
 * `Scripts/INTRO.ts`. On Linux those are two files; on Windows and macOS the folder has one, listed
 * under one name. Held against "two were agreed", the one name that is not listed looked removed, its
 * removal was sent, and applying that removal here deleted the one file - whose own removal was sent
 * next. The file was gone for everybody. So:
 *
 * - an agreed path that is not listed, while another agreed spelling of it is and the disk answers
 *   for both, is not removed: it is reported ({@link TeamFileSurvey.merged}) and left to the server;
 * - a new file that is a second spelling of one still in the folder (which only a disk that tells
 *   the two apart can hold) is not sent: every teammate on a disk that does not would write it over
 *   the first. It is reported as not shared.
 *
 * Spellings are compared as `foldPath` compares them: case, and the composed and decomposed forms
 * of a letter, which are one name on macOS.
 *
 * ❗ **A file given another spelling of its name is removed under the old one before it is put under
 * the new.** `intro.ts` renamed `Intro.ts` is one agreed path that is not listed and one listed path
 * that is not agreed. Sent new name first, the server - which holds one spelling of a file - refuses
 * the put while the old name stands, and the look after it sends the same again: the rename never
 * arrived, and nothing behind it in the list did either. So the two are one change in two steps,
 * old name first, and the put says which removal it waits for ({@link TeamFileChange.respells}).
 *
 * ❗ **Where only a folder on the way is spelled another way, and the disk answers for the agreed
 * path, nothing was renamed that can be sent.** A folder keeps the name it was made with for as long
 * as it exists, and nothing here renames one: files a teammate put under `Scripts/` land in this
 * disk's `scripts/` and are listed there. Read as a rename, that listing was sent back, landed in the
 * teammate's `Scripts/` the same way, and came back again - for good. Such a file is the agreed one
 * under this disk's own spelling of the folder: it is compared, and sent when edited, by the path
 * that was agreed.
 *
 * ❗ **That is said of the folders on the way, and never of the file's own name.** `Scripts/intro.ts`
 * listed as `scripts/Intro.ts` is a file the author renamed, in a folder this disk spells its own
 * way. Taken whole for "the folder's spelling", the rename was not sent - while a file edited in
 * the same look to name it `./Intro` was, and on a teammate's disk that tells names apart the two
 * no longer met. So the file's name is held against the agreed one by itself: where it differs the
 * file was renamed, and it is sent under the folder the project has with the name it was given
 * (`Scripts/Intro.ts`), old name first as any rename is.
 *
 * ❗ **An asset's content goes before everything else that is put.** Its record is one of the other
 * files, and whoever takes the record re-reads the asset: taken first, it described bytes that
 * had not arrived, and what was drawn from the old ones was kept under the new digest.
 */
export async function surveySince(
    ports: TeamFilePorts,
    reference: ReadonlyMap<string, string>,
    scope: "whole" | "all",
): Promise<TeamFileSurvey> {
    const { manifest: now, unshared } = await look(ports, scope);
    const merged = new Map<string, string>();
    const heldBack: string[] = [];
    const removed: string[] = [];
    // A listed spelling that is not agreed, with the agreed path whose file it is: the same file
    // under this disk's spelling of a folder (`to` is then the agreed path itself), or one the
    // author gave another name, which the project is to have it under as `to`.
    const respelt = new Map<string, { from: string; to: string }>();
    // Worked out only when something was made or removed, which is on few of the looks.
    let listed: Map<string, string[]> | null = null;
    let agreed: Map<string, string[]> | null = null;
    for (const path of reference.keys()) {
        if (now.has(path) || isAssetContentPath(path)) continue;
        // Compared only among the files this manifest covers: a path outside it may be on disk (a
        // path the kernel stopped sharing as a whole file, because a disk that folds case reads it
        // as another file, say); it is absent from `now` because it is not looked at, and reporting
        // it would send its deletion to everybody who still holds it.
        if (scope === "whole" ? !isWholeFilePath(path) : !isReplayedWhole(path)) continue;
        listed ??= bySpelling(now.keys());
        const others = listed.get(foldPath(path)) ?? [];
        // Asked of the disk, which is what knows: one that tells the two names apart answers
        // nothing for a file that was removed, and that removal is sent as any other is.
        const answers = others.length > 0 && (await ports.read(path)) !== null;
        const kept = others.find(other => reference.has(other));
        if (kept !== undefined) {
            if (answers) {
                merged.set(path, kept);
                unshared.push({ path, reason: "respelled", sharedAs: kept });
            } else {
                removed.push(path);
            }
            continue;
        }
        const under = others.find(other => !respelt.has(other));
        if (under === undefined) {
            // Every listed spelling is another agreed path's file already. Where one of those is
            // that path under this disk's name for a folder, this is a second agreed spelling of
            // it, which the disk keeps no file for.
            const keeper = answers ? others.map(other => respelt.get(other)).find(was => was !== undefined && was.to === was.from) : undefined;
            if (keeper !== undefined) {
                merged.set(path, keeper.from);
                unshared.push({ path, reason: "respelled", sharedAs: keeper.from });
            } else if (!answers) {
                removed.push(path);
            }
            continue;
        }
        if (!answers || inSameFolder(path, under)) {
            respelt.set(under, { from: path, to: under });
            continue;
        }
        // Only folders on the way are spelled another way, as far as the disk's answer says.
        if (nameOf(under) === nameOf(path)) {
            respelt.set(under, { from: path, to: path });
            continue;
        }
        // The file's own name differs too. It is another agreed spelling's file where there is
        // one of that very name (a server from before it refused a second spelling holds both):
        // this path is then one the disk keeps no file for, as above.
        const namesake = (agreed ??= bySpelling(reference.keys())).get(foldPath(path))?.find(other => other !== path && nameOf(other) === nameOf(under));
        if (namesake !== undefined) {
            merged.set(path, namesake);
            unshared.push({ path, reason: "respelled", sharedAs: namesake });
            continue;
        }
        respelt.set(under, { from: path, to: `${path.slice(0, path.lastIndexOf("/") + 1)}${nameOf(under)}` });
    }
    const changes: TeamFileChange[] = [];
    const content: TeamFileChange[] = [];
    const made = new Map<string, string>();
    for (const [path, digest] of now) {
        const agreedAs = reference.get(path);
        if (agreedAs === digest) continue;
        if (isAssetContentPath(path)) {
            // Not known on one side or the other, which is not known to differ: see `PRESENT`.
            if (agreedAs !== undefined && (digest === PRESENT || agreedAs === PRESENT)) continue;
            content.push({ path, bytes: await ports.read(path), ...(digest === PRESENT ? {} : { recorded: digest }) });
            continue;
        }
        if (!reference.has(path)) {
            const key = foldPath(path);
            const was = respelt.get(path);
            if (was !== undefined && was.to === was.from) {
                if (reference.get(was.from) !== digest) changes.push({ path: was.from, bytes: await ports.read(path) });
                continue;
            }
            if (was !== undefined) {
                made.set(key, path);
                changes.push({ path: was.from, bytes: null }, { path: was.to, bytes: await ports.read(path), respells: was.from });
                continue;
            }
            agreed ??= bySpelling(reference.keys());
            const beside = agreed.get(key)?.find(other => now.has(other)) ?? made.get(key);
            if (beside !== undefined) {
                unshared.push({ path, reason: "respelled", sharedAs: beside });
                heldBack.push(path);
                continue;
            }
            made.set(key, path);
        }
        changes.push({ path, bytes: await ports.read(path) });
    }
    // What was removed goes after what was put, so a file that was moved is never missing from the
    // project between the two. Except a removal that a put here waits on: a file made where a
    // folder was, or a folder where a file was. The server turns such a put away for as long as
    // the old path stands, so those go first.
    const put = changes.filter(change => change.bytes !== null).map(change => `${foldPath(change.path)}/`);
    const first: TeamFileChange[] = [];
    for (const path of removed) {
        const gone = `${foldPath(path)}/`;
        const inTheWay = put.some(made => made.startsWith(gone) || gone.startsWith(made));
        (inTheWay ? first : changes).push({ path, bytes: null });
    }
    return { changes: [...first, ...content, ...changes], unshared, merged, heldBack };
}

/**
 * How a file's bytes travel: inline as text when they are text and small, inline as base64 when
 * small, otherwise up to the blob store first. A document always travels as text (the server
 * checks it the way reading it does). Null when the blob store would not take the bytes.
 */
export async function contentFor(ports: TeamFilePorts, path: string, bytes: TeamFileBytes): Promise<TeamFileContent | null | "unsendable"> {
    if (bytes === null) return null;
    const document = isProjectDocumentPath(path);
    const text = decodeText(bytes, !document);
    if (document) {
        return text === null ? "unsendable" : { encoding: "utf8", data: text };
    }
    if (text !== null && bytes.length <= INLINE_TEXT && new TextEncoder().encode(JSON.stringify(text)).length <= INLINE_TEXT_AS_JSON) return { encoding: "utf8", data: text };
    if (bytes.length <= INLINE_BINARY) return { encoding: "base64", data: encodeBase64(bytes) };
    const offered = await ports.offer(path, bytes);
    return offered === null ? "unsendable" : { blob: offered };
}

/** The bytes a file's content stands for, collecting a transfer when it names one. */
export async function bytesOf(ports: TeamFilePorts, path: string, content: TeamFileContent | null): Promise<TeamFileBytes | "unavailable"> {
    if (content === null) return null;
    if ("blob" in content) return (await ports.collect(path, content.blob)) ?? "unavailable";
    return content.encoding === "utf8" ? new TextEncoder().encode(content.data) : decodeBase64(content.data);
}

function decodeText(bytes: Uint8Array, preserveBOM: boolean): string | null {
    if (bytes.includes(0)) return null;
    try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: preserveBOM }).decode(bytes);
    } catch {
        return null;
    }
}

export function encodeBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
}

export function decodeBase64(text: string): Uint8Array {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
}
