/**
 * Studio-facing version control types.
 *
 * Deliberately vendor-neutral: no `Lore` prefix appears here or anywhere above
 * the manager. Lore is pre-1.0 with no semver guarantee and its JS SDK is
 * code-generated from a C header, so the backend is treated as replaceable.
 * See docs/version-control.md.
 */

// Type-only: the document model is where a change is defined, and a diff result is that
// model with two revisions named around it. Re-declaring the shape here would be a second
// definition of a change for the same renderer to draw.
import type { DocumentDiffEntry, DocumentMergeDecision } from "../documents/diff";
import type { DocumentKind } from "../documents/types";
// The capability vocabulary is one list, advertised identically by a server's discovery
// document and its session's opening frame. So the names a version-control screen may gate
// on are the names the socket gates on - see `TeamCapability`, of which this is the alias.
import type { TeamCapability, TeamProblem } from "./team";

/** A revision identifier. Opaque to the renderer; hex at the transport layer. */
export type RevisionId = string;

/**
 * Version control is an OPTIONAL capability.
 *
 * The backend is a Rust shared library that Epic only ships for a subset of
 * platforms - notably there is no Windows ARM64 build and no macOS x64 (Intel)
 * one. On an unsupported host the VCS surface reports itself unavailable and
 * callers hide the feature.
 *
 * Of those two, only Windows ARM64 is a host Studio ships on: the absent
 * darwin-x64 backend is why Studio dropped Intel Macs entirely, version control
 * being core rather than optional. The row below stays because the gate is keyed
 * on platform/arch and a self-built library via LORE_LIB_PATH bypasses it.
 *
 * Never assume availability. Call `getAvailability` once per project view and
 * branch on it; every other VCS call fails on an unsupported host.
 */
export type VcsUnavailableReason =
    /** No native build exists for this OS/arch combination. */
    | "unsupported-platform"
    /** Platform is supported, but the native package is not installed in this build. */
    | "backend-missing"
    /** The native library exists but failed to load (corrupt install, missing CRT, blocked by policy). */
    | "backend-load-failed";

export type VcsAvailability =
    | { available: true }
    | { available: false; reason: VcsUnavailableReason; detail?: string };

/** OS/arch pairs Epic ships a Lore native build for, as of Lore v0.8.5. */
export const VCS_SUPPORTED_PLATFORMS: ReadonlyArray<{ platform: NodeJS.Platform; arch: string }> = [
    { platform: "win32", arch: "x64" },
    { platform: "darwin", arch: "arm64" },
    { platform: "linux", arch: "x64" },
    // linux arm64 is a Graviton/Neoverse (SVE) build; it will not run on generic ARM.
    { platform: "linux", arch: "arm64" },
];

/**
 * Whether a native Lore build exists for this host.
 *
 * Pure and dependency-free so the renderer can use it too. A `true` here means
 * "a build should exist", not "it loaded" - only the main process knows that.
 */
export function isVcsPlatformSupported(
    platform: NodeJS.Platform = process.platform,
    arch: string = process.arch,
): boolean {
    return VCS_SUPPORTED_PLATFORMS.some((p) => p.platform === platform && p.arch === arch);
}

/**
 * Fold a configured name and email into the one string Lore stores.
 *
 * Lore's `identity` is a single per-call global recorded verbatim (see `LoreGlobals`), so an
 * email is not a second field it knows about - it is part of that string or it is nowhere. The
 * `Name <email>` shape is the one every other version-control tool writes and every reader of a
 * history already parses, which is the whole reason to compose rather than invent a separator.
 *
 * Pure and dependency-free, next to {@link isVcsPlatformSupported}, so main can record with it and
 * the renderer can show what will be recorded without either owning the rule.
 *
 * Four cases, and none of them is a defensive branch - all four are reachable from the two Sync
 * settings being independently empty:
 *
 * - both set     -> `Ada Lovelace <ada@example.com>`
 * - name only    -> `Ada Lovelace`
 * - email only   -> `<ada@example.com>`, because dropping the one thing they configured to print
 *                   a name they did not would attribute their revisions to a stranger. Angle
 *                   brackets with nothing before them is exactly how git records the same case.
 * - neither      -> `""`, left for the CALLER to replace with its own unconfigured identity. This
 *                   function does not know what that should be and must not guess: it is the
 *                   difference between "nobody said" and a name.
 */
export function composeVcsIdentity(name: string | undefined, email: string | undefined): string {
    const cleanName = (name ?? "").trim();
    // Angle brackets would nest inside the ones added below and produce an identity no reader can
    // split. Stripped rather than rejected: this runs on every write, and refusing to record
    // because of a stray character in a setting would block committing rather than fix anything.
    const cleanEmail = (email ?? "").trim().replace(/[<>]/g, "");
    if (!cleanEmail) {
        return cleanName;
    }
    return cleanName ? `${cleanName} <${cleanEmail}>` : `<${cleanEmail}>`;
}

/**
 * The branch a repository created by Studio starts on.
 *
 * The backend's choice, not Studio's - nothing here asks for a branch name at init - which is why
 * it is pinned by an integration test against a real repository
 * (`repository.integration.test.ts`) rather than merely written down. It exists because the version
 * surfaces name the branch ONLY when it is not this one: an author who never left it should pay no
 * pixels for a fact that is always true, and an author who used their own `lore` CLI to branch must
 * not be shown a version number that silently belongs to somewhere else. Should upstream rename it,
 * the failure is a red test rather than every install suddenly growing a branch name in its status
 * bar.
 */
export const VCS_DEFAULT_BRANCH = "main";

export interface VcsRepositoryInfo {
    /** Repository root on disk. */
    root: string;
    /** Stable repository identifier. */
    repositoryId: string;
    /** Newest revision on the current branch, if any. */
    head?: RevisionId;
    /**
     * {@link head}'s revision number - monotonic per repository, and what `#12` is made of.
     *
     * Zero in a repository with no revisions, which is the same state {@link head} reports by being
     * absent.
     */
    headNumber: number;
    /**
     * Branch the working tree is on, e.g. `main`.
     *
     * Empty string when the backend did not report one, matching {@link VcsStatus.branch}. A
     * surface deciding whether to SHOW it compares against {@link VCS_DEFAULT_BRANCH}, so "" and
     * the default are treated alike: neither is worth saying.
     */
    branch: string;
}

/**
 * What the author gets to decide when they put a project under version control.
 *
 * Shared rather than main-only because enabling version control is a renderer-driven
 * act - it is the one write that cannot wait for the resolve UI, since without it a
 * project has no repository for anything else to read. Every field is optional; the
 * defaults are what "just turn it on" means.
 */
export interface VcsInitOptions {
    /** Author recorded on the first commit, and persisted into the repository config. */
    identity?: string;
    description?: string;
    message?: string;
    /** Only for a repository created against a known remote; a placeholder is used otherwise. */
    repositoryUrl?: string;
}

/**
 * Why a revision exists: the author asked for it, or the clock did.
 *
 * Both are ORDINARY revisions on the ordinary branch, told apart only by the metadata
 * key below. Deliberately not a separate branch for checkpoints: switching branches
 * moves the working tree, and a checkpoint that touched the author's files would be a
 * background task editing their project.
 */
export type VcsRevisionKind = "commit" | "checkpoint";

/**
 * The repository metadata key that records a {@link VcsRevisionKind}.
 *
 * Namespaced because the repository is not Studio's private store - the author's own
 * `lore` CLI and any future collaborator's client see the same metadata, and an
 * unprefixed `kind` would be a land grab on a shared namespace.
 *
 * A revision with no value here is not a checkpoint. That covers the repository's
 * first commit (written by `initRepository`, which predates kinds) and anything
 * committed by another client, so the history UI must treat "absent" as "show it"
 * rather than as a default of either kind.
 */
export const VCS_REVISION_KIND_KEY = "narraleaf.kind";

/**
 * The refusals the interface has its own words for.
 *
 * A failed call crosses IPC as a sentence, and rendering that sentence is right for anything the
 * backend refuses with a remedy in it ("Branch has diverged, sync to merge remote changes") -
 * translating those would put Studio's guess in front of the server's own answer. It is wrong for
 * these four: three are facts about this installation, and the first is not a failure at all - it
 * is what an author is told when they submit a version having changed nothing, which is an ordinary
 * Tuesday and was arriving as red English text in a Chinese panel.
 *
 * Set as `code` on the error and carried by `ipcHost.failed`. Namespaced because `RequestStatus.code`
 * is shared with everything else that throws, including Node's own `ENOENT`.
 */
export const VcsErrorCode = {
    /** The working tree matches the last version, so there was nothing to record. */
    NothingToCommit: "vcs/nothing-to-commit",
    /** No usable backend on this host: a platform Epic ships no library for, or a broken install. */
    Unavailable: "vcs/unavailable",
    /** A project path this layer will not work in. Reaches an author only through a defect. */
    ProjectPath: "vcs/project-path",
    /** The app is closing and refused to start another call rather than abandoning it. */
    ShuttingDown: "vcs/shutting-down",
    /**
     * Something else holds this project's repository, so it could not be opened.
     *
     * The backend's lock is exclusive and waits rather than failing, so the refusal is Studio's:
     * the wait is given a bound and what is past it is reported. Named because the situation has a
     * remedy an author can carry out - close whatever else has the project - and the backend
     * itself never produces a sentence for it.
     */
    RepositoryLocked: "vcs/repository-locked",
    /** A sync was asked for on a tree with changes nobody has recorded yet. */
    UncommittedChanges: "vcs/uncommitted-changes",
    /**
     * This branch and the server's have both moved on, so a push would not be a fast-forward.
     *
     * The backend's own sentence names the remedy, and for a long time that was the argument for
     * passing it through - but it names it in English, prefixed with the internal verb that failed
     * (`branchPush: Branch has diverged, sync to merge remote changes`), and that reached authors
     * as red text in a Chinese panel. The situation is one this interface has words for, so it is
     * named here and said in the reader's language like the four above it.
     */
    BranchDiverged: "vcs/branch-diverged",
    /**
     * The project is not trusted, so nothing reaches the server it names.
     *
     * Its own code rather than a sentence, so the rail can say it the way every other control that
     * stops for an untrusted project does - in the reader's language, pointing at the status bar.
     */
    ProjectDistrusted: "vcs/project-distrusted",
    /**
     * The server asked for a sign-in, this installation holds one for it, and this project does
     * not use it - never asked, or the author said no.
     *
     * Its own code because the backend's sentence for it is about a missing token, which reads as
     * though nobody had ever signed in; the remedy is the author's answer, in the Team panel.
     */
    SignInUnused: "vcs/sign-in-unused",
} as const;

export type VcsErrorCode = (typeof VcsErrorCode)[keyof typeof VcsErrorCode];

/**
 * When Studio takes a checkpoint on its own initiative.
 *
 * `interval` is the timer; the other three are the unconditional ones, taken at the
 * moments where the next thing that happens can make the current working tree
 * unrecoverable. Every one of them still refuses to make an empty revision - a
 * checkpoint of a tree that has not changed is a lie about the author's history.
 */
export type VcsCheckpointReason =
    /** The `versionControl.checkpointIntervalMinutes` timer, after a versioned write. */
    | "interval"
    /** The author is closing the project; nothing will be watching the tree afterwards. */
    | "project-close"
    /** A production build is about to run. */
    | "build"
    /**
     * A restore is about to overwrite the working tree.
     *
     * The only one taken BEFORE the act rather than around it, because it is the only act
     * that writes over files the author has not seen recorded anywhere. It is also the
     * reason a restore is safe to offer at all, which is why the confirmation says so.
     */
    | "restore"
    /**
     * A live session is about to put this tree on the version the room is running from.
     *
     * Taken for `restore`'s reason and at the same moment - immediately before files the author may
     * never have recorded are written over - and named separately because the two acts are not the
     * same one seen twice. Nobody restored anything: the author joined a room, and this is where
     * whatever they had before that went.
     */
    | "live-session";

export interface VcsCommitOptions {
    /** Recorded verbatim on the revision. Empty means the default for the kind. */
    message?: string;
    /**
     * Who to record as the author. The seam for a logged-in identity; left unset,
     * the main process resolves it from settings.
     */
    identity?: string;
}

export interface VcsCommitResult {
    revision: RevisionId;
    /** Monotonic per repository. */
    number: number;
    /**
     * What this revision was labelled, or absent because it was not labelled at all.
     *
     * Absent for the commit that closes a merge, and that is a recorded trade rather than an
     * oversight: the label is written to the staged revision, and while a merge is staged that
     * write replaces the merge itself. A reader that needs to tell a merge from anything else has
     * the revision's two parents, which is what the history draws it by.
     */
    kind: VcsRevisionKind | undefined;
    /** Files the commit added or changed, as the backend counted them. */
    fileCount: number;
}

/**
 * What the author gets to decide when they put the working tree back to a past revision.
 *
 * There is deliberately no "which files" here. A partial restore is a different feature with a
 * different failure mode (a tree that is half one version and half another, with nothing on screen
 * saying which half), and it is a later milestone.
 */
export interface VcsRestoreOptions {
    /**
     * How the surface that asked names the source revision - `#12`, as the rail spells it.
     *
     * Folded into the recorded message, which is why it must NOT be a translated string: a commit
     * message is permanent repository content that travels to collaborators and outlives the
     * interface language it was written under. A revision number is not language; a sentence is.
     * Absent, the main process names the revision by its short hash instead.
     */
    label?: string;
    identity?: string;
    /**
     * What this rewrite is for, which is what the two revisions it records say.
     *
     * The mechanics are identical either way - enumerate a version, checkpoint, write the working
     * tree to match, record the result - and the sentences are not. `Restore version #12` on the
     * revision a live session recorded would tell a collaborator reading the history that somebody
     * went back to an old version, when what happened is that they joined a room. Absent means
     * `restore`, which is what every surface that offers this to an author asks for.
     */
    purpose?: VcsRestorePurpose;
}

/** Why the working tree is being written to match a version. See {@link VcsRestoreOptions.purpose}. */
export type VcsRestorePurpose = "restore" | "live-session";

/**
 * What a restore did.
 *
 * The shape says the thing the feature is built around: restoring **adds** a revision and never
 * removes one. Nothing between the target revision and the head disappears - the working tree is
 * written to match an older version and that state is then recorded as the newest one.
 */
export interface VcsRestoreResult {
    /** The revision the working tree was put back to. */
    from: RevisionId;
    /**
     * The checkpoint taken before a single byte was written, or null when there was nothing to
     * protect.
     *
     * Null is the ordinary case for a clean tree, and it is not a failure: with nothing uncommitted,
     * the head already IS the pre-restore state, so there is nothing a checkpoint could add.
     */
    checkpoint: VcsCommitResult | null;
    /**
     * The revision the restore recorded, or null when the working tree already matched the target.
     *
     * Also not a failure: restoring to what is already on disk changes nothing, and an empty
     * revision would be a lie about the author's history (see `NothingToCommitError`).
     */
    revision: VcsCommitResult | null;
    /**
     * Why {@link revision} is null, when the reason is a failure rather than an unchanged tree.
     *
     * The two are not interchangeable and a surface must tell them apart: with `revision: null` and
     * no failure, nothing happened because nothing needed to. With a failure, **the author's files
     * have already been replaced** and only the record of it is missing - which is a sentence they
     * have to read, because "the restore failed" is what they would otherwise assume, and the fix
     * (submit a version) is one they can do themselves.
     *
     * Reported here rather than thrown for the same reason: past the write step there is no honest
     * way to answer "it did not happen".
     */
    recordFailure: string | null;
    filesWritten: number;
    /** Files that existed only because they were added after {@link from}. */
    filesRemoved: number;
}

export interface VcsHistoryEntry {
    revision: RevisionId;
    /** Monotonic per repository; usable as a cheap topological rank. */
    number: number;
    /**
     * Direct parent first, second parent of a merge (when present) second.
     * Root revisions have none.
     */
    parents: RevisionId[];
    /**
     * What kind of revision this is, when the caller asked for kinds.
     *
     * Absent both when the caller did not ask and when the revision records no kind,
     * because reading it costs one backend call PER REVISION - there is no batch verb -
     * and a history list that paid for it unconditionally would make opening the panel
     * on a long-lived project a few hundred round trips.
     */
    kind?: VcsRevisionKind;
    /**
     * What the revision says it is, as its author wrote it.
     *
     * Read from the same per-revision metadata call as {@link kind} and gated by the
     * same flag, so it costs nothing extra once kinds are asked for.
     *
     * Optional because it genuinely can be missing: nothing in the backend obliges a
     * revision to carry a message, and one written by another client carries whatever
     * that client wrote. Absent must render as absent - an empty string here would show
     * as a commit with a blank title rather than as one that did not say.
     */
    message?: string;
    /**
     * When the revision was made, in **epoch milliseconds** (UTC).
     *
     * Milliseconds is measured, not assumed: the backend records this key as its
     * numeric metadata type and the value read back off a fresh commit falls inside the
     * wall-clock window around it in ms. Reading it as seconds dates every revision to
     * January 1970; reading a seconds value as ms lands it in the year 56000. Either
     * looks like a UI defect forever.
     */
    timestamp?: number;
    /**
     * Who the backend recorded as the committer.
     *
     * A free-form identity string, not an account: it is whatever the committing client
     * was configured with, so it can be a name, an email, or Studio's own fallback for
     * a project whose author name is unset.
     */
    author?: string;
}

export interface VcsBlobRequest {
    projectPath: string;
    revision: RevisionId;
    /** Repository-relative path. Absolute or escaping paths are rejected. */
    path: string;
}

/** {@link VcsBlobRequest}'s working-tree twin: the same file as it is on disk now. */
export interface VcsWorkingFileRequest {
    projectPath: string;
    /**
     * Repository-relative path. Absolute paths, escaping paths and paths outside version
     * control are rejected rather than skipped.
     */
    path: string;
}

/**
 * One working-tree file's bytes, or the reason they were not read.
 *
 * `contentBase64: null` with a `refusal` is an answer, not a failure: a file too large to draw is
 * an ordinary thing for a project to hold, and the surface says so rather than showing nothing. A
 * path that should never have been asked for is a failure and arrives as one.
 */
export interface VcsWorkingFileRead {
    contentBase64: string | null;
    /** Present exactly when `contentBase64` is null. */
    refusal?: "tooLarge";
}

/**
 * How one path differs from the last commit.
 *
 * A string union rather than the backend's numeric enum: those numbers are ABI, and
 * a renumbering upstream would silently relabel every change in the UI.
 */
export type VcsChangeKind = "added" | "modified" | "deleted" | "moved" | "copied";

export interface VcsFileChange {
    /**
     * REPOSITORY-RELATIVE, which is the opposite of what the write side wants.
     * Anything that feeds a status result back into a stage or restore call has to
     * make it absolute first; both are `string` and the compiler will not object.
     */
    path: string;
    kind: VcsChangeKind;
    /**
     * A directory rather than a file.
     *
     * Directories are reported as changes in their own right - creating one folder
     * with one file in it produces two entries - and the counts include them. Kept
     * rather than filtered out because a directory can change with no file under it
     * changing at all, and because dropping them would leave `counts` describing a
     * different list than `files`. A change list shown to an author usually wants
     * only the entries where this is false.
     *
     * Symbolic links are reported here as files; Studio treats them as ordinary
     * entries everywhere else too.
     */
    directory: boolean;
    /** Working-tree size in bytes; zero for a deletion or a directory. */
    size: number;
    /** Already recorded in the staged revision, so the next commit will include it. */
    staged: boolean;
    /** The working tree differs from the recorded state. */
    dirty: boolean;
    conflicted: boolean;
    /** A conflict nobody has resolved yet - the only kind that blocks a commit. */
    conflictUnresolved: boolean;
    /**
     * The backend reconciled this path on its own, without anyone choosing.
     *
     * The first of three flags that say HOW a conflict was settled, as opposed to the two
     * above, which say whether there is one. They were being decoded and thrown away, and
     * dropping them is how a surface ends up unable to tell "merged automatically" from
     * "the author decided".
     *
     * **Optional because no producer has ever set one.** Measured: a status read taken
     * while a conflicted merge is open reports NO FILES AT ALL - the merge has already
     * recorded its result as the staged revision, so nothing is pending
     * (docs/version-control.md §4.24, pinned in `merge.integration.test.ts`). So `false`
     * and absent mean the same thing here, which is "nobody said", and a caller must not
     * read either as "not settled that way". The paths a merge left open come from
     * {@link VcsMergeState.conflicts}, which is rebuilt from disk rather than from this.
     */
    conflictAutomerged?: boolean;
    /** Settled by taking this project's side. See {@link conflictAutomerged} for the caveat. */
    conflictMine?: boolean;
    /** Settled by taking the incoming side. See {@link conflictAutomerged} for the caveat. */
    conflictTheirs?: boolean;
    /** Where a move or copy came from. Absent for every other kind. */
    fromPath?: string;
}

export interface VcsChangeCounts {
    added: number;
    modified: number;
    deleted: number;
    moved: number;
    copied: number;
}

/**
 * How this branch stands against its remote.
 *
 * Present from the first milestone even though Studio is single-machine until
 * collaboration lands: the same status call already returns all of it, and retrofitting
 * a shape the UI has grown around costs more than carrying it. Every field is false or
 * absent while no remote is configured, which is what "purely local" looks like.
 */
export interface VcsSyncState {
    /** A remote is configured and answered. */
    remoteAvailable: boolean;
    /** The remote accepted this identity. False also means "never asked". */
    remoteAuthorized: boolean;
    /** This branch exists on the remote. */
    remoteBranchExists: boolean;
    /** Local commits the remote does not have. */
    localAhead: boolean;
    /** Remote commits this machine does not have. */
    remoteAhead: boolean;
    remoteRevision?: RevisionId;
}

/**
 * The two URL schemes a sign-in address may use.
 *
 * Measured, not read off a document: the client answers anything else with
 * `no authentication implementation registered for scheme 'http' (available:
 * ["ucs-auth", "https"])`. `http` is the one people will actually type, and it is
 * refused - so the address field validates before a socket is opened rather than
 * passing that sentence on.
 */
export const VCS_SIGN_IN_SCHEMES: readonly string[] = ["https", "ucs-auth"];

/** Whether this address is one the sign-in call would even attempt. */
export function isVcsSignInAddress(url: string): boolean {
    const match = /^([a-z][a-z0-9+.-]*):\/\/[^/?#\s]+\/*$/i.exec(url.trim());
    return match !== null && VCS_SIGN_IN_SCHEMES.includes(match[1].toLowerCase());
}

/**
 * Who a server says this installation is.
 *
 * Everything here is read out of the token the author pasted. The token is issued by
 * the server's operator and carries the account it belongs to, so this is the server's
 * answer rather than something typed into a preference - which is the whole point of
 * signing in at all.
 */
/**
 * What a server has read off one project's repository, when it has read it.
 *
 * **Every field is optional and an empty object is the ordinary answer.** A server
 * records a project the moment it is created and reads its repository afterwards, so
 * between those two moments it answers `history: {}` - an object with no facts in it -
 * and a server older than this claim answers nothing at all. Both mean the same thing,
 * which is that nothing is known, and neither is a project with zero versions.
 *
 * So a reader must decide per field. There is no count to fall back on: `revisions`
 * being absent is not zero, `lastAt` being absent is not the epoch, and a surface that
 * fills either in has invented a fact about somebody's work.
 */
export interface VcsServerProjectHistory {
    /** Revisions on the recorded branch. */
    revisions?: number;
    /** The branch the rest of this describes. */
    branch?: string;
    /** What the repository occupies on the server. */
    bytes?: number;
    /** When the last revision was recorded. Epoch ms. */
    lastAt?: number;
    /** Who recorded it, as the identity written on the revision. */
    lastBy?: string;
    /** The message it was recorded with. */
    lastMessage?: string;
}

/**
 * One project a server holds, as that server lists it.
 *
 * The whole of what an author needs in order to choose one: a name to read, a
 * line about it, who made it, and the remote to clone. **`remote` is the field
 * that matters and the field nobody types** - it is the address that used to
 * have to be passed along by hand, and Studio stores it and shows it to nobody.
 */
export interface VcsServerProject {
    /** The repository id, as the server and `loreserver` both hold it. */
    id: string;
    name: string;
    description: string;
    /** The account that made it, by username; absent for one since deleted. */
    createdBy?: string;
    /** Epoch ms; zero from a server too old to say. */
    createdAt: number;
    /** Where the repository is, e.g. `lore://studio.example.lan:41337`. */
    remote: string;
    /**
     * What the server knows about the work inside it, when it knows anything.
     *
     * Absent from an older server and empty from one that has not read the repository
     * yet - see {@link VcsServerProjectHistory}. Nothing here is ever a default.
     */
    history?: VcsServerProjectHistory;
    /**
     * This account's role in the project, as the server answered it. Absent from a server older
     * than roles, where every account could do everything - which is how its absence is read.
     * Reviewers and viewers cannot open the repository: they read and comment through Team.
     */
    role?: "owner" | "editor" | "reviewer" | "viewer";
}

/**
 * One project this machine already has, by the only identity that survives a rename.
 *
 * **Read off plain files, never by opening the repository.** Lore's repository lock is
 * exclusive and blocking: opening a store another process holds does not fail, it waits
 * for ever, and every later call on that project queues behind it. So this is `.lore/id`
 * and one line of `.lore/config.toml`, and a project that cannot be read this way is
 * simply one with nothing to match on.
 */
export interface VcsLocalRepository {
    /** Where the project is, spelled as the author's history remembers it. Shown, never compared. */
    path: string;
    /** What that history calls it. */
    name: string;
    /** The repository id from `.lore/id`, as hex. Absent when there is nothing to read. */
    repositoryId?: string;
    /** The server it is configured against, as an origin. Absent when it names none. */
    remoteOrigin?: string;
}

export interface VcsServerAccount {
    /**
     * The account id the server keys its stored session by.
     *
     * **Never shown and never asked for.** It is a random identifier, an author has no
     * way to know theirs, and it is only here because the backend's session lookup uses
     * it - see `serverSession.ts`.
     */
    userId: string;
    /** The account's display name, e.g. `Ada Blackwood`. */
    displayName: string;
    /** The account's name on the server, e.g. `ada`. */
    username: string;
    /** The address recorded on revisions, or "" when the token carries none. */
    email: string;
    /**
     * What is recorded as the author of a revision while this session is in force -
     * `composeVcsIdentity` applied to the two fields above.
     */
    identity: string;
    /** When the pasted token stops being accepted. Epoch ms; 0 when it did not say. */
    expiresAt: number;
}

/**
 * Everything a pasted token answers about itself.
 *
 * **The point of this type is the two addresses.** A token names, in `aud`, every remote
 * it may be presented to - the https origin of the endpoint that issued it and the
 * `lore://` origin of the server it is good for. Both were things an author was
 * previously asked to type, having been told them by somebody else, and neither is
 * knowledge they have any way to check. A token that carries them is a token that can be
 * pasted on its own.
 *
 * The fields are empty rather than absent when a token says nothing, because a plain
 * loreserver's token says nothing and that has to stay a working case: then the address
 * field appears and the author types what they were told, as before.
 */
export interface VcsSignInToken {
    account: VcsServerAccount;
    /** Where to present it, from `aud`: `https://team.example.lan:54080`. */
    authUrl: string;
    /**
     * Every sign-in address `aud` names, {@link authUrl} first.
     *
     * The whole list and not only the first, because it is what a sign-in address typed or
     * discovered elsewhere is checked against: a token is presented only where it says it may be.
     */
    authUrls: readonly string[];
    /** The servers it is good for, from `aud`: `lore://team.example.lan:41337`. */
    remotes: readonly string[];
    /** SHA-256 of the authority signing that endpoint, from `authority_sha256`. */
    authorityFingerprint: string;
}

/**
 * Pull the addresses out of a token's audience.
 *
 * The audience is a flat list holding every spelling of every host this token may be
 * sent to - measured against a real Team server, seven entries for one host, because the client
 * compares the audience against the address it is dialling and the two are not written
 * the same way. Studio wants two of them and recognises them by scheme.
 *
 * Order is kept: the first sign-in address is the one a token names first, and a Team
 * server writes its own endpoint before any data remote.
 */
export function vcsAddressesInAudience(audience: readonly unknown[]): {
    authUrls: string[];
    remotes: string[];
} {
    const authUrls: string[] = [];
    const remotes: string[] = [];
    for (const entry of audience) {
        if (typeof entry !== "string") continue;
        // A trailing slash is one of the spellings the audience carries on purpose, and
        // it is not one of the two things being read out here.
        const address = entry.trim().replace(/\/+$/, "");
        if (isVcsSignInAddress(address)) {
            if (!authUrls.includes(address)) authUrls.push(address);
            continue;
        }
        if (/^lore:\/\/[^/?#\s]+$/i.test(address) && !remotes.includes(address)) {
            remotes.push(address);
        }
    }
    return { authUrls, remotes };
}

/**
 * What a server says about itself at the one address an author is given.
 *
 * `nlteam://host:port` names the endpoint that mints and verifies tokens, and asking it
 * over HTTP/1.1 returns this. It is what somebody would otherwise have written in a chat
 * message: whether a token is needed at all, where to present one, and which data remote
 * the repositories live on.
 *
 * **The data remote never reaches a person.** It is a fact about the storage this server
 * happens to run, not something anybody chose, and Studio stores it without showing it.
 */
/**
 * What a deployment asks of the Studios that use it, when it has said.
 *
 * ⚠ **Kept, not enforced by the server that states it.** What these govern is what this
 * machine writes into its own repository, which no request to that server passes through -
 * so a Studio that ignored one would only be misusing its own disk. They are here because
 * an operator wants every machine on their deployment to behave one way, and asking each
 * author to remember is not a way to get that.
 */
export type VcsServerPolicy = {
    /**
     * What to do with a repository that server already holds, published again under a
     * name of somebody's choosing.
     *
     * `merge` connects it under the name the server already has it as, leaving two
     * histories of one project for a person to settle. `refuse` will not have it. Absent
     * from every server older than the field, and from every one that has not been asked -
     * see {@link DEFAULT_PUBLISH_LINEAGE_RULE} for what is assumed then and why.
     */
    publishLineage?: "merge" | "refuse";
};

/**
 * What Studio does about a repeat publish where nothing has said otherwise.
 *
 * `merge`, because it is the answer that loses nothing, and because it is what a server
 * too old to have an opinion behaved like: assuming the stricter rule would make an
 * ordinary act start failing against deployments nobody has touched.
 */
export const DEFAULT_PUBLISH_LINEAGE_RULE = "merge" as const;

export interface VcsServerDiscovery {
    /** Bumped only when a field an older Studio relies on changes meaning. */
    protocol: number;
    /** What this deployment calls itself, for a list a person reads. */
    name: string;
    auth: {
        /** False for a server that asks nobody who they are; then no token is wanted. */
        required: boolean;
        /** Where a token is presented, e.g. `https://team.example.lan:54080`. */
        url: string;
    };
    /** The remote the repositories live on. Stored, never shown. */
    data: { url: string };
    /** SHA-256 of the authority answering, as a label rather than as evidence. */
    authority: { sha256: string };
    /** The server's own version, for a support conversation. */
    version: string;
    /** What this deployment asks of its clients, or nothing where it said nothing. */
    policy: VcsServerPolicy;
    /**
     * What this deployment offers beyond the protocol every server answers.
     *
     * Opaque names, kept as they came: a name this Studio does not know is still worth
     * recording, because the Studio that knows it is the next one. Empty when the server
     * named none, which is every server older than this field.
     */
    capabilities: string[];
}

/**
 * What a server says it is, kept beside the session that reaches it.
 *
 * Carried from the answer the wizard already read rather than asked for again: the author
 * has just been shown what answered at that address, and a second reading is a second
 * chance for the two to differ.
 */
export interface VcsServerDescription {
    /** What the deployment calls itself. */
    name: string;
    /** The server's own version, for a support conversation. */
    version: string;
    /** What it offers, as opaque names. */
    capabilities: string[];
    /** What it asks of its clients. Empty where it asked nothing. */
    policy: VcsServerPolicy;
}

/**
 * The capability names Studio knows how to gate on.
 *
 * **The same vocabulary the socket uses**, because a server advertises one list in its
 * discovery document and the same list in its opening frame - so this is {@link
 * TeamCapability} rather than a second enumeration that could name a thing the wire never
 * says. `capabilities` on a discovery or a session stays `string[]` precisely because a
 * name this Studio does not know is still worth recording; this is the other half, the
 * names a call site is allowed to check against rather than spell from memory.
 *
 * A server that does not advertise one is not asked, and the surface that would have
 * shown the answer is simply not there. That is not a failure and never reads as one:
 * the deployment does not offer it, which is a fact about the server rather than about
 * this machine, and there is nothing for an author to do about it.
 *
 * **The project list, one project's detail and the member roster are not on this list.**
 * They are answered by the session's own methods now, so the surviving thing to gate them
 * on is `session` - a reachable server always has it. Only what is genuinely optional
 * across deployments - `project-history`, `password-sign-in` - is a gate that can be off.
 */
export type VcsServerCapability = TeamCapability;

/**
 * What reaching an address came to, before anything has been added.
 *
 * Four answers because four different things happen next: carry on, ask whether to trust
 * this machine, say nothing answered, or say that something answered and it was not a
 * server of this kind. Only the second is a question for the author.
 */
export type VcsServerProbe =
    /**
     * It answered and this machine already trusts it.
     *
     * `discovery` is the server's description of itself: its sign-in address and its data address
     * name one host, and that host is the one `address` names. `address` is usually the one that
     * was typed, and is the described one where they differ - a server reached by one name that
     * describes itself by another is asked again under the name it gave, and this is that answer.
     */
    | { kind: "ready"; address: string; discovery: VcsServerDiscovery }
    /**
     * It answered, and its certificate chains to an authority this machine does not
     * trust. The discovery document is read over that same connection, so it is carried
     * here too - it is what the trust prompt names, and it is not acted on until the
     * author says yes.
     */
    | { kind: "untrusted"; address: string; authority: VcsServerAuthority; discovery: VcsServerDiscovery | null }
    /** Nothing answered at that address. */
    | { kind: "unreachable"; detail: string }
    /** Something answered and it was not a NarraLeaf Team server. */
    | { kind: "not-a-server"; detail: string };

/**
 * A signed-in session, as Studio holds it.
 *
 * One per server: the backend keeps the session in a per-user store outside any repository,
 * so the account behind it is the machine's. **Which projects may use it is a separate
 * record** ({@link VcsSessionUse}): a project uses a sign-in only once the author has said it
 * does, so a project that merely names the same server does not act as this account.
 */
export interface VcsServerSession {
    /** Where the sign-in happened, e.g. `https://studio.example.lan:54080`. */
    authUrl: string;
    /** The server this session is good for, as an origin: `lore://host:41337`. */
    remoteOrigin: string;
    account: VcsServerAccount;
    /** When this installation signed in. Epoch ms. */
    signedInAt: number;
    /**
     * What the server called itself when it was added.
     *
     * **Absent on a session stored before Studio kept it**, and that is a supported
     * state rather than a gap to migrate: nobody is asked to add a server again for a
     * label, so a session without one reads as its address until `vcs.refreshServer`
     * asks the server. The address stays the identity in either case.
     */
    name?: string;
    /** The server's version as it read then. Absent for the same reason as {@link name}. */
    version?: string;
    /** What it offered then, as opaque names. Absent for the same reason as {@link name}. */
    capabilities?: string[];
    /**
     * What it asked of its clients then. Absent for the same reason as {@link name}.
     *
     * Read where a rule is acted on rather than asked for at that moment: publishing
     * already knows which server it is talking to, and a fresh probe on the way would put
     * a network call in front of a decision the last one already answered.
     */
    policy?: VcsServerPolicy;
    /**
     * The projects on this machine that use this sign-in.
     *
     * Filled in by `vcs.listServers` from {@link VcsSessionUse} and never stored with the
     * session: which projects use a sign-in is the author's answer per project, not a property
     * of the account, and a copy kept here would be a second record that could disagree.
     * Absent everywhere else.
     */
    usedBy?: VcsSessionUser[];
    /**
     * The projects open in a workspace window right now whose server this is.
     *
     * Filled in by `vcs.listServers`, absent when there are none. A server is not signed out of
     * while one of these is open (`vcs.forgetServer` refuses), so the list that offers to says
     * which projects to close first.
     */
    openIn?: VcsSessionUser[];
}

/** A project that uses a sign-in, as a list of them names it. */
export interface VcsSessionUser {
    /** The project's directory, as this installation last opened it. */
    path: string;
    /** What the project is called in the recent-projects list, or its folder name. */
    name: string;
}

/**
 * One project's answer about one server's sign-in: whether it uses it.
 *
 * **The pair is (server origin, project directory), and the project half is the directory.**
 * Never the project's own identifier: that is data the project carries, so a copy of somebody
 * else's project would carry their answer with it. The directory is keyed through
 * `normalizeProjectPath`, the identity rule every other "is this the same project" question
 * goes through.
 *
 * **Bound to the account the answer was given for.** `userId` is the account that was on offer
 * when the author said yes; if the sign-in held for that server is later a different account,
 * the answer does not carry over and the author is asked again. `null` is a no: the project
 * does not use that server's sign-in, and it is not asked again on its own.
 *
 * Written by the main process only. The record is what decides whose credential a project's
 * requests carry, so no renderer may write it (`MAIN_OWNED_STATE_KEYS`).
 */
export interface VcsSessionUse {
    /** The server, as an origin - the key the sign-in itself is stored under. */
    remoteOrigin: string;
    /** `normalizeProjectPath` of the project directory. Compared, never shown. */
    project: string;
    /** The project directory as it was spelled when the answer was given. Shown, never compared. */
    projectPath: string;
    /** The account this project uses at that server, or null where the author said no. */
    userId: string | null;
    /** When the answer was given. Epoch ms. */
    decidedAt: number;
}

/**
 * What one project knows about signing in to its server.
 *
 * `session` is the sign-in the project uses, and it is what decides whose name a version
 * records and whose credential a send or a get carries. `available` is the sign-in this
 * installation holds for that server where the project does not use it - never yet asked
 * about, or {@link declined} - so an interface can offer it rather than say nobody is signed in.
 * At most one of the two is non-null.
 */
export interface VcsProjectServerSession {
    session: VcsServerSession | null;
    available: VcsServerSession | null;
    /** The author said this project does not use {@link available}. */
    declined: boolean;
}

/**
 * The authority a sign-in endpoint's certificate chains up to, and what can be done
 * about it on this machine.
 *
 * Read off the connection itself: a certificate is public, and the endpoint hands its
 * whole chain over before anything is trusted. What is NOT public is which authority is
 * the right one, and that is the entire question - the certificate in front of Studio
 * looks the same whether it belongs to the server the author means or to something
 * standing in its place.
 *
 * {@link expected} is the answer, when a token supplies one. See
 * {@link vcsAuthorityIsVouchedFor}.
 */
export interface VcsServerAuthority {
    /** SHA-256 of the authority, colon-separated upper-case hex. */
    fingerprint: string;
    /**
     * The fingerprint the pasted token named, empty when it named none.
     *
     * A plain loreserver, or a Team server older than this claim, mints tokens that say nothing
     * about certificates; then this is empty and the author is back to comparing by eye,
     * which is what they did before and still works.
     */
    expected: string;
    /** The authority's subject, e.g. `CN=NarraLeaf Team`. Shown, never compared. */
    subject: string;
    /** When it stops being valid, as an ISO date. Shown so a decade-long one reads as one. */
    expiresAt: string;
    /** Where Studio wrote the certificate on this machine, for the command below. */
    path: string;
    /**
     * Whether Studio can put this into the trust store itself.
     *
     * False on Linux and anything else: the only store other programs read there is
     * machine-wide and needs root, and a per-user NSS database would be believed by
     * browsers and by nothing else. So the command is printed for a person to run.
     */
    canInstall: boolean;
    /** The command that installs it here, as a person would type it. */
    command: string;
}

/**
 * Whether the token vouches for the authority the endpoint actually presented.
 *
 * True is the case worth having: the author pasted a token their server's operator gave
 * them, that token names an authority, and the machine on the other end of the wire is
 * signed by exactly that authority. Nobody has to read 95 characters aloud.
 *
 * **What this is worth.** The claim's own signature is not checked and cannot be - the
 * key that would check it is published behind the certificate under discussion. What
 * carries the weight is the channel: the token reached the author from the operator, out
 * of band, which is the same channel a spoken fingerprint would have travelled. So this
 * is worth what the spoken comparison was worth, and no less; anything able to rewrite a
 * token in flight could equally have dictated a fingerprint of its own.
 *
 * False with a non-empty {@link VcsServerAuthority.expected} is a different thing
 * entirely, and the interface must not treat it as merely "not vouched for": the token
 * named an authority and something else answered. That is the shape an interception has.
 */
export function vcsAuthorityIsVouchedFor(authority: VcsServerAuthority): boolean {
    const expected = authority.expected.trim().toUpperCase();
    return expected.length > 0 && expected === authority.fingerprint.trim().toUpperCase();
}

/**
 * Why a sign-in did not happen, in a form the interface can put words to.
 *
 * Coded rather than passed through as a sentence because **the backend collapses every
 * transport failure into one string**: an untrusted certificate, a port nothing listens
 * on, a name that does not resolve and an endpoint speaking plain HTTP all come back as
 * `failed to connect to auth endpoint: transport error` (measured, all four). Handing
 * that to an author would tell them nothing about which of four different things to do
 * next, so the transport is diagnosed separately and reported as one of these.
 */
export type VcsSignInProblem =
    /** The address is not `https` or `ucs-auth`. Refused before any socket is opened. */
    | { kind: "scheme" }
    /** The pasted text is not a token this server would have issued. */
    | { kind: "token" }
    /**
     * The token is a token, and it does not say where to sign in.
     *
     * Answered when nothing was typed into the address field and the token's audience
     * named no https endpoint - a plain loreserver's does not. It is what makes the
     * address field appear at all: the author is asked for it once it is established
     * that nothing else can supply it, rather than in front of every sign-in.
     */
    | { kind: "address" }
    /**
     * The endpoint answered, but its certificate is signed by an authority this machine
     * does not trust.
     *
     * The only refusal here whose remedy changes the machine rather than the project,
     * which is why it carries a whole {@link VcsServerAuthority} instead of a string:
     * what to do about it depends on whether the token vouched for this authority, and
     * on whether this platform lets Studio act on the answer.
     */
    | { kind: "certificate"; authority: VcsServerAuthority }
    /**
     * The token is a token, and it does not say which server it is good for.
     *
     * Only reachable where a server is being added on its own rather than from a project,
     * because a project already knows its own address. A plain loreserver's token names
     * nothing, so the address is asked for once and then kept.
     */
    | { kind: "server" }
    /** Nothing answered at that address. */
    | { kind: "unreachable"; detail: string }
    /** The endpoint answered and refused the token: expired, revoked, or another server's. */
    | { kind: "refused"; detail: string }
    /** Anything else, with whatever the backend said. */
    | { kind: "unknown"; detail: string };

/**
 * What a completed sign-in came to, including whether the two ends can work together.
 *
 * The compatibility verdict is deliberately a word rather than a version string. Studio
 * pins a client library and a server runs whatever its operator installed; a pair of
 * numbers on screen asks the author to know which pairs are good, which is not knowledge
 * they have. So the sign-in ends by actually reaching the server's data port and reports
 * what happened.
 */
export type VcsServerReach =
    /** Signed in, and the server answered a repository read. */
    | "ready"
    /** Signed in, but the server will not give this account this project. */
    | "notPermitted"
    /** Signed in, and the data port did not answer. */
    | "dataPortSilent";

export interface VcsSignInResult {
    session: VcsServerSession;
    reach: VcsServerReach;
}

/**
 * What a sign-in attempt came to, success or refusal alike.
 *
 * A refusal is DATA rather than a thrown error, and that is the whole reason this shape
 * exists: an untrusted certificate and a token that has expired are ordinary answers a
 * person acts on, not faults, and each of them needs a different sentence. Carrying the
 * reason as a code lets the interface say that sentence in the reader's own language
 * instead of relaying an English one from the backend.
 */
export type VcsSignInOutcome =
    | ({ ok: true } & VcsSignInResult)
    | { ok: false; problem: VcsSignInProblem };

/**
 * What adding a server came to.
 *
 * The same refusals as a sign-in, because it is one: what differs is where the server
 * came from. A sign-in from a project is told which server to present the token to; here
 * the token says, and the whole list is returned so the panel showing it does not have to
 * ask again.
 */
export type VcsAddServerOutcome =
    | { ok: true; session: VcsServerSession; servers: VcsServerSession[] }
    | { ok: false; problem: VcsSignInProblem };

/**
 * Why a server could not say what it holds.
 *
 * Coded rather than worded, as every refusal that crosses this boundary is: the
 * sentence an author reads is written in the renderer, in their language.
 *
 * `no-token` is the one worth knowing about. It is not "you are signed out" - the
 * session is still there and the repositories still open. It means this
 * installation cannot produce the token for the questions Studio asks the server
 * directly, which happens on a machine whose keyring is unavailable and on one
 * that added the server before Studio kept tokens at all. The way out is to add
 * the server again with the token.
 *
 * `wrong-repository` is the one that can only happen while publishing: the server
 * answered with a project whose repository is not the one it was asked to record,
 * which is what a server too old to understand the request does. It is a refusal
 * rather than a success because the project on screen is not this project, and
 * pushing into it would be pushing into a repository nobody made.
 */
export type VcsServerProjectsProblem =
    | { kind: "no-token" }
    | { kind: "refused" }
    | { kind: "rejected"; detail: string }
    | { kind: "unreachable" }
    | { kind: "wrong-repository" }
    /**
     * The name asked for is already a different project on that server.
     *
     * Not a collision this end can resolve, and not one to publish through: the address
     * `lore://host/<name>` is what a collaborator clones by, so registering a second
     * repository under a name somebody else's project answers to would give two projects
     * one address. Told apart from {@link wrong-repository}, which is the server answering
     * about a repository nobody asked it about.
     */
    | { kind: "name-taken" }
    /**
     * That server already holds this repository, under the name carried here, and its
     * operator has said a repository gets one name.
     *
     * The name is the remedy as much as the explanation: what the author does about it is
     * connect to the project that is already there, which they cannot do without knowing
     * which one it is.
     */
    | { kind: "already-published"; name: string }
    /**
     * The author said this project does not use the sign-in held for that server.
     *
     * Publishing records the project over that sign-in, so without it there is nothing to ask
     * the server with. Told apart from {@link no-token}, whose remedy is adding the server again:
     * here the server is there and signed in to, and the remedy is the author's answer.
     */
    | { kind: "declined" }
    /**
     * The server does not hold this project, and a local project is not put on a server from a
     * project's window.
     *
     * A team project is made on the Team side, from an exported project package; publishing from
     * the workspace connects only to a copy the server already holds. The launcher's new team
     * project, which makes the project for that server and sends it straight away, is the one
     * publish still allowed to register.
     */
    | { kind: "package-required" }
    | { kind: "unknown" };

/**
 * The same refusal, whether it came back over the socket or over the REST route.
 *
 * The server-project screens read one problem vocabulary - the one they have sentences for
 * in every language. A session answers in {@link TeamProblem}'s terms instead, so this is
 * the one place the two are lined up, rather than every caller learning the socket's set.
 *
 * The mapping is what each pair actually means, not a lookup invented here. A host that is
 * not answering is `unreachable`; a token this installation cannot present is `no-token`;
 * the server declining the account, or saying it is not signed in, is `refused`. Everything
 * left - a method a server too old to speak does not offer, a coded refusal that is none of
 * the above, a server Studio has no record of - lands on `unknown`, which is the sentence a
 * reader is given for "this could not be read" with nothing more specific to act on. The
 * server's own English detail is kept on `rejected` for a log, never for a screen.
 */
export function serverProblemFromTeam(problem: TeamProblem): VcsServerProjectsProblem {
    switch (problem.kind) {
        case "no-token":
            return { kind: "no-token" };
        case "offline":
            return { kind: "unreachable" };
        // A token the server declined is the account being refused, the way a REST 401 is.
        case "signed-out":
            return { kind: "refused" };
        case "refused":
            // The two coded refusals a credential is behind read as one refusal, the way the
            // REST 401/403 did. Anything else the server coded is its own sentence, kept for
            // a log on `rejected` and drawn as the general case.
            return problem.code === "unauthenticated" || problem.code === "refused"
                ? { kind: "refused" }
                : { kind: "rejected", detail: problem.detail };
        case "no-server":
        case "unsupported":
            return { kind: "unknown" };
    }
}

/**
 * How putting a project on to a server ended.
 *
 * **Only the first step of three answers this way.** Publishing registers the project,
 * connects it and sends it, and the last two are the calls the rail already makes on
 * their own - so they refuse by throwing, with the sentences and the sign-in offer that
 * the rail already draws for them. What is left is the one step with no existing shape:
 * the server would not record the project, for one of the reasons any question to a
 * server is refused for.
 *
 * A refusal here means nothing was written: the address is untouched and no version has
 * left the machine.
 */
export type VcsPublishOutcome =
    | {
        ok: true;
        /**
         * The name this project is actually on that server under, when it is not the one asked for.
         *
         * **Absent for an ordinary publish, and it is the whole of what tells the two apart.** A
         * repository that has been on this server before - a copied project folder carries the same
         * repository id - is already registered under whatever it was called then, and connecting
         * it at the name typed today would write an address that pushes and cannot be cloned. So it
         * is connected under the name the server holds, and this says which, because a name chosen
         * by an author and quietly replaced is worse than one they were never given.
         */
        connectedAs?: string;
    }
    | { ok: false; problem: VcsServerProjectsProblem };

/**
 * One account on a server, as that server lists it.
 *
 * The roster behind the names on revisions. Everything here is the server's own record;
 * nothing is inferred, and the three flags are false on a server too old to have an
 * opinion - marking nobody is a plain list, where marking somebody would be a claim about
 * their authority.
 */
export interface VcsServerMember {
    /** The name this account answers to, and what a revision is written with. */
    username: string;
    /** What to call it on screen; the username again when the server gave nothing else. */
    displayName: string;
    /**
     * The address on this account's revisions, or "" when the server holds none.
     *
     * **Fetched, and not drawn until a reader opens one member.** Within a server this is
     * not a secret - every account can ask for this list - but a list printing everybody's
     * address at once is a different thing from an address on one revision.
     */
    email: string;
    /** Whether this account administers the server. */
    operator: boolean;
    /** Whether the server has stopped accepting it. */
    disabled: boolean;
    /** Whether the account belongs to a machine rather than to a person. */
    serviceAccount: boolean;
    /** When it was made. Epoch ms; absent from a server that did not say. */
    createdAt?: number;
    /**
     * The server's path for this account's avatar, absent where it set none. Served only to a
     * signed-in caller, so a renderer reads it through `team.avatar` and never directly.
     */
    avatarUrl?: string;
}

/**
 * Why a username and password did not produce a token.
 *
 * **Four reasons, and only one of them is about the person typing.** A server too old to
 * offer this at all (`unavailable`) sends them to ask for a token instead; a server that
 * did not answer (`unreachable`) is a different errand again. `refused` is the whole of
 * what a server says about credentials: measured against a real one, an unknown account,
 * a wrong password, a disabled account and a machine account are one identical refusal,
 * so nothing here may claim to tell them apart.
 *
 * Three more come from an account that signs in with a code from an authenticator app as
 * well: the password was right and a code is wanted (`second-factor`), a code was sent and
 * was wrong (`bad-code`), or the server requires one and this account has not set one up
 * yet (`enroll-two-factor`) - which only the web console can do, since setting up shows a
 * secret Studio has nowhere to show.
 */
export type VcsPasswordSignInReason =
    | "refused"
    | "unavailable"
    | "unreachable"
    | "unknown"
    | "second-factor"
    | "bad-code"
    | "enroll-two-factor";

/**
 * What presenting a username and password came to.
 *
 * The token is the same kind an operator would have minted and handed over, so what
 * happens next - `addServer`, and the record this installation keeps - is unchanged by
 * which of the two ways it arrived.
 */
export type VcsPasswordSignInOutcome =
    | { ok: true; token: string }
    | { ok: false; reason: VcsPasswordSignInReason };

/**
 * Why a browser sign-in did not finish. `denied`: the person said no on the approval page.
 * `timeout`: nobody finished in the browser in time, or it was cancelled. `refused`: the
 * server would not redeem what the browser brought back.
 */
export type VcsBrowserSignInReason = "denied" | "timeout" | "unreachable" | "refused" | "unknown";

/**
 * What signing in through the browser came to. The token is the same kind a password
 * sign-in produces, and the caller adds the server with it the same way; the refresh token
 * that keeps it alive stays in the main process.
 */
export type VcsBrowserSignInOutcome =
    | { ok: true; token: string }
    | { ok: false; reason: VcsBrowserSignInReason };

/**
 * A device sign-in under way (RFC 8628): the code to type and the page to type it on. The wait
 * for the approval is a second call, `finishDeviceSignIn`, so the screen can show this meanwhile.
 */
export type VcsDeviceSignInStart =
    | { ok: true; userCode: string; verificationUri: string; verificationUriComplete: string; expiresAt: number }
    | { ok: false; reason: VcsBrowserSignInReason };

/**
 * What handing over a callback address by hand came to, for a browser sign-in whose
 * redirect never reached Studio on its own.
 *
 * - `accepted`: it was this sign-in's answer; the waiting sign-in goes on with it.
 * - `mismatch`: there is a sign-in waiting, and this address is not its answer.
 * - `none`: nothing is waiting - it finished, timed out, or never started.
 */
export type VcsBrowserCallbackOutcome = "accepted" | "mismatch" | "none";

/**
 * What a server could read inside one project's own file.
 *
 * **`readable` is the whole of it, and false is an ordinary answer.** A server records a
 * project the moment it is created and opens the file afterwards, so a project made a
 * moment ago has nothing here; so does every project on a deployment whose reader is not
 * working. The server's own explanation is deliberately not carried: it is an English
 * sentence written for whoever runs the server, and Studio has its own line for this in
 * every language it speaks.
 *
 * Every other field is absent unless the server gave it, so nothing here is ever zero
 * because nobody looked.
 */
export interface VcsServerProjectFile {
    readable: boolean;
    /** The title inside the project, which need not be the name the server lists it under. */
    title?: string;
    stageWidth?: number;
    stageHeight?: number;
    scenes?: number;
    assets?: number;
    assetBytes?: number;
}

/** One project as the server knows it, with whatever it could read inside. */
export interface VcsServerProjectDetail {
    project: VcsServerProject;
    file: VcsServerProjectFile;
}

/**
 * One revision on a server's copy of a project.
 *
 * Only the id is certain. A server that has read a repository has the rest, and one part
 * way through reading it may not; an absent author is drawn as an absent author rather
 * than as "unknown".
 */
export interface VcsServerRevision {
    id: RevisionId;
    /** When it was recorded. Epoch ms. */
    at?: number;
    /** The identity written on it. */
    by?: string;
    message?: string;
}

/**
 * A page of a project's history, as the server holds it.
 *
 * **An absent `revisions` is not an empty one.** The field is left out entirely for a
 * project the server has not read - which is the ordinary answer, and the only answer at
 * all on a deployment whose reader is not working - while a project that genuinely has no
 * versions yet would carry an empty list. A surface that treats the two alike says "no
 * versions" about work that has plenty.
 */
export interface VcsServerProjectHistoryPage {
    revisions?: VcsServerRevision[];
    /** Whether older revisions exist beyond this page. */
    more: boolean;
}

/**
 * The server a project synchronises with, as the author configured it.
 *
 * **A server address, not a per-project URL.** Measured: the backend records only the
 * ORIGIN of whatever URL it is given (`lore://host:41337/anything` is stored as
 * `lore://host:41337`), and identifies the repository by the id in `.lore/id`. So there
 * is exactly one thing for an author to type, which is the whole reason the setup form
 * is one field.
 */
export interface VcsRemote {
    /** Server origin, e.g. `lore://vcs.example.lan:41337`. */
    url: string;
}

/**
 * The URL handed to the backend when creating a repository that has no server.
 *
 * The backend REFUSES to create a repository without a URL, even one that will never see
 * a network (docs §4.7), so "no remote" cannot be represented by absence - something has
 * to be in the file. `.invalid` is reserved by RFC 2606 and can never resolve, which is
 * the point: if a bug ever lets an online call through on an unconfigured project, it
 * fails to look up a name rather than talking to whoever answers.
 *
 * **The `/none` is not decoration.** Measured: the backend rejects a repository URL with
 * no path segment outright - `lore://unconfigured.invalid` and `lore://unconfigured.invalid/`
 * both fail with `parsing repository URL: Invalid URL`, while `lore://unconfigured.invalid/none`
 * is accepted. It then discards the segment and stores only the origin, which is why what
 * is written here and what comes back out are two different strings - see
 * {@link VCS_UNCONFIGURED_REMOTE}.
 */
export const VCS_UNCONFIGURED_REMOTE_URL = "lore://unconfigured.invalid/none";

/**
 * What {@link VCS_UNCONFIGURED_REMOTE_URL} looks like once the backend has stored it.
 *
 * The path segment is dropped on the way in (measured), so this - not the URL above - is
 * what a read of the config answers and what "no server" has to be recognised by.
 */
export const VCS_UNCONFIGURED_REMOTE = "lore://unconfigured.invalid";

/**
 * The placeholder Studio wrote before {@link VCS_UNCONFIGURED_REMOTE} existed.
 *
 * **This is the default loreserver address**, and it is in the config of every project
 * Studio has ever created: the backend stripped the `/local` path segment off
 * `lore://127.0.0.1:41337/local` and kept the origin. Nothing dialled it because every
 * call was offline - but the moment any call is not, a machine running a local server
 * would find its projects talking to it. Recognised here so those projects read as
 * unconfigured rather than as connected to whatever answers on that port.
 */
export const VCS_LEGACY_PLACEHOLDER_REMOTE = "lore://127.0.0.1:41337";

/**
 * Whether this URL names a server the author chose.
 *
 * Both placeholders answer false, so an existing project needs no migration to be
 * correctly reported as having no server.
 */
export function isVcsRemoteConfigured(url: string | null | undefined): boolean {
    const trimmed = (url ?? "").trim().replace(/\/+$/, "");
    if (!trimmed) return false;
    return trimmed !== VCS_UNCONFIGURED_REMOTE.replace(/\/+$/, "")
        && trimmed !== VCS_LEGACY_PLACEHOLDER_REMOTE;
}

/**
 * A server address split into the two things it names, or null when it is not one.
 *
 * **The path segment is required and is not decoration.** Measured: it becomes the repository's
 * name on the server, it is the name a collaborator clones by, and the backend rejects an address
 * without one outright (`parsing repository URL: Invalid URL`).
 *
 * Shared rather than kept beside the backend, because both ends now need the same verdict: the
 * main process refuses a bad address as it writes one into a repository config, and the wizard has
 * to refuse the same one while the author is still looking at the field. Two spellings of this
 * rule would be a wizard that accepts an address the backend later rejects - and it would reject
 * it after the destination folder had already been written into.
 */
export function parseVcsRemoteUrl(url: string): { origin: string; name: string } | null {
    const match = /^(lore:\/\/[^/?#\s]+)\/([^/?#\s]+)\/*$/i.exec(url.trim());
    return match ? { origin: match[1], name: match[2] } : null;
}

/** What a push did. */
export interface VcsPushResult {
    branch: string;
    /**
     * The server already had this branch tip, so nothing was transferred.
     *
     * A SUCCESS. Pressing Push twice is ordinary and the second press has to read as
     * "already there" rather than as a failure.
     */
    alreadyPushed: boolean;
}

/**
 * What a sync brought down - and whether it left conflicts behind.
 *
 * Measured: syncing a diverged branch MERGES automatically and records a new revision,
 * so divergence is not a dead end. Only edits to the same file produce {@link conflicts}.
 */
export interface VcsSyncResult {
    /** Files written or removed in the working tree. Non-zero means editors must re-read. */
    filesChanged: number;
    /** Revisions brought down from the server. */
    revisionsReceived: number;
    /**
     * Paths the merge could not settle, which the author must resolve before committing.
     *
     * Empty in the ordinary case. A non-empty list is REPORTED and the sync stops there: it does
     * not carry the author into the resolve surface, which they reach by pressing something. Same
     * discipline as never creating a repository on their behalf, and forced by the mechanism too -
     * these paths exist only in the sync's own event stream (docs §4.24), so handing them over has
     * to be deliberate.
     */
    conflicts: string[];
    /** True when nothing was behind: the working tree already matched the server. */
    alreadyCurrent: boolean;
}

/**
 * Whether this project is in the middle of a merge, and what is still open.
 *
 * **A merge outlives the process that started it.** It lives in the repository, not in
 * Studio, so the author can close the window on an unresolved sync and reopen it a day
 * later - which is the whole reason this is a question that can be ASKED rather than a
 * value handed back by the operation that caused it.
 *
 * Both fields below are reconstructed from what a merge leaves on disk. Neither comes
 * from the status file list: measured, a status read during a conflicted merge reports
 * no files at all, because the merge has already recorded its own result as the staged
 * revision and the working tree agrees with it (docs/version-control.md §4.24).
 */
export interface VcsMergeState {
    /**
     * A merge has begun here and has not been recorded as a revision yet.
     *
     * False the moment the merge is committed or abandoned, and false in the ordinary
     * life of a project. While it is true, the working tree holds two sides' work and a
     * plain commit is what closes it.
     */
    inProgress: boolean;
    /**
     * The revision being merged in, when the backend named one.
     *
     * Only ever present while {@link inProgress}: the field it comes from keeps its last
     * value after the merge is recorded, so reporting it afterwards would describe a
     * merge that is over as one that is happening.
     */
    incoming?: RevisionId;
    /**
     * Repository-relative paths the merge could not settle on its own.
     *
     * **This is "the merge left these to a human", not "these are still undecided", and
     * the difference is measured rather than a nicety.** A path stays on this list after
     * the author settles it: settling records no per-path mark anywhere Studio can read -
     * the file that says so is the backend's own, the status call reports nothing for the
     * whole of a merge, and two of the three settle verbs emit no events at all. The list
     * shrinks only when the merge is committed or abandoned.
     *
     * The one observation that DOES separate settled from unsettled is the commit itself:
     * committing with a path still unsettled fails with `Unable to commit when <path> is
     * still in conflict`. That is a write, so it is the backstop rather than a probe -
     * which is why a surface that wants to show progress must remember the author's own
     * decisions for the life of the window, and must not present that memory as the
     * repository's state after a restart.
     *
     * Ordered by path, so a list drawn from it does not reshuffle between two reads.
     */
    conflicts: string[];
}

/**
 * Which side a conflicted path is settled with.
 *
 * `working-tree` is the one that can express an answer neither side wrote: the caller
 * writes the bytes first and this says they are final. The other two overwrite the
 * working tree with one side wholesale and are the only ones available for content
 * Studio cannot merge - binaries, documents with no spec, anything over the size budget.
 *
 * **`mine` is always the author's own side and `theirs` the incoming one**, which is not
 * what the backend verbs of those names do after a sync - see `resolveConflicts` in
 * `vcs/merge.ts` for the measurement and for what Studio does instead.
 */
export type VcsConflictChoice = "working-tree" | "mine" | "theirs";

/**
 * The two choices that take a file WHOLE, which is the whole of tier one.
 *
 * Derived from {@link VcsConflictChoice} rather than written out again, so a fourth verb added
 * to the backend cannot appear here without someone deciding whether it takes a side whole.
 * `working-tree` is deliberately excluded: it means "the caller has already written the answer",
 * which is per-change resolution and a later milestone.
 */
export type VcsMergeSideChoice = Exclude<VcsConflictChoice, "working-tree">;

/**
 * One conflicted path taken WHOLE from one side - tier one.
 *
 * Per PATH rather than one choice for the whole merge, because taking every file from one side is
 * rarely what anyone means - and per file is still tier one, since each file is taken whole.
 */
export interface VcsMergeWholeDecision {
    /** Repository-relative, as {@link VcsMergeState.conflicts} reports it. */
    path: string;
    choice: VcsMergeSideChoice;
}

/**
 * One conflicted path settled change by change - tier two.
 *
 * Only reachable for a path {@link VcsMergeDocument} answered without a `blocked`, which is
 * exactly the set of documents whose spec can both merge three ways and write itself back. Every
 * other document stays at tier one in the same list, visibly, rather than being hidden.
 *
 * **The choices travel, the decisions do not.** `changes` is keyed by `mergeDecisionKey` over a
 * decision's own path, and the main process recomputes the decision list from the merge's three
 * copies on disk before applying them: `merge3` is pure and its inputs are files, so the two runs
 * agree by construction. Sending the decisions back instead would let a renderer settle a
 * conflict with a value the repository never held.
 *
 * A conflict with no entry here is refused by name rather than defaulted - see
 * `MergeChangeUndecidedError`. An `auto-*` row with no entry keeps the side the merge took, which
 * is what makes flipping one and answering a conflict the same act.
 */
export interface VcsMergePerChangeDecision {
    path: string;
    choice: "per-change";
    changes: Record<string, VcsMergeSideChoice>;
}

export type VcsMergeDecision = VcsMergeWholeDecision | VcsMergePerChangeDecision;

/**
 * Why one conflicted document cannot be settled change by change.
 *
 * **Falling back to tier one is a normal outcome and has to be visible**, which is what this type
 * is for: a surface that simply omitted the per-change control would present "we cannot" and "you
 * already have" as the same blank space. Tier three is "refuse and
 * say why", not a greyed-out button.
 *
 *  - `no-spec` - nothing in Studio claims this path. Most of a repository is like this.
 *  - `no-merge3` - a spec, but no three-way merge for this format yet.
 *  - `read-only` - the spec can merge but refuses to write itself back, so a per-change result
 *    could be composed and never saved. True today of the asset shards, whose `serialize` throws
 *    by design while `AssetsService` still owns writing them.
 *  - `too-large` - one of the three sides is over the parse ceiling.
 *  - `too-many` - more decisions than a list can honestly carry. Not truncated: a partial decision
 *    list cannot be applied, because the changes it left out would have to be settled by something
 *    other than the author.
 *  - `unreadable` - a side is missing, is not JSON, or the spec rejected it.
 */
export type VcsMergeDocumentBlocker =
    | "no-spec"
    | "no-merge3"
    | "read-only"
    | "too-large"
    | "too-many"
    | "unreadable";

/**
 * What a three-way merge of one conflicted document says, or why there is nothing to say.
 *
 * Rebuilt from the three copies the merge left beside the file (docs §4.23) every time it is
 * asked, and it holds NO record of what the author has decided - there is nowhere to put one. A
 * settled conflict and an unsettled one are indistinguishable in the repository (§4.24), so the
 * choices live in the window that is drawing them, exactly as tier one's do.
 */
export interface VcsMergeDocument {
    /** Repository-relative, as {@link VcsMergeState.conflicts} reports it. */
    path: string;
    /** The format, when a spec claims this path. */
    documentKind?: DocumentKind;
    /** Empty when {@link blocked} is set. */
    decisions: DocumentMergeDecision[];
    /** How many of {@link decisions} are still the author's. */
    conflicts: number;
    /**
     * Every conflicted path this one answer settles, when the document is stored as several files.
     *
     * Present only for a document set (`@shared/documents/documentSet.ts`), where the decisions
     * above span a manifest and its members and settling them writes to whichever of those files
     * each change lives in. **A caller must hand ALL of these to the resolve verb**, not just
     * {@link path}: the backend refuses a commit while any conflicted path is unsettled, naming it
     * - and by then the paths that did settle have already been written and had their sidecars
     * removed by the failed commit's stage (§4.32), so a partial settle is not recoverable by
     * retrying.
     *
     * Absent for a single-file document, where {@link path} is the whole answer.
     */
    members?: readonly string[];
    /** Set when this path stays at tier one. {@link detail} carries the producer's own sentence. */
    blocked?: VcsMergeDocumentBlocker;
    /** Untranslated, from whatever refused. Shown beside the translated reason, never instead. */
    detail?: string;
}

/**
 * What closing a merge did: the revision it recorded, and what the merge looks like afterwards.
 *
 * `state` is re-read rather than assumed empty. A merge that still lists conflicts here is a
 * defect worth seeing rather than one to hide - and the backend refuses the commit outright while
 * anything is genuinely unsettled, naming the path, so this resolving at all already means the
 * decisions covered everything.
 */
export interface VcsMergeCompletion {
    revision: VcsCommitResult;
    state: VcsMergeState;
}

/** What settling some paths did. */
export interface VcsMergeResolveResult {
    /**
     * Paths the backend acknowledged, repository-relative.
     *
     * **Empty is not a failure.** Measured, only the verb that accepts the working tree
     * reports per-file events at all (docs/version-control.md §4.25) - which is now the
     * verb every choice goes through, so this is usually populated, and a caller that
     * needs to know what is LEFT asks {@link VcsMergeState} again rather than reading this.
     */
    files: string[];
    /** What is still open afterwards, re-read rather than inferred. */
    state: VcsMergeState;
}

export interface VcsStatus {
    /** Branch name as the author sees it, e.g. `main`. */
    branch: string;
    /** Newest commit on this branch. Absent only in a repository with no commits. */
    head?: RevisionId;
    /** Monotonic per repository; a cheap topological rank. */
    revisionNumber: number;
    /** Set when changes are staged but not yet committed. */
    stagedRevision?: RevisionId;
    /** Nothing pending. Derived from `files` so the two can never disagree. */
    clean: boolean;
    files: VcsFileChange[];
    counts: VcsChangeCounts;
    sync: VcsSyncState;
}

/**
 * The three inputs a merge needs, base64-encoded for transport.
 *
 * `base` is undefined when the two sides share no common ancestor, or when the
 * file does not exist in the base revision. That is an add/add conflict and must
 * not be treated as an empty base - doing so would silently accept one side.
 */
export interface VcsThreeWayResult {
    baseRevision?: RevisionId;
    base?: string;
    mine: string;
    theirs: string;
}

/**
 * What one comparison found, whichever two sides it compared.
 *
 * The two results below differ only in what they are anchored to, and that is on purpose:
 * a revision comparison and a working-tree comparison are the same list rendered by the
 * same component, so anything that is true of one shape has to be true of the other.
 *
 * Three fields carry the honesty of the answer and none of them is optional:
 *
 *  - `pathCount` is what really differs, whether or not it is in `documents`;
 *  - `complete` is false the moment a budget stopped the comparison short, and a surface
 *    that ignores it shows a truncated list as a whole one;
 *  - `readFailure` separates "nothing changed" from "the bytes could not be fetched",
 *    which are the same empty list and opposite facts. It is not hypothetical: a revision
 *    can list a file, its size and its address and still refuse to hand over the bytes -
 *    measured for content written by an online commit, which the process that wrote it
 *    cannot read back (docs/version-control.md §4.29).
 */
export interface VcsRevisionDiffResult {
    from: RevisionId;
    to: RevisionId;
    documents: DocumentDiffEntry[];
    /**
     * Changed DOCUMENTS this result stands for, including any `documents` does not carry.
     *
     * Equal to `documents.length` whenever `complete` is true. Directories are excluded
     * where they can be told apart from files, which is everywhere except a comparison
     * that was cut short before anything was read.
     *
     * Documents rather than files, because one document can be several files - a document set
     * (`@shared/documents/documentSet.ts`) is one entry standing for a manifest and its members.
     * With no set registered the two numbers are the same, which is why the name did not change.
     */
    pathCount: number;
    complete: boolean;
    readFailure: string | null;
}

export interface VcsWorkingTreeDiffResult {
    /**
     * The revision the working tree was compared against.
     *
     * Absent in a repository with no revisions yet, where every file is an addition and
     * nothing was read out of history.
     */
    head?: RevisionId;
    documents: DocumentDiffEntry[];
    /**
     * Changed DOCUMENTS this result stands for. Directories are never counted, and a document
     * stored as several files counts once - see the same field on {@link VcsRevisionDiffResult}.
     */
    pathCount: number;
    complete: boolean;
    readFailure: string | null;
}

/**
 * Whether a refusal from a server is one that signing in would settle.
 *
 * Matched on the message because that is all there is: the strings come from the client
 * library and carry no code of their own. Both ends of this read the same list — the main
 * process decides from it whether a failed connection leaves the address in place, and the
 * renderer decides from it whether to offer a way in — and two lists would drift.
 *
 * Wrong in either direction it costs a sentence, never an act: an unrecognised refusal
 * behaves as every refusal used to, and a recognised one only keeps an address and offers
 * a form.
 */
export function vcsSignInRequired(message: string): boolean {
    const said = message.toLowerCase();
    return (
        said.includes("no token stored")
        || said.includes("not authorized to access repository")
        || said.includes("authorization header required")
    );
}
