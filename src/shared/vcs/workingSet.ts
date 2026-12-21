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
    const segments = splitRelative(repositoryRelativePath);
    if (segments.length === 0) return false;
    if (segments.some((segment) => segment === ".." || EXCLUDED_NAMES.has(segment))) return false;

    const relative = segments.join("/");
    if (ATOMIC_WRITE_TEMP_PATTERN.test(relative)) return false;

    return !ROOT_EXCLUDED_DIRECTORIES.some(
        (directory) => relative === directory || relative.startsWith(`${directory}/`),
    );
}

/** Path to segments, tolerating either separator, a leading `./`, and trailing slashes. */
function splitRelative(repositoryRelativePath: string): string[] {
    return repositoryRelativePath
        .split(/[\\/]+/)
        .filter((segment) => segment.length > 0 && segment !== ".");
}

/**
 * Whether a path names one file of the working set, and the same one, on every machine.
 *
 * {@link isVersioned} answers for a path this machine found on its own disk, where the filesystem
 * has already decided what the path means. This answers for a path that **arrived** - from a Team
 * server, or from a teammate through one - and will be written on machines whose filesystems read
 * it differently from the one that sent it. Windows and macOS fold case, so `.NLStudio/x` is
 * Studio's own state and `.GIT/hooks/x` is the repository's hooks; Windows drops trailing dots and
 * spaces (`.lore./x`), answers to a folder's short name (`NLSTUD~1`), reads `a:b` as a stream of
 * the file `a`, and keeps `CON`, `NUL` and their kin for devices whatever extension follows. A path
 * that is ordinary where it was written and one of those where it lands is how a file the working
 * set excludes gets written from outside.
 *
 * So this is stricter in two ways. It takes **one spelling only** - forward slashes, no empty, `.`
 * or `..` segment, nothing absolute - so that two strings cannot name one file. And it refuses any
 * path one of those machines would read as something else: a segment with a colon or a control
 * character, ending in a dot or a space, holding `~` before a digit, or named for a device; and
 * any path that {@link isVersioned} excludes once its case is folded.
 *
 * ⚠ **Not a replacement for {@link isVersioned}, and deliberately not folded into it.** That
 * predicate decides what a local repository commits and must agree with the ignore file line for
 * line. A project that already holds `Notes~1.txt`, a folder called `Dist`, or on macOS a file
 * called `aux.ts` has them in its history; tightening the predicate would take them out of every
 * later commit without a word. Such a file stays versioned here and simply does not travel.
 */
export function isPortableWorkingPath(relativePath: string): boolean {
    if (typeof relativePath !== "string" || relativePath.length === 0) return false;
    if (!relativePath.split("/").every(isPortableSegment)) return false;
    return isVersioned(relativePath) && !isExcludedOnceFolded(foldWorkingPath(relativePath));
}

/** {@link isVersioned}'s three tests, asked of a folded path against the same tables, folded. */
function isExcludedOnceFolded(folded: string): boolean {
    const excluded = new Set([...EXCLUDED_NAMES].map(foldSegment));
    if (folded.split("/").some((segment) => excluded.has(segment))) return true;
    if (ATOMIC_WRITE_TEMP_PATTERN.test(folded)) return true;
    return ROOT_EXCLUDED_DIRECTORIES.map(foldWorkingPath).some(
        (directory) => folded === directory || folded.startsWith(`${directory}/`),
    );
}

/**
 * A path in the form two spellings of one file share on a filesystem that folds case: what a path
 * that arrived is compared in, against the names the working set excludes and against any path
 * that is reserved for something.
 *
 * Folded the way those filesystems fold - one character to one character, so `ß` stays `ß` - and
 * without the characters macOS leaves out of a comparison altogether, which is how `.g\u200cit` was
 * once `.git`. Trailing dots and spaces go as Windows drops them.
 */
export function foldWorkingPath(relativePath: string): string {
    return relativePath.split("/").map(foldSegment).join("/");
}

/** Left out of a file name comparison by HFS+ and its successors. The list git guards `.git` with. */
const IGNORED_IN_COMPARISON = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;

function foldSegment(segment: string): string {
    let folded = "";
    for (const character of segment.normalize("NFC").replace(IGNORED_IN_COMPARISON, "")) {
        // Up and back down, because that is the direction the tables go: `ſ` and the Kelvin sign
        // are `S` and `K` to them. A character whose other case is several characters has no
        // entry there and stays itself.
        const upper = character.toUpperCase();
        const one = [...upper].length === 1 ? upper : character;
        const lower = one.toLowerCase();
        folded += [...lower].length === 1 ? lower : one;
    }
    return folded.replace(/[. ]+$/, "");
}

/** Reserved on Windows whatever follows the first dot: `nul`, `NUL.txt`, `aux.tar.gz`. */
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9\u00b9\u00b2\u00b3])$/i;

function isPortableSegment(segment: string): boolean {
    if (segment === "" || segment === "." || segment === "..") return false;
    // A backslash is a separator on one of the machines; a colon opens a stream or a drive there.
    if (/[\\:]/.test(segment)) return false;
    if (/[\u0000-\u001f\u007f-\u009f]/.test(segment)) return false;
    if (/[. ]$/.test(segment)) return false;
    // A short name: `NLSTUD~1` is `.nlstudio` to a volume that generates them.
    if (/~\d/.test(segment)) return false;
    const stem = segment.split(".")[0].replace(/ +$/, "");
    return !WINDOWS_DEVICE_NAME.test(stem);
}
