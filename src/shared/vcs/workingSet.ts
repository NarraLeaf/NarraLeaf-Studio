import { ATOMIC_WRITE_TEMP_PATTERN, ATOMIC_WRITE_TEMP_SUFFIX } from "@shared/utils/atomicWriteTemp";

/**
 * What is under version control: the whole project directory, minus caches and
 * derived files that are not content.
 *
 * The default is deliberately "everything". A version control system that only
 * tracks the file types it knows about loses the author's work the first time they
 * put something unexpected in the project - and they will never find out until they
 * need it back. So the interesting part of this module is the exclusion list, and
 * every entry on it has to justify itself.
 *
 * Two representations of the same policy live here, and they MUST agree:
 *
 *  - {@link isVersioned}, the predicate Studio reasons with.
 *  - {@link workingSetIgnorePatterns}, the glob lines written into the repository's
 *    ignore file, which is what the backend actually enforces during a scan.
 *
 * They are generated from one table for that reason. A predicate that says a file is
 * versioned while the backend's filter drops it is the worst failure this milestone
 * can produce: the author is shown a file as protected, every commit silently omits
 * it, and the divergence only surfaces when they try to restore it.
 *
 * **Shared rather than main-only**, and nothing here may import `fs` or `path`. The
 * scan and the ignore file belong to the main process, but the renderer asks the same
 * question - which files a change list may show, which edits a write path is allowed
 * to make - and a renderer-side copy of the table is precisely the drift described
 * above with a process boundary hiding it. The walk that needs a filesystem stays in
 * main (`managers/vcs/workingSet.ts`) and imports the predicate from here.
 *
 * The pattern semantics below are measured against the real library (v0.8.5), not
 * assumed from familiarity with gitignore:
 *
 *  - a single-segment pattern matches at ANY depth (`dist` also excludes `sub/dist`)
 *  - a multi-segment pattern is anchored to the repository root
 *  - a leading `/` anchors a single-segment pattern to the root
 *  - `*.ext` matches at any depth; `#`-prefixed lines are inert
 */

/**
 * Excluded only at the project root.
 *
 * Anchored on purpose. These are ordinary English words that an author may
 * legitimately use for content - an asset folder called `dist`, a story folder
 * called `cache` - and the backend matches a bare single-segment pattern at every
 * depth. Unanchored, `node_modules` would be right and `dist` would silently drop
 * `assets/content/dist/`, which is exactly the "file the author thinks is versioned
 * and is not" failure.
 */
const ROOT_EXCLUDED_DIRECTORIES: readonly string[] = [
    /** Build output. */
    "dist",
    /** Thumbnails and other derived artefacts, rebuilt on demand. */
    "editor/cache",
    /** Locally cached copies of remote assets; the reference is versioned, not the copy. */
    "editor/assets/remote",
    /**
     * Declarations generated for the author's scripts: the host API, and this project's own ids as
     * literal types. Rewritten whenever a name they mention changes, so versioning them would put a
     * generated diff in the history of every rename. Studio writes them again when the project
     * opens, so a fresh clone type-checks without them having been carried.
     */
    "scripts/.narraleaf",
];

/**
 * Excluded wherever they appear.
 *
 * Every name here is owned by a tool or by the operating system and can never be
 * author content, so matching at any depth costs nothing and catches the cases
 * anchoring would miss - a `.git` checkout dropped inside `assets/`, a second
 * project nested in the tree, a `.DS_Store` in every folder a Mac user opened.
 */
const EXCLUDED_NAMES: ReadonlySet<string> = new Set([
    /** The repository itself. Lore excludes it intrinsically; listed so this predicate agrees. */
    ".lore",
    /** Studio's per-machine state: panel layout, build and preview output, quarantine. */
    ".nlstudio",
    ".git",
    ".DS_Store",
    "Thumbs.db",
    /**
     * A dependency tree, wherever it sits. Owned by a package manager and restorable from the
     * manifest beside it, so it is never the author's content no matter where it turns up.
     *
     * Unanchored, unlike the ordinary words above, and the distinction is the whole point of the
     * two lists: `dist` and `cache` are plausible names for a folder of the author's own, while
     * nobody names an asset folder `node_modules`. It was anchored to the root until scripts
     * arrived, and the author's install lands in `scripts/node_modules` - so anchored, the first
     * `npm install` in a versioned project committed every byte of every dependency.
     */
    "node_modules",
]);

/**
 * Notably NOT excluded: `resources/icons/derived/`.
 *
 * Those PNGs are baked from the author's master image, but they ship inside the
 * package and the bake deliberately never rewrites an unchanged file - they are
 * project content that happens to have been generated, not cache. The same call was
 * already made when they were placed under `resources/` rather than under a cache
 * directory (see ProjectNameConvention.ProjectIconDerived).
 */

/** Header written above the generated patterns. `#` lines are measured to be inert. */
const IGNORE_FILE_HEADER: readonly string[] = [
    "# Written by NarraLeaf Studio when version control was enabled for this project.",
    "# Studio's own copy of these rules is compiled in and it does not read this file,",
    "# so editing a line changes what the repository stores without changing what",
    "# Studio reports.",
];

/**
 * The exclusion policy as glob lines, in the order they are written.
 *
 * Exported so a test can hold it against {@link isVersioned} - the two encode the
 * same rules in different languages and nothing but a test keeps them honest.
 */
export function workingSetIgnorePatterns(): string[] {
    return [
        ...ROOT_EXCLUDED_DIRECTORIES.map((directory) => `/${directory}/`),
        ...[...EXCLUDED_NAMES],
        // Derived from the suffix the atomic writer actually appends rather than
        // spelled out again: a scratch file that reaches a commit is a half-written
        // document in permanent history, and the two constants drifting apart is the
        // only way that happens.
        `*${ATOMIC_WRITE_TEMP_SUFFIX}`,
    ];
}

/** The full text of the repository's ignore file, header included. */
export function renderWorkingSetIgnoreFile(): string {
    return [...IGNORE_FILE_HEADER, "", ...workingSetIgnorePatterns(), ""].join("\n");
}

/**
 * Whether one repository-relative path belongs under version control.
 *
 * Pure and total: anything outside the working set - including a path that escapes
 * the repository - answers false rather than throwing, because the question being
 * asked is "should this be versioned", and the answer for those is no.
 *
 * Accepts either separator; callers on Windows have both spellings in hand.
 */
export function isVersioned(repositoryRelativePath: string): boolean {
    return versioned(splitRelative(repositoryRelativePath), EXCLUDED_NAMES, ROOT_EXCLUDED_DIRECTORIES);
}

function versioned(segments: readonly string[], names: ReadonlySet<string>, roots: readonly string[]): boolean {
    if (segments.length === 0) return false;
    if (segments.some((segment) => segment === ".." || names.has(segment))) return false;

    const relative = segments.join("/");
    if (ATOMIC_WRITE_TEMP_PATTERN.test(relative)) return false;

    return !roots.some((directory) => relative === directory || relative.startsWith(`${directory}/`));
}

/**
 * Characters HFS+ leaves out when it compares names: `.g\u200cit` is `.git` there. The list git guards
 * `.git` with.
 */
const IGNORED_BY_HFS = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;

/**
 * One segment as a filesystem that ignores case and form compares it.
 *
 * Lower, upper, lower rather than one pass: some letters are not their pair's inverse. U+0131
 * (dotless i) and U+017F (long s) upper-case to `I` and `S`, and U+212A (the Kelvin sign)
 * lower-cases to `k`, so each of them names the plain letter's file on a disk that folds case.
 *
 * ⚠ **Wider than any one filesystem's table, on purpose.** A letter whose other case is several
 * letters becomes them - `ß` is `ss`, the `ﬁ` ligature is `fi` - which NTFS and HFS+ keep apart.
 * What is asked of the result is whether a path could be one of the names kept out or one of the
 * paths reserved for a document, and a spelling refused too many costs one file that does not
 * travel. Every letter a one-to-one table brings to ASCII this brings there too (checked over the
 * whole of Unicode when the two were made one). Trailing dots and spaces go as Windows drops them.
 */
function foldSegment(segment: string): string {
    return segment
        .replace(IGNORED_BY_HFS, "")
        .normalize("NFC")
        .toLowerCase()
        .toUpperCase()
        .toLowerCase()
        .replace(/[. ]+$/, "");
}

/**
 * A path as a filesystem that ignores case and form compares it. Rules that go by path ask of this
 * too: what a path that arrived is compared in, against the names the working set excludes and
 * against any path that is reserved for something.
 */
export function foldPath(repositoryRelativePath: string): string {
    return splitRelative(repositoryRelativePath).map(foldSegment).join("/");
}

/**
 * The shape of an NTFS short name: at most eight characters ending in `~` and digits, and at most
 * three of extension. Windows answers `GIT~1` for `.git` and `NLSTUD~1` for `.nlstudio`, and after
 * four clashes a hashed form (`NL1A2B~1`) nobody can list ahead of time - so the shape is refused,
 * not a table of names.
 */
function isShortNameShape(segment: string): boolean {
    const dot = segment.indexOf(".");
    const base = dot < 0 ? segment : segment.slice(0, dot);
    const extension = dot < 0 ? "" : segment.slice(dot + 1);
    return base.length <= 8 && /^[^~]+~\d+$/.test(base) && extension.length <= 3 && !extension.includes(".");
}

/** Reserved on Windows whatever follows the first dot: `nul`, `NUL.txt`, `aux.tar.gz`. */
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9\u00b9\u00b2\u00b3])$/i;

/**
 * Whether Windows would open something other than what the segment spells: it drops trailing dots
 * and spaces (`.git.` is `.git`), reads a colon as a stream of the name before it
 * (`.git::$INDEX_ALLOCATION` is the directory `.git`), answers to short names, and keeps `CON`,
 * `NUL` and their kin for devices whatever extension follows. A control character is no part of
 * a name there at all.
 */
function isRespelledSegment(segment: string): boolean {
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f-\u009f:]/.test(segment) || /[. ]$/.test(segment)) return true;
    return isShortNameShape(segment) || WINDOWS_DEVICE_NAME.test(segment.split(".")[0].replace(/ +$/, ""));
}

const FOLDED_EXCLUDED_NAMES: ReadonlySet<string> = new Set([...EXCLUDED_NAMES].map(foldSegment));
const FOLDED_ROOT_EXCLUDED_DIRECTORIES: readonly string[] = ROOT_EXCLUDED_DIRECTORIES.map(foldPath);

/**
 * Whether a path **that arrived from somewhere else** names a versioned file on every filesystem.
 *
 * {@link isVersioned} is asked about paths read off this machine's disk, where a name is already
 * what the filesystem made of it. A path a teammate or a server sends is a spelling this machine
 * has yet to resolve, and Windows and macOS resolve many spellings to one file: `.GIT/config`,
 * `.git./config`, `GIT~1/config` and `.git::$INDEX_ALLOCATION/config` are all the repository's own
 * configuration there, and every one of them passes a rule that compares names exactly. A file
 * written to such a path lands in the directory the rule exists to keep out - and `.git/config`
 * runs a command the next time git touches the folder.
 *
 * So a path from elsewhere has to be spelled one way only - forward slashes, no empty, `.` or `..`
 * segment, nothing Windows would respell - and has to be versioned both as written and as a
 * filesystem that ignores case and form compares it.
 *
 * ⚠ **Not a replacement for {@link isVersioned}, and deliberately not folded into it.** That
 * predicate decides what a local repository commits and must agree with the ignore file line for
 * line. A project that already holds `Notes~1.txt`, a folder called `Dist`, or on macOS a file
 * called `aux.ts` has them in its history; tightening the predicate would take them out of every
 * later commit without a word. Such a file stays versioned here and simply does not travel.
 */
export function isPortableVersionedPath(repositoryRelativePath: string): boolean {
    // Asked of what arrived, before anything is known of it: not a string is not a path.
    if (typeof repositoryRelativePath !== "string") return false;
    const segments = splitRelative(repositoryRelativePath);
    if (segments.join("/") !== repositoryRelativePath || segments.some(isRespelledSegment)) return false;
    if (!versioned(segments, EXCLUDED_NAMES, ROOT_EXCLUDED_DIRECTORIES)) return false;

    const folded = segments.map(foldSegment);
    if (folded.some((segment) => segment === "" || segment === ".")) return false;
    return versioned(folded, FOLDED_EXCLUDED_NAMES, FOLDED_ROOT_EXCLUDED_DIRECTORIES);
}

/** Path to segments, tolerating either separator, a leading `./`, and trailing slashes. */
function splitRelative(repositoryRelativePath: string): string[] {
    return repositoryRelativePath
        .split(/[\\/]+/)
        .filter((segment) => segment.length > 0 && segment !== ".");
}
