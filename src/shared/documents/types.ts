// Type-only in both directions: `diff.ts` names a {@link DocumentKind} and this file names a
// {@link DocumentDiff}, and a value import either way would make that a real module cycle.
import type {DocumentDiff, DocumentMerge3} from "./diff";

/**
 * What a versioned editor document is, from the outside.
 *
 * Today the eight document services each hold their own read/validate/migrate/write
 * logic, which is why nothing else in Studio can answer "what does this file
 * contain?" without importing a renderer service. Version control has to: the main
 * process reads blobs out of a revision that no service ever loaded, and has to
 * parse and summarise them with the renderer nowhere in the picture. A spec is that
 * knowledge, extracted to somewhere both processes can reach.
 */

/**
 * The document formats the project is made of.
 *
 * A closed union rather than a bare string so a typo cannot register a spec nobody
 * will ever look up. H2 owns the mapping from these to the eight services and may
 * add members as it goes; the list is drawn from the on-disk layout declared in
 * `ProjectNameConvention`.
 */
export type DocumentKind =
    | "project"
    | "story-index"
    | "story"
    | "story-animation-index"
    | "story-animation"
    | "ui-document"
    | "ui-graphs"
    | "variables"
    | "audio-tracks"
    /** The project's palette, at `editor/brand.json`. Cross-cutting, like the two above it. */
    | "brand"
    /** The build variants the project ships as, at `editor/app-tags.json`. */
    | "app-tags"
    /**
     * The DLC the project ships beside its builds, at `editor/dlc.json`.
     *
     * A sibling of `app-tags` rather than part of it: a build is exactly one variant, and has any
     * number of DLC installed beside it.
     */
    | "dlc"
    /** The words the project spells on purpose, at `editor/dictionary.json`. */
    | "dictionary"
    /** Review threads on story rows, at `editor/story-comments.json`. Never compiled. */
    | "story-comments"
    /** The transforms the project saved to reuse, at `editor/transform-presets.json`. */
    | "transform-presets"
    /** The project's own story commands, at `editor/story/commands.json`. */
    | "story-commands"
    /** What one save slot carries besides the engine's own record, at `editor/save-schema.json`. */
    | "save-schema"
    /** The asset sets the project declares, at `editor/asset-sets.json`. */
    | "asset-sets"
    | "localization"
    | "localization-keys"
    | "voice"
    | "assets-metadata"
    | "assets-groups"
    /**
     * The project's cast, at `editor/services/character.json`.
     *
     * Not one of the fourteen above and not derived from the same list: it is a service STORE, and
     * the only one in `editor/services/` that holds the author's content rather than Studio's own
     * state (`@shared/vcs/serviceStores` is what decides that). It is a kind here because the
     * motivating example of a semantic diff is a character's - "Alice's angry differential points at
     * a different image" - and without a spec that sentence has no model that can express it.
     */
    | "characters";

/**
 * One number worth showing about a document, e.g. how many scenes a story has.
 *
 * `key` is a stable identifier for the history UI to translate, not display text -
 * a spec returning "scenes" here would otherwise hard-code English into a diff view
 * that has a zh catalogue.
 */
export interface DocumentSummaryCount {
    readonly key: string;
    readonly value: number;
}

/** The one-line identity of a document, for history and diff lists. */
export interface DocumentSummary {
    /**
     * The name the author gave this document, e.g. a story's title. Empty when the
     * document has no authored name (a variable registry has none); the UI already
     * knows the {@link DocumentKind} and falls back to a translated label for it.
     * Never a file path - the path is shown separately and would be redundant here.
     */
    readonly title: string;
    readonly counts: readonly DocumentSummaryCount[];
}

/** What {@link DocumentSpec.parse} is told about the bytes it was handed. */
export interface DocumentParseContext {
    /** Project-relative, forward slashes. Some documents carry their id only in their path. */
    readonly path: string;
    /**
     * Reject the document, naming what is wrong with it.
     *
     * Returns `never`, so a validator can `return context.corrupt(...)` in a branch
     * that has to produce a value. The thrown error carries the original bytes,
     * which is what makes quarantine possible without re-reading the file.
     */
    corrupt(reason: string, options?: {cause?: unknown; defect?: DocumentDefect}): never;
}

/**
 * Everything the rest of Studio needs to know about one document format.
 *
 * `parse` is required to be total: it either returns a value of the current schema
 * version - migrating whatever older shape it was handed - or throws
 * {@link DocumentCorruptError}. Returning a half-migrated document is the one
 * outcome that must not happen, because the next save would write it back.
 */
export interface DocumentSpec<T> {
    readonly kind: DocumentKind;

    /** Schema version `parse` migrates up to and `serialize` writes. */
    readonly version: number;

    /**
     * Project-relative path patterns this spec owns, e.g.
     * `editor/story/stories/<storyId>/storydoc.json`. Declarative rather than only a
     * predicate because the registry has to detect two specs claiming one path at
     * registration time, and predicates cannot be compared. See `documentPath.ts`.
     */
    readonly paths: readonly string[];

    /** Whether `relativePath` is one of this spec's documents. Windows separators are accepted. */
    matches(relativePath: string): boolean;

    /**
     * Where a document identified by `parameters` lives, e.g.
     * `pathFor({storyId})`. The counterpart to `matches`: reading starts from a path,
     * saving starts from an id, and both have to name the same file.
     *
     * Throws rather than returning a best effort - a path built from a missing or
     * malformed parameter is a save that lands somewhere nothing will look.
     */
    pathFor(parameters?: Readonly<Record<string, string>>): string;

    /**
     * The bytes of one of these documents, as the `raw` value {@link parse} is handed.
     *
     * The counterpart of {@link serialize}, and it exists for the same reason: a format that is
     * not JSON at all has to be able to say so. Every reader used to spell `JSON.parse` itself
     * before it reached a spec, so the project configuration - which is msgpack - could not be
     * read even with a spec registered for it, and reported as a number of bytes.
     *
     * `path` is the document's own path, because one spec may own two names that are two eras of
     * the same document and are not the same format. Throwing is how this says the bytes are not
     * of this format; the caller reports that and compares the file some other way.
     */
    decode(bytes: Uint8Array, path: string): unknown;

    parse(raw: unknown, context: DocumentParseContext): T;

    /** Canonical bytes, including the trailing newline. */
    serialize(document: T): string;

    summarize(document: T): DocumentSummary;

    /**
     * The differences between two of these documents that the author would call changes.
     *
     * **Optional, and absent is a normal answer, not a gap to be filled in.** A format
     * whose interesting changes are already what a generic walk finds gains nothing from
     * a bespoke implementation, and the diff engine degrades openly - it runs
     * {@link summarize} on both sides instead and marks the result as a lesser tier, so
     * nothing pretends a semantic answer was given.
     *
     * An implementation must be **pure and must not throw**. It runs in the main process
     * over documents that came out of a repository, on the path that builds the whole
     * change list for a revision: one throw does not lose one document's changes, it
     * loses every document's. A document this spec cannot make sense of is answered with
     * fewer changes, never with an exception.
     *
     * `limit` is a hard budget on how many changes to build, not a suggestion. The
     * engine re-truncates anything over it, and truncating a list that was built in an
     * arbitrary order discards arbitrary changes - so an implementation that expects to
     * exceed the budget has to order before it stops, the same discipline
     * `buildDocumentDiff` applies.
     */
    diff?(base: T, head: T, options: {limit: number}): DocumentDiff;

    /**
     * Whether two of these documents differ in nothing the author did - only in what Studio stamps
     * for itself, such as a copy of another document's save time.
     *
     * **Optional, and absent means every difference counts.** A comparison leaves out a document
     * this answers true for, and so does the list of uncommitted changes: a row for it would name a
     * file the author never touched and open onto nothing they could recognise.
     *
     * Declared by the format rather than inferred from an empty {@link diff}, because the two are
     * different claims. An empty diff can also be a field the implementation does not know about,
     * and a file dropped for that reason is a change the author is never told of. So an
     * implementation compares everything except the stamps it names, and answers false when in doubt.
     *
     * Pure and non-throwing, for the reason {@link diff} is.
     */
    sameToAuthor?(base: T, head: T): boolean;

    /**
     * Merge two versions of this document that were written from a common starting point.
     *
     * **Optional, and absent is a normal answer**, like {@link diff}. A format with no
     * implementation here is resolved whole - take mine or take theirs - which is what the
     * first tier of conflict resolution does for every document including binary assets, and
     * which is by itself enough to make a merge finishable. This is the second tier: the
     * author decides one entry at a time instead of one file at a time.
     *
     * Three properties are the contract rather than the implementation's business:
     *
     *  - **`base` absent means add/add.** Both sides created this document independently and
     *    there is nothing they started from. It must NEVER be treated as an empty document:
     *    an empty base makes every entry on both sides look like an addition, every one of
     *    them merges automatically, and the author is handed a document neither of them wrote
     *    with nothing reporting that a decision was taken. Answer conflicts instead.
     *  - **A path with an open conflict holds base** - mine when there is no base - so that
     *    {@link DocumentMerge3.document} is a complete, serializable document of this format
     *    at every point, including halfway through resolving. The author can stop, the file
     *    can be written, the merge can be resumed.
     *  - **Decisions are addressed by the same `path` a `DocumentChange` uses.** Comparing and
     *    resolving are one list seen twice; a second addressing scheme would break the one
     *    premise the whole surface is built on.
     *
     * Pure and non-throwing, for the reason {@link diff} is: it runs in the main process over
     * documents that came out of a repository, and a throw here does not cost one document's
     * merge but the whole merge. A document this spec cannot make sense of is answered with a
     * conflict - in the last resort one whole-document conflict at the empty path, which is
     * how a spec says "I cannot merge this, decide it whole" without pretending otherwise.
     */
    merge3?(base: T | undefined, mine: T, theirs: T): DocumentMerge3<T>;
}

/**
 * A spec whose document type is not known at the use site.
 *
 * `DocumentSpec<unknown>` would be the honest type, but `T` appears in both argument
 * and return position, so a concrete spec only assigns to it through TypeScript's
 * method-parameter bivariance - a hole that silently disappears if these members are
 * ever rewritten as property-style function types. `any` states the erasure openly
 * instead of relying on that. Callers that know the type use `DocumentSpec<T>`
 * directly; `loadDocument` and `saveDocument` stay generic for exactly that reason.
 */
export type AnyDocumentSpec = DocumentSpec<any>;

/**
 * What an author can be told about a document that could not be understood, as opposed to the
 * `reason`, which is the parser's own English for the log.
 *
 * Two answers because an author does two different things about them: a file a newer Studio saved
 * is intact and wants that Studio, and anything else is a file to restore from a copy.
 */
export type DocumentDefect =
    /** A newer version of Studio saved it, in a shape this one does not read. */
    | "newerVersion"
    /** It does not parse, or parses into something that is not this kind of document. */
    | "damaged";

export interface DocumentCorruptErrorInit {
    readonly kind: DocumentKind;
    /** Project-relative, forward slashes. */
    readonly path: string;
    readonly reason: string;
    /** The exact text that failed to parse. */
    readonly text: string;
    readonly cause?: unknown;
    /** `damaged` unless the reader recognised a newer version's document. */
    readonly defect?: DocumentDefect;
}

/**
 * A document that could be read from disk but could not be understood.
 *
 * It carries the original text rather than only the path because quarantine has to
 * preserve what was actually read: re-reading the file to copy it races with
 * whatever is still writing to it, and the bytes that get quarantined would then not
 * be the bytes that failed. Distinct from an I/O failure, which is not corruption
 * and must not trigger quarantine.
 */
export class DocumentCorruptError extends Error {
    public readonly kind: DocumentKind;
    public readonly path: string;
    public readonly reason: string;
    public readonly text: string;
    public readonly defect: DocumentDefect;

    constructor(init: DocumentCorruptErrorInit) {
        super(`${init.kind} document at ${init.path} could not be read: ${init.reason}`, {cause: init.cause});
        this.name = "DocumentCorruptError";
        this.kind = init.kind;
        this.path = init.path;
        this.reason = init.reason;
        this.text = init.text;
        this.defect = init.defect ?? "damaged";
    }
}
