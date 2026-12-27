import type {
    LiveAppTagOp,
    LiveAssetFolderOp,
    LiveAssetOp,
    LiveAssetSetOp,
    LiveAudioTrackOp,
    LiveBrandOp,
    LiveCharacterOp,
    LiveDerived,
    LiveDictionaryOp,
    LiveDlcOp,
    LiveDocument,
    LiveLocalizationKeyOp,
    LiveLocalizationOp,
    LiveOp,
    LiveStoryOp,
    LiveUIGraphOp,
    LiveUIOp,
    LiveVariableOp,
    LiveVoiceOp,
} from "@shared/live/ops";
import { insertLiveRecordBefore } from "@shared/live/config";
import { opClaimKeys } from "@shared/live/ops";
import { bundlePathIsInside, isLiveAssetBytes } from "@shared/live/blobs";
import { liveDocumentPath } from "@shared/live/sharedDocuments";
import { applyUIParts } from "@shared/live/uiParts";
import { applyUIGraphParts } from "@shared/live/uiGraphParts";
import { rebindRows, sweepSpeakerName, type LiveStoryDocuments } from "@shared/live/characterSweep";
import { compileDocumentPathPattern, matchDocumentPath, type DocumentPathPattern } from "@shared/documents/documentPath";
import {
    appTagsSpec,
    assetGroupsSpec,
    assetSetsSpec,
    assetsMetadataSpec,
    audioTracksSpec,
    brandSpec,
    charactersSpec,
    dictionarySpec,
    dlcSpec,
    localizationDocumentSpec,
    localizationKeysSpec,
    uiDocumentSpec,
    uiGraphsSpec,
    variableRegistrySpec,
    voiceDocumentSpec,
} from "./projectSpecs";
import { DocumentCorruptError, type DocumentKind, type DocumentParseContext } from "@shared/documents/types";
import { storyDocumentSpec } from "@shared/documents/specs/story";
import { STORY_INDEX_DOCUMENT_PATH, storyIndexSpec } from "@shared/documents/specs/storyIndex";
import { normalizeAppTagDocument, type ProjectAppTagDocument } from "@shared/types/appTag";
import { normalizeProjectAudioTracks } from "@shared/types/audioTrack";
import { normalizeProjectAssetSets } from "@shared/types/assetSet";
import { normalizeProjectBrandColors } from "@shared/types/brand";
import type { CharacterStoreDocument } from "@shared/characters/characterStoreModel";
import { normalizeDictionaryEntries, normalizeDictionaryOptions } from "@shared/types/dictionary";
import { normalizeProjectDlcs } from "@shared/types/dlc";
import { normalizeProjectFontStack } from "@shared/types/typography";
import type { StoryDocument, StoryId, StoryLibraryEntry, StoryLibraryIndex } from "@shared/types/story";
import { applyStoryOpToDocument, storyOpSceneReach } from "@shared/story/applyStoryOp";
import { createEmptyStoryLibraryIndex } from "@shared/story/storyModel";
import { applyStoryOpToLibrary } from "./storyFiles";
import { foldPath, isPortableVersionedPath } from "@shared/vcs/workingSet";
import { defineEntry, isForbiddenRecordKey, ownEntry } from "@shared/utils/recordKeys";
import { isValidLocalizationKeyName } from "@shared/types/localization";
import { STORY_COMMENTS_DOCUMENT_PATH } from "@shared/documents/specs/storyComments";

/**
 * A whole team project, as the Team server holds it and applies edits to it.
 *
 * The project is a set of files, each held as the JSON it is stored as on disk, addressed by its
 * project-relative path. {@link applyProjectOp} applies one operation from Studio's live vocabulary
 * to that set - to the document the operation is about, and to any other document the operation
 * reaches (deleting a character rewrites the dialogue rows that spoke it; a paste carries the
 * translations and voice takes it derived). It answers which files changed, so the server knows what
 * to persist and a Studio knows what moved.
 *
 * The server never models these documents itself: it hands paths, JSON and operations through here.
 *
 * **Story documents are held migrated** (parsed through their spec, which runs the schema ladder);
 * every other document is held exactly as stored, so a snapshot writes back what it read.
 */

/** The files of a project, by project-relative path. */
export interface KernelProjectView {
    /** The document at a path as it stands, or undefined when the project has none there. Mutable. */
    get(path: string): unknown;
    set(path: string, value: unknown): void;
    delete(path: string): void;
}

/** What applying one operation did. */
export type ProjectOpApplied = {
    changed: boolean;
    /** Every path written, the operation's own document first. */
    touched: string[];
};

/**
 * Operations on the story library itself - making and removing a whole story - which the live
 * vocabulary never had, because a live session was always about stories that already existed.
 * Addressed to `{ doc: "story", storyId }` like every other story operation.
 */
export type TeamStoryLibraryOp =
    | { op: "create-story"; entry: StoryLibraryEntry; document: StoryDocument }
    | { op: "delete-story" };

/**
 * A file's whole content, for the files that have no finer operations (the project file, story
 * animations, the save schema, presets, anything a later Studio adds) and for a document edited
 * offline, which goes back as the whole document. Small files travel inline; a larger one travels
 * as a transfer through the server's blob store, named here.
 */
export type TeamFileContent =
    | { encoding: "utf8"; data: string }
    | { encoding: "base64"; data: string }
    | { blob: { transferId: string; digest: string; size: number } };

/** A file addressed by its project-relative path. */
export type TeamFileDocument = { doc: "file"; path: string };

/** Put a file's whole content in place, or (null) remove it. Addressed to {@link TeamFileDocument}. */
export type TeamFileOp = { op: "put-file"; content: TeamFileContent | null };

/** Any document a team project's authority applies operations to. */
export type ProjectDocument = LiveDocument | TeamFileDocument;

/** Any operation a team project's authority applies. */
export type ProjectOp = LiveOp | TeamStoryLibraryOp | TeamFileOp;

/**
 * How the authority holds a file that is not one of its documents.
 *
 * `stored` stands for a file too large to hold that is exactly as the last saved version has it;
 * `blob` for one whose bytes are on their way through the blob store.
 */
export type HeldFile =
    | { $file: 1; encoding: "utf8" | "base64"; data: string }
    | { $file: 1; blob: { transferId: string; digest: string; size: number } }
    | { $file: 1; stored: { digest: string; size: number } };

export function isHeldFile(value: unknown): value is HeldFile {
    return typeof value === "object" && value !== null && (value as { $file?: unknown }).$file === 1;
}

export const STORY_LIBRARY_FILE = STORY_INDEX_DOCUMENT_PATH;

/**
 * The documents a team project's authority holds, by spec. Named one by one rather than read from
 * the document registry, which also knows the project file - and that pulls a binary encoder into a
 * kernel that must stay plain JSON. Anything else in a project is not the authority's business.
 */
type ProjectSpec = { kind: string; paths: readonly string[]; parse(raw: unknown, context: DocumentParseContext): unknown };
const PROJECT_SPECS: readonly ProjectSpec[] = [
    storyIndexSpec,
    storyDocumentSpec,
    charactersSpec,
    localizationDocumentSpec,
    voiceDocumentSpec,
    localizationKeysSpec,
    variableRegistrySpec,
    appTagsSpec,
    dlcSpec,
    brandSpec,
    dictionarySpec,
    audioTracksSpec,
    assetSetsSpec,
    uiDocumentSpec,
    uiGraphsSpec,
    assetsMetadataSpec,
    assetGroupsSpec,
] as unknown as ProjectSpec[];
const PATTERNS: ReadonlyArray<{ pattern: DocumentPathPattern; spec: ProjectSpec }> = PROJECT_SPECS.flatMap(spec =>
    spec.paths.map(path => ({ pattern: compileDocumentPathPattern(path), spec })),
);

/**
 * The same patterns, for a path in the form two spellings of one file share: see
 * {@link reservedKinds}. A parameter keeps its place and loses only the case of its name.
 */
const FOLDED_PATTERNS: ReadonlyArray<{ pattern: DocumentPathPattern; spec: ProjectSpec }> = PROJECT_SPECS.flatMap(spec =>
    spec.paths.map(path => ({ pattern: compileDocumentPathPattern(foldPath(path)), spec })),
);

/** Every spec whose pattern a path matches. None for a string that is not a path at all. */
function specsMatching(patterns: typeof PATTERNS, path: string): ProjectSpec[] {
    try {
        return patterns.filter(entry => matchDocumentPath(entry.pattern, path) !== null).map(entry => entry.spec);
    } catch {
        // The matcher throws for an absolute path, a `..` segment or an empty one. A path that
        // arrived from another machine is asked about before anything is known of it, so the
        // answer for those is that they are no document, not an exception in whoever asked.
        return [];
    }
}

function specFor(path: string): ProjectSpec | undefined {
    // Matched in the path's own spelling only. The matcher reads a backslash as a separator, and a
    // second spelling of a document is a second name for one file.
    return path.includes("\\") ? undefined : specsMatching(PATTERNS, path)[0];
}

/**
 * The documents a path is on a filesystem that folds case, beyond the one it is as spelled.
 *
 * A path is matched exactly everywhere else, for the reason `matchDocumentPath` gives: the
 * repository records the case a file was committed with. But a path that arrived from another
 * machine is written on Windows and macOS too, where `Editor/UI/uidoc.json` IS the interface
 * document. Nothing matched it, so it was an ordinary file of the configuration - and whoever may
 * edit the configuration could put the interface, a story or the cast in place whole, past the
 * area that guards it and past the operations it is meant to travel as. Empty for a path that is
 * no such alias, which includes every document in its own spelling.
 */
function reservedKinds(path: string): string[] {
    const exact = new Set(specsMatching(PATTERNS, path));
    return specsMatching(FOLDED_PATTERNS, foldPath(path)).filter(spec => !exact.has(spec)).map(spec => spec.kind);
}

/**
 * Whether a project-relative path is a document the authority holds: in its own spelling, and no
 * other. A path that differs from one only by case, or by the separator it is written with, is
 * neither a document nor a file that may travel ({@link isTeamFilePath}) - and that includes one
 * which is a document as spelled and a different one once case is folded, as
 * `editor/localization/KEYS.json` is a language's translations here and the key registry there.
 */
export function isProjectDocumentPath(path: string): boolean {
    return specFor(path) !== undefined && reservedKinds(path).length === 0;
}

/**
 * The parts of a project a team grants editing of separately. A project's owners may let an editor
 * change some of them and not others; the server refuses an edit outside an editor's areas, and a
 * Studio reads the same answer to say so before it sends one.
 */
export const PROJECT_AREAS = ["story", "characters", "assets", "ui", "localization", "config"] as const;
export type ProjectArea = (typeof PROJECT_AREAS)[number];

const AREA_BY_KIND: Readonly<Record<string, ProjectArea>> = {
    "story": "story",
    "story-index": "story",
    "variables": "story",
    "characters": "characters",
    "assets-metadata": "assets",
    "assets-groups": "assets",
    "asset-sets": "assets",
    "audio-tracks": "assets",
    "ui-document": "ui",
    "ui-graphs": "ui",
    "localization": "localization",
    "localization-keys": "localization",
    "voice": "localization",
    "dictionary": "localization",
};

/**
 * Which area a project-relative path belongs to. Documents go by their spec; other files by where
 * they sit. Whatever is left - the project file, brand, variants, DLC, save schema, icons and any
 * file a later Studio adds - is the game's configuration, so a new kind of file is guarded as
 * closely as the most guarded area rather than left open.
 */
export function projectAreaOf(path: string): ProjectArea {
    // As spelled first, then as a filesystem that folds case would read it: a path that lands in
    // the interface's folder on a teammate's machine is the interface's to guard, whatever case it
    // was sent in. See `reservedKinds`.
    for (const kind of [specFor(path)?.kind, ...reservedKinds(path)]) {
        const byKind = kind === undefined ? undefined : ownEntry(AREA_BY_KIND, kind);
        if (byKind !== undefined) {
            return byKind;
        }
    }
    const folded = foldPath(path);
    if (folded.startsWith("editor/story/") || folded === "editor/transform-presets.json") {
        return "story";
    }
    if (folded.startsWith("assets/") || folded.startsWith("editor/assets/")) {
        return "assets";
    }
    if (folded.startsWith("editor/ui/")) {
        return "ui";
    }
    if (folded.startsWith("editor/localization/") || folded.startsWith("editor/voice/")) {
        return "localization";
    }
    return "config";
}

/** Where an asset's bytes live, by digest. Its files are put by asset operations, or offline by `put-file`. */
export const ASSET_CONTENT_ROOT = "assets/content";

/**
 * Whether a whole-file put may address a path. Everything the project's repository keeps, except:
 * the story library and story documents, which always travel as row operations (offline too); the
 * comments' offline copy, whose truth is the server's threads; and the repository's own ignore file.
 *
 * ⚠ **Asked of a path that arrived, and answered for every machine it will be written on.** The
 * path is a member's or a server's to choose and a Studio writes the file it names, so this is the
 * stricter of the working set's two questions (`isPortableVersionedPath`): one spelling, and nothing
 * Windows or macOS would read as a different file. The exceptions above are compared the way those
 * filesystems compare, for the same reason - `.LoreIgnore` is the ignore file there - and a path
 * that is a document to them and not as spelled is refused with them (see `reservedKinds`).
 */
export function isTeamFilePath(path: string): boolean {
    // A put names a path somebody else chose, and whoever applies it writes there: it has to be the
    // same file on every disk (see isPortableVersionedPath), and it may not be one of the paths
    // below under another spelling either - `Editor/Story/index.json` is the story library on
    // Windows and macOS.
    if (!isPortableVersionedPath(path) || !travelsAsFile(path)) {
        return false;
    }
    // Asked again of the path as a disk that folds case reads it, against every document's
    // pattern folded the same way: so the answer does not rest on a pattern being written in
    // lower case, and a path that is one document as spelled and another once folded is refused
    // with the rest (see `reservedKinds`).
    const folded = foldPath(path);
    if (NEVER_PUT_WHOLE.has(folded) || reservedKinds(path).length > 0) {
        return false;
    }
    // What is done with a put goes by its path as well: a document is parsed by its spec before it
    // is kept, and an asset's bytes are a file named by their digest. Those rules read the spelling,
    // so `Editor/localization/ja.json` would be written raw over a document nobody parsed, and
    // `Assets/content/...` reconciled as an ordinary file. A path is shared only when it is handled
    // the same way under both spellings.
    return folded === path || (travelsAsFile(folded) && handlingOf(folded) === handlingOf(path));
}

/** How a put at a path is handled: as a document of one kind, as an asset's bytes, or as a plain file. */
function handlingOf(path: string): string {
    const kind = specFor(path)?.kind;
    if (kind !== undefined) {
        return `document:${kind}`;
    }
    return path === ASSET_CONTENT_ROOT || path.startsWith(`${ASSET_CONTENT_ROOT}/`) ? "asset-content" : "file";
}

function travelsAsFile(path: string): boolean {
    if (path === ".loreignore" || path === STORY_COMMENTS_DOCUMENT_PATH || path === STORY_LIBRARY_FILE) {
        return false;
    }
    return specFor(path)?.kind !== "story";
}

/** The three files no whole-file put may address, in the form {@link foldPath} gives. */
const NEVER_PUT_WHOLE: ReadonlySet<string> = new Set(
    [".loreignore", STORY_COMMENTS_DOCUMENT_PATH, STORY_LIBRARY_FILE].map(foldPath),
);

/**
 * Whether a path is a file that only ever travels whole: one the editor writes with no finer
 * operations of its own. These are what the authority holds beside its documents, and what a Studio
 * sends whole whenever it writes one, online or off.
 */
export function isWholeFilePath(path: string): boolean {
    return isTeamFilePath(path) && !isProjectDocumentPath(path)
        && path !== ASSET_CONTENT_ROOT && !path.startsWith(`${ASSET_CONTENT_ROOT}/`);
}

/** Where a document lives, project-relative. */
export function projectDocumentPath(document: ProjectDocument): string {
    return document.doc === "file" ? document.path : liveDocumentPath(document);
}

/**
 * Read one of the project's files. Story documents and the library are parsed through their specs
 * (migrated; a newer Studio's document is refused by name); every other document is validated by its
 * spec - which refuses a newer schema - and kept as stored. Throws `DocumentCorruptError`.
 */
export function parseProjectFile(path: string, text: string): unknown {
    const spec = specFor(path);
    if (spec === undefined) {
        throw new Error(`not a project document: ${path}`);
    }
    const kind = spec.kind as DocumentKind;
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (error) {
        throw new DocumentCorruptError({ kind, path, reason: `not JSON: ${String(error)}`, text, cause: error });
    }
    const context = contextFor(kind, path, text);
    if (kind === "story") {
        return storyDocumentSpec.parse(raw, context);
    }
    if (kind === "story-index") {
        return storyIndexSpec.parse(raw, context);
    }
    spec.parse(raw, context);
    return raw;
}

/** One of the project's files as text, the way the editor writes it. */
export function serializeProjectFile(_path: string, value: unknown): string {
    return JSON.stringify(value, null, 2);
}

/**
 * The records an operation writes, for telling an offline edit it collides with a newer one.
 * The live vocabulary's claim keys, plus the story itself for making or removing one.
 */
export function projectOpClaimKeys(document: ProjectDocument, op: ProjectOp): readonly string[] {
    if (document.doc === "file" || op.op === "put-file") {
        return document.doc === "file" ? [fileClaimKey(document.path)] : [];
    }
    if (op.op === "create-story" || op.op === "delete-story") {
        return document.doc === "story" ? [`story:${document.storyId}`] : [];
    }
    let keys: readonly string[] = [];
    try {
        const found = opClaimKeys(op as LiveOp) as readonly string[] | undefined;
        keys = Array.isArray(found) ? found : [];
    } catch {
        keys = [];
    }
    return [...keys, ...structuralKeys(document, op as LiveOp)];
}

/**
 * The claim a whole file carries. The authority also marks it on every file an operation touches, so
 * a whole file sent from offline collides with any finer edit to the same file made meanwhile.
 */
export function fileClaimKey(path: string): string {
    return `file:${path}`;
}

/**
 * The structure an operation writes, beside the rows it writes. The live vocabulary's claims are
 * about typing - a row, a record - because that is what two people collide on while both are online;
 * offline, two people can also reshape the same scene or chapter, and the later one must not land
 * over the earlier one unseen. A rename, a move, a field edit or a deletion of a scene writes the
 * scene; the same for a chapter; renaming a story writes the story.
 */
function structuralKeys(document: LiveDocument, op: LiveOp): string[] {
    if (document.doc !== "story") {
        return [];
    }
    switch (op.op) {
        case "rename-scene":
        case "update-scene":
        case "delete-scene":
        case "move-scene":
        case "set-scene-snapshots":
        case "set-scene-layers":
            return [`scene:${op.sceneId}`];
        case "create-scene":
            return [`scene:${op.scene.id}`];
        case "rename-chapter":
        case "delete-chapter":
            return [`chapter:${op.chapterId}`];
        case "create-chapter":
            return [`chapter:${op.chapter.id}`];
        case "reorder-chapters":
            return [`chapters:${document.storyId}`];
        case "rename-story":
        case "set-entry-scene":
            return [`story:${document.storyId}`];
        default:
            return [];
    }
}

/**
 * Apply one operation to the project, in place. **Takes ownership of `op` and `derived`.**
 *
 * Throws when the operation does not apply to the project as it stands (a story or scene that is
 * not there, a verb this kernel does not know); a caller that must not be left half-applied works on
 * a copy and keeps it only when this returns.
 */
export function applyProjectOp(
    view: KernelProjectView,
    document: ProjectDocument,
    op: ProjectOp,
    context: { now: string },
    derived?: LiveDerived,
): ProjectOpApplied {
    const applied = applyToDocument(view, document, op, context);
    if (derived !== undefined) {
        applied.touched.push(...applyDerived(view, derived));
        applied.changed = applied.changed || applied.touched.length > 0;
    }
    applied.touched = [...new Set(applied.touched)];
    return applied;
}

function applyToDocument(view: KernelProjectView, document: ProjectDocument, op: ProjectOp, context: { now: string }): ProjectOpApplied {
    if (document.doc === "file") {
        if (op.op !== "put-file") throw unknownVerb(op);
        return applyPutFile(view, document.path, op);
    }
    if (op.op === "put-file") {
        throw new Error("a whole file is addressed by its path");
    }
    const path = liveDocumentPath(document);
    switch (document.doc) {
        case "story":
            return applyStory(view, document.storyId, op as LiveStoryOp | TeamStoryLibraryOp, context);
        case "characters":
            return applyCharacters(view, path, op as LiveCharacterOp);
        case "localization":
            return applyUnits(view, path, op as LiveLocalizationOp);
        case "voice":
            return applyUnits(view, path, op as LiveVoiceOp);
        case "localization-keys":
            return applyKeys(view, path, op as LiveLocalizationKeyOp);
        case "variables":
            return applyVariables(view, path, op as LiveVariableOp);
        case "app-tags":
            return applyAppTags(view, path, op as LiveAppTagOp);
        case "dlc":
            return applyDlc(view, path, op as LiveDlcOp);
        case "brand":
            return applyBrand(view, path, op as LiveBrandOp);
        case "dictionary":
            return applyDictionary(view, path, op as LiveDictionaryOp);
        case "audio-tracks":
            return applyAudioTracks(view, path, op as LiveAudioTrackOp);
        case "asset-sets":
            return applyAssetSets(view, path, op as LiveAssetSetOp);
        case "ui":
            return applyWhole(view, path, document => applyUIParts(document as never, (op as LiveUIOp).parts));
        case "ui-graphs":
            return applyWhole(view, path, document => applyUIGraphParts(document as never, (op as LiveUIGraphOp).parts));
        case "assets":
            return applyAssets(view, path, op as LiveAssetOp);
        case "asset-groups":
            return applyAssetFolders(view, document.category, path, op as LiveAssetFolderOp);
        default: {
            const unknown: never = document;
            throw new Error(`No document of kind ${JSON.stringify(unknown)}`);
        }
    }
}

/* ------------------------------------------------------------------ stories */

function storyView(view: KernelProjectView): LiveStoryDocuments & { touched: Set<string> } {
    const touched = new Set<string>();
    return {
        touched,
        listStories: () => (view.get(STORY_LIBRARY_FILE) as StoryLibraryIndex | undefined)?.stories ?? [],
        getStoryDocument: (storyId: StoryId) => {
            const document = view.get(liveDocumentPath({ doc: "story", storyId })) as StoryDocument | undefined;
            if (document === undefined) {
                throw new Error(`Story not found: ${storyId}`);
            }
            return document;
        },
        applyLiveOp: (storyId: StoryId, op: LiveStoryOp) => {
            const path = liveDocumentPath({ doc: "story", storyId });
            const document = view.get(path) as StoryDocument | undefined;
            if (document === undefined) {
                return;
            }
            applyStoryOpToDocument(document, op, { now: new Date().toISOString() });
            touched.add(path);
        },
    };
}

function applyStory(
    view: KernelProjectView,
    storyId: StoryId,
    op: LiveStoryOp | TeamStoryLibraryOp,
    context: { now: string },
): ProjectOpApplied {
    const path = liveDocumentPath({ doc: "story", storyId });
    let library = view.get(STORY_LIBRARY_FILE) as StoryLibraryIndex | undefined;
    if (op.op === "create-story") {
        // A project nobody has written a story in has no library file yet: the editor writes it
        // the first time there is something in it. The first story starts it, as it does there.
        if (library === undefined) {
            library = createEmptyStoryLibraryIndex(context.now);
            view.set(STORY_LIBRARY_FILE, library);
        }
        if (library.stories.some(entry => entry.id === storyId) || view.get(path) !== undefined) {
            return { changed: false, touched: [] };
        }
        library.stories.push({ ...op.entry, id: storyId });
        view.set(path, { ...op.document, id: storyId });
        return { changed: true, touched: [path, STORY_LIBRARY_FILE] };
    }
    if (op.op === "delete-story") {
        if (library === undefined || !library.stories.some(entry => entry.id === storyId)) {
            return { changed: false, touched: [] };
        }
        library.stories = library.stories.filter(entry => entry.id !== storyId);
        if (library.defaultStoryId === storyId) {
            delete library.defaultStoryId;
        }
        view.delete(path);
        return { changed: true, touched: [path, STORY_LIBRARY_FILE] };
    }
    const document = view.get(path) as StoryDocument | undefined;
    if (document === undefined) {
        throw new Error(`Story not found: ${storyId}`);
    }
    const applied = applyStoryOpToDocument(document, op, context);
    const touched = applied.changed ? [path] : [];
    if (library !== undefined && applyStoryOpToLibrary(library, storyId, op, context)) {
        touched.push(STORY_LIBRARY_FILE);
    }
    void storyOpSceneReach;
    return { changed: applied.changed, touched };
}

/* ------------------------------------------------------------------ the cast */

function applyCharacters(view: KernelProjectView, path: string, op: LiveCharacterOp): ProjectOpApplied {
    const store = (view.get(path) as CharacterStoreDocument | undefined) ?? { version: 1, characters: [] } as unknown as CharacterStoreDocument;
    if (view.get(path) === undefined) {
        view.set(path, store);
    }
    const characters = store.characters as Array<{ profile: { id: string; name?: string; groupId?: string } }>;
    const stories = storyView(view);
    const find = (id: string) => characters.findIndex(record => record.profile.id === id);
    let changed = true;
    switch (op.op) {
        case "create-character": {
            const record = op.character as unknown as { profile: { id: string } };
            if (isForbiddenRecordKey(record.profile.id)) {
                // A list here, but the editor keeps the cast by id, and the two have to agree about
                // who is in it: see `recordKeys.ts`.
                changed = false;
                break;
            }
            const at = find(record.profile.id);
            if (at >= 0) {
                characters[at] = record as never;
            } else {
                characters.push(record as never);
            }
            if (op.rebind) {
                rebindRows(stories, op.rebind, record.profile.id);
            }
            break;
        }
        case "update-character": {
            const at = find(op.characterId);
            if (at < 0) {
                changed = false;
                break;
            }
            characters[at] = op.character as never;
            break;
        }
        case "delete-character": {
            const at = find(op.characterId);
            if (at < 0) {
                changed = false;
                break;
            }
            const speakerName = characters[at].profile.name ?? "";
            characters.splice(at, 1);
            sweepSpeakerName(stories, op.characterId, speakerName);
            break;
        }
        case "set-character-group": {
            // Refused whole: the members would otherwise be filed under a group that is not there.
            // The record's own id is asked as well, because the editor keeps a group by that one.
            if (isForbiddenRecordKey(op.groupId) || isForbiddenRecordKey((op.group as { id?: unknown }).id)) {
                changed = false;
                break;
            }
            const groups = { ...((store as { groups?: Record<string, unknown> }).groups ?? {}) };
            groups[op.groupId] = { ...op.group };
            (store as { groups?: Record<string, unknown> }).groups = groups;
            for (const memberId of op.members ?? []) {
                const at = find(memberId);
                if (at >= 0) {
                    characters[at].profile.groupId = op.groupId;
                }
            }
            break;
        }
        case "delete-character-group": {
            for (const record of characters) {
                if (record.profile.groupId === op.groupId) {
                    delete record.profile.groupId;
                }
            }
            const groups = (store as { groups?: Record<string, unknown> }).groups;
            if (groups !== undefined) {
                delete groups[op.groupId];
            }
            break;
        }
        default:
            throw unknownVerb(op);
    }
    return { changed: changed || stories.touched.size > 0, touched: changed ? [path, ...stories.touched] : [...stories.touched] };
}

/* ------------------------------------------------------------------ libraries */

type UnitsOp =
    | { op: string; locale: string; unitId: string; unit: unknown }
    | { op: string; locale: string; units: readonly { unitId: string; unit: unknown }[] };

/** The answer for an operation on one document file: what changed is that file, or nothing. */
function onFile(changed: boolean, path: string): ProjectOpApplied {
    return changed ? { changed: true, touched: [path] } : { changed: false, touched: [] };
}

/**
 * Translations or voice takes, into one language's document. Every applier named
 * `apply...OpToDocument` here is **the** applier for its document kind: the Team server runs it
 * over the file it holds, and the editor service runs it over the document it has in memory when a
 * teammate's edit arrives. Each mutates `document` in place, takes ownership of `op`, and answers
 * whether anything changed.
 */
export function applyUnitsOpToDocument(document: { units?: Record<string, unknown> }, op: LiveLocalizationOp | LiveVoiceOp): boolean {
    const verb = (op as UnitsOp).op;
    const single = verb === "set-translation" || verb === "set-take";
    if (!single && verb !== "set-translations" && verb !== "set-takes") {
        throw unknownVerb(op);
    }
    const units = { ...(document.units ?? {}) };
    const entries = single
        ? [{ unitId: (op as { unitId: string }).unitId, unit: (op as { unit: unknown }).unit }]
        : (op as { units: readonly { unitId: string; unit: unknown }[] }).units;
    for (const entry of entries) {
        if (entry.unit === null) {
            delete units[entry.unitId];
        } else {
            // Under whatever id it has: a unit's id is not Studio's to mint. See `defineEntry`.
            defineEntry(units, entry.unitId, entry.unit);
        }
    }
    document.units = units;
    return true;
}

function applyUnits(view: KernelProjectView, path: string, op: LiveLocalizationOp | LiveVoiceOp): ProjectOpApplied {
    const document = view.get(path) as { units?: Record<string, unknown> } | undefined;
    // A language the project has not got: the editor's own applier makes it a no-op, and so does this.
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyUnitsOpToDocument(document, op), path);
}

function applyDerived(view: KernelProjectView, derived: LiveDerived): string[] {
    const touched: string[] = [];
    const write = (path: string, entries: Readonly<Record<string, unknown>>) => {
        const document = view.get(path) as { units?: Record<string, unknown> } | undefined;
        if (document === undefined) return;
        // A spread copies each id as an ordinary key, which is how a unit is filed: see `defineEntry`.
        document.units = { ...(document.units ?? {}), ...structuredClone(entries) };
        touched.push(path);
    };
    for (const [locale, entries] of Object.entries(derived.translations ?? {})) {
        write(liveDocumentPath({ doc: "localization", locale }), entries);
    }
    for (const [locale, entries] of Object.entries(derived.voice ?? {})) {
        write(liveDocumentPath({ doc: "voice", locale }), entries);
    }
    return touched;
}

/** Named localization keys. See {@link applyUnitsOpToDocument}. */
export function applyLocalizationKeyOpToDocument(document: { keys?: Record<string, unknown> }, op: LiveLocalizationKeyOp): boolean {
    const keys = { ...(document.keys ?? {}) };
    switch (op.op) {
        case "set-key":
            // A key's name is the one id here that an author types, so it is held to the rule for
            // those names rather than to `isForbiddenRecordKey`: `constructor` is a name an author
            // may give a key, and filing it is an ordinary write. `__proto__` is no name under either
            // rule. The editor refuses any other name before it sends one, and a stored document
            // drops one on the way in, so this refuses nothing either of them could have held.
            if (!isValidLocalizationKeyName(op.name)) return false;
            keys[op.name] = op.definition;
            break;
        case "remove-key":
            if (ownEntry(keys, op.name) === undefined) return false;
            delete keys[op.name];
            break;
        default:
            throw unknownVerb(op);
    }
    document.keys = keys;
    return true;
}

function applyKeys(view: KernelProjectView, path: string, op: LiveLocalizationKeyOp): ProjectOpApplied {
    const document = view.get(path) as { keys?: Record<string, unknown> } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyLocalizationKeyOpToDocument(document, op), path);
}

/**
 * The variable registry. A deleted variable's references in the interface are swept by whoever
 * deletes it, not here. See {@link applyUnitsOpToDocument}.
 */
export function applyVariableOpToDocument(registry: { entries?: Record<string, unknown> }, op: LiveVariableOp): boolean {
    const entries = registry.entries ?? (registry.entries = {});
    switch (op.op) {
        case "create-variable":
            if (isForbiddenRecordKey(op.entry.id)) return false;
            entries[op.entry.id] = { ...op.entry };
            return true;
        case "update-variable":
            if (isForbiddenRecordKey(op.variableId) || !ownEntry(entries, op.variableId)) return false;
            entries[op.variableId] = { ...op.entry };
            return true;
        case "delete-variable":
            if (!ownEntry(entries, op.variableId)) return false;
            delete entries[op.variableId];
            return true;
        default:
            throw unknownVerb(op);
    }
}

function applyVariables(view: KernelProjectView, path: string, op: LiveVariableOp): ProjectOpApplied {
    const registry = view.get(path) as { entries?: Record<string, unknown> } | undefined;
    if (registry === undefined) return { changed: false, touched: [] };
    return onFile(applyVariableOpToDocument(registry, op), path);
}

/* ------------------------------------------------------------------ configuration tables */

function moveBefore<T extends { id: string }>(list: readonly T[], id: string, beforeId: string | null): T[] {
    const moving = list.find(entry => entry.id === id);
    if (!moving || beforeId === id) return [...list];
    const rest = list.filter(entry => entry.id !== id);
    const index = beforeId === null ? -1 : rest.findIndex(entry => entry.id === beforeId);
    if (index < 0) return [...rest, moving];
    rest.splice(index, 0, moving);
    return rest;
}

/** The app tags and their defaults. See {@link applyUnitsOpToDocument}. */
export function applyAppTagOpToDocument(document: ProjectAppTagDocument, op: LiveAppTagOp): boolean {
    switch (op.op) {
        case "create-app-tag":
            // A creation for a record already here is a retry that escaped the receipts: replaced,
            // never a second row under one id.
            document.tags = document.tags.some(entry => entry.id === op.tag.id)
                ? document.tags.map(entry => (entry.id === op.tag.id ? op.tag : entry))
                : insertLiveRecordBefore(document.tags, op.tag, op.beforeId);
            break;
        case "update-app-tag":
            // An update naming a record that is not here is a missed creation; making it here would
            // hide that.
            if (!document.tags.some(entry => entry.id === op.tagId)) return false;
            document.tags = document.tags.map(entry => (entry.id === op.tagId ? op.tag : entry));
            break;
        case "delete-app-tag":
            document.tags = document.tags.filter(entry => entry.id !== op.tagId);
            break;
        case "set-app-tag-defaults": {
            document.pluginConfig = op.defaults.pluginConfig;
            document.assetAxes = op.defaults.assetAxes;
            document.reachableScenes = op.defaults.reachableScenes;
            document.endingSurfaceId = op.defaults.endingSurfaceId;
            if (op.tagPluginConfig) {
                // A tag named here that has gone since is skipped rather than made again.
                const byTag = new Map(op.tagPluginConfig.map(entry => [entry.tagId, entry.pluginConfig]));
                document.tags = document.tags.map(tag => (byTag.has(tag.id) ? { ...tag, pluginConfig: byTag.get(tag.id)! } : tag));
            }
            break;
        }
        default:
            throw unknownVerb(op);
    }
    normalizeAppTagDocument(document);
    return true;
}

function applyAppTags(view: KernelProjectView, path: string, op: LiveAppTagOp): ProjectOpApplied {
    const document = view.get(path) as ProjectAppTagDocument | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyAppTagOpToDocument(document, op), path);
}

/** The DLC table. See {@link applyUnitsOpToDocument} and {@link applyAppTagOpToDocument}. */
export function applyDlcOpToDocument(document: { dlcs: Array<{ id: string }> }, op: LiveDlcOp): boolean {
    switch (op.op) {
        case "create-dlc":
            document.dlcs = document.dlcs.some(entry => entry.id === op.dlc.id)
                ? document.dlcs.map(entry => (entry.id === op.dlc.id ? op.dlc : entry))
                : insertLiveRecordBefore(document.dlcs as never[], op.dlc as never, op.beforeId);
            break;
        case "update-dlc":
            if (!document.dlcs.some(entry => entry.id === op.dlcId)) return false;
            // In place, so a change of id keeps the row where the author is looking at it.
            document.dlcs = document.dlcs.map(entry => (entry.id === op.dlcId ? op.dlc : entry));
            break;
        case "delete-dlc":
            document.dlcs = document.dlcs.filter(entry => entry.id !== op.dlcId);
            break;
        default:
            throw unknownVerb(op);
    }
    document.dlcs = normalizeProjectDlcs(document.dlcs as never) as never;
    return true;
}

function applyDlc(view: KernelProjectView, path: string, op: LiveDlcOp): ProjectOpApplied {
    const document = view.get(path) as { dlcs: Array<{ id: string }> } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyDlcOpToDocument(document, op), path);
}

/** The brand colours and fonts. See {@link applyUnitsOpToDocument} and {@link applyAppTagOpToDocument}. */
export function applyBrandOpToDocument(document: { colors: Array<{ id: string }>; fonts?: unknown }, op: LiveBrandOp): boolean {
    switch (op.op) {
        case "create-brand-color":
            document.colors = document.colors.some(entry => entry.id === op.color.id)
                ? document.colors.map(entry => (entry.id === op.color.id ? op.color : entry))
                : insertLiveRecordBefore(document.colors as never[], op.color as never, op.beforeId);
            break;
        case "update-brand-color":
            if (!document.colors.some(entry => entry.id === op.colorId)) return false;
            document.colors = document.colors.map(entry => (entry.id === op.colorId ? op.color : entry));
            break;
        case "delete-brand-color":
            document.colors = document.colors.filter(entry => entry.id !== op.colorId);
            break;
        case "move-brand-color":
            document.colors = moveBefore(document.colors, op.colorId, op.beforeId);
            break;
        case "set-brand-fonts":
            document.fonts = normalizeProjectFontStack(op.fonts);
            return true;
        default:
            throw unknownVerb(op);
    }
    document.colors = normalizeProjectBrandColors(document.colors as never) as never;
    return true;
}

function applyBrand(view: KernelProjectView, path: string, op: LiveBrandOp): ProjectOpApplied {
    const document = view.get(path) as { colors: Array<{ id: string }>; fonts?: unknown } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyBrandOpToDocument(document, op), path);
}

/** The spelling dictionary. See {@link applyUnitsOpToDocument}. */
export function applyDictionaryOpToDocument(document: { entries: Array<{ term: string }>; options?: unknown }, op: LiveDictionaryOp): boolean {
    switch (op.op) {
        case "set-dictionary-entry": {
            const entry = op.entry;
            const rest = document.entries.filter(candidate => candidate.term !== op.term && candidate.term !== entry?.term);
            document.entries = normalizeDictionaryEntries((entry ? [...rest, entry] : rest) as never) as never;
            return true;
        }
        case "set-dictionary-options":
            document.options = normalizeDictionaryOptions(op.options);
            return true;
        default:
            throw unknownVerb(op);
    }
}

function applyDictionary(view: KernelProjectView, path: string, op: LiveDictionaryOp): ProjectOpApplied {
    const document = view.get(path) as { entries: Array<{ term: string }>; options?: unknown } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyDictionaryOpToDocument(document, op), path);
}

/** The audio buses. See {@link applyUnitsOpToDocument}. */
export function applyAudioTrackOpToDocument(document: { tracks: Array<{ id: string; parentId?: string | null }> }, op: LiveAudioTrackOp): boolean {
    let tracks = [...document.tracks];
    switch (op.op) {
        case "create-audio-track": {
            // Undoing a deletion: the buses that were promoted out of it come home. An ordinary
            // creation names none.
            const reparent = new Set(op.reparent ?? []);
            const rest = tracks.filter(track => track.id !== op.track.id)
                .map(track => (reparent.has(track.id) ? { ...track, parentId: op.track.id } : track));
            const index = op.beforeId === null ? -1 : rest.findIndex(track => track.id === op.beforeId);
            if (index < 0) rest.push({ ...op.track });
            else rest.splice(index, 0, { ...op.track });
            tracks = rest;
            break;
        }
        case "update-audio-track":
            tracks = tracks.map(track => (track.id === op.trackId ? { ...op.track, id: op.trackId } : track));
            break;
        case "delete-audio-track": {
            const doomed = tracks.find(track => track.id === op.trackId);
            if (!doomed) return false;
            tracks = tracks.filter(track => track.id !== op.trackId)
                .map(track => (track.parentId === op.trackId ? { ...track, parentId: doomed.parentId } : track));
            break;
        }
        case "move-audio-track":
            tracks = moveBefore(tracks, op.trackId, op.beforeId);
            break;
        default:
            throw unknownVerb(op);
    }
    document.tracks = normalizeProjectAudioTracks(tracks as never) as never;
    return true;
}

function applyAudioTracks(view: KernelProjectView, path: string, op: LiveAudioTrackOp): ProjectOpApplied {
    const document = view.get(path) as { tracks: Array<{ id: string; parentId?: string | null }> } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyAudioTrackOpToDocument(document, op), path);
}

/** The asset sets. See {@link applyUnitsOpToDocument}. */
export function applyAssetSetOpToDocument(document: { sets: Array<{ id: string; groupId?: string }> }, op: LiveAssetSetOp): boolean {
    if (!assetSetOpToDocument(document, op)) return false;
    Object.assign(document, normalizeProjectAssetSets(document));
    return true;
}

function assetSetOpToDocument(document: { sets: Array<{ id: string; groupId?: string }> }, op: LiveAssetSetOp): boolean {
    switch (op.op) {
        case "create-asset-sets": {
            const next = document.sets.filter(set => !op.creates.some(create => create.set.id === set.id));
            for (const create of op.creates) {
                const index = create.beforeId === null ? -1 : next.findIndex(set => set.id === create.beforeId);
                next.splice(index < 0 ? next.length : index, 0, create.set as never);
            }
            document.sets = next;
            return true;
        }
        case "update-asset-set":
            document.sets = document.sets.map(set => (set.id === op.setId ? { ...(op.set as object), id: op.setId } : set)) as never;
            return true;
        case "delete-asset-sets": {
            // Tolerant of a set already gone: the second of two deletions changes nothing.
            const doomed = new Set(op.setIds);
            document.sets = document.sets.filter(set => !doomed.has(set.id));
            return true;
        }
        case "move-asset-sets": {
            const moves = new Map(op.moves.map(move => [move.setId, move.groupId]));
            document.sets = document.sets.map(set => {
                if (!moves.has(set.id)) return set;
                const groupId = moves.get(set.id) ?? null;
                // Removed rather than set to undefined: the two are not the same document to a digest.
                const { groupId: _current, ...rest } = set;
                return groupId ? { ...rest, groupId } : rest;
            });
            return true;
        }
        default:
            throw unknownVerb(op);
    }
}

function applyAssetSets(view: KernelProjectView, path: string, op: LiveAssetSetOp): ProjectOpApplied {
    const document = view.get(path) as { sets: Array<{ id: string; groupId?: string }> } | undefined;
    if (document === undefined) return { changed: false, touched: [] };
    return onFile(applyAssetSetOpToDocument(document, op), path);
}

function applyWhole(view: KernelProjectView, path: string, apply: (document: unknown) => void): ProjectOpApplied {
    const document = view.get(path);
    if (document === undefined) return { changed: false, touched: [] };
    apply(document);
    return { changed: true, touched: [path] };
}

/* ------------------------------------------------------------------ the asset library */

/**
 * An asset shard is a bare map of records by id. What a record SAYS travels here; the file it
 * describes travels separately (see `assetBytesOf`), and a server applying `create-assets` or
 * `replace-asset-content` records which transfers it is owed.
 */
function applyAssets(view: KernelProjectView, path: string, op: LiveAssetOp): ProjectOpApplied {
    const records = (view.get(path) as Record<string, Record<string, unknown>> | undefined) ?? {};
    if (view.get(path) === undefined) view.set(path, records);
    switch (op.op) {
        case "update-asset":
        case "replace-asset-content":
            // Bytes that are not said are a replacement nobody can carry out: see `isLiveAssetBytes`.
            if (op.op === "replace-asset-content" && !isLiveAssetBytes(op.bytes)) return { changed: false, touched: [] };
            if (isForbiddenRecordKey(op.assetId) || !ownEntry(records, op.assetId)) return { changed: false, touched: [] };
            records[op.assetId] = { ...(op.record as Record<string, unknown>) };
            break;
        case "move-assets": {
            let moved = false;
            for (const move of op.moves) {
                const record = ownEntry(records, move.assetId);
                if (!record) continue;
                if (move.groupId === null) delete record.groupId;
                else record.groupId = move.groupId;
                moved = true;
            }
            if (!moved) return { changed: false, touched: [] };
            break;
        }
        case "create-assets": {
            let created = false;
            for (const create of op.creates) {
                const record = create.record as Record<string, unknown>;
                // Skipped like a record with no id, and for its reason: one creation that cannot be
                // carried out does not take the assets filed beside it.
                if (typeof record.id !== "string" || isForbiddenRecordKey(record.id) || ownEntry(records, record.id) || !isLiveAssetBytes(create.bytes)) continue;
                records[record.id] = { ...record };
                created = true;
            }
            if (!created) return { changed: false, touched: [] };
            break;
        }
        case "delete-assets": {
            let deleted = false;
            for (const assetId of op.assetIds) {
                if (ownEntry(records, assetId)) {
                    delete records[assetId];
                    deleted = true;
                }
            }
            if (!deleted) return { changed: false, touched: [] };
            break;
        }
        default:
            throw unknownVerb(op);
    }
    return { changed: true, touched: [path] };
}

/** Which asset types each section of the browser files. Mirrors `ASSET_CATEGORY_TYPES`. */
export const ASSET_CATEGORY_TYPE_NAMES: Readonly<Record<string, readonly string[]>> = {
    image: ["image"],
    media: ["audio", "video"],
    data: ["json"],
    font: ["font"],
    model: ["model"],
    other: ["other"],
};

function applyAssetFolders(view: KernelProjectView, category: string, path: string, op: LiveAssetFolderOp): ProjectOpApplied {
    const folders = (view.get(path) as Record<string, Record<string, unknown>> | undefined) ?? {};
    if (view.get(path) === undefined) view.set(path, folders);
    switch (op.op) {
        case "set-asset-folder":
            if (isForbiddenRecordKey(op.folderId)) return { changed: false, touched: [] };
            folders[op.folderId] = { ...(op.folder as Record<string, unknown>) };
            return { changed: true, touched: [path] };
        case "delete-asset-folder": {
            const doomed = new Set<string>([op.folderId]);
            if (op.recursive) {
                // The folders inside each folder, read once, then walked down from the one being
                // removed. Looking through every folder again for each level found cost the square
                // of the folder count on a deep chain, and the chain is another member's to build.
                const inside = new Map<string, string[]>();
                for (const folder of Object.values(folders)) {
                    const id = folder.id;
                    const parent = folder.parentGroupId;
                    if (typeof id === "string" && typeof parent === "string") {
                        const children = inside.get(parent);
                        if (children === undefined) inside.set(parent, [id]);
                        else children.push(id);
                    }
                }
                for (const id of doomed) {
                    // A set hands out what is added to it while it is being read, so this reaches
                    // every level; one already in it is not added again, so a cycle ends.
                    for (const child of inside.get(id) ?? []) doomed.add(child);
                }
            }
            const touched = [path];
            for (const type of ownEntry(ASSET_CATEGORY_TYPE_NAMES, category) ?? []) {
                const shardPath = liveDocumentPath({ doc: "assets", assetType: type });
                const records = view.get(shardPath) as Record<string, Record<string, unknown>> | undefined;
                if (records === undefined) continue;
                let changed = false;
                for (const record of Object.values(records)) {
                    if (typeof record.groupId === "string" && doomed.has(record.groupId)) {
                        delete records[record.id as string];
                        changed = true;
                    }
                }
                if (changed) touched.push(shardPath);
            }
            for (const id of doomed) delete folders[id];
            return { changed: true, touched };
        }
        case "restore-asset-folder": {
            const touched = [path];
            for (const folder of op.folders) {
                if (typeof folder.id === "string" && !isForbiddenRecordKey(folder.id)) folders[folder.id] = { ...(folder as Record<string, unknown>) };
            }
            for (const { assetType, record } of op.assets) {
                const shardPath = liveDocumentPath({ doc: "assets", assetType });
                const records = (view.get(shardPath) as Record<string, Record<string, unknown>> | undefined) ?? {};
                if (view.get(shardPath) === undefined) view.set(shardPath, records);
                const id = (record as { id?: unknown }).id;
                if (typeof id === "string" && !isForbiddenRecordKey(id)) {
                    records[id] = { ...(record as Record<string, unknown>) };
                    touched.push(shardPath);
                }
            }
            return { changed: true, touched };
        }
        default:
            throw unknownVerb(op);
    }
}

/**
 * The file transfers an asset operation brings with it: what the server has to collect before a
 * snapshot can hold the bytes, and what every Studio fetches to have the file. Empty for an
 * operation whose bytes are already somewhere in the project (a duplicate, an undo from the trash).
 *
 * Total: an operation is another machine's, and whatever shape it has, this names transfers or
 * names none. It names none for an asset the applier does not file (`isLiveAssetBytes`), and none
 * for an asset with a part whose path leaves it - a Studio refuses every byte of such an asset
 * (`payloadWorkForBytes`), and whoever reads this writes at the path it answers.
 */
export function assetBytesOf(op: ProjectOp): Array<{ assetType: string; assetId: string; transferId: string; path: string | null; size: number; digest: string }> {
    const found: Array<{ assetType: string; assetId: string; transferId: string; path: string | null; size: number; digest: string }> = [];
    const name = (assetType: string, assetId: unknown, bytes: unknown): void => {
        if (typeof assetId !== "string" || !isLiveAssetBytes(bytes) || bytes.from !== "transfer") return;
        if (!bytes.parts.every(part => part.path === null || bundlePathIsInside(part.path))) return;
        for (const part of bytes.parts) found.push(assetPartOf(assetType, assetId, part));
    };
    if (op.op === "create-assets") {
        const creates: readonly unknown[] = Array.isArray(op.creates) ? op.creates : [];
        for (const create of creates) {
            if (create === null || typeof create !== "object") continue;
            const { record, bytes } = create as { record?: unknown; bytes?: unknown };
            name(op.assetType, record === null || typeof record !== "object" ? undefined : (record as { id?: unknown }).id, bytes);
        }
    } else if (op.op === "replace-asset-content") {
        name(op.assetType, op.assetId, op.bytes);
    }
    return found;
}

/**
 * One transfer of one asset, field by field. Never the part spread over the asset: a part is what
 * another machine sent, and one carrying an `assetId` of its own would otherwise name its bytes as
 * some other asset's.
 */
function assetPartOf(assetType: string, assetId: string, part: { transferId: string; path: string | null; size: number; digest: string }) {
    return { assetType, assetId, transferId: part.transferId, path: part.path, size: part.size, digest: part.digest };
}

/**
 * A whole file's transfer, when a `put-file` sends its bytes through the blob store: the server
 * collects them and writes them at the file's path in the next saved version.
 */
export function fileBytesOf(document: ProjectDocument, op: ProjectOp): { path: string; transferId: string; digest: string; size: number } | undefined {
    if (document.doc !== "file" || op.op !== "put-file" || op.content === null || typeof op.content !== "object" || !("blob" in op.content)) {
        return undefined;
    }
    const transfer = fileTransferOf(op.content.blob);
    // The path is the one the edit was addressed to, which is the one that was checked. The transfer
    // is read field by field: spread here, a `path` riding inside it replaced the checked one, and
    // the server writes the bytes wherever this answers.
    return transfer === null ? undefined : { path: document.path, ...transfer };
}

/**
 * A whole file's transfer as `put-file` names one, or null when what arrived is not exactly that:
 * an id, a SHA-256 in lowercase hex, a length, and nothing else. "Nothing else" is part of the shape
 * because whatever reads this next may take a field it finds for its own.
 */
function fileTransferOf(blob: unknown): { transferId: string; digest: string; size: number } | null {
    if (blob === null || typeof blob !== "object" || Array.isArray(blob)) {
        return null;
    }
    const { transferId, digest, size } = blob as { transferId?: unknown; digest?: unknown; size?: unknown };
    if (typeof transferId !== "string" || typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)
        || typeof size !== "number" || !Number.isInteger(size) || size < 0) {
        return null;
    }
    if (Object.keys(blob).some(key => key !== "transferId" && key !== "digest" && key !== "size")) {
        return null;
    }
    return { transferId, digest, size };
}

/* ------------------------------------------------------------------ whole files */

function applyPutFile(view: KernelProjectView, path: string, op: TeamFileOp): ProjectOpApplied {
    if (!isTeamFilePath(path)) {
        throw new Error(`not a file a team project shares: ${path}`);
    }
    const before = view.get(path);
    if (op.content === null) {
        if (before === undefined) return { changed: false, touched: [] };
        view.delete(path);
        return { changed: true, touched: [path] };
    }
    const content = op.content as TeamFileContent;
    let next: unknown;
    if (isProjectDocumentPath(path)) {
        // A document sent whole - an offline edit to it - is checked exactly as reading it is.
        if (!("encoding" in content) || content.encoding !== "utf8" || typeof content.data !== "string") {
            throw new Error(`a document is put as text: ${path}`);
        }
        next = parseProjectFile(path, content.data);
    } else if ("blob" in content) {
        const blob = fileTransferOf(content.blob);
        if (blob === null) {
            throw new Error(`a file's transfer is malformed: ${path}`);
        }
        next = { $file: 1, blob };
    } else {
        if ((content.encoding !== "utf8" && content.encoding !== "base64") || typeof content.data !== "string") {
            throw new Error(`a file's content is malformed: ${path}`);
        }
        next = { $file: 1, encoding: content.encoding, data: content.data };
    }
    if (before !== undefined && JSON.stringify(before) === JSON.stringify(next)) {
        return { changed: false, touched: [] };
    }
    view.set(path, next);
    return { changed: true, touched: [path] };
}

function contextFor(kind: DocumentKind, path: string, text: string): DocumentParseContext {
    return {
        path,
        corrupt(reason, options) {
            throw new DocumentCorruptError({ kind, path, reason, text, ...options });
        },
    };
}

function unknownVerb(op: { op: string }): Error {
    return new Error(`this kernel does not know the operation ${JSON.stringify(op.op)}`);
}
